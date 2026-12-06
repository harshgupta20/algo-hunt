/**
 * Quick scans and alerts: candles kept on this computer (file format, updates that compare an overlap with Kite,
 * a re-adjusted history fetched again), the screener's two-check evaluation equal to the full one, the background
 * refresh, and alerts — checked once per close, caught up after a gap, sent through the notifier, paper-traded
 * with the backtest engine.
 */
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EqDelivery, EqStrategyDefinition } from '../../src/shared/equity';
import { all, cond, defaultDefinition, ind, num, price } from '../../src/shared/equity';
import { CandleCache, type DailySource } from '../../src/server/equity/data/candles';
import { CandleStore, decodeCandles, encodeCandles } from '../../src/server/equity/data/candleStore';
import { CandleRefresh } from '../../src/server/equity/data/refresh';
import { Universe } from '../../src/server/equity/data/universe';
import { dailyBars, type Bars } from '../../src/server/equity/engine/bars';
import { prepareStock } from '../../src/server/equity/engine/backtest';
import { screenStock } from '../../src/server/equity/engine/screen';
import { TRUE, UNKNOWN } from '../../src/server/equity/engine/evaluate';
import { EquityService } from '../../src/server/equity/EquityService';
import { MemoryEquityStore } from '../../src/server/equity/store/MemoryEquityStore';
import type { Message } from '../../src/server/equity/alerts/message';

const ist = (date: string, hhmm = '18:00') => Date.parse(`${date}T${hhmm}:00+05:30`);
const tmp = () => mkdtempSync(join(tmpdir(), 'eq-store-'));

/** Weekday candles from 2024-01-01: closes from `close(i)`. */
class FakeKite implements DailySource {
  calls: Array<{ token: number; from: string; to: string }> = [];
  bump = 1; // multiply every price (a re-adjusted history)
  constructor(private readonly close: (token: number, i: number) => number) {}
  async getCandles(q: { token: number; from: string; to: string }) {
    this.calls.push({ token: q.token, from: q.from, to: q.to });
    const out = [];
    let d = Date.parse('2024-01-01T00:00:00Z');
    for (let i = 0; ; d += 86_400_000) {
      const date = new Date(d).toISOString().slice(0, 10);
      if (date > q.to) break;
      if ([0, 6].includes(new Date(d).getUTCDay())) continue;
      const c = Math.round(this.close(q.token, i++) * this.bump * 100) / 100;
      if (date >= q.from)
        out.push({ time: Date.parse(`${date}T00:00:00+05:30`) / 1000, open: c, high: Math.round(c * 1.01 * 100) / 100, low: Math.round(c * 0.99 * 100) / 100, close: c, volume: 1000 + i });
    }
    return out;
  }
}

