/**
 * The journal service: a sheet link mirrored (rows added, changed, removed — only changes written; nothing removed
 * when the columns can't be read), read again once a day, the sheet's rows read-only in the app, renamed
 * list items keeping their old names, prices (Kite, else the stored close), and each stock's index with its closes.
 */
import { describe, expect, it } from 'vitest';
import { defaultJournalSettings, type JrOrderInput } from '../../src/shared/journal';
import { JournalService, SHEET_EVERY_MS, type JournalStock } from '../../src/server/journal/JournalService';
import { MemoryJournalStore } from '../../src/server/journal/store';

const STOCKS: JournalStock[] = [
  { symbol: 'TCS', name: 'TATA CONSULTANCY SERV LT', token: 1, sector: 'IT' },
  { symbol: 'TATAMOTORS', name: 'TATA MOTORS LIMITED', token: 2, sector: 'Auto' },
];
const URL1 = 'https://docs.google.com/spreadsheets/d/e/2PACX-x/pub?gid=0&single=true&output=csv';
const HEAD = 'Timestamp,Date,Account,Action,Stock,Quantity,Price,Stop loss,Target,Strategy,Setups,Comments';

const LIST = [
  { symbol: 'RELIANCE', name: 'RELIANCE INDUSTRIES', rank: 0 },
  { symbol: 'RIIL', name: 'RELIANCE INDUSTRIAL INFRA', rank: 6 },
];

function setup(withList = false) {
  let now = Date.parse('2026-12-07T06:00:00Z');
  let csv = '';
  let kiteUp = true;
  let fetches = 0;
  const store = new MemoryJournalStore();
  const writes = { apply: 0 };
  const apply = store.applySheet.bind(store);
  store.applySheet = async (...a) => {
    writes.apply++;
    return apply(...a);
  };
  const svc = new JournalService({
    store,
    findStocks: async (texts) => new Map(texts.flatMap((t) => STOCKS.filter((s) => s.symbol === t.toUpperCase() || s.name.startsWith(t.toUpperCase())).map((s) => [t, s] as const))),
    liveQuotes: async (stocks) => {
      if (!kiteUp) throw new Error('Kite is not connected');
      return new Map(stocks.map((s) => [s.token, { ltp: 100 * s.token, prevClose: 99 * s.token }]));
    },
    ...(withList ? { stockList: async () => LIST } : {}),
    storedCloses: (tokens) => new Map(tokens.filter((t) => t === 1).map((t) => [t, { date: '2026-12-04', close: 3500, prevClose: 3450 }])),
    fetchSheet: async () => {
      fetches++;
      return csv;
    },
    now: () => now,
  });
  return {
    svc,
    store,
    writes,
    setCsv: (rows: string[]) => (csv = [HEAD, ...rows].join('\n')),
    setRaw: (text: string) => (csv = text),
    later: (ms: number) => (now += ms),
    kite: (up: boolean) => (kiteUp = up),
    fetches: () => fetches,
  };
}

const order: JrOrderInput = { date: '2026-12-01', account: 'Main account', action: 'BUY', symbol: 'tata motors', qty: 10, price: 700, stopLoss: 650, target: null, strategy: 'Swing', tags: [], fields: {}, comments: null };

