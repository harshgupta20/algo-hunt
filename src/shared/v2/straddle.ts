/**
 * The Co-pilot's short-straddle backtest — sell the ATM call and put together, and:
 *
 *   stop loss   per leg, in premium points or in % of that leg's sold premium: a leg whose price rises that much
 *               above where it was sold is bought back at that price (or the candle's open if it opened past it),
 *               and the other leg is bought back in the same minute
 *   or trail    (onLegStop = TRAIL_OTHER) the other leg stays open with a trailing stop: it starts from that leg's
 *               price when the first leg was stopped and follows its lowest price since, `trail` above it (points,
 *               or % of that lowest price), never above the leg's own stop loss and never moving back up
 *   target     the pair's combined profit ((CE sold − CE now) + (PE sold − PE now)) at a minute's close, in points
 *               or in % of the premium collected (CE sold + PE sold)
 *   re-entry    after a stop (and, if chosen, after a target) a new ATM pair is sold in the same minute
 *   time        no new pair after `lastEntryTime`; everything bought back at `squareOffTime`
 *
 * Run on 1-minute candles: the index from Kite (ATM), every option as it was listed — expired ones included — from
 * Upstox. A grid of stop / target pairs is run on the same days so the choice can be made from the numbers.
 */
import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

/** How a stop loss or target is given: premium points, or a percent (of the leg's sold premium / of the premium collected). */
export const straddleUnit = z.enum(['POINTS', 'PCT']);
export type StraddleUnit = z.infer<typeof straddleUnit>;

export const straddleParamsSchema = z
  .object({
    productId: z.string().min(1),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    entryTime: hhmm.default('09:20'),
    lastEntryTime: hhmm.default('14:30'),
    squareOffTime: hhmm.default('14:45'),
    /** Per leg: points, or % of that leg's sold premium (see stopLossUnit). */
    stopLoss: z.number().positive().max(2000),
    stopLossUnit: straddleUnit.default('POINTS'),
    /** The pair together: points, or % of the premium collected (see targetUnit); null = no target (stop or time only). */
    target: z.number().positive().max(5000).nullable(),
    targetUnit: straddleUnit.default('POINTS'),
    /** When one leg's stop loss is hit: buy the other back too, or keep it open with a trailing stop. */
    onLegStop: z.enum(['CLOSE_BOTH', 'TRAIL_OTHER']).default('CLOSE_BOTH'),
    /** The trailing stop's distance above the kept leg's lowest price: points, or % of that price (see trailUnit). */
    trail: z.number().positive().max(2000).default(20),
    trailUnit: straddleUnit.default('POINTS'),
    afterStop: z.enum(['REENTER', 'STOP']).default('REENTER'),
    afterTarget: z.enum(['REENTER', 'STOP']).default('REENTER'),
    /** Pairs sold per day at most; 0 = no limit. */
    maxEntriesPerDay: z.number().int().min(0).max(50).default(0),
    lots: z.number().int().min(1).max(100).default(1),
    /** Points lost on every fill of every leg (sold lower, bought back higher). */
    slippage: z.number().min(0).max(20).default(0.5),
    /** On the expiry day itself: that day's expiry, or the next one. */
    expiryDay: z.enum(['SAME', 'NEXT']).default('SAME'),
    /** Weekdays traded (0 Sunday … 6 Saturday); the rest are skipped. Sat / Sun only matter on special sessions. */
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7).default([0, 1, 2, 3, 4, 5, 6]),
    /** Extra stop losses / targets to compare (the main pair is always included). */
    gridStops: z.array(z.number().positive().max(2000)).max(10).default([20, 30, 40, 50, 60, 80]),
    gridTargets: z.array(z.number().positive().max(5000).nullable()).max(10).default([30, 40, 60, 80, 100, null]),
  })
  .refine((p) => p.targetUnit === 'POINTS' || [p.target, ...p.gridTargets].every((t) => t === null || t < 100), {
    message: 'A target in % of the premium collected must be under 100%',
    path: ['target'],
  })
  .refine((p) => p.from <= p.to, { message: '“From” must be on or before “to”', path: ['from'] })
  .refine((p) => p.entryTime <= p.lastEntryTime && p.lastEntryTime < p.squareOffTime, { message: 'Times must be entry ≤ last entry < square off', path: ['lastEntryTime'] });

