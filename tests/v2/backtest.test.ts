/**
 * Backtest: the strategy's past alerts (as Compare finds them) traded like paper trades with the plan — futures /
 * options in lots, no account limit — exits found on the contract's 1-minute candles (target, stop-loss, trailing
 * stop, trailing rules, square-off, end of test; with Trailing SL the target starts it instead of closing); nothing
 * alerts outside the watch window. Every trade carries its price path (its story).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PaperPlan, PaperRule, StrategyDefinition } from '../../src/shared/v2';
import { UNSAVED_STRATEGY_ID, backtestRequestSchema, defaultPaperPlan, normalizePlan, oppositeOf, tradeStory } from '../../src/shared/v2';
import { ProductService } from '../../src/server/v2/data/ProductService';
import { RuntimeV2Store, createRuntimeState } from '../../src/server/v2/persistence/RuntimeV2Store';
import type { RawCandle } from '../../src/server/v2/engine/candles';
import { roundTripCharges } from '../../src/server/v2/paper/charges';
import { V2Service } from '../../src/server/v2/V2Service';
import { FixtureV2Provider, MemoryV2Store, NSE_SESSION, RecordingChannels, and, candlesAt, cond, field, fut, ind, ist, legSeries, num, spot, strategy, timesEndingAt } from '../helpers/v2Fakes';
import { indicatorValues } from '../../src/server/v2/engine/indicators';
import type { V2Store } from '../../src/server/v2/persistence/V2Store';

const D = '2026-10-07';
const niftySpot = spot('NSE:NIFTY', 'NIFTY 50');
const niftyFut = { ...fut('NSE:NIFTY', '2026-10-27'), lotSize: 75 };

/** Future's 15-min close crosses above 25,100 on the 09:45–10:00 candle. */
const S: StrategyDefinition = { ...strategy([{ id: 'A', kind: 'FUT' }], cond(field(legSeries('A')), 'CROSSED_ABOVE', num(25_100))), name: 'Future breaks 25,100' };

/** Minutes from 10:00: each closes 10 higher, opening at the previous close. */
function risingMinutes(count: number, start = 25_120, step = 10): RawCandle[] {
  return Array.from({ length: count }, (_, j) => {
    const open = start + step * j;
    const close = open + step;
    return { time: Math.floor((ist(D, '10:00') + j * 60_000) / 1000), open, high: Math.max(open, close) + 2, low: Math.min(open, close) - 2, close, volume: 10 };
  });
}

