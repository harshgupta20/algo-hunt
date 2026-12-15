/**
 * What the research dashboard (research/) knows about a stock, as the Journal shows it:
 * the top-down scanner's cap size, S / F / G RSI and GFS signal, and the filings & news feed.
 */

/** GFS signal codes (research/topdown.js): Advanced GFS, GFS dip to 40, F & G ≥ 60, F lost 60, bearish, G only, none. */
export type RsSignal = 'adv' | 'gfs' | 'wm' | 'rev' | 'bear' | 'gonly' | 'none';

export interface RsStock {
  name: string;
  cap: 'Large' | 'Mid' | 'Small' | null;
  industry: string | null;
  /** RSI(14): S = daily (son), F = weekly (father), G = monthly (grandfather). */
  rsi: { d: number | null; w: number | null; m: number | null };
  /** The zone each RSI is in ("Above 60 · outperforming", "Crossed above 60" …). */
  zone: { d: string | null; w: string | null; m: string | null };
  signal: RsSignal;
  /** Market cap, ₹ crore. */
  mcap: number | null;
  /** Returns over 1 week / 1 month / 1 year (0.05 = +5%). */
  r1w: number | null;
  r1m: number | null;
  r1y: number | null;
  /** How far below the 52-week high and the all-time high (−0.1 = 10% below). */
  d52: number | null;
  dAth: number | null;
}

export interface RsStocks {
  /** The close the scanner used ('YYYY-MM-DD'); null: the scanner hasn't run. */
  date: string | null;
  /** NSE symbol (no .NS) → its data. */
  stocks: Record<string, RsStock>;
}

/** The filings & news collected for one stock (research/corp.js → data/portfolio_feed.json). Loosely typed: it's the script's output. */
export interface RsFeedStock {
  name: string;
  ann: Array<{ t: string; c?: string; sub?: string; d?: string; u?: string }>;
  act: Array<{ t?: string; ex: string; p: string; rec?: string }>;
  meet: Array<{ t: string; md: string; p?: string; u?: string }>;
  res: Array<{ t: string; rel?: string; per?: string; aud?: string; cons?: string }>;
  deals: Array<{ d: string; k: string; who: string; side: string; q: number; px: number }>;
  pit: Array<{ filed?: string; from?: string; cat?: string; who?: string; type?: string; q?: number; val?: number; mode?: string; post?: number; u?: string }>;
  shp: Array<{ asOn: string; filed?: string; u?: string; prom?: number | null; fii?: number | null; dii?: number | null; mf?: number | null; ins?: number | null; retail?: number | null; pledge?: number | null }>;
  yh: { div?: Array<{ d: string; a: number }>; split?: Array<{ d: string; r: string }> };
  news: Array<{ t: string; title: string; src?: string; u?: string }>;
}

export interface RsFeed {
  /** When filings & news were last collected (ISO); null: never. */
  generated: string | null;
  archiveFrom: string | null;
  stocks: Record<string, RsFeedStock>;
}

export const RS_SIGNAL: Record<RsSignal, { label: string; tone: 'good' | 'neutral' | 'warn' | 'crit' } | null> = {
  adv: { label: 'Advanced GFS', tone: 'good' },
  gfs: { label: 'GFS · dip to 40', tone: 'good' },
  wm: { label: 'F & G ≥60', tone: 'neutral' },
  rev: { label: 'F lost 60', tone: 'warn' },
  bear: { label: 'Bearish <40', tone: 'crit' },
  gonly: { label: 'G ≥60 (monthly only)', tone: 'neutral' },
  none: null,
};
