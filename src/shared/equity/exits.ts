/**
 * Exit comparison (2026-12-06, the trader's "which trailing makes the most?"): the same strategy — entry, stocks,
 * period, money per buy, stop-loss — with each way of closing a trade the trader switches on. EQ_EXIT_KINDS is the
 * list of options shown just above the Backtest button: about twenty exits (trailing stop %, the close below an SMA /
 * EMA, moving-average crosses, RSI below a level on daily / weekly / monthly candles, RSI below its average, MACD,
 * ROC, DMI, ADX, Supertrend, the N-candle low, the lower Bollinger band, a time exit), each with an on / off switch
 * and its own numbers (EqExitOption; `defaultExitOptions()` until changed — a copy of an option compares it with
 * other numbers too). Each exit is run with the strategy's target and without it (let winners run). A variant
 * replaces the trailing stop and the exit conditions (a time exit: the holding limit); everything else is the
 * strategy's own.
 */
import { leavesOf } from './text';
import { all, cond, ind, num, price } from './templates';
import type { EqCondition, EqExitGroup, EqExitKind, EqExitOption, EqExitVariant, EqGroup, EqLegTimeframe, EqStrategyDefinition, EqTimeframe } from './types';

export const EQ_EXIT_GROUPS: Record<EqExitGroup, { label: string; help: string }> = {
  YOURS: { label: 'Yours', help: 'The strategy’s own trailing stop and exit conditions, as saved.' },
  NONE: { label: 'No trailing', help: 'No trailing stop or exit condition — only the target (when on) and the stop-loss close a trade.' },
  TRAIL: { label: 'Trailing stop %', help: 'Sell when the price falls this % below the highest high since the buy.' },
  MA: { label: 'Moving average', help: 'Sell at the next open after a close crosses below a moving average, or a fast average crosses below a slow one.' },
  RSI: { label: 'RSI', help: 'Sell at the next open after RSI crosses below a level, or below its own average.' },
  MOMENTUM: { label: 'Momentum', help: 'Sell at the next open after MACD, ROC, DMI or ADX turns against the trade.' },
  TREND: { label: 'Trend / channel', help: 'Sell at the next open after Supertrend turns down, a close breaks the lowest low of the previous candles, or the lower Bollinger band.' },
  TIME: { label: 'Time', help: 'Sell at the next open once the trade has been held this many candles.' },
};

/** One number of an exit option: its name, what it starts at, and the range the engine takes. */
export interface EqExitParam {
  name: string;
  label: string;
  default: number;
  min: number;
  max: number;
  integer: boolean;
  unit?: string;
}

/** What an exit does to the strategy: a trailing stop, an exit condition, or a holding limit. */
interface ExitMake {
  trailingStopPct?: number;
  when?: EqCondition;
  maxBars?: number;
}

export interface EqExitKindSpec {
  kind: EqExitKind;
  group: EqExitGroup;
  /** The option's name in the list. */
  title: (tf: EqTimeframe) => string;
  /** What it does, in plain words (the option's tooltip). */
  help: string;
  /** Example of reading it (the tooltip's example line). */
  example?: string;
  params: EqExitParam[];
  /** Switched on until the trader changes it. */
  on: boolean;
  /** The strategies it is offered for (a weekly RSI on a weekly strategy is the RSI option itself). */
  applies?: (tf: EqTimeframe) => boolean;
  /** Numbers that must agree with each other (fast below slow). */
  check?: (p: Record<string, number>) => string | null;
  /** The row's name in the comparison. */
  label: (p: Record<string, number>, tf: EqTimeframe) => string;
  make: (p: Record<string, number>, tf: EqTimeframe) => ExitMake;
}

const P = (name: string, label: string, def: number, min: number, max: number, integer = true, unit?: string): EqExitParam => ({ name, label, default: def, min, max, integer, ...(unit ? { unit } : {}) });
const unitOf = (tf: EqTimeframe) => (tf === '1d' ? 'day' : 'week');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** "50 DMA" / "21 EMA" on daily candles, "50-week SMA" on weekly ones. */
const maName = (type: 'SMA' | 'EMA', n: number, tf: EqTimeframe) => (tf === '1d' ? `${n} ${type === 'SMA' ? 'DMA' : 'EMA'}` : `${n}-week ${type}`);
/** Read on other candles than the strategy's (none when they're the same). */
const onTf = (c: EqCondition, leg: EqLegTimeframe, tf: EqTimeframe): EqCondition => (leg === tf ? c : { ...c, tf: leg });
const daily = (tf: EqTimeframe) => tf === '1d';
const fastBelowSlow = (p: Record<string, number>) => (p.fast! < p.slow! ? null : 'The fast average must be shorter than the slow one');
const rsiOn = (prefix: string, p: Record<string, number>) => `${prefix}RSI(${p.period}) below ${p.level}`;

