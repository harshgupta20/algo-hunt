/**
 * The journal's figures, worked out from the rows (pure — the page runs it, so a filter changes everything at once).
 *
 * Trades: per account and stock, a trade runs from the first Buy until the shares held are back to 0; Buys in
 * between add to it, Sells take from it (a part sold stays booked; the rest is still held). Profit on a Sell is
 * first-in-first-out (the oldest shares bought are the ones sold — as brokers and the tax rules count it).
 *   Initial risk   what the stop-loss risked when you bought: Σ |buy price − the stop-loss then| × shares
 *   R              the trade's P&L ÷ its initial risk (+2R = twice what you risked)
 *   Planned R:R    (first target − first buy) ÷ (first buy − first stop-loss)
 * Same-day rows: Buys first, then stop-loss / target changes, then Sells (delivery stocks can't be sold first).
 */
import { names as namesOf, NO_STRATEGY, NO_TAG } from './names';
import type { JrOrder, JrQuote, JrSettings } from './types';

export interface JrFill {
  orderId: string;
  date: string;
  action: 'BUY' | 'SELL';
  qty: number;
  price: number;
  /** Sells: the profit booked by it (FIFO). */
  pnl: number | null;
}

export interface JrTrade {
  key: string;
  account: string;
  symbol: string;
  /** SHORT only when shares were sold that the journal never saw bought. */
  direction: 'LONG' | 'SHORT';
  open: boolean;
  openDate: string;
  closeDate: string | null;
  strategy: string | null;
  tags: string[];
  fields: Record<string, string>;
  comments: Array<{ date: string; text: string }>;
  /** false: an unlisted share (a row of it marked unlisted). */
  listed: boolean;
  orderIds: string[];
  fills: JrFill[];
  /** Shares held now. */
  qty: number;
  maxQty: number;
  entryQty: number;
  exitQty: number;
  avgEntry: number;
  avgExit: number | null;
  /** Money put in: Σ buys. */
  entryValue: number;
  /** What the shares still held cost (FIFO), and per share. */
  openCost: number;
  avgOpen: number | null;
  realized: number;
  /** Each Sell's booked profit, by date (the P&L curve and months). */
  booked: Array<{ date: string; pnl: number }>;
  firstStop: number | null;
  stop: number | null;
  firstTarget: number | null;
  target: number | null;
  risk: number | null;
  plannedRR: number | null;
}

/** Something in the rows to look at (wrong side of a stop, a Sell with nothing held, a name not in the lists …). */
export interface JrCheck {
  orderId: string | null;
  account: string;
  symbol: string;
  date: string;
  kind: 'SOLD_UNHELD' | 'MOVE_UNHELD' | 'STOP_SIDE' | 'TARGET_SIDE' | 'ACCOUNT' | 'STRATEGY' | 'TAG' | 'FIELD';
  message: string;
  /** ACCOUNT / STRATEGY / TAG / FIELD: the value not in the list (so Setup can add it). */
  value?: string;
  field?: string;
}

const EPS = 1e-9;
const ORDER: Record<JrOrder['action'], number> = { BUY: 0, MOVE: 1, SELL: 2 };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Same day: Buys, then stop-loss / target changes, then Sells; then as entered (the sheet's row, the app's time). */
function byTime(a: JrOrder, b: JrOrder): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.action !== b.action) return ORDER[a.action] - ORDER[b.action];
  if (a.source === 'SHEET' && b.source === 'SHEET' && a.sourceId === b.sourceId) return (a.row ?? 0) - (b.row ?? 0);
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

interface Draft extends JrTrade {
  lots: Array<{ qty: number; price: number }>;
  entries: Array<{ qty: number; price: number; stop: number | null }>;
  exitValue: number;
}

/** The rows the figures count (a row switched off stays in the rows, under "Not counted"). */
export const countedOrders = <T extends { counted?: boolean }>(orders: readonly T[]) => orders.filter((o) => o.counted !== false);
export const uncountedOrders = <T extends { counted?: boolean }>(orders: readonly T[]) => orders.filter((o) => o.counted === false);

