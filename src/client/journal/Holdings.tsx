'use client';

/** Holdings: what's held now in each account — cost, price, P&L, the stop-loss and target from the price, what's at risk. */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { groupKeys, type JrGroupBy, type JrOrder, type JrOrderInput, type JrPosition } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { Segmented } from '../components/ui';
import { downloadCsv, num, pct, pnlClass, shortDate } from '../equity/format';
import { compactInr, inr, price, qty } from './hide';
import { J } from './help';
import { accountTone, CsvButton, Heads, Pnl, rText, td } from './parts';
import { LayoutHeads, ResetColumns, useColumnLayout } from './ColumnLayout';
import { FundsPanel } from './Funds';
import { StockDetail } from './StockDetail';
import type { JournalData } from './useJournal';
import { CountCell, ListedCell, PickCell, useRowEdit } from './edit';
import type { Held } from './OrderForm';
import { RS_SIGNAL, type RsSignal } from '@/shared/research';
import { ActivityCell, ActivitySection, activityOf, CapTag, Pill, RSI_LABELS, RsiCell, SignalPill, strategyCheck, useResearch, type Research } from './Research';

const pctOpen = (p: JrPosition) => (p.avgOpen && p.ltp !== null ? ((p.ltp - p.avgOpen) / p.avgOpen) * 100 * (p.direction === 'LONG' ? 1 : -1) : null);

const SIGNAL_ORDER: RsSignal[] = ['adv', 'gfs', 'wm', 'gonly', 'none', 'rev', 'bear'];

