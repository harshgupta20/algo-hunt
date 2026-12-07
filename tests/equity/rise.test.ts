/**
 * How far it rises after the trigger: every turn of the entry rules to true in the period is a trigger (overlapping
 * ones too), each window's figures are the highs / lows after the next open, and "until your exit" is exactly the
 * trade the backtest's simulator makes from that trigger alone.
 */
import { describe, expect, it } from 'vitest';
import type { EqRiseTrigger, EqStrategyDefinition } from '../../src/shared/equity';
import { EQ_ORDER_RULES, EQ_RISE_WINDOWS, all, cond, defaultDefinition, ind, median, num, riseSummary } from '../../src/shared/equity';
import { dailyBars } from '../../src/server/equity/engine/bars';
import { prepareStock, runBacktest, type StockCandles } from '../../src/server/equity/engine/backtest';
import { FALSE, TRUE } from '../../src/server/equity/engine/evaluate';
import { KITE_STOCK_GAPS } from '../../src/server/equity/engine/kiteGaps';
import { riseStudy } from '../../src/server/equity/engine/rise';
import { simulate } from '../../src/server/equity/engine/simulate';

function walk(seed: number, days: number, start = '2022-01-03'): StockCandles['daily'] {
  let x = seed;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const rows = [];
  let d = new Date(`${start}T00:00:00Z`);
  let close = 100 + (seed % 50);
  for (let i = 0; i < days; i++) {
    while ([0, 6].includes(d.getUTCDay())) d = new Date(d.getTime() + 86_400_000);
    const open = Math.round(close * (1 + (rnd() - 0.5) * 0.02) * 100) / 100;
    close = Math.round(open * (1 + (rnd() - 0.48) * 0.05) * 100) / 100;
    const high = Math.round(Math.max(open, close) * (1 + rnd() * 0.015) * 100) / 100;
    const low = Math.round(Math.min(open, close) * (1 - rnd() * 0.015) * 100) / 100;
    rows.push({ time: Date.parse(`${d.toISOString().slice(0, 10)}T00:00:00+05:30`) / 1000, open, high, low, close, volume: 100_000 + Math.round(rnd() * 50_000) });
    d = new Date(d.getTime() + 86_400_000);
  }
  return dailyBars(rows);
}

// Frequent triggers and long trades (30 % target, 10 % stop): many triggers come while the stock is still held.
const strategy = (patch: Partial<EqStrategyDefinition['exit']> = {}): EqStrategyDefinition => ({
  ...defaultDefinition(),
  name: 'RSI 55',
  entry: { when: all('entry', cond('e1', ind('RSI', { period: 14 }), 'CROSSES_ABOVE', num(55))), trigger: 'BECOMES_TRUE' },
  exit: { targetPct: 30, stopLossPct: 10, trailingStopPct: null, priceBase: 'AVERAGE', when: null, maxBars: null, ...patch },
  sizing: { mode: 'AMOUNT', value: 50_000 },
});

const candles: StockCandles[] = [11, 23, 37, 41].map((seed) => ({ symbol: `S${seed}`, name: `S${seed}`, daily: walk(seed, 800) }));
const end = candles[0]!.daily!.date.at(-1)!;
const req = { from: '2022-09-01', to: end };

