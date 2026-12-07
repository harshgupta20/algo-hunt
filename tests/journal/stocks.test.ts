/**
 * Reading the stock names a trader writes: the symbol or the company's name as is; short forms, initials and parts
 * of the name as guesses (the best-known company first) with the next likely ones; the trader's own names first.
 */
import { describe, expect, it } from 'vitest';
import { myStockNames, stockKey, stockMatcher, type JrStockRef } from '../../src/shared/journal';

// Names as Kite lists them
const LIST: JrStockRef[] = [
  { symbol: 'RELIANCE', name: 'RELIANCE INDUSTRIES', rank: 0 },
  { symbol: 'RIIL', name: 'RELIANCE INDUSTRIAL INFRA', rank: 6 },
  { symbol: 'RELCHEMQ', name: 'RELIANCE CHEMOTEX IND', rank: 6 },
  { symbol: 'RPOWER', name: 'RELIANCE POWER', rank: 3 },
  { symbol: 'RAJIND', name: 'RAJ INDUSTRIES LTD', rank: 6 },
  { symbol: 'SBIN', name: 'STATE BANK OF INDIA', rank: 0 },
  { symbol: 'HINDUNILVR', name: 'HINDUSTAN UNILEVER', rank: 0 },
  { symbol: 'LT', name: 'LARSEN & TOUBRO', rank: 0 },
  { symbol: 'M&M', name: 'MAHINDRA & MAHINDRA', rank: 0 },
  { symbol: 'KOTAKBANK', name: 'KOTAK MAHINDRA BANK', rank: 0 },
  { symbol: 'BHARTIARTL', name: 'BHARTI AIRTEL', rank: 0 },
  { symbol: 'TMPV', name: 'TATA MOTORS PASS VEH', rank: 0 },
  { symbol: 'TMCV', name: 'TATA MOTORS', rank: 1 },
  { symbol: 'TATASTEEL', name: 'TATA STEEL', rank: 0 },
  { symbol: 'COALINDIA', name: 'COAL INDIA', rank: 0 },
  { symbol: 'ICICIBANK', name: 'ICICI BANK', rank: 0 },
  { symbol: 'ICICIPRULI', name: 'ICICI PRU LIFE INS CO', rank: 1 },
  { symbol: 'ICICI1INAV', name: 'ICICINF100 INAV', rank: 9 },
];
const match = stockMatcher(LIST);
const sym = (t: string, mine?: Map<string, string>) => {
  const m = match(t, mine);
  return m ? `${m.symbol} ${m.how}` : null;
};

describe('stock names', () => {
  it('the symbol or the company’s name: taken as is', () => {
    expect(sym('reliance')).toBe('RELIANCE SYMBOL');
    expect(sym('NSE:SBIN-EQ')).toBe('SBIN SYMBOL');
    expect(sym('L&T')).toBe('LT SYMBOL');
    expect(sym('m&m')).toBe('M&M SYMBOL');
    expect(sym('Reliance Industries Ltd')).toBe('RELIANCE NAME');
    expect(sym('Reliance Industries Limited')).toBe('RELIANCE NAME');
    expect(sym('Coal India Ltd.')).toBe('COALINDIA NAME');
    expect(sym('Larsen and Toubro')).toBe('LT NAME');
  });

  it('RIL, Reliance Ind., Rel. Ind., R.I.L. — all Reliance Industries, as a guess with the other likely ones', () => {
    for (const t of ['RIL', 'Reliance Ind.', 'Rel. Ind.', 'Rel Ind', 'R.I.L.', 'reliance inds', 'Rel. Inds. Ltd']) {
      const m = match(t)!;
      expect([t, m.symbol, m.how]).toEqual([t, 'RELIANCE', 'GUESS']);
    }
    expect(match('Reliance Ind.')!.others.map((o) => o.symbol)).toContain('RIIL');
  });

  it('initials, parts of the name, the start of the symbol', () => {
    expect(sym('SBI')).toBe('SBIN GUESS');
    expect(sym('HUL')).toBe('HINDUNILVR GUESS');
    expect(sym('Hind Unilever')).toBe('HINDUNILVR GUESS');
    expect(sym('Kotak Bank')).toBe('KOTAKBANK SYMBOL'); // its symbol, written apart
    expect(sym('Kotak Mah Bank')).toBe('KOTAKBANK GUESS');
    expect(sym('Airtel')).toBe('BHARTIARTL GUESS');
    expect(sym('Tata Steel Ltd')).toBe('TATASTEEL NAME');
    expect(sym('Tata Mot')).toBe('TMCV GUESS'); // all of TATA MOTORS before the start of TATA MOTORS PASS VEH
    expect(sym('ICICI')).toBe('ICICIBANK GUESS'); // the bank before the insurer and the iNAV
    expect(sym('Rel Pwr')).toBe('RPOWER GUESS'); // short forms: letters in order
    expect(sym('Tata Mtrs Pass')).toBe('TMPV GUESS');
  });

  it('nothing like it: null', () => {
    expect(match('XYZQ')).toBeNull();
    expect(match('  ')).toBeNull();
    expect(match('R')).toBeNull();
  });

  it('the trader’s own names come first (written any way)', () => {
    const mine = myStockNames([{ text: 'RIL', symbol: 'riil' }, { text: 'Rel. Power', symbol: 'RPOWER' }]);
    expect(sym('ril', mine)).toBe('RIIL MINE');
    expect(sym('R I L', mine)).toBe('RIIL MINE');
    expect(sym('REL POWER', mine)).toBe('RPOWER MINE');
    expect(stockKey(' Rel. Ind. ')).toBe('RELIND');
  });
});
