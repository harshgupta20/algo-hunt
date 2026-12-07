/**
 * The history for the heatmaps (P&L by day / month / weekday, % return bands) and each trade next to its index over
 * the same days.
 */
import { describe, expect, it } from 'vitest';
import {
  buildTrades,
  chargesOf,
  closeOn,
  dayCells,
  defaultJournalSettings,
  indexReturn,
  monthCells,
  pctSpread,
  sectorIndexOf,
  sizeIndexOf,
  vsIndex,
  vsIndexSummary,
  weekdayOf,
  weekdayRows,
  withPrices,
  type JrBenchmarks,
  type JrOrder,
  type JrSettings,
} from '../../src/shared/journal';

let n = 0;
const o = (p: Partial<JrOrder> & Pick<JrOrder, 'date' | 'action' | 'symbol'>): JrOrder => ({
  id: `h${++n}`,
  account: 'Groww',
  qty: 10,
  price: 100,
  stopLoss: null,
  target: null,
  strategy: null,
  tags: [],
  fields: {},
  comments: null,
  source: 'APP',
  sourceId: null,
  sourceKey: null,
  row: null,
  edited: null,
  sheet: null,
  createdAt: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
  updatedAt: '',
  ...p,
});
const settings: JrSettings = { ...defaultJournalSettings(), accounts: [{ id: 'g', name: 'Groww', broker: 'Groww', capital: 1_000_000, aliases: [], archived: false }] };

// TCS: bought Mon 2 Mar, sold Wed 18 Mar (+₹1,000). INFY: bought Tue 3 Mar, sold Fri 3 Apr (−₹500). SBIN: held.
const orders = [
  o({ date: '2026-03-02', action: 'BUY', symbol: 'TCS', qty: 10, price: 1000 }),
  o({ date: '2026-03-18', action: 'SELL', symbol: 'TCS', qty: 10, price: 1100 }),
  o({ date: '2026-03-03', action: 'BUY', symbol: 'INFY', qty: 10, price: 500 }),
  o({ date: '2026-04-03', action: 'SELL', symbol: 'INFY', qty: 10, price: 450 }),
  o({ date: '2026-04-06', action: 'BUY', symbol: 'SBIN', qty: 10, price: 800 }),
];
const pos = withPrices(buildTrades(orders, settings).trades, new Map([['SBIN', { symbol: 'SBIN', name: null, sector: null, ltp: 880, prevClose: 870, from: 'KITE' as const, at: null }]]), '2026-04-20');
const charges = chargesOf(orders, settings);
const ALL = { from: null, to: null };

describe('history for the heatmaps', () => {
  it('by day: booked on the Sell day, charges on each Buy / Sell day, net', () => {
    const days = dayCells(pos, ALL, charges);
    expect(days.get('2026-03-18')).toMatchObject({ gross: 1000, closed: 1, wins: 1, sells: 1 });
    expect(days.get('2026-03-18')!.net).toBeCloseTo(1000 - charges.get(orders[1]!.id)!.total);
    expect(days.get('2026-03-02')!.gross).toBe(0);
    expect(days.get('2026-03-02')!.charges).toBeCloseTo(charges.get(orders[0]!.id)!.total);
    expect(days.get('2026-04-03')).toMatchObject({ gross: -500, closed: 1, wins: 0 });
    expect(dayCells(pos, { from: '2026-04-01', to: null }, charges).has('2026-03-18')).toBe(false);
  });

  it('by month: the days added up', () => {
    const months = monthCells(dayCells(pos, ALL, charges));
    expect(months.map((m) => [m.key, m.gross, m.closed])).toEqual([
      ['2026-03', 1000, 1],
      ['2026-04', -500, 1],
    ]);
    const total = [...charges.values()].reduce((s, c) => s + c.total, 0);
    expect(months.reduce((s, m) => s + m.charges, 0)).toBeCloseTo(total);
  });

  it('by weekday bought / sold; % return bands', () => {
    expect(weekdayOf('2026-03-02')).toBe(0);
    expect(weekdayOf('2026-03-07')).toBeNull(); // a Saturday
    const closed = pos.filter((p) => !p.open);
    const bought = weekdayRows(closed, 'BUY');
    expect([bought[0]!.trades, bought[0]!.pnl, bought[0]!.winRate, bought[1]!.trades, bought[1]!.pnl]).toEqual([1, 1000, 100, 1, -500]);
    expect(weekdayRows(closed, 'SELL').map((r) => r.trades)).toEqual([0, 0, 1, 0, 1]);
    const spread = pctSpread(closed);
    expect(spread.find((b) => b.label === '10% to 20%')!.count).toBe(1); // +10%
    expect(spread.find((b) => b.label === '−10% to −5%')!.count).toBe(1); // −10% sits in its band's low end
  });
});