describe('backtest', () => {
  let svc: V2Service;
  let provider: FixtureV2Provider;
  let strategyId: string;

  beforeEach(async () => {
    const clock = { now: ist('2026-10-08', '09:00') };
    const store = new MemoryV2Store(() => clock.now);
    provider = new FixtureV2Provider([niftySpot, niftyFut]);
    const times = timesEndingAt(ist(D, '15:15'), 15, 60, NSE_SESSION);
    const cross = times.indexOf(ist(D, '09:45'));
    provider.set(niftyFut, '15m', candlesAt(times, times.map((_, i) => (i < cross ? 25_080 : 25_120 + (i - cross)))));
    svc = new V2Service({ store, provider, products: new ProductService(store, provider), channels: new RecordingChannels(), clock: () => clock.now });
    await svc.syncProducts();
    strategyId = (await svc.createStrategy(S)).id;
  });

  const plan = (patch: Partial<PaperPlan>): PaperPlan => ({ ...defaultPaperPlan(S), slippagePct: 0, targetPct: 1, stopPct: 0.5, ...patch });
  const run = (p: Partial<PaperPlan>) => svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: plan(p) });
  /** The whole strategy's rule with trailing rules (Trailing SL on). */
  const withConditions = (c: Pick<PaperRule, 'stopWhen'>, p: Partial<PaperPlan> = {}): PaperPlan => plan({ trailing: true, ...p, rules: [{ group: null, leg: 'A', side: 'BUY', ...c }] });

  it('enters at the alert candle’s close and exits at the target found in 1-minute candles', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const r = await run({});
    expect(r.products[0]).toMatchObject({ productId: 'NSE:NIFTY', alerts: 1, trades: 1, skipped: 0 });
    const [t] = r.trades;
    // The plan's 1 lot of 75 (futures are sized in lots — never over budget; estimated margin ₹2,26,080), target +1 %, stop −0.5 %.
    expect(t).toMatchObject({ side: 'BUY', lots: 1, quantity: 75, entryPrice: 25_120, targetPrice: 25_371.2, stopPrice: 24_994.4, overBudget: false, marginEstimated: true, capitalUsed: 226_080 });
    expect(t!.entryAt).toBe(new Date(ist(D, '10:00')).toISOString());
    // The 10:24 minute's high (25,372) reaches the target.
    expect(t).toMatchObject({ exitReason: 'TARGET', exitPrice: 25_371.2, exitAt: new Date(ist(D, '10:25')).toISOString(), grossPnl: 18_840 });
    const charges = roundTripCharges(niftyFut, 75, 25_120, 25_371.2);
    expect(t!.netPnl).toBeCloseTo(18_840 - charges, 2);
    // Return on the money the trades needed (no starting capital, like paper trading).
    expect(r.summary.overall).toMatchObject({ trades: 1, wins: 1, capitalPeak: 226_080 });
    expect(r.summary.overall.returnPct).toBeCloseTo(((18_840 - charges) / 226_080) * 100, 1);
    expect(r).not.toHaveProperty('capital');
    expect(r.summary.reasons).toEqual([{ reason: 'TARGET', trades: 1, pnl: t!.netPnl }]);
  });

  /** The signal candle (09:45–10:00) in 1-minute candles: one minute dips to `low`, one spikes to `high`. */
  const signalMinutes = (low: number, high: number): RawCandle[] =>
    Array.from({ length: 15 }, (_, j) => ({ time: Math.floor((ist(D, '09:45') + j * 60_000) / 1000), open: 25_100, high: j === 3 ? high : 25_112, low: j === 7 ? low : 25_095, close: 25_110, volume: 10 }));

  it('stop-loss at the signal candle: its low for a buy (the contract’s own 1-minute candles), fixed at entry', async () => {
    // Falling after the entry: 25,120 → 25,110 → … the 10:05 minute's low (25,058) breaks the signal candle's low (25,060).
    provider.set(niftyFut, '1m', [...signalMinutes(25_060, 25_125), ...risingMinutes(20, 25_120, -10)]);
    const [t] = (await run({ stopUnit: 'CANDLE', stopPct: null })).trades;
    expect(t).toMatchObject({ entryPrice: 25_120, stopPrice: 25_060, exitReason: 'STOP', exitPrice: 25_060, exitAt: new Date(ist(D, '10:06')).toISOString() });
    expect(t!.terms).toMatchObject({ stopCandle: true, stopPct: null });
    // A sell: the signal candle's high.
    const sell = plan({ stopUnit: 'CANDLE', stopPct: null, rules: [{ group: null, leg: 'A', side: 'SELL' }] });
    const [s2] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: sell })).trades;
    expect(s2).toMatchObject({ side: 'SELL', entryPrice: 25_120, stopPrice: 25_125 });
  });

  it('stop-loss at the signal candle: none when its low isn’t below the entry (said on the trade)', async () => {
    provider.set(niftyFut, '1m', [...signalMinutes(25_095, 25_112).map((m) => ({ ...m, low: 25_121 })), ...risingMinutes(40)]);
    const [t] = (await run({ stopUnit: 'CANDLE', stopPct: null })).trades;
    expect(t).toMatchObject({ stopPrice: null, exitReason: 'TARGET' });
    expect(t!.terms.stopCandle).toBe(true);
    // No 1-minute candles for the signal candle at all: no stop either.
    provider.set(niftyFut, '1m', risingMinutes(40));
    expect((await run({ stopUnit: 'CANDLE', stopPct: null })).trades[0]).toMatchObject({ stopPrice: null });
  });

  it('exit condition ("Exit when…") from the entry: closes at the first candle close it is true, or the target first — whichever is earlier', async () => {
    provider.set(niftyFut, '1m', risingMinutes(60));
    // The 15-minute close is 25,121 at 10:15 (the candle after the entry): "close > 25,120" — before the target (10:25).
    const early = cond(field(legSeries('A')), 'GT', num(25_120));
    const r = await run({ targetUnit: 'POINTS', targetPct: null, targetPoints: 250, rules: [{ group: null, leg: 'A', side: 'BUY', exitWhen: early }] });
    expect(r.trades[0]).toMatchObject({ exitReason: 'TARGET_RULE', exitAt: new Date(ist(D, '10:15')).toISOString(), targetPrice: 25_370 });
    expect(r.trades[0]!.exitPrice).toBe(25_270); // the 10:14 minute's close — the price at that candle's close
    expect(r.notes.some((x) => /^Exit when: .* checked from the entry/.test(x))).toBe(true);
    // True only from 11:15 on: the 250-point target (25,370, reached in the 10:24 minute) comes first.
    const late = cond(field(legSeries('A')), 'GT', num(25_125));
    const [t] = (await run({ targetUnit: 'POINTS', targetPct: null, targetPoints: 250, rules: [{ group: null, leg: 'A', side: 'BUY', exitWhen: late }] })).trades;
    expect(t).toMatchObject({ exitReason: 'TARGET', exitPrice: 25_370 });
    // Trailing SL off and no exit condition: as before.
    expect((await run({})).trades[0]).toMatchObject({ exitReason: 'TARGET' });
  });

  it('the trader’s RSI strategy: buy on RSI crossing above its MA, sell on crossing below — exit at 50 points or the opposite cross, whichever is earlier', async () => {
    const times = timesEndingAt(ist(D, '15:25'), 5, 300, NSE_SESSION);
    const closes = times.map((_, i) => 25_000 + 60 * Math.sin(i / 9) + 25 * Math.sin(i / 2.3) + i * 0.4);
    provider.set(niftyFut, '5m', candlesAt(times, closes, { spread: 6 }));
    provider.set(
      niftyFut,
      '1m',
      times.flatMap((t, i) =>
        Array.from({ length: 5 }, (_, j) => {
          const a = closes[i - 1] ?? closes[0]!;
          const o = a + ((closes[i]! - a) * j) / 5;
          const c = a + ((closes[i]! - a) * (j + 1)) / 5;
          return { time: Math.floor((t + j * 60_000) / 1000), open: o, high: Math.max(o, c) + 2, low: Math.min(o, c) - 2, close: c, volume: 10 };
        }),
      ),
    );
    const A = legSeries('A', '5m');
    const rsi = ind(A, 'RSI', { period: 14 });
    const rsiMa = { ...rsi, ma: { type: 'SMA' as const, period: 9 } } as typeof rsi;
    const up = cond(rsi, 'CROSSED_ABOVE', rsiMa);
    const down = cond(rsi, 'CROSSED_BELOW', rsiMa);
    const def: StrategyDefinition = { ...strategy([{ id: 'A', kind: 'FUT' }], { type: 'OR', id: 'root', children: [up, down] }), name: 'RSI over its MA', evaluation: { mode: 'COMPLETED_CANDLE', triggerTimeframe: '5m' } };
    const id = (await svc.createStrategy(def)).id;
    let n = 0;
    const p: PaperPlan = {
      ...defaultPaperPlan(def),
      slippagePct: 0,
      targetUnit: 'POINTS',
      targetPct: null,
      targetPoints: 50,
      stopPct: null,
      squareOff: false,
      rules: [
        { group: up.id, leg: 'A', side: 'BUY', exitWhen: oppositeOf(up, () => `u${n++}`) },
        { group: down.id, leg: 'A', side: 'SELL', exitWhen: oppositeOf(down, () => `d${n++}`) },
      ],
    };
    const r = await svc.backtest({ strategyId: id, products: ['NSE:NIFTY'], from: D, to: D, plan: p, trigger: 'WHILE_TRUE' });
    const sides = new Set(r.trades.map((t) => t.side));
    expect(r.trades.length).toBeGreaterThan(4);
    expect(sides).toEqual(new Set(['BUY', 'SELL']));
    const reasons = new Set(r.trades.map((t) => t.exitReason));
    // Every reversal closed the open trade by its exit condition before the new one opened — never "the other leg fired".
    expect(reasons.has('TARGET_RULE')).toBe(true);
    expect(reasons.has('OPPOSITE')).toBe(false);
    for (const t of r.trades) {
      const buy = t.side === 'BUY';
      expect(['TARGET', 'TARGET_RULE', 'END']).toContain(t.exitReason);
      if (t.exitReason === 'TARGET') expect(buy ? t.exitPrice! - t.entryPrice : t.entryPrice - t.exitPrice!).toBeCloseTo(50, 1);
      if (t.exitReason !== 'TARGET_RULE') continue;
      // Closed on the opposite cross: RSI crossed back over its MA on the exit candle …
      const c = t.charts![0]!;
      const [line, ma] = c.panes[0]!.lines;
      const k = c.exit!;
      if (buy) expect(line!.values[k]! < ma!.values[k]! && line!.values[k - 1]! >= ma!.values[k - 1]!).toBe(true);
      else expect(line!.values[k]! > ma!.values[k]! && line!.values[k - 1]! <= ma!.values[k - 1]!).toBe(true);
      // … before the 50-point target was reached (whichever is earlier).
      const held = t.path!.bars.slice(0, t.path!.held);
      if (buy) expect(Math.max(...held.map((b) => b[2]))).toBeLessThan(t.targetPrice!);
      else expect(Math.min(...held.map((b) => b[3]))).toBeGreaterThan(t.targetPrice!);
    }
  });

  it('every trade carries the chart of its conditions: the candles around it, where they were met and where it exited', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const [t] = (await run({})).trades;
    expect(t!.charts).toHaveLength(1);
    const c = t!.charts![0]!;
    expect(c.title).toBe(`FUT · ${niftyFut.symbol} · 15 min`);
    expect(c.candles[c.entry]![0]).toBe(ist(D, '09:45') / 1000); // the signal candle: the trade entered at its 10:00 close
    expect(c.candles[c.exit!]![0]).toBe(ist(D, '10:15') / 1000); // exited at 10:25 — inside the 10:15–10:30 candle
    expect(c.levels).toEqual([25_100]); // what the close is compared with
    expect(c.overlays).toEqual([]); // the close is the candles themselves
    expect(c.panes).toEqual([]);
    expect(c.entry).toBeLessThanOrEqual(40);
    expect(c.candles.length - 1 - c.exit!).toBeLessThanOrEqual(8);
  });

  it('the chart’s RSI and its moving average are the engine’s own values', async () => {
    const A = legSeries('A');
    const rsi = ind(A, 'RSI', { period: 14 });
    const rsiMa = { ...rsi, ma: { type: 'SMA' as const, period: 9 } };
    const S2: StrategyDefinition = { ...strategy([{ id: 'A', kind: 'FUT' }], and(cond(field(A), 'CROSSED_ABOVE', num(25_100)), cond(rsi, 'GTE', rsiMa), cond(ind(A, 'EMA', { period: 5 }), 'GT', num(0)))), name: 'Break with RSI' };
    const id2 = (await svc.createStrategy(S2)).id;
    provider.set(niftyFut, '1m', risingMinutes(40));
    const r = await svc.backtest({ strategyId: id2, products: ['NSE:NIFTY'], from: D, to: D, plan: { ...defaultPaperPlan(S2), slippagePct: 0, targetPct: 1, stopPct: 0.5 } });
    const c = r.trades[0]!.charts![0]!;
    // RSI and its MA share a pane (both oscillators); the EMA, a price, is drawn on the candles with its level (0).
    expect(c.panes).toHaveLength(1);
    expect(c.panes[0]!.lines.map((l) => l.label)).toEqual(['RSI(14)', 'SMA(9) of RSI(14)']);
    expect(c.overlays.map((l) => l.label)).toEqual(['EMA(5)']);
    expect(c.levels).toEqual([25_100, 0]);
    // Value for value against the engine's indicator on the same 15-minute candles.
    const fifteen = await provider.getHistoricalCandles({ instrument: niftyFut, interval: '15m', from: '2026-09-01', to: D });
    const at = fifteen.findIndex((k) => k.time === c.candles[c.entry]![0]);
    const want = indicatorValues(fifteen as never, rsi as never)[at]!;
    const wantMa = indicatorValues(fifteen as never, rsiMa as never)[at]!;
    expect(c.panes[0]!.lines[0]!.values[c.entry]).toBeCloseTo(want, 2);
    expect(c.panes[0]!.lines[1]!.values[c.entry]).toBeCloseTo(wantMa, 2);
  });

  it('a stop-loss in the same minute as the target wins; a gap through the stop fills at the open', async () => {
    const m = risingMinutes(3);
    m[1] = { ...m[1]!, open: 24_900, high: 25_500, low: 24_850, close: 25_000 }; // gaps below the stop, spikes above the target
    provider.set(niftyFut, '1m', m);
    const [t] = (await run({})).trades;
    expect(t).toMatchObject({ exitReason: 'STOP', exitPrice: 24_900 });
  });

  it('futures trade the plan’s lots per trade, whatever they cost (no account limit)', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const r = await run({ lotsPerTrade: 2, cashPerTrade: 100 });
    expect(r.skipped).toEqual([]);
    expect(r.trades[0]).toMatchObject({ lots: 2, quantity: 150, capitalUsed: 452_160, overBudget: false, exitReason: 'TARGET', grossPnl: 37_680 });
    expect(r.notes).toContain('Futures and options: 2 lots per trade, at each contract’s own lot size.');
  });

  it('Trailing SL: the target doesn’t close the trade; from there the stop-loss no longer applies', async () => {
    // Up through the target (25,371.2, in the 10:24 minute) to a high of 25,422, then a fall to 24,950 at 10:30 —
    // below the 0.5 % stop-loss (24,994.4), which no longer applies; the trailing rule never comes true here.
    const fall = { time: Math.floor(ist(D, '10:30') / 1000), open: 25_420, high: 25_425, low: 24_950, close: 24_960, volume: 10 };
    provider.set(niftyFut, '1m', [...risingMinutes(30), fall]);
    const never = cond(field(legSeries('A')), 'LT', num(20_000));
    const r = await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: never }) });
    expect(r.trades[0]).toMatchObject({ exitReason: 'SQUARE_OFF', exitPrice: 24_960, trailingAt: new Date(ist(D, '10:24')).toISOString() });
    // Trailing SL off: a normal trade — closed at the target.
    expect((await run({ trailing: false })).trades[0]).toMatchObject({ exitReason: 'TARGET', exitAt: new Date(ist(D, '10:25')).toISOString() });
  });

  // Entry 25,120 · target +30 (25,150, reached in the 10:02 minute) · stop 10 pts (25,110) · trail by 20 pts.
  const trailPts = { trailing: true, targetUnit: 'POINTS' as const, targetPct: null, targetPoints: 30, stopUnit: 'POINTS' as const, stopPct: null, stopPoints: 10, trailStopUnit: 'POINTS' as const, trailStopPoints: 20 };
  /** Up to a high of 25,202 (10:07), then the 10:08 minute falling through 25,182 (= 25,202 − 20). */
  const fall = { time: Math.floor(ist(D, '10:08') / 1000), open: 25_200, high: 25_201, low: 25_170, close: 25_175, volume: 10 };

  it('trailing stop by points: from the target on, 20 points behind the highest price, never down', async () => {
    provider.set(niftyFut, '1m', [...risingMinutes(8), fall]);
    const r = await run(trailPts);
    const [t] = r.trades;
    expect(t).toMatchObject({ targetPrice: 25_150, stopPrice: 25_110, trailingAt: new Date(ist(D, '10:02')).toISOString() });
    expect(t).toMatchObject({ exitReason: 'TRAIL', exitPrice: 25_182, exitAt: new Date(ist(D, '10:09')).toISOString(), grossPnl: 62 * 75 });
    expect(t!.terms).toMatchObject({ trailPoints: 20, trailFromTarget: true });
    expect(r.notes.some((n) => /a trailing stop 20 pts behind the best price/.test(n))).toBe(true);
  });

  it('trailing stop in steps of 20 points: from the target 25,150 the stop is 25,130, then 25,150 once the price reaches 25,170', async () => {
    // Highs 25,152 … 25,202 by 10:07 (steps: 25,170 and 25,190 reached → stop 25,130 + 2 × 20 = 25,170), then a fall through it.
    provider.set(niftyFut, '1m', [...risingMinutes(8), fall]);
    const [t] = (await run({ ...trailPts, trailStep: 20 })).trades;
    expect(t).toMatchObject({ exitReason: 'TRAIL', exitPrice: 25_170, grossPnl: 50 * 75 });
    expect(t!.terms).toMatchObject({ trailPoints: 20, trailStep: 20 });
  });

  it('trailing stop by points: a gap down through it fills at the open', async () => {
    provider.set(niftyFut, '1m', [...risingMinutes(8), { ...fall, open: 25_160, high: 25_165, low: 25_150, close: 25_155 }]);
    expect((await run(trailPts)).trades[0]).toMatchObject({ exitReason: 'TRAIL', exitPrice: 25_160 });
  });

  it('trailing stop by points: before the target only the normal stop-loss counts', async () => {
    provider.set(niftyFut, '1m', [...risingMinutes(1), { ...fall, time: Math.floor(ist(D, '10:01') / 1000), open: 25_125, high: 25_128, low: 25_100, close: 25_105 }]);
    expect((await run(trailPts)).trades[0]).toMatchObject({ exitReason: 'STOP', exitPrice: 25_110 });
  });

  it('Trailing SL: before the target the stop-loss still closes the trade', async () => {
    provider.set(niftyFut, '1m', risingMinutes(20, 25_120, -10)); // falling: the 0.5 % stop-loss (24,994.4) is crossed in the 10:12 minute
    const never = cond(field(legSeries('A')), 'LT', num(20_000));
    const [t] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: never }) })).trades;
    expect(t).toMatchObject({ exitReason: 'STOP', exitPrice: 24_994.4, exitAt: new Date(ist(D, '10:13')).toISOString() });
    expect(t!.trailingAt).toBeUndefined();
  });

  it('Trailing SL: a stop-loss and the target in the same minute — the stop counts, trailing never starts', async () => {
    const m = risingMinutes(5);
    m[1] = { ...m[1]!, high: 25_500, low: 24_900 }; // through the stop-loss (24,994.4) and the target (25,371.2) in one minute
    provider.set(niftyFut, '1m', m);
    const never = cond(field(legSeries('A')), 'LT', num(20_000));
    const [t] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: never }) })).trades;
    expect(t).toMatchObject({ exitReason: 'STOP', exitAt: new Date(ist(D, '10:02')).toISOString() });
    expect(t!.trailingAt).toBeUndefined();
  });

  it('Trailing SL on a sell: the target below the entry starts the rules; the trade closes on the rule after it', async () => {
    provider.set(niftyFut, '1m', risingMinutes(60, 25_120, -10)); // falling: the sell's 1 % target (24,868.8) is reached in the 10:24 minute
    const above = cond(field(legSeries('A')), 'GT', num(25_122)); // 15-minute closes: first above at the 10:45 close
    const sell = plan({ trailing: true, rules: [{ group: null, leg: 'A', side: 'SELL', stopWhen: above }] });
    const [t] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: sell })).trades;
    expect(t).toMatchObject({ side: 'SELL', targetPrice: 24_868.8, stopPrice: 25_245.6, trailingAt: new Date(ist(D, '10:24')).toISOString() });
    expect(t).toMatchObject({ exitReason: 'STOP_RULE', exitAt: new Date(ist(D, '10:45')).toISOString(), exitPrice: 24_670, grossPnl: (25_120 - 24_670) * 75 });
    expect(tradeStory(t!, t!.path!).best).toMatchObject({ price: 24_668 }); // the lowest low while held (10:44)
  });

  it('Trailing SL held overnight (no square-off): with no rule coming true it runs to the end of the test', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const never = cond(field(legSeries('A')), 'LT', num(20_000));
    const [t] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: never }, { squareOff: false }) })).trades;
    expect(t).toMatchObject({ exitReason: 'END', exitPrice: 25_520, trailingAt: new Date(ist(D, '10:24')).toISOString() });
  });

  it('Trailing SL needs a target to start at and a trailing rule to trail by', async () => {
    provider.set(niftyFut, '1m', risingMinutes(10));
    const rule = cond(field(legSeries('A')), 'LT', num(20_000));
    await expect(svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: rule }, { targetPct: null }) })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/set a target/) });
    await expect(run({ trailing: true })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/needs a trailing stop \(points or %\) or at least one trailing rule/) });
    await expect(svc.savePaperPlan(strategyId, plan({ trailing: true }))).rejects.toMatchObject({ status: 400 });
  });

  it('every trade carries its price path: the story shows the target starting the trailing rules', async () => {
    provider.set(niftyFut, '1m', risingMinutes(60));
    // The target is reached at 10:24; the rule (15-minute close above 25,122) first comes true at the 10:45 close.
    const above = cond(field(legSeries('A')), 'GT', num(25_122));
    const [t] = (await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: withConditions({ stopWhen: above }) })).trades;
    expect(t).toMatchObject({ exitReason: 'STOP_RULE', exitAt: new Date(ist(D, '10:45')).toISOString() });
    // 45 minutes held (10:00–10:44) in 1-minute bars, then 12 bars after the exit.
    expect(t!.path).toMatchObject({ step: 1, held: 45 });
    expect(t!.path!.bars).toHaveLength(57);
    expect(t!.path!.bars[0]).toEqual([ist(D, '10:00') / 1000, 25_120, 25_132, 25_118, 25_130]);
    const story = tradeStory(t!, t!.path!);
    expect(story.trailingFrom).toEqual({ at: ist(D, '10:24'), bar: 24 });
    // The stop-loss until the target; none after it — the trailing rule closes the trade.
    expect(story.bars[24]!.stop).toEqual({ price: 24_994.4, reason: 'STOP' });
    expect(story.bars[25]!.stop).toBeNull();
    expect(story.finalStop).toBeNull();
    expect(story.best).toMatchObject({ price: 25_572, at: ist(D, '10:44') });
    expect(story.after).toMatchObject({ minutes: 12, high: 25_692, low: 25_568 });
  });

  it('watch window: a trigger candle that doesn’t lie inside sends no alert and opens no trade', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    // The 09:45–10:00 candle crosses: it closes after 09:45, so a window ending 09:45 misses it.
    const out = await run({ watch: true, watchNseFrom: '09:15', watchNseTo: '09:45' });
    expect(out.products[0]).toMatchObject({ alerts: 0, trades: 0 });
    expect(out.notes).toContain('Watched only 09:15–09:45: trigger candles outside it sent no alert and opened no trade.');
    const inside = await run({ watch: true, watchNseFrom: '09:45', watchNseTo: '10:00' });
    expect(inside.products[0]).toMatchObject({ alerts: 1, trades: 1 });
    // An ON_TRANSITION cross outside the window isn't alerted later just because the window opens.
    const late = await run({ watch: true, watchNseFrom: '10:00', watchNseTo: '15:00' });
    expect(late.products[0]).toMatchObject({ alerts: 0 });
    await expect(run({ watch: true, watchNseFrom: '15:00', watchNseTo: '10:00' })).rejects.toThrow();
  });

  it('squares off at 15:20 at the last price; positional trades run to the end of the test', async () => {
    provider.set(niftyFut, '1m', risingMinutes(10, 25_120, 1)); // drifts to 25,130 by 10:10
    const intraday = (await run({ targetPct: null, stopPct: null })).trades[0];
    expect(intraday).toMatchObject({ exitReason: 'SQUARE_OFF', exitPrice: 25_130, exitAt: new Date(ist(D, '15:20')).toISOString(), grossPnl: 750 });
    const positional = (await run({ targetPct: null, stopPct: null, squareOff: false })).trades[0];
    expect(positional).toMatchObject({ exitReason: 'END', exitPrice: 25_130, exitAt: new Date(ist(D, '10:10')).toISOString() });
  });

  it('needs a Kite login — says so instead of an empty result (Compare too)', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    provider.connected = false;
    await expect(run({})).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/Kite isn’t logged in.*Log in to Kite/) });
    await expect(svc.compare({ strategyId, products: ['NSE:NIFTY'], from: D, to: D })).rejects.toMatchObject({ status: 409 });
  });

  it('daily candles close after the square-off: says why nothing traded; positional settings trade', async () => {
    const daily: StrategyDefinition = { ...strategy([{ id: 'A', kind: 'FUT' }], cond(field(legSeries('A', '1d')), 'CROSSED_ABOVE', num(25_100))), name: 'Daily close above 25,100' };
    daily.evaluation = { mode: 'COMPLETED_CANDLE', triggerTimeframe: '1d' };
    const id = (await svc.createStrategy(daily)).id;
    // Closes above 25,100 on Tuesday 6 Oct; Wednesday morning's minutes rise through the target.
    const dayTimes = ['2026-10-02', '2026-10-05', '2026-10-06'].map((d) => ist(d, '00:00'));
    provider.set(niftyFut, '1d', candlesAt(dayTimes, [25_050, 25_080, 25_150]));
    provider.set(niftyFut, '1m', risingMinutes(40));
    const p = { ...defaultPaperPlan(daily), slippagePct: 0, targetPct: 1, stopPct: 0.5 };
    const intraday = await svc.backtest({ strategyId: id, products: ['NSE:NIFTY'], from: '2026-10-02', to: '2026-10-07', plan: p });
    expect(intraday.trades).toEqual([]);
    expect(intraday.skipped[0]?.reason).toMatch(/After the 15:20 square-off — switch “Square off daily” off/);
    expect(intraday.notes).toContainEqual(expect.stringMatching(/Daily \/ weekly candles close after the day’s square-off time/));
    const positional = await svc.backtest({ strategyId: id, products: ['NSE:NIFTY'], from: '2026-10-02', to: '2026-10-07', plan: { ...p, squareOff: false } });
    expect(positional.trades).toHaveLength(1);
    expect(positional.trades[0]).toMatchObject({ entryPrice: 25_150, exitReason: 'TARGET' }); // held overnight, the target met the next morning
    expect(positional.notes.join(' ')).not.toMatch(/square-off time/);
  });

  it('runs the same through the app’s memory layer (as in the running app)', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const clock = { now: ist('2026-10-08', '09:00') };
    const store: V2Store = new RuntimeV2Store(new MemoryV2Store(() => clock.now), () => clock.now, createRuntimeState());
    const app = new V2Service({ store, provider, products: new ProductService(store, provider), channels: new RecordingChannels(), clock: () => clock.now });
    await app.syncProducts();
    const id = (await app.createStrategy(S)).id;
    const r = await app.backtest({ strategyId: id, products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) });
    expect(r.trades[0]).toMatchObject({ exitReason: 'TARGET', exitPrice: 25_371.2, grossPnl: 18_840 });
  });

  it('trailing rules: after the target, at the first candle close where they are true', async () => {
    provider.set(niftyFut, '1m', risingMinutes(60));
    // Entered at 10:00 (close 25,120), the target reached at 10:24; 15-minute closes rise by 1 → above 25,122 first on the 10:30–10:45 candle.
    const above = cond(field(legSeries('A')), 'GT', num(25_122));
    const bt = (p: PaperPlan) => svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: p });
    const r = await bt(withConditions({ stopWhen: above }, { stopPct: null }));
    expect(r.trades[0]).toMatchObject({ exitReason: 'STOP_RULE', exitAt: new Date(ist(D, '10:45')).toISOString(), exitPrice: 25_570 }); // the 10:44 minute's close
    expect(r.notes.some((n) => /^Trailing rules: .*checked from the target on, at each 15m candle close/.test(n))).toBe(true);
    // Several conditions: AND needs both — never true here, so the trade runs to the square-off.
    const r2 = await bt(withConditions({ stopWhen: and(above, cond(field(legSeries('A')), 'LT', num(25_000))) }, { stopPct: null }));
    expect(r2.trades[0]).toMatchObject({ exitReason: 'SQUARE_OFF' });
  });

  it('with a target, trailing rules start there: the target doesn’t close the trade, earlier closes are ignored', async () => {
    provider.set(niftyFut, '1m', risingMinutes(60));
    // True from the 10:00–10:15 close (25,121) on; the target 25,371.2 is reached in the 10:24 minute.
    const early = cond(field(legSeries('A')), 'GT', num(25_120));
    const bt = (p: PaperPlan) => svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: p });
    // Trailing SL off: the rules are kept in the plan but ignored — the target closes the trade.
    expect((await bt(withConditions({ stopWhen: early }, { trailing: false }))).trades[0]).toMatchObject({ exitReason: 'TARGET', exitAt: new Date(ist(D, '10:25')).toISOString() });
    const r = await bt(withConditions({ stopWhen: early }));
    // The 10:15 close came before the target; the 10:30 close is the first after it — at the 10:29 minute's close.
    expect(r.trades[0]).toMatchObject({ exitReason: 'STOP_RULE', exitAt: new Date(ist(D, '10:30')).toISOString(), exitPrice: 25_420, trailingAt: new Date(ist(D, '10:24')).toISOString() });
    expect(r.notes).toContain('Trailing SL on: trades don’t close at the target — reaching it starts the trailing rules, and from there the stop-loss and target no longer apply.');
  });

  it('target conditions were removed: an old plan’s are dropped, its target closes the trade again', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const old = { ...plan({}), rules: [{ group: null, leg: 'A', side: 'BUY', targetWhen: cond(field(legSeries('A')), 'GT', num(25_120)) } as PaperRule] };
    expect(normalizePlan(old).rules[0]).toEqual({ group: null, leg: 'A', side: 'BUY' });
    const r = await svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: old });
    expect(r.trades[0]).toMatchObject({ exitReason: 'TARGET', exitAt: new Date(ist(D, '10:25')).toISOString() });
  });

  it('trailing rules are checked like the strategy’s own conditions (backtest and saving the plan)', async () => {
    const bad = withConditions({ stopWhen: cond(field(legSeries('D')), 'GT', num(1)) });
    await expect(svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: bad })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/^Trailing rules: /) });
    await expect(svc.savePaperPlan(strategyId, bad)).rejects.toMatchObject({ status: 400 });
    // Also while Trailing SL is off — the rules are kept, and a connection could switch it on.
    await expect(svc.savePaperPlan(strategyId, { ...bad, trailing: false })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/^Trailing rules: /) });
  });

  it('N-candle low / high: the previous N candles, not the current one', () => {
    const c = (low: number, high: number) => ({ time: 0, open: low, high, low, close: low, volume: 0 });
    const candles = [c(10, 20), c(8, 22), c(9, 19), c(7, 25), c(12, 18)];
    const range = (output: 'low' | 'high') => indicatorValues(candles as never, { ...(ind(legSeries('A'), 'RANGE', { period: 3 }) as Parameters<typeof indicatorValues>[1]), output });
    expect(range('low')).toEqual([undefined, undefined, undefined, 8, 7]);
    expect(range('high')).toEqual([undefined, undefined, undefined, 22, 25]);
  });

  /** Poll a backtest job until it stops running. */
  const settled = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const job = svc.backtestJob(id);
      if (job.status !== 'RUNNING') return job;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('backtest job did not finish');
  };
  const jobRequest = () => ({ strategyId, products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) });

  it('runs as a background job: progress, the same result, and a re-run answered from memory', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const job = await svc.startBacktest(jobRequest());
    expect(job).toMatchObject({ status: 'RUNNING', total: 1, strategyName: 'Future breaks 25,100' });
    const done = await settled(job.id);
    expect(done).toMatchObject({ status: 'DONE', phase: 'TRADES', done: 1, total: 1, cached: 0, error: null });
    expect(done.result!.trades[0]).toMatchObject({ exitReason: 'TARGET', grossPnl: 18_840 });
    expect(done.result!.requests).toBe(done.fetched);
    expect(svc.latestBacktestJob()?.id).toBe(job.id);
    // Another target on the same candles: nothing asked of Kite.
    const before = provider.calls.historical;
    const again = await settled((await svc.startBacktest({ ...jobRequest(), plan: plan({ targetPct: 2 }) })).id);
    expect(provider.calls.historical).toBe(before);
    expect(again).toMatchObject({ status: 'DONE', fetched: 0 });
    expect(again.cached).toBe(done.fetched);
    expect(again.result!.requests).toBe(0);
  });

  it('a job can be cancelled, and starting another cancels the one running', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const fetch = provider.getHistoricalCandles.bind(provider);
    provider.getHistoricalCandles = async (q) => (await new Promise((r) => setTimeout(r, 20)), fetch(q));
    const first = await svc.startBacktest(jobRequest());
    const second = await svc.startBacktest(jobRequest());
    expect(await settled(first.id)).toMatchObject({ status: 'CANCELLED', result: undefined });
    expect(await settled(second.id)).toMatchObject({ status: 'DONE' });
    const third = await svc.startBacktest(jobRequest());
    svc.cancelBacktest(third.id);
    expect(await settled(third.id)).toMatchObject({ status: 'CANCELLED' });
    expect(() => svc.backtestJob('nope')).toThrow(/no longer in memory/);
  });

  it('fetches 1-minute candles only for contracts that alerted, from the first alert', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const asked: string[] = [];
    const fetch = provider.getHistoricalCandles.bind(provider);
    provider.getHistoricalCandles = async (q) => (asked.push(`${q.interval} ${q.from}`), fetch(q));
    const quiet = (await svc.createStrategy({ ...S, name: 'Never', expression: cond(field(legSeries('A')), 'GT', num(99_999)) })).id;
    await svc.backtest({ ...jobRequest(), strategyId: quiet, from: '2026-10-01' });
    expect(asked.filter((a) => a.startsWith('1m'))).toEqual([]);
    await svc.backtest({ ...jobRequest(), from: '2026-10-01' });
    expect(asked.filter((a) => a.startsWith('1m'))).toEqual([`1m ${D}`]);
  });

  it('any number of products and any period; notes where a contract’s candles start', async () => {
    expect(backtestRequestSchema.safeParse({ ...jobRequest(), products: Array.from({ length: 250 }, (_, i) => `NSE:S${i}`) }).success).toBe(true);
    provider.set(niftyFut, '1m', risingMinutes(40));
    const r = await svc.backtest({ ...jobRequest(), from: '2026-07-01' });
    expect(r.trades).toHaveLength(1);
    expect(r.products[0]!.notes.join(' ')).toMatch(/^FUT: Kite has candles for \S+ only from 2026-10-0\d — the days before can’t alert/);
  });

  it('refuses a missing strategy or a reversed period', async () => {
    await expect(svc.backtest({ strategyId: 'nope', products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) })).rejects.toThrow(/not found/i);
    await expect(svc.backtest({ strategyId, products: ['NSE:NIFTY'], from: D, to: '2026-10-01', plan: plan({}) })).rejects.toThrow(/on or before/);
  });

  // Built on the Backtest page: tested as it is, unsaved; saved only from the builder.
  it('backtests a new strategy that isn’t saved — and saves nothing', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    const draft: StrategyDefinition = { ...S, name: 'My idea' };
    const req = { products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}), definition: draft };
    expect(backtestRequestSchema.safeParse(req).success).toBe(true);
    const before = (await svc.listStrategies()).length;
    const r = await svc.backtest(req);
    expect(r).toMatchObject({ strategyId: UNSAVED_STRATEGY_ID, strategyName: 'My idea' });
    expect(r.trades[0]).toMatchObject({ strategyId: UNSAVED_STRATEGY_ID, exitReason: 'TARGET', grossPnl: 18_840 });
    expect(await svc.listStrategies()).toHaveLength(before);
    // As a job too: it remembers the definition, so the page can bring the unsaved strategy back.
    const job = await settled((await svc.startBacktest(req)).id);
    expect(job).toMatchObject({ status: 'DONE', strategyId: UNSAVED_STRATEGY_ID, strategyName: 'My idea', request: { definition: draft } });
  });

  it('backtests unsaved changes to a saved strategy; the saved one stays as it was', async () => {
    provider.set(niftyFut, '1m', risingMinutes(40));
    // The future never closes above 26,000: the changed rules don't alert.
    const changed: StrategyDefinition = { ...S, expression: cond(field(legSeries('A')), 'CROSSED_ABOVE', num(26_000)) };
    const r = await svc.backtest({ strategyId, definition: changed, products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) });
    expect(r).toMatchObject({ strategyId, strategyName: 'Future breaks 25,100', trades: [] });
    expect(r.products[0]).toMatchObject({ alerts: 0 });
    expect(await svc.getStrategy(strategyId)).toMatchObject({ version: 1, definition: S });
    expect((await run({})).trades).toHaveLength(1);
  });

  it('an unsaved strategy is checked like a save would check it', async () => {
    const broken: StrategyDefinition = { ...S, legs: [] };
    await expect(svc.backtest({ definition: broken, products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) })).rejects.toMatchObject({ status: 400, issues: expect.arrayContaining([expect.objectContaining({ severity: 'error' })]) });
    await expect(svc.backtest({ strategyId: 'nope', definition: S, products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) })).rejects.toThrow(/not found/i);
    expect(backtestRequestSchema.safeParse({ products: ['NSE:NIFTY'], from: D, to: D, plan: plan({}) }).success).toBe(false);
  });
});
