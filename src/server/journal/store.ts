/**
 * Where the journal is kept: Neon (DATABASE_URL), read once per process and served from memory — each change is
 * written to the database first, then to the copy in memory. Without a database: memory only (tests, a quick look).
 */
import type pg from 'pg';
import type { JrOrder, JrOrderInput, JrRowEdit, JrSettings } from '@/shared/journal';
import { getPool } from '../db/pool';

/** A sheet row to save: its key in the sheet, its row number and the order it gives. */
export interface SheetRow {
  key: string;
  row: number;
  order: JrOrderInput;
}

export interface JournalStore {
  settings(): Promise<JrSettings | null>;
  saveSettings(s: JrSettings): Promise<void>;
  orders(): Promise<JrOrder[]>;
  addOrder(o: JrOrderInput): Promise<JrOrder>;
  updateOrder(id: string, o: JrOrderInput): Promise<JrOrder | null>;
  removeOrder(id: string): Promise<void>;
  /** A sheet's rows added, changed (by order id) and removed — together. */
  applySheet(sourceId: string, add: SheetRow[], update: Array<SheetRow & { id: string }>, remove: string[]): Promise<void>;
  /** Every order a sheet gave (its link was removed). */
  removeSource(sourceId: string): Promise<number>;
  /** A sheet row changed in the app — the fields that differ from the sheet (`{}` = back to the sheet's). */
  editRow(id: string, edit: JrRowEdit): Promise<JrOrder | null>;
}

/** A row with the app's changes on top (a sheet row changed in the app: `edited`, and the row as the sheet has it in `sheet`). */
export function withEdits(raw: Omit<JrOrder, 'edited' | 'sheet'>, edit: JrRowEdit | null | undefined): JrOrder {
  if (!edit || !Object.keys(edit).length) return { ...raw, edited: null, sheet: null };
  return { ...raw, ...structuredClone(edit), edited: structuredClone(edit), sheet: orderData(raw) };
}

/** The fields of `next` that differ from the sheet's row (names compared without case / spaces; setups in any order). */
export function diffFromSheet(sheet: JrOrderInput, next: JrRowEdit): JrRowEdit {
  const norm = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const same: { [K in keyof JrOrderInput]: (a: JrOrderInput[K], b: JrOrderInput[K]) => boolean } = {
    date: (a, b) => a === b,
    account: (a, b) => norm(a) === norm(b),
    action: (a, b) => a === b,
    symbol: (a, b) => a.toUpperCase() === b.toUpperCase(),
    qty: (a, b) => a === b,
    price: (a, b) => a === b,
    stopLoss: (a, b) => a === b,
    target: (a, b) => a === b,
    strategy: (a, b) => norm(a) === norm(b),
    tags: (a, b) => JSON.stringify(a.map(norm).sort()) === JSON.stringify(b.map(norm).sort()),
    fields: (a, b) => JSON.stringify(Object.entries(a).filter(([, v]) => v).sort()) === JSON.stringify(Object.entries(b).filter(([, v]) => v).sort()),
    comments: (a, b) => norm(a) === norm(b),
    listed: (a, b) => (a ?? true) === (b ?? true),
    counted: (a, b) => (a ?? true) === (b ?? true),
    via: (a, b) => (a ?? null) === (b ?? null),
  };
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(same) as Array<keyof JrOrderInput>) {
    if (!(k in next) || next[k] === undefined) continue;
    if (!(same[k] as (a: unknown, b: unknown) => boolean)(sheet[k], next[k])) out[k] = structuredClone(next[k]);
  }
  return out as JrRowEdit;
}

/** The row as the sheet has it — what a new read of the sheet is compared with. */
export const sheetOf = (o: JrOrder): JrOrderInput => o.sheet ?? o;

const clone = <T>(x: T): T => structuredClone(x);
const byDate = (a: JrOrder, b: JrOrder) => (a.date === b.date ? (a.createdAt < b.createdAt ? -1 : 1) : a.date < b.date ? -1 : 1);

/** The order as kept (only what the trader gave — nothing derived). */
export function orderData(o: JrOrderInput): JrOrderInput {
  return {
    date: o.date,
    account: o.account,
    action: o.action,
    symbol: o.symbol,
    qty: o.qty,
    price: o.price,
    stopLoss: o.stopLoss,
    target: o.target,
    strategy: o.strategy,
    tags: [...o.tags],
    fields: { ...o.fields },
    comments: o.comments,
    // only when not the default (most rows: listed and counted)
    ...(o.listed === false ? { listed: false } : {}),
    ...(o.counted === false ? { counted: false } : {}),
    ...(o.via ? { via: o.via } : {}),
  };
}

