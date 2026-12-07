/**
 * Equity module (NSE cash stocks) — independent of F&O (V2): its own strategies, engine, store and API.
 * It reuses only low-level building blocks (indicator maths, the Kite session and request queue, the database
 * pool, the logger). Wired in server/api/context.ts.
 */
import { getConfig } from '../config/index';
import { CandleCache, type DailySource } from './data/candles';
import { CandleStore } from './data/candleStore';
import { Liquidity } from './data/liquidity';
import { MarketCapList } from './data/marketCap';
import type { Notifier } from './alerts/EquityAlerts';
import { Universe, type UniverseDeps } from './data/universe';
import { EquityService } from './EquityService';
import { MemoryEquityStore } from './store/MemoryEquityStore';
import { PgEquityStore } from './store/PgEquityStore';

export { EquityError, EquityService } from './EquityService';

export interface EquityModule {
  service: EquityService;
}

export function createEquityModule(deps: Pick<UniverseDeps, 'kite' | 'lists' | 'fno'> & { historical: DailySource; kiteConnected: () => Promise<boolean>; notifier?: Notifier }): EquityModule {
  const store = getConfig().databaseUrl ? new PgEquityStore() : new MemoryEquityStore();
  const caps = new MarketCapList();
  // Candles kept on this computer (data/equity-candles) so scans don't wait for Kite — and what the liquid lists measure.
  const candleStore = new CandleStore();
  const liquidity = new Liquidity(candleStore);
  const universe = new Universe({ kite: deps.kite, lists: deps.lists, fno: deps.fno, caps: () => caps.get(), liquidity: (stocks) => liquidity.get(stocks) });
  const candles = new CandleCache(deps.historical, Date.now, candleStore);
  return { service: new EquityService({ store, universe, candles, kiteConnected: deps.kiteConnected, notifier: deps.notifier }) };
}