export function buildTrades(orders: readonly JrOrder[], settings: Pick<JrSettings, 'accounts' | 'strategies' | 'tags' | 'fields'>): { trades: JrTrade[]; checks: JrCheck[] } {
  const nm = namesOf(settings);
  const checks: JrCheck[] = [];
  const groups = new Map<string, JrOrder[]>();
  const optionsOf = new Map(settings.fields.map((f) => [f.name, new Set(f.options.map((o) => o.trim().toLowerCase()))]));
  for (const o of orders) {
    const account = nm.account(o.account);
    const k = `${account}\u0000${o.symbol}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(o);
    const at = { orderId: o.id, account, symbol: o.symbol, date: o.date };
    if (settings.accounts.length && !nm.knownAccount(o.account)) checks.push({ ...at, kind: 'ACCOUNT', value: account, message: o.account.trim() ? `Account “${account}” isn't in your accounts` : 'No account written' });
    if (o.strategy && settings.strategies.length && !nm.knownStrategy(o.strategy)) checks.push({ ...at, kind: 'STRATEGY', value: nm.strategy(o.strategy)!, message: `Strategy “${nm.strategy(o.strategy)}” isn't in your strategies` });
    for (const t of o.tags) if (settings.tags.length && !nm.knownTag(t)) checks.push({ ...at, kind: 'TAG', value: nm.tag(t), message: `Setup “${nm.tag(t)}” isn't in your setups` });
    for (const [raw, v] of Object.entries(o.fields)) {
      const f = nm.field(raw)?.name ?? raw;
      const opts = optionsOf.get(f);
      if (opts?.size && v.trim() && !opts.has(v.trim().toLowerCase())) checks.push({ ...at, kind: 'FIELD', field: f, value: v.trim(), message: `“${v.trim()}” isn't one of your ${f} choices` });
    }
  }

  const trades: JrTrade[] = [];
  for (const [k, list] of groups) {
    const [account, symbol] = k.split('\u0000') as [string, string];
    list.sort(byTime);
    let t: Draft | null = null;
    let n = 0;
    const start = (o: JrOrder, direction: JrTrade['direction']): Draft => ({
      key: `${account}|${symbol}|${o.date}|${++n}`,
      account,
      symbol,
      direction,
      open: true,
      openDate: o.date,
      closeDate: null,
      strategy: null,
      tags: [],
      fields: {},
      comments: [],
      listed: true,
      orderIds: [],
      fills: [],
      qty: 0,
      maxQty: 0,
      entryQty: 0,
      exitQty: 0,
      avgEntry: 0,
      avgExit: null,
      entryValue: 0,
      openCost: 0,
      avgOpen: null,
      realized: 0,
      booked: [],
      firstStop: null,
      stop: null,
      firstTarget: null,
      target: null,
      risk: null,
      plannedRR: null,
      lots: [],
      entries: [],
      exitValue: 0,
    });
    const note = (d: Draft, o: JrOrder) => {
      if (!d.orderIds.includes(o.id)) d.orderIds.push(o.id);
      if (o.listed === false) d.listed = false;
      const s = nm.strategy(o.strategy);
      if (s && !d.strategy) d.strategy = s;
      for (const tag of o.tags) {
        const name = nm.tag(tag);
        if (!d.tags.includes(name)) d.tags.push(name);
      }
      for (const [raw, v] of Object.entries(o.fields)) {
        const f = nm.field(raw)?.name ?? raw;
        if (v.trim() && !d.fields[f]) d.fields[f] = v.trim();
      }
      if (o.comments?.trim() && !d.comments.some((c) => c.text === o.comments!.trim() && c.date === o.date)) d.comments.push({ date: o.date, text: o.comments.trim() });
    };
    const levels = (d: Draft, o: JrOrder, price: number | null) => {
      const sign = d.direction === 'LONG' ? 1 : -1;
      if (o.stopLoss !== null) {
        if (price !== null && (o.stopLoss - price) * sign >= 0)
          checks.push({ orderId: o.id, account, symbol, date: o.date, kind: 'STOP_SIDE', message: `Stop-loss ${o.stopLoss} is ${sign > 0 ? 'at or above' : 'at or below'} the price ${price} — typed the wrong way round?` });
        d.stop = o.stopLoss;
        d.firstStop ??= o.stopLoss;
      }
      if (o.target !== null) {
        if (price !== null && (o.target - price) * sign <= 0)
          checks.push({ orderId: o.id, account, symbol, date: o.date, kind: 'TARGET_SIDE', message: `Target ${o.target} is ${sign > 0 ? 'at or below' : 'at or above'} the price ${price}` });
        d.target = o.target;
        d.firstTarget ??= o.target;
      }
    };
    const finish = (d: Draft): JrTrade => {
      const { lots, entries, exitValue, ...out } = d;
      out.avgEntry = d.entryQty ? d.entryValue / d.entryQty : 0;
      out.avgExit = d.exitQty ? exitValue / d.exitQty : null;
      out.openCost = lots.reduce((s, l) => s + l.qty * l.price, 0);
      out.avgOpen = d.qty > EPS ? out.openCost / d.qty : null;
      out.realized = r2(d.realized);
      const sign = d.direction === 'LONG' ? 1 : -1;
      if (d.firstStop !== null) {
        let risk = 0;
        for (const e of entries) risk += Math.max(0, (e.price - (e.stop ?? d.firstStop)) * sign) * e.qty;
        out.risk = risk > EPS ? r2(risk) : null;
      }
      const p0 = entries[0]?.price;
      if (p0 !== undefined && d.firstStop !== null && d.firstTarget !== null) {
        const reward = (d.firstTarget - p0) * sign;
        const risk = (p0 - d.firstStop) * sign;
        out.plannedRR = reward > 0 && risk > 0 ? reward / risk : null;
      }
      return out;
    };

    for (const o of list) {
      if (o.action === 'MOVE') {
        if (!t) {
          checks.push({ orderId: o.id, account, symbol, date: o.date, kind: 'MOVE_UNHELD', message: 'A stop-loss / target change with no shares held' });
          continue;
        }
        note(t, o);
        levels(t, o, null);
        continue;
      }
      const dir: JrTrade['direction'] = o.action === 'BUY' ? 'LONG' : 'SHORT';
      let left = o.qty;
      while (left > EPS) {
        if (!t) {
          t = start(o, dir);
          if (dir === 'SHORT')
            checks.push({
              orderId: o.id,
              account,
              symbol,
              date: o.date,
              kind: 'SOLD_UNHELD',
              message:
                left < o.qty
                  ? `Sold ${o.qty} — ${left} more than the ${o.qty - left} held. A Buy missing, or the quantity typed wrong?`
                  : `Sold ${left} with none held in the journal — bought before you started it? Add that Buy (with its date and price).`,
            });
        }
        note(t, o);
        if (t.direction === dir) {
          // A buy (or adding to a short)
          t.lots.push({ qty: left, price: o.price });
          t.entries.push({ qty: left, price: o.price, stop: o.stopLoss ?? t.stop });
          t.entryQty += left;
          t.entryValue += left * o.price;
          t.qty += left;
          t.maxQty = Math.max(t.maxQty, t.qty);
          t.fills.push({ orderId: o.id, date: o.date, action: o.action as 'BUY' | 'SELL', qty: left, price: o.price, pnl: null });
          levels(t, o, o.price);
          left = 0;
        } else {
          const q = Math.min(left, t.qty);
          let pnl = 0;
          let rest = q;
          while (rest > EPS && t.lots.length) {
            const lot = t.lots[0]!;
            const take = Math.min(rest, lot.qty);
            pnl += (o.price - lot.price) * take * (t.direction === 'LONG' ? 1 : -1);
            lot.qty -= take;
            rest -= take;
            if (lot.qty <= EPS) t.lots.shift();
          }
          t.realized += pnl;
          t.booked.push({ date: o.date, pnl: r2(pnl) });
          t.exitQty += q;
          t.exitValue += q * o.price;
          t.qty -= q;
          t.fills.push({ orderId: o.id, date: o.date, action: o.action as 'BUY' | 'SELL', qty: q, price: o.price, pnl: r2(pnl) });
          levels(t, o, null);
          left -= q;
          if (t.qty <= EPS) {
            t.qty = 0;
            t.open = false;
            t.closeDate = o.date;
            trades.push(finish(t));
            t = null;
          }
        }
      }
    }
    if (t) trades.push(finish(t));
  }
  return { trades, checks };
}

