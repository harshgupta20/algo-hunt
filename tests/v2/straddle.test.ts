/** The Co-pilot's short-straddle backtest: stops close both legs, re-entry at the new ATM, target, square-off, grid. */
import { describe, expect, it } from 'vitest';
import type { V2Instrument, V2Product } from '../../src/shared/v2';
import { straddleCombos, straddleParamsSchema, straddleStopPrice, straddleTargetPoints, straddleTrailStop, type StraddleParams } from '../../src/shared/v2/straddle';
import { MarketCalendar } from '../../src/server/v2/calendar/MarketCalendar';
import type { ContractList, OptionsHistory } from '../../src/server/v2/data/OptionsHistory';
import type { RawCandle } from '../../src/server/v2/engine/candles';
import { runStraddleBacktest } from '../../src/server/v2/copilot/straddleBacktest';
import { CopilotService } from '../../src/server/v2/copilot/CopilotService';
import { MemoryCopilotStore } from '../../src/server/v2/copilot/store';
import { ist, MemoryV2Store, opt } from '../helpers/v2Fakes';

const DAY = '2026-06-02'; // a Tuesday
const EXPIRY = '2026-06-04';
const product: V2Product = { id: 'NSE:NIFTY', market: 'NSE', kind: 'INDEX', symbol: 'NIFTY', name: 'Nifty 50', hasSpot: true, hasFutures: true, hasOptions: true } as V2Product;
const spot: V2Instrument = { id: 'K:256265', token: 256265, exchange: 'NSE', productId: 'NSE:NIFTY', kind: 'SPOT', symbol: 'NIFTY 50', expiry: null, strike: null, lotSize: 1, tickSize: 0.05 };
const leg = (strike: number, kind: 'CE' | 'PE') => ({ ...opt('NSE:NIFTY', EXPIRY, strike, kind), lotSize: 75, tickSize: 0.05 });

/** Minutes 09:15 … 15:29 of DAY. */
const minutes: number[] = [];
for (let t = ist(DAY, '09:15'); t < ist(DAY, '15:30'); t += 60_000) minutes.push(t);
const hm = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(11, 16);

/** A flat candle at `close` (high = close unless given). */
const bar = (t: number, close: number, high = close, open = close): RawCandle => ({ time: t / 1000, open, high, low: Math.min(open, close), close, volume: 1 });

function fakeHistory(series: Map<string, (hhmm: string) => { close: number; high?: number; open?: number } | null>, contracts: V2Instrument[]): OptionsHistory & { asked: string[] } {
  const asked: string[] = [];
  return {
    name: 'fake',
    asked,
    async contracts(): Promise<ContractList> {
      return { spot, contracts, coveredFrom: '2026-01-01', gaps: [], notes: [] };
    },
    async candles(inst) {
      asked.push(inst.symbol);
      const f = series.get(inst.symbol);
      if (!f) return [];
      return minutes.flatMap((t) => {
        const v = f(hm(t));
        return v ? [bar(t, v.close, v.high ?? v.close, v.open ?? v.close)] : [];
      });
    },
  };
}

const params = (over: Partial<StraddleParams> = {}): StraddleParams =>
  straddleParamsSchema.parse({ productId: 'NSE:NIFTY', from: DAY, to: DAY, stopLoss: 30, target: null, slippage: 0, gridStops: [], gridTargets: [], ...over }) as StraddleParams;

const deps = (history: OptionsHistory) => ({ history, cal: new MarketCalendar('NSE', []), product, now: () => Date.parse('2026-06-10T06:00:00Z') });

