'use client';

/**
 * Analysis → each trade next to its index over the same days (bought → sold, or → the last close while open):
 * did picking the stock beat holding the index? Its size index, its sector index, Nifty 50 or Nifty 500. The index
 * closes come from the server (stored on this computer, else Kite).
 */
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { closedIn, vsIndex, vsIndexSummary, type JrBenchKind, type JrVsIndex } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip, type TooltipContent } from '../components/Tooltip';
import { Segmented } from '../components/ui';
import { downloadCsv, num, pct, pnlClass, shortDate } from '../equity/format';
import { jrApi } from './api';
import { J } from './help';
import { inr } from './hide';
import { CsvButton, Heads, Pnl, td } from './parts';
import type { JournalData } from './useJournal';

interface Row extends JrVsIndex {
  symbol: string;
  account: string;
  open: boolean;
  openDate: string;
  closeDate: string | null;
  days: number;
  extra: number | null;
}

const pp = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)} pts`);

const COLS: Column<Row>[] = [
  { key: 'symbol', label: 'Stock', help: J.col.stock, type: 'text', value: (r) => r.symbol },
  { key: 'account', label: 'Account', help: J.col.account, type: 'text', value: (r) => r.account },
  { key: 'openDate', label: 'Bought', help: J.col.bought, type: 'date', value: (r) => r.openDate },
  { key: 'closeDate', label: 'Sold', help: J.col.sold, type: 'date', value: (r) => r.closeDate },
  { key: 'days', label: 'Days', align: 'right', help: J.col.days, type: 'number', value: (r) => r.days },
  { key: 'index', label: 'Index', help: J.bench.kind, type: 'text', value: (r) => r.indexName ?? '—' },
  { key: 'tradePct', label: 'Trade %', align: 'right', help: J.bench.tradePct, type: 'number', unit: '%', signed: true, value: (r) => r.tradePct },
  { key: 'indexPct', label: 'Index %', align: 'right', help: J.bench.indexPct, type: 'number', unit: '%', signed: true, value: (r) => r.indexPct },
  { key: 'beatBy', label: 'Beat by', align: 'right', help: J.bench.beatBy, type: 'number', signed: true, value: (r) => r.beatBy },
  { key: 'putIn', label: 'Put in', align: 'right', help: J.net.putIn, type: 'number', unit: '₹', value: (r) => r.putIn },
  { key: 'pnl', label: 'P&L', align: 'right', help: J.stat.total, type: 'number', unit: '₹', signed: true, value: (r) => r.pnl },
  { key: 'indexPnl', label: 'Same money in index', align: 'right', help: J.bench.indexPnl, type: 'number', unit: '₹', signed: true, value: (r) => r.indexPnl },
  { key: 'extra', label: 'Extra', align: 'right', help: J.bench.extraCol, type: 'number', unit: '₹', signed: true, value: (r) => r.extra },
];

interface IndexRow {
  index: string;
  trades: number;
  beat: number;
  tradePct: number | null;
  indexPct: number | null;
  extra: number;
}
const INDEX_COLS: Column<IndexRow>[] = [
  { key: 'index', label: 'Index', help: J.bench.kind, type: 'text', value: (r) => r.index },
  { key: 'trades', label: 'Trades', align: 'right', help: J.bench.section, type: 'number', value: (r) => r.trades },
  { key: 'beat', label: 'Beat it', align: 'right', help: J.bench.beat, type: 'number', value: (r) => r.beat },
  { key: 'tradePct', label: 'Your %', align: 'right', help: J.bench.yours, type: 'number', unit: '%', signed: true, value: (r) => r.tradePct },
  { key: 'indexPct', label: 'Index %', align: 'right', help: J.bench.yours, type: 'number', unit: '%', signed: true, value: (r) => r.indexPct },
  { key: 'extra', label: 'Extra', align: 'right', help: J.bench.extra, type: 'number', unit: '₹', signed: true, value: (r) => r.extra },
];

function Card({ label, value, sub, help, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; help: TooltipContent; tone?: 'bull' | 'bear' }) {
  return (
    <div className="rounded-lg border border-ink-700/60 bg-ink-950/30 p-3">
      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label} <InfoTip content={help} />
      </div>
      <div className={clsx('mt-1 text-lg font-semibold tabular-nums', tone === 'bull' ? 'text-bull' : tone === 'bear' ? 'text-bear' : 'text-slate-100')}>{value}</div>
      {sub && <div className="text-[11px] tabular-nums text-slate-500">{sub}</div>}
    </div>
  );
}

export function VsIndex({ d }: { d: JournalData }) {
  // Trades closed in the period and the ones still open; listed longs only (an index means nothing for the rest)
  const trades = useMemo(() => [...closedIn(d.shown, d.view), ...d.shown.filter((p) => p.open)].filter((p) => p.listed && p.direction === 'LONG'), [d.shown, d.view]);
  const symbols = useMemo(() => [...new Set(trades.map((t) => t.symbol))].sort(), [trades]);
  const from = useMemo(() => trades.reduce((m, t) => (t.openDate < m ? t.openDate : m), d.today), [trades, d.today]);
  const bench = useQuery({ queryKey: ['jr-bench', symbols.join(','), from], queryFn: () => jrApi.benchmarks(symbols, from), enabled: symbols.length > 0, staleTime: 10 * 60_000 });
  const [kind, setKind] = useState<JrBenchKind>('SIZE');

  const rows = useMemo((): Row[] => {
    if (!bench.data) return [];
    const byKey = new Map(trades.map((t) => [t.key, t]));
    return vsIndex(trades, bench.data, kind, d.today).map((v) => {
      const t = byKey.get(v.key)!;
      return { ...v, symbol: t.symbol, account: t.account, open: t.open, openDate: t.openDate, closeDate: t.closeDate, days: t.days, extra: v.indexPnl === null ? null : v.pnl - v.indexPnl };
    });
  }, [bench.data, trades, kind, d.today]);
  const sum = useMemo(() => vsIndexSummary(rows), [rows]);
  const avgBeat = useMemo(() => {
    const list = rows.filter((r) => r.beatBy !== null);
    return list.length ? list.reduce((s, r) => s + r.beatBy!, 0) / list.length : null;
  }, [rows]);
  const byIndex = useMemo((): IndexRow[] => {
    const groups = new Map<string, Row[]>();
    for (const r of rows) if (r.indexName && r.beatBy !== null) (groups.get(r.indexName) ?? groups.set(r.indexName, []).get(r.indexName)!).push(r);
    return [...groups].map(([index, list]) => {
      const s = vsIndexSummary(list);
      return { index, trades: s.compared, beat: s.beat, tradePct: s.tradePct, indexPct: s.indexPct, extra: s.extra };
    });
  }, [rows]);
  const table = useTable(rows, COLS, { sort: { key: 'beatBy', desc: true } });
  const indexT = useTable(byIndex, INDEX_COLS, { sort: { key: 'trades', desc: true } });
  const noIndex = rows.filter((r) => r.index === null).length;

  const csv = () =>
    downloadCsv(
      'journal-trades-vs-index.csv',
      ['Stock', 'Account', 'Bought', 'Sold', 'Days', 'Index', 'Trade %', 'Index %', 'Beat by (pts)', 'Put in', 'P&L', 'Same money in index', 'Extra'],
      table.rows.map((r) => [r.symbol, r.account, r.openDate, r.closeDate ?? 'open', r.days, r.indexName ?? '', r.tradePct ?? '', r.indexPct ?? '', r.beatBy ?? '', r.putIn, r.pnl, r.indexPnl ?? '', r.extra ?? '']),
    );

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Trades vs their index</h3>
        <InfoTip content={J.bench.section} />
        <span className="text-[11px] text-slate-500">closed in the period and still open · bought → sold (or today)</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented
            label="Compare with"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'SIZE', label: 'Its size index', help: J.bench.size },
              { value: 'SECTOR', label: 'Its sector index', help: J.bench.sector },
              { value: 'NIFTY 50', label: 'Nifty 50', help: J.bench.nifty50 },
              { value: 'NIFTY 500', label: 'Nifty 500', help: J.bench.nifty500 },
            ]}
          />
          <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'Each trade next to its index (filters applied).' }} />
        </div>
      </div>

      {!symbols.length ? (
        <p className="px-4 py-6 text-center text-xs text-slate-500">No listed trades in the period.</p>
      ) : bench.isLoading ? (
        <p className="px-4 py-6 text-center text-xs text-slate-500">Reading the index closes…</p>
      ) : bench.error ? (
        <p className="px-4 py-6 text-center text-xs text-bear">Couldn’t read the index closes: {(bench.error as Error).message}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 px-4 pb-3 md:grid-cols-4">
            <Card
              label="Beat the index"
              help={J.bench.beat}
              value={sum.compared ? `${sum.beat} of ${sum.compared}` : '—'}
              sub={sum.compared ? `${num((sum.beat / sum.compared) * 100, 0)}% of the trades compared` : 'no trade compared'}
              tone={sum.compared ? (sum.beat * 2 >= sum.compared ? 'bull' : 'bear') : undefined}
            />
            <Card
              label="Your return vs the index"
              help={J.bench.yours}
              value={
                <>
                  <span className={pnlClass(sum.tradePct)}>{pct(sum.tradePct, 2)}</span>
                  <span className="mx-1 text-xs font-normal text-slate-500">vs</span>
                  <span className={clsx('text-base', pnlClass(sum.indexPct))}>{pct(sum.indexPct, 2)}</span>
                </>
              }
              sub="on the same money, over the same days"
            />
            <Card label="Extra over the index" help={J.bench.extra} value={<Pnl v={sum.compared ? sum.extra : null} />} sub={sum.compared ? `you ${inr(sum.pnl, 0)} · index ${inr(sum.indexPnl, 0)}` : undefined} />
            <Card label="Average beat by" help={J.bench.avgBeat} value={<span className={pnlClass(avgBeat)}>{pp(avgBeat)}</span>} sub="trade % − index %, per trade" />
          </div>

          {(bench.data?.missing.length ?? 0) > 0 && (
            <Tooltip content={J.bench.missing} className="mx-4 mb-3 block">
              <p className="flex items-center gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-1.5 text-[11px] text-warn">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                No closes for {bench.data!.missing.join(', ')} — log in to Kite and they fill in.
              </p>
            </Tooltip>
          )}

          {byIndex.length > 1 && (
            <div className="overflow-x-auto border-t border-ink-700/50">
              <table className="w-full text-xs">
                <thead className="bg-ink-850 text-[10px] text-slate-500">
                  <Heads table={indexT} />
                </thead>
                <tbody className="divide-y divide-ink-700/50">
                  <NoMatchRow table={indexT} colSpan={INDEX_COLS.length} />
                  {indexT.rows.map((r) => (
                    <tr key={r.index}>
                      <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{r.index}</td>
                      <td className={clsx(td, 'text-right text-slate-300')}>{r.trades}</td>
                      <td className={clsx(td, 'text-right text-slate-300')}>
                        {r.beat}
                        <span className="ml-1 text-[10px] text-slate-500">{num((r.beat / r.trades) * 100, 0)}%</span>
                      </td>
                      <td className={clsx(td, 'text-right font-semibold', pnlClass(r.tradePct))}>{pct(r.tradePct, 2)}</td>
                      <td className={clsx(td, 'text-right', pnlClass(r.indexPct))}>{pct(r.indexPct, 2)}</td>
                      <td className={clsx(td, 'text-right')}>
                        <Pnl v={r.extra} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="overflow-x-auto border-t border-ink-700/50">
            <FilterSummary table={table} noun="trades" />
            <table className="w-full text-xs">
              <thead className="bg-ink-850 text-[10px] text-slate-500">
                <Heads table={table} />
              </thead>
              <tbody className="divide-y divide-ink-700/50">
                <NoMatchRow table={table} colSpan={COLS.length} />
                {table.rows.map((r) => (
                  <tr key={r.key} className="hover:bg-ink-800/40">
                    <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{r.symbol}</td>
                    <td className={clsx(td, 'font-sans text-slate-400')}>{r.account}</td>
                    <td className={clsx(td, 'text-slate-400')}>{shortDate(r.openDate)}</td>
                    <td className={clsx(td, 'text-slate-400')}>{r.open ? <span className="text-accent-soft">open</span> : shortDate(r.closeDate)}</td>
                    <td className={clsx(td, 'text-right text-slate-400')}>{r.days}</td>
                    <td className={clsx(td, 'font-sans text-slate-300')}>{r.indexName ?? <span className="text-slate-500">—</span>}</td>
                    <td className={clsx(td, 'text-right font-semibold', pnlClass(r.tradePct))}>{pct(r.tradePct, 2)}</td>
                    <td className={clsx(td, 'text-right', pnlClass(r.indexPct))}>{pct(r.indexPct, 2)}</td>
                    <td className={clsx(td, 'text-right font-semibold', pnlClass(r.beatBy))}>{pp(r.beatBy)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{inr(r.putIn, 0)}</td>
                    <td className={clsx(td, 'text-right')}>
                      <Pnl v={r.pnl} />
                    </td>
                    <td className={clsx(td, 'text-right')}>
                      <Pnl v={r.indexPnl} />
                    </td>
                    <td className={clsx(td, 'text-right font-semibold')}>
                      <Pnl v={r.extra} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {noIndex > 0 && (
            <p className="border-t border-ink-700/50 px-4 py-2 text-[10px] text-slate-500">
              {noIndex} trade{noIndex === 1 ? '' : 's'} without {kind === 'SECTOR' ? 'a sector index (outside the Nifty 500 — NSE gives no sector — or a sector with no index)' : 'index closes'}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
