/**
 * The trading journal: the trader's lists (accounts with capital, strategies, setups, own dropdowns), the trades
 * entered in the app, and the Google Form's responses sheet(s) mirrored into it — read once a day while the
 * app runs, when it starts, and on "Read now"; only rows that changed are written. Prices for the holdings: Kite's quotes while
 * it is logged in, else the last close stored on this computer. The figures are worked out on the page.
 */
import {
  JR_MARKET_INDICES,
  defaultJournalSettings,
  normName,
  sectorIndexOf,
  sizeIndexOf,
  myStockNames,
  readSheet,
  sheetCsvUrl,
  stockKey,
  stockMatcher,
  type JrStockGuess,
  type JrStockMatcher,
  type JrStockRef,
  type JrOrder,
  type JrOrderInput,
  type JrRowEdit,
  type JrQuote,
  type JrSettings,
  type JrSheetPreview,
  type JrSourceStatus,
  type JrState,
  type JrBenchmarks,
} from '@/shared/journal';
import { EQ_INDICES } from '@/shared/equity/indices';
import { childLogger } from '../utils/logger';
import { diffFromSheet, sameOrder, sheetOf, type JournalStore, type SheetRow } from './store';

const log = childLogger('journal');

export class JournalError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'JournalError';
  }
}

/** A stock as the Equity section's list has it. */
export interface JournalStock {
  symbol: string;
  name: string;
  token: number;
  sector: string | null;
  /** Kite's tradingsymbol when it isn't the symbol (a -BE series stock). */
  kite?: string;
  /** NSE's size groups it is in (NIFTY50, MIDCAP150 …) — for its size index. */
  presets?: readonly string[];
}

export interface JournalDeps {
  store: JournalStore;
  /** Stocks by what the trader wrote (symbol or company name); text that matches none is left out. */
  findStocks: (texts: string[]) => Promise<Map<string, JournalStock>>;
  /** Every stock, for reading a sheet's stock names ("RIL", "Rel. Ind."); without it only symbols and names match. */
  stockList?: () => Promise<JrStockRef[]>;
  /** Kite quotes by instrument token (throws when Kite isn't logged in). */
  liveQuotes: (stocks: JournalStock[]) => Promise<Map<number, { ltp: number; prevClose: number | null }>>;
  /** The last two closes stored on this computer. */
  storedCloses: (tokens: number[]) => Map<number, { date: string; close: number; prevClose: number | null }>;
  /** An index's daily closes, oldest first (stored on this computer, else from Kite — throws when neither has them). */
  indexCloses?: (key: string, from: string, to: string) => Promise<Array<{ date: string; close: number }>>;
  /** Reads a sheet's CSV (tests give their own). */
  fetchSheet?: (url: string) => Promise<string>;
  now?: () => number;
}

/** A sheet is read again after this long while the app runs (user's call, 2026-12-07: once a day is enough; Read now for sooner). */
export const SHEET_EVERY_MS = 24 * 3600_000;
const QUOTE_MS = 30_000;
/** An index's closes are read again after this long. */
const BENCH_MS = 30 * 60_000;
const KITE_RETRY_MS = 60_000;
const MAX_CSV = 5_000_000;
const IST_MS = 5.5 * 3600_000;

/** The Google Sheet's CSV (it must be published to the web, or shared as "anyone with the link"). */
async function fetchSheet(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000), headers: { Accept: 'text/csv' } });
  } catch (err) {
    throw new JournalError(502, `Couldn't reach Google: ${err instanceof Error ? err.message : String(err)}`);
  }
  const type = res.headers.get('content-type') ?? '';
  if (res.status === 400) throw new JournalError(400, 'Google can’t find that tab in the sheet — open the responses tab and copy the link again (from the address bar, with its #gid=…).');
  if (res.status === 404) throw new JournalError(404, 'Google says there’s no such sheet — check the link.');
  if (res.status === 401 || res.status === 403 || type.includes('text/html'))
    throw new JournalError(
      403,
      'Google asked to sign in — the sheet isn’t open to the app. In the sheet: Share → General access “Anyone with the link” (Viewer) → Done (or File → Share → Publish to web → the responses tab → Comma-separated values (.csv) → Publish, and paste that link).',
    );
  if (!res.ok) throw new JournalError(502, `Google answered ${res.status} — try again in a minute.`);
  const text = await res.text();
  if (text.length > MAX_CSV) throw new JournalError(413, 'The sheet is over 5 MB — the journal reads up to that.');
  return text;
}

