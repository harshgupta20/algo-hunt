/**
 * Equity (NSE cash stocks) — its own strategy model, separate from F&O (V2). A strategy reads one stock's own
 * candles: entry conditions, exits (target / stop-loss / trailing stop / exit conditions / time), pyramiding
 * (add a lot each time the rising MA reaches the last buy price; the MA becomes the stop for every lot), the
 * money per buy. How orders fill is the same for every strategy (EQ_ORDER_RULES). Long only (delivery).
 *
 * Precision rules (the engine follows these exactly — see server/equity/engine/simulate.ts):
 *   - ONE timeframe per strategy: every value, exit and the pyramiding MA reads its candles, and conditions are
 *     checked at each of its CLOSES (Daily: every trading day; Weekly: the last trading day of each completed week).
 *   - "Crosses above" = above now AND at or below at the previous check (TradingView ta.crossover).
 *   - Too little history for an indicator → the condition is unknown → it neither enters nor exits.
 */

export type EqTimeframe = '1d' | '1w';
/**
 * The candles one condition reads (2026-12-06, the trader's "RSI crossing 60 on daily, weekly and monthly"): absent =
 * the strategy's own. A longer one than the check reads the candle still forming — a weekly value on a daily check is
 * this week so far — and crossings compare with that timeframe's previous candle (like Chartink).
 */
export type EqLegTimeframe = '1d' | '1w' | '1M';
export type PriceField = 'open' | 'high' | 'low' | 'close' | 'volume';
export type EqOperator = 'CROSSES_ABOVE' | 'CROSSES_BELOW' | 'GT' | 'GTE' | 'LT' | 'LTE';
export type EqMaType = 'SMA' | 'EMA' | 'WMA';

export type EqIndicatorId = 'SMA' | 'EMA' | 'WMA' | 'RSI' | 'MACD' | 'BB' | 'ATR' | 'SUPERTREND' | 'ADX' | 'DMI' | 'HIGHEST' | 'LOWEST' | 'ROC';

/** What a value measures — only like can be compared (a number compares with anything). */
export type EqUnit = 'price' | 'oscillator' | 'macd' | 'volume' | 'percent' | 'ratio' | 'direction' | 'range';

/** Shared by price and indicator operands (always read on the strategy's timeframe). */
interface SeriesRef {
  /** Read the value this many candles back (0 / omitted = the latest). */
  barsAgo?: number;
}

export type EqOperand =
  | ({ kind: 'PRICE'; field: PriceField } & SeriesRef)
  | ({
      kind: 'INDICATOR';
      indicator: EqIndicatorId;
      params: Record<string, number>;
      /** Input series (SMA of volume, RSI of high…); omitted = the indicator's default (close). */
      source?: PriceField;
      /** Which line of a multi-line indicator (MACD signal, Bollinger upper…). */
      output?: string;
      /** A moving average of the indicator itself — e.g. RSI(14) with an SMA(9): TradingView's "RSI-based MA". */
      ma?: { type: EqMaType; period: number };
      /** Scales the value, e.g. 1.5 × SMA(volume, 20). */
      multiplier?: number;
    } & SeriesRef)
  | { kind: 'NUMBER'; value: number };

export interface EqCondition {
  type: 'CONDITION';
  id: string;
  left: EqOperand;
  op: EqOperator;
  right: EqOperand;
  /** The candles both sides read (absent = the strategy's timeframe). */
  tf?: EqLegTimeframe;
}

export interface EqGroup {
  type: 'AND' | 'OR';
  id: string;
  label?: string;
  children: EqNode[];
}

export type EqNode = EqCondition | EqGroup;

