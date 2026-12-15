/**
 * The Co-pilot's trader: on an alert of a strategy it manages it checks the risk rules, sizes the trade by its
 * stop-loss and opens it in its own account; the exits (target, stop-loss, trailing stop, trailing rules, the other
 * group, square-off, expiry) are the paper trader's — the same engine on the co-pilot's own trade book.
 *
 * The strategy's paper plan (with the connection's own values) says what each group trades and how it exits; the
 * co-pilot takes every one of its alerts whether paper trading is on for the connection or not, and decides the lots.
 * The live worker drives it on every tick, the backup scanner once a minute while the worker is off.
 */
import type { CopilotSettings, CopilotTrade } from '@/shared/v2/copilot';
import { copilotAccount, entryBlock, inrText, sizePosition } from '@/shared/v2/copilot';
import type { Market, PaperExitReason, PaperTrade, V2Instrument } from '@/shared/v2';
import { defaultPaperPlan, effectivePlan, legNameById, resolveRules, stopOf } from '@/shared/v2';
import { istDate, istMinuteOfDay } from '../../utils/marketTime';
import type { MarketCalendar } from '../calendar/MarketCalendar';
import type { V2DataProvider } from '../data/DataProvider';
import type { V2Store } from '../persistence/V2Store';
import { PaperTrader, buildTrade, exitFired, firedGroupOf, squareOffAt, tradeConditions, unrealizedPnl, type PaperAlert, type PriceSource } from '../paper/PaperTrader';
import type { CopilotStore } from './store';

export interface CopilotDeps {
  store: CopilotStore;
  /** The strategies' paper plans and connections' own values (what each group trades, the exits). */
  v2: Pick<V2Store, 'paper'>;
  now: () => number;
  prices: PriceSource;
  provider?: V2DataProvider;
  liveRange?: (inst: V2Instrument, from: number, to: number) => { high: number; low: number } | undefined;
}