function columns(capital: number | null, fieldNames: string[], rs: Research, today: string): Column<JrPosition>[] {
  const r = (p: JrPosition) => rs.stocks[p.symbol];
  const week = new Date(Date.parse(today) - 7 * 864e5).toISOString().slice(0, 10);
  return [
    { key: 'count', label: 'Count', help: J.list.countTrade, noSort: true },
    {
      key: 'stock',
      label: 'Stock',
      help: J.col.stock,
      fields: [
        { key: 'stock', label: 'Stock', type: 'text', value: (p) => p.symbol },
        { key: 'sector', label: 'Sector', type: 'enum', value: (p) => p.sector },
        { key: 'cap', label: 'Cap size', type: 'enum', order: ['Large', 'Mid', 'Small'], value: (p) => r(p)?.cap ?? null },
      ],
    },
    { key: 'listed', label: 'Listed', help: J.list.listed, type: 'enum', value: (p) => (p.listed ? 'Listed' : 'Unlisted') },
    { key: 'act', label: '', help: J.trade.squareOff, noSort: true },
    { key: 'account', label: 'Account', help: J.col.account, type: 'enum', value: (p) => p.account },
    { key: 'strategy', label: 'Strategy', help: J.col.strategy, type: 'enum', value: (p) => p.strategy },
    { key: 'bought', label: 'Bought', help: J.col.bought, type: 'date', value: (p) => p.openDate },
    { key: 'days', label: 'Days', align: 'right', help: J.col.days, type: 'number', value: (p) => p.days },
    { key: 'qty', label: 'Shares', align: 'right', help: J.col.qty, type: 'number', value: (p) => p.qty },
    { key: 'cost', label: 'Avg cost', align: 'right', help: J.col.avgCost, type: 'number', unit: '₹', value: (p) => p.avgOpen },
    { key: 'ltp', label: 'Price', align: 'right', help: J.col.ltp, type: 'number', unit: '₹', value: (p) => p.ltp },
    { key: 'value', label: 'Value', align: 'right', help: J.col.value, type: 'number', unit: '₹', value: (p) => p.value },
    { key: 'pnl', label: 'Open P&L', align: 'right', help: J.col.openPnl, type: 'number', unit: '₹', signed: true, value: (p) => p.unrealized },
    { key: 'pnlPct', label: '%', align: 'right', help: J.col.openPnl, type: 'number', unit: '%', signed: true, value: pctOpen },
    { key: 'today', label: 'Today', align: 'right', help: J.col.today, type: 'number', unit: '₹', signed: true, value: (p) => p.dayChange },
    { key: 'booked', label: 'Booked', align: 'right', help: J.col.bookedPart, type: 'number', unit: '₹', signed: true, value: (p) => p.realized || null },
    { key: 'stop', label: 'Stop-loss', align: 'right', help: J.col.stop, type: 'number', unit: '%', value: (p) => p.toStopPct },
    { key: 'target', label: 'Target', align: 'right', help: J.col.target, type: 'number', unit: '%', value: (p) => p.toTargetPct },
    { key: 'atStop', label: 'If stop hit', align: 'right', help: J.col.atStop, type: 'number', unit: '₹', signed: true, value: (p) => p.atStop },
    { key: 'risk', label: 'Risk now', align: 'right', help: J.col.riskNow, type: 'number', unit: '₹', value: (p) => p.riskNow },
    { key: 'r', label: 'R', align: 'right', help: J.col.rNow, type: 'number', signed: true, value: (p) => p.r },
    { key: 'rsiD', label: 'S', align: 'right', help: J.col.rsiS, type: 'number', value: (p) => r(p)?.rsi.d ?? null },
    { key: 'rsiW', label: 'F', align: 'right', help: J.col.rsiF, type: 'number', value: (p) => r(p)?.rsi.w ?? null },
    { key: 'rsiM', label: 'G', align: 'right', help: J.col.rsiG, type: 'number', value: (p) => r(p)?.rsi.m ?? null },
    { key: 'signal', label: 'GFS signal', help: J.col.signal, type: 'enum', order: SIGNAL_ORDER.map((k) => RS_SIGNAL[k]?.label ?? 'No setup'), value: (p) => (r(p) ? (RS_SIGNAL[r(p)!.signal]?.label ?? 'No setup') : null) },
    { key: 'activity', label: 'Activity', help: J.col.activity, type: 'number', value: (p) => (rs.feed?.stocks[p.symbol] ? activityOf(p.symbol, rs.feed.stocks[p.symbol], today).filter((z) => z.d >= week).length : null) },
    { key: 'weight', label: 'Weight', align: 'right', help: J.col.weight, type: 'number', unit: '%', value: (p) => (capital ? ((p.value ?? p.openCost) / capital) * 100 : null) },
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

const EXPOSURE: Array<{ value: JrGroupBy; label: string }> = [
  { value: 'sector', label: 'Sector' },
  { value: 'strategy', label: 'Strategy' },
  { value: 'account', label: 'Account' },
  { value: 'tag', label: 'Setup' },
];

export const heldOf = (p: JrPosition): Held => ({ account: p.account, symbol: p.symbol, qty: p.qty, avg: p.avgOpen, ltp: p.ltp });
/** The row that closes all of a holding at today's price. */
export const squareOffOf = (p: JrPosition): Partial<JrOrderInput> => ({ account: p.account, symbol: p.symbol, strategy: p.strategy, ...unlistedOf(p), action: p.direction === 'LONG' ? 'SELL' : 'BUY', qty: p.qty, price: p.ltp ?? 0 });
/** An unlisted holding's rows stay unlisted (its name isn't looked up). */
const unlistedOf = (p: JrPosition): Partial<JrOrderInput> => (p.listed ? {} : { listed: false });

/** Square off · Buy more · Move SL for a holding (the form opens filled in). */
export function TradeActions({ p, onTrade }: { p: JrPosition; onTrade: (prefill: Partial<JrOrderInput>, held?: Held) => void }) {
  const base = { account: p.account, symbol: p.symbol, strategy: p.strategy, ...unlistedOf(p) };
  return (
    <span className="flex items-center gap-1">
      <Tooltip content={J.trade.squareOff}>
        <button type="button" className="whitespace-nowrap rounded border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25" onClick={() => onTrade(squareOffOf(p), heldOf(p))}>
          Square off
        </button>
      </Tooltip>
      <Tooltip content={J.trade.add}>
        <button type="button" className="whitespace-nowrap rounded border border-bull/60 bg-bull/15 px-1.5 py-0.5 text-[11px] font-medium text-bull hover:bg-bull/25" onClick={() => onTrade({ ...base, action: 'BUY', price: p.ltp ?? 0, stopLoss: p.stop, target: p.target, tags: [...p.tags] }, heldOf(p))}>
          + Buy
        </button>
      </Tooltip>
      <Tooltip content={J.trade.move}>
        <button type="button" className="whitespace-nowrap rounded border border-bear/60 bg-bear/15 px-1.5 py-0.5 text-[11px] font-medium text-bear hover:bg-bear/25" onClick={() => onTrade({ ...base, action: 'MOVE', stopLoss: p.stop, target: p.target }, heldOf(p))}>
          SL
        </button>
      </Tooltip>
    </span>
  );
}

export function Holdings({ d, onTrade, onEdit }: { d: JournalData; onTrade: (prefill: Partial<JrOrderInput>, held?: Held) => void; onEdit: (o: JrOrder) => void }) {
  const editor = useRowEdit(d.settings);
  const open = useMemo(() => d.shown.filter((p) => p.open), [d.shown]);
  const capital = d.summary.capital;
  const fieldNames = useMemo(() => d.settings?.fields.map((f) => f.name) ?? [], [d.settings]);
  // The research dashboard's data for the stocks held (cap, S / F / G RSI, GFS signal, filings & news)
  const heldSymbols = useMemo(() => [...new Set(d.positions.filter((p) => p.open && p.listed).map((p) => p.symbol))].sort(), [d.positions]);
  const rs = useResearch(heldSymbols);
  const cols = useMemo(() => columns(capital, fieldNames, rs, d.today), [capital, fieldNames, rs, d.today]);
  const table = useTable(open, cols, { sort: { key: 'value', desc: true } });
  const [by, setBy] = useState<JrGroupBy>('sector');
  const exposure = useMemo(() => {
    const m = new Map<string, { value: number; pnl: number; n: number }>();
    for (const p of table.rows)
      for (const k of groupKeys(p, by)) {
        const x = m.get(k) ?? m.set(k, { value: 0, pnl: 0, n: 0 }).get(k)!;
        x.value += p.value ?? p.openCost;
        x.pnl += p.unrealized ?? 0;
        x.n++;
      }
    const total = table.rows.reduce((s, p) => s + (p.value ?? p.openCost), 0);
    return { rows: [...m.entries()].sort((a, b) => b[1].value - a[1].value), total };
  }, [table.rows, by]);

  const tableRef = useRef<HTMLTableElement>(null);
  const layout = useColumnLayout('jr-holdings-columns', cols.map((c) => c.key));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Every cell of a holding's row, by column (the columns can be moved). */
  const cellsOf = (p: JrPosition): Record<string, ReactNode> => {
    const op = pctOpen(p);
    const below = p.stop !== null && p.ltp !== null && (p.ltp - p.stop) * (p.direction === 'LONG' ? 1 : -1) <= 0;
    const s = rs.stocks[p.symbol];
    const chk = strategyCheck(p.strategy, s);
    const isOpen = openKey === p.key;
    return {
      count: (
        <td className={clsx(td, 'text-center')}>
          <CountCell counted ids={p.orderIds} editor={editor} help={J.list.countTrade} />
        </td>
      ),
      stock: (
        <td className={clsx(td, 'font-sans')}>
          <Tooltip content={{ title: p.symbol, body: isOpen ? 'Click to close its details.' : 'Click for its details: position, stop-loss → target, GFS, market, what’s coming up, shareholding, filings and news.', note: [s?.name ?? p.name, p.sector, p.direction === 'SHORT' ? 'Sold with none held — see Rows to check' : null].filter(Boolean).join(' · ') || undefined }}>
            <button type="button" onClick={() => setOpenKey(isOpen ? null : p.key)} className="font-medium text-slate-200 hover:text-accent-soft">
              <span className="mr-0.5 text-[9px] text-slate-500">{isOpen ? '▾' : '▸'}</span>
              {p.symbol}
            </button>
          </Tooltip>
          {p.direction === 'SHORT' && <span className="ml-1 text-[10px] text-warn">short</span>}
          <CapTag cap={s?.cap} />
          <span className="ml-1.5 text-[10px] text-slate-500">{p.sector ?? s?.industry ?? ''}</span>
        </td>
      ),
      listed: (
        <td className={clsx(td, 'font-sans')}>
          <ListedCell listed={p.listed} ids={p.orderIds} editor={editor} />
        </td>
      ),
      act: (
        <td className={clsx(td, 'font-sans')}>
          <TradeActions p={p} onTrade={onTrade} />
        </td>
      ),
      account: (
        <td className={clsx(td, 'font-sans')}>
          <PickCell kind="account" value={p.account} settings={d.settings!} ids={p.orderIds} rows={p.orderIds.map((id) => d.ordersById.get(id))} editor={editor} selectClassName={clsx('font-medium', accountTone(p.account, d.accounts))} />
        </td>
      ),
      strategy: (
        <td className={clsx(td, 'font-sans')}>
          <PickCell kind="strategy" value={p.strategy} settings={d.settings!} ids={p.orderIds} rows={p.orderIds.map((id) => d.ordersById.get(id))} editor={editor} />
          {chk && (
            <div className="mt-0.5">
              <Pill tone={chk.tone}>{chk.label}</Pill>
            </div>
          )}
        </td>
      ),
      bought: <td className={clsx(td, 'text-slate-400')}>{shortDate(p.openDate)}</td>,
      days: <td className={clsx(td, 'text-right text-slate-400')}>{p.days}</td>,
      qty: <td className={clsx(td, 'text-right text-slate-200')}>{qty(p.qty)}</td>,
      cost: <td className={clsx(td, 'text-right text-slate-300')}>{price(p.avgOpen)}</td>,
      ltp: (
        <td className={clsx(td, 'text-right text-slate-200')}>
          {price(p.ltp)}
          {p.priceFrom === 'CLOSE' && (
            <Tooltip content={{ title: 'Last stored close', body: 'Kite isn’t logged in — this is the last daily close stored on this computer.' }}>
              <span className="ml-1 text-[9px] text-slate-500">close</span>
            </Tooltip>
          )}
          {p.priceFrom === 'NONE' && !p.listed && (
            <Tooltip content={J.list.unlistedPrice}>
              <span className="ml-1 text-[9px] text-slate-500">unlisted</span>
            </Tooltip>
          )}
          {p.priceFrom === 'NONE' && p.listed && (
            <Tooltip content={{ title: 'No price', body: 'The stock isn’t in the NSE / BSE lists under this symbol (check its spelling in Rows), or no price is stored yet — log in to Kite.' }}>
              <span className="ml-1 text-[9px] text-warn">no price</span>
            </Tooltip>
          )}
        </td>
      ),
      value: <td className={clsx(td, 'text-right text-slate-300')}>{p.value === null ? '—' : inr(p.value, 0)}</td>,
      pnl: (
        <td className={clsx(td, 'text-right font-semibold')}>
          <Pnl v={p.unrealized} />
        </td>
      ),
      pnlPct: <td className={clsx(td, 'text-right', pnlClass(op))}>{pct(op, 1)}</td>,
      today: (
        <td className={clsx(td, 'text-right')}>
          <Pnl v={p.dayChange} />
        </td>
      ),
      booked: <td className={clsx(td, 'text-right')}>{p.realized ? <Pnl v={p.realized} /> : <span className="text-slate-600">—</span>}</td>,
      stop: (
        <td className={clsx(td, 'text-right')}>
          {p.stop === null ? (
            <span className="text-warn">none</span>
          ) : (
            <>
              <span className="text-slate-300">{price(p.stop)}</span>
              <span className={clsx('ml-1 text-[10px]', below ? 'text-bear' : p.toStopPct !== null && Math.abs(p.toStopPct) <= 3 ? 'text-warn' : 'text-slate-500')}>{below ? 'hit' : pct(p.toStopPct, 1)}</span>
            </>
          )}
        </td>
      ),
      target: (
        <td className={clsx(td, 'text-right')}>
          {p.target === null ? (
            <span className="text-slate-600">—</span>
          ) : (
            <>
              <span className="text-slate-300">{price(p.target)}</span>
              <span className={clsx('ml-1 text-[10px]', p.toTargetPct !== null && p.toTargetPct <= 0 ? 'text-bull' : 'text-slate-500')}>{p.toTargetPct !== null && p.toTargetPct <= 0 ? 'reached' : pct(p.toTargetPct, 1)}</span>
            </>
          )}
        </td>
      ),
      atStop: (
        <td className={clsx(td, 'text-right')}>
          <Pnl v={p.atStop} />
        </td>
      ),
      risk: (
        <td className={clsx(td, 'text-right text-slate-300')}>
          {p.riskNow === null ? '—' : inr(p.riskNow, 0)}
          {p.riskNow !== null && d.capitals.get(p.account) ? <span className="ml-1 text-[10px] text-slate-500">{num((p.riskNow / d.capitals.get(p.account)!) * 100, 2)}%</span> : null}
        </td>
      ),
      r: <td className={clsx(td, 'text-right', pnlClass(p.r))}>{rText(p.r)}</td>,
      rsiD: <RsiCell s={s} k="d" />,
      rsiW: <RsiCell s={s} k="w" />,
      rsiM: <RsiCell s={s} k="m" />,
      signal: (
        <td className={td}>
          <SignalPill signal={s?.signal} />
        </td>
      ),
      activity: (
        <td className={clsx(td, 'text-[11px]')}>
          <ActivityCell sym={p.symbol} rs={rs} today={d.today} />
        </td>
      ),
      weight: <td className={clsx(td, 'text-right text-slate-300')}>{capital ? `${num(((p.value ?? p.openCost) / capital) * 100, 1)}%` : '—'}</td>,
      tags: <td className={clsx(td, 'font-sans text-[11px] text-slate-400')}>{[...p.tags, ...Object.values(p.fields)].join(' · ') || '—'}</td>,
    };
  };

  const csv = () =>
    downloadCsv(
      'journal-holdings.csv',
      ['Stock', 'Name', 'Sector', 'Listed', 'Account', 'Strategy', 'Setups', 'Bought', 'Days', 'Shares', 'Avg cost', 'Price', 'Price from', 'Value', 'Open P&L', 'Open %', 'Today', 'Booked', 'Stop-loss', 'To stop %', 'Target', 'To target %', 'If stop hit', 'Risk now', 'R', 'Cap', 'S (daily RSI)', 'F (weekly RSI)', 'G (monthly RSI)', 'GFS signal'],
      table.rows.map((p) => [p.symbol, p.name ?? '', p.sector ?? '', p.listed ? 'Listed' : 'Unlisted', p.account, p.strategy ?? '', p.tags.join(', '), p.openDate, p.days, p.qty, p.avgOpen ?? '', p.ltp ?? '', p.priceFrom, p.value ?? '', p.unrealized ?? '', pctOpen(p) ?? '', p.dayChange ?? '', p.realized, p.stop ?? '', p.toStopPct ?? '', p.target ?? '', p.toTargetPct ?? '', p.atStop ?? '', p.riskNow ?? '', p.r ?? '', rs.stocks[p.symbol]?.cap ?? '', rs.stocks[p.symbol]?.rsi.d ?? '', rs.stocks[p.symbol]?.rsi.w ?? '', rs.stocks[p.symbol]?.rsi.m ?? '', rs.stocks[p.symbol] ? (RS_SIGNAL[rs.stocks[p.symbol]!.signal]?.label ?? 'No setup') : '']),
    );

  return (
    <div className="flex flex-col gap-4">
      {d.settings && <FundsPanel d={d} />}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Holdings</h3>
          <InfoTip content={J.tabs.holdings} />
          <span className="text-xs text-slate-400">
            {open.length} position{open.length === 1 ? '' : 's'} · cost {compactInr(d.summary.invested)} · worth {compactInr(d.summary.value)} ·{' '}
            <span className={pnlClass(d.summary.unrealized)}>{d.summary.unrealized >= 0 ? '+' : ''}{compactInr(d.summary.unrealized)}</span>
          </span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[10px] text-slate-500 lg:inline">Drag a column header to move it · drag its right edge to resize</span>
            <ResetColumns layout={layout} />
            <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'The holdings in the list (filters applied).' }} />
          </div>
        </div>
        <div ref={scrollRef} className="overflow-x-auto">
          <FilterSummary table={table} noun="holdings" />
          {editor.error && <p className="px-4 py-1 text-xs text-bear">{editor.error.message}</p>}
          <table ref={tableRef} className={clsx('text-xs', layout.fixed ? 'table-fixed [&_td]:overflow-hidden [&_td]:text-ellipsis' : 'w-full')} style={layout.fixed ? { width: layout.total } : undefined}>
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <LayoutHeads table={table} layout={layout} tableRef={tableRef} labels={RSI_LABELS} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.map((p) => {
                const cells = cellsOf(p);
                return (
                  <Fragment key={p.key}>
                    <tr className={clsx('hover:bg-ink-800/40', openKey === p.key && 'bg-accent/5')}>
                      {layout.order.map((k) => (
                        <Fragment key={k}>{cells[k] ?? <td className={td} />}</Fragment>
                      ))}
                    </tr>
                    {openKey === p.key && (
                      <tr>
                        <td colSpan={layout.order.length} className="p-0">
                          {/* Kept to the visible width, so it doesn't run off with a wide table */}
                          <div className="sticky left-0" style={{ width: viewW || undefined }}>
                            <StockDetail p={p} rs={rs} today={d.today} accounts={d.accounts} rows={p.orderIds.flatMap((id) => d.ordersById.get(id) ?? [])} onEdit={onEdit} onClose={() => setOpenKey(null)} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!open.length && (
                <tr>
                  <td colSpan={cols.length} className="py-8 text-center text-slate-500">
                    Nothing held in the accounts shown. Add a Buy (Add trade) or link your Google Form (Setup).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {heldSymbols.length > 0 && <ActivitySection symbols={heldSymbols} rs={rs} today={d.today} />}

      <NotCounted d={d} editor={editor} />

      {open.length > 0 && (
        <section className="card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">Where the money is</h3>
            <InfoTip content={{ title: 'Where the money is', body: 'The holdings’ value split by sector, strategy, account or setup — to see what you’re heavy in.' }} />
            <div className="ml-auto">
              <Segmented label="Split by" value={by} onChange={setBy} options={EXPOSURE.map((e) => ({ value: e.value, label: e.label, help: { title: `By ${e.label.toLowerCase()}`, body: `The holdings’ value per ${e.label.toLowerCase()}.` } }))} />
            </div>
          </div>
          <ul className="flex flex-col gap-1.5 text-xs">
            {exposure.rows.map(([k, x]) => {
              const w = exposure.total ? (x.value / exposure.total) * 100 : 0;
              return (
                <li key={k} className="flex items-center gap-2">
                  <span className="w-40 truncate text-slate-300">{k}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded bg-ink-800">
                    <div className="h-full rounded bg-accent/70" style={{ width: `${w}%` }} />
                  </div>
                  <span className="w-14 text-right tabular-nums text-slate-200">{num(w, 1)}%</span>
                  <span className="w-20 text-right tabular-nums text-slate-400">{compactInr(x.value)}</span>
                  <span className={clsx('w-20 text-right tabular-nums', pnlClass(x.pnl))}>{x.pnl >= 0 ? '+' : ''}{compactInr(x.pnl)}</span>
                  <span className="w-16 text-right text-[11px] text-slate-500">{x.n} stock{x.n === 1 ? '' : 's'}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

const offColumns: Column<JrPosition>[] = [
  { key: 'count', label: 'Count', help: J.list.countTrade, noSort: true },
  { key: 'stock', label: 'Stock', help: J.col.stock, type: 'text', value: (p) => p.symbol },
  { key: 'listed', label: 'Listed', help: J.list.listed, type: 'enum', value: (p) => (p.listed ? 'Listed' : 'Unlisted') },
  { key: 'account', label: 'Account', help: J.col.account, type: 'enum', value: (p) => p.account },
  { key: 'strategy', label: 'Strategy', help: J.col.strategy, type: 'enum', value: (p) => p.strategy },
  { key: 'bought', label: 'Bought', help: J.col.bought, type: 'date', value: (p) => p.openDate },
  { key: 'qty', label: 'Shares', align: 'right', help: J.col.qty, type: 'number', value: (p) => p.qty },
  { key: 'cost', label: 'Avg cost', align: 'right', help: J.col.avgCost, type: 'number', unit: '₹', value: (p) => p.avgOpen },
  { key: 'invested', label: 'Cost', align: 'right', help: { title: 'Cost', body: 'Shares × average cost.' }, type: 'number', unit: '₹', value: (p) => p.openCost },
  { key: 'value', label: 'Value', align: 'right', help: J.col.value, type: 'number', unit: '₹', value: (p) => p.value },
  { key: 'pnl', label: 'Open P&L', align: 'right', help: J.col.openPnl, type: 'number', unit: '₹', signed: true, value: (p) => p.unrealized },
];

/** Holdings unticked: kept, left out of every figure — tick one to count it again. */
function NotCounted({ d, editor }: { d: JournalData; editor: ReturnType<typeof useRowEdit> }) {
  const off = useMemo(() => d.offShown.filter((p) => p.open), [d.offShown]);
  const table = useTable(off, offColumns, { sort: { key: 'invested', desc: true } });
  if (!off.length) return null;
  const cost = off.reduce((a, p) => a + p.openCost, 0);
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Not counted</h3>
        <InfoTip content={J.list.notCounted} />
        <span className="text-xs text-slate-400">
          {off.length} holding{off.length === 1 ? '' : 's'} · cost {compactInr(cost)} · left out of every figure
        </span>
      </div>
      <div className="overflow-x-auto">
        <FilterSummary table={table} noun="holdings" />
        <table className="w-full text-xs">
          <thead className="bg-ink-850 text-[10px] text-slate-500">
            <Heads table={table} />
          </thead>
          <tbody className="divide-y divide-ink-700/50">
            <NoMatchRow table={table} colSpan={offColumns.length} />
            {table.rows.map((p) => (
              <tr key={p.key} className="text-slate-400 hover:bg-ink-800/40">
                <td className={clsx(td, 'text-center')}>
                  <CountCell counted={false} ids={p.orderIds} editor={editor} help={{ ...J.list.countTrade, body: 'Tick to count this holding (all its rows) in every figure again.' }} />
                </td>
                <td className={clsx(td, 'font-sans font-medium text-slate-300')}>{p.symbol}</td>
                <td className={clsx(td, 'font-sans')}>
                  <ListedCell listed={p.listed} ids={p.orderIds} editor={editor} />
                </td>
                <td className={clsx(td, 'font-sans')}>{p.account}</td>
                <td className={clsx(td, 'font-sans')}>{p.strategy ?? '—'}</td>
                <td className={td}>{shortDate(p.openDate)}</td>
                <td className={clsx(td, 'text-right')}>{qty(p.qty)}</td>
                <td className={clsx(td, 'text-right')}>{price(p.avgOpen)}</td>
                <td className={clsx(td, 'text-right')}>{inr(p.openCost, 0)}</td>
                <td className={clsx(td, 'text-right')}>{p.value === null ? '—' : inr(p.value, 0)}</td>
                <td className={clsx(td, 'text-right')}>
                  <Pnl v={p.unrealized} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
