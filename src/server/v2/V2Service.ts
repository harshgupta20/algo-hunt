/**
 * V2 application service — the operations the /api/v2 API exposes. Strategies
 * and products are independent; connections join them and produce alerts.
 */
import type {
  CalendarEntry,
  ConnectionConfig,
  DatabaseInfo,
  PaperBookStatus,
  AlertQuery,
  BacktestJob,
  BacktestRequest,
  BacktestResult,
  OptionsSourceStatus,
  PaperOverride,
  PaperPlan,
  PaperQuery,
  PaperSummary,
  SignalQuery,
  PaperTrade,
  StrategyDefinition,
  TradePath,
  V2Alert,
  V2Connection,
  V2Instrument,
  V2Product,
  V2Settings,
  V2Strategy,
  ValidationIssue,
} from '@/shared/v2';
import {
  DEFAULT_TELEGRAM_BOT,
  TIMEFRAME,
  UNSAVED_STRATEGY_ID,
  defaultPaperPlan,
  effectivePlan,
  hasErrors,
  newestFirst,
  normalizePlan,
  olderThan,
  parseCursor,
  planConditions,
  exitConditions,
  trailingIssue,
  resolveRules,
  incompatibility,
  strategySummary,
  tradePath,
  validateConnection,
  validateStrategy,
  watchWindowIssue,
} from '@/shared/v2';
import { istDate } from '../utils/marketTime';
import { deliver, envChannelFactory, recentTelegramChats, telegramBotInfo, type ChannelFactory, type ChannelName } from './alerts/notifications';
import { getConfig } from '../config/index';
import { calendars, dateStartMs, type MarketCalendar } from './calendar/MarketCalendar';
import { CandleCache } from './data/CandleCache';
import type { Quote, V2DataProvider } from './data/DataProvider';
import type { ProductService } from './data/ProductService';
import { COMPARE_MAX_DAYS, COMPARE_MAX_PRODUCTS, V2Tools, type CompareRequest } from './debug/tools';
import type { PaperSyncResult, ProductFilters, PruneResult, V2Store } from './persistence/V2Store';
import { liveHealth } from './live/health';
import { PaperTrader, unrealizedPnl } from './paper/PaperTrader';
import { paperSummary } from './paper/summary';
import { lastPaperSyncPoint, nextPaperSyncPoint } from './paper/paperSync';
import { runBacktest, type BacktestRun } from './paper/backtest';
import { mergeBacktests } from './paper/mergeBacktests';
import { BacktestJobs } from './paper/BacktestJobs';
import { runOptionsBacktest } from './paper/optionsBacktest';
import type { OptionsHistory } from './data/OptionsHistory';
import { SplitHistory } from './data/SplitHistory';
import { V2Scanner, type ScanOptions } from './scanner/V2Scanner';
import type { CopilotStore } from './copilot/store';
import { atmReference, resolveUnits, unitInstruments } from './universe/resolve';

/** After a failed end-of-day paper sync, wait this long before trying again. */
const PAPER_SYNC_RETRY_MS = 3 * 60_000;
const DAY_MS = 86_400_000;

export class V2ServiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues?: ValidationIssue[],
  ) {
    super(message);
    this.name = 'V2ServiceError';
  }
}

export interface V2ServiceDeps {
  store: V2Store;
  provider: V2DataProvider;
  products: ProductService;
  channels?: ChannelFactory;
  clock?: () => number;
  /** Upstox — every NSE / BSE contract a backtest reads (expired ones included): its history, its login's status, and a logout. */
  options?: { history: OptionsHistory; status: () => Promise<OptionsSourceStatus>; logout: () => Promise<void> };
  /** The Co-pilot's account: the backup scanner trades and watches it too (absent = no co-pilot). */
  copilot?: CopilotStore;
}

export const DEFAULT_CONFIG: ConnectionConfig = {
  expiry: { mode: 'CURRENT' },
  strikeShifts: [0],
  alert: { channels: { telegram: true, email: false }, trigger: 'ON_TRANSITION', cooldownMinutes: 30, oncePerCandle: true },
};

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** IST calendar days (inclusive) → instants: `since` = start of `from`, `until` = start of the day after `to`. */
function istRange(from?: string, to?: string): { since?: string; until?: string } {
  return {
    since: from ? new Date(dateStartMs(from)).toISOString() : undefined,
    until: to ? new Date(dateStartMs(to) + 86_400_000).toISOString() : undefined,
  };
}

/** A page cursor from the API (`before`), or a 400 when it's malformed. */
function cursor(v: string | undefined): { at: string; id: string } | undefined {
  try {
    return parseCursor(v);
  } catch (err) {
    throw new V2ServiceError(400, msg(err));
  }
}

/** Paper-trading tables not created yet: say how to fix it instead of a raw database error. */
async function paperTables<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as { code?: string }).code === '42P01') throw new V2ServiceError(503, 'Paper trading isn’t set up in the database yet — restart `npm run dev` (or run `npm run db:migrate`) to apply the new migrations.');
    throw err;
  }
}

export class V2Service {
  readonly scanner: V2Scanner;
  readonly tools: V2Tools;
  private readonly channels: ChannelFactory;
  private readonly paper: PaperTrader;
  /** Closed paper trades already read, reused while none closes (they never change once closed). */
  private closedCache: { version: string; trades: PaperTrade[] } | null = null;
  /** History clean-up: the IST day it last ran, and what it removed. */
  private prunedDay: string | null = null;
  private lastPrune: DatabaseInfo['lastPrune'] = null;
  /** The last end-of-day paper sync failed then (it is tried again a few minutes later). */
  private paperSyncFailedAt: number | null = null;
  /** Backtests: candles kept between runs, and the background jobs (memory only). */
  private readonly candleCache = new CandleCache();
  private readonly backtestJobs = new BacktestJobs(() => this.now());

  constructor(private readonly deps: V2ServiceDeps) {
    this.channels = deps.channels ?? envChannelFactory;
    this.scanner = new V2Scanner({ ...deps, channels: this.channels });
    this.tools = new V2Tools(deps);
    this.paper = new PaperTrader({ store: deps.store, now: () => this.now(), prices: (list) => deps.provider.getLtp(list) });
  }

  private now(): number {
    return this.deps.clock ? this.deps.clock() : Date.now();
  }

  // ---- status / products ---------------------------------------------------------------

  /** The live worker's heartbeat row and how healthy it is right now. */
  async liveStatus() {
    const row = await this.deps.store.live.get();
    return { health: liveHealth(row, this.now()), status: row?.status ?? null, offlineNotifiedAt: row?.offlineNotifiedAt ?? null };
  }

