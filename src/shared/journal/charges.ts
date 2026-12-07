/**
 * What each Buy / Sell cost on top of the price — worked out from the rows, the way a broker's contract note does.
 *
 * SAME AT EVERY BROKER (set by the government, the exchanges, SEBI and the depository — Dec 2026; update here when
 * they change). Checked against a Groww P&L statement (Apr–Dec 2026, ₹50 L turnover): every line within a few ₹.
 *   STT            0.1 % of the buy value and of the sell value (delivery); same-day: 0.025 % of the sell only
 *   stamp duty     0.015 % of the buy value (delivery); same-day: 0.003 %
 *   exchange       NSE 0.00307 % · BSE 0.00375 % of the order value
 *   SEBI           ₹10 per crore of the order value
 *   IPFT           NSE's Investor Protection Fund Trust — ₹0 (nothing on the statement)
 *   GST            18 % of brokerage + exchange + SEBI + IPFT + DP charges (not of STT or stamp duty)
 *   CDSL           ₹3.50 per stock sold (scrip per day) — some accounts pay ₹3.25 (set it per account)
 *
 * EACH BROKER'S OWN (per account in Setup — Zerodha's and Groww's filled in):
 *   brokerage per executed order (delivery and same-day), the broker's DP charge per stock sold, and per buyback.
 *
 * Same-day: shares bought and sold the same day in an account are netted (intraday) — that part pays intraday STT /
 * stamp duty / brokerage and no DP charge. An IPO allotment pays nothing; a buyback (shares tendered) pays STT and the
 * buyback DP charge only. Unlisted shares, rows switched off and stop-loss moves pay nothing.
 */
import type { JrAccount, JrAccountCharges, JrBrokerage, JrOrderInput, JrSettings } from './types';
import { names } from './names';
import type { JrPosition } from './analyze';

export const JR_STATUTORY = {
  sttDelivery: 0.001,
  sttIntradaySell: 0.00025,
  stampDelivery: 0.00015,
  stampIntraday: 0.00003,
  exchangeNse: 0.0000307,
  exchangeBse: 0.0000375,
  sebi: 10 / 1e7,
  ipft: 0,
  gst: 0.18,
  cdsl: 3.5,
} as const;

/** Each broker's published rates (₹ before GST). */
export const JR_BROKERS: Record<string, JrAccountCharges> = {
  Zerodha: {
    delivery: { pct: 0, max: null, min: null },
    intraday: { pct: 0.03, max: 20, min: null },
    dp: 9.5,
    cdsl: JR_STATUTORY.cdsl,
    buybackDp: 13,
  },
  Groww: {
    delivery: { pct: 0.1, max: 20, min: 5 },
    intraday: { pct: 0.1, max: 20, min: 5 },
    dp: 16.5,
    cdsl: JR_STATUTORY.cdsl,
    buybackDp: 13.5,
  },
};

/** No known broker and no rates typed: statutory charges only. */
export const JR_NO_BROKER: JrAccountCharges = { delivery: { pct: 0, max: null, min: null }, intraday: { pct: 0, max: null, min: null }, dp: 0, cdsl: JR_STATUTORY.cdsl, buybackDp: 0 };

/** The preset for a broker written any way ("zerodha", "Groww app"). */
export function brokerPreset(broker: string | null | undefined): { name: string; rates: JrAccountCharges } | null {
  const b = (broker ?? '').toLowerCase();
  const name = Object.keys(JR_BROKERS).find((k) => b.includes(k.toLowerCase()));
  return name ? { name, rates: JR_BROKERS[name]! } : null;
}

/** The rates an account pays: its own (Setup), else its broker's, else statutory only. */
export const ratesOf = (a: Pick<JrAccount, 'broker' | 'charges'> | undefined): JrAccountCharges => a?.charges ?? brokerPreset(a?.broker)?.rates ?? JR_NO_BROKER;

/** Brokerage of one order (or the part of it): pct % of the value, at most `max`, at least `min`. */
export function brokerageOf(b: JrBrokerage, value: number): number {
  if (!(value > 0) || !(b.pct > 0)) return 0;
  let x = (value * b.pct) / 100;
  if (b.max !== null && x > b.max) x = b.max;
  if (b.min !== null && x < b.min) x = b.min;
  return x;
}

export const JR_CHARGE_LINES = ['brokerage', 'cdsl', 'dp', 'buybackDp', 'stt', 'exchange', 'sebi', 'stamp', 'ipft', 'gst'] as const;
export type JrChargeLine = (typeof JR_CHARGE_LINES)[number];

export interface JrCharges extends Record<JrChargeLine, number> {
  total: number;
  /** Value of the exchange orders (buy + sell) — what the charges are a % of. */
  turnover: number;
}

export const noCharges = (): JrCharges => ({ brokerage: 0, cdsl: 0, dp: 0, buybackDp: 0, stt: 0, exchange: 0, sebi: 0, stamp: 0, ipft: 0, gst: 0, total: 0, turnover: 0 });