describe('candles on this computer', () => {
  it('a file round-trips exactly: whole paise as integers, other prices as they are', () => {
    const bars = dailyBars([
      { time: Date.parse('2026-12-03T00:00:00+05:30') / 1000, open: 101.05, high: 103.2, low: 100.1, close: 102.35, volume: 12345 },
      { time: Date.parse('2026-12-04T00:00:00+05:30') / 1000, open: 102.35, high: 104, low: 101.95, close: 103.8, volume: 3_000_000_000 },
    ]);
    const back = decodeCandles(encodeCandles({ from: '2010-01-01', asOf: '2026-12-04', checked: '2026-12-04', bars }));
    expect(back.from).toBe('2010-01-01');
    expect(back.checked).toBe('2026-12-04');
    expect(back.bars.date).toEqual(['2026-12-03', '2026-12-04']);
    expect([...back.bars.close]).toEqual([102.35, 103.8]);
    expect([...back.bars.volume]).toEqual([12345, 3_000_000_000]);
    const odd = { ...bars, close: Float64Array.from([102.3456, 103.8]) };
    expect([...decodeCandles(encodeCandles({ from: '2010-01-01', asOf: '2026-12-04', checked: '2026-12-04', bars: odd })).bars.close]).toEqual([102.3456, 103.8]);
  });

  it('kept after a restart; the next session asks Kite for three weeks only; a re-adjusted history is fetched again', async () => {
    const dir = tmp();
    const clock = { now: ist('2026-12-04') };
    const kite = new FakeKite((_t, i) => 100 + i * 0.1);
    const stats = { fetched: 0, cached: 0 };
    const first = new CandleCache(kite, () => clock.now, new CandleStore(dir));
    const a = await first.daily(7, '2020-01-01', '2026-12-04', stats);
    expect(a.date.at(-1)).toBe('2026-12-04');
    expect(existsSync(join(dir, '7.bin'))).toBe(true);
    expect(kite.calls).toHaveLength(1);

    // A restart the same evening: from the file, no Kite request.
    const again = new CandleCache(kite, () => clock.now, new CandleStore(dir));
    expect(again.ready(7, '2020-01-01')).toBe(true);
    const b = await again.daily(7, '2020-01-01', '2026-12-04', stats);
    expect(kite.calls).toHaveLength(1);
    expect([...b.close]).toEqual([...a.close]);

    // Monday evening: one small request (three weeks), the new candle appended.
    clock.now = ist('2026-12-07');
    expect(again.ready(7, '2020-01-01')).toBe(false);
    const c = await again.daily(7, '2020-01-01', '2026-12-07', stats);
    expect(kite.calls).toHaveLength(2);
    expect(kite.calls[1]!.from).toBe('2026-11-13');
    expect(c.date.at(-1)).toBe('2026-12-07');
    expect(c.length).toBe(a.length + 1);

    // Tuesday: Kite re-adjusted the whole history (a split) — the overlap differs, everything is fetched again.
    clock.now = ist('2026-12-08');
    kite.bump = 0.5;
    const d = await new CandleCache(kite, () => clock.now, new CandleStore(dir)).daily(7, '2020-01-01', '2026-12-08', stats);
    expect(kite.calls.slice(2).map((x) => x.from)).toEqual(['2026-11-16', '2020-01-01']);
    expect(d.close[0]).toBeCloseTo(a.close[0]! * 0.5, 1);

    // Kite out of reach: paper trades may use the stored candles as they are.
    clock.now = ist('2026-12-09');
    const down: DailySource = { getCandles: async () => Promise.reject(new Error('Kite down')) };
    const off = new CandleCache(down, () => clock.now, new CandleStore(dir));
    await expect(off.daily(7, '2020-01-01', '2026-12-09', stats)).rejects.toThrow(/Kite down/);
    expect((await off.daily(7, '2020-01-01', '2026-12-09', stats, { stale: true })).date.at(-1)).toBe('2026-12-08');
  });

  it('the background refresh fills every stock once, waiting while a scan runs', async () => {
    const clock = { now: ist('2026-12-05', '10:00') }; // a Saturday: no market-hours pacing
    const kite = new FakeKite((t, i) => 50 + t + i * 0.05);
    const candles = new CandleCache(kite, () => clock.now, new CandleStore(tmp()));
    let busy = 2;
    const refresh = new CandleRefresh({
      candles,
      stocks: async () => [1, 2, 3].map((token) => ({ token, symbol: `S${token}`, group: 'NSE' as const })),
      kiteConnected: async () => true,
      busy: () => busy-- > 0,
      now: () => clock.now,
      sleep: async () => undefined,
    });
    await refresh.start();
    expect(new Set(kite.calls.map((c) => c.token))).toEqual(new Set([1, 2, 3]));
    expect([1, 2, 3].every((t) => candles.ready(t))).toBe(true);
    expect((await refresh.status(true)).groups[0]).toMatchObject({ group: 'NSE', ready: 3, total: 3 });
    const before = kite.calls.length;
    await refresh.start(); // nothing left
    expect(kite.calls.length).toBe(before);
  });
});

