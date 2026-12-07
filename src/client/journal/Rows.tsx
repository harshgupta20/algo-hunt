'use client';

/** Rows: every Buy, Sell and stop-loss change as entered (app or Google Sheet), and the rows to check. */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, Pencil, Trash2 } from 'lucide-react';
import { JR_CHARGE_LINES, names, type JrCharges, type JrCheck, type JrOrder, type JrOrderInput } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { IconButton } from '../components/ui';
import { downloadCsv, num, shortDate } from '../equity/format';
import { inr, price, qty, rupees } from './hide';
import { jrApi } from './api';
import { J } from './help';
import { CsvButton, Heads, td } from './parts';
import { JR_STATE_KEY, type JournalData } from './useJournal';
import { CountCell, ListedCell, PickCell, sheetChanges, useRowEdit } from './edit';
import { heldOf, squareOffOf } from './Holdings';
import type { Held } from './OrderForm';

const ACTION = { BUY: 'Buy', SELL: 'Sell', MOVE: 'Move SL / target' } as const;

interface Row extends JrOrder {
  accountName: string;
  sourceName: string;
  checks: JrCheck[];
}

function columns(fieldNames: string[], charges: ReadonlyMap<string, JrCharges>): Column<Row>[] {
  return [
    { key: 'count', label: 'Count', help: J.list.count, type: 'enum', value: (r) => (r.counted === false ? 'Not counted' : 'Counted'), order: ['Counted', 'Not counted'] },
    { key: 'date', label: 'Date', help: J.col.date, type: 'date', value: (r) => r.date },
    { key: 'account', label: 'Account', help: J.col.account, type: 'enum', value: (r) => r.accountName },
    { key: 'action', label: 'Action', help: J.col.action, type: 'enum', value: (r) => ACTION[r.action], order: Object.values(ACTION) },
    { key: 'stock', label: 'Stock', help: J.col.stock, type: 'text', value: (r) => r.symbol },
    { key: 'listed', label: 'Listed', help: J.list.listed, type: 'enum', value: (r) => (r.listed === false ? 'Unlisted' : 'Listed') },
    { key: 'qty', label: 'Qty', align: 'right', help: J.form.qty, type: 'number', value: (r) => (r.action === 'MOVE' ? null : r.qty) },
    { key: 'price', label: 'Price', align: 'right', help: J.col.price, type: 'number', unit: '₹', value: (r) => (r.action === 'MOVE' ? null : r.price) },
    { key: 'amount', label: 'Amount', align: 'right', help: J.col.amount, type: 'number', unit: '₹', value: (r) => (r.action === 'MOVE' ? null : r.qty * r.price) },
    { key: 'charges', label: 'Charges', align: 'right', help: J.charges.row, type: 'number', unit: '₹', value: (r) => charges.get(r.id)?.total ?? null },
    { key: 'sl', label: 'Stop-loss', align: 'right', help: J.form.stopLoss, type: 'number', unit: '₹', value: (r) => r.stopLoss },
    { key: 'target', label: 'Target', align: 'right', help: J.form.target, type: 'number', unit: '₹', value: (r) => r.target },
    { key: 'strategy', label: 'Strategy', help: J.col.strategy, type: 'enum', value: (r) => r.strategy },
    {
      key: 'tags',
      label: 'Setups',
      help: J.col.tags,
      fields: [
        { key: 'tags', label: 'Setups', type: 'enum', value: (r) => r.tags },
        ...fieldNames.map((f) => ({ key: `f:${f}`, label: f, type: 'enum' as const, value: (r: Row) => r.fields[f] ?? null })),
      ],
    },
    { key: 'comments', label: 'Comments', help: J.col.comments, type: 'text', value: (r) => r.comments },
    { key: 'from', label: 'From', help: J.col.from, type: 'enum', value: (r) => r.sourceName },
    { key: 'check', label: 'Check', help: J.checks.banner, type: 'enum', value: (r) => (r.checks.length ? 'To check' : 'OK'), order: ['To check', 'OK'] },
    { key: 'actions', label: '', help: J.col.rowActions, noSort: true },
  ];
}