// ---- prices ------------------------------------------------------------------------------------

/** A trade with today's price: what it's worth, its P&L and how far the stop-loss and target are. */
export interface JrPosition extends JrTrade {
  name: string | null;
  sector: string | null;
  ltp: number | null;
  prevClose: number | null;
  priceFrom: JrQuote['from'];
  /** Open: the shares held at the price (null without a price). */
  value: number | null;
  unrealized: number | null;
  /** Booked + open P&L. */
  pnl: number;
  /** P&L ÷ the money put in. */
  pnlPct: number | null;
  r: number | null;
  /** Today's move of the shares held. */
  dayChange: number | null;
  /** The stop-loss / target from the price, % (−4.2 = the stop is 4.2% below). */
  toStopPct: number | null;
  toTargetPct: number | null;
  /** If the stop-loss is hit: the P&L of the shares held (negative: a loss; positive: profit locked in). */
  atStop: number | null;
  /** If the stop-loss is hit: what's lost from today's price (0 when the stop is above it). */
  riskNow: number | null;
  /** Calendar days held (to the last Sell, or today). */
  days: number;
  outcome: 'OPEN' | 'WIN' | 'LOSS' | 'FLAT';
}

const dayMs = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / dayMs));

export function withPrices(trades: readonly JrTrade[], quotes: ReadonlyMap<string, JrQuote>, today: string): JrPosition[] {
  return trades.map((t) => {
    const q = quotes.get(t.symbol);
    const ltp = t.open ? (q?.ltp ?? null) : null;
    const sign = t.direction === 'LONG' ? 1 : -1;
    const value = t.open && ltp !== null ? ltp * t.qty : null;
    const unrealized = t.open && ltp !== null && t.avgOpen !== null ? r2((ltp - t.avgOpen) * t.qty * sign) : null;
    const pnl = r2(t.realized + (unrealized ?? 0));
    const stop = t.open ? t.stop : null;
    const target = t.open ? t.target : null;
    return {
      ...t,
      name: q?.name ?? null,
      sector: q?.sector ?? null,
      ltp,
      prevClose: t.open ? (q?.prevClose ?? null) : null,
      priceFrom: q?.from ?? 'NONE',
      value,
      unrealized,
      pnl,
      pnlPct: t.entryValue > 0 ? (pnl / t.entryValue) * 100 : null,
      r: t.risk ? pnl / t.risk : null,
      dayChange: t.open && ltp !== null && q?.prevClose ? r2((ltp - q.prevClose) * t.qty * sign) : null,
      toStopPct: stop !== null && ltp ? ((stop - ltp) / ltp) * 100 : null,
      toTargetPct: target !== null && ltp ? ((target - ltp) / ltp) * 100 : null,
      atStop: stop !== null && t.avgOpen !== null ? r2((stop - t.avgOpen) * t.qty * sign) : null,
      riskNow: stop !== null && ltp !== null ? r2(Math.max(0, (ltp - stop) * t.qty * sign)) : null,
      days: daysBetween(t.openDate, t.closeDate ?? today),
      outcome: t.open ? 'OPEN' : t.realized > 0.005 ? 'WIN' : t.realized < -0.005 ? 'LOSS' : 'FLAT',
    };
  });
}

