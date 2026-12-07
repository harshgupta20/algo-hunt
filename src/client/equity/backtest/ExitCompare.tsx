'use client';

/**
 * The exit comparison on one page: the backtest's strategy, stocks, period and money with each way of closing a
 * trade (a trailing stop of 5–30 %, a moving average, RSI breaking a level, Supertrend, a recent low), with or without
 * the strategy's target. Sort and filter any column; "Backtest it" runs a row as a full backtest (into the history),
 * "Use this exit" puts its exit in the strategy, ready to save — the alerts' paper trades follow the saved strategy.
 */
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Check, FlaskConical } from 'lucide-react';
import type { EqExitReason, EqExitResult, EqExitRow } from '@/shared/equity';
import { EQ_EXIT_GROUPS } from '@/shared/equity';
import { InfoTip, Tooltip } from '../../components/Tooltip';
import { ColumnHead, FilterSummary, NoMatchRow, useTable, type Column, type Table } from '../../components/table/ColumnFilters';
import { Badge, Segmented } from '../../components/ui';
import { num, pct, pnlClass, shortDate, signedInr } from '../format';
import { E } from '../help';
import { compactInr } from './charts';

const th = 'px-2.5 py-2 font-medium whitespace-nowrap text-left uppercase tracking-wide';
const td = 'px-2.5 py-2 whitespace-nowrap align-middle tabular-nums';

const CLOSED: Array<[EqExitReason, string]> = [
  ['TRAILING_STOP', 'trailing'],
  ['EXIT_RULE', 'exit rule'],
  ['TARGET', 'target'],
  ['STOP_LOSS', 'stop-loss'],
  ['PYRAMID_STOP', 'pyramid stop'],
  ['TIME', 'time'],
  ['END', 'still held'],
];
const closedText = (r: EqExitRow) =>
  CLOSED.filter(([k]) => r.closedBy[k])
    .map(([k, l]) => `${r.closedBy[k]} ${l}`)
    .join(' · ') || '—';
const worstYear = (r: EqExitRow) => (r.yearly.length ? Math.min(...r.yearly.map((y) => y.returnPct)) : null);
const GROUP_ORDER = Object.values(EQ_EXIT_GROUPS).map((g) => g.label);

function columns(years: string[]): Column<EqExitRow>[] {
  return [
    {
      key: 'exit',
      label: 'Exit',
      help: E.exits.exit,
      fields: [
        { key: 'exit', label: 'Exit', type: 'text', value: (r) => r.label },
        { key: 'family', label: 'Kind', type: 'enum', value: (r) => EQ_EXIT_GROUPS[r.group].label, order: GROUP_ORDER },
      ],
    },
    { key: 'return', label: 'Return', align: 'right', help: E.exits.returnPct, type: 'number', unit: '%', signed: true, value: (r) => r.returnPct },
    { key: 'cagr', label: 'CAGR', align: 'right', help: E.backtest.cagr, type: 'number', unit: '%', signed: true, value: (r) => r.cagrPct },
    { key: 'dd', label: 'Max DD', align: 'right', help: E.exits.drawdown, type: 'number', unit: '%', value: (r) => r.maxDrawdownPct },
    {
      key: 'net',
      label: 'Net P&L',
      align: 'right',
      help: E.exits.net,
      fields: [
        { key: 'net', label: 'Net P&L', type: 'number', unit: '₹', signed: true, value: (r) => r.netPnl },
        { key: 'invested', label: 'Most in trades', type: 'number', unit: '₹', value: (r) => r.investedMost },
      ],
    },
    { key: 'trades', label: 'Trades', align: 'right', help: E.backtest.trades, type: 'number', value: (r) => r.trades },
    { key: 'win', label: 'Win rate', align: 'right', help: E.backtest.winRate, type: 'number', unit: '%', value: (r) => r.winRate },
    { key: 'pf', label: 'PF', align: 'right', help: E.backtest.profitFactor, type: 'number', value: (r) => r.profitFactor },
    {
      key: 'avg',
      label: 'Avg trade',
      align: 'right',
      help: E.exits.avgTrade,
      fields: [
        { key: 'avg', label: 'Avg trade', type: 'number', unit: '%', signed: true, value: (r) => r.avgTradePct },
        { key: 'avgWin', label: 'Avg win', type: 'number', unit: '%', signed: true, value: (r) => r.avgWinPct },
        { key: 'avgLoss', label: 'Avg loss', type: 'number', unit: '%', signed: true, value: (r) => r.avgLossPct },
      ],
    },
    { key: 'held', label: 'Held', align: 'right', help: E.backtest.holding, type: 'number', unit: 'days', value: (r) => r.avgHoldingDays },
    ...years.map(
      (y): Column<EqExitRow> => ({ key: `y${y}`, label: y, align: 'right', help: { ...E.exits.year, title: y }, type: 'number', unit: '%', signed: true, value: (r) => r.yearly.find((x) => x.year === y)?.returnPct ?? null }),
    ),
    { key: 'worst', label: 'Worst year', align: 'right', help: E.exits.worstYear, type: 'number', unit: '%', signed: true, value: worstYear },
    { key: 'closed', label: 'How trades closed', help: E.exits.closedBy, type: 'text', value: closedText, noSort: true },
    { key: 'actions', label: '', help: E.exits.actions },
  ];
}

