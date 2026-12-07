/**
 * Equity catalog: indicators (parameters, outputs, units), operators, timeframes and stock-list presets.
 * The maths matches TradingView (Wilder RSI / ATR / ADX, EMA seeded with an SMA) — see server/equity/engine.
 */
import type { EqIndicatorId, EqLegTimeframe, EqMaType, EqOperator, EqOrderRules, EqPreset, EqTimeframe, EqUnit, PriceField } from './types';
import type { EqIndexGroup } from './indices';

export interface EqParamSpec {
  name: string;
  label: string;
  default: number;
  min: number;
  max: number;
  integer: boolean;
}

export interface EqIndicatorSpec {
  id: EqIndicatorId;
  label: string;
  /** Short form used in plain-language text, e.g. "SMA". */
  short: string;
  params: EqParamSpec[];
  /** Selectable input series; omitted = fixed (computed from the whole candle). */
  sources?: PriceField[];
  defaultSource?: PriceField;
  outputs?: Array<{ value: string; label: string; unit?: EqUnit }>;
  /** Unit of the value ('source' = same as the input: price for close, volume for volume). */
  unit: EqUnit | 'source';
  /** Can take a moving average of its own values (RSI-based MA). */
  smoothable: boolean;
  description: string;
}

const PERIOD = (def: number, max = 500): EqParamSpec => ({ name: 'period', label: 'Period', default: def, min: 1, max, integer: true });
const PRICE_SOURCES: PriceField[] = ['close', 'open', 'high', 'low', 'volume'];

export const EQ_INDICATORS: EqIndicatorSpec[] = [
  { id: 'SMA', label: 'SMA — simple moving average', short: 'SMA', params: [PERIOD(20)], sources: PRICE_SOURCES, defaultSource: 'close', unit: 'source', smoothable: false, description: 'Average of the last N values (TradingView ta.sma).' },
  { id: 'EMA', label: 'EMA — exponential moving average', short: 'EMA', params: [PERIOD(20)], sources: PRICE_SOURCES, defaultSource: 'close', unit: 'source', smoothable: false, description: 'Weights recent values more; seeded with an SMA of the first N (TradingView ta.ema).' },
  { id: 'WMA', label: 'WMA — weighted moving average', short: 'WMA', params: [PERIOD(20)], sources: PRICE_SOURCES, defaultSource: 'close', unit: 'source', smoothable: false, description: 'Linearly weighted: the newest value counts N times, the oldest once (TradingView ta.wma).' },
  { id: 'RSI', label: 'RSI — relative strength index', short: 'RSI', params: [PERIOD(14, 200)], sources: ['close', 'open', 'high', 'low'], defaultSource: 'close', unit: 'oscillator', smoothable: true, description: 'Wilder’s RSI, 0–100. Add a moving average of it for TradingView’s “RSI-based MA”.' },
  {
    id: 'MACD',
    label: 'MACD',
    short: 'MACD',
    params: [
      { name: 'fast', label: 'Fast', default: 12, min: 2, max: 200, integer: true },
      { name: 'slow', label: 'Slow', default: 26, min: 2, max: 400, integer: true },
      { name: 'signal', label: 'Signal', default: 9, min: 2, max: 100, integer: true },
    ],
    sources: ['close'],
    defaultSource: 'close',
    outputs: [
      { value: 'line', label: 'MACD line' },
      { value: 'signal', label: 'Signal line' },
      { value: 'hist', label: 'Histogram' },
    ],
    unit: 'macd',
    smoothable: false,
    description: 'EMA(fast) − EMA(slow); the signal line is an EMA of it.',
  },
  {
    id: 'BB',
    label: 'Bollinger Bands',
    short: 'BB',
    params: [PERIOD(20), { name: 'stdDev', label: 'Std dev', default: 2, min: 0.5, max: 5, integer: false }],
    sources: ['close'],
    defaultSource: 'close',
    outputs: [
      { value: 'upper', label: 'Upper band' },
      { value: 'mid', label: 'Middle band' },
      { value: 'lower', label: 'Lower band' },
      { value: 'percentB', label: '%B', unit: 'ratio' },
      { value: 'bandwidth', label: 'Bandwidth %', unit: 'percent' },
    ],
    unit: 'price',
    smoothable: false,
    description: 'SMA ± std-dev × population standard deviation.',
  },
  { id: 'ATR', label: 'ATR — average true range', short: 'ATR', params: [PERIOD(14, 200)], unit: 'range', smoothable: true, description: 'Wilder’s average of the true range — how much the stock moves per candle, in ₹.' },
  {
    id: 'SUPERTREND',
    label: 'Supertrend',
    short: 'Supertrend',
    params: [PERIOD(10, 100), { name: 'multiplier', label: 'Multiplier', default: 3, min: 0.5, max: 10, integer: false }],
    outputs: [
      { value: 'value', label: 'Line', unit: 'price' },
      { value: 'direction', label: 'Direction (+1 up / −1 down)', unit: 'direction' },
    ],
    unit: 'price',
    smoothable: false,
    description: 'ATR-based trailing line; direction flips when the close crosses it.',
  },
  { id: 'ADX', label: 'ADX — trend strength', short: 'ADX', params: [PERIOD(14, 100), { name: 'smoothing', label: 'Smoothing', default: 14, min: 2, max: 100, integer: true }], unit: 'oscillator', smoothable: true, description: 'Wilder’s ADX, 0–100: above ~25 = a strong trend (either way).' },
  {
    id: 'DMI',
    label: 'DMI — +DI / −DI',
    short: 'DMI',
    params: [PERIOD(14, 100)],
    outputs: [
      { value: 'plus', label: '+DI' },
      { value: 'minus', label: '−DI' },
    ],
    unit: 'oscillator',
    smoothable: false,
    description: 'Directional movement: +DI above −DI = buyers in control.',
  },
  { id: 'HIGHEST', label: 'Highest of previous N candles', short: 'Highest', params: [PERIOD(20, 1000)], sources: ['high', 'close', 'low', 'open', 'volume'], defaultSource: 'high', unit: 'source', smoothable: false, description: 'Highest value of the previous N candles, not counting the current one — “close crosses above Highest high (252)” = a 52-week breakout.' },
  { id: 'LOWEST', label: 'Lowest of previous N candles', short: 'Lowest', params: [PERIOD(20, 1000)], sources: ['low', 'close', 'high', 'open', 'volume'], defaultSource: 'low', unit: 'source', smoothable: false, description: 'Lowest value of the previous N candles, not counting the current one.' },
  { id: 'ROC', label: 'ROC — % change over N candles', short: 'ROC', params: [PERIOD(10, 1000)], sources: ['close', 'volume'], defaultSource: 'close', unit: 'percent', smoothable: true, description: '100 × (value − value N candles ago) ÷ value N candles ago.' },
];

