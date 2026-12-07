/**
 * How far it rises after the trigger (2026-12-07, the trader's "whatever strategy I build, how much does it go up
 * after it triggers?"): every time a strategy's entry rules turn true on a stock, the buy at the next open, then
 * (1) the highest high within 1W · 2W · 1M · 3M · 6M of trading days — whatever the exits say — and (2) the highest
 * high until the strategy's own exit closes that trade. The summary (riseSummary) is worked out from the triggers,
 * so the page can sum up any filtered part of them (one stock, one year, only fresh buys).
 */
import type { EqRiseSummaryRow, EqRiseTrigger, EqRiseWindow } from './types';

/** The windows after the buy, in trading days. */
export const EQ_RISE_WINDOWS: EqRiseWindow[] = [
  { key: '1w', label: '1W', days: 5 },
  { key: '2w', label: '2W', days: 10 },
  { key: '1m', label: '1M', days: 21 },
  { key: '3m', label: '3M', days: 63 },
  { key: '6m', label: '6M', days: 126 },
];

/** The rises the summary counts: how many triggers went up at least this much. */
export const EQ_RISE_LEVELS = [5, 10, 15, 20, 30, 50];

const r2 = (n: number) => Math.round(n * 100) / 100;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return r2(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2);
}

const mean = (xs: number[]) => (xs.length ? r2(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
const share = (n: number, of: number) => (of ? r2((n / of) * 100) : 0);

function row(key: string, label: string, rows: Array<{ rise: number; fall: number; day: number; end: number }>, levels: number[]): EqRiseSummaryRow {
  const n = rows.length;
  return {
    key,
    label,
    count: n,
    medianRisePct: median(rows.map((x) => x.rise)),
    avgRisePct: mean(rows.map((x) => x.rise)),
    reached: levels.map((l) => share(rows.filter((x) => x.rise >= l).length, n)),
    medianFallPct: median(rows.map((x) => x.fall)),
    medianPeakDay: median(rows.map((x) => x.day)),
    medianEndPct: median(rows.map((x) => x.end)),
    endedUpPct: n ? share(rows.filter((x) => x.end > 0).length, n) : null,
  };
}

/** One line per window (the triggers with that window complete), then "until your exit" (the triggers bought). */
export function riseSummary(triggers: readonly EqRiseTrigger[], windows: EqRiseWindow[] = EQ_RISE_WINDOWS, levels: number[] = EQ_RISE_LEVELS): EqRiseSummaryRow[] {
  const out = windows.map((w, i) => {
    const rows: Array<{ rise: number; fall: number; day: number; end: number }> = [];
    for (const t of triggers) {
      const m = t.moves[i];
      if (m) rows.push({ rise: m.risePct, fall: m.fallPct, day: m.peakDay, end: m.endPct });
    }
    return row(w.key, `Within ${w.label}`, rows, levels);
  });
  const traded: Array<{ rise: number; fall: number; day: number; end: number }> = [];
  for (const t of triggers) if (t.trade) traded.push({ rise: t.trade.peakPct, fall: t.trade.fallPct, day: t.trade.peakDay, end: t.trade.resultPct });
  out.push(row('exit', 'Until your exit', traded, levels));
  return out;
}