describe('how far it rises after the trigger', () => {
  it('every turn of the entry rules to true in the period — overlapping ones too — with the buy at the next open', async () => {
    const def = strategy();
    const triggers = await riseStudy(def, req, candles, null, end);
    for (const c of candles) {
      const { stock } = prepareStock(def, c.symbol, c.name, c.daily!, end);
      const want: string[] = [];
      for (let k = 1; k < stock.entry.length; k++) {
        const date = c.daily!.date[stock.timeline.daily[k]!]!;
        if (stock.entry[k] === TRUE && stock.entry[k - 1] !== TRUE && date >= req.from && date <= req.to) want.push(date);
      }
      const got = triggers.filter((t) => t.symbol === c.symbol);
      expect(got.map((t) => t.signalDate)).toEqual(want);
      for (const t of got) {
        const i = c.daily!.date.indexOf(t.signalDate);
        if (i + 1 < c.daily!.length) expect({ entryDate: t.entryDate, entryPrice: t.entryPrice }).toEqual({ entryDate: c.daily!.date[i + 1], entryPrice: c.daily!.open[i + 1] });
      }
    }
    expect(triggers.length).toBeGreaterThan(30);
    expect(triggers.filter((t) => t.overlap).length).toBeGreaterThan(3); // some came while still held
    expect(triggers.map((t) => t.signalDate)).toEqual([...triggers.map((t) => t.signalDate)].sort());
  });

  it('each window: the highest high, lowest low, day of the high and last close after the buy', async () => {
    const triggers = await riseStudy(strategy(), req, candles, null, end);
    let checked = 0;
    for (const t of triggers) {
      const d = candles.find((c) => c.symbol === t.symbol)!.daily!;
      const j = d.date.indexOf(t.entryDate!);
      for (const [w, win] of EQ_RISE_WINDOWS.entries()) {
        const m = t.moves[w];
        if (j + win.days - 1 >= d.length) {
          expect(m).toBeNull(); // not that many candles after the buy yet
          continue;
        }
        const highs = Array.from(d.high.slice(j, j + win.days));
        const lows = Array.from(d.low.slice(j, j + win.days));
        const hi = Math.max(...highs);
        const buy = d.open[j]!;
        expect(m).toEqual({
          risePct: Math.round((hi / buy - 1) * 10000) / 100,
          peakDay: highs.indexOf(hi) + 1,
          fallPct: Math.round((Math.min(...lows) / buy - 1) * 10000) / 100,
          endPct: Math.round((d.close[j + win.days - 1]! / buy - 1) * 10000) / 100,
        });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('until your exit: the backtest’s own trade from that trigger — the same as a backtest where the stock is free', async () => {
    const def = strategy();
    const triggers = await riseStudy(def, req, candles, null, end);
    const bt = runBacktest(def, { symbols: candles.map((c) => c.symbol), ...req, capital: null, maxPositions: null }, candles, null, end, EQ_ORDER_RULES);
    expect(bt.trades.length).toBeGreaterThan(10);
    for (const t of bt.trades) {
      const r = triggers.find((x) => x.symbol === t.symbol && x.signalDate === t.fills[0]!.signalDate)!;
      expect(r.overlap).toBe(false);
      expect(r.trade).toMatchObject({ exitDate: t.exitDate, exitPrice: t.exitPrice, exitReason: t.exitReason, resultPct: t.returnPct, holdingDays: t.holdingDays });
    }
    // Triggers the backtest skipped (stock held) are measured too — as if bought alone.
    const extra = triggers.filter((x) => x.overlap);
    for (const r of extra.slice(0, 8)) {
      const c = candles.find((x) => x.symbol === r.symbol)!;
      const { stock } = prepareStock(def, c.symbol, c.name, c.daily!, end);
      const entry = new Int8Array(stock.entry.length).fill(FALSE);
      entry[stock.timeline.checkAt[c.daily!.date.indexOf(r.signalDate)]!] = TRUE;
      const sim = simulate({ ...def, sizing: { mode: 'QUANTITY', value: 1 } }, [{ ...stock, entry }], { from: req.from, to: req.to, capital: null, maxPositions: null, rules: EQ_ORDER_RULES, gapDays: KITE_STOCK_GAPS });
      expect(sim.trades).toHaveLength(1);
      expect(r.trade).toMatchObject({ exitDate: sim.trades[0]!.exitDate, resultPct: sim.trades[0]!.returnPct });
    }
  });

  it('while held: the highest high from the buy to the sale — a target trade peaks at least at the target', async () => {
    const triggers = await riseStudy(strategy(), req, candles, null, end);
    const hits = triggers.filter((t) => t.trade?.exitReason === 'TARGET');
    expect(hits.length).toBeGreaterThan(0);
    for (const t of hits) expect(t.trade!.peakPct).toBeGreaterThanOrEqual(30 - 1e-9);
    for (const t of triggers.filter((x) => x.trade?.exitReason === 'STOP_LOSS')) expect(t.trade!.fallPct).toBeLessThanOrEqual(-10 + 1e-9);
  });
});

describe('the summary', () => {
  const t = (rises: Array<number | null>, trade: { peak: number; result: number } | null = null): EqRiseTrigger => ({
    symbol: 'A',
    name: 'A',
    signalDate: '2024-01-01',
    entryDate: '2024-01-02',
    entryPrice: 100,
    moves: rises.map((r) => (r === null ? null : { risePct: r, peakDay: 3, fallPct: -2, endPct: r / 2 })),
    trade: trade && { exitDate: '2024-02-01', exitPrice: 100 + trade.result, exitReason: 'TARGET', peakPct: trade.peak, peakDate: '2024-01-20', peakDay: 12, fallPct: -4, resultPct: trade.result, holdingDays: 30 },
    overlap: false,
  });

  it('per window over the triggers with it complete: median, average, how many reached each level', () => {
    const rows = riseSummary([t([2, 4, 12, 25, null], { peak: 30, result: 30 }), t([6, 8, 9, 40, null], { peak: 12, result: -5 }), t([1, 1, 3, null, null])], EQ_RISE_WINDOWS, [5, 10, 20]);
    expect(rows.map((r) => r.label)).toEqual(['Within 1W', 'Within 2W', 'Within 1M', 'Within 3M', 'Within 6M', 'Until your exit']);
    expect(rows[2]).toMatchObject({ count: 3, medianRisePct: 9, avgRisePct: 8, reached: [66.67, 33.33, 0], medianFallPct: -2, medianPeakDay: 3, medianEndPct: 4.5, endedUpPct: 100 });
    expect(rows[3]).toMatchObject({ count: 2, medianRisePct: 32.5, reached: [100, 100, 100] });
    expect(rows[4]).toMatchObject({ count: 0, medianRisePct: null, reached: [0, 0, 0], endedUpPct: null });
    expect(rows[5]).toMatchObject({ count: 2, medianRisePct: 21, reached: [100, 100, 50], medianEndPct: 12.5, endedUpPct: 50, medianPeakDay: 12 });
    expect(median([3, 1, 2])).toBe(2);
  });
});