export class JournalService {
  private readonly now: () => number;
  private readonly status = new Map<string, JrSourceStatus>();
  private readonly tried = new Map<string, number>();
  private readonly running = new Map<string, Promise<JrSourceStatus>>();
  private readonly quoteCache = new Map<number, { at: number; ltp: number; prevClose: number | null }>();
  private readonly benchCache = new Map<string, { at: number; from: string; dates: string[]; closes: number[] }>();
  /** Indices that couldn't be read, and when (not asked again for 5 min). */
  private readonly benchFailed = new Map<string, number>();
  private kiteDownUntil = 0;
  private ticking = false;
  private matcher: { list: JrStockRef[]; match: JrStockMatcher } | null = null;

  constructor(private readonly deps: JournalDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Reads stock names: symbols, company names, the trader's own names, and guesses (null: no stock list). */
  private async stockReader(): Promise<JrStockMatcher | null> {
    if (!this.deps.stockList) return null;
    const list = await this.deps.stockList();
    if (!list.length) return null;
    if (this.matcher?.list !== list) this.matcher = { list, match: stockMatcher(list) };
    return this.matcher.match;
  }

  private today() {
    return new Date(this.now() + IST_MS).toISOString().slice(0, 10);
  }

  async settings(): Promise<JrSettings> {
    const s = await this.deps.store.settings();
    if (!s) return defaultJournalSettings();
    // Lists saved before a field existed
    return { ...defaultJournalSettings(), ...s, fields: s.fields.map((f) => ({ ...f, aliases: f.aliases ?? [] })) };
  }

  private statusOf(id: string): JrSourceStatus {
    return this.status.get(id) ?? { id, syncedAt: null, error: null, rows: 0, orders: 0, added: 0, changed: 0, removed: 0, issues: [], columns: [], guesses: [], dateOrder: null, syncing: this.running.has(id) };
  }

  async state(): Promise<JrState> {
    const [settings, orders] = await Promise.all([this.settings(), this.deps.store.orders()]);
    return { settings, orders, sources: settings.sources.map((s) => ({ ...this.statusOf(s.id), syncing: this.running.has(s.id) })) };
  }

  /**
   * Saves the lists. A renamed account / strategy / setup / dropdown keeps its old name (earlier rows and sheet
   * answers still match it); a removed sheet link takes its rows out of the journal (they stay in the sheet).
   */
  async saveSettings(next: JrSettings): Promise<JrState> {
    const prev = await this.settings();
    const keep = <T extends { id: string; name: string; aliases: string[] }>(before: T[], after: T[]): T[] =>
      after.map((it) => {
        const old = before.find((b) => b.id === it.id);
        let aliases = it.aliases.filter((a) => normName(a) && normName(a) !== normName(it.name));
        if (old && normName(old.name) !== normName(it.name) && !aliases.some((a) => normName(a) === normName(old.name))) aliases = [...aliases, old.name];
        return { ...it, aliases: [...new Map(aliases.map((a) => [normName(a), a])).values()] };
      });
    for (const s of next.sources) if (!sheetCsvUrl(s.url)) throw new JournalError(400, `“${s.name}”: that isn’t a Google Sheet link (docs.google.com/spreadsheets/…)`);
    const settings: JrSettings = {
      ...next,
      accounts: keep(prev.accounts, next.accounts),
      strategies: keep(prev.strategies, next.strategies),
      tags: keep(prev.tags, next.tags),
      fields: keep(prev.fields, next.fields),
      // one stock per name (the last one given wins)
      stockNames: [...new Map((next.stockNames ?? []).filter((n) => stockKey(n.text)).map((n) => [stockKey(n.text), { text: n.text.trim(), symbol: n.symbol.toUpperCase() }])).values()],
    };
    await this.deps.store.saveSettings(settings);
    const namesOf = (x: JrSettings['stockNames']) => JSON.stringify([...myStockNames(x)].sort());
    const namesChanged = namesOf(prev.stockNames ?? []) !== namesOf(settings.stockNames);
    for (const old of prev.sources) {
      const now = settings.sources.find((s) => s.id === old.id);
      if (!now) {
        const n = await this.deps.store.removeSource(old.id);
        this.status.delete(old.id);
        this.tried.delete(old.id);
        log.info({ source: old.name, orders: n }, 'sheet link removed — its rows left the journal');
      } else if (now.url !== old.url) {
        this.tried.delete(old.id); // read the new link at the next check
        this.status.delete(old.id);
      }
    }
    // Stock names changed: read the sheets again so their rows follow
    if (namesChanged) await Promise.all(settings.sources.filter((s) => s.enabled && prev.sources.some((p) => p.id === s.id && p.url === s.url)).map((s) => this.sync(s.id).catch(() => null)));
    return this.state();
  }

  // ---- trades entered in the app -----------------------------------------------------------------

  /** The stock as the Equity list has it (the symbol or the company's name). */
  private async symbolOf(text: string): Promise<string> {
    const s = (await this.deps.findStocks([text])).get(text);
    if (!s) throw new JournalError(400, `“${text}” isn’t an NSE / BSE stock — pick it from the list`);
    return s.symbol;
  }

  /** The stock as kept: an NSE / BSE symbol — or, for an unlisted share, its name as written. */
  private async stockOf(input: JrOrderInput): Promise<string> {
    if (input.listed === false) return input.symbol.trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 40);
    return this.symbolOf(input.symbol);
  }