describe('trades vs their index', () => {
  const series = { dates: ['2026-02-27', '2026-03-02', '2026-03-18', '2026-04-02', '2026-04-20'], closes: [100, 100, 105, 110, 99] };
  const b: JrBenchmarks = {
    stocks: { TCS: { size: 'NIFTY 50', sector: 'NIFTY IT' }, INFY: { size: 'NIFTY 50', sector: 'NIFTY IT' }, SBIN: { size: 'NIFTY 50', sector: null } },
    indices: { 'NIFTY 50': { key: 'NIFTY 50', name: 'Nifty 50', ...series }, 'NIFTY IT': { key: 'NIFTY IT', name: 'Nifty IT', dates: series.dates, closes: [50, 50, 50, 50, 50] } },
    missing: [],
  };

  it('a stock’s size and sector index', () => {
    expect(sizeIndexOf(['ALL', 'NIFTY500', 'MIDCAP150'])).toBe('NIFTY MIDCAP 150');
    expect(sizeIndexOf(['ALL'])).toBe('NIFTY MICROCAP250');
    expect(sectorIndexOf('Information Technology')).toBe('NIFTY IT');
    expect(sectorIndexOf('Textiles')).toBeNull();
    expect(sectorIndexOf(null)).toBeNull();
  });

  it('the index from the close on the buy day to the close on the sell day (the last close on or before each)', () => {
    expect(closeOn(series, '2026-03-01')).toEqual({ date: '2026-02-27', close: 100 });
    expect(closeOn(series, '2026-01-01')).toBeNull();
    expect(indexReturn(series, '2026-03-02', '2026-03-18')).toBeCloseTo(5);
    expect(indexReturn(series, '2026-03-03', '2026-04-03')).toBeCloseTo(10);
  });

  it('each trade: its % vs the index %, beat by, what the same money made in the index; the summary', () => {
    const rows = vsIndex(pos, b, 'SIZE', '2026-04-20');
    const tcs = rows.find((r) => r.key === pos.find((p) => p.symbol === 'TCS')!.key)!;
    expect(tcs).toMatchObject({ index: 'NIFTY 50', indexName: 'Nifty 50', putIn: 10_000, pnl: 1000 });
    expect(tcs.tradePct).toBeCloseTo(10);
    expect(tcs.indexPct).toBeCloseTo(5);
    expect(tcs.beatBy).toBeCloseTo(5);
    expect(tcs.indexPnl).toBeCloseTo(500);
    const sbin = rows.find((r) => r.key === pos.find((p) => p.symbol === 'SBIN')!.key)!;
    expect(sbin.indexPct).toBeCloseTo(-10); // open, bought Mon 6 Apr: the close on or before (2 Apr, 110) → the last close (99)
    expect(vsIndex(pos, b, 'SECTOR', '2026-04-20').find((r) => r.key === sbin.key)!.index).toBeNull();

    const s = vsIndexSummary(rows);
    expect(s.compared).toBe(3);
    expect(s.beat).toBe(2); // TCS +10 vs +5; SBIN +10 vs −1; INFY −10 vs +10
    expect(s.pnl).toBeCloseTo(1000 - 500 + 800);
    expect(s.extra).toBeCloseTo(s.pnl - s.indexPnl);
  });
});
