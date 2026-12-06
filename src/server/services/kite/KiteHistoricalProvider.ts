/**
 * Real historical candles via Kite Connect's getHistoricalData (paid API +
 * a live session). Used by both the analyzer and the live evaluator.
 *
 * Kite caps each historical request by interval (e.g. ~200 days for 15minute),
 * so a long date range is split into windows, asked for together and concatenated;
 * every request starts in its own slot (≤ ~2.9 a second, under Kite's 3/sec). Dates are sent as IST wall-clock
 * strings, which is how Kite interprets them.
 */
import type { OHLCV, Timeframe } from '@ash/shared';
import { childLogger } from '../../utils/logger';
import { aggregateWeekly } from '../indicator/candles';
import type { HistoricalCandleQuery, HistoricalDataProvider } from './HistoricalDataProvider';
import type { KiteAuthService } from './kiteAuth';
import { delay, isKiteRateLimit, type KiteClient } from './kiteClient';

const log = childLogger('kite-historical');
/** Kite interval per timeframe. Kite has no weekly interval: weekly is aggregated from daily candles. */
const INTERVAL: Record<Timeframe, string> = {
  '1m': 'minute',
  '3m': '3minute',
  '5m': '5minute',
  '10m': '10minute',
  '15m': '15minute',
  '30m': '30minute',
  '1h': '60minute',
  '1d': 'day',
  '1w': 'day',
};

/** Max days Kite allows per historical request, per interval (conservative). */
const MAX_DAYS: Record<Timeframe, number> = {
  '1m': 55,
  '3m': 90,
  '5m': 90,
  '10m': 90,
  '15m': 180,
  '30m': 180,
  '1h': 360,
  '1d': 1900,
  '1w': 1900,
};

const DAY_MS = 86_400_000;

interface KiteCandle {
  date: string | Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  oi?: number;
}
// Kite historical API allows ~3 req/sec; space requests and retry on 429.
const MIN_INTERVAL_MS = 350;
const MAX_RETRIES = 4;

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export class KiteHistoricalProvider implements HistoricalDataProvider {
  readonly name = 'kite';
  private gate: Promise<unknown> = Promise.resolve();
  private lastCallAt = 0;

  constructor(private readonly auth: KiteAuthService) {}

  /**
   * The next start slot: requests START at least MIN_INTERVAL_MS apart (≤ ~2.9 a second, under Kite's 3), in order.
   * A request doesn't hold the queue while Kite answers (~1 s for a long day window) — the next one starts on time,
   * so the rate, not the answer time, sets the pace.
   */
  private slot(): Promise<void> {
    const turn = this.gate.then(async () => {
      const wait = MIN_INTERVAL_MS - (Date.now() - this.lastCallAt);
      if (wait > 0) await delay(wait);
      this.lastCallAt = Date.now();
    });
    this.gate = turn.catch(() => undefined); // keep the queue alive
    return turn;
  }

  /** One historical request in its slot, retrying with backoff (and a new slot) on 429. */
  private async request(kc: KiteClient, token: number, interval: string, from: string, to: string, continuous: boolean): Promise<KiteCandle[]> {
    for (let attempt = 0; ; attempt++) {
      await this.slot();
      try {
        // oi=true (open interest powers the OI indicator); continuous only for futures day candles.
        return await kc.getHistoricalData(token, interval, from, to, continuous, true);
      } catch (err) {
        if (isKiteRateLimit(err) && attempt < MAX_RETRIES) {
          await delay(1000 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
  }

  async getCandles(q: HistoricalCandleQuery): Promise<OHLCV[]> {
    const candles = await this.auth.call((kc) => this.fetch(kc, q));
    return q.timeframe === '1w' ? aggregateWeekly(candles) : candles;
  }

  private async fetch(kc: KiteClient, q: HistoricalCandleQuery): Promise<OHLCV[]> {
    const interval = INTERVAL[q.timeframe];
    const windowMs = MAX_DAYS[q.timeframe] * DAY_MS;
    // Kite serves continuous data only for day candles.
    const continuous = Boolean(q.continuous) && interval === 'day';

    const start = Date.parse(`${q.from}T00:00:00Z`);
    const end = Date.parse(`${q.to}T23:59:59Z`);

    // The windows are asked for together — each still takes its own start slot.
    const windows: Array<[number, number]> = [];
    for (let ws = start; ws <= end; ws += windowMs) windows.push([ws, Math.min(ws + windowMs - DAY_MS, end)]);
    const pages = await Promise.all(windows.map(([ws, we]) => this.request(kc, q.token, interval, `${isoDate(ws)} 00:00:00`, `${isoDate(we)} 23:59:59`, continuous)));
    const out: OHLCV[] = [];
    const seen = new Set<number>();
    for (const rows of pages) {
      for (const c of rows) {
        const time = Math.floor(new Date(c.date).getTime() / 1000);
        if (seen.has(time)) continue;
        seen.add(time);
        out.push({ time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, oi: c.oi });
      }
    }
    out.sort((a, b) => a.time - b.time);
    log.debug({ token: q.token, timeframe: q.timeframe, candles: out.length }, 'fetched kite historical');
    return out;
  }
}
