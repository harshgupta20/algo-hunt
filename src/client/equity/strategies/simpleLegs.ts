/**
 * The Equity builder's simple view — one line per condition, numbered "Leg 1, Leg 2 …" (the trader's ask, 2026-12-06:
 * "make it leg wise as you made in F&O"). Equity reads one timeframe per strategy and the stocks are chosen when it
 * runs, so a line is just:
 *
 *   Leg 1  [indicator (settings)] [comparison] [Number | Indicator] [60 | indicator (settings)]
 *
 * with an AND / OR in each gap between two legs (AND joins first: an OR of AND blocks). Pure logic here (what a line
 * can show, how an edit moves the other side); the lines themselves are SimpleLegs.tsx. Independent of F&O (the
 * boundary test forbids imports between the two) — the same design, on equity's own types.
 *
 * What a line can't show lives in the Advanced view (the full editor): groups inside groups, a value some candles
 * back, a multiplier, an indicator computed on another field, a moving average of anything but RSI, a number as the
 * value.
 */
import type { EqCondition, EqGroup, EqIndicatorId, EqNode, EqOperand, PriceField } from '@/shared/equity';
import { EQ_INDICATOR, operandUnit } from '@/shared/equity';
import { uid } from '../format';

type Indicator = Extract<EqOperand, { kind: 'INDICATOR' }>;
/** A value that reads candles (anything but a number). */
export type SeriesOperand = Exclude<EqOperand, { kind: 'NUMBER' }>;

/** One entry of the indicator dropdown. RSI_MA / RSI_EMA = RSI with an SMA / EMA of itself (TradingView's RSI-based MA). */
export type EqPick = PriceField | 'RSI' | 'RSI_MA' | 'RSI_EMA' | 'SMA' | 'EMA' | 'WMA' | 'BB' | 'SUPERTREND' | 'ADX' | 'DMI' | 'MACD' | 'ATR' | 'HIGHEST' | 'LOWEST' | 'ROC';

export const EQ_PICKS: Array<{ value: EqPick; label: string; group: 'Price' | 'Indicators'; body: string }> = [
  { value: 'close', label: 'Close', group: 'Price', body: 'The candle’s closing price.' },
  { value: 'open', label: 'Open', group: 'Price', body: 'The candle’s opening price.' },
  { value: 'high', label: 'High', group: 'Price', body: 'The candle’s highest price.' },
  { value: 'low', label: 'Low', group: 'Price', body: 'The candle’s lowest price.' },
  { value: 'volume', label: 'Volume', group: 'Price', body: 'Shares traded in the candle. Compared with an SMA / EMA / WMA, that average is of the volume too.' },
  { value: 'RSI', label: 'RSI', group: 'Indicators', body: 'Wilder’s RSI, 0–100 (as TradingView).' },
  { value: 'RSI_MA', label: 'RSI-based MA', group: 'Indicators', body: 'TradingView’s RSI-based MA: a simple moving average of the RSI. Brackets: RSI length, MA length.' },
  { value: 'RSI_EMA', label: 'RSI-based EMA', group: 'Indicators', body: 'An exponential moving average of the RSI. Brackets: RSI length, EMA length.' },
  { value: 'SMA', label: 'SMA', group: 'Indicators', body: 'Simple moving average of the close (of the volume when compared with Volume).' },
  { value: 'EMA', label: 'EMA', group: 'Indicators', body: 'Exponential moving average of the close (of the volume when compared with Volume).' },
  { value: 'WMA', label: 'WMA', group: 'Indicators', body: 'Weighted moving average of the close (of the volume when compared with Volume).' },
  { value: 'BB', label: 'Bollinger Bands', group: 'Indicators', body: 'Middle = SMA; bands = middle ± std dev × σ. Upper / Middle / Lower compare with a price; %B / Bandwidth with a number.' },
  { value: 'SUPERTREND', label: 'Supertrend', group: 'Indicators', body: 'ATR-based trailing line (compare with a price), or its direction +1 / −1 (compare with a number).' },
  { value: 'ADX', label: 'ADX', group: 'Indicators', body: 'Trend strength 0–100 (above ~25 = a strong trend, either way).' },
  { value: 'DMI', label: 'DMI', group: 'Indicators', body: '+DI (up pressure) or −DI (down pressure), 0–100.' },
  { value: 'MACD', label: 'MACD', group: 'Indicators', body: 'MACD line, signal line or histogram (fast, slow, signal).' },
  { value: 'ATR', label: 'ATR', group: 'Indicators', body: 'Average true range — how much the stock moves per candle, in ₹.' },
  {
    value: 'HIGHEST',
    label: 'Highest (previous N)',
    group: 'Indicators',
    body: 'Highest high of the previous N candles, not counting the current one — “Close crosses above Highest (252)” on daily = a 52-week breakout.',
  },
  { value: 'LOWEST', label: 'Lowest (previous N)', group: 'Indicators', body: 'Lowest low of the previous N candles, not counting the current one.' },
  { value: 'ROC', label: 'ROC (% change)', group: 'Indicators', body: '% change over N candles: 100 × (value − value N candles ago) ÷ value N candles ago.' },
];

