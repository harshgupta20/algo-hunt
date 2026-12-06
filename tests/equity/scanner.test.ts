/**
 * The scanner's stock filters: the market-cap lists (NSE's daily zip, AMFI's half-year xlsx — read with our own
 * zip / xlsx reader), the cache that refreshes them, BSE stocks matched to the same company on NSE, the exchange /
 * market-cap filters, and a screen's rows carrying exchange and market cap.
 */
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { EqScreenJob, EqStock } from '../../src/shared/equity';
import { all, cond, defaultDefinition, inExchange, ind, isIndexSymbol, mcapText, num, passesMcap, plainSymbol, tradingViewSymbol } from '../../src/shared/equity';
import { unzipEntry, xlsxRows, zipNames } from '../../src/server/equity/data/archive';
import { CandleCache, type DailySource } from '../../src/server/equity/data/candles';
import { MarketCapList, amfiListUrls, dateOf, nseListUrls, parseAmfi, parseNseMcap, type MarketCaps } from '../../src/server/equity/data/marketCap';
import { Universe, bseStocksFromKite, bseTwins } from '../../src/server/equity/data/universe';
import { EquityService } from '../../src/server/equity/EquityService';
import { MemoryEquityStore } from '../../src/server/equity/store/MemoryEquityStore';

/** A zip of these files (deflated, or stored when `store`). */
function zip(files: Record<string, string>, store = false): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = store ? raw : deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** An xlsx whose first sheet holds these rows (strings shared, numbers as numbers). */
function xlsx(rows: Array<Array<string | number | null>>): Buffer {
  const strings: string[] = [];
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const col = (i: number) => String.fromCharCode(65 + i);
  const sheet = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          if (v === null) return '';
          const ref = `${col(ci)}${ri + 1}`;
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          strings.push(v);
          return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  return zip({
    '[Content_Types].xml': '<Types/>',
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
  });
}

const NSE_CSV = [
  'Trade Date,Symbol,Series,Security Name,Category,Last Trade Date,Face Value(Rs.),Issue Size,Close Price/Paid up value(Rs.),Market Cap(Rs.)              ',
  '04 DEC 2026,AAA,EQ,AAA LTD                  ,Listed    ,04 DEC 2026,               5.00,          35286502,            175.70,     6200191266.40 ',
  '04 DEC 2026,BBB,EQ,BBB LTD                  ,Listed    ,04 DEC 2026,               1.00,         428878523,           1220.00,   523231798060.00    ',
  '04 DEC 2026,TINY,BE,TINY LTD                ,Listed    ,04 DEC 2026,              10.00,            100000,             50.00,         5000000.00',
  ' , , , , , , , , , ',
  '',
].join('\r\n');

const AMFI_ROWS: Array<Array<string | number | null>> = [
  ['Average Market Capitalization of listed companies during the six months ended 30 June 2026'],
  ['Sr. No.', 'Company name', 'ISIN', 'BSE Symbol', 'BSE 6 month Avg Total Market Cap in (Rs. Crs.)', 'NSE Symbol', 'NSE 6 month Avg Total Market Cap (Rs. Crs.)', 'MSEI Symbol', 'MSEI 6 month Avg', 'Average of All Exchanges (Rs. Cr.)'],
  [1, 'AAA Ltd', 'INE000A01001', 'AAA', 600.5, 'AAA', 600.4, '-', '-', 600.45],
  [2, 'GVT & D Ltd', 'INE000A01002', 'GVTD ', 102435.16, 'GVT&D', 102441.57, '-', '-', 102438],
  [3, 'Small Co', 'INE000A01003', 'SMALLCO', 85.25, '-', '-', '-', '-', 85.25],
  [4, 'Other Co (BSE only)', 'INE000A01004', 'BBB', 40, '-', '-', '-', '-', 40],
  [5, 'Real BBB Ltd', 'INE000A01005', 'BBBLTD', 52000, 'BBB', 52100, '-', '-', 52050],
  [6, 'MSEI only', 'INE000A01006', '-', '-', '-', '-', 'MSEIONLY', 3, 3],
];

