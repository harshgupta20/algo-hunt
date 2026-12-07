/**
 * What the trader wrote for a stock → one stock. "RELIANCE", "Reliance Industries", "RIL", "Rel. Ind." and
 * "Reliance Ind." all end up as RELIANCE — the symbol or the company's name is taken as is; a short form, the
 * initials or a part of the name is a guess (the best-known company first: NIFTY 50 before the rest) that the
 * trader confirms once — then it's one of their own stock names and is never asked again.
 */
import { cleanSymbol } from './sheet';

/** A stock the journal can match to. `rank`: lower = better known (NIFTY 50 = 0 … not in an index = 6). */
export interface JrStockRef {
  symbol: string;
  name: string;
  rank: number;
}

/** SYMBOL / NAME: written as the symbol or the company's name. MINE: one of the trader's stock names. GUESS: to confirm. */
export type JrStockHow = 'SYMBOL' | 'NAME' | 'MINE' | 'GUESS';

export interface JrStockMatch {
  symbol: string;
  name: string;
  how: JrStockHow;
  /** For a guess: the next likely stocks. */
  others: Array<{ symbol: string; name: string }>;
}

/** The written text as compared: letters and digits only ("Rel. Ind." → "RELIND", "L&T" → "LT"). */
export const stockKey = (text: string) => cleanSymbol(text).replace(/[^A-Z0-9]/g, '');

/** Words a company's name can leave out. */
const SKIP = new Set(['LTD', 'LIMITED', 'THE', 'OF', 'AND', 'CO', 'COMPANY', 'CORP', 'CORPORATION', 'INC', 'PVT', 'PRIVATE']);
const words = (s: string) =>
  s
    .toUpperCase()
    .replace(/&/g, ' ')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
const plain = (s: string) => words(s).filter((w) => !SKIP.has(w) && w !== 'INDIA').join('');

interface Prepared extends JrStockRef {
  key: string;
  plain: string;
  /** The name's words without LTD / OF / THE …. */
  words: string[];
  /** The initials it can be written as (State Bank of India: SBI, SBOI; Reliance Industries: RI, RIL). */
  initials: Set<string>;
}

function prepare(s: JrStockRef): Prepared {
  const all = words(s.name);
  const main = all.filter((w) => !SKIP.has(w));
  const ini = (ws: string[]) => ws.map((w) => w[0]).join('');
  const initials = new Set([ini(main), ini(all), `${ini(main)}L`, `${ini(all.filter((w) => w !== 'LTD' && w !== 'LIMITED'))}L`].filter((x) => x.length >= 2));
  return { ...s, key: stockKey(s.symbol), plain: plain(s.name), words: main, initials };
}

/** A written word as a name's word: its start ("IND" → INDUSTRIES) = 0; its letters in order ("INDS", "PWR", "MTRS") = 1. */
function wordFit(w: string, x: string): 0 | 1 | null {
  if (x.startsWith(w)) return 0;
  if (w.length < 2 || w[0] !== x[0]) return null;
  let i = 0;
  for (const c of x) if (c === w[i]) i++;
  return i === w.length ? 1 : null;
}

/**
 * How well the written words fit a name (lower = better; null = not at all). Tens: how —
 * 0 every word of the name, each written as its start or short form ("Rel Inds" → RELIANCE INDUSTRIES) — or its
 *   initials (RIL);
 * 1 the first words of the name ("Reliance Ind" → RELIANCE INDUSTRIAL INFRA);
 * 2 some of its words in order, from the first ("Kotak Bank" → KOTAK MAHINDRA BANK);
 * 3 the start of the symbol ("TATAMOT");
 * 4 one longer word inside the name ("Airtel" → BHARTI AIRTEL).
 * Units: how many words were short forms rather than starts.
 */
