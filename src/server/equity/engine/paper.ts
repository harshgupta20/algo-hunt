/**
 * Paper trades of an alert: each signal it sent is bought at the next trading day's open and then run with the
 * strategy's exits — target, stop-loss, trailing stop, exit conditions, time exit, pyramiding — by the backtest
 * engine itself (simulate), on the same candles and order rules as a backtest. Only the entries differ: a buy can
 * happen only at a close the alert signalled (and not while the stock is already held). Computed from the signals
 * each time — nothing about a paper trade is stored but its signal. Pure — no I/O.
 */
import type { EqFill, EqPaperTrade, EqStrategyDefinition } from '@/shared/equity';
import { EQ_ORDER_RULES } from '@/shared/equity';
import type { Bars } from './bars';
import { prepareStock, type StockCandles } from './backtest';
import { FALSE, TRUE } from './evaluate';
import { KITE_STOCK_GAPS } from './kiteGaps';
import { simulate, type SimStock } from './simulate';

export interface PaperStock {
  candles: StockCandles;
  /** The closes the alert signalled on (yyyy-mm-dd). */
  signals: string[];
  exchange?: EqPaperTrade['exchange'];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Paper trades for one alert and one version of its strategy, from its first signal to `endDate`. */
export function paperTrades(def: EqStrategyDefinition, alert: { id: string; name: string }, stocks: PaperStock[], bench: Bars | null, endDate: string): EqPaperTrade[] {
  const from = stocks.flatMap((s) => s.signals).sort()[0];
  if (!from) return [];
  const sims: SimStock[] = [];
  const meta = new Map<string, PaperStock>();
  for (const s of stocks) {
    const c = s.candles;
    if (c.error || !c.daily || !c.daily.length) continue;
    const { stock } = prepareStock(def, c.symbol, c.name, c.daily, endDate, c.index);
    const signalled = new Set(s.signals);
    const entry = new Int8Array(stock.entry.length).fill(FALSE);
    for (let k = 0; k < entry.length; k++) if (signalled.has(c.daily.date[stock.timeline.daily[k]!]!)) entry[k] = TRUE;
    sims.push({ ...stock, entry });
    meta.set(c.symbol, s);
  }
  if (!sims.length) return [];
  const sim = simulate(def, sims, { from, to: endDate, capital: null, maxPositions: null, rules: EQ_ORDER_RULES, gapDays: KITE_STOCK_GAPS, ...(bench ? { marketDates: bench.date } : {}) });
  const lastClose = (symbol: string) => {
    const d = meta.get(symbol)?.candles.daily;
    return d && d.length ? d.close[d.length - 1]! : null;
  };
  const base = (symbol: string, name: string) => ({ alertId: alert.id, alertName: alert.name, symbol, name, ...(meta.get(symbol)?.exchange ? { exchange: meta.get(symbol)!.exchange } : {}) });
  const trades: EqPaperTrade[] = sim.trades.map((t, i) => {
    const open = t.exitReason === 'END';
    const sell = t.fills.find((f) => f.side === 'SELL');
    const pendingExit = open && sell && /next open/.test(sell.reason) ? `Sells at the next open — ${sell.reason.replace(/ — at the last close \(the next open is after the period\)$/, '')}` : null;
    const lastBuy = [...t.fills].reverse().find((f: EqFill) => f.side === 'BUY');
    return {
      id: `${alert.id}:${t.symbol}:${t.entryDate}:${i}`,
      ...base(t.symbol, t.name),
      signalDate: t.fills[0]?.signalDate ?? t.entryDate,
      status: open ? 'OPEN' : 'CLOSED',
      entryDate: t.entryDate,
      quantity: t.quantity,
      adds: t.adds,
      avgPrice: t.avgPrice,
      invested: t.invested,
      exitDate: open ? null : t.exitDate,
      exitPrice: open ? null : t.exitPrice,
      exitReason: open ? null : t.exitReason,
      lastClose: open ? t.exitPrice : lastClose(t.symbol),
      pnl: t.netPnl,
      returnPct: t.returnPct,
      holdingDays: t.holdingDays,
      note: pendingExit ?? (open && lastBuy?.stopAfter ? `Stop at ₹${lastBuy.stopAfter.toFixed(2)}` : null),
      fills: open ? t.fills.filter((f) => f.side === 'BUY') : t.fills,
    };
  });
  // Signalled at the last close: bought at the next open.
  for (const s of sim.skipped) {
    if (s.kind !== 'ENTRY' || !/next open/.test(s.reason)) continue;
    const c = meta.get(s.symbol)!.candles;
    trades.push({
      id: `${alert.id}:${s.symbol}:${s.date}:pending`,
      ...base(s.symbol, c.name),
      signalDate: s.date,
      status: 'PENDING',
      entryDate: null,
      quantity: 0,
      adds: 0,
      avgPrice: null,
      invested: 0,
      exitDate: null,
      exitPrice: null,
      exitReason: null,
      lastClose: lastClose(s.symbol) === null ? null : round2(lastClose(s.symbol)!),
      pnl: 0,
      returnPct: null,
      holdingDays: 0,
      note: 'Buys at the next open',
      fills: [],
    });
  }
  return trades;
}
