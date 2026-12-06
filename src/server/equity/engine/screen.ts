/**
 * Screener: where each stock stands at its LAST completed check — entry conditions true, a fresh signal
 * (true now, not at the check before), exit conditions (for stocks already held), and every condition's values.
 */
import type { EqLeafValue, EqScreenRow, EqStrategyDefinition } from '@/shared/equity';
import { leavesOf } from '@/shared/equity';
import type { StockCandles } from './backtest';
import { Evaluator, TRUE, UNKNOWN, buildTimeline, stockSeries, tailTimeline } from './evaluate';

const round2 = (n: number) => Math.round(n * 100) / 100;
const tri = (v: number | undefined) => (v === undefined || v === UNKNOWN ? null : v === TRUE);

export function screenStock(def: EqStrategyDefinition, c: StockCandles, endDate: string): EqScreenRow {
  const blank: EqScreenRow = { symbol: c.symbol, name: c.name, asOf: null, close: null, changePct: null, entry: null, fresh: false, exit: null, leaves: [] };
  if (c.error || !c.daily || !c.daily.length) return { ...blank, error: c.error ?? 'No candles from Kite' };
  // Only the last check and the one before matter here (fresh = true now, not before): the values are computed over
  // the whole history, the conditions at those two checks only.
  const series = stockSeries(c.daily, endDate);
  const t = tailTimeline(buildTimeline(series, def.timeframe), 2);
  const evaluator = new Evaluator(series, t);
  const exitGroup = def.exit.when && leavesOf(def.exit.when).length ? def.exit.when : null;
  const stock = { entry: evaluator.node(def.entry.when), exit: exitGroup ? evaluator.node(exitGroup) : null };
  const k = t.daily.length - 1;
  if (k < 0) return { ...blank, error: def.timeframe === '1w' ? 'No completed week yet' : 'No candles' };
  const i = t.daily[k]!;
  const close = c.daily.close[i]!;
  const prev = k > 0 ? c.daily.close[t.daily[k - 1]!]! : null;
  const entry = tri(stock.entry[k]);
  return {
    symbol: c.symbol,
    name: c.name,
    asOf: c.daily.date[i]!,
    close: round2(close),
    changePct: prev ? round2((close / prev - 1) * 100) : null,
    entry,
    // The very first check of a stock's history counts as fresh (nothing before it).
    fresh: entry === true && (k === 0 || stock.entry[k - 1] !== TRUE),
    exit: stock.exit ? tri(stock.exit[k]) : null,
    leaves: evaluator.leaves(def.entry.when, k).concat(def.exit.when && leavesOf(def.exit.when).length ? evaluator.leaves(def.exit.when, k).map((l) => ({ ...l, text: `Exit: ${l.text}` })) : []),
  };
}

/** A fresh signal at one check: the entry true there and not at the check before. */
export interface FreshSignal {
  date: string;
  close: number;
  leaves: EqLeafValue[];
}

/**
 * The fresh signals of a stock at its checks after `since` (an alert's last checked session), at most the last
 * `max` checks — or, with no `since` (a new alert), at the last check only. What an alert sends and paper-trades.
 */
export function freshSignals(def: EqStrategyDefinition, c: StockCandles, endDate: string, since: string | null, max = 10): FreshSignal[] {
  if (c.error || !c.daily || !c.daily.length) return [];
  const want = since ? max : 1;
  const series = stockSeries(c.daily, endDate);
  const t = tailTimeline(buildTimeline(series, def.timeframe), want + 1);
  const ev = new Evaluator(series, t);
  const entry = ev.node(def.entry.when);
  const out: FreshSignal[] = [];
  for (let k = Math.max(0, t.daily.length - want); k < t.daily.length; k++) {
    const date = c.daily.date[t.daily[k]!]!;
    if (since && date <= since) continue;
    if (entry[k] !== TRUE || (k > 0 && entry[k - 1] === TRUE)) continue;
    out.push({ date, close: round2(c.daily.close[t.daily[k]!]!), leaves: ev.leaves(def.entry.when, k) });
  }
  return out;
}
