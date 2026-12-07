'use client';

/**
 * Charges: what the trades cost on top of the price — brokerage, DP charges, taxes and other charges — per account,
 * worked out from the rows at the standard rates (the statutory ones the same at every broker; brokerage and DP each
 * account's broker's). For the accounts, strategies, setups and period picked above.
 */
import { useMemo } from 'react';
import clsx from 'clsx';
import { brokerPreset, JR_BROKERS, JR_STATUTORY, noCharges, addCharges, ratesOf, type JrAccountCharges, type JrBrokerage, type JrChargeLine, type JrCharges } from '@/shared/journal';
import { FilterSummary, NoMatchRow, useTable, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { StatCard } from '../components/ui';
import { NumberInput } from '../components/form';
import { downloadCsv, inr, num } from '../equity/format';
import { J } from './help';
import { CsvButton, Heads, Pnl, td } from './parts';
import type { JournalData } from './useJournal';

/** A trade's (or rows') charges, ₹. */
export const chargesOfRows = (ids: readonly string[], m: ReadonlyMap<string, JrCharges>) => ids.reduce((s, id) => s + (m.get(id)?.total ?? 0), 0);

const inView = (d: string, v: JournalData['view']) => (!v.from || d >= v.from) && (!v.to || d <= v.to);

export interface AccountCharges {
  account: string;
  charges: JrCharges;
  /** Profit booked in the period. */
  booked: number;
}

/** The charges of the rows dated in the period, of the trades the filters keep — per account and in all. */
export function useChargesView(d: JournalData) {
  return useMemo(() => {
    const m = new Map<string, AccountCharges>();
    for (const p of d.shown) {
      const a = m.get(p.account) ?? m.set(p.account, { account: p.account, charges: noCharges(), booked: 0 }).get(p.account)!;
      for (const id of p.orderIds) {
        const o = d.ordersById.get(id);
        const c = d.charges.get(id);
        if (o && c && inView(o.date, d.view)) addCharges(a.charges, c);
      }
      a.booked += p.booked.reduce((s, b) => s + (inView(b.date, d.view) ? b.pnl : 0), 0);
    }
    const order = new Map(d.accounts.map((a, i) => [a, i]));
    const accounts = [...m.values()].filter((a) => a.charges.total > 0 || a.booked !== 0).sort((a, b) => (order.get(a.account) ?? 99) - (order.get(b.account) ?? 99));
    const total: AccountCharges = { account: 'Total', charges: noCharges(), booked: 0 };
    for (const a of accounts) {
      addCharges(total.charges, a.charges);
      total.booked += a.booked;
    }
    return { accounts, total };
  }, [d.shown, d.ordersById, d.charges, d.view, d.accounts]);
}

type Group = 'Brokerage' | 'DP charges' | 'Taxes & other charges';
const LINES: Array<{ key: JrChargeLine; label: string; group: Group }> = [
  { key: 'brokerage', label: 'Brokerage', group: 'Brokerage' },
  { key: 'dp', label: 'Broker’s DP charges', group: 'DP charges' },
  { key: 'cdsl', label: 'CDSL DP charges', group: 'DP charges' },
  { key: 'buybackDp', label: 'Buyback DP charges', group: 'DP charges' },
  { key: 'stt', label: 'STT', group: 'Taxes & other charges' },
  { key: 'exchange', label: 'Exchange transaction charges', group: 'Taxes & other charges' },
  { key: 'sebi', label: 'SEBI charges', group: 'Taxes & other charges' },
  { key: 'stamp', label: 'Stamp duty', group: 'Taxes & other charges' },
  { key: 'ipft', label: 'IPFT charges', group: 'Taxes & other charges' },
  { key: 'gst', label: 'GST', group: 'Taxes & other charges' },
];
const GROUPS: Group[] = ['Brokerage', 'DP charges', 'Taxes & other charges'];

const pctText = (x: number) => `${+(x * 100).toFixed(5)}%`;
const rupee = (x: number) => `₹${+x.toFixed(2)}`;
export const brokerageText = (b: JrBrokerage) => (b.pct > 0 ? `${+b.pct.toFixed(4)}%${b.max !== null ? ` up to ₹${b.max}` : ''}${b.min !== null ? `, at least ₹${b.min}` : ''} per order` : '₹0');

/** The statutory rate of each line (same at every broker). */
const STATUTORY: Partial<Record<JrChargeLine, string>> = {
  stt: `${pctText(JR_STATUTORY.sttDelivery)} of buys and sells · same-day: ${pctText(JR_STATUTORY.sttIntradaySell)} of the sell`,
  exchange: `NSE ${pctText(JR_STATUTORY.exchangeNse)} · BSE ${pctText(JR_STATUTORY.exchangeBse)}`,
  sebi: `₹${JR_STATUTORY.sebi * 1e7} per crore`,
  stamp: `${pctText(JR_STATUTORY.stampDelivery)} of buys · same-day: ${pctText(JR_STATUTORY.stampIntraday)}`,
  ipft: JR_STATUTORY.ipft ? pctText(JR_STATUTORY.ipft) : '₹0',
  gst: `${JR_STATUTORY.gst * 100}% of brokerage + exchange + SEBI + DP charges`,
};
/** An account's own rate of a line. */
export function accountRate(r: JrAccountCharges, k: JrChargeLine): string {
  if (k === 'brokerage') return r.delivery.pct === r.intraday.pct && r.delivery.max === r.intraday.max && r.delivery.min === r.intraday.min ? brokerageText(r.delivery) : `${brokerageText(r.delivery)} · same-day ${brokerageText(r.intraday)}`;
  if (k === 'dp') return `${rupee(r.dp)} per stock sold`;
  if (k === 'cdsl') return `${rupee(r.cdsl)} per stock sold`;
  if (k === 'buybackDp') return `${rupee(r.buybackDp)} per buyback`;
  return STATUTORY[k] ?? '';
}

interface Line {
  key: JrChargeLine;
  label: string;
  group: Group;
  rate: string;
  amounts: Record<string, number>;
  total: number;
  pct: number | null;
}

export function Charges({ d, onSetup }: { d: JournalData; onSetup: () => void }) {
  const view = useChargesView(d);
  const settings = d.settings!;
  const accountOf = useMemo(() => new Map(settings.accounts.map((a) => [a.name, a])), [settings]);
  const names = view.accounts.map((a) => a.account);
  const rates = useMemo(() => new Map(view.accounts.map((a) => [a.account, ratesOf(accountOf.get(a.account))])), [view.accounts, accountOf]);
  const t = view.total.charges;
  const lines: Line[] = useMemo(
    () =>
      LINES.map((l) => {
        const own = STATUTORY[l.key];
        const perAccount = [...rates.entries()].map(([n, r]) => `${n}: ${accountRate(r, l.key)}`);
        return {
          ...l,
          rate: own ?? ([...new Set([...rates.values()].map((r) => accountRate(r, l.key)))].length === 1 && rates.size ? accountRate([...rates.values()][0]!, l.key) : perAccount.join(' · ')),
          amounts: Object.fromEntries(view.accounts.map((a) => [a.account, a.charges[l.key]])),
          total: t[l.key],
          pct: t.turnover ? (t[l.key] / t.turnover) * 100 : null,
        };
      }),
    [view, rates, t],
  );
  const cols: Column<Line>[] = useMemo(
    () => [
      { key: 'charge', label: 'Charge', help: J.charges.line, type: 'text', value: (l) => l.label },
      { key: 'group', label: 'Kind', help: J.charges.group, type: 'enum', value: (l) => l.group, order: GROUPS },
      { key: 'rate', label: 'Rate', help: J.charges.rate, noSort: true },
      ...view.accounts.map((a): Column<Line> => ({ key: `a:${a.account}`, label: a.account, align: 'right', help: { title: a.account, body: `What ${a.account} paid in the period (${brokerPreset(accountOf.get(a.account)?.broker)?.name ?? 'own'} rates).` }, type: 'number', unit: '₹', value: (l) => l.amounts[a.account] ?? 0 })),
      { key: 'total', label: 'Total', align: 'right', help: J.charges.total, type: 'number', unit: '₹', value: (l) => l.total },
      { key: 'pct', label: '% of turnover', align: 'right', help: J.charges.pct, type: 'number', unit: '%', value: (l) => l.pct },
    ],
    [view.accounts, accountOf],
  );
  const table = useTable(lines, cols);
  const noBroker = names.filter((n) => !accountOf.get(n)?.charges && !brokerPreset(accountOf.get(n)?.broker));
  const after = view.total.booked - t.total;

  const csv = () =>
    downloadCsv(
      'journal-charges.csv',
      ['Charge', 'Kind', 'Rate', ...names, 'Total', '% of turnover'],
      [
        ...table.rows.map((l) => [l.label, l.group, l.rate, ...names.map((n) => (l.amounts[n] ?? 0).toFixed(2)), l.total.toFixed(2), l.pct === null ? '' : l.pct.toFixed(5)]),
        ['Total charges', '', '', ...view.accounts.map((a) => a.charges.total.toFixed(2)), t.total.toFixed(2), t.turnover ? ((t.total / t.turnover) * 100).toFixed(5) : ''],
        ['Turnover', '', '', ...view.accounts.map((a) => a.charges.turnover.toFixed(2)), t.turnover.toFixed(2), ''],
        ['Booked P&L', '', '', ...view.accounts.map((a) => a.booked.toFixed(2)), view.total.booked.toFixed(2), ''],
        ['Booked after charges', '', '', ...view.accounts.map((a) => (a.booked - a.charges.total).toFixed(2)), after.toFixed(2), ''],
      ],
    );

  const foot = (label: string, help: { title: string; body: string }, value: (a: AccountCharges) => number, opts: { pnl?: boolean; pct?: number | null; strong?: boolean } = {}) => (
    <tr className={clsx('bg-ink-850/60', opts.strong && 'font-semibold')}>
      <td className={clsx(td, 'font-sans text-slate-200')} colSpan={3}>
        <Tooltip content={help}>
          <span>{label}</span>
        </Tooltip>
      </td>
      {view.accounts.map((a) => (
        <td key={a.account} className={clsx(td, 'text-right text-slate-200')}>
          {opts.pnl ? <Pnl v={value(a)} digits={2} /> : inr(value(a), 2)}
        </td>
      ))}
      <td className={clsx(td, 'text-right text-slate-100')}>{opts.pnl ? <Pnl v={value(view.total)} digits={2} /> : inr(value(view.total), 2)}</td>
      <td className={clsx(td, 'text-right text-slate-400')}>{opts.pct === undefined || opts.pct === null ? '' : `${num(opts.pct, 3)}%`}</td>
    </tr>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Charges" value={inr(t.total, 0)} hint={t.turnover ? `${num((t.total / t.turnover) * 100, 3)}% of the turnover` : 'no buys or sells in the period'} help={J.charges.totalCard} />
        <StatCard label="Turnover" value={inr(t.turnover, 0)} hint="buys + sells on the exchange" help={J.charges.turnover} />
        <StatCard label="Booked" value={<Pnl v={view.total.booked} />} hint={view.total.booked ? `charges are ${num((t.total / Math.abs(view.total.booked)) * 100, 1)}% of it` : undefined} help={J.stat.booked} />
        <StatCard label="Booked after charges" value={<Pnl v={after} />} tone={after > 0 ? 'bull' : after < 0 ? 'bear' : undefined} hint="booked − every charge in the period" help={J.charges.after} />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Charges</h3>
          <InfoTip content={J.tabs.charges} />
          <span className="text-xs text-slate-400">brokerage · DP charges · taxes and other charges — for the accounts and period picked above</span>
          <div className="ml-auto">
            <CsvButton onClick={csv} help={{ title: 'Download CSV', body: 'Each charge per account, with the totals, turnover and P&L after charges.' }} />
          </div>
        </div>
        {noBroker.length > 0 && (
          <p className="px-4 pb-2 text-xs text-warn">
            No brokerage / DP rates for {noBroker.join(', ')} — only the statutory charges are counted.{' '}
            <Tooltip content={J.charges.setRates}>
              <button type="button" className="underline" onClick={onSetup}>
                Set its rates in Setup
              </button>
            </Tooltip>
          </p>
        )}
        <div className="overflow-x-auto">
          <FilterSummary table={table} noun="charges" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={table} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={table} colSpan={cols.length} />
              {table.rows.map((l) => (
                <tr key={l.key} className="hover:bg-ink-800/40">
                  <td className={clsx(td, 'font-sans text-slate-200')}>
                    <Tooltip content={J.charges.lines[l.key]}>
                      <span>{l.label}</span>
                    </Tooltip>
                  </td>
                  <td className={clsx(td, 'font-sans text-slate-500')}>{l.group}</td>
                  <td className={clsx(td, 'max-w-[26rem] whitespace-normal font-sans text-[11px] text-slate-400')}>{l.rate}</td>
                  {view.accounts.map((a) => (
                    <td key={a.account} className={clsx(td, 'text-right text-slate-300')}>
                      {inr(l.amounts[a.account] ?? 0, 2)}
                    </td>
                  ))}
                  <td className={clsx(td, 'text-right text-slate-100')}>{inr(l.total, 2)}</td>
                  <td className={clsx(td, 'text-right text-slate-400')}>{l.pct === null ? '—' : `${num(l.pct, 4)}%`}</td>
                </tr>
              ))}
              {!view.accounts.length && (
                <tr>
                  <td colSpan={cols.length} className="py-8 text-center text-slate-500">
                    No buys or sells in the accounts and period picked.
                  </td>
                </tr>
              )}
            </tbody>
            {view.accounts.length > 0 && (
              <tfoot className="divide-y divide-ink-700/50 border-t border-ink-700">
                {foot('Total charges', J.charges.total, (a) => a.charges.total, { strong: true, pct: t.turnover ? (t.total / t.turnover) * 100 : null })}
                {foot('Turnover', J.charges.turnover, (a) => a.charges.turnover)}
                {foot('Booked P&L', J.stat.booked, (a) => a.booked, { pnl: true })}
                {foot('Booked after charges', J.charges.after, (a) => a.booked - a.charges.total, { pnl: true, strong: true })}
              </tfoot>
            )}
          </table>
        </div>
        <p className="px-4 py-2 text-[11px] text-slate-500">
          STT, stamp duty, exchange, SEBI, IPFT and GST are the same at every broker. Brokerage and DP charges are each account’s broker’s (Setup → Accounts). Shares bought and sold the same day count as intraday; IPO allotments cost nothing; a buyback pays STT and its DP charge.
        </p>
      </section>
    </div>
  );
}

/** Setup → Accounts: an account's brokerage and DP charges, inline (its broker's filled in). */
export function AccountRates({ broker, value, onChange }: { broker: string | null; value: JrAccountCharges | null | undefined; onChange: (v: JrAccountCharges | null) => void }) {
  const preset = brokerPreset(broker);
  const r = value ?? preset?.rates ?? null;
  const cur = r ?? { delivery: { pct: 0, max: null, min: null }, intraday: { pct: 0, max: null, min: null }, dp: 0, cdsl: JR_STATUTORY.cdsl, buybackDp: 0 };
  const set = (p: Partial<JrAccountCharges>) => onChange({ ...cur, ...p });
  const money = (v: number) => (v > 0 ? v : null);
  const n = 'input w-16 py-0.5 text-[11px] tabular-nums';
  const brk = (k: 'delivery' | 'intraday', label: string, help: typeof J.charges.delivery) => (
    <Tooltip content={help}>
      <span className="flex items-center gap-1">
        {label}
        <NumberInput label={`${label} %`} className={n} min={0} max={5} step={0.01} value={cur[k].pct} onChange={(pct) => set({ [k]: { ...cur[k], pct } })} />%
        up to ₹<NumberInput label={`${label} cap`} className={n} min={0} step={1} placeholder="none" value={cur[k].max} onChange={(v) => set({ [k]: { ...cur[k], max: money(v) } })} />
        at least ₹<NumberInput label={`${label} floor`} className={n} min={0} step={1} placeholder="none" value={cur[k].min} onChange={(v) => set({ [k]: { ...cur[k], min: money(v) } })} />
      </span>
    </Tooltip>
  );
  return (
    <div className="ml-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-l border-ink-700 pl-3 text-[11px] text-slate-400">
      <span className="flex items-center gap-1 text-slate-500">
        Brokerage & DP <InfoTip content={J.charges.rates} />
      </span>
      {Object.keys(JR_BROKERS).map((b) => (
        <Tooltip key={b} content={{ ...J.charges.preset, title: `${b}’s rates`, body: `${J.charges.preset.body} ${accountRate(JR_BROKERS[b]!, 'brokerage')} · DP ₹${JR_BROKERS[b]!.dp} + CDSL ₹${JR_BROKERS[b]!.cdsl}.` }}>
          <button type="button" className={clsx('rounded border px-1.5 py-0.5', !value && preset?.name === b ? 'border-accent/60 text-slate-200' : 'border-ink-700 hover:border-ink-600')} onClick={() => onChange(preset?.name === b ? null : { ...JR_BROKERS[b]! })}>
            {b}
          </button>
        </Tooltip>
      ))}
      {!r && <span className="text-warn">no rates — only statutory charges count</span>}
      {brk('delivery', 'Delivery', J.charges.delivery)}
      {brk('intraday', 'Same day', J.charges.intraday)}
      <Tooltip content={J.charges.dpRate}>
        <span className="flex items-center gap-1">
          DP ₹<NumberInput label="DP charge" className={n} min={0} step={0.25} value={cur.dp} onChange={(dp) => set({ dp })} />
        </span>
      </Tooltip>
      <Tooltip content={J.charges.cdslRate}>
        <span className="flex items-center gap-1">
          + CDSL ₹<NumberInput label="CDSL charge" className={n} min={0} step={0.25} value={cur.cdsl} onChange={(cdsl) => set({ cdsl })} />
        </span>
      </Tooltip>
      <Tooltip content={J.charges.buybackRate}>
        <span className="flex items-center gap-1">
          Buyback ₹<NumberInput label="Buyback DP charge" className={n} min={0} step={0.25} value={cur.buybackDp} onChange={(buybackDp) => set({ buybackDp })} />
        </span>
      </Tooltip>
      <span className="text-slate-500">+ 18% GST</span>
    </div>
  );
}
