/**
 * Reading the Google Form's responses sheet: columns by their titles (and other common names), dates either way
 * round, ₹ and commas, Buy / Sell / Move, rows it can't use listed with the reason; the sheet link → its CSV.
 */
import { describe, expect, it } from 'vitest';
import { parseCsv, parseDate, readSheet, sheetCsvUrl, stampOrderOf } from '../../src/shared/journal';

const opts = { fields: [{ name: 'Market trend', aliases: ['Trend'] }], dateOrder: 'DMY' as const, today: '2026-12-07' };

describe('the responses sheet', () => {
  it('CSV with quotes, commas and line breaks in a cell', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('dates: ISO, day-first or month-first, month names', () => {
    expect(parseDate('2026-12-07', 'DMY')).toBe('2026-12-07');
    expect(parseDate('07/12/2026 14:03:11', 'DMY')).toBe('2026-12-07');
    expect(parseDate('12/7/2026', 'MDY')).toBe('2026-12-07');
    expect(parseDate('7 Dec 2026', 'MDY')).toBe('2026-12-07');
    expect(parseDate('Dec 7, 2026', 'DMY')).toBe('2026-12-07');
    expect(parseDate('31/02/2026', 'DMY')).toBeNull();
  });

  it('a US-format Form sheet (12/7/2026 = 7 Dec): the Timestamps tell — not the day-first setting', () => {
    const head = 'Timestamp,Date,Strategy,Stock Name,Account,Buy or Sell,Qty,Price,"\nStop Loss ",Target';
    const csv = [head, '12/7/2026 21:42:59,12/7/2026,AGFS,COFORGE,Zerodha,Buy,12,2188.8,1975,2835', '12/7/2026 21:45:21,12/4/2026,AGFS,PARAGMILK,Groww,Buy,150,355.76,,'].join('\n');
    const r = readSheet(csv, { ...opts, dateOrder: 'DMY', today: '2026-12-07' });
    expect(r.dateOrder).toBe('MDY');
    expect(r.orders.map((o) => [o.order.date, o.order.symbol, o.order.stopLoss])).toEqual([
      ['2026-12-07', 'COFORGE', 1975],
      ['2026-12-04', 'PARAGMILK', null],
    ]);
    // an Indian sheet of the same day reads day first
    expect(readSheet(csv.replace(/12\/7\/2026/g, '07/12/2026').replace('12/4/2026', '04/12/2026'), { ...opts, dateOrder: 'MDY', today: '2026-12-07' }).dateOrder).toBe('DMY');
  });

  it('Timestamps: a date in the future or rows out of order show the wrong reading; nothing to tell → null', () => {
    expect(stampOrderOf(['12/8/2026 10:00:00'], '2026-12-07')).toBe('DMY'); // 8 Dec would be tomorrow
    expect(stampOrderOf(['1/2/2026 10:00:00', '2/1/2026 10:00:00'], '2026-12-07')).toBe('MDY'); // 2 Jan then 1 Feb, not 1 Feb then 2 Jan
    expect(stampOrderOf(['3/5/2026 10:00:00'], '2026-12-07')).toBeNull(); // 3 May or 5 Mar: both long ago
  });

  it('a sheet typed by hand with the template’s titles (no Timestamp): rows keyed by their row number', () => {
    const csv = ['Date,Account,Action,Stock,Quantity,Price,Stop loss,Target,Strategy,Setups,Market trend,Comments', '01/12/2026,Main,Buy,INFY,20,1500,1450,,Swing,Pullback,Up,', '05/12/2026,Main,Sell,INFY,20,1580,,,,,,booked'].join('\n');
    const r = readSheet(csv, opts);
    expect(r.issues).toEqual([]);
    expect(r.orders.map((x) => [x.key, x.order.date, x.order.action, x.order.qty])).toEqual([
      ['row-2', '2026-12-01', 'BUY', 20],
      ['row-3', '2026-12-05', 'SELL', 20],
    ]);
    expect(r.orders[0]!.order.fields).toEqual({ 'Market trend': 'Up' });
  });

  it('a Form sheet: each row an order; the stock cleaned up; setups split; own dropdowns by title (or old title)', () => {
    const csv = [
      'Timestamp,Date,Account,Action,Stock,Quantity,Price,Stop loss (optional),Target (optional),Strategy,Setups,Comments,Trend,Extra',
      '25/11/2026 10:01:02,24/11/2026,Main,Buy,nse:tcs-eq,10,"₹3,450.50",3300,,Swing,"Breakout, Volume",First entry,Up,x',
      '26/11/2026 09:00:00,,Main,Sell,TCS,5,3600,,,,,,,',
      '27/11/2026 09:00:00,27/11/2026,Main,Move stop-loss / target,TCS,,,3450,3900,,,,,',
    ].join('\n');
    const r = readSheet(csv, opts);
    expect(r.issues).toEqual([]);
    expect(r.columns.find((c) => c.title === 'Trend')!.means).toMatch(/Market trend/);
    expect(r.columns.find((c) => c.title === 'Extra')!.means).toBeNull();
    expect(r.orders.map((x) => x.key)).toEqual(['25/11/2026 10:01:02', '26/11/2026 09:00:00', '27/11/2026 09:00:00']);
    expect(r.orders[0]!.order).toEqual({
      date: '2026-11-24',
      account: 'Main',
      action: 'BUY',
      symbol: 'TCS',
      qty: 10,
      price: 3450.5,
      stopLoss: 3300,
      target: null,
      strategy: 'Swing',
      tags: ['Breakout', 'Volume'],
      fields: { 'Market trend': 'Up' },
      comments: 'First entry',
    });
    expect(r.orders[1]!.order).toMatchObject({ date: '2026-11-26', action: 'SELL', qty: 5 }); // no Date: the Timestamp's
    expect(r.orders[2]!.order).toMatchObject({ action: 'MOVE', qty: 0, price: 0, stopLoss: 3450, target: 3900 });
  });

  it('month-first sheets are told apart by their dates; unusable rows listed with the reason', () => {
    const csv = [
      'Timestamp,Action,Stock,Qty,Price,SL',
      '11/25/2026 10:00:00,Buy,INFY,10,1500,1450',
      '11/26/2026 10:00:00,Hold,INFY,10,1500,',
      '11/27/2026 10:00:00,Buy,INFY,,1500,',
      '11/28/2026 10:00:00,Sell,INFY,10,abc,',
      '12/30/2026 10:00:00,Buy,INFY,2.5,1500,',
      '11/29/2026 10:00:00,Move SL,INFY,,,',
    ].join('\n');
    const r = readSheet(csv, opts);
    expect(r.orders[0]!.order.date).toBe('2026-11-25');
    expect(r.issues.map((i) => [i.row, i.level])).toEqual([
      [3, 'SKIPPED'],
      [4, 'SKIPPED'],
      [5, 'SKIPPED'],
      [6, 'CHECK'],
      [6, 'CHECK'],
      [7, 'SKIPPED'],
    ]);
    expect(r.issues.map((i) => i.message).join(' | ')).toMatch(/Action “Hold”.*No quantity.*Price “abc”.*whole number.*future.*without a new stop-loss/);
  });

  it('without the needed columns nothing is read', () => {
    const r = readSheet('Name,Notes\nTCS,x', opts);
    expect(r.orders).toEqual([]);
    expect(r.issues[0]).toMatchObject({ row: 1, level: 'SKIPPED' });
  });

  it('the CSV address of a sheet link — Google Sheets only', () => {
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml?gid=12&single=true')).toBe('https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?gid=12&single=true&output=csv');
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?gid=12&single=true&output=tsv')).toBe('https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?gid=12&single=true&output=csv');
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_d-9/edit#gid=987')).toBe('https://docs.google.com/spreadsheets/d/1AbC_d-9/export?format=csv&gid=987');
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_d-9/edit?usp=sharing')).toBe('https://docs.google.com/spreadsheets/d/1AbC_d-9/export?format=csv'); // the first tab
    expect(sheetCsvUrl('http://docs.google.com/spreadsheets/d/1AbC/edit')).toBeNull();
    expect(sheetCsvUrl('https://evil.example.com/spreadsheets/d/1AbC/edit')).toBeNull();
    expect(sheetCsvUrl('https://docs.google.com/forms/d/1AbC/edit')).toBeNull();
  });
});
