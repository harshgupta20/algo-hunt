/**
 * Liquid stocks: the money traded on a typical day (the median of close × volume over the last 63 stored sessions —
 * one block deal doesn't count), the lists a stock falls in (₹100 / 50 / 25 / 10 Cr+), the note while few stocks are
 * stored, and the figures worked out once per finished session.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EQ_PRESETS } from '../../src/shared/equity';
import type { Bars } from '../../src/server/equity/engine/bars';
import type { StoredCandles } from '../../src/server/equity/data/candleStore';
import { Liquidity, medianTurnoverCr } from '../../src/server/equity/data/liquidity';
import { Universe } from '../../src/server/equity/data/universe';

/** `days` candles trading `cr` crore a day at ₹100 (plus `spike` crore on one day). */
function bars(cr: number, days = 70, spike = 0): Bars {
  const date: string[] = [];
  const d0 = Date.UTC(2026, 6, 1);
  for (let i = 0; i < days; i++) date.push(new Date(d0 + i * 86_400_000).toISOString().slice(0, 10));
  const close = new Float64Array(days).fill(100);
  const volume = new Float64Array(days).fill((cr * 1e7) / 100);
  if (spike) volume[days - 5] = (spike * 1e7) / 100;
  return { date, open: close, high: close, low: close, close, volume, length: days };
}

const NSE = [
  { instrument_token: 1, tradingsymbol: 'BIG', name: 'BIG LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 2, tradingsymbol: 'MID', name: 'MID LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 3, tradingsymbol: 'THIN', name: 'THIN LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 4, tradingsymbol: 'NEW', name: 'NEW LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 5, tradingsymbol: 'NOFILE', name: 'NO FILE LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 99, tradingsymbol: 'NIFTY 50', name: 'NIFTY 50', segment: 'INDICES', instrument_type: 'EQ' },
];
const STORED: Record<number, Bars> = { 1: bars(120), 2: bars(30, 70, 5000), 3: bars(4), 4: bars(500, 10) };

function setup(stored = STORED) {
  let reads = 0;
  let now = Date.parse('2026-12-07T12:00:00Z'); // after Monday's close (IST)
  const store = {
    read: (token: number): StoredCandles | null => {
      reads++;
      const b = stored[token];
      return b ? { from: b.date[0]!, asOf: b.date.at(-1)!, checked: b.date.at(-1)!, bars: b } : null;
    },
  };
  const liquidity = new Liquidity(store, () => now);
  const universe = new Universe({
    kite: async (fn) => fn({ getInstruments: async (exchange: string) => (exchange === 'BSE' ? [] : NSE) }),
    lists: async () => [],
    fno: async () => ['BIG'],
    liquidity: (s) => liquidity.get(s),
    file: join(mkdtempSync(join(tmpdir(), 'eq-')), 'equity-instruments.json'),
  });
  return { universe, liquidity, reads: () => reads, later: (ms: number) => (now += ms) };
}

describe('liquid stocks', () => {
  it('a typical day: the median of the last 63 sessions — one huge block deal doesn’t make a stock liquid', () => {
    expect(medianTurnoverCr(bars(30, 70, 5000))).toBe(30);
    expect(medianTurnoverCr(bars(12.345))).toBe(12.35);
    expect(medianTurnoverCr(bars(500, 10))).toBeNull(); // too new to tell
  });

  it('each stock in the lists its traded value reaches; none without stored candles', async () => {
    const { universe } = setup();
    const by = new Map((await universe.all()).map((s) => [s.symbol, s]));
    const liq = (sym: string) => by.get(sym)!.presets.filter((p) => p.startsWith('LIQ'));
    expect(liq('BIG')).toEqual(['LIQ100', 'LIQ50', 'LIQ25', 'LIQ10']);
    expect(liq('MID')).toEqual(['LIQ25', 'LIQ10']);
    expect(liq('THIN')).toEqual([]);
    expect(liq('NEW')).toEqual([]);
    expect(liq('NOFILE')).toEqual([]);
    expect(by.get('BIG')).toMatchObject({ turnoverCr: 120, presets: expect.arrayContaining(['FNO', 'ALL']) });
    expect(by.get('NOFILE')!.turnoverCr).toBeNull();
    const counts = Object.fromEntries((await universe.presets()).map((p) => [p.preset, p.count]));
    expect(counts).toMatchObject({ LIQ100: 1, LIQ50: 1, LIQ25: 2, LIQ10: 2, FNO: 1, ALL: 5 });
    expect((await universe.search({ preset: 'LIQ25' })).stocks.map((s) => s.symbol)).toEqual(['BIG', 'MID']);
  });

  it('the dropdown: NIFTY 50, F&O, then the liquid lists', () => {
    expect(EQ_PRESETS.filter((p) => p.of === 'STOCKS').map((p) => p.value).slice(0, 6)).toEqual(['NIFTY50', 'FNO', 'LIQ100', 'LIQ50', 'LIQ25', 'LIQ10']);
  });

  it('says so while few stocks are stored on this computer', async () => {
    const { universe } = setup({ 1: bars(120) });
    const liq = (await universe.presets()).find((p) => p.preset === 'LIQ25')!;
    expect(liq.note).toMatch(/Measured on the 1 of 5 NSE stocks stored/);
    const none = setup({});
    expect((await none.universe.presets()).find((p) => p.preset === 'LIQ10')!.note).toMatch(/No candles stored on this computer yet/);
    expect((await setup().universe.presets()).find((p) => p.preset === 'LIQ10')!.note).toBeUndefined();
  });

  it('worked out once per finished session', async () => {
    const s = setup();
    await s.universe.all();
    await s.universe.all();
    await s.universe.presets();
    expect(s.reads()).toBe(5);
    s.later(24 * 3600_000); // the next session has closed
    await s.universe.all();
    expect(s.reads()).toBe(10);
  });
});
