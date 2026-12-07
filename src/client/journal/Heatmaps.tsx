'use client';

/**
 * Analysis → the history as heatmaps: month by month (year × month), day by day (a calendar of the year), by
 * weekday bought / sold, and the spread of the closed trades' % returns. ₹ or % of capital, gross or net of charges.
 *
 * Colour: green profit / red loss (direction only), five steps each way from a grey "nothing booked", with a scale
 * legend; every cell carries its +/− value or a tooltip with it, so colour is never the only cue.
 */
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { closedIn, dayCells, monthCells, pctSpread, weekdayOf, weekdayRows, WEEKDAYS, type JrHeatCell, type JrWeekdayRow } from '@/shared/journal';
import { NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip, type TooltipContent } from '../components/Tooltip';
import { Segmented } from '../components/ui';
import { num, pct, pnlClass, shortDate } from '../equity/format';
import { J } from './help';
import { compactInr, rupees, useFiguresHidden } from './hide';
import { Heads, Pnl, td } from './parts';
import type { JournalData } from './useJournal';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Opacity of the five steps each way. */
const STEPS = [0.16, 0.3, 0.45, 0.62, 0.8];

type Unit = 'INR' | 'PCT';
type Basis = 'GROSS' | 'NET';

/** The colour step of a value (null: grey — nothing booked). */
function step(v: number, max: number): number | null {
  if (!(max > 0) || Math.abs(v) < 0.005) return null;
  return Math.min(STEPS.length - 1, Math.floor((Math.abs(v) / max) * STEPS.length));
}
const fill = (v: number, k: number | null) => (k === null ? undefined : { backgroundColor: `rgb(var(--${v > 0 ? 'bull' : 'bear'}) / ${STEPS[k]})` });

/** "+₹12K" / "−1.4%". */
function short(v: number, unit: Unit) {
  if (unit === 'PCT') return pct(v, Math.abs(v) >= 10 ? 0 : Math.abs(v) < 1 ? 2 : 1);
  return Math.abs(v) < 0.5 ? '₹0' : `${v > 0 ? '+' : ''}${compactInr(v)}`;
}

function Legend({ max, unit, atLeast }: { max: number; unit: Unit; atLeast?: boolean }) {
  return (
    <Tooltip content={J.heat.legend}>
      <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
        <span className="tabular-nums">
          {atLeast ? '≤ ' : ''}
          {short(-max, unit)}
        </span>
        <span className="flex gap-0.5">
          {[...STEPS].reverse().map((a) => (
            <span key={`l${a}`} className="h-2.5 w-3 rounded-sm" style={{ backgroundColor: `rgb(var(--bear) / ${a})` }} />
          ))}
          <span className="h-2.5 w-3 rounded-sm bg-slate-600/40" />
          {STEPS.map((a) => (
            <span key={`p${a}`} className="h-2.5 w-3 rounded-sm" style={{ backgroundColor: `rgb(var(--bull) / ${a})` }} />
          ))}
        </span>
        <span className="tabular-nums">
          {atLeast ? '≥ ' : ''}
          {short(max, unit)}
        </span>
      </div>
    </Tooltip>
  );
}