  async status() {
    const now = this.now();
    const { store } = this.deps;
    const [entries, instruments, products, syncedAt, strategies, connections, runs, settings, kite] = await Promise.all([
      store.calendar.list(),
      store.instruments.count(),
      store.products.count(),
      store.instruments.syncedAt(),
      store.strategies.count(),
      store.connections.counts(),
      store.scanRuns.list(1),
      store.settings.get(),
      this.deps.provider.isConnected().catch(() => false),
    ]);
    const cals = calendars(entries);
    const today = istDate(now);
    const market = (m: 'NSE' | 'MCX') => ({ open: cals[m].isMarketOpen(now), today: cals[m].session(today) });
    return {
      now,
      markets: { NSE: market('NSE'), MCX: market('MCX') },
      kiteConnected: kite,
      instruments: { count: instruments, products, syncedAt },
      strategies,
      connections,
      lastRun: runs[0] ?? null,
      channels: this.channels.status(settings),
      /** Records waiting to be saved (the database can't be reached) — null when the store saves directly. */
      database: store.pendingWrites?.() ?? null,
    };
  }

  products(f: ProductFilters) {
    return this.deps.store.products.list(f);
  }

  /** Products per type (and in total) matching the search — for the filter buttons. */
  async productCounts(f: Pick<ProductFilters, 'search' | 'market' | 'needs'>) {
    const byKind = await this.deps.store.products.countByKind(f);
    return { ...byKind, total: byKind.INDEX + byKind.STOCK + byKind.COMMODITY };
  }

  /** A product's contracts (spot, futures, every option) — the market view's option chain. */
  instrumentsFor(productId: string): Promise<V2Instrument[]> {
    return this.deps.store.instruments.forProduct(productId);
  }

  async product(id: string): Promise<V2Product> {
    const p = await this.deps.store.products.get(id);
    if (!p) throw new V2ServiceError(404, `Product ${id} not found — sync products`);
    return p;
  }

  syncProducts() {
    return this.deps.products.sync();
  }

  // ---- strategies ------------------------------------------------------------------------

  validateStrategy(d: StrategyDefinition) {
    const issues = validateStrategy(d);
    return { issues, valid: !hasErrors(issues), summary: strategySummary(d) };
  }

  async listStrategies() {
    const [strategies, connections] = await Promise.all([this.deps.store.strategies.list(), this.deps.store.connections.list()]);
    return strategies.map((s) => ({
      ...s,
      connections: connections.filter((c) => c.strategyId === s.id).length,
      enabledConnections: connections.filter((c) => c.strategyId === s.id && c.enabled).length,
    }));
  }

  async getStrategy(id: string): Promise<V2Strategy> {
    const s = await this.deps.store.strategies.get(id);
    if (!s) throw new V2ServiceError(404, 'Strategy not found');
    return s;
  }

  async createStrategy(d: StrategyDefinition): Promise<V2Strategy> {
    const issues = validateStrategy(d);
    if (hasErrors(issues)) throw new V2ServiceError(400, 'The strategy has errors', issues);
    return this.deps.store.strategies.create(d);
  }

  /** New version. Connections keep running on it; their unit state resets (the logic changed). */
  async updateStrategy(id: string, d: StrategyDefinition): Promise<V2Strategy> {
    await this.getStrategy(id);
    const issues = validateStrategy(d);
    if (hasErrors(issues)) throw new V2ServiceError(400, 'The strategy has errors', issues);
    const connections = await this.deps.store.connections.list(id);
    const products = new Map((await this.deps.store.products.list({ ids: connections.map((c) => c.productId) })).map((p) => [p.id, p]));
    const broken = connections.filter((c) => c.enabled && products.get(c.productId) && incompatibility(d, products.get(c.productId)!).length);
    if (broken.length) {
      throw new V2ServiceError(400, `This change doesn't fit ${broken.map((c) => c.productId).join(', ')} (enabled connections) — disable those first`);
    }
    const s = await this.deps.store.strategies.update(id, d);
    for (const c of connections) await this.deps.store.units.clear(c.id);
    // The saved trade plan follows the new rules: one rule per current group, each on a leg the strategy has. A rule
    // kept for a group that's gone (or a leg that's gone) could otherwise trade whatever instrument later takes that
    // letter once the group is back.
    const plan = await this.deps.store.paper.getPlan(id);
    if (plan) {
      const p = normalizePlan(plan);
      const rules = resolveRules(d, p.rules);
      if (JSON.stringify(rules) !== JSON.stringify(p.rules)) await this.deps.store.paper.savePlan(id, { ...p, rules });
    }
    return s!;
  }

  async duplicateStrategy(id: string): Promise<V2Strategy> {
    const s = await this.getStrategy(id);
    return this.deps.store.strategies.create({ ...s.definition, name: `${s.definition.name} (copy)` });
  }

  async removeStrategy(id: string): Promise<void> {
    if (!(await this.deps.store.strategies.remove(id))) throw new V2ServiceError(404, 'Strategy not found');
  }

  versions(id: string) {
    return this.deps.store.strategies.versions(id);
  }

  // ---- connections -------------------------------------------------------------------------

  async listConnections(strategyId?: string) {
    const [connections, strategies] = await Promise.all([this.deps.store.connections.list(strategyId), this.deps.store.strategies.list()]);
    const products = new Map((await this.deps.store.products.list({ ids: [...new Set(connections.map((c) => c.productId))] })).map((p) => [p.id, p]));
    const names = new Map(strategies.map((s) => [s.id, s.name]));
    return connections.map((c) => ({ ...c, strategyName: names.get(c.strategyId) ?? '—', product: products.get(c.productId) ?? null }));
  }

  async getConnection(id: string): Promise<V2Connection> {
    const c = await this.deps.store.connections.get(id);
    if (!c) throw new V2ServiceError(404, 'Connection not found');
    return c;
  }

  private async checkConnection(strategyId: string, productId: string, config: ConnectionConfig, forEnable: boolean) {
    const [s, p, settings] = await Promise.all([this.getStrategy(strategyId), this.deps.store.products.get(productId), this.deps.store.settings.get()]);
    const status = this.channels.status(settings);
    const issues = validateConnection(s.definition, p, config, {
      channelsConfigured: { telegram: status.telegram.configured, email: status.email.configured },
      forEnable,
    });
    return { strategy: s, product: p, issues };
  }

  async validateConnection(strategyId: string, productId: string, config: ConnectionConfig) {
    const { issues } = await this.checkConnection(strategyId, productId, config, false);
    return { issues, valid: !hasErrors(issues) };
  }

