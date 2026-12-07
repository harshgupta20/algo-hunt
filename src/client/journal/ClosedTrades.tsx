'use client';

/** Closed trades in the period: P&L, %, R, the plan (stop-loss, target, reward : risk), days held — click one for its rows. */
import { useCallback, useMemo, useState } from 'react';
import clsx from 'clsx';
import { MessageSquare, Pencil, X } from 'lucide-react';
import { chargesOfIds, closedIn, type JrPosition } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { IconButton } from '../components/ui';
import { downloadCsv, num, pct, pnlClass, shortDate } from '../equity/format';
import { inr, price, qty } from './hide';
import { J } from './help';
import { CsvButton, Heads, Pnl, rText, rr, td } from './parts';
import type { JournalData } from './useJournal';
import { PickCell, sheetChanges, useRowEdit } from './edit';
import type { JrOrder, JrSettings } from '@/shared/journal';

const OUTCOME = { WIN: 'Won', LOSS: 'Lost', FLAT: 'Flat', OPEN: 'Open' } as const;

function columns(fieldNames: string[], chargeOf: (p: JrPosition) => number): Column<JrPosition>[] {
  return [
    {
      key: 'stock',
      label: 'Stock',
      help: J.col.stock,
      fields: [
        { key: 'stock', label: 'Stock', type: 'text', value: (p) => p.symbol },
        { key: 'sector', label: 'Sector', type: 'enum', value: (p) => p.sector },
      ],
    },
    { key: 'account', label: 'Account', help: J.col.account, type: 'enum', value: (p) => p.account },
    { key: 'strategy', label: 'Strategy', help: J.col.strategy, type: 'enum', value: (p) => p.strategy },
    { key: 'bought', label: 'Bought', help: J.col.bought, type: 'date', value: (p) => p.openDate },
    { key: 'sold', label: 'Sold', help: J.col.sold, type: 'date', value: (p) => p.closeDate },
    { key: 'days', label: 'Days', align: 'right', help: J.col.days, type: 'number', value: (p) => p.days },
    { key: 'qty', label: 'Shares', align: 'right', help: J.col.maxQty, type: 'number', value: (p) => p.maxQty },
    { key: 'buy', label: 'Avg buy', align: 'right', help: J.col.avgBuy, type: 'number', unit: '₹', value: (p) => p.avgEntry },
    { key: 'sell', label: 'Avg sell', align: 'right', help: J.col.avgSell, type: 'number', unit: '₹', value: (p) => p.avgExit },
    { key: 'pnl', label: 'P&L', align: 'right', help: J.col.pnl, type: 'number', unit: '₹', signed: true, value: (p) => p.pnl },
    { key: 'pct', label: '%', align: 'right', help: J.col.pnl, type: 'number', unit: '%', signed: true, value: (p) => p.pnlPct },
    { key: 'charges', label: 'Charges', align: 'right', help: J.charges.trade, type: 'number', unit: '₹', value: chargeOf },
    { key: 'net', label: 'Net P&L', align: 'right', help: J.charges.net, type: 'number', unit: '₹', signed: true, value: (p) => p.pnl - chargeOf(p) },
    { key: 'r', label: 'R', align: 'right', help: J.col.r, type: 'number', signed: true, value: (p) => p.r },
    { key: 'plan', label: 'Planned R:R', align: 'right', help: J.col.plannedRR, type: 'number', value: (p) => p.plannedRR },
    { key: 'stop', label: 'Stop-loss', align: 'right', help: J.col.firstStop, type: 'number', unit: '₹', value: (p) => p.firstStop },
    { key: 'target', label: 'Target', align: 'right', help: J.col.firstTarget, type: 'number', unit: '₹', value: (p) => p.firstTarget },
    { key: 'result', label: 'Result', help: J.col.result, type: 'enum', value: (p) => OUTCOME[p.outcome], order: ['Won', 'Lost', 'Flat'] },
    {
      key: 'tags',
      label: 'Setups',
      help: J.col.tags,
      fields: [
        { key: 'tags', label: 'Setups', type: 'enum', value: (p) => p.tags },
        ...fieldNames.map((f) => ({ key: `f:${f}`, label: f, type: 'enum' as const, value: (p: JrPosition) => p.fields[f] ?? null })),
      ],
    },
  ];
}