// ---- what's shown ------------------------------------------------------------------------------

/** The page's filters: accounts, strategies, setups (null = all), and the period (booked P&L and trades closed in it). */
export interface JrView {
  accounts: string[] | null;
  strategies: string[] | null;
  tags: string[] | null;
  from: string | null;
  to: string | null;
}

export const ALL_TIME: JrView = { accounts: null, strategies: null, tags: null, from: null, to: null };

const inPeriod = (d: string, v: Pick<JrView, 'from' | 'to'>) => (!v.from || d >= v.from) && (!v.to || d <= v.to);

/** The trades the filters keep (any period — the period picks what's booked / closed in it). */
export function filterTrades<T extends JrTrade>(list: readonly T[], v: JrView): T[] {
  return list.filter(
    (t) =>
      (!v.accounts || v.accounts.includes(t.account)) &&
      (!v.strategies || v.strategies.includes(t.strategy ?? NO_STRATEGY)) &&
      (!v.tags || (t.tags.length ? t.tags : [NO_TAG]).some((g) => v.tags!.includes(g))),
  );
}

/** Closed in the period. */
export const closedIn = <T extends JrTrade>(list: readonly T[], v: Pick<JrView, 'from' | 'to'>) => list.filter((t) => !t.open && t.closeDate && inPeriod(t.closeDate, v));

