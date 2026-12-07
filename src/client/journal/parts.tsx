'use client';

/** Small pieces the Journal's tabs share: table cell styles, header row, money and % cells, the CSV button. */
import clsx from 'clsx';
import { Download } from 'lucide-react';
import { ColumnHead, type Table } from '../components/table/ColumnFilters';
import { Tooltip, type TooltipContent } from '../components/Tooltip';
import { pct, pnlClass } from '../equity/format';
import { inr, rupees } from './hide';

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