export function addCharges(into: JrCharges, x: JrCharges): JrCharges {
  for (const k of JR_CHARGE_LINES) into[k] += x[k];
  into.total += x.total;
  into.turnover += x.turnover;
  return into;
}

export const sumCharges = (list: Iterable<JrCharges>) => {
  const out = noCharges();
  for (const x of list) addCharges(out, x);
  return out;
};

interface Row extends Pick<JrOrderInput, 'date' | 'account' | 'action' | 'symbol' | 'qty' | 'price' | 'listed' | 'counted' | 'via'> {
  id: string;
  createdAt?: string;
}

/**
 * The charges of each row (by id). Rows switched off, unlisted shares and stop-loss moves cost nothing (not in the
 * map). Account names are read as the journal reads them (old names / any case → the account).
 */
export function chargesOf(rows: readonly Row[], settings: Pick<JrSettings, 'accounts' | 'strategies' | 'tags'>): Map<string, JrCharges> {
  const nm = names(settings);
  const accounts = new Map(settings.accounts.map((a) => [a.name, a]));
  const S = JR_STATUTORY;
  const out = new Map<string, JrCharges>();

  // Same account, stock and day: netted together
  const groups = new Map<string, Row[]>();
  for (const o of rows) {
    if (o.counted === false || o.listed === false || o.action === 'MOVE' || !(o.qty > 0) || !(o.price > 0)) continue;
    const k = `${nm.account(o.account)}\u0000${o.symbol.toUpperCase()}\u0000${o.date}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(o);
  }

  for (const [k, list] of groups) {
    const account = k.split('\u0000')[0]!;
    const r = ratesOf(accounts.get(account));
    list.sort((a, b) => ((a.createdAt ?? '') < (b.createdAt ?? '') ? -1 : (a.createdAt ?? '') > (b.createdAt ?? '') ? 1 : 0));
    const exchange = list[0]!.symbol.toUpperCase().endsWith('.BSE') ? S.exchangeBse : S.exchangeNse;
    const buys = list.filter((o) => o.action === 'BUY' && o.via !== 'IPO');
    const sells = list.filter((o) => o.action === 'SELL' && o.via !== 'BUYBACK');
    const bq = buys.reduce((s, o) => s + o.qty, 0);
    const sq = sells.reduce((s, o) => s + o.qty, 0);
    const iq = Math.min(bq, sq);
    let dpDone = false;
    let buybackDone = false;

    for (const o of list) {
      const c = noCharges();
      const value = o.qty * o.price;
      if (o.action === 'BUY' && o.via === 'IPO') {
        // allotted: no order on the exchange, nothing to pay
      } else if (o.action === 'SELL' && o.via === 'BUYBACK') {
        c.stt = value * S.sttDelivery;
        if (!buybackDone) c.buybackDp = r.buybackDp;
        buybackDone = true;
      } else {
        const buy = o.action === 'BUY';
        const intraday = value * (iq / (buy ? bq : sq));
        const delivery = value - intraday;
        c.turnover = value;
        c.brokerage = brokerageOf(r.delivery, delivery) + brokerageOf(r.intraday, intraday);
        c.stt = buy ? delivery * S.sttDelivery : delivery * S.sttDelivery + intraday * S.sttIntradaySell;
        c.stamp = buy ? delivery * S.stampDelivery + intraday * S.stampIntraday : 0;
        c.exchange = value * exchange;
        c.sebi = value * S.sebi;
        c.ipft = value * S.ipft;
        // shares leaving the demat: one DP charge per stock per day
        if (!buy && sq > iq && !dpDone) {
          c.dp = r.dp;
          c.cdsl = r.cdsl;
          dpDone = true;
        }
      }
      c.gst = S.gst * (c.brokerage + c.exchange + c.sebi + c.ipft + c.dp + c.cdsl + c.buybackDp);
      c.total = JR_CHARGE_LINES.reduce((s, line) => s + c[line], 0);
      out.set(o.id, c);
    }
  }
  return out;
}

/** The charges of these rows, ₹ (rows without any: 0). */
export const chargesOfIds = (ids: readonly string[], m: ReadonlyMap<string, JrCharges>) => ids.reduce((s, id) => s + (m.get(id)?.total ?? 0), 0);

/** Closed trades: gross profit, what their buys and sells cost, net — and the money put in them. */
export interface JrNet {
  trades: number;
  /** Σ the trades' P&L before charges. */
  gross: number;
  /** Σ the charges of every buy and sell of them. */
  charges: number;
  net: number;
  /** Σ the money put in them (their buys). */
  putIn: number;
}

export function netOf(trades: ReadonlyArray<Pick<JrPosition, 'pnl' | 'entryValue' | 'orderIds'>>, m: ReadonlyMap<string, JrCharges>): JrNet {
  let gross = 0;
  let charges = 0;
  let putIn = 0;
  for (const t of trades) {
    gross += t.pnl;
    charges += chargesOfIds(t.orderIds, m);
    putIn += t.entryValue;
  }
  return { trades: trades.length, gross, charges, net: gross - charges, putIn };
}
