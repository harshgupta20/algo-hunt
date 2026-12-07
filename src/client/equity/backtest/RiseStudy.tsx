'use client';

/**
 * How far it rises after the trigger: the summary (one line per window after the buy, and until your exit — how
 * far the price typically went, how often it reached +5 … +50 %, how deep it dipped), your target / stop-loss
 * against it, then every trigger (sortable, filterable — the summary sums up the filtered ones) with its chart.
 */
import { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CandlestickChart, Download } from 'lucide-react';
import type { EqExitReason, EqRiseResult, EqRiseSummaryRow, EqRiseTrigger } from '@/shared/equity';
import { riseSummary } from '@/shared/equity';
import { InfoTip, Tooltip } from '../../components/Tooltip';
import { Segmented } from '../../components/ui';
import { ColumnHead, FilterSummary, NoMatchRow, useTable, type Column, type Table } from '../../components/table/ColumnFilters';
import { downloadCsv, num, pct, pnlClass, shortDate } from '../format';
import { E } from '../help';
import { RiseChart } from './RiseChart';

const R = E.rise;
const th = 'px-2.5 py-2 font-medium whitespace-nowrap text-left uppercase tracking-wide';
const td = 'px-2.5 py-1.5 whitespace-nowrap align-middle tabular-nums';
const REASON: Record<EqExitReason, string> = { TARGET: 'Target', STOP_LOSS: 'Stop-loss', TRAILING_STOP: 'Trailing stop', PYRAMID_STOP: 'Pyramid stop', EXIT_RULE: 'Exit rule', TIME: 'Time exit', END: 'Still held' };

function summaryColumns(levels: number[]): Column<EqRiseSummaryRow>[] {
  return [
    { key: 'window', label: 'Window', help: R.window, type: 'text', value: (x) => x.label, noSort: true },
    { key: 'count', label: 'Measured', align: 'right', help: R.measured, type: 'number', value: (x) => x.count },
    { key: 'median', label: 'Median rise', align: 'right', help: R.medianRise, type: 'number', unit: '%', value: (x) => x.medianRisePct },
    { key: 'avg', label: 'Avg rise', align: 'right', help: R.avgRise, type: 'number', unit: '%', value: (x) => x.avgRisePct },
    ...levels.map((l, i): Column<EqRiseSummaryRow> => ({ key: `l${l}`, label: `≥ +${l}%`, align: 'right', help: { ...R.reached, title: `Reached +${l}%` }, type: 'number', unit: '%', value: (x) => (x.count ? x.reached[i]! : null) })),
    { key: 'fall', label: 'Median fall', align: 'right', help: R.fall, type: 'number', unit: '%', value: (x) => x.medianFallPct },
    { key: 'day', label: 'Peak day', align: 'right', help: R.peakDay, type: 'number', value: (x) => x.medianPeakDay },
    {
      key: 'ended',
      label: 'Ended up',
      align: 'right',
      help: R.ended,
      fields: [
        { key: 'ended', label: 'Ended up', type: 'number', unit: '%', value: (x) => x.endedUpPct },
        { key: 'end', label: 'Median end', type: 'number', unit: '%', signed: true, value: (x) => x.medianEndPct },
      ],
    },
  ];
}

function triggerColumns(r: EqRiseResult): Column<EqRiseTrigger>[] {
  const m1 = r.windows.findIndex((w) => w.key === '1m');
  return [
    {
      key: 'stock',
      label: 'Stock',
      fields: [
        { key: 'stock', label: 'Stock', type: 'text', value: (t) => t.symbol },
        { key: 'name', label: 'Name', type: 'text', value: (t) => t.name },
      ],
    },
    { key: 'signal', label: 'Triggered', help: R.signal, type: 'date', value: (t) => t.signalDate },
    { key: 'buy', label: 'Buy', align: 'right', help: R.buy, type: 'number', unit: '₹', value: (t) => t.entryPrice },
    ...r.windows.map((w, i): Column<EqRiseTrigger> => ({ key: `w${w.key}`, label: w.label, align: 'right', help: { ...R.move, title: `Rise within ${w.label}` }, type: 'number', unit: '%', value: (t) => t.moves[i]?.risePct ?? null })),
    ...(m1 >= 0 ? [{ key: 'fall', label: 'Fall 1M', align: 'right' as const, help: R.fall1m, type: 'number' as const, unit: '%', value: (t: EqRiseTrigger) => t.moves[m1]?.fallPct ?? null }] : []),
    { key: 'peak', label: 'Peak to exit', align: 'right', help: R.peak, type: 'number', unit: '%', value: (t) => t.trade?.peakPct ?? null },
    { key: 'result', label: 'Result', align: 'right', help: R.result, type: 'number', unit: '%', signed: true, value: (t) => t.trade?.resultPct ?? null },
    { key: 'closed', label: 'Sold by', help: R.closedBy, type: 'enum', value: (t) => (t.trade ? REASON[t.trade.exitReason] : 'Not bought'), order: [...Object.values(REASON), 'Not bought'] },
    { key: 'held', label: 'Held', align: 'right', help: R.held, type: 'number', unit: 'days', value: (t) => t.trade?.holdingDays ?? null },
    { key: 'fresh', label: 'Fresh', help: R.fresh, type: 'enum', value: (t) => (t.overlap ? 'Already held' : 'Fresh'), order: ['Fresh', 'Already held'] },
    { key: 'chart', label: '', help: R.chart },
  ];
}