const TAG = '🧭 Co-pilot';
const REASON: Record<PaperExitReason, string> = {
  TARGET: 'target hit',
  STOP: 'stop-loss hit',
  TRAIL: 'trailing stop hit',
  STOP_RULE: 'trailing rule',
  TARGET_RULE: 'exit condition',
  SQUARE_OFF: 'square-off',
  OPPOSITE: 'the other group fired',
  EXPIRY: 'expiry',
  MANUAL: 'closed by hand',
  END: 'end',
};
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${inrText(Math.abs(n))}`;
const lotsText = (t: Pick<PaperTrade, 'lots' | 'lotSize' | 'quantity'>) => (t.lotSize > 1 ? `${t.lots} lot${t.lots === 1 ? '' : 's'} (${t.quantity})` : `${t.quantity}`);
export const tradeText = (t: Pick<PaperTrade, 'side' | 'lots' | 'lotSize' | 'quantity' | 'instrument'>) => `${t.side} ${lotsText(t)} ${t.instrument.symbol}`;

export class Copilot {
  /** The paper engine on the co-pilot's own book: exits, charges, trailing. */
  private readonly trader: PaperTrader;

  constructor(private readonly deps: CopilotDeps) {
    const { store, v2 } = deps;
    this.trader = new PaperTrader({
      store: {
        paper: {
          getPlan: (id) => v2.paper.getPlan(id),
          getOverride: (id) => v2.paper.getOverride(id),
          openFor: (cid, slot) => store.openFor(cid, slot),
          // Co-pilot trades are opened by onAlert below (sized by risk), never by the paper trader.
          insertTrade: async () => null,
          listOpen: () => store.listOpen(),
          closeTrade: (id, patch) => store.closeTrade(id, patch),
          updateMarks: (marks) => store.updateMarks(marks),
        },
      },
      now: deps.now,
      prices: deps.prices,
      provider: deps.provider,
      liveRange: deps.liveRange,
    });
  }

  private event(kind: 'OPEN' | 'CLOSE' | 'SKIP' | 'INFO', text: string, ids: { strategyId?: string; tradeId?: string } = {}) {
    return this.deps.store.addEvent({ at: new Date(this.deps.now()).toISOString(), kind, text, ...ids }).catch(() => undefined);
  }

  /** The account now (open trades valued at their last price). */
  async account(settings?: CopilotSettings) {
    const s = settings ?? (await this.deps.store.settings());
    const trades = (await this.deps.store.listTrades({ since: s.startedAt ?? undefined })).map((t) => (t.status === 'OPEN' ? { ...t, openPnl: unrealizedPnl(t) } : t));
    return { settings: s, trades, account: copilotAccount(s, trades, this.deps.now()) };
  }

  /**
   * An alert went out. Strategies the co-pilot doesn't manage: null (nothing to say). Otherwise its open trade on the
   * connection closes when the other group fired (as the plan says), then a new trade opens if the rules allow —
   * the line says what it did, for the alert's message.
   */
  async onAlert(a: PaperAlert): Promise<string | null> {
    const { store, v2 } = this.deps;
    const settings = await store.settings();
    if (!settings.strategyIds.includes(a.strategy.id)) return null;
    const sid = a.strategy.id;
    const [saved, override] = await Promise.all([v2.paper.getPlan(sid), v2.paper.getOverride(a.connection.id)]);
    const plan = effectivePlan(saved ?? defaultPaperPlan(a.strategy.definition), override);
    const now = this.deps.now();
    const fired = firedGroupOf(a.strategy.definition, a.evaluation.trace);
    const rule = resolveRules(a.strategy.definition, plan.rules).find((r) => r.group === (fired?.id ?? null)) ?? resolveRules(a.strategy.definition, plan.rules)[0];
    const slot = `shift:${a.unit.shift}`;
    const open = await store.openFor(a.connection.id, slot);
    const lines: string[] = [];

    const exitNow = !!open && exitFired(open, a.strategy.definition, fired);
    if (open) {
      if (open.group === (fired?.id ?? null)) return `${TAG}: already in ${tradeText(open)} — kept open`;
      if (!open.terms.exitOnOpposite && !exitNow) return `${TAG}: ${tradeText(open)} is still open — no new trade`;
    }

    const inst = rule?.leg ? (a.unit.legs[rule.leg] ?? null) : null;
    let skip: string | null = null;
    if (!rule?.leg) skip = fired ? `${fired.label} doesn't trade` : 'nothing to trade';
    else if (!inst) skip = `${legNameById(rule.leg, a.strategy.definition.legs)} has no listed contract here`;
    else if (!a.cal.isMarketOpen(now)) skip = 'market closed';
    else if (plan.squareOff && now >= squareOffAt(a.cal, istDate(now), a.product.market === 'MCX' ? plan.squareOffMcx : plan.squareOffNse)) {
      skip = `after the ${a.product.market === 'MCX' ? plan.squareOffMcx : plan.squareOffNse} square-off`;
    }

    const wanted = [open?.instrument, skip ? undefined : inst].filter((i): i is V2Instrument => !!i);
    const prices = wanted.length ? await this.deps.prices(wanted).catch(() => new Map<number, number>()) : new Map<number, number>();

    if (open) {
      const px = prices.get(open.instrument.token) ?? open.lastPrice ?? open.entryRef;
      const closed = await this.close(open, px, exitNow ? 'TARGET_RULE' : 'OPPOSITE');
      if (closed) lines.push(`${TAG}: closed ${tradeText(closed)} @ ${inrText(closed.exitPrice!)} (${REASON[closed.exitReason!]}) · P&L ${signed(closed.netPnl!)}`);
    }

    // The risk rules (with the account after that close).
    const { account } = await this.account(settings);
    if (!skip && inst) {
      skip = entryBlock({ settings, account, strategyId: sid, productKind: a.product.kind, legKind: inst.kind, market: a.product.market, minute: istMinuteOfDay(now) });
    }
    const ref = !skip && inst && rule?.leg ? (prices.get(inst.token) ?? a.evaluation.prices[rule.leg]) : undefined;
    if (!skip && (ref === undefined || !(ref > 0))) skip = `no price for ${inst?.symbol ?? 'the contract'}`;
    if (skip || !inst || !rule?.leg || ref === undefined) {
      const text = `no trade — ${skip ?? 'nothing to trade'}`;
      lines.push(`${TAG}: ${text}`);
      await this.event('SKIP', `${a.strategy.definition.name} on ${a.product.symbol}: ${text}`, { strategyId: sid });
      return lines.join('\n');
    }

    // One lot first (the fill, target and stop-loss), then as many lots as the risk allows.
    const signal = stopOf(plan)?.unit === 'CANDLE' ? await this.trader.signalCandle(inst, a) : undefined;
    const one = buildTrade({
      plan: { ...plan, lotsPerTrade: 1 },
      instrument: inst,
      productKind: a.product.kind,
      side: rule.side,
      ref,
      at: now,
      ids: { strategyId: sid, connectionId: a.connection.id, productId: a.product.id, slot, unitKey: a.unit.key, alertId: a.alertId },
      group: fired,
      leg: rule.leg,
      conditions: tradeConditions(rule, a.strategy.definition, a.unit),
      signal,
    });
    const size = sizePosition({
      side: one.side,
      entryPrice: one.entryPrice,
      stopPrice: one.stopPrice,
      lotSize: one.lotSize,
      perLot: one.capitalUsed,
      capital: account.capital,
      freeCash: account.freeCash,
      rules: settings.rules,
    });
    if (size.lots < 1 || 'reason' in size) {
      const text = `no trade — ${'reason' in size ? size.reason : 'no lots'}`;
      lines.push(`${TAG}: ${text}`);
      await this.event('SKIP', `${a.strategy.definition.name}: ${tradeText(one)} ${text}`, { strategyId: sid });
      return lines.join('\n');
    }
    const trade = await store.insertTrade({
      ...one,
      lots: size.lots,
      quantity: size.lots * one.lotSize,
      capitalUsed: Math.round(one.capitalUsed * size.lots * 100) / 100,
      cashPerTrade: Math.round(((account.capital * settings.rules.maxCapitalPerTradePct) / 100) * 100) / 100,
      riskPerUnit: size.riskPerUnit,
      riskAmount: size.riskAmount,
      sizing: size.text,
    });
    if (!trade) {
      lines.push(`${TAG}: a trade is already open for this strike — no new trade`);
      return lines.join('\n');
    }
    const exits = [trade.targetPrice !== null ? `target ${inrText(trade.targetPrice)}` : null, trade.stopPrice !== null ? `stop ${inrText(trade.stopPrice)}` : null].filter(Boolean).join(' · ');
    const text = `${tradeText(trade)} @ ${inrText(trade.entryPrice)}${exits ? ` · ${exits}` : ''} · ${size.text}`;
    lines.push(`${TAG}: ${text}`);
    await this.event('OPEN', `${a.strategy.definition.name}: ${text}`, { strategyId: sid, tradeId: trade.id });
    return lines.join('\n');
  }

  /** Close an open trade at a market price (null when something else closed it first). */
  async close(t: PaperTrade, price: number, reason: PaperExitReason, exitAt?: number): Promise<CopilotTrade | null> {
    const done = (await this.trader.close(t, price, reason, exitAt)) as CopilotTrade | null;
    if (done) await this.logClose(done);
    return done;
  }

  private logClose(t: CopilotTrade) {
    const r = t.riskAmount ? ` (${Math.round((t.netPnl! / t.riskAmount) * 100) / 100}R)` : '';
    return this.event('CLOSE', `Closed ${tradeText(t)} @ ${inrText(t.exitPrice!)} — ${REASON[t.exitReason!]} · P&L ${signed(t.netPnl!)}${r}`, { strategyId: t.strategyId, tradeId: t.id });
  }

  /** Close by hand at the latest price. */
  async closeManual(id: string): Promise<CopilotTrade | null> {
    const t = (await this.deps.store.listOpen()).find((x) => x.id === id);
    if (!t) return null;
    const px = (await this.deps.prices([t.instrument]).catch(() => new Map<number, number>())).get(t.instrument.token) ?? t.lastPrice ?? t.entryRef;
    return this.close(t, px, 'MANUAL');
  }

  /** Every open trade: deadlines, stop-loss / trailing stop / target at the latest price, trailing rules. */
  async monitor(cals: Record<Market, MarketCalendar>): Promise<{ open: PaperTrade[]; closed: PaperTrade[]; requested: boolean }> {
    const r = await this.trader.monitor(cals);
    for (const t of r.closed) await this.logClose(t as CopilotTrade);
    return r;
  }
}
