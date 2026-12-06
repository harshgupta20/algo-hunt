/**
 * Market capitalisation for the screener's filter. Never in the database. It is kept in memory and in
 * data/equity-mcap.json, so a restart doesn't download again. Two official lists:
 *  - NSE stocks: NSE's daily market-cap list (mcapDDMMYYYY.csv inside the PR zip on nsearchives). It gives each
 *    company's shares outstanding × its close that day, published after the close. Read once a day.
 *  - BSE-only companies (and an NSE stock missing from NSE's list): AMFI's half-year "average market
 *    capitalisation" list. It covers every listed company with its BSE and NSE symbols, which is also how a BSE
 *    listing is matched to the same company on NSE. A 6-month average, so approximate for these.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { childLogger } from '../../utils/logger';
import { unzipEntry, xlsxRows } from './archive';

const log = childLogger('equity');
const REFRESH_MS = 18 * 3600_000;
const RETRY_MS = 30 * 60_000;
const IST_MS = 5.5 * 3600_000;
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface AmfiCompany {
  /** BSE symbol (Kite's BSE tradingsymbol), NSE symbol — null when not listed there. */
  bse: string | null;
  nse: string | null;
  /** 6-month average market cap on each exchange, ₹ crore. */
  bseCr: number | null;
  nseCr: number | null;
}

export interface MarketCaps {
  /** NSE's list: its trading date (yyyy-mm-dd) and ₹ crore by NSE symbol. */
  nse: { date: string; cr: Record<string, number> } | null;
  /** AMFI's list: the last day of the half-year it averages (yyyy-mm-dd) and every company in it. */
  amfi: { periodEnd: string; companies: AmfiCompany[] } | null;
}

interface Saved extends MarketCaps {
  /** When the lists were last checked for newer ones (ms). */
  checkedAt: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') ((cur += '"'), i++);
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (out.push(cur), (cur = ''));
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** "04 DEC 2026" / "31 December 2025" → "2026-12-04" / "2025-12-31" (null when it isn't a date). */
export function dateOf(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*[\s-]+(\d{4})$/);
  const month = m ? MONTHS.findIndex((x) => x.toLowerCase() === m[2]!.toLowerCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${pad(month + 1)}-${pad(Number(m[1]))}` : null;
}

/** NSE's mcap CSV: "Trade Date,Symbol,Series,Security Name,…,Issue Size,Close Price…,Market Cap(Rs.)" → ₹ crore by symbol. */
export function parseNseMcap(csv: string): { date: string; cr: Record<string, number> } {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = splitCsv(lines[0] ?? '').map((h) => h.trim().toLowerCase());
  const at = (re: RegExp) => head.findIndex((h) => re.test(h));
  const [iDate, iSymbol, iSeries, iCap] = [at(/^trade date/), at(/^symbol$/), at(/^series$/), at(/^market cap/)];
  if (iSymbol < 0 || iCap < 0) throw new Error('NSE’s market-cap file has no Symbol / Market Cap column');
  const cr: Record<string, number> = {};
  const series: Record<string, string> = {};
  let date: string | null = null;
  for (const line of lines.slice(1)) {
    const c = splitCsv(line).map((x) => x.trim());
    const symbol = c[iSymbol]?.toUpperCase();
    const rupees = Number(c[iCap]);
    if (!symbol || !Number.isFinite(rupees) || rupees <= 0) continue;
    date ??= iDate >= 0 ? dateOf(c[iDate] ?? '') : null;
    const s = iSeries >= 0 ? (c[iSeries] ?? '') : '';
    // One row per symbol in practice; if there were two, the EQ series wins.
    if (symbol in cr && (series[symbol] === 'EQ' || s !== 'EQ')) continue;
    cr[symbol] = round2(rupees / 1e7);
    series[symbol] = s;
  }
  if (!date) throw new Error('NSE’s market-cap file has no trade date');
  return { date, cr };
}

/** AMFI's sheet: a title ("… six months ended 31 December 2025"), a header row, then one row per company. */
export function parseAmfi(rows: string[][]): NonNullable<MarketCaps['amfi']> {
  const title =
    rows
      .slice(0, 3)
      .flat()
      .find((c) => /ended/i.test(c)) ?? '';
  const periodEnd = dateOf(title.match(/ended\s+(.+?)\s*$/i)?.[1] ?? '');
  const h = rows.findIndex((r) => r.some((c) => /^bse symbol$/i.test(c.trim())) && r.some((c) => /^nse symbol$/i.test(c.trim())));
  if (!periodEnd || h < 0) throw new Error('AMFI’s list has an unexpected layout');
  const head = rows[h]!.map((c) => c.trim().toLowerCase());
  const at = (re: RegExp) => head.findIndex((c) => re.test(c));
  const [iBse, iBseCr, iNse, iNseCr] = [at(/^bse symbol$/), at(/^bse .*market cap/), at(/^nse symbol$/), at(/^nse .*market cap/)];
  const sym = (v: string | undefined) => {
    const s = (v ?? '').trim().toUpperCase();
    return s && s !== '-' ? s : null;
  };
  const crOf = (v: string | undefined) => {
    const n = Number((v ?? '').trim());
    return Number.isFinite(n) && n > 0 ? round2(n) : null;
  };
  const companies: AmfiCompany[] = [];
  for (const r of rows.slice(h + 1)) {
    const c = { bse: sym(r[iBse]), nse: sym(r[iNse]), bseCr: crOf(r[iBseCr]), nseCr: crOf(r[iNseCr]) };
    if (c.bse || c.nse) companies.push(c);
  }
  return { periodEnd, companies };
}

/** NSE's PR zip for each weekday from today back 10 days, newest first (IST dates). */
export function nseListUrls(now: number): Array<{ date: string; url: string }> {
  const out = [];
  for (let back = 0; back <= 10; back++) {
    const t = now + IST_MS - back * 86_400_000;
    const d = new Date(t);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const [dd, mm, yy] = [pad(d.getUTCDate()), pad(d.getUTCMonth() + 1), String(d.getUTCFullYear()).slice(2)];
    out.push({ date: isoOf(t), url: `https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR${dd}${mm}${yy}.zip` });
  }
  return out;
}

/** AMFI's half-year lists that may be out (the last three half-years ended), newest first, on both of its hosts. */
export function amfiListUrls(now: number): Array<{ periodEnd: string; urls: string[] }> {
  const today = isoOf(now + IST_MS);
  const year = Number(today.slice(0, 4));
  const ends = [`${year}-12-31`, `${year}-06-30`, `${year - 1}-12-31`, `${year - 1}-06-30`].filter((d) => d < today).slice(0, 3);
  return ends.map((periodEnd) => {
    const name = `AverageMarketCapitalization${periodEnd.slice(8)}${MONTHS[Number(periodEnd.slice(5, 7)) - 1]}${periodEnd.slice(0, 4)}.xlsx`;
    return { periodEnd, urls: [`https://portal.amfiindia.com/spages/${name}`, `https://www.amfiindia.com/Themes/Theme1/downloads/${name}`] };
  });
}