const Heads = <T,>({ table }: { table: Table<T> }) => (
  <tr>
    {table.columns.map((c) => (
      <ColumnHead key={c.key} table={table} k={c.key} className={th} />
    ))}
  </tr>
);

/** "within 1W 3% · 2W 8% · … · until your exit 18%" */
function shares(r: EqRiseResult, rows: readonly EqRiseTrigger[], win: (m: NonNullable<EqRiseTrigger['moves'][number]>) => boolean, exit: (t: NonNullable<EqRiseTrigger['trade']>) => boolean): string {
  const parts = r.windows.map((w, i) => {
    const ms = rows.map((t) => t.moves[i]).filter((m): m is NonNullable<typeof m> => !!m);
    return ms.length ? `${w.label} ${num((ms.filter(win).length / ms.length) * 100, 0)}%` : null;
  });
  const tr = rows.map((t) => t.trade).filter((x): x is NonNullable<typeof x> => !!x);
  if (tr.length) parts.push(`until your exit ${num((tr.filter(exit).length / tr.length) * 100, 0)}%`);
  return parts.filter(Boolean).join(' · ');
}

export function RiseStudy({ r }: { r: EqRiseResult }) {
  const [which, setWhich] = useState<'all' | 'fresh'>('all');
  const base = useMemo(() => (which === 'all' ? r.triggers : r.triggers.filter((t) => !t.overlap)), [r.triggers, which]);
  const cols = useMemo(() => triggerColumns(r), [r]);
  const table = useTable(base, cols, { sort: { key: 'signal', desc: true } });
  const summary = useMemo(() => riseSummary(table.rows, r.windows, r.levels), [table.rows, r.windows, r.levels]);
  const sumCols = useMemo(() => summaryColumns(r.levels), [r.levels]);
  const sumT = useTable(summary, sumCols);
  const [open, setOpen] = useState<EqRiseTrigger | null>(null);
  const [shown, setShown] = useState(100);
  const chartRef = useRef<HTMLDivElement>(null);
  const x = r.definition.exit;
  const stocks = new Set(r.triggers.map((t) => t.symbol)).size;
  const fresh = r.triggers.filter((t) => !t.overlap).length;
  const byKey = new Map(summary.map((s) => [s.key, s]));
  const exitRow = byKey.get('exit');
  const show = (t: EqRiseTrigger) => {
    setOpen(t);
    requestAnimationFrame(() => chartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };
  const csv = () =>
    downloadCsv(
      `rise-after-trigger-${r.strategyName}`,
      ['Stock', 'Triggered', 'Bought', 'Buy price', ...r.windows.flatMap((w) => [`Rise ${w.label} %`, `Fall ${w.label} %`]), 'Peak to exit %', 'Result %', 'Sold by', 'Sold on', 'Held days', 'Fresh'],
      table.rows.map((t) => [t.symbol, t.signalDate, t.entryDate ?? '', t.entryPrice ?? '', ...t.moves.flatMap((m) => [m?.risePct ?? '', m?.fallPct ?? '']), t.trade?.peakPct ?? '', t.trade?.resultPct ?? '', t.trade ? REASON[t.trade.exitReason] : 'Not bought', t.trade?.exitDate ?? '', t.trade?.holdingDays ?? '', t.overlap ? 'Already held' : 'Fresh']),
    );

  return (
    <section className="card overflow-hidden">
      <div className="ui-panel-head flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">How far it rises after the trigger</h3>
        <InfoTip content={R.section} />
        <span className="text-xs text-slate-400">
          {r.strategyName} · {r.symbols.toLocaleString('en-IN')} stocks · {shortDate(r.from)} → {shortDate(r.to)} · {r.triggers.length.toLocaleString('en-IN')} triggers in {num(r.seconds, 1)} s
        </span>
        <div className="ml-auto">
          <Segmented
            label="Which triggers"
            value={which}
            onChange={setWhich}
            options={[
              { value: 'all', label: `Every trigger (${r.triggers.length.toLocaleString('en-IN')})`, help: R.count },
              { value: 'fresh', label: `Fresh buys only (${fresh.toLocaleString('en-IN')})`, help: R.count },
            ]}
          />
        </div>
      </div>
      <div className="ui-panel-body flex flex-col gap-3 px-4 pb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tooltip content={R.triggers} className="block">
            <div className="card p-3 text-xs">
              <p className="text-slate-500">Triggers</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-100">{table.rows.length.toLocaleString('en-IN')}</p>
              <p className="text-slate-500">
                in {stocks.toLocaleString('en-IN')} stocks · {fresh.toLocaleString('en-IN')} fresh
              </p>
            </div>
          </Tooltip>
          {(['1m', '3m'] as const).map((k) => {
            const s = byKey.get(k);
            return (
              <Tooltip key={k} content={R.best} className="block">
                <div className="card p-3 text-xs">
                  <p className="text-slate-500">Typical rise {s?.label.toLowerCase() ?? k}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-slate-100">{pct(s?.medianRisePct ?? null, 1)}</p>
                  <p className="tabular-nums text-slate-500">
                    {s?.count ? `≥ +10%: ${num(s.reached[r.levels.indexOf(10)] ?? null, 0)}% · fall ${pct(s.medianFallPct, 1)}` : 'not enough candles yet'}
                  </p>
                </div>
              </Tooltip>
            );
          })}
          <Tooltip content={R.peak} className="block">
            <div className="card p-3 text-xs">
              <p className="text-slate-500">Until your exit</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-100">{pct(exitRow?.medianRisePct ?? null, 1)} peak</p>
              <p className="tabular-nums text-slate-500">
                median result <span className={pnlClass(exitRow?.medianEndPct)}>{pct(exitRow?.medianEndPct ?? null, 1)}</span> · {num(exitRow?.endedUpPct ?? null, 0)}% won
              </p>
            </div>
          </Tooltip>
        </div>

        <div>
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            Summary <InfoTip content={R.summary} />
            {table.active > 0 && <span className="text-[11px] font-normal text-slate-500">· of the {table.rows.length.toLocaleString('en-IN')} triggers filtered below</span>}
          </div>
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-ink-850 text-[10px] text-slate-500">
                <Heads table={sumT} />
              </thead>
              <tbody className="divide-y divide-ink-700/50">
                {sumT.rows.map((s) => (
                  <tr key={s.key} className={clsx(s.key === 'exit' && 'bg-accent/5')}>
                    <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{s.label}</td>
                    <td className={clsx(td, 'text-right text-slate-400')}>{s.count.toLocaleString('en-IN')}</td>
                    <td className={clsx(td, 'text-right font-semibold text-slate-100')}>{pct(s.medianRisePct, 1)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{pct(s.avgRisePct, 1)}</td>
                    {r.levels.map((l, i) => (
                      <td key={l} className={clsx(td, 'text-right', s.count ? 'text-slate-200' : 'text-slate-600')}>
                        {s.count ? `${num(s.reached[i]!, 0)}%` : '—'}
                      </td>
                    ))}
                    <td className={clsx(td, 'text-right', s.medianFallPct ? 'text-bear' : 'text-slate-500')}>{pct(s.medianFallPct, 1)}</td>
                    <td className={clsx(td, 'text-right text-slate-400')}>{s.medianPeakDay === null ? '—' : `day ${num(s.medianPeakDay, 0)}`}</td>
                    <td className={clsx(td, 'text-right')}>
                      <div className="text-slate-300">{s.endedUpPct === null ? '—' : `${num(s.endedUpPct, 0)}%`}</div>
                      <div className={clsx('text-[10px]', pnlClass(s.medianEndPct))}>{pct(s.medianEndPct, 1)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(x.targetPct !== null || x.stopLossPct !== null) && (
            <Tooltip content={{ ...R.yourTarget, note: 'Within a window: touched at any time in it — even if the stop-loss came first. Until your exit: what actually closed the trade first.' }}>
              <div className="mt-2 flex cursor-help flex-col gap-0.5 text-[11px] text-slate-400">
                {x.targetPct !== null && (
                  <p>
                    <span className="font-semibold text-slate-200">Your target +{x.targetPct}%</span> touched within {shares(r, table.rows, (m) => m.risePct >= x.targetPct!, (t) => t.peakPct >= x.targetPct!)}
                  </p>
                )}
                {x.stopLossPct !== null && (
                  <p>
                    <span className="font-semibold text-slate-200">Your stop −{x.stopLossPct}%</span> touched within {shares(r, table.rows, (m) => m.fallPct <= -x.stopLossPct!, (t) => t.exitReason === 'STOP_LOSS')}
                  </p>
                )}
              </div>
            </Tooltip>
          )}
        </div>

        <div ref={chartRef}>{open && <RiseChart key={`${open.symbol}-${open.signalDate}`} r={r} t={open} onClose={() => setOpen(null)} />}</div>

        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-300">
            Every trigger <InfoTip content={R.triggers} />
            <span className="text-[11px] font-normal text-slate-500">· click a row for its chart</span>
            <Tooltip content={{ title: 'Download CSV', body: 'Every trigger in the list (filters applied): the buy, the rise and fall in each window, and the trade until your exit.' }} className="ml-auto">
              <button type="button" className="btn-ghost py-1 text-[11px]" onClick={csv}>
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </Tooltip>
          </div>
          <div className="-mx-4 overflow-x-auto">
            <FilterSummary table={table} noun="triggers" />
            <table className="w-full text-xs">
              <thead className="bg-ink-850 text-[10px] text-slate-500">
                <Heads table={table} />
              </thead>
              <tbody className="divide-y divide-ink-700/50">
                <NoMatchRow table={table} colSpan={cols.length} />
                {table.rows.slice(0, shown).map((t) => {
                  const on = open?.symbol === t.symbol && open.signalDate === t.signalDate;
                  return (
                    <tr key={`${t.symbol}-${t.signalDate}`} className={clsx('cursor-pointer hover:bg-ink-800/60', on && 'bg-accent/10')} onClick={() => show(t)}>
                      <td className={clsx(td, 'font-sans')}>
                        <span className="font-medium text-slate-200">{t.symbol}</span>
                        <span className="ml-1.5 text-[10px] text-slate-500">{t.name.length > 22 ? `${t.name.slice(0, 21)}…` : t.name}</span>
                      </td>
                      <td className={clsx(td, 'text-slate-300')}>{shortDate(t.signalDate)}</td>
                      <td className={clsx(td, 'text-right text-slate-300')}>{t.entryPrice === null ? '—' : num(t.entryPrice)}</td>
                      {t.moves.map((m, i) => (
                        <td key={i} className={clsx(td, 'text-right', m ? pnlClass(m.risePct) : 'text-slate-600')}>
                          {m ? pct(m.risePct, 1) : '—'}
                        </td>
                      ))}
                      {cols.some((c) => c.key === 'fall') && (
                        <td className={clsx(td, 'text-right text-slate-400')}>{pct(t.moves[r.windows.findIndex((w) => w.key === '1m')]?.fallPct ?? null, 1)}</td>
                      )}
                      <td className={clsx(td, 'text-right', t.trade ? pnlClass(t.trade.peakPct) : 'text-slate-600')}>{t.trade ? pct(t.trade.peakPct, 1) : '—'}</td>
                      <td className={clsx(td, 'text-right font-semibold', t.trade ? pnlClass(t.trade.resultPct) : 'text-slate-600')}>{t.trade ? pct(t.trade.resultPct, 1) : '—'}</td>
                      <td className={clsx(td, 'text-slate-400')}>{t.trade ? REASON[t.trade.exitReason] : 'Not bought'}</td>
                      <td className={clsx(td, 'text-right text-slate-400')}>{t.trade ? `${t.trade.holdingDays} d` : '—'}</td>
                      <td className={clsx(td, t.overlap ? 'text-slate-500' : 'text-slate-300')}>{t.overlap ? 'Already held' : 'Fresh'}</td>
                      <td className={td}>
                        <Tooltip content={R.chart}>
                          <button
                            type="button"
                            aria-label={`Chart of ${t.symbol} triggered ${t.signalDate}`}
                            className={clsx('rounded p-1 hover:bg-ink-700', on ? 'text-accent-soft' : 'text-slate-500 hover:text-slate-200')}
                            onClick={(e) => {
                              e.stopPropagation();
                              show(t);
                            }}
                          >
                            <CandlestickChart className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {table.rows.length > shown && (
            <div className="mt-2 flex justify-center">
              <Tooltip content={{ title: 'Show more', body: 'Show the next 200 triggers.' }}>
                <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setShown(shown + 200)}>
                  Show more ({(table.rows.length - shown).toLocaleString('en-IN')} left)
                </button>
              </Tooltip>
            </div>
          )}
        </div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-slate-500">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
