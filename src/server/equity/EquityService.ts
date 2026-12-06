/**
 * Equity application service — what /api/equity exposes: the stock universe and presets, strategies (checked
 * before saving), watchlists, backtests / screens running as background jobs, and the backtest history (every
 * finished backtest is kept: what, when, which strategy, the figures, the full result).
 */
import type {
  EqBacktestJob,
  EqExchangeFilter,
  EqBacktestRecord,
  EqBacktestRequest,
  EqBacktestResult,
  EqBacktestRun,
  EqPreset,
  EqReturnsJob,
  EqReturnsRequest,
  EqReturnsResult,
  EqReturnsRow,
  EqScreenJob,
  EqScreenRequest,
  EqScreenResult,
  EqScreenRow,
  EqStrategy,
  EqStrategyDefinition,
  EqWatchlist,
  ValidationIssue,
} from '@/shared/equity';
import { EQ_TEMPLATES, hasErrors, normalizeDefinition, settleDays, validateDefinition } from '@/shared/equity';
import { addDays, onDates, type Bars } from './engine/bars';
import { runBacktest, usesVolume, type StockCandles } from './engine/backtest';
import { stockReturns } from './engine/returns';
import { screenStock } from './engine/screen';
import { KITE_DAYS_PER_REQUEST, type CandleCache } from './data/candles';
import { CandleRefresh, type RefreshStock } from './data/refresh';
import type { Universe } from './data/universe';
import { EquityAlerts, type Notifier } from './alerts/EquityAlerts';
import { JobCancelled, Jobs, type JobRun } from './jobs';
import type { EquityStore, WatchlistInput } from './store/EquityStore';
import { childLogger } from '../utils/logger';
import { EquityError } from './errors';

const log = childLogger('equity');

export { EquityError };

export interface EquityDeps {
  store: EquityStore;
  universe: Universe;
  candles: CandleCache;
  /** Kite logged in (backtests and screens need its candles). */
  kiteConnected: () => Promise<boolean>;
  /** Telegram / email for alerts (the app's notification settings). */
  notifier?: Notifier;
  now?: () => number;
}

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Calendar days of daily candles to fetch before the period so every indicator has settled. */
export function warmupDays(d: EqStrategyDefinition): number {
  // ~245 trading days a year (+ a margin for holidays); weekly candles need 7 calendar days each, monthly 31 (each
  // condition on its own timeframe — settleDays).
  return Math.max(60, Math.ceil(settleDays(d)) + 30);
}

/** Kite's daily candles begin on 3 Jan 2000, and it serves up to 1,900 days per request (KiteHistoricalProvider). */
export const HISTORY_START = '2000-01-01';

/**
 * First date of daily candles to fetch for data ending `to` whose checks start at `from`: the warm-up every
 * indicator needs to match TradingView to 1 part in 10⁷ (warmupDays), stretched back to fill the last Kite
 * request — that history costs no extra request — and never before Kite's data begins (2000). The backtest and the
 * screener both use it; their starts can differ, but every recursive value has forgotten its start by then.
 */
export function historyFrom(d: EqStrategyDefinition, from: string, to: string): string {
  const want = addDays(from, -warmupDays(d));
  const span = Math.round((Date.parse(to) - Date.parse(want)) / 86_400_000) + 1;
  const start = addDays(to, -Math.ceil(span / KITE_DAYS_PER_REQUEST) * KITE_DAYS_PER_REQUEST + 1);
  return start < HISTORY_START ? HISTORY_START : start;
}

/**
 * First date of daily candles for the Returns tab, data ending `to`: one full Kite request (~5.2 years — 3 years
 * back plus the holidays before it, at no extra cost) — the same window the screener fetches, so either one leaves
 * the candles in memory for the other.
 */
export const returnsFrom = (to: string) => addDays(to, -(KITE_DAYS_PER_REQUEST - 1));

export class EquityService {
  private readonly now: () => number;
  private readonly backtests: Jobs<EqBacktestRequest, EqBacktestResult>;
  private readonly screens: Jobs<EqScreenRequest, EqScreenResult>;
  private readonly returnRuns: Jobs<EqReturnsRequest, EqReturnsResult>;