  /** Connect one strategy to several products at once (one connection each). */
  async createConnections(strategyId: string, productIds: string[], config: ConnectionConfig): Promise<V2Connection[]> {
    const existing = await this.deps.store.connections.list(strategyId);
    const out: V2Connection[] = [];
    const problems: ValidationIssue[] = [];
    for (const productId of [...new Set(productIds)]) {
      if (existing.some((c) => c.productId === productId)) {
        problems.push({ path: productId, message: `${productId} is already connected to this strategy`, severity: 'error' });
        continue;
      }
      const { issues } = await this.checkConnection(strategyId, productId, config, false);
      const errs = issues.filter((i) => i.severity === 'error');
      if (errs.length) problems.push(...errs.map((i) => ({ ...i, message: `${productId}: ${i.message}` })));
    }
    if (problems.length) throw new V2ServiceError(400, 'Some products can’t be connected', problems);
    for (const productId of [...new Set(productIds)]) out.push(await this.deps.store.connections.create(strategyId, productId, config));
    return out;
  }

  async updateConnection(id: string, config: ConnectionConfig): Promise<V2Connection> {
    const c = await this.getConnection(id);
    const { issues } = await this.checkConnection(c.strategyId, c.productId, config, c.enabled);
    if (hasErrors(issues)) throw new V2ServiceError(400, 'The connection has errors', issues);
    const out = await this.deps.store.connections.update(id, config);
    await this.deps.store.units.clear(id);
    return out!;
  }

  async enableConnection(id: string): Promise<V2Connection> {
    const c = await this.getConnection(id);
    const { issues } = await this.checkConnection(c.strategyId, c.productId, c.config, true);
    if (hasErrors(issues)) throw new V2ServiceError(400, 'Fix these before switching on', issues);
    await this.deps.store.units.clear(id);
    return (await this.deps.store.connections.setEnabled(id, true, new Date(this.now()).toISOString()))!;
  }

  async disableConnection(id: string): Promise<V2Connection> {
    await this.getConnection(id);
    const out = await this.deps.store.connections.setEnabled(id, false, new Date(this.now()).toISOString());
    for (const u of await this.deps.store.units.list(id)) await this.deps.store.units.upsert({ ...u, state: 'DISABLED' });
    return out!;
  }

  /**
   * Switch every connection of a strategy on or off in one go. Switching on checks each one exactly like a
   * single switch-on (legs available, expiry listed, alert channels configured); those that fail are
   * reported and stay off, the rest change.
   */
  async setStrategyConnections(strategyId: string, enabled: boolean): Promise<{ changed: number; unchanged: number; failed: Array<{ connectionId: string; productId: string; message: string }> }> {
    const s = await this.getStrategy(strategyId);
    const { store } = this.deps;
    const all = await store.connections.list(strategyId);
    const todo = all.filter((c) => c.enabled !== enabled);
    const failed: Array<{ connectionId: string; productId: string; message: string }> = [];
    let ok = todo;
    if (enabled && todo.length) {
      const [products, settings] = await Promise.all([store.products.list({ ids: [...new Set(todo.map((c) => c.productId))] }), store.settings.get()]);
      const byId = new Map(products.map((p) => [p.id, p]));
      const status = this.channels.status(settings);
      ok = [];
      for (const c of todo) {
        const errors = validateConnection(s.definition, byId.get(c.productId) ?? null, c.config, {
          channelsConfigured: { telegram: status.telegram.configured, email: status.email.configured },
          forEnable: true,
        }).filter((i) => i.severity === 'error');
        if (errors.length) failed.push({ connectionId: c.id, productId: c.productId, message: errors.map((e) => e.message).join('; ') });
        else ok.push(c);
      }
    }
    const ids = ok.map((c) => c.id);
    if (ids.length) {
      const at = new Date(this.now()).toISOString();
      if (enabled) await store.units.clearMany(ids); // same as a single switch-on: start fresh
      await store.connections.setEnabledMany(ids, enabled, at);
      if (!enabled) await store.units.disableMany(ids);
    }
    return { changed: ids.length, unchanged: all.length - todo.length, failed };
  }

  async removeConnection(id: string): Promise<void> {
    if (!(await this.deps.store.connections.remove(id))) throw new V2ServiceError(404, 'Connection not found');
  }

  units(connectionId: string) {
    return this.deps.store.units.list(connectionId);
  }

  /** The contracts a strategy + product + settings resolve to right now, with live quotes. */
  async previewConnection(input: { strategyId?: string; definition?: StrategyDefinition; productId: string; config: ConnectionConfig }) {
    const definition = input.definition ?? (input.strategyId ? (await this.getStrategy(input.strategyId)).definition : undefined);
    if (!definition) throw new V2ServiceError(400, 'strategyId or definition is required');
    const product = await this.product(input.productId);
    const now = this.now();
    const today = istDate(now);
    const all = await this.deps.products.instruments(product.id, now);
    const errors = incompatibility(definition, product);
    const ref = atmReference(definition, all, input.config, today);
    let price: number | undefined;
    if (ref) {
      try {
        price = (await this.deps.provider.getLtp([ref])).get(ref.token);
      } catch (err) {
        errors.push(`Live price unavailable: ${msg(err)}`);
      }
    }
    const res = resolveUnits(definition, product.id, all, input.config, price, today);
    const quotes: Record<string, Quote> = {};
    const insts = res.units.flatMap(unitInstruments);
    if (insts.length) {
      try {
        const q = await this.deps.provider.getQuotes(insts);
        for (const i of insts) {
          const v = q.get(i.token);
          if (v) quotes[i.id] = v;
        }
      } catch (err) {
        res.notes.push(`Quotes unavailable: ${msg(err)}`);
      }
    }
    return { ...res, errors: [...errors, ...res.errors], quotes, product };
  }

  // ---- explain / compare ------------------------------------------------------------------

  async explainConnection(id: string) {
    const c = await this.getConnection(id);
    const [s, p] = await Promise.all([this.getStrategy(c.strategyId), this.product(c.productId)]);
    // The connection's watch window, as its alerts follow it.
    const watch = await Promise.all([this.deps.store.paper.getPlan(s.id), this.deps.store.paper.getOverride(c.id)])
      .then(([plan, override]) => effectivePlan(plan ?? defaultPaperPlan(s.definition), override))
      .catch(() => undefined);
    return this.tools.explain({ definition: s.definition, strategyId: s.id, version: s.version, product: p, config: c.config, connectionId: c.id, enabledAt: c.enabledAt, watch });
  }

