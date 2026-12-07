/**
 * Reading the Google Form's responses sheet (as CSV): which column is which (by its title — the Form's question
 * titles, with a few other common names), and each row as an order. A row the journal can't use is skipped and
 * listed with the reason; nothing in the sheet is ever changed.
 */
import type { JrAction, JrDateOrder, JrOrderInput, JrSheetIssue } from './types';

/** RFC 4180 CSV: quoted cells may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export type JrColumn = 'timestamp' | 'date' | 'account' | 'action' | 'symbol' | 'qty' | 'price' | 'stopLoss' | 'target' | 'strategy' | 'tags' | 'comments';

/** The question titles the Form should have (what the setup guide shows), and the other names a column may have. */
export const JR_COLUMNS: Array<{ key: JrColumn; title: string; means: string; names: string[] }> = [
  { key: 'timestamp', title: 'Timestamp', means: 'When the row was sent (Google adds it)', names: ['timestamp'] },
  { key: 'date', title: 'Date', means: 'Trade date', names: ['date', 'tradedate', 'dateoftrade', 'orderdate', 'transactiondate'] },
  { key: 'account', title: 'Account', means: 'Account', names: ['account', 'accountname', 'acc', 'portfolio', 'demat', 'dematac', 'dematacc', 'tradingaccount'] },
  { key: 'action', title: 'Action', means: 'Buy / Sell / Move SL or target', names: ['action', 'side', 'buysell', 'buyorsell', 'type', 'tradetype', 'transaction', 'transactiontype', 'ordertype'] },
  { key: 'symbol', title: 'Stock', means: 'Stock', names: ['stock', 'stockname', 'symbol', 'stocksymbol', 'scrip', 'scripname', 'ticker', 'share', 'company', 'instrument'] },
  { key: 'qty', title: 'Quantity', means: 'Quantity', names: ['quantity', 'qty', 'shares', 'noofshares', 'numberofshares', 'units'] },
  { key: 'price', title: 'Price', means: 'Price', names: ['price', 'rate', 'tradeprice', 'avgprice', 'averageprice', 'executedprice', 'executionprice'] },
  { key: 'stopLoss', title: 'Stop loss', means: 'Stop-loss', names: ['stoploss', 'sl', 'stop', 'stoplossprice', 'slprice'] },
  { key: 'target', title: 'Target', means: 'Target', names: ['target', 'tgt', 'targetprice'] },
  { key: 'strategy', title: 'Strategy', means: 'Strategy', names: ['strategy', 'strategyname', 'strat', 'system'] },
  { key: 'tags', title: 'Setups', means: 'Setups / tags', names: ['setups', 'setup', 'tags', 'tag', 'pattern', 'patterns'] },
  { key: 'comments', title: 'Comments', means: 'Comments', names: ['comments', 'comment', 'notes', 'note', 'remarks', 'remark', 'reason', 'journal'] },
];

/** "Stop loss (optional)" → "stoploss": letters and digits only, words in brackets dropped. */
export const headerKey = (title: string) =>
  title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const iso = (y: number, m: number, d: number): string | null => {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? t.toISOString().slice(0, 10) : null;
};

/** A date as a sheet may hold it: 2026-12-07, 07/12/2026 (or 12/07/2026 — `order`), 7 Dec 2026, Dec 7, 2026, with or without a time. */
export function parseDate(raw: string, order: JrDateOrder): string | null {
  const s = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(s);
  if (m) return order === 'DMY' ? iso(+m[3]!, +m[2]!, +m[1]!) : iso(+m[3]!, +m[1]!, +m[2]!);
  m = /^(\d{1,2})[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{2,4})\b/i.exec(s);
  if (m) {
    const mon = MONTHS.indexOf(m[2]!.toLowerCase());
    return mon < 0 ? null : iso(+m[3]!, mon + 1, +m[1]!);
  }
  m = /^([a-z]{3})[a-z]*[\s-]+(\d{1,2}),?[\s-]+(\d{2,4})\b/i.exec(s);
  if (m) {
    const mon = MONTHS.indexOf(m[1]!.toLowerCase());
    return mon < 0 ? null : iso(+m[3]!, mon + 1, +m[2]!);
  }
  return null;
}

/**
 * Day-first or month-first from a Google Form's Timestamps (the moment each row was sent — Google writes them in the
 * sheet's own format, e.g. US 12/7/2026 = 7 Dec). The wrong order shows as: rows sent in the future, rows out of the
 * order they were sent in, or — the rows just sent — months away from today while the other order says today.
 * null: the Timestamps can't tell.
 */
