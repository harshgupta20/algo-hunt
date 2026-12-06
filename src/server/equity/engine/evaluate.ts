/**
 * Conditions over a stock's whole history at once: every operand is read at every CHECK (each close of the
 * strategy's timeframe), every condition / group becomes one tri-state value per check (1 true, 0 false,
 * −1 unknown = too little history).
 *
 *   Daily strategy   a check per trading day.
 *   Weekly strategy  a check per completed week, on its last trading day (no half weeks).
 *   A condition's candles (its `tf`, else the strategy's — 2026-12-06):
 *     the same     the operand's value on the checked candle (as always)
 *     shorter      a daily condition on a weekly check: the value on the check's day
 *     longer       weekly / monthly on a daily check (monthly on a weekly one): the candle still FORMING — the week /
 *                  month so far up to the check's day (stream.ts: the completed candles plus one step), like Chartink
 *   Crossings        compare the value now with the condition's previous candle — on its own timeframe (this week so
 *                    far vs last week), so a weekly cross holds on every day of that week (TradingView
 *                    ta.crossover / ta.crossunder on each timeframe).
 *   Equal            values within 1 part in 10⁹ are equal (floating-point noise never decides a signal).
 */
import type { EqCondition, EqLeafValue, EqLegTimeframe, EqNode, EqOperand, EqTimeframe } from '@/shared/equity';
import { EQ_LEG_TIMEFRAME, EQ_OPERATOR, conditionText, conditionTf, fmtNum, operandText } from '@/shared/equity';
import { monthlyBars, periodOf, weeklyBars, type Bars, type WeeklyBars } from './bars';
import { columnKey, operandColumn } from './indicators';
import { operandStream, type Candle } from './stream';

export const TRUE = 1;
export const FALSE = 0;
export const UNKNOWN = -1;

export interface StockSeries {
  daily: Bars;
  weekly: WeeklyBars;
  monthly: WeeklyBars;
}

/** A stock's candles; the weekly and monthly ones are built the first time something reads them. */
export function stockSeries(daily: Bars, endDate: string): StockSeries {
  let weekly: WeeklyBars | undefined;
  let monthly: WeeklyBars | undefined;
  return {
    daily,
    get weekly() {
      return (weekly ??= weeklyBars(daily, endDate));
    },
    get monthly() {
      return (monthly ??= monthlyBars(daily));
    },
  };
}

export interface Timeline {
  tf: EqTimeframe;
  /** Daily index of each check (the candle whose close is checked). */
  daily: Int32Array;
  /** Index of each check in its own timeframe's candles. */
  own: Int32Array;
  /** Daily index → check index (−1 when the day isn't a check). */
  checkAt: Int32Array;
}

export function buildTimeline(s: StockSeries, tf: EqTimeframe): Timeline {
  const n = s.daily.length;
  const checkAt = new Int32Array(n).fill(-1);
  if (tf === '1d') {
    const idx = new Int32Array(n);
    for (let i = 0; i < n; i++) idx[i] = checkAt[i] = i;
    return { tf, daily: idx, own: idx.slice(), checkAt };
  }
  const weeks: number[] = [];
  for (let k = 0; k < s.weekly.length; k++) if (s.weekly.complete[k]) weeks.push(k);
  const daily = Int32Array.from(weeks, (k) => s.weekly.lastDaily[k]!);
  daily.forEach((d, j) => (checkAt[d] = j));
  return { tf, daily, own: Int32Array.from(weeks), checkAt };
}

/**
 * Only the last `n` checks of a timeline — what the screener needs (the last check and the one before). Every value
 * is still computed over the whole history (indicators need it); only the per-check work shrinks.
 */
export function tailTimeline(t: Timeline, n: number): Timeline {
  const from = Math.max(0, t.daily.length - n);
  const daily = t.daily.slice(from);
  const checkAt = new Int32Array(t.checkAt.length).fill(-1);
  daily.forEach((d, j) => (checkAt[d] = j));
  return { tf: t.tf, daily, own: t.own.slice(from), checkAt };
}

type Series = Exclude<EqOperand, { kind: 'NUMBER' }>;

/** An operand at every check: its value now, and on its timeframe's previous candle (what a crossing compares with). */
export interface Read {
  cur: Float64Array;
  prev: Float64Array;
}

const rank = (tf: EqLegTimeframe) => EQ_LEG_TIMEFRAME[tf].rank;

export class Evaluator {
  private readonly cols = new Map<string, Float64Array>();
  private readonly reads = new Map<string, Read>();
  private readonly periods = new Map<EqLegTimeframe, Int32Array>();
  private readonly memo = new WeakMap<EqNode, Int8Array>();

  constructor(
    readonly s: StockSeries,
    readonly t: Timeline,
  ) {}

  get checks(): number {
    return this.t.daily.length;
  }

  private bars(tf: EqLegTimeframe): WeeklyBars | Bars {
    return tf === '1d' ? this.s.daily : tf === '1w' ? this.s.weekly : this.s.monthly;
  }

