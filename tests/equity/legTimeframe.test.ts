/**
 * A condition's own timeframe (Daily / Weekly / Monthly, 2026-12-06): longer timeframes are read on the candle still
 * forming (like Chartink) and crossings compare with that timeframe's previous candle. Proved three ways:
 *   1. the step-by-step indicators (stream.ts) give exactly the column functions' values, candle by candle;
 *   2. every forming value equals a brute-force recompute — the data cut at that day, weeks / months rebuilt, the
 *      last candle's value;
 *   3. a hand-worked weekly cross.
 */
import { describe, expect, it } from 'vitest';
import type { EqCondition, EqOperand, EqStrategyDefinition } from '../../src/shared/equity';
import { all, cond, conditionText, defaultDefinition, ind, num, price, settleBars, settleDays, MONTHLY_SETTLE_CAP_DAYS, eqGroupSchema } from '../../src/shared/equity';
import { dailyBars, monthlyBars, sliceBars, weeklyBars, type Bars } from '../../src/server/equity/engine/bars';
import { Evaluator, TRUE, FALSE, buildTimeline, stockSeries } from '../../src/server/equity/engine/evaluate';
import { operandColumn } from '../../src/server/equity/engine/indicators';
import { operandStream } from '../../src/server/equity/engine/stream';
import { warmupDays } from '../../src/server/equity/EquityService';

type Series = Exclude<EqOperand, { kind: 'NUMBER' }>;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 2 ** 32);
}

/** Weekday trading days from `start`, a random walk with real-looking candles. */
function randomBars(days: number, seed = 1, start = '2023-01-02'): Bars {
  const r = rng(seed);
  const rows = [];
  let close = 500;
  let t = Date.parse(`${start}T00:00:00+05:30`);
  while (rows.length < days) {
    const wd = new Date(t + 5.5 * 3600_000).getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const open = close * (1 + (r() - 0.5) * 0.02);
      close = Math.max(5, open * (1 + (r() - 0.48) * 0.04));
      const high = Math.max(open, close) * (1 + r() * 0.015);
      const low = Math.min(open, close) * (1 - r() * 0.015);
      rows.push({ time: t / 1000, open, high, low, close, volume: Math.round(1000 + r() * 9000) });
    }
    t += 86_400_000;
  }
  return dailyBars(rows);
}

const OPERANDS: Series[] = [
  price('close') as Series,
  price('high') as Series,
  price('volume') as Series,
  ind('SMA', { period: 5 }) as Series,
  ind('SMA', { period: 10 }, { source: 'volume' }) as Series,
  ind('EMA', { period: 8 }) as Series,
  ind('WMA', { period: 6 }) as Series,
  ind('RSI', { period: 14 }) as Series,
  ind('RSI', { period: 14 }, { ma: { type: 'SMA', period: 9 } }) as Series,
  ind('RSI', { period: 7 }, { ma: { type: 'EMA', period: 5 } }) as Series,
  ind('RSI', { period: 7 }, { ma: { type: 'WMA', period: 4 } }) as Series,
  ind('MACD', { fast: 5, slow: 12, signal: 4 }) as Series,
  ind('MACD', { fast: 5, slow: 12, signal: 4 }, { output: 'signal' }) as Series,
  ind('MACD', { fast: 5, slow: 12, signal: 4 }, { output: 'hist' }) as Series,
  ind('BB', { period: 10, stdDev: 2 }) as Series,
  ind('BB', { period: 10, stdDev: 2 }, { output: 'lower' }) as Series,
  ind('BB', { period: 10, stdDev: 2 }, { output: 'percentB' }) as Series,
  ind('BB', { period: 10, stdDev: 1.5 }, { output: 'bandwidth' }) as Series,
  ind('ATR', { period: 10 }) as Series,
  ind('ATR', { period: 10 }, { ma: { type: 'SMA', period: 3 } }) as Series,
  ind('SUPERTREND', { period: 7, multiplier: 3 }) as Series,
  ind('SUPERTREND', { period: 7, multiplier: 2 }, { output: 'direction' }) as Series,
  ind('ADX', { period: 7, smoothing: 7 }) as Series,
  ind('DMI', { period: 7 }) as Series,
  ind('DMI', { period: 7 }, { output: 'minus' }) as Series,
  ind('HIGHEST', { period: 5 }) as Series,
  ind('LOWEST', { period: 5 }, { source: 'close' }) as Series,
  ind('ROC', { period: 4 }) as Series,
  ind('SMA', { period: 5 }, { multiplier: 1.5 }) as Series,
];