export interface EqStrategyDefinition {
  name: string;
  description?: string;
  /** The strategy's candles: every condition, exit and the pyramiding MA reads them, at each of their closes. */
  timeframe: EqTimeframe;
  entry: {
    when: EqGroup;
    /** WHEN_TRUE: buy at any check where the conditions are true and no position is open. BECOMES_TRUE: only
     *  when they turn true (false or unknown at the previous check) — for level conditions like RSI > 60. */
    trigger: 'WHEN_TRUE' | 'BECOMES_TRUE';
  };
  exit: {
    /** Sell everything when the price reaches base × (1 + target %). A limit order: checked on every day's high. */
    targetPct: number | null;
    /** Sell everything when the price falls to base × (1 − stop %). */
    stopLossPct: number | null;
    /** Sell everything when the price falls this % below the highest high since the first buy. */
    trailingStopPct: number | null;
    /** What target and stop-loss % are measured from: the average buy price (moves with each add) or the first buy. */
    priceBase: 'AVERAGE' | 'FIRST_BUY';
    /** Exit conditions (e.g. SMA 50 crosses below SMA 100) — the position closes when this group is true. */
    when: EqGroup | null;
    /** Sell after this many candles of the strategy's timeframe (null = no time limit). */
    maxBars: number | null;
  };
  /**
   * Pyramiding: at a check where MA ≥ the last buy price (and the close is at or above the MA), buy one more lot;
   * the stop-loss for ALL lots becomes that MA value. Repeats until a stop or another exit closes the position.
   */
  pyramid: {
    enabled: boolean;
    maType: EqMaType;
    maPeriod: number;
    /** At most this many adds (null = until the stop is hit). */
    maxAdds: number | null;
  };
  /** Money per buy — the first buy and every add. */
  sizing: {
    /** AMOUNT: ₹ per buy (whole shares). QUANTITY: shares per buy. PERCENT: % of the account's value at the time. */
    mode: 'AMOUNT' | 'QUANTITY' | 'PERCENT';
    value: number;
  };
}

/**
 * How the simulation fills orders. Not part of a strategy — every backtest uses EQ_ORDER_RULES (what an end-of-day
 * alert lets the trader do); the engine takes others only for its own tests.
 */
export interface EqOrderRules {
  /** NEXT_OPEN: a signal at a close fills at the next trading day's open. CLOSE: at the close that signalled. */
  fill: 'CLOSE' | 'NEXT_OPEN';
  /** TOUCH: a stop sells when any day's low reaches it (a stop-loss order). CLOSE: only when a check's close is below it. */
  stopTrigger: 'TOUCH' | 'CLOSE';
  /** Zerodha delivery charges per order: STT, exchange, SEBI, stamp duty, GST and the DP charge on sells. */
  charges: boolean;
  /** % worse fill on every market order (not on target limit orders). */
  slippagePct: number;
}