describe('straddle backtest', () => {
  const contracts = [25800, 25900, 26000].flatMap((k) => [leg(k, 'CE'), leg(k, 'PE')]);
  const sym = (k: number, kind: 'CE' | 'PE') => leg(k, kind).symbol;

  it('a CE stop closes both legs, then sells the new ATM pair in the same minute, squared off at 14:45', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number } | null>([
      ['NIFTY 50', (h) => ({ close: h < '10:00' ? 25910 : 26010 })],
      [sym(25900, 'CE'), (h) => (h === '10:00' ? { close: 125, high: 131 } : { close: h < '10:00' ? 100 : 125 })],
      [sym(25900, 'PE'), (h) => ({ close: h < '10:00' ? 100 : 80 })],
      [sym(26000, 'CE'), () => ({ close: 90 })],
      [sym(26000, 'PE'), (h) => ({ close: h < '12:00' ? 95 : 70 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params());
    const [a, b] = r.main.cycles;
    expect(r.main.cycles).toHaveLength(2);
    expect(a).toMatchObject({ strike: 25900, ceIn: 100, peIn: 100, ceOut: 130, peOut: 80, reason: 'SL_CE', points: -10, quantity: 75, grossRs: -750 });
    expect(hm(a!.exitAt)).toBe('10:01');
    // Re-entered at once at the new ATM (index 26010 → 26000), at that minute's closes.
    expect(b).toMatchObject({ strike: 26000, ceIn: 90, peIn: 95, ceOut: 90, peOut: 70, reason: 'TIME', points: 25 });
    expect(hm(b!.entryAt)).toBe('10:01');
    expect(hm(b!.exitAt)).toBe('14:45');
    expect(a!.chargesRs).toBeGreaterThan(0);
    expect(r.main.summary).toMatchObject({ cycles: 2, stops: 1, timeExits: 1, points: 15 });
    expect(r.tested).toEqual([DAY]);
  });

  it('target on the combined profit; after a target it can stop for the day', async () => {
    const series = new Map<string, (h: string) => { close: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      [sym(25900, 'CE'), (h) => ({ close: h < '11:00' ? 100 : 80 })],
      [sym(25900, 'PE'), (h) => ({ close: h < '11:00' ? 100 : 85 })],
    ]);
    const stop = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ target: 30, afterTarget: 'STOP' }));
    expect(stop.main.cycles).toHaveLength(1);
    expect(stop.main.cycles[0]).toMatchObject({ reason: 'TARGET', points: 35 });
    const again = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ target: 30, afterTarget: 'REENTER' }));
    // Re-sold at 80 / 85, which never moves again → squared off at 14:45 for 0.
    expect(again.main.cycles.map((c) => c.reason)).toEqual(['TARGET', 'TIME']);
  });

  it('stop loss in % of each leg’s own sold premium', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      // CE sold at 100 → 30% stop at 130; a rise to 125 doesn't reach it. PE sold at 60 → 30% stop at 78, reached at 10:00.
      [sym(25900, 'CE'), (h) => ({ close: h < '10:00' ? 100 : 125 })],
      [sym(25900, 'PE'), (h) => (h === '10:00' ? { close: 70, high: 79 } : { close: h < '10:00' ? 60 : 70 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ stopLoss: 30, stopLossUnit: 'PCT', maxEntriesPerDay: 1 }));
    expect(r.main.cycles).toHaveLength(1);
    expect(r.main.cycles[0]).toMatchObject({ ceIn: 100, peIn: 60, ceOut: 125, peOut: 78, reason: 'SL_PE', points: -43 });
    // The same 30 in points: neither leg rises 30 points → no stop, squared off.
    const inPoints = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ stopLoss: 30, maxEntriesPerDay: 1 }));
    expect(inPoints.main.cycles[0]!.reason).toBe('TIME');
  });

  it('target in % of the premium collected', async () => {
    const series = new Map<string, (h: string) => { close: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      // Collected 200; at 11:00 the pair is worth 165 (35 points = 17.5%), at 12:00 155 (45 points = 22.5%).
      [sym(25900, 'CE'), (h) => ({ close: h < '11:00' ? 100 : h < '12:00' ? 80 : 75 })],
      [sym(25900, 'PE'), (h) => ({ close: h < '11:00' ? 100 : h < '12:00' ? 85 : 80 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ target: 20, targetUnit: 'PCT', afterTarget: 'STOP' }));
    expect(r.main.cycles).toHaveLength(1);
    expect(r.main.cycles[0]).toMatchObject({ reason: 'TARGET', points: 45 });
    expect(hm(r.main.cycles[0]!.exitAt)).toBe('12:01');
  });

  it('trail the other leg: only the stopped leg is bought back, the other follows its low by points', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number; open?: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      // CE sold 100, stopped at 130 at 10:00. PE: 70 at 10:00 → low 40 at 11:00 → back up to 58 at 12:00.
      [sym(25900, 'CE'), (h) => (h === '10:00' ? { close: 125, high: 131 } : { close: h < '10:00' ? 100 : 125 })],
      [sym(25900, 'PE'), (h) => (h < '10:00' ? { close: 100 } : h < '11:00' ? { close: 70 } : h < '12:00' ? { close: 40 } : { close: 58, high: 58, open: 40 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ onLegStop: 'TRAIL_OTHER', trail: 15, maxEntriesPerDay: 1 }));
    expect(r.main.cycles).toHaveLength(1);
    const c = r.main.cycles[0]!;
    // Trail starts at 70 + 15 = 85, follows the low 40 → stop 55, hit at 12:00 (high 58) and filled at 55.
    expect(c).toMatchObject({ reason: 'TRAIL', trailed: 'PE', ceOut: 130, peOut: 55, points: -30 + 45 });
    expect(hm(c.stopAt!)).toBe('10:01');
    expect(hm(c.exitAt)).toBe('12:01');
    expect(r.main.summary).toMatchObject({ stops: 1, trails: 1 });
    // Without trailing, the same day closes both legs at the CE stop.
    const both = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ maxEntriesPerDay: 1 }));
    expect(both.main.cycles[0]).toMatchObject({ reason: 'SL_CE', peOut: 70, points: -30 + 30 });
  });

  it('trail in % of the low; the trailing stop never sits above the leg’s own stop loss', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      [sym(25900, 'CE'), (h) => (h === '10:00' ? { close: 125, high: 131 } : { close: h < '10:00' ? 100 : 125 })],
      // PE at 80 when the CE is stopped, falls to 40, then rises to 50 (25% above 40 = 50).
      [sym(25900, 'PE'), (h) => (h < '10:00' ? { close: 100 } : h < '11:00' ? { close: 80 } : h < '12:00' ? { close: 40 } : { close: 50 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ onLegStop: 'TRAIL_OTHER', trail: 25, trailUnit: 'PCT', maxEntriesPerDay: 1 }));
    expect(r.main.cycles[0]).toMatchObject({ reason: 'TRAIL', trailed: 'PE', peOut: 50 });
    expect(hm(r.main.cycles[0]!.exitAt)).toBe('12:01');
    expect(straddleTrailStop(40, 130, 25, 'PCT')).toBe(50);
    expect(straddleTrailStop(120, 130, 25)).toBe(130); // capped at the leg's stop loss
  });

  it('a % target must be under 100', () => {
    const base = { productId: 'x', from: DAY, to: DAY, stopLoss: 30, targetUnit: 'PCT' };
    expect(straddleParamsSchema.safeParse({ ...base, target: 100, gridTargets: [] }).success).toBe(false);
    expect(straddleParamsSchema.safeParse({ ...base, target: 50, gridTargets: [40, 120] }).success).toBe(false);
    expect(straddleParamsSchema.safeParse({ ...base, target: 50, gridTargets: [40, null] }).success).toBe(true);
    expect(straddleStopPrice(60, 30, 'PCT')).toBe(78);
    expect(straddleStopPrice(60, 30)).toBe(90);
    expect(straddleTargetPoints(190, 30, 'PCT')).toBe(57);
  });

  it('a candle opening past the stop fills at its open; slippage on every fill; max entries per day', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number; open?: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      [sym(25900, 'CE'), (h) => (h === '10:00' ? { open: 150, high: 160, close: 150 } : { close: h < '10:00' ? 100 : 150 })],
      [sym(25900, 'PE'), () => ({ close: 100 })],
    ]);
    const r = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ slippage: 1, maxEntriesPerDay: 1 }));
    expect(r.main.cycles).toHaveLength(1);
    // Sold at 99 / 99; CE back at its open 150 + 1, PE at 100 + 1.
    expect(r.main.cycles[0]).toMatchObject({ ceIn: 99, peIn: 99, ceOut: 151, peOut: 101, reason: 'SL_CE', points: -54 });
  });

  it('runs the grid on the same days, each contract-day fetched once', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      [sym(25900, 'CE'), (h) => ({ close: h < '10:00' ? 100 : 140 })],
      [sym(25900, 'PE'), () => ({ close: 100 })],
    ]);
    const history = fakeHistory(series, contracts);
    const r = await runStraddleBacktest(deps(history), params({ stopLoss: 30, gridStops: [30, 50], gridTargets: [null] }));
    expect(r.grid.map((g) => g.stopLoss)).toEqual([30, 50]);
    expect(r.grid[0]!.summary.stops).toBeGreaterThan(0);
    expect(r.grid[1]!.summary.stops).toBe(0); // a 40-point rise never reaches a 50-point stop
    expect(history.asked.filter((s) => s === sym(25900, 'CE'))).toHaveLength(1);
  });

  it('skips the weekdays not chosen', async () => {
    const series = new Map<string, (h: string) => { close: number } | null>([
      ['NIFTY 50', () => ({ close: 25900 })],
      [sym(25900, 'CE'), () => ({ close: 100 })],
      [sym(25900, 'PE'), () => ({ close: 100 })],
    ]);
    const onTue = await runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ weekdays: [2] }));
    expect(onTue.tested).toEqual([DAY]);
    await expect(runStraddleBacktest(deps(fakeHistory(series, contracts)), params({ weekdays: [1, 3] }))).rejects.toThrow(/weekdays/);
    expect(straddleParamsSchema.safeParse({ productId: 'x', from: DAY, to: DAY, stopLoss: 30, target: null, weekdays: [] }).success).toBe(false);
  });

  it('a finished run serves each pair’s chart: index and both legs, 15 minutes either side', async () => {
    const series = new Map<string, (h: string) => { close: number; high?: number } | null>([
      ['NIFTY 50', (h) => ({ close: h < '10:00' ? 25910 : 26010 })],
      [sym(25900, 'CE'), (h) => (h === '10:00' ? { close: 125, high: 131 } : { close: h < '10:00' ? 100 : 125 })],
      [sym(25900, 'PE'), (h) => ({ close: h < '10:00' ? 100 : 80 })],
      [sym(26000, 'CE'), () => ({ close: 90 })],
      [sym(26000, 'PE'), () => ({ close: 95 })],
    ]);
    const svc = new CopilotService({
      store: new MemoryCopilotStore(),
      v2: new MemoryV2Store(),
      provider: {} as never,
      clock: () => Date.parse('2026-06-10T06:00:00Z'),
      straddleSource: async () => ({ history: fakeHistory(series, contracts), cal: new MarketCalendar('NSE', []), product }),
    });
    const job = await svc.startStraddle(params());
    for (let i = 0; i < 50 && svc.straddleJob(job.id).status === 'RUNNING'; i++) await new Promise((r) => setTimeout(r, 5));
    expect(svc.straddleJob(job.id).status).toBe('DONE');
    const ch = await svc.straddleChart(job.id, 0);
    expect(ch.cycle).toMatchObject({ strike: 25900, reason: 'SL_CE', ceSymbol: sym(25900, 'CE') });
    expect(ch.stopLoss).toBe(30);
    // Sold at the close of 09:19 (entry 09:20), out at the close of 10:00 → 09:05 … 10:15 (the session opens 09:15).
    expect(hm(ch.spot[0]!.t * 1000)).toBe('09:15');
    expect(hm(ch.spot.at(-1)!.t * 1000)).toBe('10:15');
    expect(ch.ce.find((p) => hm(p.t * 1000) === '10:00')).toMatchObject({ h: 131, c: 125 });
    await expect(svc.straddleChart(job.id, 9)).rejects.toThrow(/No such pair/);
  });

  it('combos: main first, no repeats; times must be in order', () => {
    expect(straddleCombos({ stopLoss: 30, target: 60, gridStops: [30, 40], gridTargets: [60, null] })).toEqual([
      { stopLoss: 30, target: 60 },
      { stopLoss: 30, target: null },
      { stopLoss: 40, target: 60 },
      { stopLoss: 40, target: null },
    ]);
    expect(straddleParamsSchema.safeParse({ productId: 'x', from: DAY, to: DAY, stopLoss: 30, target: null, lastEntryTime: '15:00', squareOffTime: '14:45' }).success).toBe(false);
  });
});
