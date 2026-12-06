/**
 * Equity alerts: a saved strategy (or a scan saved as one) on a stock list, checked after every session's close.
 *
 *   The check   once per alert per finished session (lastFinishedSession), while Kite is logged in: the list is
 *               resolved again (an index list's members, its exchange and market-cap filters as of today), each
 *               stock's candles come from this computer's store (or Kite), and the stocks whose buy conditions are
 *               true at that close and weren't at the one before (a fresh signal) are the alert. Sessions missed
 *               while the app was closed or Kite logged out are caught up (the last 10), marked "found later".
 *   Delivery    Telegram / email through the app's notifier (the chats and recipients set in Futures & Options →
 *               Settings), and always in Equity → Alerts. Each check with stocks is kept (eq_alert_runs) with the
 *               strategy as it was.
 *   Paper       with paper on, each signal is bought at the next open and run with the strategy's exits by the
 *               backtest engine (engine/paper.ts) — computed from the kept signals, so it matches a backtest.
 *               Paper buys and sells since the last check get their own message.
 */
import type { EqAlert, EqAlertHit, EqAlertInput, EqAlertRun, EqDelivery, EqNotifyStatus, EqPaperBook, EqPaperTrade, EqStockSource, EqStrategyDefinition } from '@/shared/equity';
import { passesMcap } from '@/shared/equity';
import { childLogger } from '../../utils/logger';
import { onDates, type Bars } from '../engine/bars';
import { paperTrades, type PaperStock } from '../engine/paper';
import { freshSignals } from '../engine/screen';
import { lastFinishedSession, type CandleCache, type CandleStats } from '../data/candles';
import type { Universe } from '../data/universe';
import { EquityError } from '../errors';
import type { EquityStore, StoredAlert, StoredAlertRun } from '../store/EquityStore';
import { alertMessage, paperMessage, type Message } from './message';

const log = childLogger('equity');
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));
const WAIT_KITE = 'Waiting for Kite — log in to Kite (Connect Kite in the top bar) and the check runs within a minute';
/** Sessions a check catches up on after the app was closed. */
const CATCH_UP = 10;

/** Sends a message to the chats / recipients set for alerts (wired from the app's notification settings). */
export interface Notifier {
  status(): Promise<EqNotifyStatus>;
  send(m: Message, wanted: { telegram: boolean; email: boolean }): Promise<EqDelivery[]>;
}

export interface AlertDeps {
  store: EquityStore;
  universe: Universe;
  candles: CandleCache;
  kiteConnected: () => Promise<boolean>;
  notifier?: Notifier;
  now: () => number;
  /** The strategy upgraded and checked (throws an EquityError for one that can't run). */
  checked: (d: EqStrategyDefinition) => EqStrategyDefinition;
  /** First date of candles for checks from `from` to `to` (warm-up included). */
  historyFrom: (d: EqStrategyDefinition, from: string, to: string) => string;
  /** NIFTY 50's candles — the market's calendar (null when Kite can't give them). */
  benchmark: (from: string, to: string) => Promise<Bars | null>;
}

/** "₹50,000" / "10 shares" — a strategy's money per buy (null for % of an account, which paper trades can't use). */
export function perBuyText(d: EqStrategyDefinition): string | null {
  const s = d.sizing;
  if (s.mode === 'AMOUNT') return `₹${s.value.toLocaleString('en-IN')}`;
  if (s.mode === 'QUANTITY') return `${s.value} share${s.value === 1 ? '' : 's'}`;
  return null;
}

const publicRun = ({ definition: _, ...r }: StoredAlertRun): EqAlertRun => r;

export class EquityAlerts {
  /** A check is running (the candle refresh waits). */
  running = false;
  private paperMemo: { key: string; at: number; book: EqPaperBook } | null = null;

  constructor(private readonly deps: AlertDeps) {}

  // ---- the alerts ------------------------------------------------------------------------------------

  async list(): Promise<EqAlert[]> {
    const [alerts, strategies] = await Promise.all([this.deps.store.alerts.list(), this.deps.store.strategies.list()]);
    const names = new Map(strategies.map((s) => [s.id, s.name]));
    return alerts.map((a) => ({ ...a, strategyName: names.get(a.strategyId) ?? null }));
  }

  private async one(id: string): Promise<EqAlert> {
    const a = (await this.list()).find((x) => x.id === id);
    if (!a) throw new EquityError(404, 'Alert not found');
    return a;
  }

