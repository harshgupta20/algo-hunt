/**
 * Daily candles for equity backtests and screens, through the app's shared Kite queue (~3 requests a second;
 * Kite serves up to ~1,900 days per request, so one stock is usually one request).
 *
 * Only FINISHED sessions are used: today's candle counts once the market has closed (15:30 IST + a settle
 * margin); during the session Kite's forming candle is dropped.
 *
 * Three levels: memory (the least recently used stocks go first past MAX_BARS) → this computer's candle store
 * (candleStore.ts — what makes a scan quick: no Kite request at all) → Kite. Stored candles are trusted for the
 * session they were compared with Kite in; after the next session finishes, a stock's update asks Kite for its last
 * few weeks only and compares them with what's stored — a difference means Kite re-adjusted old prices (a split
 * or bonus), and the whole history is fetched again. The background refresh (refresh.ts) keeps every stock's
 * candles current after each close, so scans rarely wait for Kite. Never in the database.
 */
import { addDays, dailyBars, istDateOf, weekday, type Bars, type RawDailyCandle } from '../engine/bars';
import type { CandleStore, StoredCandles } from './candleStore';

/** Kite's candle source (the app's KiteHistoricalProvider). */
export interface DailySource {
  getCandles(q: { token: number; timeframe: '1d'; from: string; to: string }): Promise<RawDailyCandle[]>;
}

export interface CandleStats {
  fetched: number;
  cached: number;
}

const IST_MS = 5.5 * 3600_000;
/** 15:30 close + 10 min for Kite's final daily candle. */
const SESSION_DONE_MIN = 15 * 60 + 40;
/** ~48 bytes a candle (dates are shared strings): 6M ≈ 290 MB — every NSE stock's scan window fits. */
const MAX_BARS = 6_000_000;
/** Kite's request window. */
export const KITE_DAYS_PER_REQUEST = 1_900;
/** What the store keeps of every stock: three Kite requests — the history a scan with monthly legs reads (historyFrom). */
export const STORE_DAYS = 3 * KITE_DAYS_PER_REQUEST;
/** An update asks Kite again for this many days before the stored end, and compares them. */
const OVERLAP_DAYS = 21;

/** Same candles (values within 1 part in 10⁹ — a stored price is a whole number of paise). */
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

function concatBars(a: Bars, upTo: number, b: Bars): Bars {
  const n = upTo + b.length;
  const join = (x: Float64Array, y: Float64Array) => {
    const out = new Float64Array(n);
    out.set(x.subarray(0, upTo), 0);
    out.set(y, upTo);
    return out;
  };
  return { date: a.date.slice(0, upTo).concat(b.date), open: join(a.open, b.open), high: join(a.high, b.high), low: join(a.low, b.low), close: join(a.close, b.close), volume: join(a.volume, b.volume), length: n };
}

/** The last date whose daily candle is final: today after the close on a weekday, else the previous weekday. */
export function lastFinishedSession(now: number): string {
  const today = istDateOf(now);
  const minute = Math.floor(((now + IST_MS) % 86_400_000) / 60_000);
  const wd = weekday(today);
  if (wd >= 1 && wd <= 5 && minute >= SESSION_DONE_MIN) return today;
  let d = addDays(today, -1);
  while ([0, 6].includes(weekday(d))) d = addDays(d, -1);
  return d;
}

interface Entry {
  from: string;
  /** Candles are final up to this date. */
  asOf: string;
  /** The last finished session when fetched or compared with Kite — the entry is trusted only until a newer one finishes. */
  session: string;
  bars: Bars;
}

export class CandleCache {
  private readonly entries = new Map<number, Entry>();
  private size = 0;

  constructor(
    private readonly source: DailySource,
    private readonly now: () => number = Date.now,
    private readonly store: CandleStore | null = null,
  ) {}

  /** Where data for a period ending `to` can end: `to`, or the last finished session if that's earlier. */
  endDate(to: string): string {
    const done = lastFinishedSession(this.now());
    return to < done ? to : done;
  }

  /** The first date the store keeps of every stock (the background refresh fetches from here). */
  storeFrom(): string {
    return addDays(lastFinishedSession(this.now()), -(STORE_DAYS - 1));
  }

  /** The last two daily closes kept of a stock (memory, else this computer's files) — no Kite call. */
  lastCloses(token: number): { date: string; close: number; prevClose: number | null } | null {
    const b = this.entries.get(token)?.bars ?? this.store?.read(token)?.bars;
    if (!b?.length) return null;
    const n = b.length;
    return { date: b.date[n - 1]!, close: b.close[n - 1]!, prevClose: n > 1 ? b.close[n - 2]! : null };
  }

  /** A stock's candles are ready without Kite: in memory or on this computer from `from`, compared with Kite after the last session finished. */
  ready(token: number, from = this.storeFrom()): boolean {
    const session = lastFinishedSession(this.now());
    const m = this.entries.get(token);
    if (m && m.session === session && m.from <= from && m.asOf >= session) return true;
    const i = this.store?.info().get(token);
    return !!i && i.checked >= session && i.from <= from && i.asOf >= session;
  }

