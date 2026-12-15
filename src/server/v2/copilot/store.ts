/**
 * Where the Co-pilot keeps its account: Neon (migration 019), or memory without a database (tests).
 *
 * In the one-process app (runtime.ts memory mode) the settings and open trades are read once and served from memory;
 * opening and closing a trade are written at once, the open trades' latest prices only every few minutes (a closed
 * trade carries its own) — so watching prices every few seconds doesn't keep the database awake all day.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { CopilotEvent, CopilotSettings, CopilotTrade } from '@/shared/v2/copilot';
import { normalizeCopilotSettings } from '@/shared/v2/copilot';
import type { PaperTrade } from '@/shared/v2';
import { getConfig } from '../../config/index';
import { getPool } from '../../db/pool';
import { memoryMode } from '../../runtime';

export type NewCopilotTrade = Omit<CopilotTrade, 'id'>;
export type ClosePatch = Pick<PaperTrade, 'exitAt' | 'exitPrice' | 'exitReason' | 'grossPnl' | 'charges' | 'netPnl' | 'lastPrice' | 'lastPriceAt'>;
export type Mark = { id: string; lastPrice: number; at: string; peakPrice?: number; trailingAt?: string };

export interface CopilotStore {
  settings(): Promise<CopilotSettings>;
  saveSettings(s: CopilotSettings): Promise<CopilotSettings>;
  /** Null when the connection's slot already has an open trade. */
  insertTrade(t: NewCopilotTrade): Promise<CopilotTrade | null>;
  openFor(connectionId: string, slot: string): Promise<CopilotTrade | null>;
  listOpen(): Promise<CopilotTrade[]>;
  /** Close a trade that is still open; null when it was already closed. */
  closeTrade(id: string, patch: ClosePatch): Promise<CopilotTrade | null>;
  updateMarks(marks: Mark[]): Promise<void>;
  /** Newest first; `since` = entered at or after (ISO). */
  listTrades(f: { status?: 'OPEN' | 'CLOSED'; since?: string; limit?: number }): Promise<CopilotTrade[]>;
  addEvent(e: Omit<CopilotEvent, 'id'>): Promise<void>;
  /** Newest first. */
  events(limit: number): Promise<CopilotEvent[]>;
  /** Delete every trade and event (start over). */
  clear(): Promise<number>;
}

const clone = <T>(x: T): T => structuredClone(x);

/** A mark applied to a trade: its latest price, a better best price, trailing starting (never moved back). */
function marked<T extends PaperTrade>(t: T, m: Mark): T {
  return { ...t, lastPrice: m.lastPrice, lastPriceAt: m.at, ...(m.peakPrice !== undefined ? { peakPrice: m.peakPrice } : {}), ...(m.trailingAt && !t.trailingAt ? { trailingAt: m.trailingAt } : {}) };
}

export class MemoryCopilotStore implements CopilotStore {
  private s: CopilotSettings = normalizeCopilotSettings(null);
  private trades: CopilotTrade[] = [];
  private log: CopilotEvent[] = [];

  async settings() {
    return clone(this.s);
  }
  async saveSettings(s: CopilotSettings) {
    this.s = clone(s);
    return clone(s);
  }
  async insertTrade(t: NewCopilotTrade) {
    if (this.trades.some((x) => x.status === 'OPEN' && x.connectionId === t.connectionId && x.slot === t.slot)) return null;
    const row = { ...clone(t), id: randomUUID() };
    this.trades.push(row);
    return clone(row);
  }
  async openFor(connectionId: string, slot: string) {
    return clone(this.trades.find((x) => x.status === 'OPEN' && x.connectionId === connectionId && x.slot === slot) ?? null);
  }
  async listOpen() {
    return clone(this.trades.filter((x) => x.status === 'OPEN'));
  }
  async closeTrade(id: string, patch: ClosePatch) {
    const i = this.trades.findIndex((x) => x.id === id && x.status === 'OPEN');
    if (i < 0) return null;
    this.trades[i] = { ...this.trades[i]!, ...patch, status: 'CLOSED' };
    return clone(this.trades[i]!);
  }
  async updateMarks(marks: Mark[]) {
    for (const m of marks) {
      const i = this.trades.findIndex((x) => x.id === m.id && x.status === 'OPEN');
      if (i >= 0) this.trades[i] = marked(this.trades[i]!, m);
    }
  }
  async listTrades(f: { status?: 'OPEN' | 'CLOSED'; since?: string; limit?: number }) {
    return clone(
      this.trades
        .filter((t) => (!f.status || t.status === f.status) && (!f.since || t.entryAt >= f.since))
        .sort((a, b) => (a.entryAt < b.entryAt ? 1 : -1))
        .slice(0, f.limit ?? 5000),
    );
  }
  async addEvent(e: Omit<CopilotEvent, 'id'>) {
    this.log.unshift({ ...e, id: randomUUID() });
    this.log.length = Math.min(this.log.length, 500);
  }
  async events(limit: number) {
    return clone(this.log.slice(0, limit));
  }
  async clear() {
    const n = this.trades.length;
    this.trades = [];
    this.log = [];
    return n;
  }
}