/** GET a file: its bytes, or null when it isn't there (404 / an HTML page instead of the file). */
export async function fetchFile(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: '*/*' }, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // Both sites answer a missing file with an HTML page now and then; a zip / xlsx starts with "PK".
  return buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b ? buf : null;
}

export function marketCapFile(): string {
  const pending = process.env.PENDING_WRITES_FILE?.trim() || 'data/pending-writes.json';
  return path.join(path.dirname(pending), 'equity-mcap.json');
}

export interface MarketCapDeps {
  fetch?: (url: string) => Promise<Buffer | null>;
  file?: string;
  now?: () => number;
}

export class MarketCapList {
  private data: Saved | null = null;
  private loading: Promise<Saved> | null = null;
  private readonly fetch: (url: string) => Promise<Buffer | null>;
  private readonly file: string;
  private readonly now: () => number;

  constructor(deps: MarketCapDeps = {}) {
    this.fetch = deps.fetch ?? fetchFile;
    this.file = deps.file ?? marketCapFile();
    this.now = deps.now ?? Date.now;
  }

  /** The lists. Once a day, newer ones are looked for in the background while the saved ones are used; the first time ever, this waits for them. */
  async get(): Promise<MarketCaps> {
    this.data ??= this.readFile();
    if (this.data && this.now() - this.data.checkedAt < REFRESH_MS) return this.data;
    this.loading ??= this.refresh().finally(() => (this.loading = null));
    return this.data ?? this.loading;
  }

  private readFile(): Saved | null {
    try {
      if (!existsSync(this.file)) return null;
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as Saved;
      return typeof s.checkedAt === 'number' ? s : null;
    } catch {
      return null;
    }
  }

  private writeFile(s: Saved) {
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(s));
      renameSync(tmp, this.file);
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'could not save the market-cap lists');
    }
  }

  private async refresh(): Promise<Saved> {
    const old = this.data;
    let failed = false;
    const nse = await this.latestNse(old?.nse?.date).catch((err: unknown) => {
      failed = true;
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'could not read NSE’s market-cap list — using the saved one');
      return null;
    });
    const amfi = await this.latestAmfi(old?.amfi?.periodEnd).catch((err: unknown) => {
      failed = true;
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'could not read AMFI’s market-cap list — using the saved one');
      return null;
    });
    // A failed look is tried again in 30 minutes, not tomorrow.
    const s: Saved = { checkedAt: failed ? this.now() - REFRESH_MS + RETRY_MS : this.now(), nse: nse ?? old?.nse ?? null, amfi: amfi ?? old?.amfi ?? null };
    if (nse || amfi)
      log.info({ nse: s.nse?.date, nseStocks: s.nse ? Object.keys(s.nse.cr).length : 0, amfi: s.amfi?.periodEnd, amfiCompanies: s.amfi?.companies.length ?? 0 }, 'market-cap lists refreshed');
    this.writeFile(s);
    this.data = s;
    return s;
  }

  /** The newest NSE list after `after` (null when there's none newer). */
  private async latestNse(after: string | undefined): Promise<MarketCaps['nse']> {
    for (const { date, url } of nseListUrls(this.now())) {
      if (after && date <= after) return null;
      const zip = await this.fetch(url);
      if (!zip) continue;
      const csv = unzipEntry(zip, /^mcap\d{8}\.csv$/i);
      if (!csv) throw new Error(`${url} has no market-cap file`);
      return parseNseMcap(csv.toString('latin1'));
    }
    return null;
  }

  /** The newest AMFI list after `after` (null when there's none newer). */
  private async latestAmfi(after: string | undefined): Promise<MarketCaps['amfi']> {
    for (const { periodEnd, urls } of amfiListUrls(this.now())) {
      if (after && periodEnd <= after) return null;
      for (const url of urls) {
        const xlsx = await this.fetch(url);
        if (xlsx) return parseAmfi(xlsxRows(xlsx));
      }
    }
    return null;
  }
}