export interface EqStrategy {
  id: string;
  name: string;
  definition: EqStrategyDefinition;
  /** Bumped on every save. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface EqWatchlist {
  id: string;
  name: string;
  symbols: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Ready-made lists. Stock lists come from NSE's published constituents (F&O = stocks with futures); LIQ* = liquid
 * stocks, by how much trades in them a day (EQ_LIQUID_TIERS); IDX_* are the indices themselves (indices.ts), by group.
 */
export type EqPreset =
  | 'NIFTY50'
  | 'NIFTYNEXT50'
  | 'NIFTY100'
  | 'MIDCAP150'
  | 'SMALLCAP250'
  | 'NIFTY500'
  | 'FNO'
  | 'LIQ100'
  | 'LIQ50'
  | 'LIQ25'
  | 'LIQ10'
  | 'ALL'
  | 'IDX_FNO'
  | 'IDX_BROAD'
  | 'IDX_SECTOR'
  | 'IDX_THEME'
  | 'IDX_STRATEGY'
  | 'IDX_OTHER'
  | 'IDX_BSE'
  | 'IDX_ALL';

/** Where a stock is listed. */
export type EqExchange = 'NSE' | 'BSE';
/** The screener's exchange filter: NSE, BSE, or both (a company listed on both shows once, as NSE). */
export type EqExchangeFilter = 'NSE' | 'BSE' | 'BOTH';

export interface EqStock {
  /** NSE stock symbol, a BSE stock key ("RAFL.BSE" — see bseStockKey), or an index key ("NIFTY BANK", "BSE:SENSEX"). */
  symbol: string;
  name: string;
  /** Kite instrument token (NSE or BSE cash, or the index). */
  token: number;
  /** The stock's sector, or what kind of index it is. */
  sector: string | null;
  presets: EqPreset[];
  /** An index: its own candles, which have no volume (Kite reports 0) and no circuit limits. */
  index?: true;
  /** A stock's exchange (indices have none). */
  exchange?: EqExchange;
  /** Kite's tradingsymbol when it isn't the symbol: a trade-for-trade NSE stock (KABRAEXTRU → KABRAEXTRU-BE). */
  kite?: string;
  /** The same company on the other exchange (an NSE stock's BSE key, a BSE stock's NSE symbol). */
  twin?: string;
  /** Market capitalisation in ₹ crore (null = not in the lists). */
  mcapCr?: number | null;
  /** Where the market cap comes from: NSE's daily list (shares × close) or AMFI's half-year average (BSE-only companies). */
  mcapFrom?: 'NSE' | 'AMFI';
  /** Traded value on a typical day, ₹ crore: the median of close × volume over the last 63 sessions (null = no candles stored yet). */
  turnoverCr?: number | null;
}

export interface EqPresetInfo {
  preset: EqPreset;
  label: string;
  /** A list of stocks, or of indices. */
  of: 'STOCKS' | 'INDICES';
  count: number;
  /** Why the list is empty or partial (e.g. NSE's file couldn't be read). */
  note?: string;
}

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

// ---- backtest --------------------------------------------------------------------------------------------

/** How the stocks of a backtest or screen were chosen (the stock picker). */
export type EqStockSource =
  /** A ready-made list; the screener can narrow a stock list to an exchange and a minimum market cap (₹ crore). */
  | { kind: 'PRESET'; preset: EqPreset; exchange?: EqExchangeFilter; minMcapCr?: number | null }
  | { kind: 'WATCHLIST'; id: string }
  | { kind: 'PICK'; symbols: string[] };

export interface EqBacktestRequest {
  /** A saved strategy, or an unsaved `definition` straight from the builder. */
  strategyId?: string;
  definition?: EqStrategyDefinition;
  symbols: string[];
  /** IST dates, inclusive. */
  from: string;
  to: string;
  /** Starting money; null = no limit (every signal is taken; P&L only). */
  capital: number | null;
  /** At most this many stocks held at once (null = no limit). */
  maxPositions: number | null;
  /** How the stocks were chosen, for the history: "NIFTY 50", "Swing (watchlist)", "12 picked stocks". */
  stocksLabel?: string;
  /** The picker's choice, so the history can run it again the same way. */
  source?: EqStockSource;
}

/**
 * A finished backtest in the history (eq_backtests): what was tested, when, with which strategy — and how it did.
 * Saved for every backtest that completes; the full result is kept too and opens from the history.
 */
export interface EqBacktestRun {
  id: string;
  /** When it finished (ISO). */
  ranAt: string;
  /** How long it took (seconds). */
  seconds: number;
  /** The saved strategy — null for the builder's unsaved one, or a strategy deleted since. */
  strategyId: string | null;
  strategyName: string;
  /** The strategy's version when it ran (null for an unsaved one). */
  strategyVersion: number | null;
  timeframe: EqTimeframe;
  /** What it ran on: "NIFTY 50", a watchlist's name, "12 picked stocks". */
  stocksLabel: string;
  symbols: number;
  from: string;
  to: string;
  capital: number | null;
  maxPositions: number | null;
  finalEquity: number | null;
  netPnl: number;
  returnPct: number | null;
  cagrPct: number | null;
  maxDrawdownPct: number | null;
  trades: number;
  winRate: number;
  profitFactor: number | null;
  benchmarkReturnPct: number | null;
  /** The full result (every trade and order) is kept and opens from the history — false when it was too large. */
  kept: boolean;
  /** Its size, compressed (bytes). */
  bytes: number;
}

/** One history entry opened: the line, how to run it again, and the result exactly as it was shown. */
export interface EqBacktestRecord {
  run: EqBacktestRun;
  /** The strategy as it was then, the stocks, period and money. */
  request: EqBacktestRequest & { definition: EqStrategyDefinition };
  /** null when the result was too large to keep. */
  result: EqBacktestResult | null;
}

export type EqExitReason = 'TARGET' | 'STOP_LOSS' | 'TRAILING_STOP' | 'PYRAMID_STOP' | 'EXIT_RULE' | 'TIME' | 'END';

export interface EqFill {
  /** IST date of the fill. */
  date: string;
  side: 'BUY' | 'SELL';
  kind: 'ENTRY' | 'ADD' | 'EXIT';
  quantity: number;
  price: number;
  charges: number;
  /** Why — the conditions with their values at the signal, or the stop / target that was hit. */
  reason: string;
  /** Date of the close that signalled (differs from `date` when filling at the next open). */
  signalDate: string;
  /** The stop-loss for the whole position after this fill (pyramiding / stop %), if any. */
  stopAfter: number | null;
}

export interface EqTrade {
  id: string;
  symbol: string;
  name: string;
  entryDate: string;
  exitDate: string;
  exitReason: EqExitReason;
  /** Shares bought in total (first buy + adds). */
  quantity: number;
  adds: number;
  avgPrice: number;
  exitPrice: number;
  /** Money put in (all buys). */
  invested: number;
  grossPnl: number;
  charges: number;
  netPnl: number;
  /** Net P&L ÷ money put in. */
  returnPct: number;
  holdingDays: number;
  fills: EqFill[];
}

export interface EqSkip {
  symbol: string;
  date: string;
  kind: 'ENTRY' | 'ADD';
  reason: string;
}

export interface EqStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  /** Average net P&L per trade. */
  expectancy: number;
  avgHoldingDays: number;
  bestTrade: number;
  worstTrade: number;
  charges: number;
  adds: number;
  /** Share of trading days with at least one stock held. */
  exposurePct: number;
}