/** Profit booked in the period (Sells in it — parts sold of trades still open too). */
export const bookedIn = (list: readonly JrTrade[], v: Pick<JrView, 'from' | 'to'>) => r2(list.reduce((s, t) => s + t.booked.reduce((a, b) => a + (inPeriod(b.date, v) ? b.pnl : 0), 0), 0));

export interface JrStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  pnl: number;
  grossWin: number;
  grossLoss: number;
  /** Gross profit ÷ gross loss. */
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  /** Average win ÷ average loss. */
  payoff: number | null;
  /** Average P&L per trade. */
  expectancy: number | null;
  avgR: number | null;
  /** Trades with an initial risk (a stop-loss), which R is worked out on. */
  rTrades: number;
  avgPct: number | null;
  best: number | null;
  worst: number | null;
  avgDays: number | null;
  avgDaysWin: number | null;
  avgDaysLoss: number | null;
  maxWinStreak: number;
  maxLossStreak: number;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function stats(closed: readonly JrPosition[]): JrStats {
  const byDate = [...closed].sort((a, b) => ((a.closeDate ?? '') < (b.closeDate ?? '') ? -1 : 1));
  const wins = closed.filter((t) => t.outcome === 'WIN');
  const losses = closed.filter((t) => t.outcome === 'LOSS');
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);
  const withR = closed.filter((t) => t.r !== null);
  let w = 0;
  let l = 0;
  let maxW = 0;
  let maxL = 0;
  for (const t of byDate) {
    if (t.outcome === 'WIN') (w++, (l = 0));
    else if (t.outcome === 'LOSS') (l++, (w = 0));
    maxW = Math.max(maxW, w);
    maxL = Math.max(maxL, l);
  }
  const avgWin = avg(wins.map((t) => t.pnl));
  const avgLoss = avg(losses.map((t) => -t.pnl));
  return {
    trades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    pnl: r2(closed.reduce((s, t) => s + t.pnl, 0)),
    grossWin: r2(grossWin),
    grossLoss: r2(grossLoss),
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    avgWin,
    avgLoss,
    payoff: avgWin !== null && avgLoss ? avgWin / avgLoss : null,
    expectancy: avg(closed.map((t) => t.pnl)),
    avgR: avg(withR.map((t) => t.r!)),
    rTrades: withR.length,
    avgPct: avg(closed.filter((t) => t.pnlPct !== null).map((t) => t.pnlPct!)),
    best: closed.length ? Math.max(...closed.map((t) => t.pnl)) : null,
    worst: closed.length ? Math.min(...closed.map((t) => t.pnl)) : null,
    avgDays: avg(closed.map((t) => t.days)),
    avgDaysWin: avg(wins.map((t) => t.days)),
    avgDaysLoss: avg(losses.map((t) => t.days)),
    maxWinStreak: maxW,
    maxLossStreak: maxL,
  };
}

