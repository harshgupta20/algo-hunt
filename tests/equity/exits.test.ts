/**
 * The exit comparison: which exits are compared (the strategy's own first, no duplicate of it), what a variant changes
 * (only the trailing stop / exit conditions and the target), and that every row is exactly the backtest of that
 * variant — the comparison shares the work between rows but must not change a single figure.
 */
import { describe, expect, it } from 'vitest';
import type { EqExitOption, EqStrategyDefinition } from '../../src/shared/equity';
import { EQ_EXIT_KINDS, EQ_ORDER_RULES, all, cond, defaultDefinition, defaultExitOptions, eqExitOptionsSchema, eqExitRequestSchema, exitPlan, exitVariants, ind, normalizeExitOptions, num, price, validateDefinition, withExit } from '../../src/shared/equity';
import { dailyBars } from '../../src/server/equity/engine/bars';
import { runBacktest, type StockCandles } from '../../src/server/equity/engine/backtest';
import { compareExits, exitRuns } from '../../src/server/equity/engine/exits';

/** A random walk of weekday candles (seeded — the same every run). */
function walk(seed: number, days: number, start = '2022-01-03'): StockCandles['daily'] {
  let x = seed;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const rows = [];
  let d = new Date(`${start}T00:00:00Z`);
  let close = 100 + seed % 50;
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

const strategy = (patch: Partial<EqStrategyDefinition['exit']> = {}): EqStrategyDefinition => ({
  ...defaultDefinition(),
  name: 'RSI 60 + SMA 20',
  entry: { when: all('entry', cond('e1', ind('RSI', { period: 14 }), 'CROSSES_ABOVE', num(60)), cond('e2', price('close'), 'GT', ind('SMA', { period: 20 }))), trigger: 'WHEN_TRUE' },
  exit: { targetPct: 30, stopLossPct: 10, trailingStopPct: 10, priceBase: 'AVERAGE', when: null, maxBars: null, ...patch },
  sizing: { mode: 'AMOUNT', value: 50_000 },
});

/** Every option switched on. */
const allOn = (): EqExitOption[] => defaultExitOptions().map((o) => ({ ...o, on: true }));
/** One option of a kind with these numbers (on). */
const opt = (kind: EqExitOption['kind'], params: Record<string, number> = {}, id = `${kind}-${JSON.stringify(params)}`): EqExitOption => ({ id, kind, on: true, params });

describe('the exits compared', () => {
  it('twenty exits to switch on, besides “no trailing”', () => {
    expect(EQ_EXIT_KINDS.filter((k) => k.kind !== 'NONE')).toHaveLength(20);
    expect(new Set(EQ_EXIT_KINDS.map((k) => k.kind)).size).toBe(EQ_EXIT_KINDS.length);
  });

  it('the strategy’s own first, then each exit that is on — as it starts: the common ones', () => {
    const v = exitVariants(strategy());
    expect(v[0]).toMatchObject({ key: 'yours', group: 'YOURS', label: 'Yours: trailing stop 10%', trailingStopPct: 10, when: null, maxBars: null });
    expect(v.map((x) => x.label)).toEqual(['Yours: trailing stop 10%', 'No trailing', 'Trailing stop 20%', 'Close below 50 DMA', 'Close below 21 EMA', 'RSI(14) below 60', 'Supertrend (10, 3) turns down', 'Close below the 20-day low']);
  });

  it('every exit switched on is a valid strategy, named in plain words', () => {
    const d = strategy();
    const v = exitVariants(d, allOn());
    expect(v).toHaveLength(22); // yours + no trailing + 20
    expect(v.map((x) => x.label)).toEqual([
      'Yours: trailing stop 10%',
      'No trailing',
      'Trailing stop 20%',
      'Close below 50 DMA',
      'Close below 21 EMA',
      '20 DMA crosses below 50 DMA',
      '9 EMA crosses below 21 EMA',
      'Weekly close below 10-week SMA',
      'RSI(14) below 60',
      'Weekly RSI(14) below 60',
      'Monthly RSI(14) below 60',
      'RSI(14) crosses below its 9 SMA',
      'MACD (12, 26, 9) below signal',
      'MACD (12, 26) below 0',
      'ROC(10) below 0%',
      '+DI crosses below −DI (14)',
      'ADX(14) below 20',
      'Supertrend (10, 3) turns down',
      'Weekly Supertrend (10, 3) turns down',
      'Close below the 20-day low',
      'Close below the lower Bollinger band (20, 2)',
      'Sell after 20 days',
    ]);
    for (const x of v) expect(validateDefinition(withExit(d, x, true)).filter((i) => i.severity === 'error'), x.label).toEqual([]);
    expect(exitRuns(d, allOn())).toHaveLength(44);
    // Read on the candles they name: weekly / monthly legs, the strategy's own otherwise.
    const leg = (key: string) => v.find((x) => x.key === key)!.when!.children[0]!;
    expect(leg('rsi-w-14-60')).toMatchObject({ tf: '1w' });
    expect(leg('rsi-m-14-60')).toMatchObject({ tf: '1M' });
    expect(leg('rsi-14-60')).not.toHaveProperty('tf');
    expect(leg('macd-12-26-9')).toMatchObject({ left: { indicator: 'MACD', output: 'line' }, op: 'CROSSES_BELOW', right: { indicator: 'MACD', output: 'signal' } });
    expect(leg('rsi-ma-14-9')).toMatchObject({ right: { indicator: 'RSI', ma: { type: 'SMA', period: 9 } } });
  });

  it('a weekly strategy reads weekly candles: no separate weekly options, weekly names', () => {
    const options = allOn();
    const { variants, skipped } = exitPlan({ ...strategy(), timeframe: '1w' }, options);
    expect(variants).toHaveLength(19);
    expect([...skipped.entries()]).toEqual([
      ['sma_w', 'NOT_HERE'],
      ['rsi_w', 'NOT_HERE'],
      ['supertrend_w', 'NOT_HERE'],
    ]);
    expect(variants.map((x) => x.label)).toEqual(expect.arrayContaining(['Close below 50-week SMA', 'Weekly RSI(14) below 60', 'Monthly RSI(14) below 60', 'Close below the 20-week low', 'Sell after 20 weeks']));
  });

  it('a variant changes only how a trade closes — the stop-loss, entry and money stay', () => {
    const d = strategy();
    const sma50 = exitVariants(d).find((x) => x.key === 'sma-50')!;
    const withTarget = withExit(d, sma50, true);
    expect(withTarget.exit).toMatchObject({ targetPct: 30, stopLossPct: 10, trailingStopPct: null, when: sma50.when, maxBars: null });
    expect(withTarget.entry).toEqual(d.entry);
    expect(withTarget.sizing).toEqual(d.sizing);
    expect(withExit(d, sma50, false).exit.targetPct).toBeNull();
    // A time exit: the holding limit, nothing else.
    const time = exitVariants(d, [opt('TIME', { bars: 30 })]).find((x) => x.key === 'time-30')!;
    expect(withExit(d, time, true).exit).toMatchObject({ targetPct: 30, stopLossPct: 10, trailingStopPct: null, when: null, maxBars: 30 });
  });

  it('with and without the target — only without when the strategy has none', () => {
    expect(exitRuns(strategy())).toHaveLength(16);
    expect(exitRuns(strategy({ targetPct: null })).every((r) => !r.target)).toBe(true);
    expect(exitRuns(strategy({ targetPct: null }))).toHaveLength(8);
  });
});

describe('the trader’s own exits', () => {
  // SMA 34 and 20 (20 twice), RSI(9) below 55, a 7.5 % trailing stop, MACD, Supertrend (7, 2.5), the 15-day low, 30 days.
  const mine: EqExitOption[] = [
    opt('SMA', { period: 34 }),
    opt('SMA', { period: 20 }, 'a'),
    opt('SMA', { period: 20 }, 'b'),
    opt('RSI', { period: 9, level: 55 }),
    opt('TRAIL', { pct: 7.5 }),
    opt('TRAIL', { pct: 10 }, 'like-yours'),
    opt('MACD', { fast: 12, slow: 26, signal: 9 }),
    opt('SUPERTREND', { period: 7, multiplier: 2.5 }),
    opt('LOW', { period: 15 }),
    opt('TIME', { bars: 30 }),
  ];

  it('each option that is on is one exit; one like an earlier row is left out', () => {
    const { variants: v, skipped } = exitPlan(strategy(), mine);
    expect(v.map((x) => x.label)).toEqual(['Yours: trailing stop 10%', 'Trailing stop 7.5%', 'Close below 34 DMA', 'Close below 20 DMA', 'RSI(9) below 55', 'MACD (12, 26, 9) below signal', 'Supertrend (7, 2.5) turns down', 'Close below the 15-day low', 'Sell after 30 days']);
    expect([...skipped.entries()]).toEqual([
      ['like-yours', 'SAME'],
      ['b', 'SAME'],
    ]);
    expect(v.find((x) => x.key === 'rsi-9-55')!.when!.children[0]).toMatchObject({ left: { indicator: 'RSI', params: { period: 9 } }, op: 'CROSSES_BELOW', right: { value: 55 } });
    expect(v.find((x) => x.key === 'supertrend-7-2.5')!.when!.children[0]).toMatchObject({ right: { indicator: 'SUPERTREND', params: { period: 7, multiplier: 2.5 } } });
    expect(v.find((x) => x.key === 'time-30')).toMatchObject({ trailingStopPct: null, when: null, maxBars: 30 });
    // Off = not compared.
    expect(exitVariants(strategy(), mine.map((o) => ({ ...o, on: o.kind === 'LOW' }))).map((x) => x.key)).toEqual(['yours', 'low-15']);
  });

  it('a kept list is tidied: missing numbers filled, whole periods, unknown exits dropped, every option there', () => {
    const tidy = normalizeExitOptions([opt('SMA', { period: 20.4 }, 's'), opt('TRAIL', { pct: 7.555 }, 't'), opt('RSI', {}, 'r'), { id: 'x', kind: 'NOPE' as EqExitOption['kind'], on: true, params: {} }]);
    expect(tidy).toHaveLength(EQ_EXIT_KINDS.length);
    expect(tidy.find((o) => o.id === 's')!.params).toEqual({ period: 20 });
    expect(tidy.find((o) => o.id === 't')!.params).toEqual({ pct: 7.56 });
    expect(tidy.find((o) => o.id === 'r')!.params).toEqual({ period: 14, level: 60 });
    expect(tidy.find((o) => o.kind === 'MACD')).toMatchObject({ on: false, params: { fast: 12, slow: 26, signal: 9 } });
    expect(tidy.map((o) => o.kind)).toEqual(EQ_EXIT_KINDS.map((k) => k.kind)); // catalog order
  });

  it('numbers outside what the engine takes are refused with the reason', () => {
    expect(eqExitOptionsSchema.safeParse(defaultExitOptions()).success).toBe(true);
    expect(eqExitOptionsSchema.safeParse(allOn()).success).toBe(true);
    const bad = (o: EqExitOption) => {
      const r = eqExitOptionsSchema.safeParse([o]);
      return r.success ? null : r.error.issues[0]!.message;
    };
    expect(bad(opt('SMA', { period: 1 }))).toBe('Close below SMA (DMA) — SMA period: at least 2');
    expect(bad(opt('EMA', { period: 20.5 }))).toBe('Close below EMA — EMA period: a whole number');
    expect(bad(opt('RSI', { period: 14, level: 100 }))).toBe('RSI crosses below — RSI level: at most 99');
    expect(bad(opt('RSI', { period: 14 }))).toBe('RSI crosses below — RSI level: a number');
    expect(bad(opt('SMA_CROSS', { fast: 50, slow: 20 }))).toBe('Fast SMA crosses below slow SMA — The fast average must be shorter than the slow one');
    expect(bad({ ...opt('SMA', { period: 1 }), on: false })).toBeNull(); // off: not run, not checked
    expect(eqExitOptionsSchema.safeParse([{ id: 'x', kind: 'NOPE', on: true, params: {} }]).success).toBe(false);
    const many = Array.from({ length: 60 }, (_, i) => opt('SMA', { period: i + 2 }));
    expect(eqExitOptionsSchema.safeParse(many).error?.issues[0]?.message).toBe('At most 60 exits in one comparison'); // 60 + yours
    // A request without exits = the defaults.
    expect(eqExitRequestSchema.safeParse({ strategyId: 's', symbols: ['AAA'], from: '2024-01-01', to: '2024-12-31', capital: null, maxPositions: null }).success).toBe(true);
  });

  it('with its own exits, every row is still that exit’s backtest', async () => {
    const candles: StockCandles[] = [13, 29, 47].map((seed) => ({ symbol: `S${seed}`, name: `S${seed}`, daily: walk(seed, 600) }));
    const end = candles[0]!.daily!.date.at(-1)!;
    const req = { symbols: candles.map((c) => c.symbol), from: '2023-01-02', to: end, capital: null, maxPositions: null };
    const runs = exitRuns(strategy(), mine);
    expect(runs).toHaveLength(18);
    const { rows } = await compareExits(strategy(), runs, req, candles, null, end);
    for (const [i, run] of runs.entries()) {
      const one = runBacktest(run.def, req, candles, null, end, EQ_ORDER_RULES);
      expect(rows[i]).toMatchObject({ key: run.variant.key, returnPct: one.returnPct, netPnl: one.netPnl, trades: one.stats.trades, maxDrawdownPct: one.maxDrawdownPct });
    }
    // The time exit really closes trades by time.
    expect(rows.find((r) => r.key === 'time-30' && r.target)!.closedBy.TIME).toBeGreaterThan(0);
  });
});

describe('every row is the backtest of its exit', () => {
  const candles: StockCandles[] = [11, 23, 37, 41, 59, 61].map((seed) => ({ symbol: `S${seed}`, name: `S${seed}`, daily: walk(seed, 700) }));
  const end = candles[0]!.daily!.date.at(-1)!;
  const req = { symbols: candles.map((c) => c.symbol), from: '2023-01-02', to: end, maxPositions: null };

  for (const capital of [null, 1_000_000]) {
    it(`same figures as running each variant on its own (${capital === null ? 'no capital limit' : '₹10 lakh capital'})`, async () => {
      // Every exit on: each kind of exit through the engine.
      const def = strategy();
      const runs = exitRuns(def, allOn());
      const { rows } = await compareExits(def, runs, { ...req, capital }, candles, null, end);
      expect(rows).toHaveLength(runs.length);
      expect(rows.reduce((a, r) => a + r.trades, 0)).toBeGreaterThan(200); // the walks trade enough to compare
      for (const [i, run] of runs.entries()) {
        const one = runBacktest(run.def, { ...req, capital }, candles, null, end, EQ_ORDER_RULES);
        const row = rows[i]!;
        expect({ key: row.key, target: row.target }).toEqual({ key: run.variant.key, target: run.target });
        expect(row).toMatchObject({
          returnPct: one.returnPct,
          cagrPct: one.cagrPct,
          maxDrawdownPct: one.maxDrawdownPct,
          netPnl: one.netPnl,
          investedMost: one.invested?.most ?? null,
          trades: one.stats.trades,
          winRate: one.stats.winRate,
          profitFactor: one.stats.profitFactor,
          avgHoldingDays: one.stats.avgHoldingDays,
          yearly: one.yearly,
        });
        const closed: Record<string, number> = {};
        for (const t of one.trades) closed[t.exitReason] = (closed[t.exitReason] ?? 0) + 1;
        expect(row.closedBy).toEqual(closed);
      }
      // The exits really differ: not every row has the same result.
      expect(new Set(rows.map((r) => r.netPnl)).size).toBeGreaterThan(20);
    });
  }
});