const same = (a: number, b: number) => (Number.isNaN(a) && Number.isNaN(b)) || a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

describe('step-by-step indicators = the column functions', () => {
  it('every indicator, line, moving average and multiplier, candle by candle (daily and weekly candles)', () => {
    const daily = randomBars(320, 7);
    for (const b of [daily, weeklyBars(daily, '2099-01-01'), monthlyBars(daily)]) {
      for (const o of OPERANDS) {
        const col = operandColumn(b, o);
        const step = operandStream(o);
        for (let i = 0; i < b.length; i++) {
          const v = step.push({ open: b.open[i]!, high: b.high[i]!, low: b.low[i]!, close: b.close[i]!, volume: b.volume[i]! });
          expect(same(v, col[i]!), `${JSON.stringify(o)} @${i}: ${v} vs ${col[i]}`).toBe(true);
        }
      }
    }
  });
  it('a copy carries on independently of the original', () => {
    const b = randomBars(80, 3);
    const a = operandStream(ind('RSI', { period: 14 }, { ma: { type: 'EMA', period: 5 } }) as Series);
    for (let i = 0; i < 60; i++) a.push({ open: b.open[i]!, high: b.high[i]!, low: b.low[i]!, close: b.close[i]!, volume: b.volume[i]! });
    const c = a.clone();
    const next = { open: b.open[60]!, high: b.high[60]!, low: b.low[60]!, close: b.close[60]!, volume: b.volume[60]! };
    const fromCopy = c.push(next);
    c.push({ ...next, close: next.close * 2 }); // the copy moves on; the original must not
    expect(a.push(next)).toBe(fromCopy);
  });
});

/** The value a longer timeframe shows at daily index `d`: data cut at `d`, weeks / months rebuilt, the last candle (and the one before it). */
function bruteForming(daily: Bars, tf: '1w' | '1M', o: Series, d: number): { cur: number; prev: number } {
  const cut = sliceBars(daily, 0, d + 1);
  const p = tf === '1w' ? weeklyBars(cut, cut.date[d]!) : monthlyBars(cut);
  const col = operandColumn(p, o);
  return { cur: col[p.length - 1]!, prev: p.length > 1 ? col[p.length - 2]! : NaN };
}

describe('longer timeframes on the candle still forming (= a brute-force recompute)', () => {
  const daily = randomBars(300, 11);
  const s = stockSeries(daily, daily.date.at(-1)!);
  it('weekly and monthly values on a daily check, every day', () => {
    const ev = new Evaluator(s, buildTimeline(s, '1d'));
    for (const tf of ['1w', '1M'] as const) {
      for (const o of OPERANDS) {
        const r = ev.readBoth(o, tf);
        for (let k = 0; k < ev.checks; k++) {
          const want = bruteForming(daily, tf, o, k);
          expect(same(r.cur[k]!, want.cur), `${tf} ${JSON.stringify(o)} cur @${daily.date[k]}: ${r.cur[k]} vs ${want.cur}`).toBe(true);
          expect(same(r.prev[k]!, want.prev), `${tf} ${JSON.stringify(o)} prev @${daily.date[k]}: ${r.prev[k]} vs ${want.prev}`).toBe(true);
        }
      }
    }
  });
  it('monthly values on a weekly check; daily values on a weekly check (the check’s day)', () => {
    const t = buildTimeline(s, '1w');
    const ev = new Evaluator(s, t);
    for (const o of OPERANDS) {
      const m = ev.readBoth(o, '1M');
      const dcol = operandColumn(daily, o);
      const d = ev.readBoth(o, '1d');
      for (let k = 0; k < ev.checks; k++) {
        const day = t.daily[k]!;
        const want = bruteForming(daily, '1M', o, day);
        expect(same(m.cur[k]!, want.cur)).toBe(true);
        expect(same(m.prev[k]!, want.prev)).toBe(true);
        expect(same(d.cur[k]!, dcol[day]!)).toBe(true);
        expect(same(d.prev[k]!, day > 0 ? dcol[day - 1]! : NaN)).toBe(true);
      }
    }
  });
  it('N weeks back from the forming one reads the completed weeks', () => {
    const ev = new Evaluator(s, buildTimeline(s, '1d'));
    const o = { ...(ind('RSI', { period: 14 }) as object), barsAgo: 1 } as Series;
    const weekly = weeklyBars(daily, daily.date.at(-1)!);
    const col = operandColumn(weekly, ind('RSI', { period: 14 }) as Series);
    const r = ev.readBoth(o, '1w');
    const last = daily.length - 1;
    // The last day's week is the last weekly candle: one week back = the week before it.
    expect(same(r.cur[last]!, col[weekly.length - 2]!)).toBe(true);
  });
});