/** The capital of the accounts in view (accounts in Setup; archived ones only when picked) and the ones without it. */
export function capitalOf(settings: Pick<JrSettings, 'accounts'>, v: Pick<JrView, 'accounts'>, used: readonly string[]): { capital: number | null; missing: string[] } {
  const wanted = v.accounts ?? [...new Set([...settings.accounts.filter((a) => !a.archived).map((a) => a.name), ...used])];
  const byName = new Map(settings.accounts.map((a) => [a.name, a.capital]));
  let capital = 0;
  let any = false;
  const missing: string[] = [];
  for (const name of wanted) {
    const c = byName.get(name);
    if (c && c > 0) {
      capital += c;
      any = true;
    } else if (used.includes(name) || byName.has(name)) missing.push(name);
  }
  return { capital: any ? capital : null, missing };
}

export interface JrSummary {
  capital: number | null;
  /** Accounts in view without a capital (their P&L counts, their money doesn't). */
  capitalMissing: string[];
  /** Booked in the period. */
  booked: number;
  /** Open positions now. */
  unrealized: number;
  total: number;
  /** Total ÷ capital. */
  returnPct: number | null;
  bookedPct: number | null;
  /** What the shares held cost, and are worth now (cost where there's no price). */
  invested: number;
  value: number;
  deployedPct: number | null;
  /** Capital + everything booked − what's held: the money free to trade. */
  cash: number | null;
  dayChange: number | null;
  open: number;
  /** Lost from today's prices if every stop-loss is hit. */
  openRisk: number;
  openRiskPct: number | null;
  /** The P&L of the shares held if every stop-loss is hit. */
  atStop: number;
  noStop: number;
  noPrice: number;
  stats: JrStats;
}

/** `chargesAll`: every charge paid so far in the trades shown (free cash is net of it). */
export function summarize(positions: readonly JrPosition[], v: JrView, capital: { capital: number | null; missing: string[] }, chargesAll = 0): JrSummary {
  const open = positions.filter((p) => p.open);
  const closed = closedIn(positions, v);
  const booked = bookedIn(positions, v);
  const bookedAll = bookedIn(positions, ALL_TIME);
  const unrealized = r2(open.reduce((s, p) => s + (p.unrealized ?? 0), 0));
  const invested = r2(open.reduce((s, p) => s + p.openCost, 0));
  const value = r2(open.reduce((s, p) => s + (p.value ?? p.openCost), 0));
  const total = r2(booked + unrealized);
  const c = capital.capital;
  const days = open.filter((p) => p.dayChange !== null);
  const openRisk = r2(open.reduce((s, p) => s + (p.riskNow ?? 0), 0));
  return {
    capital: c,
    capitalMissing: capital.missing,
    booked,
    unrealized,
    total,
    returnPct: c ? (total / c) * 100 : null,
    bookedPct: c ? (booked / c) * 100 : null,
    invested,
    value,
    deployedPct: c ? (invested / c) * 100 : null,
    cash: c !== null ? r2(c + bookedAll - chargesAll - invested) : null,
    dayChange: days.length ? r2(days.reduce((s, p) => s + p.dayChange!, 0)) : null,
    open: open.length,
    openRisk,
    openRiskPct: c ? (openRisk / c) * 100 : null,
    atStop: r2(open.reduce((s, p) => s + (p.atStop ?? 0), 0)),
    noStop: open.filter((p) => p.stop === null).length,
    noPrice: open.filter((p) => p.ltp === null).length,
    stats: stats(closed),
  };
}

// ---- breakdowns --------------------------------------------------------------------------------

