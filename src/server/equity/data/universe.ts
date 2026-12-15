/**
 * The equity universe: every NSE cash stock (equity series, and trade-for-trade -BE series under its plain symbol —
 * no -SM / bond series), every BSE stock (no ETFs,
 * funds or bonds; keyed "SYMBOL.BSE") and every NSE and BSE index (indices.ts), from Kite's instrument lists,
 * refreshed once a day and kept in memory plus a small file next to the app's other local data
 * (data/equity-instruments.json) so a restart works before Kite is logged in. Never in the database. Index lists
 * (NIFTY 50 / Next 50 / Midcap 150 / Smallcap 250 / 500, with sectors), the F&O list and the market-cap lists
 * (marketCap.ts — also how a BSE listing is matched to the same company on NSE) are injected by the app's wiring.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EqExchangeFilter, EqPreset, EqPresetInfo, EqStock } from '@/shared/equity';
import { EQ_INDEX_GROUP_LABEL, EQ_INDEX_PRESET, EQ_INDEX_SKIP, EQ_INDICES, EQ_LIQUID_TIERS, EQ_PRESETS, bseIndexKey, bseStockKey, inExchange, indexAliases, plainSymbol } from '@/shared/equity';
import { childLogger } from '../../utils/logger';
import type { LiquidityMap } from './liquidity';
import type { MarketCaps } from './marketCap';

const log = childLogger('equity');
const REFRESH_MS = 18 * 3600_000;

/** A Kite NSE instrument row (the fields used). */
interface KiteRow {
  instrument_token: number | string;
  tradingsymbol: string;
  name?: string;
  segment?: string;
  instrument_type?: string;
  exchange?: string;
  /** BSE: the scrip code (500325 = Reliance). */
  exchange_token?: number | string;
}

/** Index membership from NSE's constituent files: N50 · NN50 · MID150 · SML250 (all are in the NIFTY 500). */
export interface ListedStock {
  symbol: string;
  sector: string;
  groups: string[];
}

export interface UniverseDeps {
  /** Run a call with the logged-in Kite client. */
  kite: <T>(fn: (kc: { getInstruments(exchange: string): Promise<KiteRow[]> }) => Promise<T>) => Promise<T>;
  /** NSE index constituents (undefined when NSE's files can't be read). */
  lists: () => Promise<ListedStock[] | undefined>;
  /** Symbols of stocks with futures (the F&O list). */
  fno: () => Promise<string[]>;
  /** NSE's and AMFI's market-cap lists (none = no market caps, BSE listings matched by symbol only). */
  caps?: () => Promise<MarketCaps | undefined>;
  /** Each NSE stock's typical traded value (liquidity.ts — the liquid lists); none = no liquid lists. */
  liquidity?: (stocks: Array<{ symbol: string; token: number }>) => Promise<LiquidityMap | undefined>;
  file?: string;
  now?: () => number;
}

interface Snapshot {
  fetchedAt: number;
  /** kite: Kite's tradingsymbol when it isn't the symbol (a -BE series stock: KABRAEXTRU → KABRAEXTRU-BE). */
  stocks: Array<{ symbol: string; name: string; token: number; kite?: string }>;
  /** 2 = -BE series stocks included; older files are refreshed from Kite. */
  v?: number;
  /** NSE and BSE indices (key as in indices.ts). Missing in a file saved before indices were added. */
  indices?: Array<{ symbol: string; name: string; token: number }>;
  /** BSE stocks by Kite's BSE symbol. Missing in a file saved before BSE stocks were added. */
  bse?: Array<{ symbol: string; name: string; token: number }>;
  /** NIFTY 50 index token (the benchmark). */
  nifty50: number | null;
}

/** NSE equity-series symbols: letters, digits, & — a hyphen only before a word of 3+ characters (BAJAJ-AUTO, not -BE / -SM). */
const EQ_SYMBOL = /^[A-Z0-9&]+(?:-[A-Z0-9&]{3,})*$/;