const Heads = ({ table }: { table: Table<EqExitRow> }) => (
  <tr>
    {table.columns.map((c) => (
      <ColumnHead key={c.key} table={table} k={c.key} className={th} />
    ))}
  </tr>
);

export function ExitCompare({ r, onBacktest, onUse, starting }: { r: EqExitResult; onBacktest: (row: EqExitRow) => void; onUse: (row: EqExitRow) => void; starting: boolean }) {
  const target = r.definition.exit.targetPct;
  const [withTarget, setWithTarget] = useState<'yes' | 'no'>(target !== null ? 'yes' : 'no');
  const rows = useMemo(() => r.rows.filter((x) => x.target === (withTarget === 'yes')), [r.rows, withTarget]);
  const years = useMemo(() => [...new Set(r.rows.flatMap((x) => x.yearly.map((y) => y.year)))].sort(), [r.rows]);
  const cols = useMemo(() => columns(years), [years]);
  const table = useTable(rows, cols, { sort: { key: 'return', desc: true } });
  const traded = rows.filter((x) => x.trades > 0 && x.returnPct !== null);
  const best = traded.reduce<EqExitRow | null>((a, x) => (!a || x.returnPct! > a.returnPct! ? x : a), null);
  const steadiest = traded.reduce<EqExitRow | null>((a, x) => (!a || (worstYear(x) ?? -Infinity) > (worstYear(a) ?? -Infinity) ? x : a), null);
  const yours = rows.find((x) => x.key === 'yours');
  const sl = r.definition.exit.stopLossPct;

  return (
    <section className="card overflow-hidden">
      <div className="ui-panel-head flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Compare exits</h3>
        <InfoTip content={E.exits.section} />
        <span className="text-xs text-slate-400">
          {r.strategyName} · {r.symbols.toLocaleString('en-IN')} stocks · {shortDate(r.from)} → {shortDate(r.to)} · {r.rows.length} backtests in {num(r.seconds, 1)} s
        </span>
        {target !== null && (
          <div className="ml-auto">
            <Segmented
              label="Target"
              value={withTarget}
              onChange={setWithTarget}
              options={[
                { value: 'yes', label: `With your target +${target}%`, help: E.exits.withTarget },
                { value: 'no', label: 'No target', help: E.exits.noTarget },
              ]}
            />
          </div>
        )}
      </div>
      <div className="ui-panel-body flex flex-col gap-3 px-4 pb-4">
        <p className="text-[11px] text-slate-500">
          Same entry, stocks, period and money per buy on every row{sl !== null ? `, with your stop-loss −${sl}%` : ''} — only how a winner is closed changes. {r.capital === null ? 'Each row’s % is on the most money that exit had in trades at once.' : `Each row’s % is on the starting capital.`}
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {best && (
            <Tooltip content={E.exits.best} className="block">
              <div className="card p-3 text-xs">
                <p className="text-slate-500">Best return</p>
                <p className="mt-1 font-semibold text-slate-100">{best.label}</p>
                <p className="tabular-nums">
                  <span className={pnlClass(best.returnPct)}>{pct(best.returnPct)}</span> <span className="text-slate-500">· CAGR {pct(best.cagrPct)} · DD {pct(best.maxDrawdownPct)}</span>
                </p>
              </div>
            </Tooltip>
          )}
          {steadiest && (
            <Tooltip content={E.exits.steadiest} className="block">
              <div className="card p-3 text-xs">
                <p className="text-slate-500">Steadiest (best worst year)</p>
                <p className="mt-1 font-semibold text-slate-100">{steadiest.label}</p>
                <p className="tabular-nums">
                  <span className={pnlClass(steadiest.returnPct)}>{pct(steadiest.returnPct)}</span> <span className="text-slate-500">· worst year {pct(worstYear(steadiest))}</span>
                </p>
              </div>
            </Tooltip>
          )}
          <Tooltip content={E.exits.yours} className="block">
            <div className="card p-3 text-xs">
              <p className="text-slate-500">Yours now · NIFTY 50</p>
              <p className="mt-1 font-semibold text-slate-100">{yours?.label.replace(/^Yours: /, '') ?? '—'}</p>
              <p className="tabular-nums">
                <span className={pnlClass(yours?.returnPct)}>{pct(yours?.returnPct)}</span>
                <span className="text-slate-500"> · NIFTY 50 {r.benchmark ? pct(r.benchmark.returnPct) : '—'}</span>
              </p>
            </div>
          </Tooltip>
        </div>
        <div className="-mx-4 overflow-x-auto">
          <FilterSummary table={table} noun="exits" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={table} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.map((x) => (
                <tr key={`${x.key}-${x.target}`} className={clsx(x.key === 'yours' && 'bg-accent/5')}>
                  <td className={clsx(td, 'font-sans')}>
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-slate-200">{x.label.replace(/^Yours: /, '')}</span>
                      {x.key === 'yours' && (
                        <Tooltip content={E.exits.yours}>
                          <Badge tone="accent">yours</Badge>
                        </Tooltip>
                      )}
                      {best && x === best && (
                        <Tooltip content={E.exits.best}>
                          <Badge tone="accent">best return</Badge>
                        </Tooltip>
                      )}
                      {steadiest && x === steadiest && x !== best && (
                        <Tooltip content={E.exits.steadiest}>
                          <Badge>steadiest</Badge>
                        </Tooltip>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500">{EQ_EXIT_GROUPS[x.group].label}</div>
                  </td>
                  <td className={clsx(td, 'text-right font-semibold', pnlClass(x.returnPct))}>{pct(x.returnPct)}</td>
                  <td className={clsx(td, 'text-right', pnlClass(x.cagrPct))}>{pct(x.cagrPct)}</td>
                  <td className={clsx(td, 'text-right', x.maxDrawdownPct ? 'text-bear' : 'text-slate-500')}>{pct(x.maxDrawdownPct)}</td>
                  <td className={clsx(td, 'text-right')}>
                    <div className={pnlClass(x.netPnl)}>{signedInr(x.netPnl)}</div>
                    {x.investedMost !== null && <div className="text-[10px] text-slate-500">on {compactInr(x.investedMost)}</div>}
                  </td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{x.trades.toLocaleString('en-IN')}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{num(x.winRate, 1)}%</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{x.profitFactor === null ? '∞' : num(x.profitFactor)}</td>
                  <td className={clsx(td, 'text-right')}>
                    <div className={pnlClass(x.avgTradePct)}>{pct(x.avgTradePct, 2)}</div>
                    <div className="text-[10px] text-slate-500">
                      {pct(x.avgWinPct)} / {pct(x.avgLossPct)}
                    </div>
                  </td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{num(x.avgHoldingDays, 0)} d</td>
                  {years.map((y) => {
                    const v = x.yearly.find((q) => q.year === y)?.returnPct ?? null;
                    return (
                      <td key={y} className={clsx(td, 'text-right', pnlClass(v))}>
                        {pct(v)}
                      </td>
                    );
                  })}
                  <td className={clsx(td, 'text-right', pnlClass(worstYear(x)))}>{pct(worstYear(x))}</td>
                  <td className={clsx(td, 'text-[11px] text-slate-400')}>{closedText(x)}</td>
                  <td className={td}>
                    <div className="flex gap-1.5">
                      <Tooltip content={E.exits.backtestIt}>
                        <button type="button" className="btn-ghost px-2 py-1 text-[11px]" disabled={starting} onClick={() => onBacktest(x)}>
                          <FlaskConical className="w-3.5 h-3.5" /> Backtest
                        </button>
                      </Tooltip>
                      <Tooltip content={x.key === 'yours' && x.target === (target !== null) ? { ...E.exits.use, note: 'This is your exit as saved.' } : E.exits.use}>
                        <button type="button" className="btn-ghost px-2 py-1 text-[11px]" disabled={x.key === 'yours' && x.target === (target !== null)} onClick={() => onUse(x)}>
                          <Check className="w-3.5 h-3.5" /> Use
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