  readonly alerts: EquityAlerts;
  private readonly refresh: CandleRefresh;
  private ticking = false;

  constructor(private readonly deps: EquityDeps) {
    this.now = deps.now ?? Date.now;
    this.backtests = new Jobs('BACKTEST', this.now);
    this.screens = new Jobs('SCREEN', this.now);
    this.returnRuns = new Jobs('RETURNS', this.now);
    this.alerts = new EquityAlerts({
      store: deps.store,
      universe: deps.universe,
      candles: deps.candles,
      kiteConnected: deps.kiteConnected,
      notifier: deps.notifier,
      now: this.now,
      checked: (d) => this.checked(d),
      historyFrom,
      benchmark: async (from, to) => {
        const token = await deps.universe.benchmarkToken().catch(() => null);
        return token ? deps.candles.daily(token, from, to, { fetched: 0, cached: 0 }).catch(() => null) : null;
      },
    });
    this.refresh = new CandleRefresh({
      candles: deps.candles,
      stocks: () => this.refreshOrder(),
      kiteConnected: deps.kiteConnected,
      busy: () => this.backtests.running() || this.screens.running() || this.returnRuns.running() || this.alerts.running,
      now: this.now,
    });
  }

  // ---- background (every minute, background.ts) -------------------------------------------------------

