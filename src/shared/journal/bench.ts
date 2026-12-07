/**
 * Each stock's index — how a trade did against the market over the same days.
 *
 * Its size index: Nifty 50 / Next 50 / Midcap 150 / Smallcap 250 from NSE's lists; Nifty MicroCap 250 for a stock
 * not in the Nifty 500 (BSE-only ones too). Its sector index: from its NSE sector (none for a stock outside the
 * Nifty 500 — NSE's lists give no sector for it — or a sector without an index: Diversified, Textiles). Nifty 50 and
 * Nifty 500 for everyone.
 *
 * Index return: the close on the buy day → the close on the sell day (the last close for a trade still open), each
 * the last close on or before that day. The trade's own return is its P&L ÷ the money put in.
 */
import type { JrPosition } from './analyze';

/** NSE's size groups (the Equity list's presets), biggest first → the index. */
export const JR_SIZE_INDEX: ReadonlyArray<readonly [string, string]> = [
  ['NIFTY50', 'NIFTY 50'],
  ['NIFTYNEXT50', 'NIFTY NEXT 50'],
  ['MIDCAP150', 'NIFTY MIDCAP 150'],
  ['SMALLCAP250', 'NIFTY SMLCAP 250'],
];
/** Not in the Nifty 500: the next 250 by size. */
export const JR_OUTSIDE_500 = 'NIFTY MICROCAP250';

/** NSE's sectors (its lists' "Industry") → the sector index (the nearest theme index where there is no sector one). */
export const JR_SECTOR_INDEX: Readonly<Record<string, string>> = {
  'Automobile and Auto Components': 'NIFTY AUTO',
  'Capital Goods': 'NIFTY INDIA MFG',
  Chemicals: 'NIFTY CHEMICALS',
  Construction: 'NIFTY INFRA',
  'Construction Materials': 'NIFTY COMMODITIES',
  'Consumer Durables': 'NIFTY CONSR DURBL',
  'Consumer Services': 'NIFTY CONSUMPTION',
  'Fast Moving Consumer Goods': 'NIFTY FMCG',
  'Financial Services': 'NIFTY FIN SERVICE',
  Healthcare: 'NIFTY HEALTHCARE',
  'Information Technology': 'NIFTY IT',
  'Media Entertainment & Publication': 'NIFTY MEDIA',
  'Metals & Mining': 'NIFTY METAL',
  'Oil Gas & Consumable Fuels': 'NIFTY OIL AND GAS',
  Power: 'NIFTY ENERGY',
  Realty: 'NIFTY REALTY',
  Services: 'NIFTY SERV SECTOR',
  Telecommunication: 'NIFTY MS IT TELCM',
};

/** Compared with everyone. */
export const JR_MARKET_INDICES = ['NIFTY 50', 'NIFTY 500'] as const;

export const sizeIndexOf = (presets: readonly string[] | null | undefined) => JR_SIZE_INDEX.find(([p]) => presets?.includes(p))?.[1] ?? JR_OUTSIDE_500;
export const sectorIndexOf = (sector: string | null | undefined) => (sector ? (JR_SECTOR_INDEX[sector] ?? null) : null);

export interface JrIndexSeries {
  key: string;
  name: string;
  /** Trading days, oldest first, and their closes. */
  dates: string[];
  closes: number[];
}

export interface JrBenchmarks {
  /** Each stock's size and sector index (keys of `indices`). */
  stocks: Record<string, { size: string; sector: string | null }>;
  indices: Record<string, JrIndexSeries>;
  /** Indices whose closes couldn't be read (Kite not logged in and none stored). */
  missing: string[];
}

/** The last close on or before `date` (null: none that early). */
export function closeOn(s: Pick<JrIndexSeries, 'dates' | 'closes'>, date: string): { date: string; close: number } | null {
  let lo = 0;
  let hi = s.dates.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.dates[mid]! <= date) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at < 0 ? null : { date: s.dates[at]!, close: s.closes[at]! };
}

/** The index's % move from the close on `from` to the close on `to`. */
export function indexReturn(s: Pick<JrIndexSeries, 'dates' | 'closes'>, from: string, to: string): number | null {
  const a = closeOn(s, from);
  const b = closeOn(s, to);
  return a && b && a.close > 0 ? (b.close / a.close - 1) * 100 : null;
}

export type JrBenchKind = 'SIZE' | 'SECTOR' | 'NIFTY 50' | 'NIFTY 500';

export interface JrVsIndex {
  key: string;
  /** The index compared with (null: none for this stock). */
  index: string | null;
  indexName: string | null;
  tradePct: number | null;
  indexPct: number | null;
  /** Trade % − index %, in percentage points. */
  beatBy: number | null;
  putIn: number;
  pnl: number;
  /** What the same money would have made in the index over the same days. */
  indexPnl: number | null;
}

/** Each trade next to its index (`kind`) over the same days. Shorts aren't compared. */
export function vsIndex(trades: readonly JrPosition[], b: JrBenchmarks, kind: JrBenchKind, today: string): JrVsIndex[] {
  return trades.map((t) => {
    const own = b.stocks[t.symbol];
    const index = t.direction === 'SHORT' ? null : kind === 'SIZE' ? (own?.size ?? null) : kind === 'SECTOR' ? (own?.sector ?? null) : kind;
    const s = index ? b.indices[index] : undefined;
    const indexPct = s ? indexReturn(s, t.openDate, t.closeDate ?? today) : null;
    const tradePct = t.pnlPct;
    return {
      key: t.key,
      index: s ? index : null,
      indexName: s?.name ?? null,
      tradePct,
      indexPct,
      beatBy: tradePct !== null && indexPct !== null ? tradePct - indexPct : null,
      putIn: t.entryValue,
      pnl: t.pnl,
      indexPnl: indexPct !== null ? (t.entryValue * indexPct) / 100 : null,
    };
  });
}

export interface JrVsIndexSummary {
  /** Trades with an index return. */
  compared: number;
  beat: number;
  pnl: number;
  indexPnl: number;
  putIn: number;
  /** Money-weighted: Σ P&L ÷ Σ money put in, and the same for the index. */
  tradePct: number | null;
  indexPct: number | null;
  /** P&L − what the index would have made. */
  extra: number;
}

export function vsIndexSummary(rows: readonly JrVsIndex[]): JrVsIndexSummary {
  const c = rows.filter((r) => r.indexPnl !== null && r.beatBy !== null);
  const pnl = c.reduce((s, r) => s + r.pnl, 0);
  const indexPnl = c.reduce((s, r) => s + r.indexPnl!, 0);
  const putIn = c.reduce((s, r) => s + r.putIn, 0);
  return {
    compared: c.length,
    beat: c.filter((r) => r.beatBy! > 0).length,
    pnl,
    indexPnl,
    putIn,
    tradePct: putIn ? (pnl / putIn) * 100 : null,
    indexPct: putIn ? (indexPnl / putIn) * 100 : null,
    extra: pnl - indexPnl,
  };
}