export function Rows({ d, onEdit, onTrade }: { d: JournalData; onEdit: (o: JrOrder) => void; onTrade: (prefill: Partial<JrOrderInput>, held?: Held) => void }) {
  const qc = useQueryClient();
  const editor = useRowEdit(d.settings);
  const settings = d.settings!;
  const orders = d.state.data?.orders ?? [];
  const nm = useMemo(() => names(settings), [settings]);
  const byOrder = useMemo(() => {
    const m = new Map<string, JrCheck[]>();
    for (const c of d.checks) if (c.orderId) (m.get(c.orderId) ?? m.set(c.orderId, []).get(c.orderId)!).push(c);
    return m;
  }, [d.checks]);
  const sourceName = useMemo(() => new Map(settings.sources.map((s) => [s.id, s.name])), [settings]);
  const rows: Row[] = useMemo(
    () =>
      orders
        .filter((o) => !d.view.accounts || d.view.accounts.includes(nm.account(o.account)))
        .map((o) => ({ ...o, accountName: nm.account(o.account), sourceName: o.source === 'APP' ? 'App' : (sourceName.get(o.sourceId ?? '') ?? 'Sheet'), checks: byOrder.get(o.id) ?? [] })),
    [orders, d.view.accounts, nm, sourceName, byOrder],
  );
  const fieldNames = useMemo(() => settings.fields.map((f) => f.name), [settings]);
  const cols = useMemo(() => columns(fieldNames, d.charges), [fieldNames, d.charges]);
  const table = useTable(rows, cols, { sort: { key: 'date', desc: true } });
  const [shown, setShown] = useState(300);
  const remove = useMutation({
    mutationFn: (id: string) => jrApi.removeOrder(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: JR_STATE_KEY }),
  });

  const csv = () =>
    downloadCsv(
      'journal-rows.csv',
      ['Date', 'Account', 'Action', 'Stock', 'Quantity', 'Price', 'Stop loss', 'Target', 'Strategy', 'Setups', ...fieldNames, 'Comments', 'From', 'Listed', 'Counted'],
      table.rows.map((r) => [r.date, r.accountName, ACTION[r.action], r.symbol, r.action === 'MOVE' ? '' : r.qty, r.action === 'MOVE' ? '' : r.price, r.stopLoss ?? '', r.target ?? '', r.strategy ?? '', r.tags.join(', '), ...fieldNames.map((f) => r.fields[f] ?? ''), r.comments ?? '', r.source === 'APP' ? 'App' : `${r.sourceName} row ${r.row ?? ''}`, r.listed === false ? 'Unlisted' : 'Listed', r.counted === false ? 'No' : 'Yes']),
    );

  return (
    <div className="flex flex-col gap-4">
      {d.checks.length > 0 && (
        <section className="card border-warn/40 p-4">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-warn" />
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">Rows to check</h3>
            <InfoTip content={J.checks.banner} />
            <span className="text-[11px] text-slate-500">{d.checks.length}</span>
          </div>
          <ul className="flex max-h-72 flex-col divide-y divide-ink-700/50 overflow-y-auto text-xs">
            {d.checks.map((c, i) => {
              const o = c.orderId ? orders.find((x) => x.id === c.orderId) : undefined;
              return (
                <li key={i} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="w-24 text-slate-500">{shortDate(c.date)}</span>
                  <span className="w-28 font-medium text-slate-200">{c.symbol}</span>
                  <span className="w-28 truncate text-slate-500">{c.account}</span>
                  <span className="text-warn">{c.message}</span>
                  <span className="ml-auto text-[11px] text-slate-500">{o ? (o.source === 'APP' ? 'app' : `${sourceName.get(o.sourceId ?? '') ?? 'sheet'} row ${o.row ?? '?'}`) : ''}</span>
                  {o && <IconButton help={J.form.edit} onClick={() => onEdit(o)}><Pencil className="h-3.5 w-3.5" /></IconButton>}
                </li>
              );
            })}
          </ul>
          {d.checks.some((c) => c.kind === 'ACCOUNT' || c.kind === 'STRATEGY' || c.kind === 'TAG' || c.kind === 'FIELD') && (
            <p className="mt-2 text-[11px] text-slate-500">Names not in your lists: add them in Setup (or fix the row) — the figures already count them as written.</p>
          )}
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Every row</h3>
          <InfoTip content={J.tabs.rows} />
          <span className="text-xs text-slate-400">
            {rows.length} row{rows.length === 1 ? '' : 's'} · {rows.filter((r) => r.source === 'APP').length} entered here · {rows.filter((r) => r.source === 'SHEET').length} from the sheet
            {rows.some((r) => r.counted === false) && ` · ${rows.filter((r) => r.counted === false).length} not counted`}
          </span>
          <div className="ml-auto">
            <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'The rows in the list (filters applied) — the same columns as the Google Form, so they can be pasted into the sheet.' }} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <FilterSummary table={table} noun="rows" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={table} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.slice(0, shown).map((r) => (
                <tr key={r.id} className={clsx('hover:bg-ink-800/40', r.checks.length > 0 && 'bg-warn/5', r.counted === false && 'opacity-50 hover:opacity-100')}>
                  <td className={clsx(td, 'text-center')}>
                    <CountCell counted={r.counted !== false} ids={[r.id]} editor={editor} />
                  </td>
                  <td className={clsx(td, 'text-slate-300')}>{shortDate(r.date)}</td>
                  <td className={clsx(td, 'font-sans')}>
                    <PickCell kind="account" value={r.accountName} settings={settings} ids={[r.id]} rows={[r]} editor={editor} />
                  </td>
                  <td className={clsx(td, 'font-sans font-medium', r.action === 'BUY' ? 'text-bull' : r.action === 'SELL' ? 'text-bear' : 'text-slate-300')}>{ACTION[r.action]}
                    {r.via && (
                      <Tooltip content={r.via === 'IPO' ? J.charges.ipo : J.charges.buyback}>
                        <span className="ml-1 rounded border border-ink-600 px-1 text-[9px] font-normal text-slate-400">{r.via === 'IPO' ? 'IPO' : 'buyback'}</span>
                      </Tooltip>
                    )}
                  </td>
                  <td className={clsx(td, 'font-sans font-medium text-slate-200')}>{r.symbol}</td>
                  <td className={clsx(td, 'font-sans')}>
                    <ListedCell listed={r.listed !== false} ids={[r.id]} editor={editor} />
                  </td>
                  <td className={clsx(td, 'text-right text-slate-200')}>{r.action === 'MOVE' ? '' : qty(r.qty)}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{r.action === 'MOVE' ? '' : price(r.price)}</td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{r.action === 'MOVE' ? '' : inr(r.qty * r.price, 0)}</td>
                  <td className={clsx(td, 'text-right text-slate-400')}>
                    <RowCharges c={d.charges.get(r.id)} />
                  </td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{price(r.stopLoss)}</td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{price(r.target)}</td>
                  <td className={clsx(td, 'font-sans')}>
                    <PickCell kind="strategy" value={r.strategy ? nm.strategy(r.strategy) : null} settings={settings} ids={[r.id]} rows={[r]} editor={editor} />
                  </td>
                  <td className={clsx(td, 'font-sans text-[11px] text-slate-400')}>{[...r.tags, ...Object.values(r.fields)].join(' · ') || '—'}</td>
                  <td className={clsx(td, 'max-w-[18rem] truncate font-sans text-[11px] text-slate-400')}>
                    {r.comments ? (
                      <Tooltip content={{ title: 'Comments', body: r.comments }}>
                        <span className="truncate">{r.comments}</span>
                      </Tooltip>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={clsx(td, 'font-sans text-[11px] text-slate-500')}>
                    {r.source === 'APP' ? 'App' : `${r.sourceName} · row ${r.row ?? '?'}`}
                    {sheetChanges(r).length > 0 && (
                      <Tooltip content={{ ...J.form.changed, note: sheetChanges(r).join(' · ') }}>
                        <span className="ml-1.5 text-warn">· changed</span>
                      </Tooltip>
                    )}
                  </td>
                  <td className={clsx(td, 'font-sans')}>
                    {r.checks.length ? (
                      <Tooltip content={{ ...J.checks.banner, title: 'To check', body: r.checks.map((c) => c.message).join(' · ') }}>
                        <AlertTriangle className="h-3.5 w-3.5 text-warn" />
                      </Tooltip>
                    ) : (
                      <span className="text-[11px] text-slate-600">OK</span>
                    )}
                  </td>
                  <td className={clsx(td, 'font-sans')}>
                    <span className="flex items-center gap-1">
                    {(() => {
                      const p = r.action !== 'MOVE' ? d.openTradeOf.get(r.id) : undefined;
                      return p ? (
                        <Tooltip content={{ ...J.trade.squareOff, note: `Open now: ${p.direction === 'LONG' ? '' : 'short '}${qty(p.qty)} ${p.symbol} in ${p.account}. ${J.trade.squareOff.note}` }}>
                          <button type="button" className="btn-ghost whitespace-nowrap px-2 py-0.5 text-[11px]" onClick={() => onTrade(squareOffOf(p), heldOf(p))}>
                            Square off
                          </button>
                        </Tooltip>
                      ) : null;
                    })()}
                    <IconButton help={J.form.edit} onClick={() => onEdit(r)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </IconButton>
                    {r.source === 'APP' ? (
                      <span className="flex items-center gap-0.5">
                        <IconButton
                          help={J.form.remove}
                          disabled={remove.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete this row — ${ACTION[r.action]} ${r.symbol}${r.action === 'MOVE' ? '' : ` ${qty(r.qty)} @ ${price(r.price)}`} on ${shortDate(r.date)}?`)) remove.mutate(r.id);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </span>
                    ) : (
                      <Tooltip content={J.form.sheetRow}>
                        <span className="text-[11px] text-slate-600">sheet</span>
                      </Tooltip>
                    )}
                    </span>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={cols.length} className="py-8 text-center text-slate-500">
                    No rows yet — Add trade above, or link your Google Form in Setup.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {table.rows.length > shown && (
            <div className="p-3 text-center">
              <Tooltip content={{ title: 'Show more', body: 'The next 300 rows in the list.' }}>
                <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setShown(shown + 300)}>
                  Show more ({table.rows.length - shown} left)
                </button>
              </Tooltip>
            </div>
          )}
          {remove.error && <p className="px-4 pb-3 text-xs text-bear">{(remove.error as Error).message}</p>}
          {editor.error && <p className="px-4 pb-3 text-xs text-bear">{editor.error.message}</p>}
        </div>
      </section>
    </div>
  );
}

const LINE_LABEL: Record<(typeof JR_CHARGE_LINES)[number], string> = { brokerage: 'Brokerage', dp: 'Broker DP', cdsl: 'CDSL DP', buybackDp: 'Buyback DP', stt: 'STT', exchange: 'Exchange', sebi: 'SEBI', stamp: 'Stamp duty', ipft: 'IPFT', gst: 'GST' };

/** A row's charges, each one in the tooltip. */
function RowCharges({ c }: { c: JrCharges | undefined }) {
  if (!c) return <span className="text-slate-600">—</span>;
  const parts = JR_CHARGE_LINES.filter((k) => c[k] > 0).map((k) => `${LINE_LABEL[k]} ${rupees(c[k])}`);
  return (
    <Tooltip content={{ ...J.charges.row, note: parts.join(' · ') || 'Nothing (an IPO allotment).' }}>
      <span>{inr(c.total, 2)}</span>
    </Tooltip>
  );
}