/** Every exit the trader can switch on, in the order shown. */
export const EQ_EXIT_KINDS: EqExitKindSpec[] = [
  {
    kind: 'NONE',
    group: 'NONE',
    title: () => 'No trailing — only target + stop-loss',
    help: 'Nothing closes a winner early: only your target (when on) and stop-loss sell. Shows what the trailing / exit adds.',
    params: [],
    on: true,
    label: () => 'No trailing',
    make: () => ({}),
  },
  {
    kind: 'TRAIL',
    group: 'TRAIL',
    title: () => 'Trailing stop %',
    help: 'Sell when the price falls this % below the highest high since the buy (on touch, like a real stop order).',
    example: '20% · bought ₹100, high ₹150 → sells at ₹120',
    params: [P('pct', 'Trail %', 20, 0.5, 99, false, '%')],
    on: true,
    label: (p) => `Trailing stop ${p.pct}%`,
    make: (p) => ({ trailingStopPct: p.pct! }),
  },
  {
    kind: 'SMA',
    group: 'MA',
    title: (tf) => (daily(tf) ? 'Close below SMA (DMA)' : 'Close below SMA'),
    help: 'Sell at the next open after a close crosses below the simple moving average.',
    example: '50 → close below the 50 DMA',
    params: [P('period', 'SMA period', 50, 2, 500)],
    on: true,
    label: (p, tf) => `Close below ${maName('SMA', p.period!, tf)}`,
    make: (p) => ({ when: cond('x1', price('close'), 'CROSSES_BELOW', ind('SMA', { period: p.period! })) }),
  },
  {
    kind: 'EMA',
    group: 'MA',
    title: () => 'Close below EMA',
    help: 'Sell at the next open after a close crosses below the exponential moving average (it follows the price closer than the SMA).',
    params: [P('period', 'EMA period', 21, 2, 500)],
    on: true,
    label: (p, tf) => `Close below ${maName('EMA', p.period!, tf)}`,
    make: (p) => ({ when: cond('x1', price('close'), 'CROSSES_BELOW', ind('EMA', { period: p.period! })) }),
  },
  {
    kind: 'SMA_CROSS',
    group: 'MA',
    title: () => 'Fast SMA crosses below slow SMA',
    help: 'Sell at the next open after the fast simple average crosses below the slow one (a “death cross” at 50 / 200).',
    example: '20 / 50 → the 20 DMA crosses below the 50 DMA',
    params: [P('fast', 'Fast SMA', 20, 2, 499), P('slow', 'Slow SMA', 50, 3, 500)],
    on: false,
    check: fastBelowSlow,
    label: (p, tf) => `${maName('SMA', p.fast!, tf)} crosses below ${maName('SMA', p.slow!, tf)}`,
    make: (p) => ({ when: cond('x1', ind('SMA', { period: p.fast! }), 'CROSSES_BELOW', ind('SMA', { period: p.slow! })) }),
  },
  {
    kind: 'EMA_CROSS',
    group: 'MA',
    title: () => 'Fast EMA crosses below slow EMA',
    help: 'Sell at the next open after the fast exponential average crosses below the slow one.',
    example: '9 / 21 → the 9 EMA crosses below the 21 EMA',
    params: [P('fast', 'Fast EMA', 9, 2, 499), P('slow', 'Slow EMA', 21, 3, 500)],
    on: false,
    check: fastBelowSlow,
    label: (p, tf) => `${maName('EMA', p.fast!, tf)} crosses below ${maName('EMA', p.slow!, tf)}`,
    make: (p) => ({ when: cond('x1', ind('EMA', { period: p.fast! }), 'CROSSES_BELOW', ind('EMA', { period: p.slow! })) }),
  },
  {
    kind: 'SMA_W',
    group: 'MA',
    title: () => 'Weekly close below a weekly SMA',
    help: 'Sell at the next open after a weekly close crosses below the weekly simple average — a slow exit that rides long trends.',
    example: '10 → the week closes below its 10-week SMA (≈ 50 DMA)',
    params: [P('period', 'Weeks', 10, 2, 500)],
    on: false,
    applies: daily,
    label: (p) => `Weekly close below ${p.period}-week SMA`,
    make: (p, tf) => ({ when: onTf(cond('x1', price('close'), 'CROSSES_BELOW', ind('SMA', { period: p.period! })), '1w', tf) }),
  },
  {
    kind: 'RSI',
    group: 'RSI',
    title: (tf) => (daily(tf) ? 'RSI crosses below' : 'Weekly RSI crosses below'),
    help: 'Sell at the next open after RSI crosses below the level — momentum fading.',
    example: 'RSI(14) below 60',
    params: [P('period', 'RSI period', 14, 2, 200), P('level', 'RSI level', 60, 1, 99, false)],
    on: true,
    label: (p, tf) => rsiOn(daily(tf) ? '' : 'Weekly ', p),
    make: (p) => ({ when: cond('x1', ind('RSI', { period: p.period! }), 'CROSSES_BELOW', num(p.level!)) }),
  },
  {
    kind: 'RSI_W',
    group: 'RSI',
    title: () => 'Weekly RSI crosses below',
    help: 'Sell at the next open after the weekly RSI crosses below the level (read on weekly candles, the week still forming counts).',
    params: [P('period', 'RSI period', 14, 2, 200), P('level', 'RSI level', 60, 1, 99, false)],
    on: false,
    applies: daily,
    label: (p) => rsiOn('Weekly ', p),
    make: (p, tf) => ({ when: onTf(cond('x1', ind('RSI', { period: p.period! }), 'CROSSES_BELOW', num(p.level!)), '1w', tf) }),
  },
  {
    kind: 'RSI_M',
    group: 'RSI',
    title: () => 'Monthly RSI crosses below',
    help: 'Sell at the next open after the monthly RSI crosses below the level (read on monthly candles, the month still forming counts) — the slowest RSI exit.',
    params: [P('period', 'RSI period', 14, 2, 200), P('level', 'RSI level', 60, 1, 99, false)],
    on: false,
    label: (p) => rsiOn('Monthly ', p),
    make: (p, tf) => ({ when: onTf(cond('x1', ind('RSI', { period: p.period! }), 'CROSSES_BELOW', num(p.level!)), '1M', tf) }),
  },
  {
    kind: 'RSI_MA',
    group: 'RSI',
    title: () => 'RSI crosses below its average',
    help: 'Sell at the next open after RSI crosses below a simple moving average of itself (TradingView’s “RSI-based MA”).',
    example: 'RSI(14) crosses below its 9 SMA',
    params: [P('period', 'RSI period', 14, 2, 200), P('ma', 'Average of RSI', 9, 2, 200)],
    on: false,
    label: (p) => `RSI(${p.period}) crosses below its ${p.ma} SMA`,
    make: (p) => ({ when: cond('x1', ind('RSI', { period: p.period! }), 'CROSSES_BELOW', ind('RSI', { period: p.period! }, { ma: { type: 'SMA', period: p.ma! } })) }),
  },
  {
    kind: 'MACD',
    group: 'MOMENTUM',
    title: () => 'MACD crosses below signal',
    help: 'Sell at the next open after the MACD line crosses below its signal line.',
    example: '12 / 26 / 9',
    params: [P('fast', 'MACD fast', 12, 2, 199), P('slow', 'MACD slow', 26, 3, 400), P('signal', 'Signal', 9, 2, 100)],
    on: false,
    check: fastBelowSlow,
    label: (p) => `MACD (${p.fast}, ${p.slow}, ${p.signal}) below signal`,
    make: (p) => {
      const params = { fast: p.fast!, slow: p.slow!, signal: p.signal! };
      return { when: cond('x1', ind('MACD', params, { output: 'line' }), 'CROSSES_BELOW', ind('MACD', params, { output: 'signal' })) };
    },
  },
  {
    kind: 'MACD_ZERO',
    group: 'MOMENTUM',
    title: () => 'MACD crosses below zero',
    help: 'Sell at the next open after the MACD line crosses below 0 — the fast EMA falls under the slow one.',
    params: [P('fast', 'MACD fast', 12, 2, 199), P('slow', 'MACD slow', 26, 3, 400)],
    on: false,
    check: fastBelowSlow,
    label: (p) => `MACD (${p.fast}, ${p.slow}) below 0`,
    make: (p) => ({ when: cond('x1', ind('MACD', { fast: p.fast!, slow: p.slow!, signal: 9 }, { output: 'line' }), 'CROSSES_BELOW', num(0)) }),
  },
  {
    kind: 'ROC',
    group: 'MOMENTUM',
    title: () => 'ROC crosses below',
    help: 'Sell at the next open after the % change over N candles crosses below the level (0 = the price is now lower than N candles ago).',
    example: 'ROC(10) below 0%',
    params: [P('period', 'ROC period', 10, 1, 1000), P('level', 'ROC level', 0, -100, 100, false, '%')],
    on: false,
    label: (p) => `ROC(${p.period}) below ${p.level}%`,
    make: (p) => ({ when: cond('x1', ind('ROC', { period: p.period! }), 'CROSSES_BELOW', num(p.level!)) }),
  },
  {
    kind: 'DMI',
    group: 'MOMENTUM',
    title: () => '+DI crosses below −DI',
    help: 'Sell at the next open after +DI crosses below −DI — sellers take control (DMI).',
    params: [P('period', 'DMI period', 14, 2, 100)],
    on: false,
    label: (p) => `+DI crosses below −DI (${p.period})`,
    make: (p) => ({ when: cond('x1', ind('DMI', { period: p.period! }, { output: 'plus' }), 'CROSSES_BELOW', ind('DMI', { period: p.period! }, { output: 'minus' })) }),
  },
  {
    kind: 'ADX',
    group: 'MOMENTUM',
    title: () => 'ADX falls below',
    help: 'Sell at the next open after ADX (trend strength) crosses below the level — the trend has lost its strength.',
    example: 'ADX(14) below 20',
    params: [P('period', 'ADX period', 14, 2, 100), P('level', 'ADX level', 20, 1, 99, false)],
    on: false,
    label: (p) => `ADX(${p.period}) below ${p.level}`,
    make: (p) => ({ when: cond('x1', ind('ADX', { period: p.period!, smoothing: p.period! }), 'CROSSES_BELOW', num(p.level!)) }),
  },
  {
    kind: 'SUPERTREND',
    group: 'TREND',
    title: () => 'Supertrend turns down',
    help: 'Sell at the next open after a close crosses below the Supertrend line.',
    example: '10 / 3 = period 10, multiplier 3',
    params: [P('period', 'Supertrend period', 10, 2, 100), P('multiplier', 'Multiplier', 3, 0.5, 10, false)],
    on: true,
    label: (p) => `Supertrend (${p.period}, ${p.multiplier}) turns down`,
    make: (p) => ({ when: cond('x1', price('close'), 'CROSSES_BELOW', ind('SUPERTREND', { period: p.period!, multiplier: p.multiplier! })) }),
  },
  {
    kind: 'SUPERTREND_W',
    group: 'TREND',
    title: () => 'Weekly Supertrend turns down',
    help: 'Sell at the next open after a weekly close crosses below the weekly Supertrend line — gives a trend more room.',
    params: [P('period', 'Supertrend period', 10, 2, 100), P('multiplier', 'Multiplier', 3, 0.5, 10, false)],
    on: false,
    applies: daily,
    label: (p) => `Weekly Supertrend (${p.period}, ${p.multiplier}) turns down`,
    make: (p, tf) => ({ when: onTf(cond('x1', price('close'), 'CROSSES_BELOW', ind('SUPERTREND', { period: p.period!, multiplier: p.multiplier! })), '1w', tf) }),
  },
  {
    kind: 'LOW',
    group: 'TREND',
    title: (tf) => `Close below the N-${unitOf(tf)} low`,
    help: 'Sell at the next open after a close breaks the lowest low of the previous N candles (not counting today’s).',
    example: '20 → close below the lowest low of the last 20 days',
    params: [P('period', 'Candles', 20, 2, 1000)],
    on: true,
    label: (p, tf) => `Close below the ${p.period}-${unitOf(tf)} low`,
    make: (p) => ({ when: cond('x1', price('close'), 'CROSSES_BELOW', ind('LOWEST', { period: p.period! }, { source: 'low' })) }),
  },
  {
    kind: 'BB_LOWER',
    group: 'TREND',
    title: () => 'Close below the lower Bollinger band',
    help: 'Sell at the next open after a close crosses below the lower Bollinger band — the price breaks out of its normal range on the downside.',
    example: '20 / 2 = SMA 20 − 2 standard deviations',
    params: [P('period', 'BB period', 20, 2, 500), P('stdDev', 'Std dev', 2, 0.5, 5, false)],
    on: false,
    label: (p) => `Close below the lower Bollinger band (${p.period}, ${p.stdDev})`,
    make: (p) => ({ when: cond('x1', price('close'), 'CROSSES_BELOW', ind('BB', { period: p.period!, stdDev: p.stdDev! }, { output: 'lower' })) }),
  },
  {
    kind: 'TIME',
    group: 'TIME',
    title: (tf) => `Sell after N ${unitOf(tf)}s`,
    help: 'Sell at the next open once the trade has been held this many candles, whatever the price (the target and stop-loss can close it sooner).',
    example: '20 → about a month on daily candles',
    params: [P('bars', 'Candles held', 20, 1, 5000)],
    on: false,
    label: (p, tf) => `Sell after ${plural(p.bars!, unitOf(tf))}`,
    make: (p) => ({ maxBars: p.bars! }),
  },
];

