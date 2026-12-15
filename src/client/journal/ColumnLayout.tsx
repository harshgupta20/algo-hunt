'use client';

/**
 * Columns you arrange yourself: drag a header onto another to move it there, drag a header's right edge to make it
 * wider or narrower. Kept in this browser (per table) until "Reset columns".
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import clsx from 'clsx';
import { ColumnHead, type Table } from '../components/table/ColumnFilters';
import { Tooltip } from '../components/Tooltip';
import { th } from './parts';

interface Saved {
  order: string[];
  widths: Record<string, number>;
}

const read = (key: string): Saved => {
  try {
    const o = JSON.parse(window.localStorage.getItem(key) ?? '') as Partial<Saved>;
    return { order: Array.isArray(o.order) ? o.order.filter((x) => typeof x === 'string') : [], widths: o.widths && typeof o.widths === 'object' ? o.widths : {} };
  } catch {
    return { order: [], widths: {} };
  }
};

export interface ColumnLayout {
  /** Every column key, in the order to show them. */
  order: string[];
  widths: Record<string, number>;
  /** Widths are set: the table is laid out by them. */
  fixed: boolean;
  /** The table's total width when fixed. */
  total: number;
  move: (from: string, to: string) => void;
  setWidths: (w: Record<string, number>) => void;
  reset: () => void;
  changed: boolean;
}

/** `keys`: the table's columns in their default order. */
export function useColumnLayout(storageKey: string, keys: string[]): ColumnLayout {
  const [saved, setSaved] = useState<Saved>({ order: [], widths: {} });
  useEffect(() => setSaved(read(storageKey)), [storageKey]);
  const put = useCallback(
    (next: Saved) => {
      setSaved(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* storage blocked: this visit only */
      }
    },
    [storageKey],
  );
  const order = useMemo(() => {
    // Saved order first; columns added since go where they are by default
    const known = saved.order.filter((k) => keys.includes(k));
    const out = [...known];
    keys.forEach((k, i) => {
      if (out.includes(k)) return;
      const prev = keys.slice(0, i).reverse().find((x) => out.includes(x));
      out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
    });
    return out;
  }, [saved.order, keys]);
  const fixed = keys.every((k) => (saved.widths[k] ?? 0) > 0);
  return {
    order,
    widths: saved.widths,
    fixed,
    total: fixed ? order.reduce((s, k) => s + (saved.widths[k] ?? 0), 0) : 0,
    move: (from, to) => {
      if (from === to) return;
      const o = order.filter((k) => k !== from);
      o.splice(o.indexOf(to) + (order.indexOf(from) < order.indexOf(to) ? 1 : 0), 0, from);
      put({ ...saved, order: o });
    },
    setWidths: (w) => put({ ...saved, widths: w }),
    reset: () => put({ order: [], widths: {} }),
    changed: saved.order.length > 0 || Object.keys(saved.widths).length > 0,
  };
}

/** The header row: drag to move, drag the right edge to resize. `labels` overrides a column's title. */
export function LayoutHeads<T>({ table, layout, tableRef, labels }: { table: Table<T>; layout: ColumnLayout; tableRef: RefObject<HTMLTableElement | null>; labels?: Record<string, ReactNode> }) {
  const [over, setOver] = useState<string | null>(null);
  const resizing = useRef(false);

  const startResize = (k: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = true;
    // The first resize fixes every column at its width now
    const ths = [...(tableRef.current?.querySelectorAll<HTMLTableCellElement>('thead th[data-col]') ?? [])];
    const base: Record<string, number> = { ...layout.widths };
    for (const el of ths) if (!(base[el.dataset.col!]! > 0)) base[el.dataset.col!] = Math.round(el.getBoundingClientRect().width);
    const x0 = e.clientX;
    const w0 = base[k] ?? 80;
    let w = { ...base };
    const moveTo = (ev: MouseEvent) => {
      w = { ...w, [k]: Math.max(36, Math.round(w0 + ev.clientX - x0)) };
      layout.setWidths(w);
    };
    const done = () => {
      window.removeEventListener('mousemove', moveTo);
      window.removeEventListener('mouseup', done);
      setTimeout(() => (resizing.current = false), 0);
    };
    layout.setWidths(w);
    window.addEventListener('mousemove', moveTo);
    window.addEventListener('mouseup', done);
  };

  return (
    <tr>
      {layout.order.map((k) => {
        const w = layout.widths[k];
        return (
          <ColumnHead
            key={k}
            table={table}
            k={k}
            className={clsx(th, 'relative cursor-grab select-none active:cursor-grabbing', over === k && 'bg-accent/15')}
            thProps={{
              'data-col': k,
              draggable: true,
              style: layout.fixed && w ? { width: w, minWidth: w, maxWidth: w } : undefined,
              onDragStart: (e) => {
                if (resizing.current) return e.preventDefault();
                e.dataTransfer.setData('text/x-col', k);
                e.dataTransfer.effectAllowed = 'move';
              },
              onDragOver: (e) => {
                if (!e.dataTransfer.types.includes('text/x-col')) return;
                e.preventDefault();
                setOver(k);
              },
              onDragLeave: () => setOver((o) => (o === k ? null : o)),
              onDrop: (e) => {
                const from = e.dataTransfer.getData('text/x-col');
                setOver(null);
                if (from) layout.move(from, k);
              },
            } as React.ThHTMLAttributes<HTMLTableCellElement>}
            after={<span aria-hidden onMouseDown={(e) => startResize(k, e)} onClick={(e) => e.stopPropagation()} className="absolute top-0 right-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-accent/50" />}
          >
            {labels?.[k]}
          </ColumnHead>
        );
      })}
    </tr>
  );
}

export function ResetColumns({ layout }: { layout: ColumnLayout }) {
  if (!layout.changed) return null;
  return (
    <Tooltip content={{ title: 'Reset columns', body: 'Back to the usual order and widths.' }}>
      <button type="button" className="btn-ghost px-2 py-0.5 text-[11px]" onClick={layout.reset}>
        Reset columns
      </button>
    </Tooltip>
  );
}