  private column(tf: EqLegTimeframe, o: Series): Float64Array {
    const key = columnKey(tf, o);
    let col = this.cols.get(key);
    if (!col) {
      col = operandColumn(this.bars(tf), o);
      this.cols.set(key, col);
    }
    return col;
  }

  /** Daily index → its week / month. */
  private periodIndex(tf: '1w' | '1M'): Int32Array {
    let p = this.periods.get(tf);
    if (!p) {
      p = periodOf(this.bars(tf) as WeeklyBars, this.s.daily.length);
      this.periods.set(tf, p);
    }
    return p;
  }

  /** The operand's value at every check on candles of `tf` (default: the strategy's) — NaN = not known yet. */
  read(o: EqOperand, tf: EqLegTimeframe = this.t.tf): Float64Array {
    return this.readBoth(o, tf).cur;
  }

  /** The operand now and on its timeframe's previous candle, at every check. */
  readBoth(o: EqOperand, tf: EqLegTimeframe = this.t.tf): Read {
    const n = this.checks;
    if (o.kind === 'NUMBER') {
      const v = new Float64Array(n).fill(o.value);
      return { cur: v, prev: v };
    }
    const back = o.barsAgo ?? 0;
    const key = `${tf}|${columnKey(tf, o)}|${back}`;
    const hit = this.reads.get(key);
    if (hit) return hit;
    const cur = new Float64Array(n).fill(NaN);
    const prev = new Float64Array(n).fill(NaN);
    const at = (col: Float64Array, i: number) => (i >= 0 && i < col.length ? col[i]! : NaN);
    if (rank(tf) === rank(this.t.tf)) {
      // The checked candle itself.
      const col = this.column(tf, o);
      for (let k = 0; k < n; k++) {
        const i = this.t.own[k]! - back;
        cur[k] = at(col, i);
        prev[k] = at(col, i - 1);
      }
    } else if (rank(tf) < rank(this.t.tf)) {
      // Daily values on a weekly check: the check's day.
      const col = this.column(tf, o);
      for (let k = 0; k < n; k++) {
        const i = this.t.daily[k]! - back;
        cur[k] = at(col, i);
        prev[k] = at(col, i - 1);
      }
    } else if (back > 0) {
      // N weeks / months back from the forming one: completed candles.
      const col = this.column(tf, o);
      const of = this.periodIndex(tf as '1w' | '1M');
      for (let k = 0; k < n; k++) {
        const i = of[this.t.daily[k]!]! - back;
        cur[k] = at(col, i);
        prev[k] = at(col, i - 1);
      }
    } else this.forming(o, tf as '1w' | '1M', cur, prev);
    const r = { cur, prev };
    this.reads.set(key, r);
    return r;
  }

  /**
   * A longer timeframe's value on the candle still forming at each check: the completed weeks / months are pushed
   * through the operand's pipeline once; each check copies it and pushes the week- / month-to-date candle. `prev` is
   * the last completed candle's value.
   */
  private forming(o: Series, tf: '1w' | '1M', cur: Float64Array, prev: Float64Array): void {
    const P = this.bars(tf) as WeeklyBars;
    const of = this.periodIndex(tf);
    const d = this.s.daily;
    const main = operandStream(o);
    let committed = 0;
    let last = NaN;
    const agg: Candle & { p: number; to: number } = { p: -1, to: -1, open: NaN, high: -Infinity, low: Infinity, close: NaN, volume: 0 };
    for (let k = 0; k < this.checks; k++) {
      const day = this.t.daily[k]!;
      const p = of[day]!;
      if (p < 0) continue;
      while (committed < p) {
        last = main.push({ open: P.open[committed]!, high: P.high[committed]!, low: P.low[committed]!, close: P.close[committed]!, volume: P.volume[committed]! });
        committed++;
      }
      // The period so far, extended day by day (checks come in order).
      if (agg.p !== p) Object.assign(agg, { p, to: P.firstDaily[p]! - 1, open: d.open[P.firstDaily[p]!]!, high: -Infinity, low: Infinity, volume: 0 });
      for (let i = agg.to + 1; i <= day; i++) {
        agg.high = Math.max(agg.high, d.high[i]!);
        agg.low = Math.min(agg.low, d.low[i]!);
        agg.volume += d.volume[i]!;
      }
      agg.to = day;
      agg.close = d.close[day]!;
      cur[k] = main.clone().push(agg);
      prev[k] = p > 0 ? last : NaN;
    }
  }