export function stampOrderOf(stamps: string[], today: string): JrDateOrder | null {
  const read = (order: JrDateOrder) => stamps.map((s) => (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/.test(s.trim()) ? parseDate(s, order) : null)).filter((d): d is string => !!d);
  const dmy = read('DMY');
  const mdy = read('MDY');
  if (!dmy.length || !mdy.length) return null;
  const later = (ds: string[]) => ds.filter((d) => d > today).length;
  if (later(dmy) !== later(mdy)) return later(dmy) < later(mdy) ? 'DMY' : 'MDY';
  const backwards = (ds: string[]) => ds.filter((d, i) => i > 0 && d < ds[i - 1]!).length;
  if (backwards(dmy) !== backwards(mdy)) return backwards(dmy) < backwards(mdy) ? 'DMY' : 'MDY';
  const days = (ds: string[]) => (Date.parse(today) - Date.parse(ds.reduce((a, b) => (a > b ? a : b)))) / 86_400_000;
  const [a, b] = [days(dmy), days(mdy)];
  if (a <= 45 && b > 45) return 'DMY';
  if (b <= 45 && a > 45) return 'MDY';
  return null;
}

/** Day-first or month-first, from the dates themselves (a 13th–31st shows which); `fallback` when they can't tell. */
export function dateOrderOf(values: string[], fallback: JrDateOrder): JrDateOrder;
export function dateOrderOf(values: string[], fallback: null): JrDateOrder | null;
export function dateOrderOf(values: string[], fallback: JrDateOrder | null): JrDateOrder | null {
  let dmy = 0;
  let mdy = 0;
  for (const v of values) {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/.exec(v.trim());
    if (!m) continue;
    if (+m[1]! > 12) dmy++;
    else if (+m[2]! > 12) mdy++;
  }
  return dmy > mdy ? 'DMY' : mdy > dmy ? 'MDY' : fallback;
}

/** "₹1,250.50" → 1250.5; blank or "-" → null; anything else not a number → NaN. */
export function parseNumber(raw: string | undefined): number | null {
  const s = (raw ?? '').replace(/₹|rs\.?|inr|,|\s/gi, '');
  if (s === '' || s === '-' || s === '—') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Buy · Sell · Move stop-loss / target, however it was written. */
export function parseAction(raw: string): JrAction | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/\b(sell|sold|exit|book|square)/.test(s)) return 'SELL';
  if (/\b(buy|bought|add|long|entry)/.test(s)) return 'BUY';
  if (/(move|trail|update|modif|change|\bsl\b|stop|target)/.test(s)) return 'MOVE';
  if (s === 'b') return 'BUY';
  if (s === 's') return 'SELL';
  return null;
}

/** "NSE:TATAMOTORS-EQ" → "TATAMOTORS". */
export const cleanSymbol = (raw: string) =>
  raw
    .trim()
    .toUpperCase()
    .replace(/^(NSE|BSE)\s*:\s*/, '')
    .replace(/-(EQ|BE|BZ|SM|ST)$/, '')
    .replace(/\s+/g, ' ');

export interface SheetRead {
  rows: number;
  /** Each order with its row number and key (the row's Timestamp — the same response keeps its key when edited). */
  orders: Array<{ row: number; key: string; order: JrOrderInput }>;
  issues: JrSheetIssue[];
  columns: Array<{ title: string; means: string | null }>;
  /** How dates like 12/7/2026 were read (null: nothing read). */
  dateOrder: JrDateOrder | null;
}

/**
 * The orders in a responses sheet. `fields`: the trader's own dropdowns (a column titled like one, or like one of
 * its old names, is read into it). `today` ('YYYY-MM-DD'): a date after it is listed to check.
 */