export type JrGroupBy = 'strategy' | 'account' | 'tag' | 'symbol' | 'sector' | 'month' | 'hold' | `field:${string}`;

export interface JrGroupRow {
  key: string;
  /** Closed in the period. */
  stats: JrStats;
  /** Booked in the period (parts sold of open trades too). */
  booked: number;
  open: number;
  invested: number;
  unrealized: number;
  total: number;
  /** Total ÷ the account's capital (accounts only). */
  returnPct: number | null;
  /** This group's share of the money in open trades. */
  exposurePct: number | null;
}

export const HOLD_BUCKETS = ['Up to 5 days', '6–20 days', '21–60 days', '61–180 days', 'Over 180 days'] as const;
const holdBucket = (d: number) => HOLD_BUCKETS[d <= 5 ? 0 : d <= 20 ? 1 : d <= 60 ? 2 : d <= 180 ? 3 : 4];

/** The groups a trade falls in (a trade with two setups counts in both). */
export function groupKeys(t: JrPosition, by: JrGroupBy): string[] {
  if (by === 'strategy') return [t.strategy ?? NO_STRATEGY];
  if (by === 'account') return [t.account];
  if (by === 'tag') return t.tags.length ? t.tags : [NO_TAG];
  if (by === 'symbol') return [t.symbol];
  if (by === 'sector') return [t.sector ?? 'Sector not known'];
  if (by === 'month') return t.closeDate ? [t.closeDate.slice(0, 7)] : [];
  if (by === 'hold') return [holdBucket(t.days)];
  return [t.fields[by.slice(6)] ?? 'Not filled'];
}

export function groupRows(positions: readonly JrPosition[], by: JrGroupBy, v: JrView, capitals: ReadonlyMap<string, number | null>): JrGroupRow[] {
  const m = new Map<string, JrPosition[]>();
  for (const p of positions) for (const k of groupKeys(p, by)) (m.get(k) ?? m.set(k, []).get(k)!).push(p);
  const allInvested = positions.reduce((s, p) => s + (p.open ? p.openCost : 0), 0);
  return [...m.entries()].map(([key, list]) => {
    const open = list.filter((p) => p.open);
    const booked = bookedIn(list, v);
    const unrealized = r2(open.reduce((s, p) => s + (p.unrealized ?? 0), 0));
    const invested = r2(open.reduce((s, p) => s + p.openCost, 0));
    const cap = by === 'account' ? (capitals.get(key) ?? null) : null;
    return {
      key,
      stats: stats(closedIn(list, v)),
      booked,
      open: open.length,
      invested,
      unrealized,
      total: r2(booked + unrealized),
      returnPct: cap ? ((booked + unrealized) / cap) * 100 : null,
      exposurePct: allInvested > 0 ? (invested / allInvested) * 100 : null,
    };
  });
}

