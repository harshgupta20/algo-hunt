/**
 * Keeps every stock's daily candles on this computer and current, so scans don't wait for Kite (candles.ts,
 * candleStore.ts). Runs by itself while the app is open and Kite is logged in: after each session finishes, every
 * stock not yet compared with Kite for it gets one small update (or, the first time, its whole scan window — three
 * Kite requests). Order: the stocks of your alerts, NIFTY 500, the other NSE stocks, indices, BSE-only companies,
 * then BSE listings of NSE companies.
 *
 * It gives way: while a backtest, scan or alert check is running it waits (their Kite requests go first), and during
 * market hours it takes at most about one request a second, leaving the rest of Kite's ~3 a second to the F&O live
 * worker. Ten failures in a row (Kite logged out, the network down) stop it until the next minute's check.
 */
import type { EqCandleGroup, EqCandleStatus } from '@/shared/equity';
import { childLogger } from '../../utils/logger';
import { lastFinishedSession, type CandleCache, type CandleStats } from './candles';

const log = childLogger('equity');
const IST_MS = 5.5 * 3600_000;

export interface RefreshStock {
  token: number;
  symbol: string;
  group: EqCandleGroup;
}

export interface RefreshDeps {
  candles: CandleCache;
  /** Every stock and index, in the order to refresh. */
  stocks: () => Promise<RefreshStock[]>;
  kiteConnected: () => Promise<boolean>;
  /** A backtest, scan or alert check is running — the refresh waits. */
  busy: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const GROUP_LABEL: Record<EqCandleGroup, string> = { NSE: 'NSE stocks', INDICES: 'Indices', BSE: 'BSE stocks' };

/** NSE's trading hours on a weekday (09:00–15:40 IST, Kite's final candle included). */
export function marketHours(now: number): boolean {
  const t = new Date(now + IST_MS);
  const minute = t.getUTCHours() * 60 + t.getUTCMinutes();
  return t.getUTCDay() >= 1 && t.getUTCDay() <= 5 && minute >= 9 * 60 && minute < 15 * 60 + 40;
}

export class CandleRefresh {
  private running: Promise<void> | null = null;
  private stopped = false;
  private progress = { done: 0, total: 0, current: null as string | null, startedAt: 0 };
  private lastError: string | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly deps: RefreshDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Starts a pass when none is running (it ends at once when everything is current). */
  start(): Promise<void> {
    this.running ??= this.pass()
      .catch((err: unknown) => {
        this.lastError = err instanceof Error ? err.message : String(err);
        log.warn({ err: this.lastError }, 'candle refresh stopped');
      })
      .finally(() => {
        this.running = null;
        this.progress.current = null;
      });
    return this.running;
  }

  stop() {
    this.stopped = true;
  }

  private async pass() {
    if (!(await this.deps.kiteConnected())) return;
    const c = this.deps.candles;
    const todo = (await this.deps.stocks()).filter((s) => !c.ready(s.token));
    if (!todo.length) return;
    const session = lastFinishedSession(this.now());
    Object.assign(this.progress, { done: 0, total: todo.length, startedAt: this.now() });
    this.lastError = null;
    log.info({ stocks: todo.length, session }, 'updating stored candles');
    let failures = 0;
    let next = 0;
    let failed: Error | null = null;
    // Off-market a few stocks at a time keep Kite's ~3 requests a second busy (each request starts in its own slot);
    // in market hours one at a time, with a pause.
    const worker = async (lane: number) => {
      while (next < todo.length && !failed) {
        if (this.stopped || lastFinishedSession(this.now()) !== session) return;
        if (lane > 0 && marketHours(this.now())) return;
        while (this.deps.busy()) await this.sleep(1_000);
        if (next >= todo.length) return; // another lane took the last one meanwhile
        const s = todo[next++]!;
        if (!c.ready(s.token)) {
          this.progress.current = s.symbol;
          const stats: CandleStats = { fetched: 0, cached: 0 };
          try {
            await c.daily(s.token, c.storeFrom(), '9999-12-31', stats, { keep: false });
            failures = 0;
          } catch (err) {
            this.lastError = `${s.symbol}: ${err instanceof Error ? err.message : String(err)}`;
            if (++failures >= 10) failed = new Error(`10 stocks in a row failed — last: ${this.lastError}`);
          }
          if (marketHours(this.now())) await this.sleep(900);
        }
        this.progress.done++;
      }
    };
    await Promise.all([0, 1, 2].map(worker));
    if (failed) throw failed;
    if (next >= todo.length) log.info({ stocks: todo.length, session }, 'stored candles up to date');
  }

  /** How many stocks of each group are ready for the last finished session, and the pass in progress. */
  async status(kite: boolean): Promise<EqCandleStatus> {
    const stocks = await this.deps.stocks();
    const c = this.deps.candles;
    const groups = (['NSE', 'INDICES', 'BSE'] as const).map((g) => {
      const list = stocks.filter((s) => s.group === g);
      return { group: g, label: GROUP_LABEL[g], ready: list.filter((s) => c.ready(s.token)).length, total: list.length };
    });
    const p = this.progress;
    const left = p.total - p.done;
    const perStock = p.done ? (this.now() - p.startedAt) / p.done : null;
    return {
      session: lastFinishedSession(this.now()),
      kite,
      groups,
      running: this.running !== null && p.current !== null,
      current: p.current,
      etaSeconds: this.running && perStock ? Math.round((left * perStock) / 1000) : null,
      error: this.lastError,
    };
  }
}