  async addOrder(input: JrOrderInput): Promise<JrOrder> {
    return this.deps.store.addOrder({ ...input, ...(input.action === 'MOVE' ? { qty: 0, price: 0 } : {}), symbol: await this.stockOf(input) });
  }

  private async find(id: string): Promise<JrOrder> {
    const o = (await this.deps.store.orders()).find((x) => x.id === id);
    if (!o) throw new JournalError(404, 'That trade row was removed');
    return o;
  }

  /**
   * A row changed. Entered in the app: changed. From the sheet: the fields that now differ from the sheet are laid
   * over it and kept when the sheet is read again (the sheet isn't touched); the sheet's own values again = no change.
   */
  async updateOrder(id: string, input: JrOrderInput): Promise<JrOrder> {
    const o = await this.find(id);
    const next = { ...input, ...(input.action === 'MOVE' ? { qty: 0, price: 0 } : {}), symbol: await this.stockOf(input) };
    const out = o.source === 'SHEET' ? await this.deps.store.editRow(id, diffFromSheet(sheetOf(o), next)) : await this.deps.store.updateOrder(id, next);
    if (!out) throw new JournalError(404, 'That trade row was removed');
    return out;
  }

  /**
   * The account and / or strategy of several rows (a whole trade, or one row) changed. Rows entered in the app are
   * changed; a sheet row keeps the sheet's values and the app's change is laid over them (picking the sheet's value
   * again takes the change off) — the next read of the sheet doesn't undo it.
   */
  async editRows(ids: string[], edit: JrRowEdit): Promise<JrOrder[]> {
    const all = new Map((await this.deps.store.orders()).map((o) => [o.id, o]));
    const rows = ids.map((id) => all.get(id));
    if (rows.some((o) => !o)) throw new JournalError(404, 'A row was removed meanwhile — refresh the page');
    const out: JrOrder[] = [];
    for (const o of rows as JrOrder[]) {
      if (o.source === 'APP') {
        const { id: _id, source: _s, sourceId: _si, sourceKey: _k, row: _r, createdAt: _c, updatedAt: _u, edited: _e, sheet: _sh, ...input } = o;
        out.push((await this.deps.store.updateOrder(o.id, { ...input, ...edit }))!);
        continue;
      }
      out.push((await this.deps.store.editRow(o.id, diffFromSheet(sheetOf(o), { ...(o.edited ?? {}), ...edit })))!);
    }
    return out;
  }