describe('zip and xlsx', () => {
  it('reads deflated and stored entries by name or pattern', () => {
    for (const store of [false, true]) {
      const z = zip({ 'readme.txt': 'hello', 'mcap04122026.csv': NSE_CSV }, store);
      expect(zipNames(z)).toEqual(['readme.txt', 'mcap04122026.csv']);
      expect(unzipEntry(z, 'readme.txt')!.toString()).toBe('hello');
      expect(unzipEntry(z, /^mcap\d{8}\.csv$/)!.toString()).toBe(NSE_CSV);
      expect(unzipEntry(z, 'missing')).toBeNull();
    }
    expect(() => zipNames(Buffer.from('<html>not found</html>'))).toThrow(/not a zip/);
  });

  it('an xlsx sheet as rows of text, empty cells kept in place, entities decoded', () => {
    const rows = xlsxRows(xlsx([['a', null, 'c & d'], [1.5, 'x']]));
    expect(rows).toEqual([
      ['a', '', 'c & d'],
      ['1.5', 'x'],
    ]);
  });
});

describe('market-cap lists', () => {
  it('NSE’s daily list: ₹ crore by symbol, with its trade date', () => {
    const r = parseNseMcap(NSE_CSV);
    expect(r.date).toBe('2026-12-04');
    expect(r.cr).toEqual({ AAA: 620.02, BBB: 52323.18, TINY: 0.5 });
  });

  it('AMFI’s list: the half-year, both symbols (trimmed, "-" = not listed) and each exchange’s average', () => {
    const r = parseAmfi(xlsxRows(xlsx(AMFI_ROWS)));
    expect(r.periodEnd).toBe('2026-06-30');
    expect(r.companies).toHaveLength(5);
    expect(r.companies[1]).toEqual({ bse: 'GVTD', nse: 'GVT&D', bseCr: 102435.16, nseCr: 102441.57 });
    expect(r.companies[2]).toEqual({ bse: 'SMALLCO', nse: null, bseCr: 85.25, nseCr: null });
    expect(() => parseAmfi([['something else']])).toThrow(/layout/);
  });

  it('dates and where to look: weekdays back from today (IST), the last three half-years on both AMFI hosts', () => {
    expect(dateOf('04 DEC 2026')).toBe('2026-12-04');
    expect(dateOf('31 December 2025')).toBe('2025-12-31');
    expect(dateOf('nope')).toBeNull();
    // Sunday 6 Dec 2026, 2 am IST: Friday's list first.
    const urls = nseListUrls(Date.parse('2026-12-06T02:00:00+05:30'));
    expect(urls[0]).toEqual({ date: '2026-12-04', url: 'https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR041226.zip' });
    expect(urls.every((u) => ![0, 6].includes(new Date(`${u.date}T00:00:00Z`).getUTCDay()))).toBe(true);
    const amfi = amfiListUrls(Date.parse('2026-12-06T02:00:00+05:30'));
    expect(amfi.map((a) => a.periodEnd)).toEqual(['2026-06-30', '2025-12-31', '2025-06-30']);
    expect(amfi[0]!.urls).toEqual(['https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx', 'https://www.amfiindia.com/Themes/Theme1/downloads/AverageMarketCapitalization30Jun2026.xlsx']);
  });

  it('downloaded once, saved for a restart, refreshed a day later (newer files only), the saved ones kept when a site fails', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'eq-mcap-')), 'equity-mcap.json');
    const clock = { now: Date.parse('2026-12-06T10:00:00+05:30') };
    const files = new Map<string, Buffer>([
      ['https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR041226.zip', zip({ 'mcap04122026.csv': NSE_CSV, 'readme.txt': 'x' })],
      ['https://www.amfiindia.com/Themes/Theme1/downloads/AverageMarketCapitalization30Jun2026.xlsx', xlsx(AMFI_ROWS)],
    ]);
    const asked: string[] = [];
    let down = false;
    const fetch = async (url: string) => {
      asked.push(url);
      if (down) throw new Error('network down');
      return files.get(url) ?? null;
    };
    const list = new MarketCapList({ fetch, file, now: () => clock.now });
    const first = await list.get();
    expect(first.nse?.date).toBe('2026-12-04');
    expect(first.amfi?.periodEnd).toBe('2026-06-30');
    expect(existsSync(file)).toBe(true);

    // A restart the same day: from the file, nothing downloaded.
    asked.length = 0;
    const again = await new MarketCapList({ fetch, file, now: () => clock.now }).get();
    expect(again.nse?.cr.AAA).toBe(620.02);
    expect(asked).toEqual([]);

    // Next Monday evening: Monday's NSE list is new; AMFI has nothing newer than June, so only 31 Dec 2026 isn't asked (not over yet).
    clock.now = Date.parse('2026-12-07T19:00:00+05:30');
    files.set('https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR071226.zip', zip({ 'mcap07122026.csv': NSE_CSV.replace(/04 DEC 2026/g, '07 DEC 2026') }));
    asked.length = 0;
    const later = new MarketCapList({ fetch, file, now: () => clock.now });
    expect((await later.get()).nse?.date).toBe('2026-12-04'); // the saved one at once…
    await new Promise((r) => setTimeout(r, 10));
    expect((await later.get()).nse?.date).toBe('2026-12-07'); // …the new one once it's in
    expect(asked.filter((u) => u.includes('amfi'))).toEqual([]); // June is the newest half-year that has ended

    // Two days on, both sites down: the saved lists stay.
    clock.now = Date.parse('2026-12-09T19:00:00+05:30');
    down = true;
    const failing = new MarketCapList({ fetch, file, now: () => clock.now });
    await failing.get();
    await new Promise((r) => setTimeout(r, 10));
    expect((await failing.get()).nse?.date).toBe('2026-12-07');
  });
});