/** A cell's tooltip: what was booked, the charges, net, % of capital, trades closed. */
function cellHelp(title: string, c: JrHeatCell, capital: number | null): TooltipContent {
  const lines = [
    `Booked ${c.gross > 0 ? '+' : ''}${rupees(c.gross)} · charges ${rupees(c.charges)} · net ${c.net > 0 ? '+' : ''}${rupees(c.net)}`,
    capital ? `${pct((c.gross / capital) * 100, 2)} of capital gross · ${pct((c.net / capital) * 100, 2)} net` : null,
    c.closed ? `${c.closed} trade${c.closed === 1 ? '' : 's'} closed · ${c.wins} won (${num((c.wins / c.closed) * 100, 0)}%)` : 'no trade closed',
    c.sells ? `${c.sells} sell${c.sells === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return {
    title,
    body: (
      <>
        {lines.map((l) => (
          <div key={l}>{l}</div>
        ))}
      </>
    ),
  };
}

const monthName = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export function Heatmaps({ d }: { d: JournalData }) {
  const hidden = useFiguresHidden();
  const capital = d.summary.capital;
  const [unitPick, setUnit] = useState<Unit>('INR');
  const [basis, setBasis] = useState<Basis>('NET');
  // Figures hidden: the % of capital (₹ would be all stars)
  const unit: Unit = (hidden || unitPick === 'PCT') && capital ? 'PCT' : 'INR';
  const days = useMemo(() => dayCells(d.shown, d.view, d.charges), [d.shown, d.view, d.charges]);
  const months = useMemo(() => monthCells(days), [days]);
  const rupeesOf = (c: JrHeatCell) => (basis === 'NET' ? c.net : c.gross);
  const valueOf = (c: JrHeatCell) => (unit === 'PCT' ? (rupeesOf(c) / capital!) * 100 : rupeesOf(c));

  const unitHelp = hidden ? J.heat.unitHidden : J.heat.unit;
  const controls = (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <Segmented
        label="₹ or %"
        value={unit}
        onChange={(u) => setUnit(u)}
        options={[
          { value: 'INR', label: '₹', help: unitHelp },
          { value: 'PCT', label: '% of capital', help: capital ? unitHelp : { ...unitHelp, note: 'Set the capital in Setup for %.' } },
        ]}
      />
      <Segmented
        label="Gross or net"
        value={basis}
        onChange={setBasis}
        options={[
          { value: 'GROSS', label: 'Gross', help: J.heat.gross },
          { value: 'NET', label: 'Net of charges', help: J.heat.net },
        ]}
      />
    </div>
  );

  return (
    <>
      <MonthGrid months={months} days={days} unit={unit} basis={basis} capital={capital} valueOf={valueOf} rupeesOf={rupeesOf} controls={controls} />
      <DayCalendar days={days} today={d.today} unit={unit} capital={capital} valueOf={valueOf} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Weekdays d={d} />
        <Spread d={d} />
      </div>
    </>
  );
}

function MonthGrid({
  months,
  days,
  unit,
  basis,
  capital,
  valueOf,
  rupeesOf,
  controls,
}: {
  months: JrHeatCell[];
  days: Map<string, JrHeatCell>;
  unit: Unit;
  basis: Basis;
  capital: number | null;
  valueOf: (c: JrHeatCell) => number;
  rupeesOf: (c: JrHeatCell) => number;
  controls: React.ReactNode;
}) {
  const byKey = new Map(months.map((m) => [m.key, m]));
  const years = [...new Set(months.map((m) => m.key.slice(0, 4)))].sort();
  const max = Math.max(0, ...months.map((m) => Math.abs(valueOf(m))));
  const ranked = [...months].sort((a, b) => rupeesOf(b) - rupeesOf(a));
  const best = ranked[0] && rupeesOf(ranked[0]) > 0 ? ranked[0] : null;
  const worst = ranked.at(-1) && rupeesOf(ranked.at(-1)!) < 0 ? ranked.at(-1)! : null;
  const positive = months.filter((m) => rupeesOf(m) > 0.005).length;
  const avg = months.length ? months.reduce((s, m) => s + valueOf(m), 0) / months.length : null;
  const dayList = [...days.values()].filter((x) => Math.abs(x.gross) > 0.005 || Math.abs(x.net) > 0.005);
  const dayRank = [...dayList].sort((a, b) => rupeesOf(b) - rupeesOf(a));
  const bestDay = dayRank[0] && rupeesOf(dayRank[0]) > 0 ? dayRank[0] : null;
  const worstDay = dayRank.at(-1) && rupeesOf(dayRank.at(-1)!) < 0 ? dayRank.at(-1)! : null;

  const yearTotal = (y: string) => {
    const list = months.filter((m) => m.key.startsWith(y));
    return list.length ? list.reduce((s, m) => s + valueOf(m), 0) : null;
  };

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Month by month</h3>
        <InfoTip content={J.heat.months} />
        <span className="text-[11px] text-slate-500">booked P&L {basis === 'NET' ? 'after charges' : 'before charges'}{unit === 'PCT' ? ' · % of capital' : ''}</span>
        {controls}
      </div>
      {!months.length ? (
        <p className="py-6 text-center text-xs text-slate-500">Nothing booked or bought in the period.</p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            <Fact label="Best month" help={J.heat.best} tone="bull" value={best ? monthName(best.key) : '—'} sub={best ? `${short(valueOf(best), unit)} · ${best.closed} closed` : 'no month in profit'} />
            <Fact label="Worst month" help={J.heat.worst} tone="bear" value={worst ? monthName(worst.key) : '—'} sub={worst ? `${short(valueOf(worst), unit)} · ${worst.closed} closed` : 'no month in loss'} />
            <Fact label="Months in profit" help={J.heat.positive} value={`${positive} of ${months.length}`} sub={`${num((positive / months.length) * 100, 0)}% · average month ${avg === null ? '—' : short(avg, unit)}`} />
            <Fact
              label="Best day"
              help={J.heat.bestDay}
              tone="bull"
              value={bestDay ? shortDate(bestDay.key) : '—'}
              sub={`${bestDay ? short(valueOf(bestDay), unit) : '—'} · worst ${worstDay ? `${shortDate(worstDay.key)} ${short(valueOf(worstDay), unit)}` : '—'}`}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-separate border-spacing-0.5 text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-1 py-1 text-left font-medium">Year</th>
                  {MONTHS.map((m) => (
                    <th key={m} className="px-1 py-1 font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="px-1 py-1 font-medium">Year</th>
                </tr>
              </thead>
              <tbody>
                {years.map((y) => {
                  const total = yearTotal(y);
                  return (
                    <tr key={y}>
                      <td className="px-1 font-medium text-slate-300">{y}</td>
                      {MONTHS.map((m, i) => {
                        const key = `${y}-${String(i + 1).padStart(2, '0')}`;
                        const c = byKey.get(key);
                        if (!c) return <td key={key} className="h-9 rounded bg-ink-800/30" />;
                        const v = valueOf(c);
                        const k = step(v, max);
                        const mark = c === best ? '▲ best' : c === worst ? '▼ worst' : null;
                        return (
                          <td key={key} className="p-0">
                            <Tooltip content={cellHelp(`${monthName(key)}${mark ? ` — ${mark.slice(2)} month` : ''}`, c, capital)} className="block">
                              <div
                                className={clsx('flex h-9 flex-col items-center justify-center rounded text-center text-[11px] leading-tight tabular-nums', k === null && 'bg-slate-600/25', k !== null && k >= 3 ? 'text-white' : 'text-slate-200', mark && 'ring-2 ring-inset ring-slate-100/80')}
                                style={fill(v, k)}
                              >
                                <span>{short(v, unit)}</span>
                                {mark && <span className="text-[9px] opacity-90">{mark}</span>}
                              </div>
                            </Tooltip>
                          </td>
                        );
                      })}
                      <td className={clsx('px-1.5 text-right font-semibold tabular-nums', pnlClass(total))}>{total === null ? '' : short(total, unit)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Legend max={max} unit={unit} />
            <span className="text-[10px] text-slate-500">grey = bought / sold, nothing booked · blank = nothing done · ▲ ▼ = best / worst month</span>
          </div>
        </>
      )}
    </section>
  );
}

function Fact({ label, value, sub, help, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; help: TooltipContent; tone?: 'bull' | 'bear' }) {
  return (
    <div className="rounded-lg border border-ink-700/60 bg-ink-950/30 p-2.5">
      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label} <InfoTip content={help} />
      </div>
      <div className={clsx('mt-0.5 text-sm font-semibold', tone === 'bull' ? 'text-bull' : tone === 'bear' ? 'text-bear' : 'text-slate-100')}>{value}</div>
      {sub && <div className="text-[11px] tabular-nums text-slate-500">{sub}</div>}
    </div>
  );
}

/** Something sold that day (booked P&L). */
const booked = (c: JrHeatCell) => Math.abs(c.gross) > 0.005;

const plusDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function DayCalendar({ days, today, unit, capital, valueOf }: { days: Map<string, JrHeatCell>; today: string; unit: Unit; capital: number | null; valueOf: (c: JrHeatCell) => number }) {
  const years = useMemo(() => [...new Set([...days.keys()].map((k) => k.slice(0, 4)))].sort(), [days]);
  const [pick, setPick] = useState<string | null>(null);
  const year = pick && years.includes(pick) ? pick : (years.at(-1) ?? today.slice(0, 4));

  const first = `${year}-01-01`;
  const last = year === today.slice(0, 4) ? today : `${year}-12-31`;
  // columns = weeks from the Monday of the first one; rows = Mon–Fri
  const dow = new Date(`${first}T00:00:00Z`).getUTCDay();
  const weeks: Array<Array<string | null>> = [];
  const monthsAt: Array<{ col: number; label: string }> = [];
  for (let at = plusDays(first, dow === 0 ? 1 : 1 - dow); at <= last; at = plusDays(at, 7)) {
    const week = [0, 1, 2, 3, 4].map((i) => plusDays(at, i)).map((dt) => (dt >= first && dt <= last ? dt : null));
    const m = week.find(Boolean)?.slice(5, 7);
    if (m && m !== monthsAt.at(-1)?.label) monthsAt.push({ col: weeks.length, label: m });
    weeks.push(week);
  }
  // the darkest step: the top tenth of days (one huge day doesn't wash the rest out)
  const abs = [...days.values()]
    .filter((c) => c.key.startsWith(year) && booked(c))
    .map((c) => Math.abs(valueOf(c)))
    .filter((v) => v > 0.005)
    .sort((a, b) => a - b);
  const max = abs.length ? abs[Math.floor(0.9 * (abs.length - 1))]! : 0;

  const inYear = [...days.values()].filter((c) => c.key.startsWith(year));
  const green = inYear.filter((c) => booked(c) && valueOf(c) > 0.005).length;
  const red = inYear.filter((c) => booked(c) && valueOf(c) < -0.005).length;

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Day by day</h3>
        <InfoTip content={J.heat.days} />
        <span className="text-[11px] text-slate-500">
          {green} day{green === 1 ? '' : 's'} in profit · {red} in loss
        </span>
        {years.length > 1 && (
          <div className="ml-auto">
            <Segmented label="Year" value={year} onChange={setPick} options={years.map((y) => ({ value: y, label: y, help: { ...J.heat.year, title: y } }))} />
          </div>
        )}
      </div>
      {!inYear.length ? (
        <p className="py-6 text-center text-xs text-slate-500">Nothing booked or bought in {year} (in the period).</p>
      ) : (
        <>
          <div className="overflow-x-auto pb-1">
            <div className="inline-grid gap-[3px]" style={{ gridTemplateColumns: `28px repeat(${weeks.length}, 12px)`, gridTemplateRows: `14px repeat(5, 12px)` }}>
              <span />
              {weeks.map((_, i) => {
                const m = monthsAt.find((x) => x.col === i);
                return (
                  <span key={`m${i}`} className="overflow-visible whitespace-nowrap text-[9px] leading-[14px] text-slate-500">
                    {m ? MONTHS[Number(m.label) - 1] : ''}
                  </span>
                );
              })}
              {WEEKDAYS.map((w, r) => (
                <DayRow key={w} label={w} row={r} weeks={weeks} days={days} unit={unit} capital={capital} valueOf={valueOf} max={max} />
              ))}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Legend max={max} unit={unit} atLeast />
            <span className="text-[10px] text-slate-500">grey = bought, nothing booked (net: its charges are in the tooltip) · weekends left out</span>
          </div>
        </>
      )}
    </section>
  );
}

function DayRow({ label, row, weeks, days, unit, capital, valueOf, max }: { label: string; row: number; weeks: Array<Array<string | null>>; days: Map<string, JrHeatCell>; unit: Unit; capital: number | null; valueOf: (c: JrHeatCell) => number; max: number }) {
  return (
    <>
      <span className="pr-1 text-right text-[9px] leading-[12px] text-slate-500">{row % 2 === 0 ? label : ''}</span>
      {weeks.map((w, i) => {
        const dt = w[row];
        if (!dt) return <span key={`${label}${i}`} />;
        const c = days.get(dt);
        if (!c) return <span key={dt} className="h-3 w-3 rounded-sm bg-ink-800/60" />;
        // a day with only buys (charges) isn't a loss day: grey
        const v = valueOf(c);
        const k = booked(c) ? step(v, max) : null;
        return (
          <Tooltip key={dt} content={cellHelp(`${shortDate(dt)} (${WEEKDAYS[weekdayOf(dt) ?? 0]}) · ${short(v, unit)}`, c, capital)} className="block">
            <span className={clsx('block h-3 w-3 rounded-sm', k === null && 'bg-slate-600/40')} style={fill(v, k)} />
          </Tooltip>
        );
      })}
    </>
  );
}

const WEEKDAY_COLS: Column<JrWeekdayRow>[] = [
  { key: 'day', label: 'Day', help: J.heat.weekday, type: 'enum', value: (r) => r.day, order: WEEKDAYS },
  { key: 'trades', label: 'Closed', align: 'right', help: J.stat.winRate, type: 'number', value: (r) => r.trades },
  { key: 'win', label: 'Win rate', align: 'right', help: J.stat.winRate, type: 'number', unit: '%', value: (r) => r.winRate },
  { key: 'pnl', label: 'P&L', align: 'right', help: J.stat.booked, type: 'number', unit: '₹', signed: true, value: (r) => r.pnl },
  { key: 'avg', label: 'Avg %', align: 'right', help: J.heat.avgPct, type: 'number', unit: '%', signed: true, value: (r) => r.avgPct },
  { key: 'days', label: 'Avg days', align: 'right', help: J.col.days, type: 'number', value: (r) => r.avgDays },
];

function Weekdays({ d }: { d: JournalData }) {
  const [by, setBy] = useState<'BUY' | 'SELL'>('BUY');
  const closed = useMemo(() => closedIn(d.shown, d.view), [d.shown, d.view]);
  const rows = useMemo(() => weekdayRows(closed, by), [closed, by]);
  const table = useTable(rows, WEEKDAY_COLS, { sort: { key: 'day', desc: false } });
  const maxPct = Math.max(0, ...rows.map((r) => Math.abs(r.avgPct ?? 0)));
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">By weekday</h3>
        <InfoTip content={J.heat.weekday} />
        <div className="ml-auto">
          <Segmented
            label="By the day"
            value={by}
            onChange={setBy}
            options={[
              { value: 'BUY', label: 'Day bought', help: J.heat.byBuy },
              { value: 'SELL', label: 'Day sold', help: J.heat.bySell },
            ]}
          />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-ink-850 text-[10px] text-slate-500">
            <Heads table={table} />
          </thead>
          <tbody className="divide-y divide-ink-700/50">
            <NoMatchRow table={table} colSpan={WEEKDAY_COLS.length} />
            {table.rows.map((r) => {
              const k = r.avgPct === null ? null : step(r.avgPct, maxPct);
              return (
                <tr key={r.day}>
                  <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{r.day}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.trades || '—'}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.winRate === null ? '—' : `${num(r.winRate, 0)}%`}</td>
                  <td className={clsx(td, 'text-right font-semibold')}>{r.trades ? <Pnl v={r.pnl} /> : '—'}</td>
                  <td className={clsx(td, 'text-right')}>
                    {r.avgPct === null ? (
                      '—'
                    ) : (
                      <span className={clsx('inline-block min-w-14 rounded px-1.5 py-0.5', k !== null && k >= 3 ? 'text-white' : 'text-slate-200', k === null && 'bg-slate-600/25')} style={fill(r.avgPct, k)}>
                        {pct(r.avgPct, 2)}
                      </span>
                    )}
                  </td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{num(r.avgDays, 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Spread({ d }: { d: JournalData }) {
  const closed = useMemo(() => closedIn(d.shown, d.view), [d.shown, d.view]);
  const bands = useMemo(() => pctSpread(closed), [closed]);
  const max = Math.max(1, ...bands.map((b) => b.count));
  const n = bands.reduce((s, b) => s + b.count, 0);
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">% return spread</h3>
        <InfoTip content={J.heat.spread} />
        <span className="text-[11px] text-slate-500">{n} closed trades</span>
      </div>
      <ul className="flex flex-col gap-1.5 text-xs">
        {bands.map((b) => (
          <li key={b.label}>
            <Tooltip content={{ title: b.label, body: `${b.count} trade${b.count === 1 ? '' : 's'}${n ? ` (${num((b.count / n) * 100, 0)}% of them)` : ''} · booked ${b.pnl > 0 ? '+' : ''}${rupees(b.pnl)}` }} className="flex items-center gap-2">
              <span className="w-28 text-slate-300">{b.label}</span>
              <div className="h-3 flex-1 overflow-hidden rounded bg-ink-800">
                <div className={clsx('h-full rounded', b.loss ? 'bg-bear/70' : 'bg-bull/70')} style={{ width: `${(b.count / max) * 100}%` }} />
              </div>
              <span className="w-8 text-right tabular-nums text-slate-200">{b.count}</span>
              <span className="w-24 text-right tabular-nums">
                <Pnl v={b.count ? b.pnl : null} />
              </span>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  );
}
