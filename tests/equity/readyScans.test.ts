/** Ready-made scans (the screener's and Research → My scans'): all valid, and the RSI 60 + Bollinger one finds a breakout. */
import { describe, expect, it } from 'vitest';
import { EQ_READY_SCANS, defaultDefinition, hasErrors, validateDefinition, type EqStrategyDefinition } from '../../src/shared/equity';
import { dailyBars } from '../../src/server/equity/engine/bars';
import { screenStock } from '../../src/server/equity/engine/screen';

const asScan = (id: string): EqStrategyDefinition => {
  const s = EQ_READY_SCANS.find((x) => x.id === id)!;
  return { ...defaultDefinition(), name: s.name, timeframe: '1d', entry: { when: s.rules(), trigger: 'WHEN_TRUE' } };
};

/** Weekday candles from 2025-01-06, one per close given (open = previous close, a small range around it). */
function bars(closes: number[]) {
  const out = [];
  let t = Date.parse('2025-01-06T04:00:00Z');
  for (let i = 0; i < closes.length; i++) {
    while ([0, 6].includes(new Date(t).getUTCDay())) t += 86_400_000;
    const c = closes[i]!;
    const o = i ? closes[i - 1]! : c;
    out.push({ time: t / 1000, open: o, high: Math.max(o, c) * 1.002, low: Math.min(o, c) * 0.998, close: c, volume: 1000 });
    t += 86_400_000;
  }
  return dailyBars(out);
}

describe('ready-made scans', () => {
  it('every one is a valid scan', () => {
    expect(EQ_READY_SCANS.length).toBeGreaterThan(3);
    for (const s of EQ_READY_SCANS) expect(hasErrors(validateDefinition(asScan(s.id))), s.id).toBe(false);
  });

  it('daily RSI crosses 60 + close above the upper Bollinger band: found on the breakout day only', () => {
    const flat = Array.from({ length: 300 }, (_, i) => 100 + Math.sin(i / 2) * 0.5);
    const def = asScan('rsi60-bb');
    const breakout = bars([...flat, 106]);
    const hit = screenStock(def, { symbol: 'X', name: 'X', daily: breakout }, breakout.date.at(-1)!);
    expect(hit).toMatchObject({ entry: true, fresh: true });
    const quiet = bars(flat);
    expect(screenStock(def, { symbol: 'X', name: 'X', daily: quiet }, quiet.date.at(-1)!).entry).toBe(false);
  });
});
