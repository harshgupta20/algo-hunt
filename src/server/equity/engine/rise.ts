/**
 * How far it rises after the trigger (shared/equity/rise.ts): every check where a strategy's entry rules turn true
 * (true now, not at the check before) in the period, on every stock — even while the stock is still held from an
 * earlier trigger, and whatever the money. For each, the buy at the next trading day's open, then:
 *   • the highest high (and lowest low, the day of the high, the last close) within each window of trading days;
 *   • the trigger as one trade by the strategy's own exits — run by the backtest's simulator (simulate.ts), so the
 *     target, stop-loss, trailing stop, exit conditions, time exit and pyramiding work exactly as in a backtest.
 * Triggers that overlap (a second one before the first one's trade has closed) can't be one simulation — a held
 * stock isn't bought again — so each stock is simulated in rounds: every trigger not yet traded, until each is.
 */
import type { EqBacktestRequest, EqOrderRules, EqRiseMove, EqRiseTrade, EqRiseTrigger, EqRiseWindow, EqStrategyDefinition, EqTrade } from '@/shared/equity';
import { EQ_ORDER_RULES, EQ_RISE_WINDOWS } from '@/shared/equity';
import type { Bars } from './bars';
import { prepareStock, type StockCandles } from './backtest';
import { FALSE, TRUE } from './evaluate';
import { KITE_STOCK_GAPS } from './kiteGaps';
import { simulate } from './simulate';

const r2 = (n: number) => Math.round(n * 100) / 100;
const pctOf = (x: number, base: number) => r2((x / base - 1) * 100);

export interface RiseOptions {
  rules?: EqOrderRules;
  windows?: EqRiseWindow[];
  /** Gives way to the server between stocks. */
  pause?: () => Promise<void>;
  /** Throws when cancelled. */
  checkpoint?: () => void;
  progress?: (done: number, total: number, current: string) => void;
}

/** The window's moves from the buy at candle `j` (null when the data ends before the window does). */
function movesFrom(d: Bars, j: number, windows: EqRiseWindow[]): Array<EqRiseMove | null> {
  const buy = d.open[j]!;
  return windows.map((w) => {
    const last = j + w.days - 1;
    if (last >= d.length) return null;
    let hi = -Infinity;
    let lo = Infinity;
    let peak = j;
    for (let i = j; i <= last; i++) {
      if (d.high[i]! > hi) (hi = d.high[i]!), (peak = i);
      if (d.low[i]! < lo) lo = d.low[i]!;
    }
    return { risePct: pctOf(hi, buy), peakDay: peak - j + 1, fallPct: pctOf(lo, buy), endPct: pctOf(d.close[last]!, buy) };
  });
}

/** A simulated trade as the trigger's outcome: its result, and the highest / lowest price while it was held. */
function tradeOf(t: EqTrade, d: Bars, at: Map<string, number>): EqRiseTrade {
  const a = at.get(t.entryDate)!;
  const z = at.get(t.exitDate) ?? d.length - 1;
  const first = t.fills[0]!.price;
  let hi = -Infinity;
  let lo = Infinity;
  let peak = a;
  for (let i = a; i <= z; i++) {
    if (d.high[i]! > hi) (hi = d.high[i]!), (peak = i);
    if (d.low[i]! < lo) lo = d.low[i]!;
  }
  return { exitDate: t.exitDate, exitPrice: t.exitPrice, exitReason: t.exitReason, peakPct: pctOf(hi, first), peakDate: d.date[peak]!, peakDay: peak - a + 1, fallPct: pctOf(lo, first), resultPct: t.returnPct, holdingDays: t.holdingDays };
}

/** Every trigger in the period on every stock, by date (then stock). */
export async function riseStudy(def: EqStrategyDefinition, req: Pick<EqBacktestRequest, 'from' | 'to'>, candles: StockCandles[], bench: Bars | null, endDate: string, o: RiseOptions = {}): Promise<EqRiseTrigger[]> {
  const rules = o.rules ?? EQ_ORDER_RULES;
  const windows = o.windows ?? EQ_RISE_WINDOWS;
  // Each trigger is one trade of one share: the money doesn't matter for a %, and nothing is skipped for it.
  const study: EqStrategyDefinition = { ...def, entry: { ...def.entry, trigger: 'WHEN_TRUE' }, sizing: { mode: 'QUANTITY', value: 1 } };
  const out: EqRiseTrigger[] = [];
  for (const [n, c] of candles.entries()) {
    o.checkpoint?.();
    if (n % 20 === 0) {
      o.progress?.(n, candles.length, c.symbol);
      await o.pause?.();
    }
    if (c.error || !c.daily || !c.daily.length) continue;
    const { stock } = prepareStock(def, c.symbol, c.name, c.daily, endDate, c.index);
    const d = stock.daily;
    const daily = stock.timeline.daily;
    const e = stock.entry;
    const checks: number[] = [];
    for (let k = 0; k < e.length; k++) {
      if (e[k] !== TRUE || (k > 0 && e[k - 1] === TRUE)) continue;
      const date = d.date[daily[k]!]!;
      if (date >= req.from && date <= req.to) checks.push(k);
    }
    if (!checks.length) continue;

    const rows = new Map<string, EqRiseTrigger>();
    for (const k of checks) {
      const j = daily[k]! + 1;
      const bought = j < d.length;
      rows.set(d.date[daily[k]!]!, {
        symbol: c.symbol,
        name: c.name,
        signalDate: d.date[daily[k]!]!,
        entryDate: bought ? d.date[j]! : null,
        entryPrice: bought ? d.open[j]! : null,
        moves: bought ? movesFrom(d, j, windows) : windows.map(() => null),
        trade: null,
        overlap: false,
      });
    }

    // Rounds of the backtest's own simulation: each takes the triggers that find the stock free.
    const at = new Map(d.date.map((x, i) => [x, i]));
    let left = checks;
    for (let round = 0; left.length && round < 1000; round++) {
      const entry = new Int8Array(e.length).fill(FALSE);
      for (const k of left) entry[k] = TRUE;
      const sim = simulate(study, [{ ...stock, entry, why: () => '' }], {
        from: d.date[daily[left[0]!]!]!,
        to: req.to,
        capital: null,
        maxPositions: null,
        rules,
        gapDays: KITE_STOCK_GAPS,
        ...(bench ? { marketDates: bench.date } : {}),
      });
      const taken = new Set<string>();
      for (const t of sim.trades) {
        const r = rows.get(t.fills[0]!.signalDate);
        if (!r || r.trade) continue;
        r.trade = tradeOf(t, d, at);
        r.overlap = round > 0;
        // The simulator's buy (it lapses to no trade when the stock doesn't trade the market's next day).
        r.entryDate = t.entryDate;
        r.entryPrice = t.fills[0]!.price;
        const j = at.get(t.entryDate);
        if (j !== undefined) r.moves = movesFrom(d, j, windows);
        taken.add(r.signalDate);
      }
      if (!taken.size) break; // the rest can't be bought (circuit-locked, no candle after the signal)
      left = left.filter((k) => !taken.has(d.date[daily[k]!]!));
    }
    out.push(...rows.values());
  }
  o.progress?.(candles.length, candles.length, '');
  return out.sort((a, b) => a.signalDate.localeCompare(b.signalDate) || a.symbol.localeCompare(b.symbol));
}
