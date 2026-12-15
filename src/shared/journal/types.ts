/**
 * The trading journal: the trader's own trades in NSE / BSE cash stocks (delivery), across several accounts.
 * Each trade is entered as rows — a Buy, a Sell (a part or all of it), or a stop-loss / target change — in the
 * app or in a Google Form whose responses sheet the app reads. Everything the journal shows (holdings, P&L, R,
 * returns on capital, the analysis) is worked out from these rows (analyze.ts), so a filter changes it at once.
 */

/** Buy, Sell, or MOVE: a new stop-loss and / or target for the position (no quantity). */
export type JrAction = 'BUY' | 'SELL' | 'MOVE';

export interface JrAccount {
  id: string;
  name: string;
  /** Free text (Zerodha, Upstox …) — shown next to the name. */
  broker: string | null;
  /** The money in the account, ₹ — what "% return on capital" divides by (none: no % for it). */
  capital: number | null;
  /** Old names that still mean this account (a rename keeps the old one here, so earlier rows still match). */
  aliases: string[];
  /** Hidden from the pick lists; its trades still count. */
  archived: boolean;
  /** Its own brokerage / DP rates (null or absent: its broker's — Zerodha, Groww — see charges.ts). */
  charges?: JrAccountCharges | null;
  /** Money added to (+) or taken out of (−) the account, dated. When there are any, `capital` is their sum. */
  funds?: JrFund[];
}

/** One deposit (amount > 0) or withdrawal (amount < 0) of an account's funds. */
export interface JrFund {
  id: string;
  /** 'YYYY-MM-DD'. */
  date: string;
  amount: number;
  note: string | null;
}

/** Brokerage per executed order: `pct` % of the value, at most ₹`max`, at least ₹`min` (null: no cap / floor). */
export interface JrBrokerage {
  pct: number;
  max: number | null;
  min: number | null;
}

/** What an account's broker charges (₹ before GST). */
export interface JrAccountCharges {
  /** Shares held overnight (delivery). */
  delivery: JrBrokerage;
  /** Shares bought and sold the same day. */
  intraday: JrBrokerage;
  /** The broker's DP charge per stock sold (once per stock per day). */
  dp: number;
  /** The depository's (CDSL) part of it. */
  cdsl: number;
  /** Per buyback (shares tendered). */
  buybackDp: number;
}

/** A strategy or a setup / tag the trader picks from. */
export interface JrListItem {
  id: string;
  name: string;
  aliases: string[];
  archived: boolean;
}

/** One of the trader's own dropdowns ("Market trend": Up / Sideways / Down, "Timeframe" …). */
export interface JrField {
  id: string;
  name: string;
  options: string[];
  /** Old names (a sheet column or earlier rows under the old name still count). */
  aliases: string[];
}

/** A Google Sheet the journal reads (the Form's responses) — mirrored: rows added, changed or removed there are here too. */
export interface JrSource {
  id: string;
  name: string;
  /** The sheet's link: "Publish to web" → CSV, or a sheet shared as "anyone with the link". */
  url: string;
  enabled: boolean;
}

/** How dates without a month name are read when a sheet doesn't make it clear (07/08/2026). */
export type JrDateOrder = 'DMY' | 'MDY';

export interface JrSettings {
  accounts: JrAccount[];
  strategies: JrListItem[];
  tags: JrListItem[];
  fields: JrField[];
  sources: JrSource[];
  dateOrder: JrDateOrder;
  /** The trader's own names for stocks ("RIL" → RELIANCE) — confirmed once, then always read that way. */
  stockNames: JrStockName[];
}

/** A stock name as the trader writes it, and the stock it means. */
export interface JrStockName {
  text: string;
  symbol: string;
}

/** A stock name in a sheet the journal had to guess (or couldn't find): the trader confirms or picks the stock once. */
export interface JrStockGuess {
  /** As written (upper case). */
  text: string;
  /** The guess (null: no stock found). */
  symbol: string | null;
  name: string | null;
  /** The sheet rows that have it. */
  rows: number[];
  /** Other likely stocks. */
  others: Array<{ symbol: string; name: string }>;
}