const KINDS = new Map(EQ_EXIT_KINDS.map((k) => [k.kind, k]));
export const exitKindSpec = (kind: EqExitKind): EqExitKindSpec => KINDS.get(kind)!;
export const exitKindApplies = (k: EqExitKindSpec, tf: EqTimeframe) => !k.applies || k.applies(tf);

/** How many options one comparison takes, and how many of them can be on. */
export const EQ_EXIT_LIMITS = { maxOptions: 100, maxExits: 60 } as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
const defaultParams = (k: EqExitKindSpec) => Object.fromEntries(k.params.map((p) => [p.name, p.default]));

/** One of each, as it starts (the common exits on, the rest off). */
export function defaultExitOptions(): EqExitOption[] {
  return EQ_EXIT_KINDS.map((k) => ({ id: k.kind.toLowerCase(), kind: k.kind, on: k.on, params: defaultParams(k) }));
}

/** A new copy of an option (its numbers, switched on) — to compare the same exit with other numbers. */
export function copyExitOption(o: EqExitOption, list: EqExitOption[]): EqExitOption {
  const ids = new Set(list.map((x) => x.id));
  let n = 2;
  while (ids.has(`${o.kind.toLowerCase()}-${n}`)) n++;
  return { id: `${o.kind.toLowerCase()}-${n}`, kind: o.kind, on: true, params: { ...o.params } };
}