describe('crossings on a longer timeframe compare with its previous candle', () => {
  // Week 1 closes at 100; in week 2 the close goes 103, 104, 106 (Wed), 107, 104 (Fri); week 3 opens at 106.
  const rows: Array<[string, number]> = [
    ['2025-01-06', 99],
    ['2025-01-07', 98],
    ['2025-01-08', 99],
    ['2025-01-09', 101],
    ['2025-01-10', 100],
    ['2025-01-13', 103],
    ['2025-01-14', 104],
    ['2025-01-15', 106],
    ['2025-01-16', 107],
    ['2025-01-17', 104],
    ['2025-01-20', 106],
  ];
  const daily = dailyBars(rows.map(([d, c]) => ({ time: Date.parse(`${d}T00:00:00+05:30`) / 1000, open: c, high: c + 1, low: c - 1, close: c, volume: 1000 })));
  const s = stockSeries(daily, '2025-01-20');
  it('"Weekly Close crosses above 105" holds on the days this week is above it while last week ended below — like Chartink', () => {
    const ev = new Evaluator(s, buildTimeline(s, '1d'));
    const c: EqCondition = { ...cond('w', price('close'), 'CROSSES_ABOVE', num(105)), tf: '1w' };
    const v = Array.from(ev.node(c));
    // Mon 13: 103 · Tue: 104 · Wed: 106 ✓ · Thu: 107 ✓ (last week still 100) · Fri: 104 · Mon 20: 106 ✓ (last week ended 104).
    expect(v.slice(5)).toEqual([FALSE, FALSE, TRUE, TRUE, FALSE, TRUE]);
    // The same on daily candles crosses only on Wed 15 (and Mon 20).
    const dly = Array.from(ev.node(cond('d', price('close'), 'CROSSES_ABOVE', num(105))));
    expect(dly.slice(5)).toEqual([FALSE, FALSE, TRUE, FALSE, FALSE, TRUE]);
    expect(ev.describe(c, 7)).toBe('Weekly Close 106.00 crosses above 105 (previous week 100.00)');
  });
});

describe('the strategy around it', () => {
  it('reads as "Weekly RSI(14) crosses above 60" in a daily strategy (no prefix on its own timeframe)', () => {
    const c: EqCondition = { ...cond('a', ind('RSI', { period: 14 }), 'CROSSES_ABOVE', num(60)), tf: '1w' };
    expect(conditionText(c, '1d')).toBe('Weekly RSI(14) crosses above 60');
    expect(conditionText({ ...c, tf: '1M' }, '1d')).toBe('Monthly RSI(14) crosses above 60');
    expect(conditionText({ ...c, tf: '1d' }, '1d')).toBe('RSI(14) crosses above 60');
    expect(eqGroupSchema.safeParse(all('g', c)).success).toBe(true);
    expect(eqGroupSchema.safeParse(all('g', { ...c, tf: '1y' } as unknown as EqCondition)).success).toBe(false);
  });
  it('warm-up: each condition on its own timeframe; monthly capped; a single-timeframe strategy unchanged', () => {
    const base = defaultDefinition();
    const plain: EqStrategyDefinition = { ...base, name: 'x', entry: { when: all('e', cond('a', ind('RSI', { period: 14 }), 'GT', num(60))), trigger: 'WHEN_TRUE' } };
    expect(warmupDays(plain)).toBe(Math.max(60, Math.ceil(settleBars(plain) * 1.6) + 30));
    const weekly = { ...plain, entry: { ...plain.entry, when: all('e', { ...cond('a', ind('RSI', { period: 14 }), 'GT', num(60)), tf: '1w' as const }) } };
    expect(settleDays(weekly)).toBe(settleBars(weekly) * 7);
    const monthly = { ...plain, entry: { ...plain.entry, when: all('e', { ...cond('a', ind('RSI', { period: 14 }), 'GT', num(60)), tf: '1M' as const }) } };
    expect(settleDays(monthly)).toBe(MONTHLY_SETTLE_CAP_DAYS);
  });
});
