/**
 * How liquid each NSE stock is: the money traded in it on a typical day — the median of close × volume over the
 * last EQ_LIQUID_DAYS sessions of the candles stored on this computer (candleStore.ts; a one-day block deal doesn't
 * move a median). Worked out once per finished session, a few files at a time so the server stays responsive;
 * stocks without stored candles (not filled yet, or listed too recently) have none. Never in the database.
 */
import { EQ_LIQUID_DAYS } from '@/shared/equity';
import type { CandleStore } from './candleStore';
import { lastFinishedSession } from './candles';

/** Fewer sessions than this stored: too new to tell. */
const MIN_DAYS = 20;

export interface LiquidityMap {
  /** NSE symbol → ₹ crore traded on a typical day. */
  cr: Map<string, number>;
  /** The newest candle the figures read. */
  asOf: string | null;
}

/** The median of close × volume over the last `days` candles, in ₹ crore (null with fewer than MIN_DAYS). */
export function medianTurnoverCr(b: { close: ArrayLike<number>; volume: ArrayLike<number>; length: number }, days = EQ_LIQUID_DAYS): number | null {
  const n = Math.min(days, b.length);
  if (n < MIN_DAYS) return null;
  const v: number[] = [];
  for (let i = b.length - n; i < b.length; i++) v.push(b.close[i]! * b.volume[i]!);
  v.sort((a, z) => a - z);
  const m = n >> 1;
  const mid = n % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
  return Math.round((mid / 1e7) * 100) / 100;
}

export class Liquidity {
  private cache: { session: string; tokens: number; map: LiquidityMap } | null = null;
  private pending: Promise<LiquidityMap> | null = null;

  constructor(
    private readonly store: Pick<CandleStore, 'read'>,
    private readonly now: () => number = Date.now,
  ) {}

  /** Each stock's typical traded value — worked out again after each close (or when the stock list changes). */
  async get(stocks: Array<{ symbol: string; token: number }>): Promise<LiquidityMap> {
    const session = lastFinishedSession(this.now());
    if (this.cache && this.cache.session === session && this.cache.tokens === stocks.length) return this.cache.map;
    this.pending ??= this.measure(stocks)
      .then((map) => {
        this.cache = { session, tokens: stocks.length, map };
        return map;
      })
      .finally(() => (this.pending = null));
    return this.pending;
  }

  private async measure(stocks: Array<{ symbol: string; token: number }>): Promise<LiquidityMap> {
    const cr = new Map<string, number>();
    let asOf: string | null = null;
    for (const [i, s] of stocks.entries()) {
      const c = this.store.read(s.token);
      if (c) {
        const v = medianTurnoverCr(c.bars);
        if (v !== null) cr.set(s.symbol, v);
        const last = c.bars.date[c.bars.length - 1];
        if (last && (!asOf || last > asOf)) asOf = last;
      }
      if (i % 200 === 199) await new Promise((r) => setImmediate(r));
    }
    return { cr, asOf };
  }
}