type TradeRow = { id: string; data: CopilotTrade };
const toTrade = (r: TradeRow): CopilotTrade => ({ ...r.data, id: r.id });

/** Open trades' latest prices are saved at most this often (a close saves its own at once). */
const MARKS_EVERY_MS = 5 * 60_000;

export class PgCopilotStore implements CopilotStore {
  private s: CopilotSettings | null = null;
  /** Open trades by id (memory mode: the copy the app works from). */
  private open: Map<string, CopilotTrade> | null = null;
  private loading: Promise<Map<string, CopilotTrade>> | null = null;
  /** Latest prices not yet saved, by trade id. */
  private readonly pending = new Map<string, Mark>();
  private marksAt = 0;

  constructor(
    private readonly pool: () => pg.Pool = getPool,
    /** Keep settings and open trades in memory (only one process writes them). */
    private readonly cached = memoryMode(),
    private readonly now: () => number = Date.now,
  ) {}

  async settings() {
    if (this.s && this.cached) return clone(this.s);
    const r = await this.pool().query<{ data: Partial<CopilotSettings> }>(`SELECT data FROM copilot_settings WHERE id = 'main'`);
    this.s = normalizeCopilotSettings(r.rows[0]?.data);
    return clone(this.s);
  }

  async saveSettings(s: CopilotSettings) {
    await this.pool().query(`INSERT INTO copilot_settings (id, data, updated_at) VALUES ('main', $1, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [JSON.stringify(s)]);
    this.s = clone(s);
    return clone(s);
  }

  private async openMap(): Promise<Map<string, CopilotTrade>> {
    if (this.open && this.cached) return this.open;
    this.loading ??= this.pool()
      .query<TradeRow>(`SELECT id, data FROM copilot_trades WHERE status = 'OPEN'`)
      .then((r) => (this.open = new Map(r.rows.map((x) => [x.id, toTrade(x)]))))
      .finally(() => (this.loading = null));
    return this.loading;
  }

  /** A trade with its latest price not saved yet. */
  private withMark(t: CopilotTrade): CopilotTrade {
    const m = this.pending.get(t.id);
    return m ? marked(t, m) : t;
  }

  async insertTrade(t: NewCopilotTrade) {
    const open = await this.openMap();
    const r = await this.pool().query<TradeRow>(
      `INSERT INTO copilot_trades (status, strategy_id, connection_id, slot, entry_at, data) VALUES ('OPEN', $1, $2, $3, $4, $5)
       ON CONFLICT (connection_id, slot) WHERE status = 'OPEN' DO NOTHING RETURNING id, data`,
      [t.strategyId, t.connectionId, t.slot, t.entryAt, JSON.stringify(t)],
    );
    if (!r.rows[0]) return null;
    const row = toTrade(r.rows[0]);
    open.set(row.id, row);
    return clone(row);
  }

  async openFor(connectionId: string, slot: string) {
    const t = [...(await this.openMap()).values()].find((x) => x.connectionId === connectionId && x.slot === slot);
    return t ? clone(this.withMark(t)) : null;
  }

  async listOpen() {
    return [...(await this.openMap()).values()].map((t) => clone(this.withMark(t)));
  }

  async closeTrade(id: string, patch: ClosePatch) {
    const open = await this.openMap();
    const m = this.pending.get(id);
    // The best price and trailing start seen since the last save go with the close.
    const extra = m ? { ...(m.peakPrice !== undefined ? { peakPrice: m.peakPrice } : {}), ...(m.trailingAt ? { trailingAt: m.trailingAt } : {}) } : {};
    const r = await this.pool().query<TradeRow>(
      `UPDATE copilot_trades SET status = 'CLOSED', exit_at = $2, data = data || $3::jsonb, updated_at = now()
       WHERE id = $1 AND status = 'OPEN' RETURNING id, data`,
      [id, patch.exitAt, JSON.stringify({ ...extra, ...patch, status: 'CLOSED' })],
    );
    this.pending.delete(id);
    open.delete(id);
    return r.rows[0] ? toTrade(r.rows[0]) : null;
  }

  async updateMarks(marks: Mark[]) {
    const open = await this.openMap();
    for (const m of marks) {
      const t = open.get(m.id);
      if (!t) continue;
      const before = this.pending.get(m.id);
      // Keep the earliest trailing start and the best price already seen.
      this.pending.set(m.id, { ...m, ...(m.peakPrice === undefined && before?.peakPrice !== undefined ? { peakPrice: before.peakPrice } : {}), ...(before?.trailingAt && !m.trailingAt ? { trailingAt: before.trailingAt } : {}) });
    }
    if (!this.cached || this.now() - this.marksAt >= MARKS_EVERY_MS) await this.flushMarks();
  }

  /** Save the open trades' latest prices now. */
  async flushMarks(): Promise<void> {
    this.marksAt = this.now();
    const marks = [...this.pending.values()];
    if (!marks.length) return;
    this.pending.clear();
    const open = await this.openMap();
    for (const m of marks) {
      const t = open.get(m.id);
      if (t) open.set(m.id, marked(t, m));
    }
    await this.pool().query(
      `UPDATE copilot_trades t SET data = t.data || jsonb_build_object('lastPrice', m.p, 'lastPriceAt', m.at)
         || CASE WHEN m.pk IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('peakPrice', m.pk) END
         || CASE WHEN m.ta IS NULL OR t.data ? 'trailingAt' THEN '{}'::jsonb ELSE jsonb_build_object('trailingAt', m.ta) END,
         updated_at = now()
       FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::float8[]) AS p, unnest($3::text[]) AS at, unnest($4::float8[]) AS pk, unnest($5::text[]) AS ta) m
       WHERE t.id = m.id AND t.status = 'OPEN'`,
      [marks.map((m) => m.id), marks.map((m) => m.lastPrice), marks.map((m) => m.at), marks.map((m) => m.peakPrice ?? null), marks.map((m) => m.trailingAt ?? null)],
    );
  }

  async listTrades(f: { status?: 'OPEN' | 'CLOSED'; since?: string; limit?: number }) {
    const where: string[] = [];
    const vals: unknown[] = [];
    if (f.status) {
      vals.push(f.status);
      where.push(`status = $${vals.length}`);
    }
    if (f.since) {
      vals.push(f.since);
      where.push(`entry_at >= $${vals.length}`);
    }
    vals.push(f.limit ?? 5000);
    const r = await this.pool().query<TradeRow>(`SELECT id, data FROM copilot_trades ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY entry_at DESC LIMIT $${vals.length}`, vals);
    return r.rows.map((x) => (x.data.status === 'OPEN' ? this.withMark(toTrade(x)) : toTrade(x)));
  }

  async addEvent(e: Omit<CopilotEvent, 'id'>) {
    await this.pool().query(`INSERT INTO copilot_events (at, data) VALUES ($1, $2)`, [e.at, JSON.stringify(e)]);
  }

  async events(limit: number) {
    const r = await this.pool().query<{ id: string; data: CopilotEvent }>(`SELECT id, data FROM copilot_events ORDER BY at DESC LIMIT $1`, [limit]);
    return r.rows.map((x) => ({ ...x.data, id: x.id }));
  }

  async clear() {
    const r = await this.pool().query(`DELETE FROM copilot_trades`);
    await this.pool().query(`DELETE FROM copilot_events`);
    this.open = new Map();
    this.pending.clear();
    return r.rowCount ?? 0;
  }
}

const g = globalThis as unknown as { __ashCopilotStore?: CopilotStore };

/** The process's one co-pilot store (the API and the live worker share its memory). */
export function copilotStore(): CopilotStore {
  g.__ashCopilotStore ??= getConfig().databaseUrl ? new PgCopilotStore() : new MemoryCopilotStore();
  return g.__ashCopilotStore;
}