describe('journal service', () => {
  it('mirrors a sheet: rows added, changed and removed there are here too — only changes written', async () => {
    const t = setup();
    await t.svc.saveSettings({ ...defaultJournalSettings(), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,10,3400,3300,,Swing,,', '02/12/2026 10:00:00,02/12/2026,Main account,Buy,Tata Motors,5,700,,,,,']);
    let st = await t.svc.sync('s1');
    expect(st).toMatchObject({ error: null, rows: 2, orders: 2, added: 2, changed: 0, removed: 0, issues: [] });
    let orders = (await t.svc.state()).orders;
    expect(orders.map((o) => [o.symbol, o.source, o.row])).toEqual([
      ['TCS', 'SHEET', 2],
      ['TATAMOTORS', 'SHEET', 3], // the company's name → its symbol
    ]);

    st = await t.svc.sync('s1'); // nothing changed: nothing written
    expect(st).toMatchObject({ added: 0, changed: 0, removed: 0 });
    expect(t.writes.apply).toBe(1);

    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,12,3400,3300,,Swing,,', '03/12/2026 10:00:00,03/12/2026,Main account,Sell,TCS,12,3600,,,,,', '04/12/2026 10:00:00,04/12/2026,Main account,Buy,NOSUCH,1,10,,,,,']);
    st = await t.svc.sync('s1');
    expect(st).toMatchObject({ added: 2, changed: 1, removed: 1 });
    expect(st.issues).toEqual([{ row: 4, level: 'CHECK', stock: true, message: expect.stringMatching(/“NOSUCH” — no NSE \/ BSE stock found/) }]);
    orders = (await t.svc.state()).orders;
    expect(orders.map((o) => [o.symbol, o.action, o.qty])).toEqual([
      ['TCS', 'BUY', 12],
      ['TCS', 'SELL', 12],
      ['NOSUCH', 'BUY', 1],
    ]);

    // A sheet row can't be changed in the app
    await expect(t.svc.removeOrder(orders[0]!.id)).rejects.toThrow(/comes from your Google Sheet/);
  });

  it('a sheet whose columns can’t be read changes nothing; a removed link takes its rows out', async () => {
    const t = setup();
    await t.svc.saveSettings({ ...defaultJournalSettings(), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,10,3400,,,,,']);
    await t.svc.sync('s1');
    t.setRaw('Timestamp,Date,Action,Qty,Price\n01/12/2026 10:00:00,01/12/2026,Buy,10,3400'); // the Stock question renamed
    const st = await t.svc.sync('s1');
    expect(st.error).toMatch(/No “Stock” column/);
    expect((await t.svc.state()).orders).toHaveLength(1);

    await t.svc.saveSettings({ ...(await t.svc.settings()), sources: [] });
    expect((await t.svc.state()).orders).toHaveLength(0);
  });

  it('account / strategy changed in the app: app rows changed; sheet rows keep the change over later reads', async () => {
    const t = setup();
    await t.svc.saveSettings({ ...defaultJournalSettings(), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,10,3400,,,Swing,,']);
    await t.svc.sync('s1');
    const app = await t.svc.addOrder({ ...order, symbol: 'TCS', action: 'SELL', qty: 10, price: 3500 });
    const sheetRow = (await t.svc.state()).orders.find((o) => o.source === 'SHEET')!;

    const out = await t.svc.editRows([sheetRow.id, app.id], { account: 'Wife', strategy: 'Positional' });
    expect(out.map((o) => [o.source, o.account, o.strategy])).toEqual([
      ['SHEET', 'Wife', 'Positional'],
      ['APP', 'Wife', 'Positional'],
    ]);
    expect(out[0]).toMatchObject({ edited: { account: 'Wife', strategy: 'Positional' }, sheet: { account: 'Main account', strategy: 'Swing' } });

    // The sheet row read again — unchanged there: the app's change stays, nothing written
    const st = await t.svc.sync('s1');
    expect(st).toMatchObject({ added: 0, changed: 0, removed: 0 });
    // Changed in the sheet (price): the sheet's new price, the app's account / strategy
    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,10,3390,,,Swing,,']);
    await t.svc.sync('s1');
    let row = (await t.svc.state()).orders.find((o) => o.id === sheetRow.id)!;
    expect(row).toMatchObject({ price: 3390, account: 'Wife', strategy: 'Positional' });

    // Picking the sheet's value again takes the change off
    await t.svc.editRows([sheetRow.id], { account: 'main account' });
    row = (await t.svc.state()).orders.find((o) => o.id === sheetRow.id)!;
    expect(row).toMatchObject({ account: 'Main account', strategy: 'Positional', edited: { strategy: 'Positional' } });
    await t.svc.editRows([sheetRow.id], { strategy: 'Swing' });
    row = (await t.svc.state()).orders.find((o) => o.id === sheetRow.id)!;
    expect(row).toMatchObject({ account: 'Main account', strategy: 'Swing', edited: null, sheet: null });
    await expect(t.svc.editRows(['nope'], { account: 'x' })).rejects.toThrow(/removed meanwhile/);
  });

  it('reads each switched-on link when the app starts, then once a day', async () => {
    const t = setup();
    await t.svc.saveSettings({
      ...defaultJournalSettings(),
      sources: [
        { id: 's1', name: 'Form', url: URL1, enabled: true },
        { id: 's2', name: 'Old', url: URL1, enabled: false },
      ],
    });
    t.setCsv([]);
    await t.svc.tick();
    expect(t.fetches()).toBe(1);
    t.later(23 * 3600_000);
    await t.svc.tick();
    expect(t.fetches()).toBe(1);
    t.later(3600_000);
    await t.svc.tick();
    expect(t.fetches()).toBe(2);
  });

  it('trades entered in the app: the stock checked; a rename keeps the old name', async () => {
    const t = setup();
    const o = await t.svc.addOrder(order);
    expect(o).toMatchObject({ symbol: 'TATAMOTORS', source: 'APP' });
    await expect(t.svc.addOrder({ ...order, symbol: 'NOSUCH' })).rejects.toThrow(/isn’t an NSE \/ BSE stock/);
    const moved = await t.svc.updateOrder(o.id, { ...order, action: 'MOVE', qty: 5, price: 5, stopLoss: 680 });
    expect(moved).toMatchObject({ action: 'MOVE', qty: 0, price: 0, stopLoss: 680 });

    const s = await t.svc.settings();
    const next = await t.svc.saveSettings({ ...s, accounts: [{ ...s.accounts[0]!, name: 'Zerodha', capital: 500_000 }], strategies: s.strategies.map((x) => (x.name === 'Swing' ? { ...x, name: 'Swing 2–8 weeks' } : x)) });
    expect(next.settings.accounts[0]).toMatchObject({ name: 'Zerodha', aliases: ['Main account'], capital: 500_000 });
    expect(next.settings.strategies.find((x) => x.name === 'Swing 2–8 weeks')!.aliases).toEqual(['Swing']);
    await expect(t.svc.saveSettings({ ...s, sources: [{ id: 'x', name: 'Bad', url: 'https://example.com/a.csv', enabled: true }] })).rejects.toThrow(/isn’t a Google Sheet link/);
  });

  it('prices: Kite while logged in, else the last stored close, else none', async () => {
    const t = setup();
    expect(await t.svc.quotes(['TCS', 'NOSUCH'])).toEqual([
      { symbol: 'TCS', name: 'TATA CONSULTANCY SERV LT', sector: 'IT', ltp: 100, prevClose: 99, from: 'KITE', at: expect.any(String) },
      { symbol: 'NOSUCH', name: null, sector: null, ltp: null, prevClose: null, from: 'NONE', at: null },
    ]);
    const t2 = setup();
    t2.kite(false);
    expect(await t2.svc.quotes(['TCS', 'TATAMOTORS'])).toMatchObject([
      { symbol: 'TCS', ltp: 3500, prevClose: 3450, from: 'CLOSE', at: '2026-12-04' },
      { symbol: 'TATAMOTORS', ltp: null, from: 'NONE' },
    ]);
  });

  it('stock names: RIL / Rel. Ind. read as RELIANCE and listed to confirm; a confirmed name is read that way from then on', async () => {
    const t = setup(true);
    await t.svc.saveSettings({ ...defaultJournalSettings(), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    t.setCsv([
      '01/12/2026 10:00:00,01/12/2026,Main account,Buy,RIL,10,1500,,,,,',
      '02/12/2026 10:00:00,02/12/2026,Main account,Buy,Rel. Ind.,5,1510,,,,,',
      '03/12/2026 10:00:00,03/12/2026,Main account,Buy,Reliance,5,1520,,,,,',
      '04/12/2026 10:00:00,04/12/2026,Main account,Buy,Qwerty,5,10,,,,,',
    ]);
    let st = await t.svc.sync('s1');
    expect((await t.svc.state()).orders.map((o) => o.symbol)).toEqual(['RELIANCE', 'RELIANCE', 'RELIANCE', 'QWERTY']);
    expect(st.guesses.map((g) => [g.text, g.symbol, g.rows])).toEqual([
      ['RIL', 'RELIANCE', [2]],
      ['REL. IND.', 'RELIANCE', [3]],
      ['QWERTY', null, [5]],
    ]);
    expect(st.guesses[1]!.others.map((o) => o.symbol)).toEqual(['RIIL']);

    // The trader says: RIL is right; Rel. Ind. means the other one — the sheet is read again at once
    const saved = await t.svc.saveSettings({ ...(await t.svc.settings()), stockNames: [{ text: 'RIL', symbol: 'RELIANCE' }, { text: 'Rel. Ind.', symbol: 'riil' }] });
    expect(saved.settings.stockNames).toEqual([{ text: 'RIL', symbol: 'RELIANCE' }, { text: 'Rel. Ind.', symbol: 'RIIL' }]);
    expect(saved.orders.map((o) => o.symbol)).toEqual(['RELIANCE', 'RIIL', 'RELIANCE', 'QWERTY']);
    st = saved.sources[0]!;
    expect(st.guesses.map((g) => g.text)).toEqual(['QWERTY']);
  });

  it('a sheet row changed in the app — any field: kept over later reads; fixed in the sheet too → no longer a change; back to the sheet’s values', async () => {
    const t = setup();
    await t.svc.saveSettings({ ...defaultJournalSettings(), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    const row = (target: string, qty = '10') => [`01/12/2026 10:00:00,01/12/2026,Main account,Buy,TCS,${qty},3400,3300,${target},Swing,,`];
    t.setCsv(row(''));
    await t.svc.sync('s1');
    let o = (await t.svc.state()).orders[0]!;

    o = await t.svc.updateOrder(o.id, { ...o, qty: 12, price: 3410, stopLoss: 3350, strategy: 'Positional', comments: 'typed 10 by mistake' });
    expect([o.qty, o.price, o.stopLoss, o.strategy, o.comments]).toEqual([12, 3410, 3350, 'Positional', 'typed 10 by mistake']);
    expect(o.edited).toEqual({ qty: 12, price: 3410, stopLoss: 3350, strategy: 'Positional', comments: 'typed 10 by mistake' });
    expect(o.sheet).toMatchObject({ qty: 10, price: 3400, stopLoss: 3300, strategy: 'Swing', comments: null });

    // The sheet changes another field: that comes through, the app's changes stay
    t.setCsv(row('3600'));
    t.later(SHEET_EVERY_MS);
    await t.svc.sync('s1');
    o = (await t.svc.state()).orders[0]!;
    expect([o.qty, o.price, o.target]).toEqual([12, 3410, 3600]);

    // The quantity is fixed in the sheet too: no longer a change made here
    t.setCsv(row('3600', '12'));
    await t.svc.sync('s1');
    o = (await t.svc.state()).orders[0]!;
    expect(Object.keys(o.edited!)).toEqual(['price', 'stopLoss', 'strategy', 'comments']);

    // Back to the sheet's values: no changes left; a sheet row still can't be deleted here
    o = await t.svc.updateOrder(o.id, { ...o, ...o.sheet! });
    expect([o.edited, o.sheet, o.qty, o.price, o.strategy]).toEqual([null, null, 12, 3400, 'Swing']);
    await expect(t.svc.removeOrder(o.id)).rejects.toThrow(/delete it in the sheet/);
  });

  it('unlisted shares: any name, never asked about; the tick: a row left out of the figures (sheet rows too, kept over reads)', async () => {
    const t = setup(true);
    // Entered here: an unlisted share takes any name
    await expect(t.svc.addOrder({ ...order, symbol: 'NSE India pre-IPO' })).rejects.toThrow(/isn’t an NSE \/ BSE stock/);
    const u = await t.svc.addOrder({ ...order, symbol: 'NSE India  pre-IPO', listed: false, qty: 50, price: 1800 });
    expect([u.symbol, u.listed, u.counted]).toEqual(['NSE INDIA PRE-IPO', false, undefined]);

    // From the sheet: marked unlisted here → not asked about at the next read; switched off → counted: false, kept
    await t.svc.saveSettings({ ...(await t.svc.settings()), sources: [{ id: 's1', name: 'Form', url: URL1, enabled: true }] });
    t.setCsv(['01/12/2026 10:00:00,01/12/2026,Main account,Buy,HDB Financial unlisted,100,700,,,,,', '02/12/2026 10:00:00,02/12/2026,Main account,Buy,Reliance,5,1500,,,,,']);
    let st = await t.svc.sync('s1');
    expect(st.guesses.map((g) => g.text)).toEqual(['HDB FINANCIAL UNLISTED']);
    const row = (await t.svc.state()).orders.find((o) => o.source === 'SHEET' && o.qty === 100)!;
    const rel = (await t.svc.state()).orders.find((o) => o.source === 'SHEET' && o.qty === 5)!;
    await t.svc.editRows([row.id], { listed: false });
    await t.svc.editRows([rel.id], { counted: false });
    st = await t.svc.sync('s1');
    expect(st.guesses).toEqual([]);
    expect(st.issues).toEqual([]);
    const after = (await t.svc.state()).orders;
    expect(after.find((o) => o.id === row.id)!.edited).toEqual({ listed: false });
    expect(after.find((o) => o.id === rel.id)!.edited).toEqual({ counted: false });
    // switched on again = the sheet's own value: no change left
    expect((await t.svc.editRows([rel.id], { counted: true }))[0]!.edited).toBeNull();
  });
});

describe('each stock’s index', () => {
  it('size and sector index of each stock, the closes of those and Nifty 50 / 500 — kept 30 min; one not read is listed and asked again after 5 min', async () => {
    let now = Date.parse('2026-12-07T06:00:00Z');
    const asked: string[] = [];
    let kite = false;
    const svc = new JournalService({
      store: new MemoryJournalStore(),
      findStocks: async (texts) => {
        const all: Record<string, JournalStock> = {
          TCS: { symbol: 'TCS', name: 'TCS', token: 1, sector: 'Information Technology', presets: ['ALL', 'NIFTY500', 'NIFTY50'] },
          TINY: { symbol: 'TINY', name: 'TINY', token: 2, sector: null, presets: ['ALL'] },
        };
        return new Map(texts.filter((t) => all[t]).map((t) => [t, all[t]!]));
      },
      liveQuotes: async () => new Map(),
      storedCloses: () => new Map(),
      indexCloses: async (key, from, to) => {
        asked.push(`${key} ${from} ${to}`);
        if (key === 'NIFTY MICROCAP250' && !kite) throw new Error('No candles — is Kite logged in?');
        return [
          { date: '2026-11-27', close: 100 },
          { date: '2026-12-04', close: 103 },
        ];
      },
      now: () => now,
    });
    const b = await svc.benchmarks(['tcs', 'TINY'], '2026-12-01');
    expect(b.stocks).toEqual({ TCS: { size: 'NIFTY 50', sector: 'NIFTY IT' }, TINY: { size: 'NIFTY MICROCAP250', sector: null } });
    expect(Object.keys(b.indices).sort()).toEqual(['NIFTY 50', 'NIFTY 500', 'NIFTY IT']);
    expect(b.indices['NIFTY IT']).toEqual({ key: 'NIFTY IT', name: 'Nifty IT', dates: ['2026-11-27', '2026-12-04'], closes: [100, 103] });
    expect(b.missing).toEqual(['NIFTY MICROCAP250']);
    expect(asked[0]).toBe('NIFTY 50 2026-11-24 2026-12-07'); // a week before the first buy → today

    asked.length = 0;
    kite = true;
    await svc.benchmarks(['TCS', 'TINY'], '2026-12-01');
    expect(asked).toEqual([]); // kept; the one not read is asked again only after 5 min
    now += 6 * 60_000;
    expect((await svc.benchmarks(['TCS', 'TINY'], '2026-12-01')).missing).toEqual([]);
    expect(asked).toEqual(['NIFTY MICROCAP250 2026-11-24 2026-12-07']);
    asked.length = 0;
    await svc.benchmarks(['TCS'], '2026-10-01'); // earlier trades: read from further back
    expect(asked.length).toBe(3);
  });
});