export interface EqCurvePoint {
  date: string;
  /** Account value (capital + P&L, holdings at the close). With no capital limit: the most invested + P&L so far
   *  (results kept before 2026-12-06: P&L so far). */
  equity: number;
  drawdownPct: number;
  /** NIFTY 50 bought with the same money on the first day. */
  benchmark?: number;
  /** Money in trades that day (what the open positions' buys cost) and how many stocks (absent in older results). */
  invested?: number;
  holding?: number;
}

/**
 * The money in trades over a backtest: the most at once (₹1 lakh a buy with 8 stocks held together = ₹8 lakh) and the
 * average over every trading day of the period. With no starting capital, Return, CAGR, drawdown and the monthly
 * returns are measured on `most` — the money you'd have needed to take every trade.
 */
export interface EqInvested {
  most: number;
  /** The first day it was that much, and the stocks held then. */
  mostDate: string;
  mostStocks: number;
  average: number;
}

export interface EqSymbolResult {
  symbol: string;
  name: string;
  trades: number;
  wins: number;
  netPnl: number;
  invested: number;
  bestTrade: number;
  worstTrade: number;
  /** Data limits for this stock (e.g. candles start after the period began). */
  notes: string[];
  errors: string[];
}

export interface EqBacktestResult {
  strategyName: string;
  definition: EqStrategyDefinition;
  from: string;
  to: string;
  symbols: number;
  capital: number | null;
  finalEquity: number | null;
  netPnl: number;
  /** On the starting capital — or, with no capital limit, on the most money in trades at once (`invested.most`). */
  returnPct: number | null;
  cagrPct: number | null;
  maxDrawdownPct: number | null;
  maxDrawdown: number;
  /** null when nothing was bought; absent in results kept before 2026-12-06. */
  invested?: EqInvested | null;
  stats: EqStats;
  benchmark: { name: string; returnPct: number; cagrPct: number | null; maxDrawdownPct: number } | null;
  curve: EqCurvePoint[];
  monthly: Array<{ month: string; returnPct: number }>;
  yearly: Array<{ year: string; returnPct: number }>;
  perSymbol: EqSymbolResult[];
  /** Newest first. */
  trades: EqTrade[];
  /** Positions still open at the end (also closed at the last close in `trades`, reason END). */
  openAtEnd: number;
  skipped: EqSkip[];
  /** Candle sets fetched from Kite (the rest came from memory). */
  requests: number;
  notes: string[];
  /** Its entry in the backtest history (absent when it wasn't kept). */
  historyId?: string;
}