  /** The alert's strategy and stocks must exist; paper trades need ₹ or shares per buy. */
  private async validate(input: EqAlertInput) {
    const s = await this.deps.store.strategies.get(input.strategyId);
    if (!s) throw new EquityError(400, 'Choose a saved strategy (or save your scan as one first)');
    this.deps.checked(s.definition);
    if (input.paper && !perBuyText(s.definition))
      throw new EquityError(400, `Paper trades need money per buy in ₹ or shares — “${s.name}” buys a % of an account. Change it in the builder, or turn paper trades off.`);
    const symbols = await this.symbolsOf(input.source);
    if (!symbols.length) throw new EquityError(400, 'The stock list is empty — choose another list or loosen the market-cap filter');
  }

  async create(input: EqAlertInput): Promise<EqAlert> {
    await this.validate(input);
    const a = await this.deps.store.alerts.create(input);
    return this.one(a.id);
  }

  async update(id: string, input: EqAlertInput): Promise<EqAlert> {
    const old = await this.deps.store.alerts.get(id);
    if (!old) throw new EquityError(404, 'Alert not found');
    // Turning an alert off and on again is always allowed; a changed alert is checked again.
    if (input.enabled) await this.validate(input);
    const a = await this.deps.store.alerts.update(id, input);
    this.paperMemo = null;
    return this.one(a!.id);
  }

  async remove(id: string): Promise<void> {
    if (!(await this.deps.store.alerts.remove(id))) throw new EquityError(404, 'Alert not found');
    this.paperMemo = null;
  }

  /** The checks that found stocks, newest first. */
  async runs(limit = 300): Promise<EqAlertRun[]> {
    return (await this.deps.store.alertRuns.list()).slice(0, limit).map(publicRun);
  }

  async notifyStatus(): Promise<EqNotifyStatus> {
    if (!this.deps.notifier) return { telegram: { configured: false, detail: 'Not available here' }, email: { configured: false, detail: 'Not available here' } };
    return this.deps.notifier.status();
  }

