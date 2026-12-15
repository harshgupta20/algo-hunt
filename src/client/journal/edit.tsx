'use client';

/**
 * Changing a row's (or a whole trade's) account and strategy right in the tables: a small dropdown in the cell, with
 * "+ New …" to add a name to your list on the spot. Sheet rows keep the sheet's values — the change is laid over them.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { normName, type JrOrder, type JrOrderInput, type JrRowEdit, type JrSettings } from '@/shared/journal';
import { Tooltip, type TooltipContent } from '../components/Tooltip';
import { uid } from '../equity/format';
import { jrApi } from './api';
import { J } from './help';
import { JR_STATE_KEY } from './useJournal';

export function useRowEdit(settings: JrSettings | null) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: ({ ids, edit }: { ids: string[]; edit: JrRowEdit }) => jrApi.editRows(ids, edit),
    onSettled: () => qc.invalidateQueries({ queryKey: JR_STATE_KEY }),
  });
  /** Adds a new account / strategy to Setup's list (when it isn't there yet). */
  const addName = async (kind: 'account' | 'strategy', name: string) => {
    if (!settings) return;
    const list = kind === 'account' ? settings.accounts : settings.strategies;
    if (list.some((x) => [x.name, ...x.aliases].some((n) => normName(n) === normName(name)))) return;
    const item = { id: uid(), name, aliases: [], archived: false };
    const next = kind === 'account' ? { ...settings, accounts: [...settings.accounts, { ...item, broker: null, capital: null }] } : { ...settings, strategies: [...settings.strategies, item] };
    qc.setQueryData(JR_STATE_KEY, await jrApi.saveSettings(next));
  };
  return {
    edit: (ids: string[], edit: JrRowEdit) => m.mutate({ ids, edit }),
    addName,
    pending: m.isPending,
    error: m.error as Error | null,
  };
}

const LABEL: Record<keyof JrOrderInput, string> = {
  date: 'Date',
  account: 'Account',
  action: 'Action',
  symbol: 'Stock',
  qty: 'Qty',
  price: 'Price',
  stopLoss: 'Stop loss',
  target: 'Target',
  strategy: 'Strategy',
  tags: 'Setups',
  fields: 'Your dropdowns',
  comments: 'Comments',
  listed: 'Listed',
  counted: 'Counted',
  via: 'Order type',
};
const show = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join(', ') || '—' : typeof v === 'object' ? Object.entries(v as Record<string, string>).map(([k, x]) => `${k}: ${x}`).join(', ') || '—' : String(v);

/** A sheet row changed here: each change as "Qty 10 → 12" (the sheet's value → the journal's). */
export function sheetChanges(o: JrOrder): string[] {
  if (!o.edited || !o.sheet) return [];
  const value = (k: keyof JrOrderInput, v: unknown) => (k === 'listed' ? ((v ?? true) ? 'listed' : 'unlisted') : k === 'counted' ? ((v ?? true) ? 'on' : 'off') : k === 'via' ? (v === 'IPO' ? 'IPO allotment' : v === 'BUYBACK' ? 'buyback' : 'exchange') : show(v));
  return (Object.keys(o.edited) as Array<keyof JrOrderInput>).filter((k) => k in LABEL).map((k) => `${LABEL[k]} ${value(k, o.sheet![k])} → ${value(k, o[k])}`);
}

const NEW = '\u0000new';
const NONE = '\u0000none';

/**
 * The account or strategy of a row / trade as a dropdown. `sheet`: what the Google Sheet says when it was changed
 * here (undefined: not changed here).
 */
export function PickCell({
  kind,
  value,
  settings,
  ids,
  rows,
  editor,
  className,
  selectClassName,
}: {
  kind: 'account' | 'strategy';
  value: string | null;
  settings: JrSettings;
  /** The rows the change goes to (one row, or every row of a trade). */
  ids: string[];
  /** Those rows (to show when a sheet row was changed here). */
  rows: Array<JrOrder | undefined>;
  editor: ReturnType<typeof useRowEdit>;
  className?: string;
  /** Colours the picker itself (an account's colour). */
  selectClassName?: string;
}) {
  const list = (kind === 'account' ? settings.accounts : settings.strategies).filter((x) => !x.archived).map((x) => x.name);
  const options = value && !list.includes(value) ? [...list, value] : list;
  const changedHere = rows.filter((o) => o?.edited && (kind === 'account' ? o.edited.account !== undefined : o.edited.strategy !== undefined));
  const help: TooltipContent = {
    ...(kind === 'account' ? J.edit.account : J.edit.strategy),
    note: changedHere.length
      ? `Changed here — the Google Sheet says “${(kind === 'account' ? changedHere[0]!.sheet?.account : changedHere[0]!.sheet?.strategy) || '—'}”. Pick that again to undo.`
      : ids.length > 1
        ? `Changes all ${ids.length} rows of this trade.`
        : undefined,
  };
  const pick = (v: string | null) => {
    if (v === value) return;
    editor.edit(ids, kind === 'account' ? { account: v ?? '' } : { strategy: v });
  };
  return (
    <Tooltip content={help}>
      <span className={clsx('inline-flex items-center gap-1', className)}>
        <select
          aria-label={kind === 'account' ? 'Account' : 'Strategy'}
          disabled={editor.pending}
          className={clsx('max-w-[11rem] cursor-pointer truncate rounded border px-1 py-0.5 text-xs hover:border-ink-600 focus:border-accent', selectClassName ?? 'border-transparent bg-transparent text-slate-300')}
          value={value ?? NONE}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const v = e.target.value;
            if (v === NEW) {
              const name = window.prompt(kind === 'account' ? 'New account name' : 'New strategy name')?.trim();
              e.target.value = value ?? NONE;
              if (name) void editor.addName(kind, name).then(() => pick(name));
              return;
            }
            pick(v === NONE ? null : v);
          }}
        >
          {kind === 'strategy' && <option value={NONE}>—</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value={NEW}>＋ New {kind}…</option>
        </select>
        {changedHere.length > 0 && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />}
      </span>
    </Tooltip>
  );
}

/** Listed / Unlisted for a row or a whole trade: one click switches it. */
export function ListedCell({ listed, ids, editor }: { listed: boolean; ids: string[]; editor: ReturnType<typeof useRowEdit> }) {
  return (
    <Tooltip content={{ ...J.list.listed, note: ids.length > 1 ? `Click to switch all ${ids.length} rows of this trade.` : J.list.listed.note }}>
      <button
        type="button"
        aria-pressed={!listed}
        disabled={editor.pending}
        className={clsx('rounded border px-1.5 py-0.5 text-[10px] font-medium', listed ? 'border-ink-600 text-slate-400 hover:border-slate-500' : 'border-slate-400 bg-ink-700 text-slate-100')}
        onClick={(e) => {
          e.stopPropagation();
          editor.edit(ids, { listed: !listed });
        }}
      >
        {listed ? 'Listed' : 'Unlisted'}
      </button>
    </Tooltip>
  );
}

/** The tick: counted in every figure (on) or left out (off). */
export function CountCell({ counted, ids, editor, help = J.list.count }: { counted: boolean; ids: string[]; editor: ReturnType<typeof useRowEdit>; help?: TooltipContent }) {
  return (
    <Tooltip content={help}>
      <input
        type="checkbox"
        aria-label="Count in the figures"
        checked={counted}
        disabled={editor.pending}
        className="h-3.5 w-3.5 cursor-pointer accent-[rgb(var(--accent))]"
        onClick={(e) => e.stopPropagation()}
        onChange={() => editor.edit(ids, { counted: !counted })}
      />
    </Tooltip>
  );
}