const PRICE_PICKS = new Set<string>(['close', 'open', 'high', 'low', 'volume']);
const PICK_IDS = new Set<string>(EQ_PICKS.map((p) => p.value));
const AVERAGES = new Set<EqIndicatorId>(['SMA', 'EMA', 'WMA']);
/** RSI-based MA length when none is set (the trader's templates: RSI(14) with an SMA(9)). */
const RSI_MA_PERIOD = 9;

export function indicatorOf(id: EqIndicatorId): Indicator {
  const spec = EQ_INDICATOR[id];
  return { kind: 'INDICATOR', indicator: id, params: Object.fromEntries(spec.params.map((p) => [p.name, p.default])) };
}

/** The dropdown entry a value is, or null when a line can't show it (its source is checked by `rowIssue`). */
export function pickOf(o: EqOperand): EqPick | null {
  if (o.kind === 'NUMBER' || o.barsAgo) return null;
  if (o.kind === 'PRICE') return o.field;
  if (o.multiplier !== undefined && o.multiplier !== 1) return null;
  if (o.indicator === 'RSI') return !o.ma ? 'RSI' : o.ma.type === 'SMA' ? 'RSI_MA' : o.ma.type === 'EMA' ? 'RSI_EMA' : null;
  if (o.ma || !PICK_IDS.has(o.indicator)) return null;
  return o.indicator as EqPick;
}

/** The source an average on the compared side takes: Volume compared with an SMA / EMA / WMA → the average of the volume. */
export function autoSource(left: EqOperand, indicator: EqIndicatorId): PriceField | undefined {
  return left.kind === 'PRICE' && left.field === 'volume' && AVERAGES.has(indicator) ? 'volume' : undefined;
}

/** The value for a dropdown entry, keeping `prev`'s settings where it is the same indicator. */
export function operandOf(pick: EqPick, prev?: EqOperand): SeriesOperand {
  if (PRICE_PICKS.has(pick)) return { kind: 'PRICE', field: pick as PriceField };
  const before = prev?.kind === 'INDICATOR' ? prev : undefined;
  if (pick === 'RSI' || pick === 'RSI_MA' || pick === 'RSI_EMA') {
    const rsi = before?.indicator === 'RSI' ? before : indicatorOf('RSI');
    const ma = pick === 'RSI' ? undefined : { type: pick === 'RSI_MA' ? ('SMA' as const) : ('EMA' as const), period: rsi.ma?.period ?? RSI_MA_PERIOD };
    return { kind: 'INDICATOR', indicator: 'RSI', params: { ...rsi.params }, ...(ma ? { ma } : {}) };
  }
  const id = pick as EqIndicatorId;
  if (before?.indicator === id && !before.ma) return { kind: 'INDICATOR', indicator: id, params: { ...before.params }, ...(before.output ? { output: before.output } : {}) };
  return indicatorOf(id);
}

/** A typical level to compare a reading with (undefined = no obvious one). */
export function defaultLevel(o: EqOperand): number | undefined {
  if (o.kind !== 'INDICATOR') return undefined;
  switch (o.indicator) {
    case 'RSI':
      return 60;
    case 'ADX':
    case 'DMI':
      return 25;
    case 'MACD':
    case 'ROC':
      return 0;
    case 'BB':
      return o.output === 'percentB' ? 1 : o.output === 'bandwidth' ? 10 : undefined;
    case 'SUPERTREND':
      return o.output === 'direction' ? 1 : undefined;
    default:
      return undefined;
  }
}

/** A price level (a band, an average of price, the Supertrend line, the highest / lowest of N candles). */
export function isPriceLevel(o: EqOperand): boolean {
  return o.kind === 'INDICATOR' && operandUnit(o) === 'price';
}