  async removeOrder(id: string): Promise<void> {
    const o = await this.find(id);
    if (o.source === 'SHEET') throw new JournalError(409, `This row comes from your Google Sheet (row ${o.row ?? '?'}) — delete it in the sheet; the journal follows the sheet.`);
    await this.deps.store.removeOrder(id);
  }

  // ---- Google Sheets -------------------------------------------------------------------------------

  /** Reads a sheet and puts each row's stock as the Equity list has it (a name it doesn't know is listed to check). */
  private async read(url: string, settings: JrSettings): Promise<JrSheetPreview & { keyed: SheetRow[]; headerOk: boolean }> {
    const csvUrl = sheetCsvUrl(url);
    if (!csvUrl) throw new JournalError(400, 'That isn’t a Google Sheet link — it starts with https://docs.google.com/spreadsheets/');
    const csv = await (this.deps.fetchSheet ?? fetchSheet)(csvUrl);
    const r = readSheet(csv, { fields: settings.fields, dateOrder: settings.dateOrder, today: this.today() });
    const headerOk = !r.issues.some((i) => i.row === 1 && i.level === 'SKIPPED');
    const texts = [...new Set(r.orders.map((o) => o.order.symbol))];
    const reader = await this.stockReader().catch(() => null);
    const mine = myStockNames(settings.stockNames ?? []);
    // What each written name is: the trader's own name, the symbol, the company's name, or a guess to confirm
    const found = new Map<string, { symbol: string; name: string; guess: boolean; others: JrStockGuess['others'] } | null>();
    if (reader) {
      for (const t of texts) {
        const m = reader(t, mine);
        found.set(t, m ? { symbol: m.symbol, name: m.name, guess: m.how === 'GUESS', others: m.others } : null);
      }
    } else {
      const exact = await this.deps.findStocks(texts).catch(() => null);
      if (exact) for (const t of texts) found.set(t, exact.get(t) ? { symbol: exact.get(t)!.symbol, name: exact.get(t)!.name, guess: false, others: [] } : null);
    }
    const issues = [...r.issues];
    const guesses = new Map<string, JrStockGuess>();
    const keyed = r.orders.map((o) => {
      const text = o.order.symbol;
      const s = found.get(text);
      if (s === null || s?.guess) {
        const g = guesses.get(text) ?? guesses.set(text, { text, symbol: s?.symbol ?? null, name: s?.name ?? null, rows: [], others: s?.others ?? [] }).get(text)!;
        g.rows.push(o.row);
      }
      if (s === null) issues.push({ row: o.row, level: 'CHECK', stock: true, message: `“${text}” — no NSE / BSE stock found; pick it under “Stock names to confirm” (its price can’t be shown till then)` });
      return { key: o.key, row: o.row, order: s ? { ...o.order, symbol: s.symbol } : o.order };
    });
    issues.sort((a, b) => a.row - b.row);
    return { rows: r.rows, orders: keyed.map((k) => k.order), issues, columns: r.columns, guesses: [...guesses.values()], dateOrder: r.dateOrder, keyed, headerOk };
  }

  /** A link checked before it's saved: what the journal would read from it. */
  async preview(url: string): Promise<JrSheetPreview> {
    const { keyed: _k, headerOk: _h, ...out } = await this.read(url, await this.settings());
    return { ...out, orders: out.orders.slice(-20) };
  }

