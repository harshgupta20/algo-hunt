/** The Co-pilot page's API: the account, its trades and activity, the settings, closing by hand and starting over. */
import { randomUUID } from 'node:crypto';
import type { V2Instrument, V2Product } from '@/shared/v2';
import type { CopilotSettingsInput, CopilotState, CopilotTrade } from '@/shared/v2/copilot';
import type { StraddleChart, StraddleJob, StraddleParams, StraddlePoint } from '@/shared/v2/straddle';
import type { MarketCalendar } from '../calendar/MarketCalendar';
import type { OptionsHistory } from '../data/OptionsHistory';
import type { V2DataProvider } from '../data/DataProvider';
import type { V2Store } from '../persistence/V2Store';
import { Copilot } from './Copilot';
import type { CopilotStore } from './store';
import { runStraddleBacktest, StraddleCancelled } from './straddleBacktest';

/** Where the straddle backtest reads its candles (V2Service.straddleSource). */
export type StraddleSource = (productId: string) => Promise<{ history: OptionsHistory; cal: MarketCalendar; product: V2Product } | { why: string }>;

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** Finished straddle backtests are kept this long (memory only). */
const KEEP_MS = 2 * 60 * 60_000;

export class CopilotError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'CopilotError';
  }
}

export class CopilotService {
  private readonly copilot: Copilot;

  /** Each job with the history it read and every instrument it asked candles of (a pair's chart is read again from them, from memory). */
  private readonly straddles = new Map<string, { job: StraddleJob; cancel: boolean; history: OptionsHistory; seen: Map<string, V2Instrument> }>();

  constructor(private readonly deps: { store: CopilotStore; v2: V2Store; provider: V2DataProvider; straddleSource?: StraddleSource; clock?: () => number }) {
    this.copilot = new Copilot({ store: deps.store, v2: deps.v2, now: () => this.now(), prices: (list) => deps.provider.getLtp(list) });
  }

  private now() {
    return this.deps.clock ? this.deps.clock() : Date.now();
  }

  async state(): Promise<CopilotState> {
    const { settings, trades, account } = await this.copilot.account();
    const events = await this.deps.store.events(100);
    return {
      settings,
      account,
      open: trades.filter((t) => t.status === 'OPEN'),
      closed: trades.filter((t) => t.status === 'CLOSED').slice(0, 300),
      events,
      now: this.now(),
    };
  }

  async saveSettings(input: CopilotSettingsInput): Promise<CopilotState> {
    const { store, v2 } = this.deps;
    const known = new Set((await v2.strategies.list()).map((s) => s.id));
    const before = await store.settings();
    const strategyIds = [...new Set(input.strategyIds)].filter((id) => known.has(id));
    await store.saveSettings({ ...before, ...input, strategyIds, startedAt: before.startedAt ?? new Date(this.now()).toISOString() });
    const changes = [
      before.enabled !== input.enabled ? (input.enabled ? 'switched on' : 'switched off (open trades are still managed)') : null,
      before.startingCapital !== input.startingCapital ? `starting capital ₹${input.startingCapital.toLocaleString('en-IN')}` : null,
      JSON.stringify(before.strategyIds) !== JSON.stringify(strategyIds) ? `manages ${strategyIds.length} strateg${strategyIds.length === 1 ? 'y' : 'ies'}` : null,
      JSON.stringify(before.rules) !== JSON.stringify(input.rules) || JSON.stringify(before.productKinds) !== JSON.stringify(input.productKinds) ? 'risk rules changed' : null,
    ].filter(Boolean);
    if (changes.length) await store.addEvent({ at: new Date(this.now()).toISOString(), kind: 'INFO', text: `Settings: ${changes.join(' · ')}` });
    return this.state();
  }

  async close(id: string): Promise<CopilotTrade> {
    const t = await this.copilot.closeManual(id);
    if (!t) throw new CopilotError('That trade is not open any more', 404);
    return t;
  }

  /** Delete every trade and the activity, and start the account again from its starting capital. */
  async startOver(): Promise<CopilotState> {
    const { store } = this.deps;
    if ((await store.listOpen()).length) throw new CopilotError('Close the open trades first — then start over', 409);
    const n = await store.clear();
    const at = new Date(this.now()).toISOString();
    await store.saveSettings({ ...(await store.settings()), startedAt: at });
    await store.addEvent({ at, kind: 'INFO', text: `Started over (${n} trade${n === 1 ? '' : 's'} deleted)` });
    return this.state();
  }

