/**
 * Journal module: the trader's own trades across accounts — independent of Equity and F&O. It borrows only the
 * Equity section's stock list (names, sectors, stored closes), its index candles and the Kite session (live prices). Wired in
 * server/api/context.ts; the background loop (server/background.ts) reads the Google Sheets.
 */
import { getConfig } from '../config/index';
import { withKiteRetry } from '../services/kite/kiteClient';
import { JournalService, type JournalDeps, type JournalStock } from './JournalService';
import { MemoryJournalStore, PgJournalStore } from './store';

export { JournalError, JournalService } from './JournalService';

export interface JournalModule {
  service: JournalService;
}

type KiteQuote = { instrument_token: number; last_price: number; ohlc?: { close?: number } };

export function createJournalModule(deps: {
  findStocks: JournalDeps['findStocks'];
  stockList: NonNullable<JournalDeps['stockList']>;
  storedCloses: JournalDeps['storedCloses'];
  indexCloses: NonNullable<JournalDeps['indexCloses']>;
  /** Run a call with the logged-in Kite client. */
  kite: <T>(fn: (kc: { getQuote(keys: string[]): Promise<Record<string, KiteQuote>> }) => Promise<T>) => Promise<T>;
}): JournalModule {
  const store = getConfig().databaseUrl ? new PgJournalStore() : new MemoryJournalStore();
  const liveQuotes = async (stocks: JournalStock[]) => {
    const out = new Map<number, { ltp: number; prevClose: number | null }>();
    for (let i = 0; i < stocks.length; i += 500) {
      // NSE stocks are their symbol; a BSE stock's key is "SYMBOL.BSE"
      const keys = stocks.slice(i, i + 500).map((s) => (s.symbol.endsWith('.BSE') ? `BSE:${s.symbol.slice(0, -4)}` : `NSE:${s.kite ?? s.symbol}`));
      const res = await deps.kite((kc) => withKiteRetry(() => kc.getQuote(keys)));
      for (const v of Object.values(res ?? {})) out.set(Number(v.instrument_token), { ltp: v.last_price, prevClose: v.ohlc?.close || null });
    }
    return out;
  };
  return { service: new JournalService({ store, findStocks: deps.findStocks, stockList: deps.stockList, storedCloses: deps.storedCloses, indexCloses: deps.indexCloses, liveQuotes }) };
}