export const EQ_INDICATOR: Record<EqIndicatorId, EqIndicatorSpec> = Object.fromEntries(EQ_INDICATORS.map((i) => [i.id, i])) as Record<EqIndicatorId, EqIndicatorSpec>;

export const EQ_MA_TYPES: Array<{ value: EqMaType; label: string }> = [
  { value: 'SMA', label: 'SMA' },
  { value: 'EMA', label: 'EMA' },
  { value: 'WMA', label: 'WMA' },
];

export const EQ_OPERATORS: Array<{ value: EqOperator; label: string; symbol: string; cross: boolean }> = [
  { value: 'CROSSES_ABOVE', label: 'Crosses above', symbol: 'crosses above', cross: true },
  { value: 'CROSSES_BELOW', label: 'Crosses below', symbol: 'crosses below', cross: true },
  { value: 'GT', label: 'Greater than', symbol: '>', cross: false },
  { value: 'GTE', label: 'Greater or equal', symbol: '≥', cross: false },
  { value: 'LT', label: 'Less than', symbol: '<', cross: false },
  { value: 'LTE', label: 'Less or equal', symbol: '≤', cross: false },
];

export const EQ_OPERATOR: Record<EqOperator, (typeof EQ_OPERATORS)[number]> = Object.fromEntries(EQ_OPERATORS.map((o) => [o.value, o])) as Record<EqOperator, (typeof EQ_OPERATORS)[number]>;

export const EQ_TIMEFRAMES: Array<{ value: EqTimeframe; label: string; short: string }> = [
  { value: '1d', label: 'Daily', short: 'D' },
  { value: '1w', label: 'Weekly', short: 'W' },
];

export const EQ_TIMEFRAME: Record<EqTimeframe, (typeof EQ_TIMEFRAMES)[number]> = { '1d': EQ_TIMEFRAMES[0]!, '1w': EQ_TIMEFRAMES[1]! };

/** The candles a condition can read (a leg's timeframe): daily, weekly, monthly. */
export const EQ_LEG_TIMEFRAMES: Array<{ value: EqLegTimeframe; label: string; unit: string; rank: number; calendarDays: number }> = [
  { value: '1d', label: 'Daily', unit: 'day', rank: 1, calendarDays: 1.6 },
  { value: '1w', label: 'Weekly', unit: 'week', rank: 2, calendarDays: 7 },
  { value: '1M', label: 'Monthly', unit: 'month', rank: 3, calendarDays: 31 },
];
export const EQ_LEG_TIMEFRAME: Record<EqLegTimeframe, (typeof EQ_LEG_TIMEFRAMES)[number]> = Object.fromEntries(EQ_LEG_TIMEFRAMES.map((t) => [t.value, t])) as Record<
  EqLegTimeframe,
  (typeof EQ_LEG_TIMEFRAMES)[number]
