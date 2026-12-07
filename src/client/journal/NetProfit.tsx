'use client';

/**
 * Closed trades: gross profit → charges → net profit after charges, in exact ₹ and as % return — on the capital or on
 * the money put in the trades — per account and in all. For the accounts, strategies, setups and period picked above.
 */
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { chargesOfIds, closedIn, netOf, type JrNet } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { Segmented, StatCard } from '../components/ui';
import { pnlClass } from '../equity/format';
import { rupees } from './hide';
import { J } from './help';
import { Heads, Pnl, td } from './parts';
import type { JournalData } from './useJournal';

type Base = 'capital' | 'putIn';

interface NetRow extends JrNet {
  account: string;
  capital: number | null;
}

const pctOf = (x: number, r: Pick<NetRow, 'capital' | 'putIn'>, base: Base) => {
  const b = base === 'capital' ? r.capital : r.putIn;
  return b ? (x / b) * 100 : null;
};
const pctText = (x: number | null, signed = true) => (x === null ? '—' : `${signed && x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}%`);

export function NetProfit({ d, onCharges }: { d: JournalData; onCharges: () => void }) {
  const [base, setBase] = useState<Base>('capital');
  const closed = useMemo(() => closedIn(d.shown, d.view), [d.shown, d.view]);
  const rows: NetRow[] = useMemo(
    () =>
      (d.view.accounts ?? d.accounts)
        .map((account) => ({ account, capital: d.capitals.get(account) ?? null, ...netOf(closed.filter((p) => p.account === account), d.charges) }))
        .filter((r) => r.trades > 0),
    [closed, d.view.accounts, d.accounts, d.capitals, d.charges],
  );
  const total: NetRow = useMemo(() => ({ account: 'All accounts', capital: d.summary.capital, ...netOf(closed, d.charges) }), [closed, d.charges, d.summary.capital]);
  // Charges already paid on holdings still open (their buys) — they count when those are sold
  const openCharges = useMemo(() => d.shown.filter((p) => p.open).reduce((s, p) => s + chargesOfIds(p.orderIds, d.charges), 0), [d.shown, d.charges]);

  const on = base === 'capital' ? 'on capital' : 'on the money put in';
  const cols: Column<NetRow>[] = useMemo(
    () => [
      { key: 'account', label: 'Account', help: J.col.account, type: 'text', value: (r) => r.account },
      { key: 'trades', label: 'Closed', align: 'right', help: J.net.trades, type: 'number', value: (r) => r.trades },
      { key: 'capital', label: 'Capital', align: 'right', help: J.stat.capital, type: 'number', unit: '₹', value: (r) => r.capital },
      { key: 'putIn', label: 'Money put in', align: 'right', help: J.net.putIn, type: 'number', unit: '₹', value: (r) => r.putIn },
      { key: 'gross', label: 'Gross profit', align: 'right', help: J.net.gross, type: 'number', unit: '₹', signed: true, value: (r) => r.gross },
      { key: 'grossPct', label: '%', align: 'right', help: J.net.pct, type: 'number', unit: '%', signed: true, value: (r) => pctOf(r.gross, r, base) },
      { key: 'charges', label: 'Charges', align: 'right', help: J.net.charges, type: 'number', unit: '₹', value: (r) => r.charges },
      { key: 'chargesPct', label: '%', align: 'right', help: J.net.pct, type: 'number', unit: '%', value: (r) => pctOf(r.charges, r, base) },
      { key: 'net', label: 'Net profit', align: 'right', help: J.net.net, type: 'number', unit: '₹', signed: true, value: (r) => r.net },
      { key: 'netPct', label: '%', align: 'right', help: J.net.pct, type: 'number', unit: '%', signed: true, value: (r) => pctOf(r.net, r, base) },
    ],
    [base],
  );
  const table = useTable(rows, cols);

  const hint = (x: number) => {
    const c = pctOf(x, total, 'capital');
    const p = pctOf(x, total, 'putIn');
    return [c === null ? null : `${pctText(c)} on capital`, p === null ? null : `${pctText(p)} on the money put in`].filter(Boolean).join(' · ') || undefined;
  };
  const row = (r: NetRow, strong = false) => (
    <>
      <td className={clsx(td, 'text-right text-slate-400')}>{r.trades}</td>
      <td className={clsx(td, 'text-right text-slate-300')}>{r.capital === null ? '—' : rupees(r.capital)}</td>
      <td className={clsx(td, 'text-right text-slate-300')}>{rupees(r.putIn)}</td>
      <td className={clsx(td, 'text-right')}>
        <Pnl v={r.gross} exact />
      </td>
      <td className={clsx(td, 'text-right', pnlClass(r.gross))}>{pctText(pctOf(r.gross, r, base))}</td>
      <td className={clsx(td, 'text-right text-slate-300')}>{rupees(r.charges)}</td>
      <td className={clsx(td, 'text-right text-slate-400')}>{pctText(pctOf(r.charges, r, base), false)}</td>
      <td className={clsx(td, 'text-right', strong && 'font-semibold')}>
        <Pnl v={r.net} exact />
      </td>
      <td className={clsx(td, 'text-right font-semibold', pnlClass(r.net))}>{pctText(pctOf(r.net, r, base))}</td>
    </>
  );

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Closed trades: gross → charges → net</h3>
        <InfoTip content={J.net.section} />
        <span className="text-xs text-slate-400">
          {total.trades} closed trade{total.trades === 1 ? '' : 's'} in the period
        </span>
        <div className="ml-auto">
          <Segmented
            label="% return on"
            value={base}
            onChange={setBase}
            options={[
              { value: 'capital', label: '% on capital', help: J.net.onCapital },
              { value: 'putIn', label: '% on money put in', help: J.net.onPutIn },
            ]}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 px-4 pb-3 sm:grid-cols-3">
        <StatCard label="Gross profit" value={<Pnl v={total.gross} exact />} hint={hint(total.gross)} help={J.net.gross} />
        <StatCard label="Charges" value={`−${rupees(total.charges)}`} hint={hint(total.charges)?.replace(/\+/g, '')} help={J.net.charges} />
        <StatCard label="Net profit after charges" value={<Pnl v={total.net} exact />} tone={total.net > 0 ? 'bull' : total.net < 0 ? 'bear' : undefined} hint={hint(total.net)} help={J.net.net} />
      </div>
      {total.trades > 0 && (
        <div className="overflow-x-auto">
          <FilterSummary table={table} noun="accounts" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={table} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.map((r) => (
                <tr key={r.account} className="hover:bg-ink-800/40">
                  <td className={clsx(td, 'font-sans text-slate-200')}>{r.account}</td>
                  {row(r)}
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot className="border-t border-ink-700 bg-ink-850/60 font-semibold">
                <tr>
                  <td className={clsx(td, 'font-sans text-slate-100')}>{total.account}</td>
                  {row(total, true)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-2 px-4 py-2 text-[11px] text-slate-500">
        <span>% {on}.</span>
        {openCharges > 0 && (
          <Tooltip content={J.net.openCharges}>
            <span>Charges already paid on holdings still open: {rupees(openCharges)} — counted when they’re sold.</span>
          </Tooltip>
        )}
        <Tooltip content={{ title: 'Charges tab', body: 'Brokerage, DP charges, taxes and other charges per account, with each rate.' }}>
          <button type="button" className="text-accent-soft hover:underline" onClick={onCharges}>
            Each charge →
          </button>
        </Tooltip>
      </p>
    </section>
  );
}
