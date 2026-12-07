/**
 * The journal's figures: trades from Buy / Sell rows (FIFO, part sells, adds), R and planned R:R from the stop-loss
 * and target, prices for the holdings, the summary on capital, breakdowns and the checks on the rows.
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_TIME,
  bookedCurve,
  buildTrades,
  countedOrders,
  uncountedOrders,
  capitalOf,
  defaultJournalSettings,
  discipline,
  filterTrades,
  groupRows,
  monthly,
  rDistribution,
  summarize,
  withPrices,
  type JrOrder,
  type JrQuote,
  type JrSettings,
} from '../../src/shared/journal';

let n = 0;
function o(p: Partial<JrOrder> & Pick<JrOrder, 'date' | 'action' | 'symbol'>): JrOrder {
  n++;
  return {
    id: `o${n}`,
    account: 'Main',
    qty: 0,
    price: 0,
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
  };
}

const settings: JrSettings = {
  ...defaultJournalSettings(),
  accounts: [
    { id: 'a', name: 'Main', broker: 'Zerodha', capital: 1_000_000, aliases: ['Zerodha main'], archived: false },
    { id: 'b', name: 'Wife', broker: null, capital: 500_000, aliases: [], archived: false },
  ],
  strategies: [{ id: 's', name: 'Swing', aliases: ['swing trade'], archived: false }],
  tags: [{ id: 't', name: 'Breakout', aliases: [], archived: false }],
  fields: [{ id: 'f', name: 'Market trend', options: ['Up', 'Down'], aliases: ['Trend'] }],
};

const quote = (symbol: string, ltp: number, prevClose: number | null = null): [string, JrQuote] => [symbol, { symbol, name: symbol, sector: 'IT', ltp, prevClose, from: 'KITE', at: null }];

describe('trades from Buy / Sell rows', () => {
  it('a buy, an add and two sells: FIFO profit, average prices, R and planned R:R', () => {
    const { trades, checks } = buildTrades(
      [
        o({ date: '2026-01-05', action: 'BUY', symbol: 'TCS', qty: 10, price: 100, stopLoss: 90, target: 130, strategy: 'swing trade', tags: ['Breakout'], fields: { Trend: 'Up' } }),
        o({ date: '2026-01-10', action: 'BUY', symbol: 'TCS', qty: 10, price: 110 }),
        o({ date: '2026-01-20', action: 'SELL', symbol: 'TCS', qty: 15, price: 120 }),
        o({ date: '2026-02-02', action: 'SELL', symbol: 'TCS', qty: 5, price: 105, comments: 'Weak close' }),
      ],
      settings,
    );
    expect(checks).toEqual([]);
    expect(trades).toHaveLength(1);
    const t = trades[0]!;
    // 10 @100 + 5 @110 sold at 120 = 200 + 50; 5 @110 sold at 105 = −25
    expect(t).toMatchObject({ open: false, closeDate: '2026-02-02', realized: 225, avgEntry: 105, entryValue: 2100, maxQty: 20, strategy: 'Swing', tags: ['Breakout'], fields: { 'Market trend': 'Up' } });
    expect(t.avgExit).toBeCloseTo(116.25);
    // risk: 10 × (100 − 90) + 10 × (110 − 90) = 300; planned (130 − 100) / (100 − 90) = 3
    expect(t.risk).toBe(300);
    expect(t.plannedRR).toBe(3);
    expect(t.booked).toEqual([
      { date: '2026-01-20', pnl: 250 },
      { date: '2026-02-02', pnl: -25 },
    ]);
    const [p] = withPrices(trades, new Map(), '2026-03-01');
    expect(p!.r).toBeCloseTo(0.75);
    expect(p!.outcome).toBe('WIN');
    expect(p!.days).toBe(28);
  });

  it('a holding: what is held, its value at the price, the stop-loss and target from it, risk to the stop', () => {
    const { trades } = buildTrades(
      [
        o({ date: '2026-03-02', action: 'BUY', symbol: 'INFY', qty: 100, price: 1500, stopLoss: 1400, target: 1800 }),
        o({ date: '2026-03-09', action: 'SELL', symbol: 'INFY', qty: 40, price: 1600 }),
        o({ date: '2026-03-12', action: 'MOVE', symbol: 'INFY', stopLoss: 1550 }),
      ],
      settings,
    );
    const [p] = withPrices(trades, new Map([quote('INFY', 1650, 1640)]), '2026-03-15');
    expect(p).toMatchObject({ open: true, qty: 60, avgOpen: 1500, openCost: 90_000, realized: 4000, value: 99_000, unrealized: 9000, pnl: 13_000, dayChange: 600, firstStop: 1400, stop: 1550 });
    expect(p!.atStop).toBe(3000); // the stop now locks in (1550 − 1500) × 60
    expect(p!.riskNow).toBe(6000); // (1650 − 1550) × 60 lost from today's price
    expect(p!.toStopPct).toBeCloseTo(-6.06, 1);
    expect(p!.toTargetPct).toBeCloseTo(9.09, 1);
    expect(p!.r).toBeCloseTo(13_000 / 10_000);
  });

  it('accounts are separate; a sell back to zero ends the trade and the next buy starts a new one', () => {
    const { trades } = buildTrades(
      [
        o({ date: '2026-01-02', action: 'BUY', symbol: 'SBIN', qty: 10, price: 500 }),
        o({ date: '2026-01-02', action: 'BUY', symbol: 'SBIN', qty: 5, price: 505, account: 'wife' }),
        o({ date: '2026-01-03', action: 'SELL', symbol: 'SBIN', qty: 10, price: 520 }),
        o({ date: '2026-01-04', action: 'BUY', symbol: 'SBIN', qty: 10, price: 510, account: 'zerodha MAIN' }),
      ],
      settings,
    );
    expect(trades.map((t) => [t.account, t.open, t.qty, t.realized])).toEqual([
      ['Main', false, 0, 200],
      ['Main', true, 10, 0],
      ['Wife', true, 5, 0],
    ]);
  });

  it('same day: the buy counts before the sell, whatever order they were typed in', () => {
    const { trades, checks } = buildTrades(
      [o({ date: '2026-01-05', action: 'SELL', symbol: 'ITC', qty: 10, price: 410 }), o({ date: '2026-01-05', action: 'BUY', symbol: 'ITC', qty: 10, price: 400 })],
      settings,
    );
    expect(checks).toEqual([]);
    expect(trades[0]).toMatchObject({ open: false, realized: 100, direction: 'LONG' });
  });

  it('lists what to check: sold with none held, sold more than held, a stop above the buy, names not in the lists', () => {
    const { trades, checks } = buildTrades(
      [
        o({ date: '2026-01-02', action: 'SELL', symbol: 'HDFCBANK', qty: 5, price: 1600 }),
        o({ date: '2026-01-02', action: 'BUY', symbol: 'TCS', qty: 5, price: 100, stopLoss: 105, account: 'Old demat', strategy: 'Scalp', tags: ['Gap'], fields: { 'Market trend': 'Flat' } }),
        o({ date: '2026-01-03', action: 'SELL', symbol: 'TCS', qty: 8, price: 110, account: 'Old demat' }),
        o({ date: '2026-01-03', action: 'MOVE', symbol: 'WIPRO', stopLoss: 300 }),
      ],
      settings,
    );
    expect(checks.map((c) => c.kind).sort()).toEqual(['ACCOUNT', 'ACCOUNT', 'FIELD', 'MOVE_UNHELD', 'SOLD_UNHELD', 'SOLD_UNHELD', 'STOP_SIDE', 'STRATEGY', 'TAG']);
    expect(checks.find((c) => c.kind === 'ACCOUNT')).toMatchObject({ value: 'Old demat' });
    expect(checks.filter((c) => c.kind === 'SOLD_UNHELD').map((c) => c.message)).toEqual([expect.stringMatching(/^Sold 5 with none held/), expect.stringMatching(/^Sold 8 — 3 more than the 5 held/)]);
    // The extra 3 sold become a (flagged) short so the totals still add up
    expect(trades.filter((t) => t.direction === 'SHORT').map((t) => [t.symbol, t.qty])).toEqual([
      ['HDFCBANK', 5],
      ['TCS', 3],
    ]);
  });
});

describe('the summary and the analysis', () => {
  const orders = [
    o({ date: '2026-01-05', action: 'BUY', symbol: 'TCS', qty: 10, price: 100, stopLoss: 90, target: 120, strategy: 'Swing', tags: ['Breakout'] }),
    o({ date: '2026-01-25', action: 'SELL', symbol: 'TCS', qty: 10, price: 120 }), // +200, +2R, target reached
    o({ date: '2026-02-03', action: 'BUY', symbol: 'ITC', qty: 100, price: 400, stopLoss: 390 }),
    o({ date: '2026-02-10', action: 'SELL', symbol: 'ITC', qty: 100, price: 370 }), // −3000, −3R: stop not kept
    o({ date: '2026-02-12', action: 'BUY', symbol: 'SBIN', qty: 50, price: 600, stopLoss: 570, account: 'Wife', strategy: 'Positional' }),
  ];
  const { trades } = buildTrades(orders, settings);
  const pos = withPrices(trades, new Map([quote('SBIN', 630, 620)]), '2026-03-01');

  it('P&L and % return on the capital of the accounts in view; money in trades, open risk, cash', () => {
    const s = summarize(pos, ALL_TIME, capitalOf(settings, ALL_TIME, ['Main', 'Wife']));
    expect(s).toMatchObject({ capital: 1_500_000, booked: -2800, unrealized: 1500, total: -1300, invested: 30_000, value: 31_500, open: 1, openRisk: 3000, atStop: -1500, noStop: 0, dayChange: 500 });
    expect(s.returnPct).toBeCloseTo(-1300 / 15_000);
    expect(s.cash).toBe(1_500_000 - 2800 - 30_000);
    // free cash is net of every charge paid
    expect(summarize(pos, ALL_TIME, capitalOf(settings, ALL_TIME, ['Main', 'Wife']), 412.5).cash).toBe(1_500_000 - 2800 - 412.5 - 30_000);
    expect(s.stats).toMatchObject({ trades: 2, wins: 1, losses: 1, winRate: 50, grossWin: 200, grossLoss: 3000 });
    expect(s.stats.avgR).toBeCloseTo(-0.5);

    const main = { ...ALL_TIME, accounts: ['Main'] };
    const m = summarize(filterTrades(pos, main), main, capitalOf(settings, main, ['Main', 'Wife']));
    expect(m).toMatchObject({ capital: 1_000_000, booked: -2800, open: 0 });
  });

  it('a period: what was booked and closed in it (holdings are always today’s)', () => {
    const feb = { ...ALL_TIME, from: '2026-02-01', to: '2026-02-28' };
    const s = summarize(pos, feb, capitalOf(settings, feb, ['Main', 'Wife']));
    expect(s).toMatchObject({ booked: -3000, unrealized: 1500, open: 1 });
    expect(s.stats.trades).toBe(1);
    expect(monthly(pos, ALL_TIME)).toEqual([
      { month: '2026-01', pnl: 200, trades: 1, wins: 1 },
      { month: '2026-02', pnl: -3000, trades: 1, wins: 0 },
    ]);
  });

  it('by strategy, by account; the R spread; how the plan was kept', () => {
    const caps = new Map([
      ['Main', 1_000_000],
      ['Wife', 500_000],
    ]);
    const byStrat = Object.fromEntries(groupRows(pos, 'strategy', ALL_TIME, caps).map((g) => [g.key, g]));
    expect(byStrat.Swing).toMatchObject({ booked: 200, open: 0 });
    expect(byStrat['No strategy']).toMatchObject({ booked: -3000 });
    expect(byStrat.Positional).toMatchObject({ open: 1, unrealized: 1500, exposurePct: 100 });
    const byAcc = Object.fromEntries(groupRows(pos, 'account', ALL_TIME, caps).map((g) => [g.key, g]));
    expect(byAcc.Wife!.returnPct).toBeCloseTo(0.3);
    const closed = pos.filter((p) => !p.open);
    expect(rDistribution(closed).filter((b) => b.count).map((b) => b.label)).toEqual(['−2R or worse', '+1R to +2R']);
    expect(discipline(closed)).toMatchObject({ trades: 2, withStop: 2, withTarget: 1, bigLosses: 1, beyondStop: 2000, reachedTarget: 1, winnersWithTarget: 1 });
  });

  it('the booked P&L curve from 0, with its fall from the best as % of the capital', () => {
    const c = bookedCurve(pos, ALL_TIME, 1_000_000);
    expect(c.map((p) => [p.date, p.equity])).toEqual([
      ['2026-01-24', 0],
      ['2026-01-25', 200],
      ['2026-02-10', -2800],
    ]);
    expect(c.at(-1)!.drawdownPct).toBeCloseTo((-3000 / 1_000_000) * 100);
    expect(bookedCurve(pos, ALL_TIME, null).every((p) => p.drawdownPct === 0)).toBe(true);
  });

  it('rows switched off are left out of the figures; a trade with a row marked unlisted is unlisted', () => {
    const rows = [
      o({ date: '2026-11-01', action: 'BUY', symbol: 'TCS', qty: 10, price: 3000 }),
      o({ date: '2026-11-02', action: 'BUY', symbol: 'NSE INDIA', qty: 50, price: 1800, listed: false }),
      o({ date: '2026-11-03', action: 'BUY', symbol: 'INFY', qty: 5, price: 1500, counted: false }),
    ];
    const on = buildTrades(countedOrders(rows), settings).trades;
    expect(on.map((t) => [t.symbol, t.listed])).toEqual([
      ['TCS', true],
      ['NSE INDIA', false],
    ]);
    expect(buildTrades(uncountedOrders(rows), settings).trades.map((t) => t.symbol)).toEqual(['INFY']);
  });
});