/** The same order (a sheet row read again unchanged needs no write). */
export function sameOrder(a: JrOrderInput, b: JrOrderInput): boolean {
  const fa = Object.entries(a.fields).sort();
  const fb = Object.entries(b.fields).sort();
  return (
    a.date === b.date &&
    a.account === b.account &&
    a.action === b.action &&
    a.symbol === b.symbol &&
    a.qty === b.qty &&
    a.price === b.price &&
    a.stopLoss === b.stopLoss &&
    a.target === b.target &&
    a.strategy === b.strategy &&
    a.comments === b.comments &&
    a.tags.join('\u0000') === b.tags.join('\u0000') &&
    JSON.stringify(fa) === JSON.stringify(fb) &&
    (a.listed ?? true) === (b.listed ?? true) &&
    (a.counted ?? true) === (b.counted ?? true) &&
    (a.via ?? null) === (b.via ?? null)
  );
}

export class MemoryJournalStore implements JournalStore {
  private s: JrSettings | null = null;
  private readonly o = new Map<string, { raw: Omit<JrOrder, 'edited' | 'sheet'>; edit: JrRowEdit }>();
  private n = 0;

  async settings() {
    return this.s ? clone(this.s) : null;
  }
  async saveSettings(s: JrSettings) {
    this.s = clone(s);
  }
  async orders() {
    return [...this.o.values()].map((x) => withEdits(clone(x.raw), x.edit)).sort(byDate);
  }
  private put(o: Omit<JrOrder, 'id' | 'createdAt' | 'updatedAt' | 'edited' | 'sheet'>, id?: string): JrOrder {
    const now = new Date(Date.now() + this.n++).toISOString();
    const old = id ? this.o.get(id) : undefined;
    const raw = { ...clone(o), id: id ?? crypto.randomUUID(), createdAt: old?.raw.createdAt ?? now, updatedAt: now };
    this.o.set(raw.id, { raw, edit: old?.edit ?? {} });
    return withEdits(clone(raw), old?.edit);
  }
  async addOrder(o: JrOrderInput) {
    return this.put({ ...orderData(o), source: 'APP', sourceId: null, sourceKey: null, row: null });
  }
  async updateOrder(id: string, o: JrOrderInput) {
    const old = this.o.get(id)?.raw;
    return old ? this.put({ ...orderData(o), source: old.source, sourceId: old.sourceId, sourceKey: old.sourceKey, row: old.row }, id) : null;
  }
  async removeOrder(id: string) {
    this.o.delete(id);
  }
  async applySheet(sourceId: string, add: SheetRow[], update: Array<SheetRow & { id: string }>, remove: string[]) {
    for (const id of remove) this.o.delete(id);
    for (const r of update) this.put({ ...orderData(r.order), source: 'SHEET', sourceId, sourceKey: r.key, row: r.row }, r.id);
    for (const r of add) this.put({ ...orderData(r.order), source: 'SHEET', sourceId, sourceKey: r.key, row: r.row });
  }
  async removeSource(sourceId: string) {
    let n = 0;
    for (const [id, x] of this.o) if (x.raw.source === 'SHEET' && x.raw.sourceId === sourceId) (this.o.delete(id), n++);
    return n;
  }
  async editRow(id: string, edit: JrRowEdit) {
    const x = this.o.get(id);
    if (!x || x.raw.source !== 'SHEET') return null;
    x.edit = clone(edit);
    return withEdits(clone(x.raw), x.edit);
  }
}

interface OrderRow {
  id: string;
  source: 'APP' | 'SHEET';
  source_id: string | null;
  source_key: string | null;
  source_row: number | null;
  data: JrOrderInput;
  overrides: JrRowEdit | null;
  created_at: Date;
  updated_at: Date;
}

const toOrder = (r: OrderRow): JrOrder =>
  withEdits(
    {
      ...orderData(r.data),
      id: r.id,
      source: r.source,
      sourceId: r.source_id,
      sourceKey: r.source_key,
      row: r.source_row,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    },
    r.overrides,
  );

const COLS = 'id, source, source_id, source_key, source_row, data, overrides, created_at, updated_at';

export class PgJournalStore implements JournalStore {
  private s: { value: JrSettings | null } | null = null;
  private o: Map<string, JrOrder> | null = null;
  private loading: Promise<Map<string, JrOrder>> | null = null;

  constructor(private readonly pool: () => pg.Pool = getPool) {}