/** The compared side when "Indicator" is picked: what the value is usually compared with. */
export function defaultRight(left: SeriesOperand): SeriesOperand {
  const pick = pickOf(left);
  if (pick === 'RSI') return operandOf('RSI_MA', left);
  if (pick === 'RSI_MA' || pick === 'RSI_EMA') return operandOf('RSI', left);
  if (left.kind === 'PRICE' && left.field === 'volume') return { ...indicatorOf('SMA'), source: 'volume' };
  if (left.kind === 'INDICATOR') {
    // SMA(50) → SMA(100): the usual cross of a short and a long average.
    if (AVERAGES.has(left.indicator))
      return { kind: 'INDICATOR', indicator: left.indicator, params: { period: Math.min(EQ_INDICATOR[left.indicator].params[0]!.max, (left.params.period ?? 20) * 2) } };
    if (left.indicator === 'MACD') return { ...operandOf('MACD', left), ...(left.output === 'signal' ? { output: undefined } : { output: 'signal' }) } as SeriesOperand;
    if (left.indicator === 'DMI') return { ...operandOf('DMI', left), ...(left.output === 'minus' ? { output: undefined } : { output: 'minus' }) } as SeriesOperand;
    if (left.indicator === 'ADX') return indicatorOf('DMI');
    if (isPriceLevel(left)) return { kind: 'PRICE', field: 'close' };
  }
  return indicatorOf('SMA');
}

/** A number for the compared side: the value's usual level (RSI 60, ADX 25 …), else 0. */
export const defaultNumber = (left: EqOperand) => defaultLevel(left) ?? 0;

/** The compared side made to fit the value: an average compared with Volume is of the volume (else of the close). */
function follow(right: EqOperand, left: SeriesOperand): EqOperand {
  if (right.kind !== 'INDICATOR') return right;
  const { source: _s, ...rest } = right;
  const src = autoSource(left, right.indicator);
  return src ? { ...rest, source: src } : rest;
}

/** The value changed: the compared side stays something it can be compared with. */
export function withLeft(c: EqCondition, left: SeriesOperand): EqCondition {
  const prev = c.left;
  if (c.right.kind === 'NUMBER') {
    // Another reading (RSI → ADX, %B → Bandwidth) starts at its usual level; new settings (RSI 14 → 21) keep the number.
    const other = pickOf(prev) !== pickOf(left) || (prev.kind === 'INDICATOR' && left.kind === 'INDICATOR' && prev.output !== left.output);
    const level = defaultLevel(left);
    return { ...c, left, right: other && level !== undefined ? { kind: 'NUMBER', value: level } : c.right };
  }
  const right = follow(c.right, left);
  if (operandUnit(right) === operandUnit(left)) return { ...c, left, right };
  // A reading compared with a price (or the other way round): the usual partner, or a number when there is none.
  const partner = defaultRight(left);
  return { ...c, left, right: operandUnit(partner) === operandUnit(left) ? partner : { kind: 'NUMBER', value: defaultNumber(left) } };
}

/** The compared side switched between a number and an indicator. */
export function withRightKind(c: EqCondition, kind: 'NUMBER' | 'INDICATOR'): EqCondition {
  if (c.left.kind === 'NUMBER') return c;
  if (kind === 'NUMBER') return c.right.kind === 'NUMBER' ? c : { ...c, right: { kind: 'NUMBER', value: defaultNumber(c.left) } };
  return c.right.kind !== 'NUMBER' ? c : { ...c, right: defaultRight(c.left) };
}

/** The compared side picked from the dropdown (or its settings changed). */
export function withRight(c: EqCondition, right: SeriesOperand): EqCondition {
  return c.left.kind === 'NUMBER' ? c : { ...c, right: follow(right, c.left) };
}

// ---- what a line can show ---------------------------------------------------------------------------

function operandIssue(o: EqOperand, left?: EqOperand): string | null {
  if (o.kind === 'NUMBER') return left ? null : 'a number as the value';
  if (o.barsAgo) return 'a value some candles back';
  if (o.kind === 'INDICATOR') {
    if (o.multiplier !== undefined && o.multiplier !== 1) return 'a multiplier (e.g. 2 × SMA of volume)';
    const spec = EQ_INDICATOR[o.indicator];
    const want = (left && autoSource(left, o.indicator)) ?? spec?.defaultSource;
    if ((o.source ?? spec?.defaultSource) !== want) return 'an indicator computed on another field (e.g. SMA of high)';
  }
  if (!pickOf(o)) return o.kind === 'INDICATOR' && o.indicator === 'RSI' ? 'RSI with a WMA' : 'a moving average of this indicator';
  return null;
}

/** Why a condition can't be a line (null = it can). */
export function rowIssue(n: EqNode): string | null {
  if (n.type !== 'CONDITION') return 'a group inside the conditions';
  return operandIssue(n.left) ?? operandIssue(n.right, n.left);
}

/** Why the simple view can't show these conditions — "Leg 2 uses a value some candles back" — or null when it can. */
export function simpleIssue(g: EqGroup): string | null {
  let n = 0;
  const leg = (c: EqNode) => {
    n += 1;
    const why = rowIssue(c);
    return why ? `Leg ${n} uses ${why}` : null;
  };
  for (const c of g.children) {
    // An OR of AND blocks of conditions is what the per-gap AND / OR makes.
    if (g.type === 'OR' && c.type === 'AND') {
      if (!c.children.length) return `Leg ${n + 1} uses an empty group`;
      for (const x of c.children) {
        const why = leg(x);
        if (why) return why;
      }
      continue;
    }
    const why = leg(c);
    if (why) return why;
  }
  return null;
}