export type StraddleParams = z.output<typeof straddleParamsSchema>;
export type StraddleParamsInput = z.input<typeof straddleParamsSchema>;

/** How a pair ended: by its last leg. TRAIL = one leg was stopped, the other ended at its trailing stop. */
export type StraddleExit = 'SL_CE' | 'SL_PE' | 'SL_BOTH' | 'TRAIL' | 'TARGET' | 'TIME';

export const STRADDLE_EXIT_TEXT: Record<StraddleExit, string> = {
  SL_CE: 'CE stop loss',
  SL_PE: 'PE stop loss',
  SL_BOTH: 'Both stop losses',
  TRAIL: 'Trailing stop',
  TARGET: 'Target',
  TIME: 'Square-off time',
};

/** One pair sold and bought back. Prices include slippage; points are per unit, both legs together. */
export interface StraddleCycle {
  day: string;
  entryAt: number;
  exitAt: number;
  expiry: string;
  strike: number;
  /** The two contracts (ids for the chart, symbols to show). */
  ceId: string;
  peId: string;
  ceSymbol: string;
  peSymbol: string;
  spotIn: number;
  spotOut: number;
  ceIn: number;
  peIn: number;
  ceOut: number;
  peOut: number;
  reason: StraddleExit;
  /** With a trailing stop: the leg kept open after the other was stopped, and when that stop came (else absent). */
  trailed?: 'CE' | 'PE' | null;
  stopAt?: number | null;
  points: number;
  quantity: number;
  grossRs: number;
  chargesRs: number;
  netRs: number;
}

export interface StraddleDay {
  day: string;
  /** 0 Sunday … 6 Saturday. */
  weekday: number;
  expiryDay: boolean;
  cycles: number;
  stops: number;
  points: number;
  netRs: number;
}

export interface StraddleSummary {
  days: number;
  cycles: number;
  wins: number;
  losses: number;
  winRatePct: number;
  /** Pairs where a leg's stop loss was hit (also those whose other leg was then trailed). */
  stops: number;
  /** Pairs whose kept leg ended at its trailing stop. */
  trails?: number;
  targets: number;
  timeExits: number;
  points: number;
  grossRs: number;
  chargesRs: number;
  netRs: number;
  avgDayRs: number;
  greenDays: number;
  redDays: number;
  bestDayRs: number;
  worstDayRs: number;
  maxDrawdownRs: number;
  /** Most pairs sold on one day. */
  maxCyclesDay: number;
}

export interface StraddleGridRow {
  stopLoss: number;
  target: number | null;
  summary: StraddleSummary;
}

export interface StraddleResult {
  params: StraddleParams;
  product: { id: string; symbol: string };
  /** Days actually tested (with data). */
  tested: string[];
  notes: string[];
  main: { summary: StraddleSummary; days: StraddleDay[]; cycles: StraddleCycle[] };
  grid: StraddleGridRow[];
  stats: { fetched: number; cached: number; seconds: number };
}

