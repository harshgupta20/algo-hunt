/**
 * The trade history by day, month and weekday — for the heatmaps — and the spread of the closed trades' % returns.
 * Booked P&L counts on the day of each Sell (parts sold of open trades too); charges on the day of each Buy / Sell
 * (as a broker's statement has them); net = booked − charges.
 */
import { daysBetween, type JrPosition, type JrView } from './analyze';
import type { JrCharges } from './charges';

const inPeriod = (d: string, v: Pick<JrView, 'from' | 'to'>) => (!v.from || d >= v.from) && (!v.to || d <= v.to);

export interface JrHeatCell {
  /** A day (YYYY-MM-DD) or a month (YYYY-MM). */
  key: string;
  gross: number;
  charges: number;
  net: number;
  /** Trades closed then, and how many of them won. */
  closed: number;
  wins: number;
  /** Sells then. */
  sells: number;
}

const cell = (key: string): JrHeatCell => ({ key, gross: 0, charges: 0, net: 0, closed: 0, wins: 0, sells: 0 });

/** Each day with a Sell, a Buy (charges) or a trade closed, in the period. */
export function dayCells(positions: readonly JrPosition[], v: Pick<JrView, 'from' | 'to'>, charges: ReadonlyMap<string, JrCharges>): Map<string, JrHeatCell> {
  const m = new Map<string, JrHeatCell>();
  const at = (d: string) => m.get(d) ?? m.set(d, cell(d)).get(d)!;
  for (const p of positions) {
    for (const b of p.booked) if (inPeriod(b.date, v)) at(b.date).gross += b.pnl;
    const seen = new Set<string>();
    for (const f of p.fills) {
      if (seen.has(f.orderId) || !inPeriod(f.date, v)) continue;
      seen.add(f.orderId);
      if (f.action === 'SELL') at(f.date).sells++;
      const c = charges.get(f.orderId);
      if (c) at(f.date).charges += c.total;
    }
    if (!p.open && p.closeDate && inPeriod(p.closeDate, v)) {
      const x = at(p.closeDate);
      x.closed++;
      if (p.outcome === 'WIN') x.wins++;
    }
  }
  for (const x of m.values()) x.net = x.gross - x.charges;
  return m;
}

/** The days added up by month (YYYY-MM), oldest first. */
export function monthCells(days: ReadonlyMap<string, JrHeatCell>): JrHeatCell[] {
  const m = new Map<string, JrHeatCell>();
  for (const d of days.values()) {
    const k = d.key.slice(0, 7);
    const x = m.get(k) ?? m.set(k, cell(k)).get(k)!;
    x.gross += d.gross;
    x.charges += d.charges;
    x.net += d.net;
    x.closed += d.closed;
    x.wins += d.wins;
    x.sells += d.sells;
  }
  return [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
/** 0 = Monday … 4 = Friday (null: a weekend). */
export const weekdayOf = (date: string): number | null => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5 ? d - 1 : null;
};

export interface JrWeekdayRow {
  day: (typeof WEEKDAYS)[number];
  trades: number;
  wins: number;
  winRate: number | null;
  pnl: number;
  /** Average % return of the trades. */
  avgPct: number | null;
  /** Average days held. */
  avgDays: number | null;
}

/** The closed trades by the weekday they were bought (`BUY`) or sold (`SELL`). */
export function weekdayRows(closed: readonly JrPosition[], by: 'BUY' | 'SELL'): JrWeekdayRow[] {
  const acc = WEEKDAYS.map(() => ({ trades: 0, wins: 0, pnl: 0, pct: 0, pctN: 0, days: 0 }));
  for (const t of closed) {
    const w = weekdayOf(by === 'BUY' ? t.openDate : (t.closeDate ?? t.openDate));
    if (w === null) continue;
    const x = acc[w]!;
    x.trades++;
    if (t.outcome === 'WIN') x.wins++;
    x.pnl += t.pnl;
    if (t.pnlPct !== null) {
      x.pct += t.pnlPct;
      x.pctN++;
    }
    x.days += daysBetween(t.openDate, t.closeDate ?? t.openDate);
  }
  return acc.map((x, i) => ({
    day: WEEKDAYS[i]!,
    trades: x.trades,
    wins: x.wins,
    winRate: x.trades ? (x.wins / x.trades) * 100 : null,
    pnl: x.pnl,
    avgPct: x.pctN ? x.pct / x.pctN : null,
    avgDays: x.trades ? x.days / x.trades : null,
  }));
}

/** % return bands of the closed trades (P&L ÷ the money put in). */
export const PCT_BANDS: ReadonlyArray<{ label: string; min: number; max: number }> = [
  { label: '−10% or worse', min: -Infinity, max: -10 },
  { label: '−10% to −5%', min: -10, max: -5 },
  { label: '−5% to 0%', min: -5, max: 0 },
  { label: '0% to 5%', min: 0, max: 5 },
  { label: '5% to 10%', min: 5, max: 10 },
  { label: '10% to 20%', min: 10, max: 20 },
  { label: '20% or more', min: 20, max: Infinity },
];

export function pctSpread(closed: readonly JrPosition[]): Array<{ label: string; count: number; pnl: number; loss: boolean }> {
  const out = PCT_BANDS.map((b) => ({ label: b.label, count: 0, pnl: 0, loss: b.max <= 0 }));
  for (const t of closed) {
    if (t.pnlPct === null) continue;
    // a band holds its low end; 0% exactly counts as "0% to 5%"
    const i = PCT_BANDS.findIndex((b) => t.pnlPct! >= b.min && t.pnlPct! < b.max);
    const x = out[i < 0 ? PCT_BANDS.length - 1 : i]!;
    x.count++;
    x.pnl += t.pnl;
  }
  return out;
}
