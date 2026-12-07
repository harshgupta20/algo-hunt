/**
 * The exit comparison: one strategy over the same stocks and period, once per way of closing a trade
 * (shared/equity/exits.ts), with and without its target. Every row is a full simulation by the backtest's own engine
 * and figures (simulate.ts, backtestFigures) — the same numbers a backtest of that variant shows. Fast because each
 * stock's candles, entry conditions and indicator values are worked out once: only the exit conditions differ, and
 * each distinct one is read once per stock.
 */
import type { EqBacktestRequest, EqBacktestResult, EqExitOption, EqExitReason, EqExitRow, EqExitVariant, EqGroup, EqOrderRules, EqStrategyDefinition } from '@/shared/equity';
import { EQ_ORDER_RULES, defaultExitOptions, exitKey, exitVariants, hasErrors, leavesOf, validateDefinition, withExit } from '@/shared/equity';
import type { Bars } from './bars';
import { backtestFigures, prepareStock, type StockCandles } from './backtest';
import { KITE_STOCK_GAPS } from './kiteGaps';
import { simulate, type SimStock } from './simulate';
import { tradeStats } from './stats';

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ExitRun {
  variant: EqExitVariant;
  target: boolean;
  def: EqStrategyDefinition;
}

const exitOf = (d: EqStrategyDefinition): EqGroup | null => (d.exit.when && leavesOf(d.exit.when).length ? d.exit.when : null);

/** Every exit switched on × with / without the target (only without when the strategy has none); invalid ones left out. */
export function exitRuns(d: EqStrategyDefinition, options: EqExitOption[] = defaultExitOptions()): ExitRun[] {
  const targets = d.exit.targetPct !== null ? [true, false] : [false];
  const variants = exitVariants(d, options);
  const out: ExitRun[] = [];
  for (const target of targets)
    for (const variant of variants) {
      const def = withExit(d, variant, target);
      if (!hasErrors(validateDefinition(def))) out.push({ variant, target, def });
    }
  return out;
}

export interface CompareOptions {
  rules?: EqOrderRules;
  /** Gives way to the server between steps (the comparison runs many simulations). */
  pause?: () => Promise<void>;
  /** Throws when cancelled. */
  checkpoint?: () => void;
  progress?: (done: number, total: number, current: string) => void;
}

/** The rows in `runs` order, and NIFTY 50 over the period (the same for every row). */
export async function compareExits(base: EqStrategyDefinition, runs: ExitRun[], req: Pick<EqBacktestRequest, 'from' | 'to' | 'capital' | 'maxPositions'>, candles: StockCandles[], bench: Bars | null, endDate: string, o: CompareOptions = {}): Promise<{ rows: EqExitRow[]; benchmark: EqBacktestResult['benchmark'] }> {
  const rules = o.rules ?? EQ_ORDER_RULES;
  const conditions = new Map<string, EqGroup>();
  for (const r of runs) {
    const w = exitOf(r.def);
    if (w) conditions.set(exitKey(null, w), w);
  }
  // Each stock once: candles, timeline, entry; each distinct exit condition read once. The evaluator (its indicator
  // values) is let go after each stock — only the yes / no per check is kept.
  const prepared: Array<{ stock: SimStock; exits: Map<string, Int8Array> }> = [];
  const own = { ...base, exit: { ...base.exit, when: null } };
  for (const [i, c] of candles.entries()) {
    if (c.error || !c.daily || !c.daily.length) continue;
    const { stock, evaluator } = prepareStock(own, c.symbol, c.name, c.daily, endDate, c.index);
    const exits = new Map<string, Int8Array>();
    for (const [k, w] of conditions) exits.set(k, evaluator.node(w));
    prepared.push({ stock: { ...stock, why: () => '' }, exits });
    if (i % 50 === 49) {
      o.checkpoint?.();
      o.progress?.(0, runs.length, `Reading conditions · ${i + 1} / ${candles.length} stocks`);
      await o.pause?.();
    }
  }

  const rows: EqExitRow[] = [];
  let benchmark: EqBacktestResult['benchmark'] = null;
  for (const [i, r] of runs.entries()) {
    o.checkpoint?.();
    o.progress?.(i, runs.length, `${r.variant.label}${r.target ? '' : ' · no target'}`);
    await o.pause?.();
    const w = exitOf(r.def);
    const key = w ? exitKey(null, w) : null;
    const stocks = prepared.map((p) => ({ ...p.stock, exit: key ? p.exits.get(key)! : null }));
    const sim = simulate(r.def, stocks, { from: req.from, to: req.to, capital: req.capital, maxPositions: req.maxPositions, rules, gapDays: KITE_STOCK_GAPS, ...(bench ? { marketDates: bench.date } : {}) });
    const f = backtestFigures(req, sim, bench);
    benchmark ??= f.benchmark;
    const s = tradeStats(sim.trades, sim.exposedDays, sim.days);
    const closedBy: Partial<Record<EqExitReason, number>> = {};
    for (const t of sim.trades) closedBy[t.exitReason] = (closedBy[t.exitReason] ?? 0) + 1;
    rows.push({
      key: r.variant.key,
      group: r.variant.group,
      label: r.variant.label,
      target: r.target,
      exit: r.def.exit,
      returnPct: f.returnPct,
      cagrPct: f.cagrPct,
      maxDrawdownPct: f.maxDrawdownPct,
      netPnl: f.netPnl,
      investedMost: f.invested?.most ?? null,
      trades: s.trades,
      winRate: s.winRate,
      profitFactor: s.profitFactor,
      avgTradePct: sim.trades.length ? round2(sim.trades.reduce((a, t) => a + t.returnPct, 0) / sim.trades.length) : null,
      avgWinPct: s.avgWinPct,
      avgLossPct: s.avgLossPct,
      avgHoldingDays: s.avgHoldingDays,
      closedBy,
      yearly: f.yearly,
    });
  }
  o.progress?.(runs.length, runs.length, '');
  return { rows, benchmark };
}