  // ---- the straddle backtest (a background job; one at a time, kept in memory) ----------------------

  /** Start a straddle backtest (a running one is cancelled). Fails at once when the data source isn’t ready. */
  async startStraddle(params: StraddleParams): Promise<StraddleJob> {
    if (!this.deps.straddleSource) throw new CopilotError('The straddle backtest isn’t available on this server', 503);
    const src = await this.deps.straddleSource(params.productId);
    if ('why' in src) throw new CopilotError(src.why, 409);
    for (const e of this.straddles.values()) if (e.job.status === 'RUNNING') e.cancel = true;
    for (const [id, e] of this.straddles) if (e.job.finishedAt !== null && this.now() - e.job.finishedAt > KEEP_MS) this.straddles.delete(id);
    const job: StraddleJob = { id: randomUUID(), status: 'RUNNING', startedAt: this.now(), finishedAt: null, done: 0, total: 1, phase: 'Starting', error: null, result: null };
    const seen = new Map<string, V2Instrument>();
    const inner = src.history;
    const history: OptionsHistory = {
      name: inner.name,
      contracts: (...a) => inner.contracts(...a),
      candles: (inst, ...rest) => {
        seen.set(inst.id, inst);
        return inner.candles(inst, ...rest);
      },
    };
    const entry = { job, cancel: false, history, seen };
    this.straddles.set(job.id, entry);
    const finish = (patch: Partial<StraddleJob>) => Object.assign(job, { finishedAt: this.now(), ...patch });
    void runStraddleBacktest(
      {
        ...src,
        history,
        now: () => this.now(),
        cancelled: () => entry.cancel,
        progress: (done, total, phase) => Object.assign(job, { done, total, phase }),
      },
      params,
    ).then(
      (result) => finish({ status: 'DONE', result, phase: 'Done' }),
      (err) => finish(err instanceof StraddleCancelled ? { status: 'CANCELLED', phase: 'Cancelled' } : { status: 'FAILED', error: msg(err), phase: 'Failed' }),
    );
    return job;
  }

  straddleJob(id: string): StraddleJob {
    const e = this.straddles.get(id);
    if (!e) throw new CopilotError('That backtest isn’t kept any more — run it again', 404);
    return e.job;
  }

  /** The latest job (the page picks it up again after a reload), or null. */
  latestStraddle(): StraddleJob | null {
    return [...this.straddles.values()].map((e) => e.job).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
  }

  /** The chart of one pair of a finished run (its index in result.main.cycles): the index and both legs, 15 minutes either side. */
  async straddleChart(id: string, n: number): Promise<StraddleChart> {
    const e = this.straddles.get(id);
    if (!e?.job.result) throw new CopilotError('That backtest isn’t kept any more — run it again', 404);
    const r = e.job.result;
    const cycle = r.main.cycles[n];
    if (!cycle) throw new CopilotError('No such pair in this backtest', 404);
    const spot = [...e.seen.values()].find((i) => i.kind === 'SPOT');
    const ce = e.seen.get(cycle.ceId);
    const pe = e.seen.get(cycle.peId);
    if (!spot || !ce || !pe) throw new CopilotError('The contracts of that pair aren’t kept any more — run it again', 404);
    const lo = (cycle.entryAt - 15 * 60_000) / 1000;
    const hi = (cycle.exitAt + 15 * 60_000) / 1000;
    const pick = (rows: Array<{ time: number; open: number; high: number; low: number; close: number }>): StraddlePoint[] =>
      rows.filter((c) => c.time >= lo && c.time < hi).sort((a, b) => a.time - b.time).map((c) => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close }));
    const [s, c, p] = await Promise.all([spot, ce, pe].map((i) => e.history.candles(i, '1m', cycle.day, cycle.day)));
    const stopLossUnit = r.params.stopLossUnit ?? 'POINTS';
    const targetUnit = r.params.targetUnit ?? 'POINTS';
    const trail = r.params.onLegStop === 'TRAIL_OTHER' ? { amount: r.params.trail, unit: r.params.trailUnit ?? 'POINTS' } : null;
    return { cycle, stopLoss: r.params.stopLoss, stopLossUnit, target: r.params.target, targetUnit, trail, spot: pick(s!), ce: pick(c!), pe: pick(p!) };
  }

  cancelStraddle(id: string): StraddleJob {
    const e = this.straddles.get(id);
    if (!e) throw new CopilotError('That backtest isn’t kept any more', 404);
    e.cancel = true;
    return e.job;
  }
}