  async explainDraft(input: { definition: StrategyDefinition; productId: string; config?: ConnectionConfig }) {
    const p = await this.product(input.productId);
    const issues = incompatibility(input.definition, p);
    if (issues.length) throw new V2ServiceError(400, issues.join('; '));
    return this.tools.explain({ definition: input.definition, product: p, config: input.config ?? DEFAULT_CONFIG });
  }

  /** Compare and Backtest replay Kite's candles: without a login they would only collect errors. */
  private async requireKite(what: string): Promise<void> {
    if (!(await this.deps.provider.isConnected())) throw new V2ServiceError(409, `Kite isn’t logged in, so there are no candles to ${what} on. Log in to Kite (Connect Kite in the top bar), then run it again.`);
  }

  async compare(input: { strategyId?: string; definition?: StrategyDefinition } & CompareRequest) {
    const definition = input.definition ?? (input.strategyId ? (await this.getStrategy(input.strategyId)).definition : undefined);
    if (!definition) throw new V2ServiceError(400, 'strategyId or definition is required');
    // Compare answers in one request, so it stays small (backtests run as jobs, without limits).
    const tf = definition.evaluation.triggerTimeframe;
    if ((Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 + 1 > COMPARE_MAX_DAYS[tf]) throw new V2ServiceError(400, `Comparisons on ${TIMEFRAME[tf].label} candles are limited to ${COMPARE_MAX_DAYS[tf]} days`);
    if (new Set(input.products).size > COMPARE_MAX_PRODUCTS) throw new V2ServiceError(400, `Compare at most ${COMPARE_MAX_PRODUCTS} products at a time`);
    await this.requireKite('compare');
    // A saved strategy's alerts follow its plan's watch window.
    const watch = input.watch ?? (input.strategyId ? await this.paperPlan(input.strategyId).catch(() => undefined) : undefined);
    try {
      return await this.tools.compare(definition, { ...input, watch });
    } catch (err) {
      if (/limited to|must be on or before|at least one|at most/.test(msg(err))) throw new V2ServiceError(400, msg(err));
      throw err;
    }
  }

  // ---- alerts / signals / scanner ----------------------------------------------------------

  /** Newest first, a page at a time (`before` = the last row's cursor). */
  alerts(q: AlertQuery = {}) {
    const { from, to, before, ...rest } = q;
    return this.deps.store.alerts.list({ ...rest, ...istRange(from, to), before: cursor(before), limit: Math.min(q.limit ?? 200, 1000) });
  }

  /** One alert in full (with its condition trace). */
  async alert(id: string): Promise<V2Alert> {
    const a = await this.deps.store.alerts.get(id);
    if (!a) throw new V2ServiceError(404, 'Alert not found');
    return a;
  }

  /** New alerts since `after` (ISO) — small rows, polled by the app's alarm. */
  alertFeed(after: string | null, limit = 25) {
    return this.deps.store.alerts.feed(after, Math.min(limit, 100));
  }

  async acknowledge(id: string): Promise<V2Alert> {
    const a = await this.deps.store.alerts.get(id);
    if (!a) throw new V2ServiceError(404, 'Alert not found');
    const out = await this.deps.store.alerts.acknowledge(id, new Date(this.now()).toISOString());
    const unit = await this.deps.store.units.get(a.connectionId, a.unit.key);
    if (unit && unit.state !== 'DISABLED') await this.deps.store.units.upsert({ ...unit, state: 'ACKNOWLEDGED' });
    return out!;
  }

  signals(q: SignalQuery = {}) {
    const { from, to, before, ...rest } = q;
    return this.deps.store.signals.list({ ...rest, ...istRange(from, to), before: cursor(before), limit: Math.min(q.limit ?? 200, 1000) });
  }

  /** How many alerts each strategy has under the other filters (the strategy choice itself ignored) — for the filter chips. */
  async alertCounts(q: AlertQuery = {}): Promise<{ counts: Record<string, number>; total: number }> {
    const { from, to, before: _b, limit: _l, strategyId: _s, strategyIds: _ss, ...rest } = q;
    const counts = await this.deps.store.alerts.countByStrategy({ ...rest, ...istRange(from, to) });
    return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
  }

  async signalCounts(q: SignalQuery = {}): Promise<{ counts: Record<string, number>; total: number }> {
    const { from, to, before: _b, limit: _l, strategyId: _s, strategyIds: _ss, ...rest } = q;
    const counts = await this.deps.store.signals.countByStrategy({ ...rest, ...istRange(from, to) });
    return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
  }

  scan(opts: ScanOptions = {}) {
    return this.scanner.runLocked(opts);
  }

  scanRuns(limit = 100) {
    return this.deps.store.scanRuns.list(Math.min(limit, 500));
  }

  // ---- backtest ----------------------------------------------------------------------------

  /** The strategy of a backtest request, after checking the request (and that Kite is logged in). */
  private async backtestStrategy(req: BacktestRequest): Promise<V2Strategy> {
    const s = await this.checkedBacktest(req);
    await this.requireKite('backtest');
    return s;
  }

  /** The request's strategy, its period and the plan's trailing rules checked (the same for both backtests). */
  private async checkedBacktest(req: BacktestRequest): Promise<V2Strategy> {
    const s = req.definition ? await this.unsavedStrategy(req.definition, req.strategyId) : await this.getStrategy(req.strategyId ?? '');
    if (req.from > req.to) throw new V2ServiceError(400, '“From” must be on or before “to”');
    this.checkPlan(s, req.plan);
    return s;
  }

  /**
   * A strategy built on the Backtest page and not saved: checked like a save would check it, tested as it is. With
   * `baseId` (unsaved changes to a saved strategy) it keeps that id, so its trades read as that strategy's.
   */
  private async unsavedStrategy(d: StrategyDefinition, baseId?: string): Promise<V2Strategy> {
    const issues = validateStrategy(d);
    if (hasErrors(issues)) throw new V2ServiceError(400, 'The strategy has errors', issues);
    const base = baseId ? await this.getStrategy(baseId) : null;
    const at = new Date(this.now()).toISOString();
    return { id: base?.id ?? UNSAVED_STRATEGY_ID, name: d.name.trim() || 'Unsaved strategy', version: base?.version ?? 0, definition: d, createdAt: base?.createdAt ?? at, updatedAt: at };
  }

  /**
   * A plan's watch window and Trailing SL, and its trailing rules with the same checks as the strategy's own
   * conditions — also while Trailing SL is off (a connection can switch it on, and they are kept for when it is).
   */
  private checkPlan(s: V2Strategy, plan: PaperPlan): void {
    const p = { ...normalizePlan(plan), rules: resolveRules(s.definition, normalizePlan(plan).rules) };
    const issue = watchWindowIssue(p) ?? trailingIssue(p);
    if (issue) throw new V2ServiceError(400, issue);
    this.checkRules(s, p.rules);
  }

  private checkRules(s: V2Strategy, rules: PaperPlan['rules']): void {
    for (const x of planConditions(rules)) {
      const issue = validateStrategy({ ...s.definition, expression: x.when }).find((i) => i.severity === 'error');
      if (issue) throw new V2ServiceError(400, `Trailing rules: ${issue.message}`);
    }
    for (const x of exitConditions(rules)) {
      const issue = validateStrategy({ ...s.definition, expression: x.when }).find((i) => i.severity === 'error');
      if (issue) throw new V2ServiceError(400, `Exit when…: ${issue.message}`);
    }
  }

  private backtestDeps() {
    return { store: this.deps.store, provider: this.deps.provider, tools: this.tools, now: () => this.now(), cache: this.candleCache };
  }

  /**
   * Where each product's candles come from (BacktestData). A strategy that reads contracts (an option or future
   * leg) on NSE / BSE products: the index / stock from Kite, every contract from Upstox, re-picked every candle —
   * when Upstox is set up and logged in. MCX (Upstox has none), spot-only strategies, and NSE / BSE without an
   * Upstox login: Kite only (today's contracts, strikes fixed). The page shows the same before running; the result
   * says it per product — never a silent switch.
   */
  async backtestRoute(s: V2Strategy, productIds: string[]): Promise<{ split: string[]; kite: string[]; notes: string[]; upstox: OptionsHistory | null }> {
    const ids = [...new Set(productIds)];
    const readsContracts = s.definition.legs.some((l) => l.kind !== 'SPOT');
    if (!readsContracts) return { split: [], kite: ids, notes: [], upstox: null };
    const products = new Map((await this.deps.store.products.list({ ids })).map((p) => [p.id, p]));
    const symbol = (id: string) => products.get(id)?.symbol ?? id.split(':')[1] ?? id;
    const mcx = ids.filter((id) => (products.get(id)?.market ?? (id.startsWith('MCX:') ? 'MCX' : 'NSE')) === 'MCX');
    const nse = ids.filter((id) => !mcx.includes(id));
    const notes: string[] = [];
    if (mcx.length) notes.push(`${mcx.map(symbol).join(', ')}: Kite only — Upstox has no MCX contracts, so today’s contracts with their strikes fixed at the start (Kite has no candles for expired ones).`);
    const up = await this.upstoxReady();
    if ('why' in up) {
      if (nse.length) notes.push(`${nse.map(symbol).join(', ')}: Kite only — ${up.why} So today’s contracts with their strikes fixed at the start; connect Upstox for contracts as they were listed (expired ones included), re-picked every candle.`);
      return { split: [], kite: ids, notes, upstox: null };
    }
    return { split: nse, kite: mcx, notes, upstox: up.history };
  }

  /** Upstox's history when it is set up and logged in, else why not (a sentence). */
  private async upstoxReady(): Promise<{ history: OptionsHistory } | { why: string }> {
    const o = this.deps.options;
    if (!o) return { why: 'Upstox isn’t set up on this server.' };
    const c = await o.status();
    if (!c.connected) return { why: `Upstox isn’t logged in${c.lastError ? ` (${c.lastError.replace(/\.$/, '')})` : ''}.` };
    return { history: o.history };
  }

  /** The history of a run's NSE / BSE products: the index / stock from Kite (through the candle cache), every contract from Upstox. */
  private async splitHistory(upstox: OptionsHistory, stats: BacktestRun['stats']): Promise<SplitHistory> {
    const cals = calendars(await this.deps.store.calendar.list());
    const kite = this.candleCache.wrap(this.deps.provider, cals, () => this.now(), stats);
    return new SplitHistory(upstox, { instruments: (productId) => this.deps.store.instruments.forProduct(productId), candles: (q) => kite.getHistoricalCandles(q) });
  }

  /** The Co-pilot’s straddle backtest: an NSE / BSE product’s history (the index from Kite, every option from Upstox), or why not. */
  async straddleSource(productId: string): Promise<{ history: OptionsHistory; cal: MarketCalendar; product: V2Product } | { why: string }> {
    const [product] = await this.deps.store.products.list({ ids: [productId] });
    if (!product) return { why: 'That product isn’t in the list — sync products first.' };
    if (product.market === 'MCX') return { why: 'Upstox has no expired MCX contracts, so the straddle backtest covers NSE / BSE products only.' };
    if (!product.hasOptions) return { why: `${product.symbol} has no options.` };
    const up = await this.upstoxReady();
    if ('why' in up) return up;
    const history = await this.splitHistory(up.history, { fetched: 0, cached: 0 });
    return { history, cal: calendars(await this.deps.store.calendar.list()).NSE, product };
  }

  /** Run a backtest on its route: the NSE / BSE part re-picked on Kite + Upstox, the rest on Kite — one result. */
  private async runRouted(s: V2Strategy, req: BacktestRequest, route: Awaited<ReturnType<V2Service['backtestRoute']>>, run?: BacktestRun): Promise<BacktestResult> {
    const total = route.split.length + route.kite.length;
    const stats = run?.stats ?? { fetched: 0, cached: 0 };
    let offset = 0;
    // One progress bar over both parts: products done across them; trading only once every product is fetched.
    const part = (): BacktestRun => ({
      stats,
      checkpoint: () => run?.checkpoint(),
      progress: (p) => {
        const done = offset + p.done;
        run?.progress({ ...p, done, total, phase: p.phase === 'TRADES' && done < total ? 'CANDLES' : p.phase });
      },
    });
    const parts: BacktestResult[] = [];
    if (route.split.length && route.upstox) {
      const history = await this.splitHistory(route.upstox, stats);
      parts.push(await runOptionsBacktest({ store: this.deps.store, history, now: () => this.now(), check: (p) => history.check(p) }, s, { ...req, products: route.split }, part()));
      offset += route.split.length;
    }
    if (route.kite.length) parts.push(await runBacktest(this.backtestDeps(), s, { ...req, products: route.kite }, part()));
    const end = Math.min(this.now(), dateStartMs(req.to) + 86_400_000);
    const r = mergeBacktests(parts, end);
    return { ...r, notes: [...route.notes, ...r.notes] };
  }

  /** What the strategy would have made on these products with this money over past candles (nothing saved). */
  async backtest(req: BacktestRequest): Promise<BacktestResult> {
    const s = await this.backtestStrategy(req);
    const route = await this.backtestRoute(s, req.products);
    try {
      return await this.runRouted(s, req, route);
    } catch (err) {
      throw new V2ServiceError(400, msg(err));
    }
  }

  /** Start a backtest in the background (cancelling one still running); follow it with backtestJob. */
  async startBacktest(req: BacktestRequest): Promise<BacktestJob> {
    const s = await this.backtestStrategy(req);
    const route = await this.backtestRoute(s, req.products);
    const meta = { strategyId: s.id, strategyName: s.name, request: req, total: new Set(req.products).size };
    return this.backtestJobs.start(meta, (run) => this.runRouted(s, req, route, run));
  }

  backtestJob(id: string): BacktestJob {
    const job = this.backtestJobs.get(id);
    if (!job) throw new V2ServiceError(404, 'This backtest is no longer in memory (the app restarted, or it finished over an hour ago) — run it again');
    return job;
  }

  /** The latest backtest (running or finished within the hour), or null. */
  latestBacktestJob(): BacktestJob | null {
    return this.backtestJobs.latest();
  }

  cancelBacktest(id: string): BacktestJob {
    const job = this.backtestJobs.cancel(id);
    if (!job) throw new V2ServiceError(404, 'This backtest is no longer in memory');
    return job;
  }

  // ---- Upstox (every NSE / BSE contract a backtest reads) -----------------------------------------

  /** The Upstox login, for the Backtest page (not set up = configured false). */
  async optionsStatus(): Promise<OptionsSourceStatus> {
    if (!this.deps.options) return { source: 'UPSTOX', configured: false, connected: false, lastError: 'UPSTOX_API_KEY, UPSTOX_API_SECRET and UPSTOX_REDIRECT_URI are not all set on the server.' };
    return this.deps.options.status();
  }

  async optionsLogout(): Promise<{ ok: true }> {
    await this.deps.options?.logout();
    return { ok: true };
  }

  // ---- paper trading -----------------------------------------------------------------------

  /** The strategy's paper plan (the preferred defaults, switched on, when it has none yet), rules matched to its current groups. */
  async paperPlan(strategyId: string): Promise<PaperPlan> {
    return paperTables(async () => {
      const s = await this.getStrategy(strategyId);
      const plan = await this.deps.store.paper.getPlan(strategyId);
      return plan ? { ...normalizePlan(plan), rules: resolveRules(s.definition, normalizePlan(plan).rules) } : defaultPaperPlan(s.definition);
    });
  }

  async savePaperPlan(strategyId: string, plan: PaperPlan): Promise<PaperPlan> {
    return paperTables(async () => {
      const s = await this.getStrategy(strategyId);
      this.checkPlan(s, plan);
      return this.deps.store.paper.savePlan(strategyId, { ...normalizePlan(plan), rules: resolveRules(s.definition, normalizePlan(plan).rules) });
    });
  }

  /** Results for trades entered since `from` (IST date; all when absent), optionally one strategy's. */
  /** Every closed paper trade — read again only when one closed or trades were deleted. */
  private async closedTrades(): Promise<PaperTrade[]> {
    const version = await this.deps.store.paper.closedVersion();
    if (this.closedCache?.version !== version) this.closedCache = { version, trades: await this.deps.store.paper.listTrades({ status: 'CLOSED', limit: 50_000 }) };
    return this.closedCache.trades;
  }

  /** Paper trades by strategy / connection / entered since: closed ones from what was read before, open ones fresh. */
  private async paperTradesFor(q: PaperQuery): Promise<PaperTrade[]> {
    const since = istRange(q.from).since;
    const keep = (t: PaperTrade) =>
      (!q.strategyId || t.strategyId === q.strategyId) && (!q.strategyIds?.length || q.strategyIds.includes(t.strategyId)) && (!q.connectionId || t.connectionId === q.connectionId) && (!since || t.entryAt >= since);
    const [closed, open] = await Promise.all([
      q.status === 'OPEN' ? Promise.resolve([]) : this.closedTrades(),
      q.status === 'CLOSED' ? Promise.resolve([]) : this.deps.store.paper.listTrades({ status: 'OPEN', strategyId: q.strategyId, connectionId: q.connectionId, since, limit: 5_000 }),
    ]);
    return [...open.filter(keep), ...closed.filter(keep)].sort(newestFirst((t) => t.entryAt));
  }

  /** Results for the trades matching the filters (all when none); connections are narrowed the same way. */
  async paperSummary(q: PaperQuery = {}): Promise<PaperSummary> {
    return paperTables(async () => {
      const { store } = this.deps;
      const [raw, strategies, connections, plans, overrides] = await Promise.all([
        this.paperTradesFor({ ...q, status: undefined }),
        store.strategies.list(),
        store.connections.list(),
        store.paper.listPlans(),
        store.paper.listOverrides(),
      ]);
      const scope = await this.paperScope(q, strategies, [...raw.map((t) => t.productId), ...connections.map((c) => c.productId)]);
      return paperSummary({
        trades: raw.filter(scope.trade),
        strategies,
        connections: connections.filter((c) => (!q.connectionId || c.id === q.connectionId) && (!q.strategyIds?.length || q.strategyIds.includes(c.strategyId)) && scope.product(c.productId, c.strategyId)),
        plans,
        overrides,
        now: this.now(),
        from: q.from ?? null,
        strategyId: q.strategyId,
        strategyIds: q.strategyIds,
      });
    });
  }

  /** What a paper filter keeps: products (type, market, symbol, the strategy's timeframe) and trades (also period end, side, group). */
  private async paperScope(q: PaperQuery, strategies: V2Strategy[], productIds: string[]) {
    const needProducts = !!(q.kinds?.length || q.markets?.length);
    const products = needProducts ? new Map((await this.deps.store.products.list({ ids: [...new Set(productIds)] })).map((p) => [p.id, p])) : new Map<string, V2Product>();
    const tf = new Map(strategies.map((s) => [s.id, s.definition.evaluation.triggerTimeframe]));
    const until = istRange(undefined, q.to).until;
    const search = q.search?.trim().toLowerCase();
    const product = (productId: string, strategyId: string) => {
      const p = products.get(productId);
      return (
        (!q.kinds?.length || (!!p && q.kinds.includes(p.kind))) &&
        (!q.markets?.length || (!!p && q.markets.includes(p.market))) &&
        (!search || (productId.split(':')[1] ?? '').toLowerCase().includes(search)) &&
        (!q.timeframes?.length || q.timeframes.includes(tf.get(strategyId)!))
      );
    };
    const trade = (t: PaperTrade) =>
      product(t.productId, t.strategyId) && (!until || t.entryAt < until) && (!q.sides?.length || q.sides.includes(t.side)) && (!q.groups?.length || (t.group !== null && q.groups.includes(t.group)));
    return { product, trade };
  }

  /** Every strategy's paper plan (defaults where none is saved) and every connection's own values — for the settings chips. */
  async paperSettings(): Promise<{ plans: Record<string, PaperPlan>; overrides: Record<string, PaperOverride> }> {
    return paperTables(async () => {
      const { store } = this.deps;
      const [strategies, plans, overrides] = await Promise.all([store.strategies.list(), store.paper.listPlans(), store.paper.listOverrides()]);
      const saved = new Map(plans.map((p) => [p.strategyId, p.plan]));
      return {
        plans: Object.fromEntries(strategies.map((s) => [s.id, saved.get(s.id) ? { ...normalizePlan(saved.get(s.id)!), rules: resolveRules(s.definition, normalizePlan(saved.get(s.id)!).rules) } : defaultPaperPlan(s.definition)])),
        overrides: Object.fromEntries(overrides.map((o) => [o.connectionId, o.override])),
      };
    });
  }

  /** A connection's own paper values (empty = follow the strategy). */
  async saveConnectionPaper(connectionId: string, override: PaperOverride): Promise<{ override: PaperOverride | null }> {
    return paperTables(async () => {
      const c = await this.getConnection(connectionId);
      const clean = Object.fromEntries(Object.entries(override).filter(([, v]) => v !== undefined)) as PaperOverride;
      const s = await this.getStrategy(c.strategyId);
      const eff = effectivePlan((await this.deps.store.paper.getPlan(s.id)) ?? defaultPaperPlan(s.definition), clean);
      const rules = resolveRules(s.definition, eff.rules);
      const issue = watchWindowIssue(eff) ?? trailingIssue({ ...eff, rules });
      if (issue) throw new V2ServiceError(400, issue);
      if (eff.trailing) this.checkRules(s, rules);
      return { override: await this.deps.store.paper.saveOverride(connectionId, clean) };
    });
  }

  /** Newest entry first, a page at a time (`before` = the last trade's cursor); `result` = winners / losers. */
  async paperTrades(q: PaperQuery = {}): Promise<PaperTrade[]> {
    return paperTables(async () => {
      const limit = Math.min(q.limit ?? 500, 50_000);
      const after = cursor(q.before);
      const filtered = !!(q.kinds?.length || q.markets?.length || q.search?.trim() || q.timeframes?.length || q.to || q.sides?.length || q.groups?.length);
      const list = await this.paperTradesFor(q);
      const scope = filtered ? await this.paperScope(q, await this.deps.store.strategies.list(), list.map((t) => t.productId)) : null;
      const keep = (t: PaperTrade) =>
        (!scope || scope.trade(t)) &&
        (!q.result || (q.result === 'win' ? (t.netPnl ?? 0) > 0 : (t.netPnl ?? 0) < 0)) &&
        (!after || olderThan(t.entryAt, t.id, after));
      return list
        .filter(keep)
        .slice(0, limit)
        .map((t) => (t.status === 'OPEN' ? { ...t, openPnl: unrealizedPnl(t) } : t));
    });
  }

  /** Paper trades per strategy under the other filters (the strategy choice itself ignored) — for the filter chips. */
  async paperCounts(q: PaperQuery = {}): Promise<{ counts: Record<string, number>; total: number }> {
    return paperTables(async () => {
      const { strategyId: _s, strategyIds: _ss, before: _b, limit: _l, ...rest } = q;
      const list = await this.paperTradesFor(rest);
      const filtered = !!(rest.kinds?.length || rest.markets?.length || rest.search?.trim() || rest.timeframes?.length || rest.to || rest.sides?.length || rest.groups?.length);
      const scope = filtered ? await this.paperScope(rest, await this.deps.store.strategies.list(), list.map((t) => t.productId)) : null;
      const counts: Record<string, number> = {};
      for (const t of list) if ((!scope || scope.trade(t)) && (!rest.result || (rest.result === 'win' ? (t.netPnl ?? 0) > 0 : (t.netPnl ?? 0) < 0))) counts[t.strategyId] = (counts[t.strategyId] ?? 0) + 1;
      return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
    });
  }

  /**
   * A paper trade's price path for its story, from Kite's 1-minute candles: entry to exit (now, while open) and a
   * little after. Null when Kite has none (it doesn't keep expired contracts' candles).
   */
  async paperTradePath(id: string): Promise<TradePath | null> {
    const t = await paperTables(async () => (await this.paperTradesFor({})).find((x) => x.id === id));
    if (!t) throw new V2ServiceError(404, 'No paper trade with that id (it may have been deleted)');
    await this.requireKite('show this trade’s prices');
    const now = this.now();
    const entry = Date.parse(t.entryAt);
    const exit = t.exitAt ? Date.parse(t.exitAt) : null;
    const until = exit === null ? now : Math.min(now, exit + Math.max(DAY_MS, (exit - entry) / 2));
    try {
      const rows = await this.deps.provider.getHistoricalCandles({ instrument: t.instrument, interval: '1m', from: istDate(entry), to: istDate(until) });
      return tradePath(rows, entry, exit) ?? null;
    } catch {
      return null;
    }
  }

  async closePaperTrade(id: string): Promise<PaperTrade> {
    return paperTables(async () => {
      const t = await this.paper.closeManual(id);
      if (!t) throw new V2ServiceError(404, 'No open paper trade with that id (it may have closed already)');
      return t;
    });
  }

  async resetPaper(strategyId: string): Promise<{ deleted: number }> {
    return paperTables(async () => {
      await this.getStrategy(strategyId);
      return { deleted: await this.deps.store.paper.reset(strategyId) };
    });
  }

  // ---- settings / calendar / channels ------------------------------------------------------

  settings() {
    return this.deps.store.settings.get();
  }

  /** Destinations and limits. How long history is kept is changed only with setHistoryDays (it deletes). */
  async saveSettings(s: Omit<V2Settings, 'historyDays'>) {
    const current = await this.deps.store.settings.get();
    return this.deps.store.settings.save({ ...s, historyDays: current.historyDays });
  }

  // ---- database: size, history kept, records waiting ------------------------------------------

  async databaseInfo(): Promise<DatabaseInfo> {
    const [size, settings] = await Promise.all([this.deps.store.maintenance.size(), this.deps.store.settings.get()]);
    return { ...size, historyDays: settings.historyDays, pending: this.deps.store.pendingWrites?.() ?? null, paperBook: await this.paperBookStatus(), lastPrune: this.lastPrune };
  }

  // ---- paper: the end-of-day sync -----------------------------------------------------------------

  /** Paper trades waiting on this computer for the end-of-day sync (null when the store saves them at once). */
  async paperBookStatus(): Promise<PaperBookStatus | null> {
    const book = this.deps.store.paperBook?.();
    if (!book) return null;
    const waiting = book.waiting + book.pricesWaiting > 0;
    // The holidays come from the database; while it can't be reached, the usual weekday sessions.
    const entries = waiting ? await this.deps.store.calendar.list().catch((): CalendarEntry[] => []) : [];
    const next = waiting ? nextPaperSyncPoint(calendars(entries), this.now()) : null;
    return { ...book, nextSyncAt: next === null ? null : new Date(next).toISOString() };
  }

  /**
   * Called every minute by the app: after each market's close (NSE 15:30, MCX 23:30 / 23:55, + a few minutes for
   * the square-off and expiry closes) the paper trades kept on this computer go to the database — and at start when
   * a close passed while the app was off. Due when something changed before the latest close, or an open trade's
   * price changed and nothing was synced since that close. A failed sync is tried again after a few minutes;
   * nothing is lost meanwhile (the trades stay in the file). Null when nothing was due.
   */
  async syncPaperIfDue(): Promise<PaperSyncResult | null> {
    const { store } = this.deps;
    const book = store.paperBook?.();
    if (!book || !store.syncPaper || (!book.waiting && !book.pricesWaiting)) return null;
    const now = this.now();
    const point = lastPaperSyncPoint(calendars(await store.calendar.list().catch((): CalendarEntry[] => [])), now);
    if (point === null) return null;
    const changed = book.oldestAt !== null && Date.parse(book.oldestAt) <= point;
    const prices = book.pricesWaiting > 0 && (book.lastSyncAt === null || Date.parse(book.lastSyncAt) < point);
    if (!changed && !prices) return null;
    if (this.paperSyncFailedAt !== null && now - this.paperSyncFailedAt < PAPER_SYNC_RETRY_MS) return null;
    try {
      const out = await store.syncPaper();
      this.paperSyncFailedAt = null;
      return out;
    } catch (err) {
      this.paperSyncFailedAt = now;
      throw err;
    }
  }

  /** Keep alerts, signals and closed paper trades for `days` (null = everything). Older ones are deleted now and then daily. */
  async setHistoryDays(days: number | null): Promise<DatabaseInfo> {
    const current = await this.deps.store.settings.get();
    await this.deps.store.settings.save({ ...current, historyDays: days });
    this.prunedDay = null;
    if (days !== null) await this.pruneHistory();
    return this.databaseInfo();
  }

  /** Once a day (called hourly by the app): delete history older than the chosen period. Nothing when everything is kept. */
  async dailyHousekeeping(): Promise<PruneResult | null> {
    const today = istDate(this.now());
    if (this.prunedDay === today) return null;
    const { historyDays } = await this.deps.store.settings.get();
    if (historyDays === null) return null;
    return this.pruneHistory();
  }

  private async pruneHistory(): Promise<PruneResult | null> {
    const { historyDays } = await this.deps.store.settings.get();
    if (historyDays === null) return null;
    const now = this.now();
    const out = await this.deps.store.maintenance.prune(new Date(now - historyDays * 86_400_000).toISOString());
    this.prunedDay = istDate(now);
    this.closedCache = null;
    this.lastPrune = { at: new Date(now).toISOString(), ...out };
    return out;
  }

  calendarEntries() {
    return this.deps.store.calendar.list();
  }

  async saveCalendar(entries: CalendarEntry[]) {
    const keys = entries.map((e) => `${e.market}|${e.date}`);
    if (new Set(keys).size !== keys.length) throw new V2ServiceError(400, 'Each market + date may appear only once');
    await this.deps.store.calendar.replaceAll(entries);
    return this.deps.store.calendar.list();
  }

  async channelStatus() {
    return this.channels.status(await this.deps.store.settings.get());
  }

  /** Sends another section's message (Equity alerts) over the chosen channels — the same chats and recipients as these alerts. */
  async deliverMessage(message: { subject: string; text: string; html: string }, wanted: { telegram: boolean; email: boolean }) {
    return (await deliver(this.channels, await this.deps.store.settings.get(), wanted, message, this.now)).deliveries;
  }

  async testChannel(name: ChannelName) {
    const settings = await this.deps.store.settings.get();
    const ch = this.channels.channel(name, settings);
    if (!ch) throw new V2ServiceError(400, this.channels.status(settings)[name].detail);
    const text = `✅ Algo Hunt · V2 test message (${name}) — ${new Date(this.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
    const results = ((await ch.send({ subject: 'Algo Hunt · V2 test', text, html: `<p>${text}</p>` })) ?? [{}]).map((r) => ({ target: r.target, ok: !r.error, error: r.error }));
    if (results.every((r) => !r.ok)) throw new V2ServiceError(400, results.map((r) => (r.target ? `${r.target}: ${r.error}` : r.error)).join(' · '));
    return { ok: results.every((r) => r.ok), results };
  }

  private botCache: { at: number; info: { username: string; name: string; verified: boolean } } | null = null;

  /** The Telegram bot people should open and press Start on (looked up from the token, else the default bot). */
  async telegramBot(): Promise<{ username: string; name: string; verified: boolean }> {
    const now = this.now();
    if (this.botCache && now - this.botCache.at < 10 * 60_000) return this.botCache.info;
    const token = getConfig().telegramBotToken;
    let info = { username: DEFAULT_TELEGRAM_BOT, name: 'Algo Hunt', verified: false };
    if (token) {
      try {
        info = { ...(await telegramBotInfo(token)), verified: true };
      } catch {
        /* offline / bad token — show the default bot */
      }
    }
    this.botCache = { at: now, info };
    return info;
  }

  /** Chats that recently messaged the Telegram bot (people who pressed Start, groups it was added to). */
  async telegramRecentChats() {
    const token = getConfig().telegramBotToken;
    if (!token) throw new V2ServiceError(400, 'TELEGRAM_BOT_TOKEN is not set on the server');
    try {
      return await recentTelegramChats(token);
    } catch (err) {
      throw new V2ServiceError(400, msg(err));
    }
  }
}