export interface JrOrderInput {
  /** 'YYYY-MM-DD'. */
  date: string;
  /** The account's name (as typed or picked; matched to Setup → Accounts and their old names). */
  account: string;
  action: JrAction;
  /** NSE symbol (or a BSE stock key, as the Equity stock list has them). */
  symbol: string;
  /** Shares (0 for MOVE). */
  qty: number;
  /** Price per share (0 for MOVE). */
  price: number;
  stopLoss: number | null;
  target: number | null;
  strategy: string | null;
  tags: string[];
  /** The trader's own dropdowns: field name → the value picked. */
  fields: Record<string, string>;
  comments: string | null;
  /** false: an unlisted share (any name; no price, never matched to NSE / BSE). Absent = listed. */
  listed?: boolean;
  /** false: left out of every figure (the row stays, listed under "Not counted"). Absent = counted. */
  counted?: boolean;
  /** Not an exchange order: IPO = shares allotted in an IPO (a Buy); BUYBACK = shares tendered in a buyback (a Sell). */
  via?: 'IPO' | 'BUYBACK';
}

export type JrOrderSource = 'APP' | 'SHEET';

/** What was changed in the app on a sheet row — any field (the sheet itself keeps its own values). */
export type JrRowEdit = Partial<JrOrderInput>;

export interface JrOrder extends JrOrderInput {
  id: string;
  source: JrOrderSource;
  /** SHEET rows changed in the app: the fields changed (the values above are the changed ones), and the row as the sheet has it. */
  edited: JrRowEdit | null;
  sheet: JrOrderInput | null;
  /** SHEET: the JrSource it came from, and the row's key there (its Timestamp, or its row number). */
  sourceId: string | null;
  sourceKey: string | null;
  /** SHEET: the row number in the sheet (1 = the header). */
  row: number | null;
  createdAt: string;
  updatedAt: string;
}

/** A sheet row the journal couldn't take, or took with a doubt. */
export interface JrSheetIssue {
  row: number;
  level: 'SKIPPED' | 'CHECK';
  message: string;
  /** The stock wasn't found (not asked for a row marked unlisted). */
  stock?: true;
}

/** The last read of a sheet (kept in memory: it's read again after each restart). */
export interface JrSourceStatus {
  id: string;
  /** ISO time of the last read (null: not read yet). */
  syncedAt: string | null;
  /** Why the last read failed. */
  error: string | null;
  /** Rows read, and the orders they gave. */
  rows: number;
  orders: number;
  /** What changed in the journal at the last read. */
  added: number;
  changed: number;
  removed: number;
  issues: JrSheetIssue[];
  /** The sheet's columns the journal recognised (column title → what it means) and the ones it didn't. */
  columns: Array<{ title: string; means: string | null }>;
  /** Stock names the journal guessed or couldn't find — to confirm. */
  guesses: JrStockGuess[];
  /** How dates like 12/7/2026 were read at the last read. */
  dateOrder: JrDateOrder | null;
  syncing: boolean;
}

/** What GET /journal returns. */
export interface JrState {
  settings: JrSettings;
  orders: JrOrder[];
  sources: JrSourceStatus[];
}

/** A sheet link checked before it's saved. */
export interface JrSheetPreview {
  rows: number;
  orders: JrOrderInput[];
  issues: JrSheetIssue[];
  columns: Array<{ title: string; means: string | null }>;
  guesses: JrStockGuess[];
  dateOrder: JrDateOrder | null;
}

/** A stock's price for the holdings: Kite's last price while it is logged in, else the last close stored on this computer. */
export interface JrQuote {
  symbol: string;
  name: string | null;
  sector: string | null;
  ltp: number | null;
  /** The previous session's close (for today's change). */
  prevClose: number | null;
  /** KITE: live (or today's close after the market); CLOSE: the last stored daily close; NONE: no price. */
  from: 'KITE' | 'CLOSE' | 'NONE';
  /** The close's date (CLOSE) or the time it was read (KITE, ISO). */
  at: string | null;
}