/** Why an option's numbers can't run (null = fine): a missing number, outside the range, a fraction, fast ≥ slow. */
export function exitOptionProblem(o: Pick<EqExitOption, 'kind' | 'params'>): string | null {
  const k = KINDS.get(o.kind);
  if (!k) return 'Unknown exit';
  for (const p of k.params) {
    const v = o.params[p.name];
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${p.label}: a number`;
    if (v < p.min) return `${p.label}: at least ${p.min}`;
    if (v > p.max) return `${p.label}: at most ${p.max}`;
    if (p.integer && !Number.isInteger(v)) return `${p.label}: a whole number`;
  }
  return k.check?.(o.params) ?? null;
}

/**
 * A list as kept or received, tidied: unknown kinds dropped, missing numbers filled, whole numbers where they must
 * be, catalog order (copies after their first), and every option there at least once (so a new one shows up).
 */
export function normalizeExitOptions(list: EqExitOption[]): EqExitOption[] {
  const byKind = new Map<EqExitKind, EqExitOption[]>();
  const ids = new Set<string>();
  for (const o of list) {
    const k = KINDS.get(o.kind);
    if (!k || ids.has(o.id)) continue;
    ids.add(o.id);
    const params = Object.fromEntries(
      k.params.map((p) => {
        const v = o.params?.[p.name];
        return [p.name, typeof v === 'number' && Number.isFinite(v) ? (p.integer ? Math.round(v) : r2(v)) : p.default];
      }),
    );
    byKind.set(k.kind, [...(byKind.get(k.kind) ?? []), { id: String(o.id), kind: k.kind, on: !!o.on, params }]);
  }
  return EQ_EXIT_KINDS.flatMap((k) => byKind.get(k.kind) ?? [{ id: k.kind.toLowerCase(), kind: k.kind, on: false, params: defaultParams(k) }]);
}

/** The exit conditions as they decide (ids and labels left out) — two variants that close trades the same way match. */
export function exitKey(trailingStopPct: number | null, when: EqGroup | null, maxBars: number | null = null): string {
  const strip = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(strip);
    if (!n || typeof n !== 'object') return n;
    return Object.fromEntries(
      Object.entries(n)
        .filter(([k]) => k !== 'id' && k !== 'label')
        .map(([k, v]) => [k, strip(v)]),
    );
  };
  return JSON.stringify([trailingStopPct, when && leavesOf(when).length ? strip(when) : null, maxBars]);
}

/** Why an option that is on isn't a row: numbers the engine can't take, not for this strategy's candles, or the same as an earlier row. */
export type EqExitSkip = 'PROBLEM' | 'NOT_HERE' | 'SAME';

/**
 * Every way of closing a trade to compare: the strategy's own first, then each option switched on (that fits the
 * strategy's candles and has numbers the engine takes). One that closes trades exactly like an earlier one —
 * the strategy's own, or a copy with the same numbers — is left out (it would be the same row twice). `skipped`:
 * each option that is on but isn't a row, and why.
 */
export function exitPlan(d: EqStrategyDefinition, options: EqExitOption[] = defaultExitOptions()): { variants: EqExitVariant[]; skipped: Map<string, EqExitSkip> } {
  const tf = d.timeframe;
  const own = d.exit.when && leavesOf(d.exit.when).length ? d.exit.when : null;
  const yours: EqExitVariant = { key: 'yours', group: 'YOURS', label: yoursLabel(d), trailingStopPct: d.exit.trailingStopPct, when: own, maxBars: d.exit.maxBars };
  const variants = [yours];
  const skipped = new Map<string, EqExitSkip>();
  const seen = new Set([exitKey(yours.trailingStopPct, yours.when, yours.maxBars)]);
  const keys = new Set(['yours']);
  for (const o of normalizeExitOptions(options)) {
    if (!o.on) continue;
    const k = KINDS.get(o.kind)!;
    if (!exitKindApplies(k, tf)) {
      skipped.set(o.id, 'NOT_HERE');
      continue;
    }
    if (exitOptionProblem(o)) {
      skipped.set(o.id, 'PROBLEM');
      continue;
    }
    const m = k.make(o.params, tf);
    const v: EqExitVariant = {
      key: [k.kind.toLowerCase().replace(/_/g, '-'), ...k.params.map((p) => o.params[p.name])].join('-'),
      group: k.group,
      label: k.label(o.params, tf),
      trailingStopPct: m.trailingStopPct ?? null,
      when: m.when ? all('exit', m.when) : null,
      maxBars: m.maxBars ?? d.exit.maxBars,
    };
    const same = exitKey(v.trailingStopPct, v.when, v.maxBars);
    if (seen.has(same) || keys.has(v.key)) {
      skipped.set(o.id, 'SAME');
      continue;
    }
    seen.add(same);
    keys.add(v.key);
    variants.push(v);
  }
  return { variants, skipped };
}

/** The exits compared, the strategy's own first (exitPlan's rows). */
export const exitVariants = (d: EqStrategyDefinition, options: EqExitOption[] = defaultExitOptions()): EqExitVariant[] => exitPlan(d, options).variants;

function yoursLabel(d: EqStrategyDefinition): string {
  const parts = [d.exit.trailingStopPct !== null ? `trailing stop ${d.exit.trailingStopPct}%` : null, d.exit.when && leavesOf(d.exit.when).length ? 'your exit conditions' : null].filter(Boolean);
  return `Yours: ${parts.length ? parts.join(' + ') : 'no trailing'}`;
}

/** The strategy with a variant's way of closing trades — with its target, or without it (`target` false). */
export function withExit(d: EqStrategyDefinition, v: Pick<EqExitVariant, 'trailingStopPct' | 'when' | 'maxBars'>, target: boolean): EqStrategyDefinition {
  return { ...d, exit: { ...d.exit, trailingStopPct: v.trailingStopPct, when: v.when ? structuredClone(v.when) : null, maxBars: v.maxBars, targetPct: target ? d.exit.targetPct : null } };
}