describe('the screener’s two-check evaluation', () => {
  it('gives the same entry, fresh flag, exit and values as evaluating every check', () => {
    const k = new FakeKite((_t, i) => 100 + 15 * Math.sin(i / 9) + i * 0.05);
    const rsi = ind('RSI', { period: 14 });
    const defs: EqStrategyDefinition[] = [
      { ...defaultDefinition(), name: 'd', entry: { when: all('e', cond('e1', rsi, 'CROSSES_ABOVE', num(55))), trigger: 'WHEN_TRUE' } },
      {
        ...defaultDefinition(),
        name: 'dwm',
        entry: {
          when: all('e', { ...cond('e1', rsi, 'GT', num(50)), tf: '1d' }, { ...cond('e2', rsi, 'GT', num(45)), tf: '1w' }, { ...cond('e3', rsi, 'GT', num(40)), tf: '1M' }),
          trigger: 'WHEN_TRUE',
        },
      },
      {
        ...defaultDefinition(),
        name: 'weekly',
        timeframe: '1w',
        entry: { when: all('e', cond('e1', price('close'), 'GT', ind('SMA', { period: 10 })), { ...cond('e2', rsi, 'GT', num(50)), tf: '1d' }), trigger: 'WHEN_TRUE' },
        exit: { ...defaultDefinition().exit, when: all('x', cond('x1', rsi, 'LT', num(45))) },
      },
    ];
    return (async () => {
      for (let n = 0; n < 40; n += 7) {
        const rows = await k.getCandles({ token: 1, from: '2024-01-01', to: `2026-${String(1 + (n % 12)).padStart(2, '0')}-1${n % 9}` });
        const daily: Bars = dailyBars(rows);
        const end = daily.date.at(-1)!;
        for (const def of defs) {
          const fast = screenStock(def, { symbol: 'X', name: 'X', daily }, end);
          const { stock, evaluator } = prepareStock(def, 'X', 'X', daily, end);
          const kk = stock.timeline.daily.length - 1;
          const tri = (v: number | undefined) => (v === undefined || v === UNKNOWN ? null : v === TRUE);
          expect(fast.entry).toBe(tri(stock.entry[kk]));
          expect(fast.fresh).toBe(stock.entry[kk] === TRUE && stock.entry[kk - 1] !== TRUE);
          expect(fast.exit).toBe(stock.exit ? tri(stock.exit[kk]) : null);
          expect(fast.leaves.slice(0, evaluator.leaves(def.entry.when, kk).length)).toEqual(evaluator.leaves(def.entry.when, kk));
        }
      }
    })();
  });
});