  private async all(): Promise<Map<string, JrOrder>> {
    if (this.o) return this.o;
    this.loading ??= this.pool()
      .query<OrderRow>(`SELECT ${COLS} FROM jr_orders`)
      .then((r) => (this.o = new Map(r.rows.map((x) => [x.id, toOrder(x)]))))
      .finally(() => (this.loading = null));
    return this.loading;
  }

  async settings() {
    if (!this.s) {
      const r = await this.pool().query<{ data: JrSettings }>(`SELECT data FROM jr_settings WHERE id = 'main'`);
      this.s = { value: r.rows[0]?.data ?? null };
    }
    return this.s.value ? clone(this.s.value) : null;
  }

  async saveSettings(s: JrSettings) {
    await this.pool().query(`INSERT INTO jr_settings (id, data, updated_at) VALUES ('main', $1, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [JSON.stringify(s)]);
    this.s = { value: clone(s) };
  }

  async orders() {
    return [...(await this.all()).values()].map(clone).sort(byDate);
  }

  async addOrder(o: JrOrderInput) {
    const map = await this.all();
    const r = await this.pool().query<OrderRow>(`INSERT INTO jr_orders (source, data) VALUES ('APP', $1) RETURNING ${COLS}`, [JSON.stringify(orderData(o))]);
    const row = toOrder(r.rows[0]!);
    map.set(row.id, row);
    return clone(row);
  }

  async updateOrder(id: string, o: JrOrderInput) {
    const map = await this.all();
    const r = await this.pool().query<OrderRow>(`UPDATE jr_orders SET data = $2, updated_at = now() WHERE id = $1 RETURNING ${COLS}`, [id, JSON.stringify(orderData(o))]);
    if (!r.rows[0]) return null;
    const row = toOrder(r.rows[0]);
    map.set(row.id, row);
    return clone(row);
  }

  async removeOrder(id: string) {
    const map = await this.all();
    await this.pool().query('DELETE FROM jr_orders WHERE id = $1', [id]);
    map.delete(id);
  }

  async applySheet(sourceId: string, add: SheetRow[], update: Array<SheetRow & { id: string }>, remove: string[]) {
    const map = await this.all();
    const client = await this.pool().connect();
    const saved: OrderRow[] = [];
    try {
      await client.query('BEGIN');
      if (remove.length) await client.query('DELETE FROM jr_orders WHERE id = ANY($1::uuid[])', [remove]);
      if (update.length) {
        const r = await client.query<OrderRow>(
          `UPDATE jr_orders o SET data = x.data, source_row = x.row, source_key = x.key, updated_at = now()
             FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, key text, row int, data jsonb)
            WHERE o.id = x.id RETURNING o.id, o.source, o.source_id, o.source_key, o.source_row, o.data, o.overrides, o.created_at, o.updated_at`,
          [JSON.stringify(update.map((u) => ({ id: u.id, key: u.key, row: u.row, data: orderData(u.order) })))],
        );
        saved.push(...r.rows);
      }
      if (add.length) {
        const r = await client.query<OrderRow>(
          `INSERT INTO jr_orders (source, source_id, source_key, source_row, data)
           SELECT 'SHEET', $1, x.key, x.row, x.data FROM jsonb_to_recordset($2::jsonb) AS x(key text, row int, data jsonb)
           ON CONFLICT (source, source_id, source_key) DO UPDATE SET data = EXCLUDED.data, source_row = EXCLUDED.source_row, updated_at = now()
           RETURNING ${COLS}`,
          [sourceId, JSON.stringify(add.map((a) => ({ key: a.key, row: a.row, data: orderData(a.order) })))],
        );
        saved.push(...r.rows);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    for (const id of remove) map.delete(id);
    for (const r of saved) map.set(r.id, toOrder(r));
  }

  async editRow(id: string, edit: JrRowEdit) {
    const map = await this.all();
    const r = await this.pool().query<OrderRow>(`UPDATE jr_orders SET overrides = $2, updated_at = now() WHERE id = $1 AND source = 'SHEET' RETURNING ${COLS}`, [id, JSON.stringify(edit)]);
    if (!r.rows[0]) return null;
    const row = toOrder(r.rows[0]);
    map.set(row.id, row);
    return clone(row);
  }

  async removeSource(sourceId: string) {
    const map = await this.all();
    const r = await this.pool().query<{ id: string }>(`DELETE FROM jr_orders WHERE source = 'SHEET' AND source_id = $1 RETURNING id`, [sourceId]);
    for (const x of r.rows) map.delete(x.id);
    return r.rows.length;
  }
}