/** One minute of a chart line. */
export interface StraddlePoint {
  /** Candle open, epoch seconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** A pair's chart: the index and both legs, minute by minute, from a little before the entry to a little after the exit. */
export interface StraddleChart {
  cycle: StraddleCycle;
  stopLoss: number;
  stopLossUnit: StraddleUnit;
  target: number | null;
  targetUnit: StraddleUnit;
  /** The kept leg's trailing stop, when the run used one (absent on runs saved before it existed). */
  trail?: { amount: number; unit: StraddleUnit } | null;
  spot: StraddlePoint[];
  ce: StraddlePoint[];
  pe: StraddlePoint[];
}

export interface StraddleJob {
  id: string;
  status: 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
  startedAt: number;
  finishedAt: number | null;
  done: number;
  total: number;
  phase: string;
  error: string | null;
  result: StraddleResult | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A leg's stop loss was hit (both closed, or one closed and the other trailed). */
const hadStop = (c: StraddleCycle) => c.reason.startsWith('SL') || !!c.trailed;

/** Day rows of a list of cycles (each day that was tested appears, even without a pair). */
export function straddleDays(tested: string[], cycles: StraddleCycle[], expiryDays: Set<string>): StraddleDay[] {
  const by = new Map<string, StraddleCycle[]>();
  for (const c of cycles) by.set(c.day, [...(by.get(c.day) ?? []), c]);
  return tested.map((day) => {
    const list = by.get(day) ?? [];
    return {
      day,
      weekday: new Date(`${day}T00:00:00Z`).getUTCDay(),
      expiryDay: expiryDays.has(day),
      cycles: list.length,
      stops: list.filter(hadStop).length,
      points: round2(list.reduce((s, c) => s + c.points, 0)),
      netRs: round2(list.reduce((s, c) => s + c.netRs, 0)),
    };
  });
}

export function straddleSummary(days: StraddleDay[], cycles: StraddleCycle[]): StraddleSummary {
  const wins = cycles.filter((c) => c.netRs > 0).length;
  const netRs = round2(cycles.reduce((s, c) => s + c.netRs, 0));
  let peak = 0;
  let run = 0;
  let dd = 0;
  for (const c of cycles) {
    run += c.netRs;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  const dayNets = days.map((d) => d.netRs);
  return {
    days: days.length,
    cycles: cycles.length,
    wins,
    losses: cycles.length - wins,
    winRatePct: cycles.length ? round2((wins / cycles.length) * 100) : 0,
    stops: cycles.filter(hadStop).length,
    trails: cycles.filter((c) => c.reason === 'TRAIL').length,
    targets: cycles.filter((c) => c.reason === 'TARGET').length,
    timeExits: cycles.filter((c) => c.reason === 'TIME').length,
    points: round2(cycles.reduce((s, c) => s + c.points, 0)),
    grossRs: round2(cycles.reduce((s, c) => s + c.grossRs, 0)),
    chargesRs: round2(cycles.reduce((s, c) => s + c.chargesRs, 0)),
    netRs,
    avgDayRs: days.length ? round2(netRs / days.length) : 0,
    greenDays: dayNets.filter((n) => n > 0).length,
    redDays: dayNets.filter((n) => n < 0).length,
    bestDayRs: dayNets.length ? Math.max(...dayNets) : 0,
    worstDayRs: dayNets.length ? Math.min(...dayNets) : 0,
    maxDrawdownRs: round2(dd),
    maxCyclesDay: days.reduce((m, d) => Math.max(m, d.cycles), 0),
  };
}

/** The stop / target pairs a run tests: the main one first, then the grid (no repeats). */
export function straddleCombos(p: Pick<StraddleParams, 'stopLoss' | 'target' | 'gridStops' | 'gridTargets'>): Array<{ stopLoss: number; target: number | null }> {
  const out = [{ stopLoss: p.stopLoss, target: p.target }];
  for (const s of p.gridStops) for (const t of p.gridTargets) if (!out.some((o) => o.stopLoss === s && o.target === t)) out.push({ stopLoss: s, target: t });
  return out;
}

/** The price at which a leg sold at `sold` is stopped out (no unit = points, as in runs saved before % existed). */
export function straddleStopPrice(sold: number, stopLoss: number, unit: StraddleUnit = 'POINTS'): number {
  return round2(unit === 'PCT' ? sold * (1 + stopLoss / 100) : sold + stopLoss);
}

/** The target as combined points, for a pair that collected `collected` (CE sold + PE sold). */
export function straddleTargetPoints(collected: number, target: number, unit: StraddleUnit = 'POINTS'): number {
  return round2(unit === 'PCT' ? (collected * target) / 100 : target);
}

/** "30 pts" / "30%": a stop loss or target with its unit. */
export function straddleValueText(n: number | null, unit: StraddleUnit = 'POINTS'): string {
  if (n === null) return 'none';
  return unit === 'PCT' ? `${n}%` : `${n} pts`;
}

/**
 * The kept leg's trailing stop: `trail` above the lowest price since the other leg was stopped (points, or % of that
 * price), never above the leg's own stop loss. Callers keep it from moving back up.
 */
export function straddleTrailStop(lowest: number, stopLossPrice: number, trail: number, unit: StraddleUnit = 'POINTS'): number {
  return round2(Math.min(stopLossPrice, unit === 'PCT' ? lowest * (1 + trail / 100) : lowest + trail));
}