  /** A test message over every set-up channel. */
  async test(): Promise<EqDelivery[]> {
    const st = await this.notifyStatus();
    if (!st.telegram.configured && !st.email.configured) throw new EquityError(400, `Nothing to send to — ${st.telegram.detail}; ${st.email.detail}`);
    const text = `✅ Algo Hunt · Equity alerts test — ${new Date(this.deps.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
    return this.send({ subject: 'Algo Hunt · Equity alerts test', text, html: `<p>${text}</p>` }, { telegram: st.telegram.configured, email: st.email.configured });
  }

  private async send(m: Message, wanted: { telegram: boolean; email: boolean }): Promise<EqDelivery[]> {
    if (!this.deps.notifier || (!wanted.telegram && !wanted.email)) return [];
    try {
      return await this.deps.notifier.send(m, wanted);
    } catch (err) {
      const at = new Date(this.deps.now()).toISOString();
      return (['telegram', 'email'] as const).filter((c) => wanted[c]).map((channel) => ({ channel, status: 'failed' as const, error: msg(err), sentAt: at }));
    }
  }

  /** The symbols a stock source stands for today (a list re-read with its exchange and market-cap filters). */
  async symbolsOf(source: EqStockSource): Promise<string[]> {
    if (source.kind === 'PICK') return source.symbols;
    if (source.kind === 'WATCHLIST') {
      const w = await this.deps.store.watchlists.get(source.id);
      if (!w) throw new EquityError(400, 'Its watchlist was deleted — choose another stock list');
      return w.symbols;
    }
    const { stocks } = await this.deps.universe.search({ preset: source.preset, exchange: source.exchange });
    return stocks.filter((s) => passesMcap(s, source.minMcapCr)).map((s) => s.symbol);
  }

  /** The stocks of every alert that's on (the candle refresh does them first). */
  async alertSymbols(): Promise<Set<string>> {
    const out = new Set<string>();
    for (const a of await this.deps.store.alerts.list()) {
      if (!a.enabled) continue;
      for (const s of await this.symbolsOf(a.source).catch(() => [] as string[])) out.add(s);
    }
    return out;
  }

  // ---- the daily check -------------------------------------------------------------------------------

  /** Checks every alert that's on and hasn't seen the last finished session (called every minute). */
  async checkDue(): Promise<{ alerts: number; stocks: number } | null> {
    if (this.running) return null;
    const session = lastFinishedSession(this.deps.now());
    const due = (await this.deps.store.alerts.list()).filter((a) => a.enabled && (a.state.checked ?? '') < session);
    if (!due.length) return null;
    if (!(await this.deps.kiteConnected())) {
      for (const a of due) if (a.state.error !== WAIT_KITE) await this.deps.store.alerts.setState(a.id, { ...a.state, error: WAIT_KITE });
      return null;
    }
    this.running = true;
    try {
      let stocks = 0;
      for (const a of due) {
        try {
          stocks += await this.checkOne(a, session);
        } catch (err) {
          log.warn({ alert: a.name, err: msg(err) }, 'equity alert check failed');
          await this.deps.store.alerts.setState(a.id, { ...a.state, lastRunAt: new Date(this.deps.now()).toISOString(), error: msg(err) });
        }
      }
      return { alerts: due.length, stocks };
    } finally {
      this.running = false;
    }
  }

  private async checkOne(a: StoredAlert, session: string): Promise<number> {
    const { store, universe, candles } = this.deps;
    const ranAt = new Date(this.deps.now()).toISOString();
    const stop = async (error: string) => {
      await store.alerts.setState(a.id, { ...a.state, lastRunAt: ranAt, error });
      return 0;
    };
    const strategy = a.strategyId ? await store.strategies.get(a.strategyId) : null;
    if (!strategy) return stop('Its strategy was deleted — choose another one');
    let def: EqStrategyDefinition;
    try {
      def = this.deps.checked(strategy.definition);
    } catch (err) {
      return stop(`The strategy can’t run: ${msg(err)}`);
    }
    const { found } = await universe.resolve(await this.symbolsOf(a.source));
    if (!found.length) return stop('No stocks to check — the list is empty today');

    const since = a.state.checked;
    const fetchFrom = this.deps.historyFrom(def, session, session);
    const bench = found.some((s) => s.index) ? await this.deps.benchmark(fetchFrom, session) : null;
    const open = bench ? new Set(bench.date) : null;
    const stats: CandleStats = { fetched: 0, cached: 0 };
    const byDate = new Map<string, EqAlertHit[]>();
    let failed = 0;
    for (const s of found) {
      let daily: Bars;
      try {
        daily = await candles.daily(s.token, fetchFrom, session, stats);
      } catch {
        failed++;
        continue;
      }
      if (s.index && open) daily = onDates(daily, open);
      for (const f of freshSignals(def, { symbol: s.symbol, name: s.name, daily, ...(s.index ? { index: true } : {}) }, session, since, CATCH_UP)) {
        const list = byDate.get(f.date) ?? [];
        list.push({ symbol: s.symbol, name: s.name, ...(s.exchange ? { exchange: s.exchange, mcapCr: s.mcapCr ?? null } : {}), close: f.close, leaves: f.leaves });
        byDate.set(f.date, list);
      }
    }
    // Nothing came back (Kite down): try again next minute — the session stays unchecked.
    if (failed === found.length) return stop('Kite gave no candles — trying again in a minute');

    let total = 0;
    for (const date of [...byDate.keys()].sort()) {
      const hits = byDate.get(date)!.sort((x, y) => x.symbol.localeCompare(y.symbol));
      total += hits.length;
      const late = date !== session;
      const message = alertMessage({ name: a.name, strategyName: strategy.name, stocksLabel: a.stocksLabel, paper: a.paper, perBuy: perBuyText(def) }, { checkDate: date, late, hits });
      const deliveries = await this.send(message, a.channels);
      await store.alertRuns.add({
        alertId: a.id,
        alertName: a.name,
        strategyName: strategy.name,
        strategyVersion: strategy.version,
        checkDate: date,
        ranAt,
        late,
        paper: a.paper,
        hits,
        deliveries,
        definition: def,
      });
    }
    this.paperMemo = null;

    // Paper buys and sells since the last check.
    if (a.paper && since) {
      const runs = (await store.alertRuns.list()).filter((r) => r.alertId === a.id && r.paper);
      const { trades } = await this.paperFor(runs, session, new Map([[a.id, a.name]]));
      const bought = trades.filter((t) => t.entryDate !== null && t.entryDate > since && t.entryDate <= session);
      const sold = trades.filter((t) => t.status === 'CLOSED' && t.exitDate! > since && t.exitDate! <= session);
      if (bought.length || sold.length) await this.send(paperMessage(a.name, bought, sold), a.channels);
    }

    await store.alerts.setState(a.id, {
      checked: session,
      lastRunAt: ranAt,
      lastHits: byDate.get(session)?.length ?? 0,
      error: failed ? `${failed} of ${found.length} stocks had no candles from Kite` : null,
    });
    log.info({ alert: a.name, session, stocks: total, fetched: stats.fetched }, 'equity alert checked');
    return total;
  }

  // ---- paper trades ----------------------------------------------------------------------------------

  /** Every alert's paper trades: open first, then pending, then closed (newest first). */
  async paperBook(): Promise<EqPaperBook> {
    const session = lastFinishedSession(this.deps.now());
    const [runs, alerts] = await Promise.all([this.deps.store.alertRuns.list(), this.deps.store.alerts.list()]);
    const paperRuns = runs.filter((r) => r.paper);
    const key = `${session}|${paperRuns.length}|${paperRuns[0]?.id ?? ''}`;
    if (this.paperMemo && this.paperMemo.key === key && this.deps.now() - this.paperMemo.at < 60_000) return this.paperMemo.book;
    const names = new Map(alerts.map((a) => [a.id, a.name]));
    const { trades, notes } = await this.paperFor(paperRuns, session, names);
    const order = { OPEN: 0, PENDING: 1, CLOSED: 2 } as const;
    trades.sort(
      (x, y) => order[x.status] - order[y.status] || (y.exitDate ?? y.entryDate ?? y.signalDate).localeCompare(x.exitDate ?? x.entryDate ?? x.signalDate) || x.symbol.localeCompare(y.symbol),
    );
    const closed = trades.filter((t) => t.status === 'CLOSED');
    const open = trades.filter((t) => t.status === 'OPEN');
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const book: EqPaperBook = {
      asOf: session,
      trades,
      summary: {
        pending: trades.filter((t) => t.status === 'PENDING').length,
        open: open.length,
        closed: closed.length,
        wins: closed.filter((t) => t.pnl > 0).length,
        invested: round2(open.reduce((s, t) => s + t.invested, 0)),
        realised: round2(closed.reduce((s, t) => s + t.pnl, 0)),
        unrealised: round2(open.reduce((s, t) => s + t.pnl, 0)),
      },
      notes,
    };
    this.paperMemo = { key, at: this.deps.now(), book };
    return book;
  }

  /** Paper trades of these runs: per alert and strategy version, the backtest engine from the first signal. */
  private async paperFor(runs: StoredAlertRun[], session: string, names: Map<string, string>): Promise<{ trades: EqPaperTrade[]; notes: string[] }> {
    const groups = new Map<string, { alertId: string; def: EqStrategyDefinition; signals: Map<string, Set<string>>; meta: Map<string, EqAlertHit> }>();
    for (const r of runs) {
      const key = `${r.alertId}|${JSON.stringify(r.definition)}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { alertId: r.alertId, def: r.definition, signals: new Map(), meta: new Map() }));
      for (const h of r.hits) {
        const set = g.signals.get(h.symbol) ?? new Set<string>();
        set.add(r.checkDate);
        g.signals.set(h.symbol, set);
        g.meta.set(h.symbol, h);
      }
    }
    const trades: EqPaperTrade[] = [];
    const notes: string[] = [];
    for (const g of groups.values()) {
      const alertName = names.get(g.alertId) ?? 'Deleted alert';
      if (!perBuyText(g.def)) {
        notes.push(`${alertName}: paper trades need money per buy in ₹ or shares — skipped`);
        continue;
      }
      const first = [...g.signals.values()].flatMap((s) => [...s]).sort()[0]!;
      const fetchFrom = this.deps.historyFrom(g.def, first, session);
      const bench = await this.deps.benchmark(fetchFrom, session).catch(() => null);
      const { found } = await this.deps.universe.resolve([...g.signals.keys()]);
      const stocks: PaperStock[] = [];
      const stats: CandleStats = { fetched: 0, cached: 0 };
      for (const s of found) {
        try {
          let daily = await this.deps.candles.daily(s.token, fetchFrom, session, stats, { stale: true });
          if (s.index && bench) daily = onDates(daily, new Set(bench.date));
          stocks.push({
            candles: { symbol: s.symbol, name: s.name, daily, ...(s.index ? { index: true } : {}) },
            signals: [...g.signals.get(s.symbol)!],
            ...(s.exchange ? { exchange: s.exchange } : {}),
          });
        } catch (err) {
          notes.push(`${alertName} · ${s.symbol}: no candles (${msg(err)})`);
        }
      }
      trades.push(...paperTrades(g.def, { id: g.alertId, name: alertName }, stocks, bench, session));
    }
    return { trades, notes };
  }
}