// ---- exit comparison ---------------------------------------------------------------------------------------

/** Families of exits compared (shared/equity/exits.ts). */
export type EqExitGroup = 'YOURS' | 'NONE' | 'TRAIL' | 'MA' | 'RSI' | 'MOMENTUM' | 'TREND' | 'TIME';

/** The exits the trader can switch on to compare (EQ_EXIT_KINDS: their numbers, ranges and words). */
export type EqExitKind =
  | 'NONE'
  | 'TRAIL'
  | 'SMA'
  | 'EMA'
  | 'SMA_CROSS'
  | 'EMA_CROSS'
  | 'SMA_W'
  | 'RSI'
  | 'RSI_W'
  | 'RSI_M'
  | 'RSI_MA'
  | 'MACD'
  | 'MACD_ZERO'
  | 'ROC'
  | 'DMI'
  | 'ADX'
  | 'SUPERTREND'
  | 'SUPERTREND_W'
  | 'LOW'
  | 'BB_LOWER'
  | 'TIME';

/**
 * One exit option above the Backtest button: switched on or off, with the trader's own numbers (e.g. SMA
 * `{ period: 50 }`, RSI `{ period: 14, level: 60 }`). The same kind can be there more than once (other numbers).
 */
export interface EqExitOption {
  id: string;
  kind: EqExitKind;
  on: boolean;
  params: Record<string, number>;
}

/** A backtest request plus the exits to compare (absent = `defaultExitOptions()`); only the ones on are run. */
export interface EqExitRequest extends EqBacktestRequest {
  exits?: EqExitOption[];
}

/** One way of closing a trade: replaces the strategy's trailing stop and exit conditions (the rest stays). */
export interface EqExitVariant {
  key: string;
  group: EqExitGroup;
  label: string;
  trailingStopPct: number | null;
  when: EqGroup | null;
  /** The holding limit in candles (a time exit; otherwise the strategy's own). */
  maxBars: number | null;
}

/** The strategy run with one exit (with or without its target) — the headline figures of that backtest. */
export interface EqExitRow {
  key: string;
  group: EqExitGroup;
  label: string;
  /** Run with the strategy's target (false: no target — winners run until the exit or the stop). */
  target: boolean;
  /** The exit as run — "Use this exit" puts it in the strategy. */
  exit: EqStrategyDefinition['exit'];
  returnPct: number | null;
  cagrPct: number | null;
  maxDrawdownPct: number | null;
  netPnl: number;
  /** The most money in trades at once (what the % are on when there's no starting capital). */
  investedMost: number | null;
  trades: number;
  winRate: number;
  profitFactor: number | null;
  /** Average net return of a trade (%). */
  avgTradePct: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  avgHoldingDays: number;
  /** How the trades closed: count by reason (END = still held at the end). */
  closedBy: Partial<Record<EqExitReason, number>>;
  yearly: Array<{ year: string; returnPct: number }>;
}