  /**
   * Daily candles of a stock from `from` to `to` (inclusive), finished sessions only. `keep: false` (the background
   * refresh) leaves memory alone; `stale: true` (paper trades on screen) falls back to the stored candles when Kite
   * can't be reached.
   */
  async daily(token: number, from: string, to: string, stats: CandleStats, opts: { keep?: boolean; stale?: boolean } = {}): Promise<Bars> {
    const keep = opts.keep ?? true;
    const end = this.endDate(to);
    const session = lastFinishedSession(this.now());
    const hit = this.entries.get(token);
    if (hit && hit.session === session && hit.from <= from && hit.asOf >= end) {
      stats.cached++;
      this.touch(token, hit);
      return this.cut(hit.bars, from, end);
    }
    const disk = this.store?.read(token) ?? null;
    if (disk && disk.checked >= session && disk.from <= from && disk.asOf >= end) {
      stats.cached++;
      if (keep) this.keep(token, { from: disk.from, asOf: disk.asOf, session, bars: disk.bars });
      return this.cut(disk.bars, from, end);
    }
    stats.fetched++;
    let entry: Entry;
    try {
      const updated = disk && disk.from <= from ? await this.update(token, disk, session) : null;
      entry = updated ?? (await this.fetchAll(token, disk && disk.from < from ? disk.from : from, disk && disk.asOf > end ? disk.asOf : end, session));
    } catch (err) {
      if (opts.stale && disk && disk.from <= from) return this.cut(disk.bars, from, end);
      throw err;
    }
    this.store?.write(token, { from: entry.from, asOf: entry.asOf, checked: session, bars: entry.bars });
    if (keep) this.keep(token, entry);
    return this.cut(entry.bars, from, end);
  }

  private async fetchAll(token: number, from: string, to: string, session: string): Promise<Entry> {
    const rows = await this.source.getCandles({ token, timeframe: '1d', from, to });
    return { from, asOf: to, session, bars: dailyBars(rows.filter((c) => istDateOf(c.time * 1000) <= to)) };
  }

  /**
   * Stored candles brought up to the last finished session: Kite's last few weeks, compared with what's stored. Null
   * when they differ — Kite re-adjusted old prices (a split, a bonus) or corrected a candle — so everything is
   * fetched again.
   */
  private async update(token: number, disk: StoredCandles, session: string): Promise<Entry | null> {
    const b = disk.bars;
    const overlapFrom = addDays(disk.asOf, -OVERLAP_DAYS) > disk.from ? addDays(disk.asOf, -OVERLAP_DAYS) : disk.from;
    const rows = await this.source.getCandles({ token, timeframe: '1d', from: overlapFrom, to: session });
    const fresh = dailyBars(rows.filter((c) => istDateOf(c.time * 1000) <= session));
    let i = b.length;
    while (i > 0 && b.date[i - 1]! >= overlapFrom) i--;
    let j = 0;
    for (let k = i; k < b.length; k++, j++) {
      if (j >= fresh.length || fresh.date[j] !== b.date[k]) return null;
      if (!same(fresh.open[j]!, b.open[k]!) || !same(fresh.high[j]!, b.high[k]!) || !same(fresh.low[j]!, b.low[k]!) || !same(fresh.close[j]!, b.close[k]!) || !same(fresh.volume[j]!, b.volume[k]!)) return null;
    }
    // Kite has a candle inside the stored span that the store doesn't: not the same history.
    if (j < fresh.length && fresh.date[j]! <= disk.asOf) return null;
    return { from: disk.from, asOf: session > disk.asOf ? session : disk.asOf, session, bars: concatBars(b, i, fresh) };
  }

  /** Candles from `from` to `to` — views on the cached arrays, not copies (nothing changes candles once made). */
  private cut(b: Bars, from: string, to: string): Bars {
    let a = 0;
    while (a < b.length && b.date[a]! < from) a++;
    let z = b.length;
    while (z > a && b.date[z - 1]! > to) z--;
    if (a === 0 && z === b.length) return b;
    return { date: b.date.slice(a, z), open: b.open.subarray(a, z), high: b.high.subarray(a, z), low: b.low.subarray(a, z), close: b.close.subarray(a, z), volume: b.volume.subarray(a, z), length: z - a };
  }

  private touch(token: number, e: Entry) {
    this.entries.delete(token);
    this.entries.set(token, e);
  }

  private keep(token: number, e: Entry) {
    const old = this.entries.get(token);
    if (old) {
      this.entries.delete(token);
      this.size -= old.bars.length;
    }
    this.entries.set(token, e);
    this.size += e.bars.length;
    for (const [t, x] of this.entries) {
      if (this.size <= MAX_BARS || t === token) break;
      this.entries.delete(t);
      this.size -= x.bars.length;
    }
  }
}
