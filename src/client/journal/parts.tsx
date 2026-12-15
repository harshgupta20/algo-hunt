'use client';

/** Small pieces the Journal's tabs share: table cell styles, header row, money and % cells, the CSV button. */
import clsx from 'clsx';
import { Download } from 'lucide-react';
import { ColumnHead, type Table } from '../components/table/ColumnFilters';
import { Tooltip, type TooltipContent } from '../components/Tooltip';
import { pct, pnlClass } from '../equity/format';
import { inr, rupees } from './hide';

/** Each account its own colour (by its place in the list: Groww, Zerodha …) — the same everywhere in the Journal. */
const ACCOUNT_TONES = [
  'border-sky-500/50 bg-sky-500/15 text-sky-300',
  'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  'border-violet-500/50 bg-violet-500/15 text-violet-300',
  'border-amber-500/50 bg-amber-500/15 text-amber-300',
  'border-rose-500/50 bg-rose-500/15 text-rose-300',
  'border-teal-500/50 bg-teal-500/15 text-teal-300',
  'border-fuchsia-500/50 bg-fuchsia-500/15 text-fuchsia-300',
  'border-lime-500/50 bg-lime-500/15 text-lime-300',
];
export function accountTone(name: string, accounts: readonly string[]): string {
  let i = accounts.indexOf(name);
  if (i < 0) i = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);
  return ACCOUNT_TONES[i % ACCOUNT_TONES.length]!;
}

/** An account's name as a coloured tag. */
export const AccountTag = ({ name, accounts }: { name: string; accounts: readonly string[] }) => (
  <span className={clsx('inline-block whitespace-nowrap rounded border px-1.5 py-px font-sans text-[11px] font-medium', accountTone(name, accounts))}>{name}</span>
);

export const th = 'px-2.5 py-2 font-medium whitespace-nowrap text-left uppercase tracking-wide';
export const td = 'px-2.5 py-1.5 whitespace-nowrap align-middle tabular-nums';

export const Heads = <T,>({ table }: { table: Table<T> }) => (
  <tr>
    {table.columns.map((c) => (
      <ColumnHead key={c.key} table={table} k={c.key} className={th} />
    ))}
  </tr>
);

/** "+₹12,340" in green / "−₹2,100" in red. */
export const signed = (n: number | null | undefined, digits = 0) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n > 0 ? `+${inr(n, digits)}` : inr(n, digits));
/** Exact, with paise: "+₹64,967.06" / "−₹640.80". */
export const signedRupees = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n > 0 ? `+${rupees(n)}` : rupees(n));

export function Pnl({ v, p, className, digits = 0, exact }: { v: number | null | undefined; p?: number | null; className?: string; digits?: number; /** ₹ and paise, always two decimals. */ exact?: boolean }) {
  return (
    <span className={clsx(pnlClass(v), className)}>
      {exact ? signedRupees(v) : signed(v, digits)}
      {p !== undefined && p !== null && <span className="ml-1 text-[10px] opacity-80">{pct(p, 1)}</span>}
    </span>
  );
}

export function CsvButton({ onClick, help }: { onClick: () => void; help: TooltipContent }) {
  return (
    <Tooltip content={help}>
      <button type="button" className="btn-ghost py-1 text-[11px]" onClick={onClick}>
        <Download className="h-3.5 w-3.5" /> CSV
      </button>
    </Tooltip>
  );
}

/** "1 : 2.5" */
export const rr = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `1 : ${n >= 10 ? n.toFixed(0) : n.toFixed(1)}`);
/** "+1.4R" */
export const rText = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}R`);