describe('alerts', () => {
  /** AAA rises from day 300 (RSI crosses 60 then); BBB stays flat. */
  const close = (token: number, i: number) => (token === 1 ? (i < 300 ? 100 + Math.sin(i / 3) : 100 + (i - 300) * 1.5) : 200 + Math.sin(i / 4));
  function setup(start: string) {
    const clock = { now: ist(start) };
    const kite = new FakeKite(close);
    const sent: Array<{ m: Message; wanted: { telegram: boolean; email: boolean } }> = [];
    let connected = true;
    const universe = new Universe({
      kite: async (fn) =>
        fn({
          getInstruments: async (ex: string) =>
            ex === 'BSE'
              ? []
              : [
                  { instrument_token: 1, tradingsymbol: 'AAA', name: 'AAA LTD', segment: 'NSE', instrument_type: 'EQ' },
                  { instrument_token: 2, tradingsymbol: 'BBB', name: 'BBB LTD', segment: 'NSE', instrument_type: 'EQ' },
                  { instrument_token: 99, tradingsymbol: 'NIFTY 50', name: 'NIFTY 50', segment: 'INDICES', instrument_type: 'EQ' },
                ],
        }),
      lists: async () => [],
      fno: async () => [],
      file: join(tmp(), 'equity-instruments.json'),
      now: () => clock.now,
    });
    const svc = new EquityService({
      store: new MemoryEquityStore(() => clock.now),
      universe,
      candles: new CandleCache(kite, () => clock.now, new CandleStore(tmp())),
      kiteConnected: async () => connected,
      notifier: {
        status: async () => ({ telegram: { configured: true, detail: '1 chat' }, email: { configured: false, detail: 'RESEND_API_KEY is not set' } }),
        send: async (m, wanted): Promise<EqDelivery[]> => {
          sent.push({ m, wanted });
          return [{ channel: 'telegram', target: 'Me', status: 'sent', sentAt: new Date(clock.now).toISOString() }];
        },
      },
      now: () => clock.now,
    });
    return { clock, svc, sent, kite, setConnected: (v: boolean) => (connected = v) };
  }
  const rsiCross: EqStrategyDefinition = {
    ...defaultDefinition(),
    name: 'RSI 60',
    entry: { when: all('e', cond('e1', ind('RSI', { period: 14 }), 'CROSSES_ABOVE', num(60))), trigger: 'WHEN_TRUE' },
    exit: { ...defaultDefinition().exit, targetPct: 5 },
    sizing: { mode: 'AMOUNT', value: 10_000 },
  };
  // AAA's rise starts on weekday 300 from 2024-01-01 (24 Feb 2025); RSI(14) crosses 60 the day after.
  const SIGNAL = '2025-02-25';

  it('checked once per close: Kite first, fresh signals only, sent and kept; paper trades bought at the next open and sold at the target', async () => {
    const { clock, svc, sent, setConnected } = setup('2025-02-21');
    const strategy = await svc.createStrategy(rsiCross);
    await expect(
      svc.alerts.create({ name: 'x', strategyId: 'nope', source: { kind: 'PICK', symbols: ['AAA'] }, stocksLabel: '', channels: { telegram: true, email: false }, paper: true, enabled: true }),
    ).rejects.toThrow(/saved strategy/);
    const alert = await svc.alerts.create({
      name: 'RSI alert',
      strategyId: strategy.id,
      source: { kind: 'PICK', symbols: ['AAA', 'BBB'] },
      stocksLabel: '2 picked',
      channels: { telegram: true, email: false },
      paper: true,
      enabled: true,
    });
    expect(alert.strategyName).toBe('RSI 60');

    // Friday: nothing yet. Kite logged out first → the alert waits.
    setConnected(false);
    await svc.tick();
    expect((await svc.alerts.list())[0]!.state.error).toMatch(/Waiting for Kite/);
    setConnected(true);
    await svc.tick();
    expect((await svc.alerts.list())[0]!.state).toMatchObject({ checked: '2025-02-21', lastHits: 0, error: null });
    expect(sent).toHaveLength(0);

    // Monday: not yet. Tuesday's close: AAA crosses — one message, kept under Signals, once.
    clock.now = ist('2025-02-24');
    await svc.tick();
    expect(sent).toHaveLength(0);
    clock.now = ist(SIGNAL);
    await svc.tick();
    await svc.tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.wanted).toEqual({ telegram: true, email: false });
    expect(sent[0]!.m.text).toMatch(/RSI alert — 1 stock on 25 Feb 2025/);
    expect(sent[0]!.m.text).toMatch(/• AAA ₹/);
    expect(sent[0]!.m.text).toMatch(/✓ RSI\(14\) crosses above 60/);
    const runs = await svc.alerts.runs();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ checkDate: SIGNAL, late: false, paper: true, hits: [{ symbol: 'AAA' }], deliveries: [{ status: 'sent' }] });
    let book = await svc.alerts.paperBook();
    expect(book.trades.map((t) => [t.symbol, t.status, t.note])).toEqual([['AAA', 'PENDING', 'Buys at the next open']]);

    // Wednesday: bought at the open (₹10,000 a buy).
    clock.now = ist('2025-02-26');
    await svc.tick();
    book = await svc.alerts.paperBook();
    const t = book.trades[0]!;
    expect(t).toMatchObject({ status: 'OPEN', entryDate: '2025-02-26', signalDate: SIGNAL });
    expect(t.quantity).toBe(Math.floor(10_000 / t.avgPrice!));
    expect(sent.at(-1)!.m.text).toMatch(/Bought AAA/);

    // A few days on: the 5% target is reached — closed, and a paper message says so.
    clock.now = ist('2025-03-07');
    await svc.tick();
    book = await svc.alerts.paperBook();
    expect(book.trades.find((x) => x.symbol === 'AAA')).toMatchObject({ status: 'CLOSED', exitReason: 'TARGET' });
    expect(book.summary.closed).toBe(1);
    expect(book.summary.realised).toBeGreaterThan(0);
    expect(sent.some((s) => /Sold AAA .* target/.test(s.m.text))).toBe(true);
  });

  it('closes missed while the app was off are caught up and marked “found later”', async () => {
    const { clock, svc, sent } = setup('2025-02-19');
    const strategy = await svc.createStrategy(rsiCross);
    await svc.alerts.create({
      name: 'Late',
      strategyId: strategy.id,
      source: { kind: 'PICK', symbols: ['AAA'] },
      stocksLabel: 'AAA',
      channels: { telegram: true, email: false },
      paper: false,
      enabled: true,
    });
    await svc.tick(); // checks 19 Feb
    clock.now = ist('2025-02-27'); // the app was closed from the 20th
    await svc.tick();
    const runs = await svc.alerts.runs();
    expect(runs.map((r) => [r.checkDate, r.late])).toEqual([[SIGNAL, true]]);
    expect(sent[0]!.m.text).toMatch(/Found later/);
    expect((await svc.alerts.list())[0]!.state.checked).toBe('2025-02-27');
  });
});