>;

export const PRICE_FIELDS: Array<{ value: PriceField; label: string }> = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'volume', label: 'Volume' },
];

export const EQ_PRESETS: Array<{ value: EqPreset; label: string; of: 'STOCKS' | 'INDICES' }> = [
  { value: 'NIFTY50', label: 'NIFTY 50', of: 'STOCKS' },
  { value: 'FNO', label: 'F&O stocks', of: 'STOCKS' },
  { value: 'LIQ100', label: 'Liquid — ₹100 Cr+ traded a day', of: 'STOCKS' },
  { value: 'LIQ50', label: 'Liquid — ₹50 Cr+ traded a day', of: 'STOCKS' },
  { value: 'LIQ25', label: 'Liquid — ₹25 Cr+ traded a day', of: 'STOCKS' },
  { value: 'LIQ10', label: 'Liquid — ₹10 Cr+ traded a day', of: 'STOCKS' },
  { value: 'NIFTYNEXT50', label: 'NIFTY Next 50', of: 'STOCKS' },
  { value: 'NIFTY100', label: 'NIFTY 100', of: 'STOCKS' },
  { value: 'MIDCAP150', label: 'NIFTY Midcap 150', of: 'STOCKS' },
  { value: 'SMALLCAP250', label: 'NIFTY Smallcap 250', of: 'STOCKS' },
  { value: 'NIFTY500', label: 'NIFTY 500', of: 'STOCKS' },
  { value: 'ALL', label: 'All NSE stocks', of: 'STOCKS' },
  { value: 'IDX_FNO', label: 'Indices with F&O (NIFTY, BANKNIFTY, SENSEX…)', of: 'INDICES' },
  { value: 'IDX_BROAD', label: 'Broad market — NSE', of: 'INDICES' },
  { value: 'IDX_SECTOR', label: 'Sectors — NSE', of: 'INDICES' },
  { value: 'IDX_THEME', label: 'Themes — NSE', of: 'INDICES' },
  { value: 'IDX_STRATEGY', label: 'Strategy & factor — NSE', of: 'INDICES' },
  { value: 'IDX_OTHER', label: 'Bonds, VIX, leveraged — NSE', of: 'INDICES' },
  { value: 'IDX_BSE', label: 'BSE indices', of: 'INDICES' },
  { value: 'IDX_ALL', label: 'All indices (NSE + BSE)', of: 'INDICES' },
];

/**
 * Liquid stocks (2026-12-07): NSE stocks by the money traded in them on a typical day — the median of close × volume
 * over the last EQ_LIQUID_DAYS sessions of the candles stored on this computer (a block deal on one day doesn't
 * count). Each list holds the ones above its amount (a ₹100 Cr+ stock is in every list).
 */
export const EQ_LIQUID_DAYS = 63;
export const EQ_LIQUID_TIERS: Array<{ preset: EqPreset; minCr: number }> = [
  { preset: 'LIQ100', minCr: 100 },
  { preset: 'LIQ50', minCr: 50 },
  { preset: 'LIQ25', minCr: 25 },
  { preset: 'LIQ10', minCr: 10 },
];

/** The preset of an index group. */
export const EQ_INDEX_PRESET = { BROAD: 'IDX_BROAD', SECTOR: 'IDX_SECTOR', THEME: 'IDX_THEME', STRATEGY: 'IDX_STRATEGY', OTHER: 'IDX_OTHER', BSE: 'IDX_BSE' } as const satisfies Record<EqIndexGroup, EqPreset>;

/** Bounds the builder and the API accept. */
export const EQ_LIMITS = {
  maxConditions: 30,
  maxDepth: 4,
  maxBarsAgo: 500,
  maxPct: 1000,
  maxHoldingBars: 5000,
  maxAdds: 100,
} as const;

/**
 * How every backtest fills orders: bought / sold at the next open after the signal (what an end-of-day alert
 * allows), stops as stop-loss orders on any day's low. No charges and no slippage FOR NOW (user, 21 Oct 2026):
 * prices are the candles' own, like TradingView's strategy tester (commission 0, slippage 0), so every trade can be
 * matched on its chart. The engine still models both (Zerodha delivery / intraday charges, % slippage) — set
 * `charges: true, slippagePct: 0.1` here to bring them back.
 */
export const EQ_ORDER_RULES: EqOrderRules = { fill: 'NEXT_OPEN', stopTrigger: 'TOUCH', charges: false, slippagePct: 0 };

/** Starting money in the backtest form. */
export const EQ_DEFAULT_CAPITAL = 500_000;