export function readSheet(csv: string, opts: { fields: Array<{ name: string; aliases?: string[] }>; dateOrder: JrDateOrder; today: string }): SheetRead {
  const table = parseCsv(csv);
  const head = table[0] ?? [];
  const body = table.slice(1);
  const at = new Map<JrColumn, number>();
  const fieldAt = new Map<string, number>();
  const fieldByKey = new Map(opts.fields.flatMap((f) => [f.name, ...(f.aliases ?? [])].map((n) => [headerKey(n), f.name] as const)));
  const columns = head.map((title, i) => {
    const k = headerKey(title);
    const field = fieldByKey.get(k);
    if (field && !fieldAt.has(field)) {
      fieldAt.set(field, i);
      return { title, means: `Your dropdown “${field}”` };
    }
    const col = JR_COLUMNS.find((c) => c.names.includes(k));
    if (col && !at.has(col.key)) {
      at.set(col.key, i);
      return { title, means: col.means };
    }
    return { title, means: null };
  });
  const issues: JrSheetIssue[] = [];
  const orders: SheetRead['orders'] = [];
  const missing = (['action', 'symbol', 'qty', 'price'] as const).filter((k) => !at.has(k));
  if (!at.has('date') && !at.has('timestamp')) missing.push('date' as never);
  if (missing.length) {
    const titles = missing.map((k) => `“${JR_COLUMNS.find((c) => c.key === k)!.title}”`).join(', ');
    issues.push({ row: 1, level: 'SKIPPED', message: `No ${titles} column — the sheet's first row must hold the Form's question titles (see the setup guide). Nothing was read.` });
    return { rows: body.length, orders, issues, columns, dateOrder: null };
  }
  const cell = (r: string[], k: JrColumn) => {
    const i = at.get(k);
    return i === undefined ? '' : (r[i] ?? '').trim();
  };
  const dateCells = body.flatMap((r) => [cell(r, 'date'), cell(r, 'timestamp')]).filter(Boolean);
  // A 13th–31st tells; else the Form's Timestamps; else the trader's setting
  const order = dateOrderOf(dateCells, null) ?? stampOrderOf(body.map((r) => cell(r, 'timestamp')).filter(Boolean), opts.today) ?? opts.dateOrder;
  const seen = new Map<string, number>();

  body.forEach((r, i) => {
    const row = i + 2;
    const skip = (message: string) => issues.push({ row, level: 'SKIPPED', message });
    const check = (message: string) => issues.push({ row, level: 'CHECK', message });
    const stamp = cell(r, 'timestamp');
    const base = stamp || `row-${row}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const key = n === 1 ? base : `${base}#${n}`;

    const rawDate = cell(r, 'date') || stamp;
    const date = rawDate ? parseDate(rawDate, order) : null;
    if (!date) return skip(rawDate ? `Date “${rawDate}” isn't a date` : 'No date');
    const action = parseAction(cell(r, 'action'));
    if (!action) return skip(cell(r, 'action') ? `Action “${cell(r, 'action')}” — use Buy, Sell or Move stop-loss / target` : 'No action (Buy / Sell)');
    const symbol = cleanSymbol(cell(r, 'symbol'));
    if (!symbol) return skip('No stock');
    const qty = parseNumber(cell(r, 'qty'));
    const price = parseNumber(cell(r, 'price'));
    const stopLoss = parseNumber(cell(r, 'stopLoss'));
    const target = parseNumber(cell(r, 'target'));
    if (Number.isNaN(stopLoss) || (stopLoss !== null && stopLoss <= 0)) return skip(`Stop loss “${cell(r, 'stopLoss')}” isn't a price`);
    if (Number.isNaN(target) || (target !== null && target <= 0)) return skip(`Target “${cell(r, 'target')}” isn't a price`);
    if (action === 'MOVE') {
      if (stopLoss === null && target === null) return skip('A stop-loss / target change without a new stop-loss or target');
    } else {
      if (qty === null || Number.isNaN(qty) || qty <= 0) return skip(qty === null ? 'No quantity' : `Quantity “${cell(r, 'qty')}” isn't a number above 0`);
      if (price === null || Number.isNaN(price) || price <= 0) return skip(price === null ? 'No price' : `Price “${cell(r, 'price')}” isn't a price`);
      if (!Number.isInteger(qty)) check(`Quantity ${qty} isn't a whole number of shares`);
    }
    if (date > opts.today) check(`Date ${date} is in the future`);
    const tags = cell(r, 'tags')
      .split(/[,;]/)
      .map((t) => t.trim())
      .filter(Boolean);
    const fields: Record<string, string> = {};
    for (const [name, idx] of fieldAt) {
      const v = (r[idx] ?? '').trim();
      if (v) fields[name] = v;
    }
    orders.push({
      row,
      key,
      order: {
        date,
        account: cell(r, 'account'),
        action,
        symbol,
        qty: action === 'MOVE' ? 0 : qty!,
        price: action === 'MOVE' ? 0 : price!,
        stopLoss,
        target,
        strategy: cell(r, 'strategy') || null,
        tags,
        fields,
        comments: cell(r, 'comments') || null,
      },
    });
  });
  return { rows: body.length, orders, issues, columns, dateOrder: order };
}

/**
 * The CSV address of a Google Sheet link — "Publish to web" links (CSV or web page) as CSV; a sheet's own link
 * (…/spreadsheets/d/<id>/edit#gid=<tab>) as its CSV export (the sheet must be shared as "anyone with the link").
 * Null for anything that isn't a Google Sheet (the app reads nothing else).
 */
export function sheetCsvUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'docs.google.com' || !u.pathname.startsWith('/spreadsheets/')) return null;
  const pub = /^\/spreadsheets\/d\/e\/([^/]+)\/pub(html)?$/.exec(u.pathname);
  if (pub) {
    // "Publish to web" — as a web page (pubhtml) or a file: the same sheet as CSV
    u.pathname = `/spreadsheets/d/e/${pub[1]}/pub`;
    u.hash = '';
    u.searchParams.set('output', 'csv');
    return u.toString();
  }
  const id = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(u.pathname)?.[1];
  if (!id || id === 'e') return null;
  // No tab in the link: Google's first tab (a Form's sheet numbers its responses tab itself — there may be no tab 0)
  const gid = /gid=(\d+)/.exec(u.hash)?.[1] ?? u.searchParams.get('gid');
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}