// ---- legs and the AND / OR between them ---------------------------------------------------------------

export type Join = 'AND' | 'OR';

/**
 * The conditions as legs in order, the AND / OR in each gap (AND joins first: `Leg 1 AND Leg 2 OR Leg 3` =
 * (Leg 1 AND Leg 2) OR Leg 3, stored as an OR of AND blocks — a block of one leg is the condition itself), `mode` =
 * how a single leg's group reads (the next leg's join), and each leg's place in the tree (for its checks: "0", "1.0").
 */
export interface SimpleLegs {
  legs: EqCondition[];
  joins: Join[];
  mode: Join;
  paths: string[];
}

/** The conditions as legs (call only when `simpleIssue` is null). */
export function toLegs(g: EqGroup): SimpleLegs {
  const legs: EqCondition[] = [];
  const joins: Join[] = [];
  const paths: string[] = [];
  g.children.forEach((c, b) => {
    const block = g.type === 'OR' && c.type === 'AND' ? c.children : [c];
    block.forEach((l, k) => {
      if (legs.length) joins.push(g.type === 'AND' || k > 0 ? 'AND' : 'OR');
      legs.push(l as EqCondition);
      paths.push(g.type === 'OR' && c.type === 'AND' ? `${b}.${k}` : `${b}`);
    });
  });
  return { legs, joins, mode: g.type, paths };
}

/**
 * Legs and joins back to a group: one AND block → an AND group; more → an OR of the blocks. The group keeps its id and
 * name, an AND block the id and name of the block it came from.
 */
export function fromLegs({ legs, joins, mode }: Pick<SimpleLegs, 'legs' | 'joins' | 'mode'>, prev: EqGroup): EqGroup {
  const blocks: EqCondition[][] = [];
  legs.forEach((l, i) => (i === 0 || joins[i - 1] === 'OR' ? blocks.push([l]) : blocks[blocks.length - 1]!.push(l)));
  const base = { id: prev.id, ...(prev.label ? { label: prev.label } : {}) };
  if (blocks.length <= 1) return { type: legs.length > 1 ? 'AND' : mode, ...base, children: blocks[0] ?? [] };
  const old = prev.type === 'OR' ? prev.children.filter((c): c is EqGroup => c.type === 'AND') : [];
  const used = new Set<string>();
  const children = blocks.map((b): EqNode => {
    if (b.length === 1) return b[0]!;
    const g = old.find((o) => !used.has(o.id) && o.children.some((c) => b.some((l) => l.id === c.id)));
    if (!g) return { type: 'AND', id: uid(), children: b };
    used.add(g.id);
    return { ...g, children: b };
  });
  return { type: 'OR', ...base, children };
}

/** "(Leg 1 AND Leg 2) OR Leg 3" — how the legs combine (AND joins first). */
export function legsText({ legs, joins }: Pick<SimpleLegs, 'legs' | 'joins'>): string {
  const blocks: number[][] = [];
  legs.forEach((_, i) => (i === 0 || joins[i - 1] === 'OR' ? blocks.push([i + 1]) : blocks[blocks.length - 1]!.push(i + 1)));
  const one = blocks.length === 1;
  return blocks.map((b) => (b.length === 1 || one ? b.map((n) => `Leg ${n}`).join(' AND ') : `(${b.map((n) => `Leg ${n}`).join(' AND ')})`)).join(' OR ');
}

/** A copy of leg `i` (with `id`) right below it, in the same block (AND when it sits in one; a lone leg takes the join next to it). */
export function copyLeg(m: SimpleLegs, i: number, id: string): SimpleLegs {
  const inBlock = m.joins[i - 1] === 'AND' || m.joins[i] === 'AND';
  const join: Join = inBlock ? 'AND' : (m.joins[i] ?? m.joins[i - 1] ?? m.mode);
  return { ...m, legs: [...m.legs.slice(0, i + 1), { ...m.legs[i]!, id }, ...m.legs.slice(i + 1)], joins: [...m.joins.slice(0, i), join, ...m.joins.slice(i)] };
}

/** Leg `i` removed with one of its joins: the AND before it (it sat in a block), else the one after it, else the one before. */
export function removeLeg(m: SimpleLegs, i: number): SimpleLegs {
  const before = i - 1;
  const drop = m.joins[before] === 'AND' || i >= m.joins.length ? before : i;
  return { ...m, legs: m.legs.filter((_, j) => j !== i), joins: m.joins.filter((_, j) => j !== drop) };
}
