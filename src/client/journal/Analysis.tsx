'use client';

/**
 * Analysis: which strategy / account / setup / stock / sector / month / holding time makes the money, the R spread, how
 * the plan was kept — the history as heatmaps (month, day, weekday, % spread) and each trade against its index.
 */
import { useMemo, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { closedIn, discipline, groupRows, HOLD_BUCKETS, rDistribution, stats, type JrGroupBy, type JrGroupRow } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip, type TooltipContent } from '../components/Tooltip';
import { Segmented } from '../components/ui';
import { downloadCsv, num, pct, pnlClass } from '../equity/format';
import { inr } from './hide';
import { J } from './help';
import { CsvButton, Heads, Pnl, rText, rr, td } from './parts';
import { Heatmaps } from './Heatmaps';
import { VsIndex } from './VsIndex';
import type { JournalData } from './useJournal';

const monthLabel = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : m);

function columns(by: JrGroupBy, label: string): Column<JrGroupRow>[] {
  return [
    { key: 'key', label, help: J.analysis.by, type: 'text', value: (r) => r.key, ...(by === 'hold' ? { order: HOLD_BUCKETS } : {}) },
    { key: 'trades', label: 'Closed', align: 'right', help: J.stat.winRate, type: 'number', value: (r) => r.stats.trades },
    { key: 'win', label: 'Win rate', align: 'right', help: J.stat.winRate, type: 'number', unit: '%', value: (r) => r.stats.winRate },
    { key: 'booked', label: 'Booked', align: 'right', help: J.stat.booked, type: 'number', unit: '₹', signed: true, value: (r) => r.booked },
    { key: 'avgWin', label: 'Avg win', align: 'right', help: J.stat.payoff, type: 'number', unit: '₹', value: (r) => r.stats.avgWin },
    { key: 'avgLoss', label: 'Avg loss', align: 'right', help: J.stat.payoff, type: 'number', unit: '₹', value: (r) => r.stats.avgLoss },
    { key: 'pf', label: 'Profit factor', align: 'right', help: J.stat.profitFactor, type: 'number', value: (r) => r.stats.profitFactor },
    { key: 'exp', label: 'Per trade', align: 'right', help: J.stat.expectancy, type: 'number', unit: '₹', signed: true, value: (r) => r.stats.expectancy },
    { key: 'r', label: 'Avg R', align: 'right', help: J.stat.avgR, type: 'number', signed: true, value: (r) => r.stats.avgR },
    { key: 'days', label: 'Avg days', align: 'right', help: J.col.days, type: 'number', value: (r) => r.stats.avgDays },
    { key: 'open', label: 'Open', align: 'right', help: J.stat.positions, type: 'number', value: (r) => r.open },
    { key: 'invested', label: 'In trades', align: 'right', help: J.stat.invested, type: 'number', unit: '₹', value: (r) => r.invested },
    { key: 'unrealized', label: 'Open P&L', align: 'right', help: J.stat.open, type: 'number', unit: '₹', signed: true, value: (r) => r.unrealized },
    { key: 'total', label: 'Total', align: 'right', help: J.stat.total, type: 'number', unit: '₹', signed: true, value: (r) => r.total },
    ...(by === 'account' ? [{ key: 'ret', label: 'Return', align: 'right' as const, help: J.stat.total, type: 'number' as const, unit: '%', signed: true, value: (r: JrGroupRow) => r.returnPct }] : []),
  ];
}