/** Booked P&L by month (Sells in the period) — with the trades closed in each. */
export function monthly(positions: readonly JrPosition[], v: Pick<JrView, 'from' | 'to'>): Array<{ month: string; pnl: number; trades: number; wins: number }> {
  const m = new Map<string, { pnl: number; trades: number; wins: number }>();
  const at = (k: string) => m.get(k) ?? m.set(k, { pnl: 0, trades: 0, wins: 0 }).get(k)!;
  for (const p of positions) {
    for (const b of p.booked) if (inPeriod(b.date, v)) at(b.date.slice(0, 7)).pnl += b.pnl;
    if (!p.open && p.closeDate && inPeriod(p.closeDate, v)) {
      const x = at(p.closeDate.slice(0, 7));
      x.trades++;
      if (p.outcome === 'WIN') x.wins++;
    }
  }
  return [...m.entries()].map(([month, x]) => ({ month, ...x, pnl: r2(x.pnl) })).sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** The booked P&L day by day (from 0) and how far it is below its best so far, as % of the capital (0 without one). */
export function bookedCurve(positions: readonly JrPosition[], v: Pick<JrView, 'from' | 'to'>, capital: number | null): Array<{ date: string; equity: number; drawdownPct: number }> {
  const byDay = new Map<string, number>();
  for (const p of positions) for (const b of p.booked) if (inPeriod(b.date, v)) byDay.set(b.date, (byDay.get(b.date) ?? 0) + b.pnl);
  const days = [...byDay.keys()].sort();
  if (!days.length) return [];
  const first = v.from && v.from < days[0]! ? v.from : new Date(Date.parse(days[0]!) - dayMs).toISOString().slice(0, 10);
  const out = [{ date: first, equity: 0, drawdownPct: 0 }];
  let eq = 0;
  let peak = 0;
  for (const d of days) {
    eq += byDay.get(d)!;
    peak = Math.max(peak, eq);
    out.push({ date: d, equity: r2(eq), drawdownPct: capital ? ((eq - peak) / capital) * 100 : 0 });
  }
  return out;
}

export const R_BUCKETS = [
  { label: '−2R or worse', lo: -Infinity, hi: -2 },
  { label: '−2R to −1R', lo: -2, hi: -1 },
  { label: '−1R to 0', lo: -1, hi: 0 },
  { label: '0 to +1R', lo: 0, hi: 1 },
  { label: '+1R to +2R', lo: 1, hi: 2 },
  { label: '+2R to +3R', lo: 2, hi: 3 },
  { label: '+3R or more', lo: 3, hi: Infinity },
] as const;

export function rDistribution(closed: readonly JrPosition[]): Array<{ label: string; count: number; pnl: number }> {
  return R_BUCKETS.map((b) => {
    const xs = closed.filter((t) => t.r !== null && (b.lo === -Infinity ? t.r <= b.hi : b.hi === Infinity ? t.r >= b.lo : t.r > b.lo && t.r <= b.hi));
    return { label: b.label, count: xs.length, pnl: r2(xs.reduce((s, t) => s + t.pnl, 0)) };
  });
}

/** How the trades followed the plan. */
export interface JrDiscipline {
  trades: number;
  withStop: number;
  withTarget: number;
  /** Average planned reward : risk when bought. */
  plannedRR: number | null;
  avgRWin: number | null;
  avgRLoss: number | null;
  /** Losers that lost more than 1.25R (the stop-loss not kept), and the money lost beyond 1R in them. */
  bigLosses: number;
  beyondStop: number;
  /** Winners sold at or past the first target. */
  reachedTarget: number;
  winnersWithTarget: number;
  /** Losers held longer than winners on average. */
  heldLosersLonger: boolean | null;
}

export function discipline(closed: readonly JrPosition[]): JrDiscipline {
  const wins = closed.filter((t) => t.outcome === 'WIN');
  const losses = closed.filter((t) => t.outcome === 'LOSS');
  const big = losses.filter((t) => t.r !== null && t.r < -1.25);
  const wt = wins.filter((t) => t.firstTarget !== null && t.avgExit !== null);
  const s = stats(closed);
  return {
    trades: closed.length,
    withStop: closed.filter((t) => t.firstStop !== null).length,
    withTarget: closed.filter((t) => t.firstTarget !== null).length,
    plannedRR: avg(closed.filter((t) => t.plannedRR !== null).map((t) => t.plannedRR!)),
    avgRWin: avg(wins.filter((t) => t.r !== null).map((t) => t.r!)),
    avgRLoss: avg(losses.filter((t) => t.r !== null).map((t) => t.r!)),
    bigLosses: big.length,
    beyondStop: r2(big.reduce((sum, t) => sum + (-t.pnl - t.risk!), 0)),
    reachedTarget: wt.filter((t) => (t.avgExit! - t.firstTarget!) * (t.direction === 'LONG' ? 1 : -1) >= -0.005 * t.firstTarget!).length,
    winnersWithTarget: wt.length,
    heldLosersLonger: s.avgDaysWin !== null && s.avgDaysLoss !== null ? s.avgDaysLoss > s.avgDaysWin : null,
  };
}