function fit(written: string[], key: string, s: Prepared): number | null {
  if (!s.words.length) return key.length >= 3 && s.key.startsWith(key) ? 30 : null;
  if (!written.length) return null;
  const n = written.length;
  if (n === 1 && s.initials.has(written[0]!) && written[0]!.length <= 6) return 0;
  const one = (w: string, x: string) => (n === 1 && w.length < 3 ? (x.startsWith(w) ? 0 : null) : wordFit(w, x));
  if (n <= s.words.length) {
    const f = written.map((w, i) => one(w, s.words[i]!));
    if (f.every((x) => x !== null)) {
      if (n === 1 && written[0]!.length < 3) return null;
      return (n === s.words.length ? 0 : 10) + f.reduce<number>((a, x) => a + x!, 0);
    }
  }
  if (n > 1 && one(written[0]!, s.words[0]!) !== null) {
    let k = 1;
    let loose = one(written[0]!, s.words[0]!)!;
    const inOrder = written.slice(1).every((w) => {
      while (k < s.words.length && one(w, s.words[k]!) === null) k++;
      if (k >= s.words.length) return false;
      loose += one(w, s.words[k++]!)!;
      return true;
    });
    if (inOrder) return 20 + loose;
  }
  if (key.length >= 3 && s.key.startsWith(key)) return 30;
  if (n === 1 && written[0]!.length >= 4 && s.words.slice(1).some((x) => x.startsWith(written[0]!))) return 40;
  return null;
}

export type JrStockMatcher = (text: string, mine?: ReadonlyMap<string, string>) => JrStockMatch | null;

/**
 * A matcher over a stock list. `mine`: the trader's own stock names (stockKey(text) → symbol) — they come first.
 */
export function stockMatcher(list: JrStockRef[]): JrStockMatcher {
  const stocks = list.map(prepare);
  const bySymbol = new Map<string, Prepared>();
  const byKey = new Map<string, Prepared>();
  const byPlain = new Map<string, Prepared>();
  const better = (a: Prepared | undefined, b: Prepared) => !a || b.rank < a.rank;
  for (const s of stocks) {
    if (better(bySymbol.get(s.symbol), s)) bySymbol.set(s.symbol, s);
    if (better(byKey.get(s.key), s)) byKey.set(s.key, s);
    if (s.plain && better(byPlain.get(s.plain), s)) byPlain.set(s.plain, s);
  }
  const out = (s: Prepared, how: JrStockHow, others: Prepared[] = []): JrStockMatch => ({
    symbol: s.symbol,
    name: s.name,
    how,
    others: others.map((o) => ({ symbol: o.symbol, name: o.name })),
  });

  return (text, mine) => {
    const sym = cleanSymbol(text);
    const key = stockKey(text);
    if (!key) return null;
    const own = mine?.get(key);
    if (own) {
      const s = bySymbol.get(own);
      return s ? out(s, 'MINE') : { symbol: own, name: own, how: 'MINE', others: [] };
    }
    const exact = bySymbol.get(sym) ?? byKey.get(key);
    if (exact) return out(exact, 'SYMBOL');
    const named = byPlain.get(plain(sym));
    if (named) return out(named, 'NAME');

    let written = words(sym).filter((w) => !SKIP.has(w));
    if (written.length > 1 && written.every((w) => w.length === 1)) written = [written.join('')]; // R.I.L. = RIL
    const found: Array<{ s: Prepared; fit: number }> = [];
    for (const s of stocks) {
      const f = fit(written, key, s);
      if (f !== null) found.push({ s, fit: f });
    }
    if (!found.length) return null;
    found.sort((a, b) => a.fit - b.fit || a.s.rank - b.s.rank || a.s.name.length - b.s.name.length || (a.s.symbol < b.s.symbol ? -1 : 1));
    const seen = new Set<string>();
    const ranked = found.map((x) => x.s).filter((s) => !seen.has(s.symbol) && seen.add(s.symbol));
    return out(ranked[0]!, 'GUESS', ranked.slice(1, 6));
  };
}

/** The trader's stock names as the matcher takes them. */
export const myStockNames = (names: ReadonlyArray<{ text: string; symbol: string }>) => new Map(names.map((n) => [stockKey(n.text), n.symbol.toUpperCase()]));