  /** Tri-state per check. */
  node(n: EqNode): Int8Array {
    const hit = this.memo.get(n);
    if (hit) return hit;
    const len = this.checks;
    const out = new Int8Array(len);
    if (n.type === 'CONDITION') {
      const tf = conditionTf(n, this.t.tf);
      const L = this.readBoth(n.left, tf);
      const R = this.readBoth(n.right, tf);
      for (let k = 0; k < len; k++) out[k] = compare(n.op, L, R, k);
    } else {
      const kids = n.children.map((c) => this.node(c));
      for (let k = 0; k < len; k++) {
        let unknown = false;
        let decided = false;
        for (const c of kids) {
          const v = c[k]!;
          if (n.type === 'AND' ? v === FALSE : v === TRUE) {
            decided = true;
            break;
          }
          if (v === UNKNOWN) unknown = true;
        }
        out[k] = decided ? (n.type === 'AND' ? FALSE : TRUE) : !kids.length || unknown ? UNKNOWN : n.type === 'AND' ? TRUE : FALSE;
      }
    }
    this.memo.set(n, out);
    return out;
  }

  /** Why a group / condition is true at check k, with the values — the trade's audit text. */
  describe(n: EqNode, k: number): string {
    if (n.type === 'CONDITION') return this.conditionWithValues(n, k);
    const kids = n.type === 'OR' ? n.children.filter((c) => this.node(c)[k] === TRUE) : n.children;
    return (kids.length ? kids : n.children).map((c) => this.describe(c, k)).join(n.type === 'AND' ? '; ' : ' | ');
  }

  /** Every condition's value at check k (for the screener). */
  leaves(n: EqNode, k: number, out: EqLeafValue[] = []): EqLeafValue[] {
    if (n.type !== 'CONDITION') {
      n.children.forEach((c) => this.leaves(c, k, out));
      return out;
    }
    const v = k >= 0 ? this.node(n)[k]! : UNKNOWN;
    const tf = conditionTf(n, this.t.tf);
    const L = k >= 0 ? this.read(n.left, tf)[k]! : NaN;
    const R = k >= 0 ? this.read(n.right, tf)[k]! : NaN;
    out.push({ text: conditionText(n, this.t.tf), value: v === UNKNOWN ? null : v === TRUE, left: Number.isFinite(L) ? L : null, right: Number.isFinite(R) ? R : null });
    return out;
  }

  private conditionWithValues(c: EqCondition, k: number): string {
    const tf = conditionTf(c, this.t.tf);
    const L = this.readBoth(c.left, tf);
    const R = this.readBoth(c.right, tf);
    const v = (o: EqOperand, col: Float64Array) => (o.kind === 'NUMBER' ? '' : ` ${fmtNum(col[k])}`);
    const label = tf === this.t.tf ? '' : `${EQ_LEG_TIMEFRAME[tf].label} `;
    const now = `${label}${operandText(c.left, tf)}${v(c.left, L.cur)} ${EQ_OPERATOR[c.op].symbol} ${operandText(c.right, tf)}${v(c.right, R.cur)}`;
    if (!EQ_OPERATOR[c.op].cross) return now;
    const before = [c.left.kind === 'NUMBER' ? null : fmtNum(L.prev[k]), c.right.kind === 'NUMBER' ? null : fmtNum(R.prev[k])].filter(Boolean).join(' / ');
    if (k < 1 && tf === this.t.tf) return now;
    // Same timeframe as the check: "(previous 61.2 / 60)" as always; another one names its candle ("previous week").
    return `${now} (previous ${tf === this.t.tf ? '' : `${EQ_LEG_TIMEFRAME[tf].unit} `}${before})`;
  }
}

/**
 * Values within 1 part in 10⁹ are EQUAL: floating-point noise must never decide a signal. (A flat stock's RSI is
 * constant, so it equals its own SMA — but a rolling sum's last binary digit can land either side.)
 */
const tol = (a: number, b: number) => 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
export const above = (a: number, b: number) => a - b > tol(a, b);
export const below = (a: number, b: number) => b - a > tol(a, b);
/** a ≥ b / a ≤ b with the same tolerance — for the simulator's price rules (stops, targets, pyramiding). */
export const atLeast = (a: number, b: number) => !below(a, b);
export const atMost = (a: number, b: number) => !above(a, b);

function compare(op: EqCondition['op'], L: Read, R: Read, k: number): number {
  const l = L.cur[k]!;
  const r = R.cur[k]!;
  if (!Number.isFinite(l) || !Number.isFinite(r)) return UNKNOWN;
  switch (op) {
    case 'GT':
      return above(l, r) ? TRUE : FALSE;
    case 'GTE':
      return below(l, r) ? FALSE : TRUE;
    case 'LT':
      return below(l, r) ? TRUE : FALSE;
    case 'LTE':
      return above(l, r) ? FALSE : TRUE;
    case 'CROSSES_ABOVE':
    case 'CROSSES_BELOW': {
      const pl = L.prev[k]!;
      const pr = R.prev[k]!;
      if (!Number.isFinite(pl) || !Number.isFinite(pr)) return UNKNOWN;
      return op === 'CROSSES_ABOVE' ? (above(l, r) && !above(pl, pr) ? TRUE : FALSE) : below(l, r) && !below(pl, pr) ? TRUE : FALSE;
    }
  }
}