  /** Reads a saved sheet link now and mirrors it into the journal. */
  sync(id: string): Promise<JrSourceStatus> {
    const running = this.running.get(id);
    if (running) return running;
    const p = this.syncNow(id).finally(() => this.running.delete(id));
    this.running.set(id, p);
    return p;
  }

  private async syncNow(id: string): Promise<JrSourceStatus> {
    const settings = await this.settings();
    const src = settings.sources.find((s) => s.id === id);
    if (!src) throw new JournalError(404, 'That sheet link was removed');
    this.tried.set(id, this.now());
    const prev = this.statusOf(id);
    try {
      const r = await this.read(src.url, settings);
      if (!r.headerOk) {
        // Columns missing: change nothing (an empty read must not empty the journal)
        const st: JrSourceStatus = { ...prev, error: r.issues[0]!.message, rows: r.rows, issues: r.issues, columns: r.columns, syncing: false };
        this.status.set(id, st);
        return st;
      }
      const existing = (await this.deps.store.orders()).filter((o) => o.source === 'SHEET' && o.sourceId === id);
      const byKey = new Map(existing.map((o) => [o.sourceKey!, o]));
      const add: SheetRow[] = [];
      const update: Array<SheetRow & { id: string }> = [];
      const kept = new Set<string>();
      for (const row of r.keyed) {
        const old = byKey.get(row.key);
        if (!old) add.push(row);
        else {
          kept.add(old.id);
          if (!sameOrder(sheetOf(old), row.order) || old.row !== row.row) update.push({ ...row, id: old.id });
        }
      }
      const remove = existing.filter((o) => !kept.has(o.id)).map((o) => o.id);
      // Rows marked unlisted here: their stock isn't asked about
      const unlisted = new Set(existing.filter((o) => o.listed === false).map((o) => o.sourceKey));
      const quiet = new Set(r.keyed.filter((k) => unlisted.has(k.key)).map((k) => k.row));
      const guesses = r.guesses.map((g) => ({ ...g, rows: g.rows.filter((x) => !quiet.has(x)) })).filter((g) => g.rows.length);
      const issues = r.issues.filter((i) => !(i.stock && quiet.has(i.row)));
      if (add.length || update.length || remove.length) await this.deps.store.applySheet(id, add, update, remove);
      // A change made in the app that the sheet now has too: no longer a change
      for (const u of update) {
        const old = byKey.get(u.key)!;
        if (!old.edited) continue;
        const left = diffFromSheet(u.order, old.edited);
        if (Object.keys(left).length !== Object.keys(old.edited).length) await this.deps.store.editRow(u.id, left);
      }
      const st: JrSourceStatus = {
        id,
        syncedAt: new Date(this.now()).toISOString(),
        error: null,
        rows: r.rows,
        orders: r.keyed.length,
        added: add.length,
        changed: update.length,
        removed: remove.length,
        issues,
        columns: r.columns,
        guesses,
        dateOrder: r.dateOrder,
        syncing: false,
      };
      this.status.set(id, st);
      if (add.length || update.length || remove.length) log.info({ source: src.name, added: add.length, changed: update.length, removed: remove.length }, 'journal sheet read');
      return st;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const st: JrSourceStatus = { ...prev, error: message, syncing: false };
      this.status.set(id, st);
      if (!(err instanceof JournalError)) log.warn({ source: src.name, err: message }, 'journal sheet read failed');
      return st;
    }
  }