const NSE_ROWS = [
  { instrument_token: 1, tradingsymbol: 'AAA', name: 'AAA LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 2, tradingsymbol: 'BBB', name: 'BBB LTD', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 3, tradingsymbol: 'GVT&D', name: 'GVT AND D', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 4, tradingsymbol: 'NEWCO', name: 'NEW CO', segment: 'NSE', instrument_type: 'EQ' },
  { instrument_token: 99, tradingsymbol: 'NIFTY 50', name: 'NIFTY 50', segment: 'INDICES', instrument_type: 'EQ' },
];
const BSE_ROWS = [
  { instrument_token: 265, tradingsymbol: 'SENSEX', name: 'SENSEX', segment: 'INDICES', instrument_type: 'EQ', exchange_token: 1 },
  { instrument_token: 1001, exchange_token: 500001, tradingsymbol: 'AAA', name: 'AAA ', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1002, exchange_token: 500002, tradingsymbol: 'GVTD', name: 'GVT & D', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1003, exchange_token: 500003, tradingsymbol: 'SMALLCO', name: 'SMALL  CO', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1004, exchange_token: 500004, tradingsymbol: 'BBB', name: 'OTHER CO', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1005, exchange_token: 500005, tradingsymbol: 'BBBLTD', name: 'REAL BBB', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1006, exchange_token: 500006, tradingsymbol: 'NEWCO', name: 'NEW CO', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1007, exchange_token: 543000, tradingsymbol: 'GOLDETF', name: 'SOME GOLD ETF', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1008, exchange_token: 543001, tradingsymbol: 'H1861D46DQ', name: '', segment: 'BSE', instrument_type: 'EQ' },
  { instrument_token: 1009, exchange_token: 973000, tradingsymbol: '85NCD27', name: 'SOME NCD', segment: 'BSE', instrument_type: 'EQ' },
];

const CAPS: MarketCaps = { nse: parseNseMcap(NSE_CSV), amfi: parseAmfi(xlsxRows(xlsx(AMFI_ROWS))) };

function universe(caps: MarketCaps | undefined = CAPS) {
  return new Universe({
    kite: async (fn) => fn({ getInstruments: async (exchange: string) => (exchange === 'BSE' ? BSE_ROWS : NSE_ROWS) }),
    lists: async () => [
      { symbol: 'AAA', sector: 'Banks', groups: ['N50'] },
      { symbol: 'BBB', sector: 'IT', groups: [] },
    ],
    fno: async () => ['BBB'],
    caps: async () => caps,
    file: join(mkdtempSync(join(tmpdir(), 'eq-')), 'equity-instruments.json'),
  });
}

describe('BSE stocks and the exchange / market-cap filters', () => {
  it('BSE stocks: equity scrip codes with a company name — no ETFs, unnamed codes or bonds', () => {
    expect(bseStocksFromKite(BSE_ROWS as never).map((s) => s.symbol)).toEqual(['AAA', 'BBB', 'BBBLTD', 'GVTD', 'NEWCO', 'SMALLCO']);
    expect(bseStocksFromKite(BSE_ROWS as never).find((s) => s.symbol === 'SMALLCO')!.name).toBe('SMALL CO');
  });

  it('the same company on both: by AMFI’s list (even under another symbol), else by the same NSE symbol AMFI gives no one else', () => {
    const snap = { stocks: NSE_ROWS.filter((r) => r.segment === 'NSE').map((r) => ({ symbol: r.tradingsymbol, name: r.name, token: r.instrument_token })), bse: bseStocksFromKite(BSE_ROWS as never) };
    expect(Object.fromEntries(bseTwins(snap, CAPS))).toEqual({ AAA: 'AAA', GVTD: 'GVT&D', BBBLTD: 'BBB', NEWCO: 'NEWCO' });
    // Without AMFI's list, only same symbols — BBB (another company on BSE) would be taken for NSE's BBB.
    expect(Object.fromEntries(bseTwins(snap, undefined))).toEqual({ AAA: 'AAA', BBB: 'BBB', NEWCO: 'NEWCO' });
  });

  it('each stock with exchange, twin and market cap; BSE listings of NSE companies take their presets', async () => {
    const u = universe();
    const stocks = await u.all();
    const by = (s: string) => stocks.find((x) => x.symbol === s)!;
    expect(by('AAA')).toMatchObject({ exchange: 'NSE', twin: 'AAA.BSE', mcapCr: 620.02, mcapFrom: 'NSE', presets: ['ALL', 'NIFTY500', 'NIFTY50', 'NIFTY100'] });
    expect(by('GVT&D')).toMatchObject({ exchange: 'NSE', twin: 'GVTD.BSE', mcapCr: 102441.57, mcapFrom: 'AMFI' }); // not in NSE's list → AMFI's NSE average
    expect(by('NEWCO')).toMatchObject({ mcapCr: null });
    expect(by('AAA.BSE')).toMatchObject({ exchange: 'BSE', twin: 'AAA', name: 'AAA LTD', token: 1001, sector: 'Banks', mcapCr: 620.02, presets: ['ALL', 'NIFTY500', 'NIFTY50', 'NIFTY100'] });
    expect(by('BBBLTD.BSE')).toMatchObject({ twin: 'BBB', presets: ['ALL', 'NIFTY500', 'FNO'] });
    expect(by('SMALLCO.BSE')).toMatchObject({ exchange: 'BSE', name: 'SMALL CO', mcapCr: 85.25, mcapFrom: 'AMFI', presets: ['ALL'] });
    expect(by('SMALLCO.BSE').twin).toBeUndefined();
    expect(by('BBB.BSE')).toMatchObject({ name: 'OTHER CO', mcapCr: 40 });
    expect(by('BBB.BSE').twin).toBeUndefined();
    expect(by('BSE:SENSEX')).toMatchObject({ index: true });
  });

  it('lists by exchange: NSE by default, BSE listings, or NSE plus the BSE-only companies', async () => {
    const u = universe();
    const syms = async (q: Parameters<Universe['search']>[0]) => (await u.search(q)).stocks.filter((s) => !s.index).map((s) => s.symbol);
    expect(await syms({ preset: 'ALL' })).toEqual(['AAA', 'BBB', 'GVT&D', 'NEWCO']);
    expect(await syms({ preset: 'ALL', exchange: 'BSE' })).toEqual(['AAA.BSE', 'BBB.BSE', 'BBBLTD.BSE', 'GVTD.BSE', 'NEWCO.BSE', 'SMALLCO.BSE']);
    expect(await syms({ preset: 'ALL', exchange: 'BOTH' })).toEqual(['AAA', 'BBB', 'GVT&D', 'NEWCO', 'BBB.BSE', 'SMALLCO.BSE']);
    expect(await syms({ preset: 'NIFTY50', exchange: 'BSE' })).toEqual(['AAA.BSE']);
    expect(await syms({ search: 'small', exchange: 'BOTH' })).toEqual(['SMALLCO.BSE']);
    expect(await syms({ search: 'aaa', exchange: 'BOTH' })).toEqual(['AAA']);
    expect((await u.presets()).find((p) => p.preset === 'ALL')!.count).toBe(4);
    expect((await u.presets('BOTH')).find((p) => p.preset === 'ALL')!.count).toBe(6);
    expect((await u.resolve(['smallco.bse', 'AAA'])).found.map((s) => s.symbol)).toEqual(['SMALLCO.BSE', 'AAA']);
  });

  it('filters, keys and links', () => {
    const s = (p: Partial<EqStock>): EqStock => ({ symbol: 'X', name: 'X', token: 1, sector: null, presets: ['ALL'], ...p });
    expect(inExchange(s({ exchange: 'NSE', twin: 'X.BSE' }), 'BSE')).toBe(false);
    expect(inExchange(s({ exchange: 'BSE', twin: 'X' }), 'BOTH')).toBe(false);
    expect(inExchange(s({ exchange: 'BSE' }), 'BOTH')).toBe(true);
    expect(inExchange(s({ index: true }), 'BSE')).toBe(true);
    expect(passesMcap(s({ mcapCr: 150 }), 100)).toBe(true);
    expect(passesMcap(s({ mcapCr: 99.9 }), 100)).toBe(false);
    expect(passesMcap(s({ mcapCr: null }), 100)).toBe(false);
    expect(passesMcap(s({ mcapCr: null }), null)).toBe(true);
    expect(passesMcap(s({ index: true }), 1000)).toBe(true);
    expect(mcapText(123456.7)).toBe('₹1,23,457 cr');
    expect(mcapText(4.43)).toBe('₹4.43 cr');
    expect(isIndexSymbol('RAFL.BSE')).toBe(false);
    expect(plainSymbol('BAJAJ-AUTO.BSE')).toBe('BAJAJ-AUTO');
    expect(tradingViewSymbol('BAJAJ-AUTO.BSE')).toBe('BSE:BAJAJ_AUTO');
    expect(tradingViewSymbol('BAJAJ-AUTO')).toBe('NSE:BAJAJ_AUTO');
  });
});

describe('a scan’s rows', () => {
  it('carry each stock’s exchange and market cap, and say where the market caps come from', async () => {
    const kite: DailySource = {
      async getCandles() {
        const out = [];
        let d = Date.parse('2026-06-01T00:00:00Z');
        for (let i = 0; i < 120; i++, d += 86_400_000) {
          if ([0, 6].includes(new Date(d).getUTCDay())) continue;
          const c = 100 + i;
          out.push({ time: d / 1000 - 5.5 * 3600, open: c, high: c + 1, low: c - 1, close: c, volume: 1000 });
        }
        return out;
      },
    };
    const now = () => Date.parse('2026-09-30T18:00:00+05:30');
    const svc = new EquityService({ store: new MemoryEquityStore(now), universe: universe(), candles: new CandleCache(kite, now), kiteConnected: async () => true, now });
    const definition = { ...defaultDefinition(), name: 'RSI above 60', entry: { when: all('entry', cond('e1', ind('RSI', { period: 14 }), 'GT', num(60))), trigger: 'WHEN_TRUE' as const } };
    const job = await svc.startScreen({ definition, symbols: ['AAA', 'SMALLCO.BSE', 'NEWCO'] });
    let j = svc.screenJob(job.id) as EqScreenJob;
    for (let i = 0; i < 200 && j.status === 'RUNNING'; i++) await new Promise((r) => setTimeout(r, 5)), (j = svc.screenJob(job.id) as EqScreenJob);
    const rows = j.result!.rows;
    expect(rows.find((r) => r.symbol === 'AAA')).toMatchObject({ exchange: 'NSE', mcapCr: 620.02, entry: true });
    expect(rows.find((r) => r.symbol === 'SMALLCO.BSE')).toMatchObject({ exchange: 'BSE', mcapCr: 85.25 });
    expect(rows.find((r) => r.symbol === 'NEWCO')).toMatchObject({ exchange: 'NSE', mcapCr: null });
    expect(j.result!.notes.join(' ')).toMatch(/Market cap: NSE’s list of 4 Dec 2026 \(shares × that day’s close\); AMFI’s 6-month average to 30 Jun 2026 for companies not in NSE’s list\./);
  });
});