export function ClosedTrades({ d, onEdit }: { d: JournalData; onEdit: (o: JrOrder) => void }) {
  const closed = useMemo(() => closedIn(d.shown, d.view), [d.shown, d.view]);
  const offClosed = useMemo(() => closedIn(d.offShown, d.view).length, [d.offShown, d.view]);
  const fieldNames = useMemo(() => d.settings?.fields.map((f) => f.name) ?? [], [d.settings]);
  const chargeOf = useCallback((p: JrPosition) => chargesOfIds(p.orderIds, d.charges), [d.charges]);
  const cols = useMemo(() => columns(fieldNames, chargeOf), [fieldNames, chargeOf]);
  const table = useTable(closed, cols, { sort: { key: 'sold', desc: true } });
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(200);
  const orders = d.ordersById;
  const editor = useRowEdit(d.settings);
  const total = table.rows.reduce((s, p) => s + p.pnl, 0);
  const totalCharges = table.rows.reduce((s, p) => s + chargeOf(p), 0);

  const csv = () =>
    downloadCsv(
      'journal-closed-trades.csv',
      ['Stock', 'Sector', 'Account', 'Strategy', 'Setups', 'Bought', 'Sold', 'Days', 'Shares', 'Avg buy', 'Avg sell', 'P&L', 'P&L %', 'Charges', 'Net P&L', 'R', 'Planned R:R', 'Stop-loss', 'Target', 'Result', ...fieldNames, 'Comments'],
      table.rows.map((p) => [p.symbol, p.sector ?? '', p.account, p.strategy ?? '', p.tags.join(', '), p.openDate, p.closeDate ?? '', p.days, p.maxQty, p.avgEntry, p.avgExit ?? '', p.pnl, p.pnlPct ?? '', chargeOf(p).toFixed(2), (p.pnl - chargeOf(p)).toFixed(2), p.r ?? '', p.plannedRR ?? '', p.firstStop ?? '', p.firstTarget ?? '', OUTCOME[p.outcome], ...fieldNames.map((f) => p.fields[f] ?? ''), p.comments.map((c) => c.text).join(' | ')]),
    );

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Closed trades</h3>
        <InfoTip content={J.tabs.trades} />
        <span className="text-xs text-slate-400">
          {table.rows.length} trade{table.rows.length === 1 ? '' : 's'} · <span className={pnlClass(total)}>{total >= 0 ? '+' : ''}{inr(total, 0)}</span>
          {totalCharges > 0 && (
            <>
              {' '}· charges {inr(totalCharges, 0)} · net <span className={pnlClass(total - totalCharges)}>{total - totalCharges >= 0 ? '+' : ''}{inr(total - totalCharges, 0)}</span>
            </>
          )}
          {d.view.from || d.view.to ? ` · closed ${d.view.from ? shortDate(d.view.from) : 'from the start'} → ${d.view.to ? shortDate(d.view.to) : 'today'}` : ''}
        </span>
        {offClosed > 0 && (
          <Tooltip content={{ ...J.list.notCounted, body: 'Closed trades whose rows you unticked — left out of every figure. Tick them again in Rows.' }}>
            <span className="text-[11px] text-slate-500">
              + {offClosed} not counted
            </span>
          </Tooltip>
        )}
        <div className="ml-auto">
          <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'The closed trades in the list (filters applied), with their comments.' }} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <FilterSummary table={table} noun="trades" />
        <table className="w-full text-xs">
          <thead className="bg-ink-850 text-[10px] text-slate-500">
            <Heads table={table} />
          </thead>
          <tbody className="divide-y divide-ink-700/50">
            <NoMatchRow table={table} colSpan={cols.length} />
            {table.rows.slice(0, shown).map((p) => (
              <TradeRow key={p.key} p={p} charge={chargeOf(p)} cols={cols.length} on={open === p.key} onClick={() => setOpen(open === p.key ? null : p.key)} orders={orders} settings={d.settings!} editor={editor} onEdit={onEdit} />
            ))}
            {!closed.length && (
              <tr>
                <td colSpan={cols.length} className="py-8 text-center text-slate-500">
                  No trade closed in the period for the accounts shown.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {table.rows.length > shown && (
          <div className="p-3 text-center">
            <Tooltip content={{ title: 'Show more', body: 'The next 200 trades in the list.' }}>
              <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setShown(shown + 200)}>
                Show more ({table.rows.length - shown} left)
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </section>
  );
}

function TradeRow({ p, charge, cols, on, onClick, orders, settings, editor, onEdit }: { p: JrPosition; charge: number; cols: number; on: boolean; onClick: () => void; orders: Map<string, JrOrder>; settings: JrSettings; editor: ReturnType<typeof useRowEdit>; onEdit: (o: JrOrder) => void }) {
  const rows = p.orderIds.map((id) => orders.get(id));
  return (
    <>
      <tr className={clsx('cursor-pointer hover:bg-ink-800/60', on && 'bg-accent/10')} onClick={onClick}>
        <td className={clsx(td, 'font-sans')}>
          <Tooltip content={{ title: p.symbol, body: 'Click the row for its Buys, Sells and comments.', note: [p.name, p.sector].filter(Boolean).join(' · ') || undefined }}>
            <span className="font-medium text-slate-200">{p.symbol}</span>
          </Tooltip>
          {p.direction === 'SHORT' && <span className="ml-1 text-[10px] text-warn">short</span>}
          {p.comments.length > 0 && (
            <Tooltip content={{ title: 'Has comments', body: p.comments.map((c) => c.text).join(' · ').slice(0, 300) }}>
              <MessageSquare className="ml-1 inline h-3 w-3 text-slate-500" />
            </Tooltip>
          )}
        </td>
        <td className={clsx(td, 'font-sans')}>
          <PickCell kind="account" value={p.account} settings={settings} ids={p.orderIds} rows={rows} editor={editor} />
        </td>
        <td className={clsx(td, 'font-sans')}>
          <PickCell kind="strategy" value={p.strategy} settings={settings} ids={p.orderIds} rows={rows} editor={editor} />
        </td>
        <td className={clsx(td, 'text-slate-400')}>{shortDate(p.openDate)}</td>
        <td className={clsx(td, 'text-slate-400')}>{shortDate(p.closeDate)}</td>
        <td className={clsx(td, 'text-right text-slate-400')}>{p.days}</td>
        <td className={clsx(td, 'text-right text-slate-300')}>{qty(p.maxQty)}</td>
        <td className={clsx(td, 'text-right text-slate-300')}>{price(p.avgEntry)}</td>
        <td className={clsx(td, 'text-right text-slate-300')}>{price(p.avgExit)}</td>
        <td className={clsx(td, 'text-right font-semibold')}>
          <Pnl v={p.pnl} />
        </td>
        <td className={clsx(td, 'text-right', pnlClass(p.pnlPct))}>{pct(p.pnlPct, 1)}</td>
        <td className={clsx(td, 'text-right text-slate-400')}>{inr(charge, 2)}</td>
        <td className={clsx(td, 'text-right')}>
          <Pnl v={p.pnl - charge} />
        </td>
        <td className={clsx(td, 'text-right font-semibold', pnlClass(p.r))}>{rText(p.r)}</td>
        <td className={clsx(td, 'text-right text-slate-300')}>{rr(p.plannedRR)}</td>
        <td className={clsx(td, 'text-right text-slate-400')}>{p.firstStop === null ? <span className="text-warn">none</span> : price(p.firstStop)}</td>
        <td className={clsx(td, 'text-right text-slate-400')}>{price(p.firstTarget)}</td>
        <td className={clsx(td, p.outcome === 'WIN' ? 'text-bull' : p.outcome === 'LOSS' ? 'text-bear' : 'text-slate-400')}>{OUTCOME[p.outcome]}</td>
        <td className={clsx(td, 'font-sans text-[11px] text-slate-400')}>{[...p.tags, ...Object.values(p.fields)].join(' · ') || '—'}</td>
      </tr>
      {on && (
        <tr className="bg-ink-900/60">
          <td colSpan={cols} className="px-4 py-3">
            <div className="flex flex-wrap gap-6">
              <div>
                <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold text-slate-300">
                  Rows of this trade
                  <Tooltip content={{ title: 'Close', body: 'Hide the rows of this trade.' }}>
                    <button type="button" aria-label="Close" className="btn-ghost px-1 py-0" onClick={onClick}>
                      <X className="h-3 w-3" />
                    </button>
                  </Tooltip>
                </div>
                <table className="text-[11px]">
                  <tbody>
                    {p.fills.map((f, i) => {
                      const src = orders.get(f.orderId);
                      return (
                        <tr key={i}>
                          <td className="pr-3 text-slate-400">{shortDate(f.date)}</td>
                          <td className={clsx('pr-3 font-medium', f.action === 'BUY' ? 'text-bull' : 'text-bear')}>{f.action === 'BUY' ? 'Buy' : 'Sell'}</td>
                          <td className="pr-3 text-right tabular-nums text-slate-200">{qty(f.qty)}</td>
                          <td className="pr-3 tabular-nums text-slate-400">@ {price(f.price)}</td>
                          <td className="pr-3 text-right tabular-nums">{f.pnl !== null ? <Pnl v={f.pnl} /> : ''}</td>
                          <td className="pr-2 text-slate-500">
                            {src?.source === 'SHEET' ? `sheet row ${src.row ?? '?'}` : 'app'}
                            {src && sheetChanges(src).length > 0 && (
                              <Tooltip content={{ ...J.form.changed, note: sheetChanges(src).join(' · ') }}>
                                <span className="ml-1 text-warn">· changed</span>
                              </Tooltip>
                            )}
                          </td>
                          <td>
                            {src && (
                              <IconButton help={J.form.edit} onClick={() => onEdit(src)}>
                                <Pencil className="h-3 w-3" />
                              </IconButton>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-1 text-[11px] text-slate-500">
                  Risked {p.risk === null ? '— (no stop-loss)' : inr(p.risk, 0)} · put in {inr(p.entryValue, 0)}
                  {p.stop !== p.firstStop && p.stop !== null ? ` · stop-loss moved ${price(p.firstStop)} → ${price(p.stop)}` : ''}
                </p>
              </div>
              {p.comments.length > 0 && (
                <div className="max-w-xl">
                  <div className="mb-1 text-[11px] font-semibold text-slate-300">Comments</div>
                  <ul className="flex flex-col gap-1 text-[11px] text-slate-300">
                    {p.comments.map((c, i) => (
                      <li key={i}>
                        <span className="mr-2 text-slate-500">{shortDate(c.date)}</span>
                        {c.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