  /** The background check (every minute): each switched-on sheet link read when the app starts, then once a day. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const settings = await this.settings();
      for (const s of settings.sources) {
        if (!s.enabled) continue;
        const last = this.tried.get(s.id);
        if (last === undefined || this.now() - last >= SHEET_EVERY_MS) await this.sync(s.id);
      }
    } finally {
      this.ticking = false;
    }
  }

  // ---- prices ----------------------------------------------------------------------------------------

  /** Today's price of each stock held: Kite while it's logged in (kept 30 s), else the last close on this computer. */
  async quotes(symbols: string[]): Promise<JrQuote[]> {
    const wanted = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 1000);
    const found = await this.deps.findStocks(wanted);
    const stocks = [...new Map([...found.values()].map((s) => [s.token, s])).values()];
    const t = this.now();
    const stale = stocks.filter((s) => {
      const q = this.quoteCache.get(s.token);
      return !q || t - q.at > QUOTE_MS;
    });
    if (stale.length && t >= this.kiteDownUntil) {
      try {
        const live = await this.deps.liveQuotes(stale);
        for (const [token, q] of live) if (Number.isFinite(q.ltp) && q.ltp > 0) this.quoteCache.set(token, { at: t, ...q });
      } catch {
        this.kiteDownUntil = t + KITE_RETRY_MS; // not logged in (or Kite busy): stored closes for a minute
      }
    }
    const closes = this.deps.storedCloses(stocks.map((s) => s.token));
    return wanted.map((symbol): JrQuote => {
      const s = found.get(symbol);
      if (!s) return { symbol, name: null, sector: null, ltp: null, prevClose: null, from: 'NONE', at: null };
      const base = { symbol, name: s.name, sector: s.sector };
      const q = this.quoteCache.get(s.token);
      if (q && t - q.at <= 5 * 60_000) return { ...base, ltp: q.ltp, prevClose: q.prevClose, from: 'KITE', at: new Date(q.at).toISOString() };
      const c = closes.get(s.token);
      if (c) return { ...base, ltp: c.close, prevClose: c.prevClose, from: 'CLOSE', at: c.date };
      return { ...base, ltp: null, prevClose: null, from: 'NONE', at: null };
    });
  }

  // ---- each stock's index ----------------------------------------------------------------------------

  /**
   * Each stock's size and sector index, and the daily closes of those indices (and Nifty 50 / 500) from a week
   * before `from` (so the buy day has a close on or before it) to today. Kept 30 min.
   */
  async benchmarks(symbols: string[], from: string): Promise<JrBenchmarks> {
    const wanted = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 1000);
    const found = wanted.length ? await this.deps.findStocks(wanted) : new Map<string, JournalStock>();
    const stocks: JrBenchmarks['stocks'] = {};
    const keys = new Set<string>(JR_MARKET_INDICES);
    for (const sym of wanted) {
      const s = found.get(sym);
      const size = sizeIndexOf(s?.presets);
      const sector = sectorIndexOf(s?.sector);
      stocks[sym] = { size, sector };
      keys.add(size);
      if (sector) keys.add(sector);
    }
    const today = this.today();
    const start = new Date(Date.parse(`${from}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
    const indices: JrBenchmarks['indices'] = {};
    const missing: string[] = [];
    for (const key of keys) {
      let c = this.benchCache.get(key);
      const failed = this.benchFailed.get(key);
      if ((!c || c.from > start || this.now() - c.at > BENCH_MS) && !(failed !== undefined && this.now() - failed < 5 * 60_000)) {
        try {
          if (!this.deps.indexCloses) throw new Error('no index closes');
          const rows = await this.deps.indexCloses(key, start, today);
          c = { at: this.now(), from: start, dates: rows.map((r) => r.date), closes: rows.map((r) => r.close) };
          this.benchCache.set(key, c);
          this.benchFailed.delete(key);
        } catch (err) {
          this.benchFailed.set(key, this.now());
          log.debug({ key, err: err instanceof Error ? err.message : String(err) }, 'index closes not read');
        }
      }
      if (!c) {
        missing.push(key);
        continue;
      }
      indices[key] = { key, name: EQ_INDICES[key]?.name ?? key, dates: c.dates, closes: c.closes };
    }
    return { stocks, indices, missing };
  }
}