export interface EqExitResult {
  strategyName: string;
  /** The strategy compared (its own exit). */
  definition: EqStrategyDefinition;
  from: string;
  to: string;
  symbols: number;
  capital: number | null;
  maxPositions: number | null;
  /** The exit options that were on. */
  exits: EqExitOption[];
  /** Every exit × with / without the target (only without when the strategy has none). */
  rows: EqExitRow[];
  benchmark: EqBacktestResult['benchmark'];
  requests: number;
  /** Seconds the comparison took after the candles were in. */
  seconds: number;
  notes: string[];
}

export type EqExitJob = EqJob<EqExitRequest, EqExitResult>;

// ---- how far it rises after the trigger -------------------------------------------------------------------

/** A fixed stretch after the buy, in trading days (1W = 5 … 6M = 126). */
export interface EqRiseWindow {
  key: string;
  label: string;
  days: number;
}

/** What the price did over one window after the buy — whatever the strategy's exits say. */
export interface EqRiseMove {
  /** Highest high in the window vs the buy price (%). */
  risePct: number;
  /** Trading day of that high (1 = the buy day). */
  peakDay: number;
  /** Lowest low in the window vs the buy price (%). */
  fallPct: number;
  /** The window's last close vs the buy price (%). */
  endPct: number;
}

/** The trigger as one trade by the strategy's own exits (target, stop-loss, trailing, exit conditions, time). */
export interface EqRiseTrade {
  exitDate: string;
  exitPrice: number;
  /** END: still held when the data ends (the result is at the last close). */
  exitReason: EqExitReason;
  /** Highest high from the buy day to the sell day vs the first buy price (%), its date and trading day (1 = the buy day). */
  peakPct: number;
  peakDate: string;
  peakDay: number;
  /** Lowest low while held vs the first buy price (%). */
  fallPct: number;
  /** The trade's result (%, on the money put in — the backtest's figure). */
  resultPct: number;
  holdingDays: number;
}

/** One time the entry rules turned true on a stock. */
export interface EqRiseTrigger {
  symbol: string;
  name: string;
  /** The close where the entry rules turned true. */
  signalDate: string;
  /** The buy: the next trading day's open (null: no candle after the signal yet). */
  entryDate: string | null;
  entryPrice: number | null;
  /** Per EqRiseResult.windows (null: not that many candles after the buy yet). */
  moves: Array<EqRiseMove | null>;
  /** Null: not bought (e.g. locked at the upper circuit, or no candle after the signal yet). */
  trade: EqRiseTrade | null;
  /** The stock was still held from an earlier trigger — a backtest wouldn't buy it again (measured anyway). */
  overlap: boolean;
}

/** One line of the summary: a window (or "until your exit") over the triggers measured. */
export interface EqRiseSummaryRow {
  key: string;
  label: string;
  /** Triggers measured (the window complete / bought). */
  count: number;
  medianRisePct: number | null;
  avgRisePct: number | null;
  /** Share of triggers whose rise reached each level (EqRiseResult.levels), %. */
  reached: number[];
  medianFallPct: number | null;
  medianPeakDay: number | null;
  /** Median close at the window's end vs the buy (until the exit: the trade's result), %. */
  medianEndPct: number | null;
  /** Share that ended above the buy price (until the exit: winning trades), %. */
  endedUpPct: number | null;
}

export interface EqRiseResult {
  strategyName: string;
  definition: EqStrategyDefinition;
  from: string;
  to: string;
  symbols: number;
  windows: EqRiseWindow[];
  /** The rise levels the summary counts (5 · 10 · 15 · 20 · 30 · 50 %). */
  levels: number[];
  /** Every trigger in the period, by date. */
  triggers: EqRiseTrigger[];
  requests: number;
  seconds: number;
  notes: string[];
}

export type EqRiseJob = EqJob<EqBacktestRequest, EqRiseResult>;

