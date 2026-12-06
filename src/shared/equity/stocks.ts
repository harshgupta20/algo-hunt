/**
 * The screener's stock filters: which exchange (NSE / BSE / both — a company on both shows once, as NSE) and a
 * minimum market cap in ₹ crore. Used by the picker (to count and list) and, later, by alerts on the server.
 */
import type { EqExchangeFilter, EqStock } from './types';

export const EQ_EXCHANGE_FILTERS: Array<{ value: EqExchangeFilter; label: string }> = [
  { value: 'NSE', label: 'NSE' },
  { value: 'BSE', label: 'BSE' },
  { value: 'BOTH', label: 'NSE + BSE' },
];

/** Quick picks for the minimum market cap (₹ crore). */
export const EQ_MCAP_QUICK = [100, 500, 1_000, 5_000, 20_000] as const;

/**
 * In this exchange's list: NSE = NSE stocks; BSE = BSE stocks (companies on both included, as their BSE listing);
 * BOTH = NSE stocks plus the BSE-only ones. Indices are never filtered out.
 */
export function inExchange(s: Pick<EqStock, 'index' | 'exchange' | 'twin'>, f: EqExchangeFilter = 'NSE'): boolean {
  if (s.index) return true;
  const bse = s.exchange === 'BSE';
  return f === 'NSE' ? !bse : f === 'BSE' ? bse : !bse || !s.twin;
}

/** At least this market cap (₹ crore); no minimum = every stock. A stock with no known market cap fails a minimum. */
export function passesMcap(s: Pick<EqStock, 'index' | 'mcapCr'>, minCr: number | null | undefined): boolean {
  if (s.index || !minCr) return true;
  return typeof s.mcapCr === 'number' && s.mcapCr >= minCr;
}

/** "₹1,23,456 cr" — whole crores (two decimals under 10). */
export function mcapText(cr: number | null | undefined): string {
  if (typeof cr !== 'number') return '—';
  return `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: cr < 10 ? 2 : 0 })} cr`;
}