export function stocksFromKite(rows: KiteRow[]): Snapshot['stocks'] {
  const out: Snapshot['stocks'] = [];
  const be: Snapshot['stocks'] = [];
  for (const r of rows) {
    if (r.segment !== 'NSE' || r.instrument_type !== 'EQ') continue;
    const name = (r.name ?? '').trim() || r.tradingsymbol;
    if (EQ_SYMBOL.test(r.tradingsymbol)) out.push({ symbol: r.tradingsymbol, name, token: Number(r.instrument_token) });
    else if (r.tradingsymbol.endsWith('-BE') && EQ_SYMBOL.test(r.tradingsymbol.slice(0, -3))) be.push({ symbol: r.tradingsymbol.slice(0, -3), name, token: Number(r.instrument_token), kite: r.tradingsymbol });
  }
  // A trade-for-trade (-BE) stock goes by its plain symbol, unless the plain symbol trades too
  const have = new Set(out.map((s) => s.symbol));
  for (const s of be) if (!have.has(s.symbol)) out.push(s);
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Kite's BSE rows that are stocks: an equity scrip code (500000–549999) and a company name — not an ETF, fund, REIT or InvIT. */
const BSE_FUND = /\b(ETF|MUTUAL FUND|FUND|REIT|INVIT|INFRA TRUST|BEES|FMP)\b/i;
export function bseStocksFromKite(rows: KiteRow[]): NonNullable<Snapshot['bse']> {
  const out: NonNullable<Snapshot['bse']> = [];
  for (const r of rows) {
    const name = (r.name ?? '').replace(/\s+/g, ' ').trim();
    if (r.segment !== 'BSE' || r.instrument_type !== 'EQ' || !/^5[0-4]\d{4}$/.test(String(r.exchange_token ?? '')) || !name || BSE_FUND.test(name)) continue;
    out.push({ symbol: r.tradingsymbol, name, token: Number(r.instrument_token) });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Kite's index rows (segment INDICES) as the equity section's indices: NSE by Kite's symbol, BSE as "BSE:<symbol>". */
export function indicesFromKite(nse: KiteRow[], bse: KiteRow[]): NonNullable<Snapshot['indices']> {
  const out: NonNullable<Snapshot['indices']> = [];
  for (const [rows, exchange] of [[nse, 'NSE'], [bse, 'BSE']] as const) {
    for (const r of rows) {
      if (r.segment !== 'INDICES' || EQ_INDEX_SKIP.has(r.tradingsymbol)) continue;
      const symbol = exchange === 'NSE' ? r.tradingsymbol : bseIndexKey(r.tradingsymbol);
      const kiteName = (r.name ?? '').replace(/^(NSE|BSE) INDEX /, '').trim() || r.tradingsymbol;
      out.push({ symbol, name: EQ_INDICES[symbol]?.name ?? kiteName, token: Number(r.instrument_token) });
    }
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function universeFile(): string {
  const pending = process.env.PENDING_WRITES_FILE?.trim() || 'data/pending-writes.json';
  return path.join(path.dirname(pending), 'equity-instruments.json');
}

const PRESET_GROUP: Partial<Record<EqPreset, string[]>> = { NIFTY50: ['N50'], NIFTYNEXT50: ['NN50'], NIFTY100: ['N50', 'NN50'], MIDCAP150: ['MID150'], SMALLCAP250: ['SML250'] };

export class Universe {
  private snap: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;
  private readonly file: string;
  private readonly now: () => number;

  constructor(private readonly deps: UniverseDeps) {
    this.file = deps.file ?? universeFile();
    this.now = deps.now ?? Date.now;
  }

  private readFile(): Snapshot | null {
    try {
      if (!existsSync(this.file)) return null;
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as Snapshot;
      if (!Array.isArray(s.stocks) || !s.stocks.length) return null;
      // Saved before indices / BSE stocks were added: usable, but due for a refresh from Kite.
      return Array.isArray(s.indices) && Array.isArray(s.bse) && s.v === 2 ? s : { ...s, fetchedAt: 0 };
    } catch {
      return null;
    }
  }

  private writeFile(s: Snapshot) {
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(s));
      renameSync(tmp, this.file);
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'could not save the equity stock list');
    }
  }

  private async fetch(): Promise<Snapshot> {
    const rows = await this.deps.kite((kc) => kc.getInstruments('NSE'));
    // BSE for its indices (SENSEX, BANKEX…) and stocks — without it the NSE stocks and indices still load.
    const bse = await this.deps.kite((kc) => kc.getInstruments('BSE')).catch((err: unknown) => {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'could not read Kite’s BSE list — BSE indices and stocks left out');
      return [] as KiteRow[];
    });
    const nifty = rows.find((r) => r.segment === 'INDICES' && r.tradingsymbol === 'NIFTY 50');
    const s: Snapshot = { v: 2, fetchedAt: this.now(), stocks: stocksFromKite(rows), indices: indicesFromKite(rows, bse), bse: bseStocksFromKite(bse), nifty50: nifty ? Number(nifty.instrument_token) : null };
    if (!s.stocks.length) throw new Error('Kite returned no NSE stocks');
    this.writeFile(s);
    log.info({ stocks: s.stocks.length, bse: s.bse!.length, indices: s.indices!.length }, 'equity stock list refreshed');
    return s;
  }

  /** The stock list: memory → file → Kite; refreshed from Kite once it is older than 18 h (the old list is used if that fails). */
  async snapshot(): Promise<Snapshot> {
    this.snap ??= this.readFile();
    const fresh = this.snap && this.now() - this.snap.fetchedAt < REFRESH_MS;
    if (fresh) return this.snap!;
    this.loading ??= this.fetch()
      .then((s) => (this.snap = s))
      .catch((err) => {
        if (this.snap) {
          log.warn({ err: err instanceof Error ? err.message : String(err) }, 'equity stock list refresh failed — using the saved one');
          return this.snap;
        }
        throw new Error(`The NSE stock list isn’t loaded yet and Kite couldn’t be reached (${err instanceof Error ? err.message : String(err)}). Log in to Kite and try again.`);
      })
      .finally(() => (this.loading = null));
    return this.loading;
  }

  async benchmarkToken(): Promise<number | null> {
    return (await this.snapshot()).nifty50;
  }

  /**
   * Every NSE stock with its sector, presets and market cap, then every BSE stock (one also on NSE takes its NSE
   * twin's sector, presets and market cap), then every index with its kind and groups.
   */
  async all(): Promise<EqStock[]> {
    const [snap, lists, fno, caps] = await Promise.all([
      this.snapshot(),
      this.deps.lists().catch(() => undefined),
      this.deps.fno().catch(() => [] as string[]),
      this.deps.caps ? this.deps.caps().catch(() => undefined) : undefined,
    ]);
    const listed = new Map((lists ?? []).map((l) => [l.symbol, l]));
    const fnoSet = new Set(fno);
    const liquid = this.deps.liquidity ? await this.deps.liquidity(snap.stocks).catch(() => undefined) : undefined;
    const indices = (snap.indices ?? []).map((ix): EqStock => {
      const info = EQ_INDICES[ix.symbol];
      const group = info?.group ?? (ix.symbol.startsWith('BSE:') ? 'BSE' : 'OTHER');
      const presets: EqPreset[] = ['IDX_ALL', EQ_INDEX_PRESET[group]];
      if (info?.fno) presets.push('IDX_FNO');
      return { symbol: ix.symbol, name: ix.name, token: ix.token, sector: EQ_INDEX_GROUP_LABEL[group], presets, index: true };
    });
    const twins = bseTwins(snap, caps);
    const nseTwin = new Map([...twins].map(([bse, nse]) => [nse, bse]));
    const amfiNse = new Map<string, number>();
    const amfiBse = new Map<string, number>();
    for (const c of caps?.amfi?.companies ?? []) {
      if (c.nse && c.nseCr) amfiNse.set(c.nse, c.nseCr);
      if (c.bse && (c.bseCr ?? c.nseCr)) amfiBse.set(c.bse, (c.bseCr ?? c.nseCr)!);
    }
    const nseCap = (symbol: string): Pick<EqStock, 'mcapCr' | 'mcapFrom'> => {
      const cr = caps?.nse?.cr[symbol];
      if (cr) return { mcapCr: cr, mcapFrom: 'NSE' };
      const avg = amfiNse.get(symbol);
      return avg ? { mcapCr: avg, mcapFrom: 'AMFI' } : { mcapCr: null };
    };
    const stocks = snap.stocks.map((s): EqStock => {
      const l = listed.get(s.symbol);
      const presets: EqPreset[] = ['ALL'];
      if (l) {
        presets.push('NIFTY500');
        for (const [p, groups] of Object.entries(PRESET_GROUP)) if (groups!.some((g) => l.groups.includes(g))) presets.push(p as EqPreset);
      }
      if (fnoSet.has(s.symbol)) presets.push('FNO');
      const turnoverCr = liquid?.cr.get(s.symbol) ?? null;
      if (turnoverCr !== null) for (const t of EQ_LIQUID_TIERS) if (turnoverCr >= t.minCr) presets.push(t.preset);
      const twin = nseTwin.get(s.symbol);
      return { symbol: s.symbol, name: s.name, token: s.token, sector: l?.sector ?? null, presets, exchange: 'NSE', ...(s.kite ? { kite: s.kite } : {}), ...(twin ? { twin: bseStockKey(twin) } : {}), ...nseCap(s.symbol), ...(liquid ? { turnoverCr } : {}) };
    });
    const nse = new Map(stocks.map((s) => [s.symbol, s]));
    const indexKeys = new Set(indices.map((ix) => ix.symbol));
    const bse = (snap.bse ?? []).flatMap((b): EqStock[] => {
      const key = bseStockKey(b.symbol);
      if (indexKeys.has(key)) return [];
      const twin = nse.get(twins.get(b.symbol) ?? '');
      if (twin) return [{ symbol: key, name: twin.name, token: b.token, sector: twin.sector, presets: twin.presets, exchange: 'BSE', twin: twin.symbol, mcapCr: twin.mcapCr, ...(twin.mcapFrom ? { mcapFrom: twin.mcapFrom } : {}) }];
      const cr = amfiBse.get(b.symbol);
      return [{ symbol: key, name: b.name, token: b.token, sector: null, presets: ['ALL'], exchange: 'BSE', mcapCr: cr ?? null, ...(cr ? { mcapFrom: 'AMFI' as const } : {}) }];
    });
    return [...stocks, ...bse, ...indices];
  }

  /** Each list with its count on this exchange (NSE unless asked). */
  async presets(exchange: EqExchangeFilter = 'NSE'): Promise<EqPresetInfo[]> {
    const [all, lists] = await Promise.all([this.all(), this.deps.lists().catch(() => undefined)]);
    const stocks = all.filter((s) => inExchange(s, exchange));
    // How many NSE stocks the liquid lists could measure (they need candles stored on this computer).
    const nse = all.filter((s) => s.exchange === 'NSE');
    const measured = nse.filter((s) => s.turnoverCr !== null && s.turnoverCr !== undefined).length;
    const liquidNote = !this.deps.liquidity
      ? undefined
      : !measured
        ? 'No candles stored on this computer yet, so liquidity can’t be measured — the app stores them after each close while Kite is logged in (the first fill takes about 2½ hours).'
        : measured < nse.length * 0.6
          ? `Measured on the ${measured.toLocaleString('en-IN')} of ${nse.length.toLocaleString('en-IN')} NSE stocks stored on this computer so far — the app stores the rest after each close.`
          : undefined;
    return EQ_PRESETS.map(({ value, label, of }) => {
      const count = stocks.filter((s) => s.presets.includes(value)).length;
      const liquidList = value.startsWith('LIQ');
      const fromNse = of === 'STOCKS' && value !== 'ALL' && value !== 'FNO' && !liquidList;
      const note = liquidList ? liquidNote : fromNse && !lists ? 'NSE’s index lists couldn’t be read right now — try again later' : of === 'INDICES' && !count ? 'Kite’s index list isn’t loaded yet — log in to Kite and try again' : undefined;
      return { preset: value, label, of, count, ...(note ? { note } : {}) };
    });
  }

  /** Stocks and indices — stocks on NSE unless another exchange is asked for (`symbols` finds any). */
  async search(q: { search?: string; preset?: EqPreset; symbols?: string[]; limit?: number; exchange?: EqExchangeFilter }): Promise<{ total: number; stocks: EqStock[] }> {
    let list = await this.all();
    if (!q.symbols) list = list.filter((s) => inExchange(s, q.exchange));
    if (q.preset) list = list.filter((s) => s.presets.includes(q.preset!));
    if (q.symbols) {
      const want = new Set(q.symbols);
      list = list.filter((s) => want.has(s.symbol));
    }
    const term = q.search?.trim().toUpperCase();
    if (term) {
      list = list.filter((s) => s.symbol.includes(term) || s.name.toUpperCase().includes(term) || (s.index && indexAliases(s.symbol).some((a) => a.includes(term))));
      // Exact and prefix symbol matches first.
      const sym = (s: EqStock) => plainSymbol(s.symbol);
      list.sort((a, b) => Number(sym(b) === term) - Number(sym(a) === term) || Number(sym(b).startsWith(term)) - Number(sym(a).startsWith(term)) || a.symbol.localeCompare(b.symbol));
    }
    return { total: list.length, stocks: q.limit ? list.slice(0, q.limit) : list };
  }

  /** Where these stocks' market caps come from, in words (null when none of them has one). */
  async capsNote(stocks: EqStock[]): Promise<string | null> {
    const caps = this.deps.caps ? await this.deps.caps().catch(() => undefined) : undefined;
    const from = new Set(stocks.map((s) => s.mcapFrom).filter(Boolean));
    if (!caps || !from.size) return null;
    const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const parts = [];
    if (from.has('NSE') && caps.nse) parts.push(`NSE’s list of ${day(caps.nse.date)} (shares × that day’s close)`);
    if (from.has('AMFI') && caps.amfi) parts.push(`AMFI’s 6-month average to ${day(caps.amfi.periodEnd)} for companies not in NSE’s list`);
    return parts.length ? `Market cap: ${parts.join('; ')}.` : null;
  }

  /** Stocks for these symbols (unknown symbols listed separately). */
  async resolve(symbols: string[]): Promise<{ found: EqStock[]; unknown: string[] }> {
    const bySymbol = new Map((await this.all()).map((s) => [s.symbol, s]));
    const found: EqStock[] = [];
    const unknown: string[] = [];
    for (const sym of [...new Set(symbols.map((s) => s.trim().toUpperCase()))]) {
      const s = bySymbol.get(sym);
      if (s) found.push(s);
      else unknown.push(sym);
    }
    return { found, unknown };
  }
}

/**
 * BSE symbol → the same company's NSE symbol, for BSE stocks also listed on NSE. AMFI's list says which company is
 * which (BSE and NSE symbols differ for a few: GVTD / GVT&D); one AMFI doesn't have (listed since) is matched when
 * NSE has the same symbol and AMFI doesn't give that NSE symbol to another company.
 */
export function bseTwins(snap: Pick<Snapshot, 'stocks' | 'bse'>, caps: MarketCaps | undefined): Map<string, string> {
  const nse = new Set(snap.stocks.map((s) => s.symbol));
  const nseOfBse = new Map<string, string | null>();
  const bseOfNse = new Map<string, string>();
  for (const c of caps?.amfi?.companies ?? []) {
    if (c.bse) nseOfBse.set(c.bse, c.nse);
    if (c.nse && c.bse) bseOfNse.set(c.nse, c.bse);
  }
  const out = new Map<string, string>();
  for (const b of snap.bse ?? []) {
    const listed = nseOfBse.get(b.symbol);
    const twin = listed !== undefined ? listed : !bseOfNse.has(b.symbol) || bseOfNse.get(b.symbol) === b.symbol ? b.symbol : null;
    if (twin && nse.has(twin)) out.set(b.symbol, twin);
  }
  return out;
}