/** Daily candles of one stock for a chart. */
export interface EqCandleRow {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

// ---- screener --------------------------------------------------------------------------------------------

export interface EqScreenRequest {
  strategyId?: string;
  definition?: EqStrategyDefinition;
  symbols: string[];
}

export interface EqLeafValue {
  text: string;
  value: boolean | null;
  left: number | null;
  right: number | null;
}

export interface EqScreenRow {
  symbol: string;
  name: string;
  /** A stock's exchange (indices have none). */
  exchange?: EqExchange;
  /** Market cap in ₹ crore (null = not in the lists; absent for indices). */
  mcapCr?: number | null;
  /** IST date of the last completed check (daily close, or the week's last day). */
  asOf: string | null;
  close: number | null;
  changePct: number | null;
  /** Entry conditions at the last check. */
  entry: boolean | null;
  /** True at the last check and not at the one before — a fresh signal. */
  fresh: boolean;
  /** Exit conditions at the last check (for stocks you hold). */
  exit: boolean | null;
  leaves: EqLeafValue[];
  error?: string;
}

export interface EqScreenResult {
  strategyName: string;
  timeframe: EqTimeframe;
  rows: EqScreenRow[];
  requests: number;
  notes: string[];
}

// ---- returns (how much each stock moved) -----------------------------------------------------------------

/** The lookbacks of the Returns tab: the previous close, a week, months and years back. */
export type EqReturnPeriod = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | '2Y' | '3Y';

export interface EqReturnsRequest {
  symbols: string[];
  /** How the stocks were chosen, in words ("NIFTY 500", "Swing (watchlist)"). */
  stocksLabel?: string;
}

/** One lookback's move: last close vs the close it's measured from. */
export interface EqMove {
  /** % change; null when Kite has no candle that far back (listed later). */
  pct: number | null;
  /** IST date of the close it's measured from. */
  from: string | null;
  /** That close. */
  base: number | null;
}

export interface EqReturnsRow {
  symbol: string;
  name: string;
  /** IST date of the last finished daily close (older than the run's date: no trades since — e.g. suspended). */
  asOf: string | null;
  close: number | null;
  /** The first daily candle in the fetched history (a later one than the history's start: listed then). */
  firstDate: string | null;
  moves: Record<EqReturnPeriod, EqMove>;
  index?: boolean;
  error?: string;
}

export interface EqReturnsResult {
  /** What was looked at, in words. */
  label: string;
  /** The last finished session the moves run to. */
  asOf: string;
  /** The history fetched starts here (a stock whose candles start later was listed after it). */
  historyFrom: string;
  rows: EqReturnsRow[];
  requests: number;
  notes: string[];
}

// ---- jobs ------------------------------------------------------------------------------------------------

/** A backtest, screen or returns run in the background (memory only): stocks are fetched one by one through
 *  Kite's request queue, then evaluated. */
export interface EqJob<Req, Res> {
  id: string;
  kind: 'BACKTEST' | 'SCREEN' | 'RETURNS' | 'EXITS' | 'RISE';
  strategyName: string;
  status: 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
  startedAt: number;
  finishedAt: number | null;
  /** FETCH: candles stock by stock. RUN: evaluating / simulating. */
  phase: 'FETCH' | 'RUN';
  done: number;
  total: number;
  current: string | null;
  fetched: number;
  cached: number;
  etaSeconds: number | null;
  error: string | null;
  request: Req;
  result?: Res;
}

export type EqBacktestJob = EqJob<EqBacktestRequest, EqBacktestResult>;
export type EqScreenJob = EqJob<EqScreenRequest, EqScreenResult>;
export type EqReturnsJob = EqJob<EqReturnsRequest, EqReturnsResult>;

// ---- stored candles (what makes a scan quick) ---------------------------------------------------------------

export type EqCandleGroup = 'NSE' | 'INDICES' | 'BSE';

/** How many stocks' candles are on this computer for the last finished session, and the update in progress. */
export interface EqCandleStatus {
  /** The last finished session (yyyy-mm-dd). */
  session: string;
  kite: boolean;
  groups: Array<{ group: EqCandleGroup; label: string; ready: number; total: number }>;
  running: boolean;
  current: string | null;
  etaSeconds: number | null;
  error: string | null;
}

// ---- alerts and paper trades -------------------------------------------------------------------------------

/** An alert as the trader sets it: a saved strategy (or saved scan) on a stock list, checked at every daily close. */
export interface EqAlertInput {
  name: string;
  strategyId: string;
  /** The stocks (a list with its exchange / market-cap filters — re-applied at each check — a watchlist, or picked). */
  source: EqStockSource;
  /** How the stocks were chosen, in words ("NIFTY 500 · NSE · ≥ ₹1,000 cr"). */
  stocksLabel: string;
  channels: { telegram: boolean; email: boolean };
  /** Also paper-trade every signal with the strategy's money per buy and exits. */
  paper: boolean;
  enabled: boolean;
}

export interface EqAlertState {
  /** The last session checked (yyyy-mm-dd) — the next check covers the sessions after it. */
  checked: string | null;
  lastRunAt: string | null;
  /** Stocks found at the last check. */
  lastHits: number;
  /** Why the last check didn't run or failed (strategy deleted, Kite logged out…). */
  error: string | null;
}

export interface EqAlert extends EqAlertInput {
  id: string;
  /** The strategy's current name (null when it was deleted — the alert then stops). */
  strategyName: string | null;
  state: EqAlertState;
  createdAt: string;
  updatedAt: string;
}

/** One stock an alert found: its close and every condition's values at the signal. */
export interface EqAlertHit {
  symbol: string;
  name: string;
  exchange?: EqExchange;
  close: number | null;
  mcapCr?: number | null;
  leaves: EqLeafValue[];
}

export interface EqDelivery {
  channel: 'telegram' | 'email';
  target?: string;
  status: 'sent' | 'failed';
  error?: string;
  sentAt: string;
}

/** A check that found stocks: what was found, sent where, and (for paper trades) the strategy as it was. */
export interface EqAlertRun {
  id: string;
  alertId: string;
  alertName: string;
  strategyName: string;
  strategyVersion: number | null;
  /** The session whose close signalled. */
  checkDate: string;
  ranAt: string;
  /** Found after that session — the app was closed or Kite logged out at the time. */
  late: boolean;
  /** Paper trades follow these signals. */
  paper: boolean;
  hits: EqAlertHit[];
  deliveries: EqDelivery[];
}

export interface EqNotifyStatus {
  telegram: { configured: boolean; detail: string };
  email: { configured: boolean; detail: string };
}

export type EqPaperStatus = 'PENDING' | 'OPEN' | 'CLOSED';

/** A paper trade: an alert's signal bought at the next open and run with the strategy's exits (the backtest engine). */
export interface EqPaperTrade {
  id: string;
  alertId: string;
  alertName: string;
  symbol: string;
  name: string;
  exchange?: EqExchange;
  /** The close that signalled. */
  signalDate: string;
  status: EqPaperStatus;
  entryDate: string | null;
  quantity: number;
  adds: number;
  avgPrice: number | null;
  invested: number;
  exitDate: string | null;
  exitPrice: number | null;
  exitReason: EqExitReason | null;
  /** The last close (open trades are valued at it). */
  lastClose: number | null;
  pnl: number;
  returnPct: number | null;
  holdingDays: number;
  /** Why it's pending, or the stop after the last fill. */
  note: string | null;
  fills: EqFill[];
}

export interface EqPaperBook {
  /** Candles up to this session. */
  asOf: string;
  trades: EqPaperTrade[];
  summary: { pending: number; open: number; closed: number; wins: number; invested: number; realised: number; unrealised: number };
  notes: string[];
}