  /** Alerts due after a close, then the stored candles brought up to date (in the background). */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const out = await this.alerts.checkDue();
      if (out) log.info(out, 'equity alerts checked');
    } catch (err) {
      log.warn({ err: msg(err) }, 'equity alert check failed');
    } finally {
      this.ticking = false;
    }
    void this.refresh.start();
  }

  stopBackground() {
    this.refresh.stop();
  }

  /** Every stock and index in the order the candle refresh takes them: alerts' stocks, NIFTY 500, other NSE, indices, BSE-only, BSE twins. */
  private async refreshOrder(): Promise<RefreshStock[]> {
    const [all, alertSyms] = await Promise.all([this.deps.universe.all(), this.alerts.alertSymbols().catch(() => new Set<string>())]);
    const rank = (s: (typeof all)[number]) => (alertSyms.has(s.symbol) ? 0 : s.index ? 3 : s.exchange === 'BSE' ? (s.twin ? 5 : 4) : s.presets.includes('NIFTY500') ? 1 : 2);
    return all
      .map((s) => ({ s, r: rank(s) }))
      .sort((a, b) => a.r - b.r)
      .map(({ s }) => ({ token: s.token, symbol: s.symbol, group: s.index ? 'INDICES' : s.exchange === 'BSE' ? 'BSE' : 'NSE' }));
  }

  async candleStatus() {
    return this.refresh.status(await this.deps.kiteConnected().catch(() => false));
  }

  // ---- universe --------------------------------------------------------------------------------------

  stocks(q: { search?: string; preset?: EqPreset; symbols?: string[]; limit?: number; exchange?: EqExchangeFilter }) {
    return this.deps.universe.search(q);
  }

  presets(exchange?: EqExchangeFilter) {
    return this.deps.universe.presets(exchange);
  }

  // ---- strategies ------------------------------------------------------------------------------------

  templates() {
    return EQ_TEMPLATES;
  }

  validate(d: EqStrategyDefinition): ValidationIssue[] {
    return validateDefinition(normalizeDefinition(d));
  }

  /** Upgraded to the current model (one timeframe, fixed order rules), then checked. */
  private checked(d: EqStrategyDefinition): EqStrategyDefinition {
    const def = normalizeDefinition(d);
    const issues = validateDefinition(def);
    if (hasErrors(issues)) throw new EquityError(400, issues.find((i) => i.severity === 'error')!.message, issues);
    return def;
  }

  /** Saved rows may predate the current model — they're upgraded as they're read (and on their next save). */
  private current(s: EqStrategy): EqStrategy {
    return { ...s, definition: normalizeDefinition(s.definition) };
  }

  async listStrategies(): Promise<EqStrategy[]> {
    return (await this.deps.store.strategies.list()).map((s) => this.current(s));
  }

  async getStrategy(id: string): Promise<EqStrategy> {
    const s = await this.deps.store.strategies.get(id);
    if (!s) throw new EquityError(404, 'Strategy not found');
    return this.current(s);
  }

  async createStrategy(d: EqStrategyDefinition) {
    return this.deps.store.strategies.create(this.checked(d));
  }

  async updateStrategy(id: string, d: EqStrategyDefinition) {
    const s = await this.deps.store.strategies.update(id, this.checked(d));
    if (!s) throw new EquityError(404, 'Strategy not found');
    return s;
  }

  async duplicateStrategy(id: string) {
    const s = await this.getStrategy(id);
    return this.deps.store.strategies.create({ ...s.definition, name: `${s.name} (copy)` });
  }

  async removeStrategy(id: string) {
    if (!(await this.deps.store.strategies.remove(id))) throw new EquityError(404, 'Strategy not found');
  }

  // ---- watchlists ------------------------------------------------------------------------------------

  listWatchlists(): Promise<EqWatchlist[]> {
    return this.deps.store.watchlists.list();
  }

  private async cleanSymbols(input: WatchlistInput): Promise<WatchlistInput> {
    const { found, unknown } = await this.deps.universe.resolve(input.symbols);
    if (unknown.length) throw new EquityError(400, `Not NSE stocks or indices: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? ` (+${unknown.length - 10} more)` : ''}`);
    return { name: input.name.trim(), symbols: found.map((s) => s.symbol) };
  }

  async createWatchlist(input: WatchlistInput) {
    return this.deps.store.watchlists.create(await this.cleanSymbols(input));
  }

  async updateWatchlist(id: string, input: WatchlistInput) {
    const w = await this.deps.store.watchlists.update(id, await this.cleanSymbols(input));
    if (!w) throw new EquityError(404, 'Watchlist not found');
    return w;
  }

  async removeWatchlist(id: string) {
    if (!(await this.deps.store.watchlists.remove(id))) throw new EquityError(404, 'Watchlist not found');
  }

  // ---- backtests & screens ---------------------------------------------------------------------------

  private async definitionOf(r: { strategyId?: string; definition?: EqStrategyDefinition }): Promise<EqStrategyDefinition> {
    const d = r.definition ?? (r.strategyId ? (await this.getStrategy(r.strategyId)).definition : undefined);
    if (!d) throw new EquityError(400, 'Choose a strategy');
    return this.checked(d);
  }

  private async requireKite(what: string) {
    if (!(await this.deps.kiteConnected())) throw new EquityError(409, `Kite isn’t logged in, so there are no candles to ${what}. Log in to Kite (Connect Kite in the top bar), then run it again.`);
  }

  /**
   * NSE's trading days from `from` to `to`: NIFTY 50's candles (null when Kite can't give them). An index's candles
   * on other days — a base value on a holiday, a bond index computed on weekends — are dropped (sessions on a
   * Saturday, like a Budget day, are NIFTY 50 days too).
   */
  private async marketDays(from: string, to: string, run: JobRun): Promise<Bars | null> {
    const token = await this.deps.universe.benchmarkToken().catch(() => null);
    return token ? this.deps.candles.daily(token, from, to, run.stats).catch(() => null) : null;
  }

  /** Each stock's / index's daily candles, one by one through Kite's queue (progress + cancel); an index's only on `days`. */
  private async fetchAll(stocks: Array<{ symbol: string; name: string; token: number; index?: true }>, from: string, to: string, run: JobRun, days: Bars | null, each?: (c: StockCandles) => void): Promise<StockCandles[]> {
    const out: StockCandles[] = [];
    const open = days ? new Set(days.date) : null;
    for (const [i, s] of stocks.entries()) {
      run.checkpoint();
      run.progress({ phase: 'FETCH', done: i, total: stocks.length, current: s.symbol });
      let c: StockCandles;
      try {
        const daily = await this.deps.candles.daily(s.token, from, to, run.stats);
        c = { symbol: s.symbol, name: s.name, daily: s.index && open ? onDates(daily, open) : daily, ...(s.index ? { index: true } : {}) };
      } catch (err) {
        c = { symbol: s.symbol, name: s.name, daily: null, error: `Candles: ${msg(err)}`, ...(s.index ? { index: true } : {}) };
      }
      if (each) each(c);
      else out.push(c);
    }
    run.progress({ phase: 'RUN', done: stocks.length, current: null });
    return out;
  }

  /** Checks a backtest request and resolves its stocks (before anything is fetched). */
  private async prepareBacktest(req: EqBacktestRequest) {
    const def = await this.definitionOf(req);
    // For the history: the saved strategy and its version (a builder draft has neither).
    const saved = !req.definition && req.strategyId ? await this.getStrategy(req.strategyId) : null;
    if (req.from > req.to) throw new EquityError(400, '“From” must be on or before “to”');
    if (def.sizing.mode === 'PERCENT' && req.capital === null) throw new EquityError(400, '“% of the account” sizing needs a starting capital — set one or size by ₹ / shares');
    await this.requireKite('backtest on');
    const { found, unknown } = await this.deps.universe.resolve(req.symbols);
    if (!found.length) throw new EquityError(400, `None of these are NSE stocks or indices: ${unknown.slice(0, 10).join(', ')}`);
    // One data end for the whole run, fixed before fetching: a run crossing the 15:40 cut-off must not give some
    // stocks today's candle and others not.
    const end = this.deps.candles.endDate(req.to);
    return { def, saved, found, unknown, end, fetchFrom: historyFrom(def, req.from, end) };
  }

  /** Fetch, simulate, notes — and the history (unless `history` is false: the AI's variants of one test). */
  private async computeBacktest(p: Awaited<ReturnType<EquityService['prepareBacktest']>>, req: EqBacktestRequest, run: JobRun, o: { history: boolean; startedAt: number }): Promise<EqBacktestResult> {
    const { def, saved, found, unknown, end, fetchFrom } = p;
    // NIFTY 50 from the warm-up's start: the benchmark, the market's calendar, and the days an index's candles are kept.
    const bench = await this.marketDays(fetchFrom, end, run);
    const candles = await this.fetchAll(found, fetchFrom, end, run, bench);
    run.checkpoint();
    const result = runBacktest(def, req, candles, bench, end);
    if (addDays(req.from, -warmupDays(def)) < HISTORY_START) result.notes.unshift('Some indicators here need history from before 2000, where Kite has none — early in the period their values can differ slightly from TradingView’s, which has older data.');
    if (unknown.length) result.notes.unshift(`Not NSE stocks or indices (skipped): ${unknown.join(', ')}`);
    const full: EqBacktestResult = { ...result, requests: run.stats.fetched };
    if (o.history) {
      const id = await this.keepInHistory(full, { def, req, strategyId: saved?.id ?? null, strategyVersion: saved?.version ?? null, startedAt: o.startedAt });
      if (id) full.historyId = id;
    }
    return full;
  }

  async startBacktest(req: EqBacktestRequest): Promise<EqBacktestJob> {
    const startedAt = this.now();
    const p = await this.prepareBacktest(req);
    return this.backtests.start({ strategyName: p.def.name, request: req, total: p.found.length }, (run) => this.computeBacktest(p, req, run, { history: true, startedAt }));
  }

  /**
   * A backtest outside the page's job slot — the AI assistant's runs. It never cancels the trader's own backtest
   * (the page's jobs run one at a time); candles come from the same cache and Kite queue.
   */
  async runBacktest(req: EqBacktestRequest, o: { history: boolean; progress?: (p: { phase?: 'FETCH' | 'RUN'; done?: number; total?: number; current?: string | null }) => void; cancelled?: () => boolean }): Promise<EqBacktestResult> {
    const startedAt = this.now();
    const p = await this.prepareBacktest(req);
    const run: JobRun = {
      stats: { fetched: 0, cached: 0 },
      checkpoint: () => {
        if (o.cancelled?.()) throw new JobCancelled();
      },
      progress: (x) => o.progress?.(x),
    };
    return this.computeBacktest(p, req, run, { history: o.history, startedAt });
  }

  /** Every finished backtest goes into the history (its id). Failing to save it never fails the backtest — it's noted. */
  private async keepInHistory(result: EqBacktestResult, o: { def: EqStrategyDefinition; req: EqBacktestRequest; strategyId: string | null; strategyVersion: number | null; startedAt: number }): Promise<string | null> {
    const now = this.now();
    try {
      const saved = await this.deps.store.backtests.add({
        run: {
          ranAt: new Date(now).toISOString(),
          seconds: Math.max(0, Math.round((now - o.startedAt) / 1000)),
          strategyId: o.strategyId,
          strategyName: o.def.name,
          strategyVersion: o.strategyVersion,
          timeframe: o.def.timeframe,
          stocksLabel: o.req.stocksLabel?.trim() || `${result.symbols} stock${result.symbols === 1 ? '' : 's'}`,
          symbols: result.symbols,
          from: o.req.from,
          to: o.req.to,
          capital: o.req.capital,
          maxPositions: o.req.maxPositions,
          finalEquity: result.finalEquity,
          netPnl: result.netPnl,
          returnPct: result.returnPct,
          cagrPct: result.cagrPct,
          maxDrawdownPct: result.maxDrawdownPct,
          trades: result.stats.trades,
          winRate: result.stats.winRate,
          profitFactor: result.stats.profitFactor,
          benchmarkReturnPct: result.benchmark?.returnPct ?? null,
        },
        request: { ...o.req, definition: o.def },
        result,
      });
      return saved.id;
    } catch (err) {
      log.warn({ err: msg(err) }, 'could not keep the backtest in the history');
      result.notes.unshift(`Not kept in the backtest history — the database couldn’t save it (${msg(err)}).`);
      return null;
    }
  }

  // ---- backtest history ------------------------------------------------------------------------------

  /** Every finished backtest, newest first (the lines — open one for its result). */
  backtestHistory(): Promise<EqBacktestRun[]> {
    return this.deps.store.backtests.list();
  }

  async backtestRecord(id: string): Promise<EqBacktestRecord> {
    const r = await this.deps.store.backtests.get(id);
    if (!r) throw new EquityError(404, 'This backtest is no longer in the history');
    // Packed before the store gave it an id — the result knows its entry from here on.
    return r.result ? { ...r, result: { ...r.result, historyId: r.run.id } } : r;
  }

  async removeBacktestRecord(id: string): Promise<void> {
    if (!(await this.deps.store.backtests.remove(id))) throw new EquityError(404, 'This backtest is no longer in the history');
  }

  backtestJob(id: string): EqBacktestJob {
    const j = this.backtests.get(id);
    if (!j) throw new EquityError(404, 'This backtest is no longer in memory (the app restarted, or it finished over an hour ago) — run it again');
    return j;
  }

  latestBacktest(): EqBacktestJob | null {
    return this.backtests.latest();
  }

  cancelBacktest(id: string): EqBacktestJob {
    const j = this.backtests.cancel(id);
    if (!j) throw new EquityError(404, 'This backtest is no longer in memory');
    return j;
  }

  async startScreen(req: EqScreenRequest): Promise<EqScreenJob> {
    const def = await this.definitionOf(req);
    await this.requireKite('screen');
    const { found, unknown } = await this.deps.universe.resolve(req.symbols);
    if (!found.length) throw new EquityError(400, `None of these are stocks or indices we know: ${unknown.slice(0, 10).join(', ')}`);
    const today = this.deps.candles.endDate('9999-12-31');
    const from = historyFrom(def, today, today);
    const bySymbol = new Map(found.map((s) => [s.symbol, s]));
    return this.screens.start({ strategyName: def.name, request: req, total: found.length }, async (run) => {
      const rows: EqScreenRow[] = [];
      const indices = found.some((s) => s.index);
      await this.fetchAll(found, from, today, run, indices ? await this.marketDays(from, today, run) : null, (c) => {
        const s = bySymbol.get(c.symbol);
        rows.push({ ...screenStock(def, c, today), ...(s?.exchange ? { exchange: s.exchange, mcapCr: s.mcapCr ?? null } : {}) });
      });
      const rank = (r: EqScreenRow) => (r.fresh ? 0 : r.entry ? 1 : r.error ? 3 : 2);
      rows.sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
      const notes = [`Each stock at its last completed ${def.timeframe === '1w' ? 'week' : 'daily close'} (data up to ${today}).`];
      if (indices && usesVolume(def)) notes.push('Kite has no volume for indices (always 0) — this strategy’s volume conditions don’t work on them.');
      const capNote = await this.deps.universe.capsNote(found);
      if (capNote) notes.push(capNote);
      if (unknown.length) notes.push(`Not stocks or indices we know (skipped): ${unknown.join(', ')}`);
      return { strategyName: def.name, timeframe: def.timeframe, rows, requests: run.stats.fetched, notes };
    });
  }

  screenJob(id: string): EqScreenJob {
    const j = this.screens.get(id);
    if (!j) throw new EquityError(404, 'This screen is no longer in memory — run it again');
    return j;
  }

  latestScreen(): EqScreenJob | null {
    return this.screens.latest();
  }

  cancelScreen(id: string): EqScreenJob {
    const j = this.screens.cancel(id);
    if (!j) throw new EquityError(404, 'This screen is no longer in memory');
    return j;
  }

  // ---- returns ---------------------------------------------------------------------------------------

  /** How much each stock / index moved over 1D · 1W · 1M · 3M · 6M · 1Y · 2Y · 3Y, to the last finished close. */
  async startReturns(req: EqReturnsRequest): Promise<EqReturnsJob> {
    await this.requireKite('measure the moves from');
    const { found, unknown } = await this.deps.universe.resolve(req.symbols);
    if (!found.length) throw new EquityError(400, `None of these are NSE stocks or indices: ${unknown.slice(0, 10).join(', ')}`);
    const end = this.deps.candles.endDate('9999-12-31');
    const from = returnsFrom(end);
    const label = req.stocksLabel?.trim() || `${found.length} stock${found.length === 1 ? '' : 's'}`;
    return this.returnRuns.start({ strategyName: `Returns · ${label}`, request: req, total: found.length }, async (run) => {
      const rows: EqReturnsRow[] = [];
      const indices = found.some((s) => s.index);
      await this.fetchAll(found, from, end, run, indices ? await this.marketDays(from, end, run) : null, (c) => rows.push(stockReturns(c)));
      const notes = [
        `Price moves to the close of ${end} (finished sessions only — today’s move counts once the market has closed).`,
        'Price moves, not total returns: Kite’s daily closes are adjusted for splits and bonuses (and large dividends), but most dividends aren’t added back.',
      ];
      const stale = rows.filter((r) => r.asOf && r.asOf < end).length;
      if (stale) notes.push(`${stale} with no close on ${end} (suspended, or not traded) — measured to their own last close (see As of).`);
      if (unknown.length) notes.push(`Not NSE stocks or indices (skipped): ${unknown.join(', ')}`);
      return { label, asOf: end, historyFrom: from, rows, requests: run.stats.fetched, notes };
    });
  }

  returnsJob(id: string): EqReturnsJob {
    const j = this.returnRuns.get(id);
    if (!j) throw new EquityError(404, 'These returns are no longer in memory — run them again');
    return j;
  }

  latestReturns(): EqReturnsJob | null {
    return this.returnRuns.latest();
  }

  cancelReturns(id: string): EqReturnsJob {
    const j = this.returnRuns.cancel(id);
    if (!j) throw new EquityError(404, 'These returns are no longer in memory');
    return j;
  }
}