function Card({ label, value, sub, help, tone }: { label: string; value: ReactNode; sub?: ReactNode; help: TooltipContent; tone?: 'warn' | 'bull' | 'bear' }) {
  return (
    <div className="rounded-lg border border-ink-700/60 bg-ink-950/30 p-3">
      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label} <InfoTip content={help} />
      </div>
      <div className={clsx('mt-1 text-lg font-semibold tabular-nums', tone === 'warn' ? 'text-warn' : tone === 'bull' ? 'text-bull' : tone === 'bear' ? 'text-bear' : 'text-slate-100')}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

export function Analysis({ d }: { d: JournalData }) {
  const fields = d.settings?.fields ?? [];
  const options: Array<{ value: JrGroupBy; label: string }> = [
    { value: 'strategy', label: 'Strategy' },
    { value: 'account', label: 'Account' },
    { value: 'tag', label: 'Setup' },
    { value: 'symbol', label: 'Stock' },
    { value: 'sector', label: 'Sector' },
    { value: 'month', label: 'Month' },
    { value: 'hold', label: 'Holding time' },
    ...fields.map((f) => ({ value: `field:${f.name}` as JrGroupBy, label: f.name })),
  ];
  const [by, setBy] = useState<JrGroupBy>('strategy');
  const label = options.find((o) => o.value === by)?.label ?? 'Group';
  const rows = useMemo(() => groupRows(d.shown, by, d.view, d.capitals), [d.shown, by, d.view, d.capitals]);
  const cols = useMemo(() => columns(by, label), [by, label]);
  const table = useTable(rows, cols, { sort: by === 'month' ? { key: 'key', desc: true } : { key: 'total', desc: true } });

  const closed = useMemo(() => closedIn(d.shown, d.view), [d.shown, d.view]);
  const s = useMemo(() => stats(closed), [closed]);
  const spread = useMemo(() => rDistribution(closed), [closed]);
  const plan = useMemo(() => discipline(closed), [closed]);
  const maxCount = Math.max(1, ...spread.map((b) => b.count));
  const share = (n: number, of: number) => (of ? `${num((n / of) * 100, 0)}%` : '—');

  const csv = () =>
    downloadCsv(
      `journal-by-${label.toLowerCase().replace(/\s+/g, '-')}.csv`,
      [label, 'Closed', 'Win rate %', 'Booked', 'Avg win', 'Avg loss', 'Profit factor', 'Per trade', 'Avg R', 'Avg days', 'Open', 'In trades', 'Open P&L', 'Total', ...(by === 'account' ? ['Return %'] : [])],
      table.rows.map((r) => [r.key, r.stats.trades, r.stats.winRate ?? '', r.booked, r.stats.avgWin ?? '', r.stats.avgLoss ?? '', r.stats.profitFactor ?? '', r.stats.expectancy ?? '', r.stats.avgR ?? '', r.stats.avgDays ?? '', r.open, r.invested, r.unrealized, r.total, ...(by === 'account' ? [r.returnPct ?? ''] : [])]),
    );

  return (
    <div className="flex flex-col gap-4">
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">By {label.toLowerCase()}</h3>
          <InfoTip content={J.analysis.table} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Segmented label="Group by" value={by} onChange={setBy} options={options.map((o) => ({ value: o.value, label: o.label, help: { ...J.analysis.by, title: `By ${o.label.toLowerCase()}` } }))} />
            <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'This breakdown (filters applied).' }} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <FilterSummary table={table} noun="groups" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={table} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.map((r) => (
                <tr key={r.key} className="hover:bg-ink-800/40">
                  <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{by === 'month' ? monthLabel(r.key) : r.key}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.stats.trades}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.stats.winRate === null ? '—' : `${num(r.stats.winRate, 0)}%`}</td>
                  <td className={clsx(td, 'text-right font-semibold')}>
                    <Pnl v={r.booked} />
                  </td>
                  <td className={clsx(td, 'text-right text-bull')}>{r.stats.avgWin === null ? '—' : inr(r.stats.avgWin, 0)}</td>
                  <td className={clsx(td, 'text-right text-bear')}>{r.stats.avgLoss === null ? '—' : inr(-r.stats.avgLoss, 0)}</td>
                  <td className={clsx(td, 'text-right', r.stats.profitFactor === null ? 'text-slate-500' : r.stats.profitFactor >= 1 ? 'text-bull' : 'text-bear')}>{r.stats.profitFactor === null ? (r.stats.wins ? '∞' : '—') : num(r.stats.profitFactor, 2)}</td>
                  <td className={clsx(td, 'text-right')}>
                    <Pnl v={r.stats.expectancy} />
                  </td>
                  <td className={clsx(td, 'text-right', pnlClass(r.stats.avgR))}>{rText(r.stats.avgR)}</td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{num(r.stats.avgDays, 0)}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.open || '—'}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>
                    {r.invested ? inr(r.invested, 0) : '—'}
                    {r.exposurePct ? <span className="ml-1 text-[10px] text-slate-500">{num(r.exposurePct, 0)}%</span> : null}
                  </td>
                  <td className={clsx(td, 'text-right')}>{r.open ? <Pnl v={r.unrealized} /> : '—'}</td>
                  <td className={clsx(td, 'text-right font-semibold')}>
                    <Pnl v={r.total} />
                  </td>
                  {by === 'account' && <td className={clsx(td, 'text-right font-semibold', pnlClass(r.returnPct))}>{pct(r.returnPct, 2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <div className="mb-3 flex items-center gap-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">R spread</h3>
            <InfoTip content={J.analysis.rSpread} />
            <span className="text-[11px] text-slate-500">
              {s.rTrades} of {s.trades} closed trades had a stop-loss
            </span>
          </div>
          <ul className="flex flex-col gap-1.5 text-xs">
            {spread.map((b) => (
              <li key={b.label} className="flex items-center gap-2">
                <span className="w-24 text-slate-300">{b.label}</span>
                <div className="h-3 flex-1 overflow-hidden rounded bg-ink-800">
                  <div className={clsx('h-full rounded', b.label.startsWith('−') ? 'bg-bear/70' : 'bg-bull/70')} style={{ width: `${(b.count / maxCount) * 100}%` }} />
                </div>
                <span className="w-10 text-right tabular-nums text-slate-200">{b.count}</span>
                <span className="w-24 text-right tabular-nums">
                  <Pnl v={b.count ? b.pnl : null} />
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-4">
          <div className="mb-3 flex items-center gap-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">Plan kept?</h3>
            <InfoTip content={J.analysis.discipline} />
            <span className="text-[11px] text-slate-500">{plan.trades} closed trades in the period</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Card label="With a stop-loss" value={share(plan.withStop, plan.trades)} sub={`${plan.withStop} of ${plan.trades}`} help={J.analysis.withStop} tone={plan.trades && plan.withStop < plan.trades ? 'warn' : undefined} />
            <Card label="With a target" value={share(plan.withTarget, plan.trades)} sub={`${plan.withTarget} of ${plan.trades}`} help={J.analysis.withTarget} />
            <Card label="Losses beyond the stop" value={plan.bigLosses} sub={plan.bigLosses ? `${inr(plan.beyondStop, 0)} lost beyond 1R` : 'none'} help={J.analysis.bigLosses} tone={plan.bigLosses ? 'bear' : undefined} />
            <Card label="Winners at target" value={plan.winnersWithTarget ? share(plan.reachedTarget, plan.winnersWithTarget) : '—'} sub={plan.winnersWithTarget ? `${plan.reachedTarget} of ${plan.winnersWithTarget} winners with a target` : 'no winner had a target'} help={J.analysis.reachedTarget} />
            <Card
              label="Planned vs done"
              value={rr(plan.plannedRR)}
              sub={
                <>
                  winners <span className="text-bull">{rText(plan.avgRWin)}</span> · losers <span className="text-bear">{rText(plan.avgRLoss)}</span>
                </>
              }
              help={J.analysis.plannedVsDone}
            />
            <Card
              label="Holding time"
              value={`${num(s.avgDaysWin, 0)} / ${num(s.avgDaysLoss, 0)} d`}
              sub={plan.heldLosersLonger === null ? 'winners / losers' : plan.heldLosersLonger ? 'losers held longer than winners' : 'winners held longer — good'}
              help={J.analysis.holding}
              tone={plan.heldLosersLonger ? 'warn' : undefined}
            />
          </div>
          <Tooltip content={J.analysis.streaks} className="mt-3 block">
            <p className="text-[11px] text-slate-400">
              Streaks: <span className="text-bull">{s.maxWinStreak} wins</span> and <span className="text-bear">{s.maxLossStreak} losses</span> in a row · best <Pnl v={s.best} /> · worst <Pnl v={s.worst} /> · average win : loss{' '}
              {s.payoff === null ? '—' : `${num(s.payoff, 2)} : 1`}
            </p>
          </Tooltip>
        </section>
      </div>

      <Heatmaps d={d} />
      <VsIndex d={d} />
    </div>
  );
}
