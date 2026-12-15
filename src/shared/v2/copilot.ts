/**
 * The Co-pilot: a virtual-money F&O account that trades the alerts of the strategies it manages, by itself, inside
 * the trader's risk rules. Strategies, their products and their exits (target, stop-loss, trailing) are the V2 ones —
 * the co-pilot decides whether a trade may open and how many lots it takes:
 *
 *   risk     lots = what the stop-loss may lose (risk per trade, % of capital) ÷ what one lot loses at the stop,
 *            capped by the capital per trade and the free cash; no stop-loss = no trade (unless the rule is off)
 *   limits   at most N open trades, a daily loss limit (no new trades for the rest of the day once hit), a strategy
 *            paused for the day after N losses in a row, no new entries after a set time
 *   account  starting capital + realized P&L = capital; equity adds the open trades' P&L; free cash = equity − money
 *            the open trades tie up (premium for bought options, estimated margin for futures / sold options)
 *
 * A trade's result is also counted in R: its net P&L ÷ what it risked at the entry.
 * Its own account, separate from the strategies' paper trades. Nothing is ever sent to a broker.
 */
import { z } from 'zod';
import type { PaperSide, PaperTrade } from './paper';
import type { ProductKind } from './types';

export interface CopilotRules {
  /** What one trade may lose at its stop-loss, % of capital. */
  riskPerTradePct: number;
  /** Money one trade may tie up (premium / margin), % of capital. */
  maxCapitalPerTradePct: number;
  maxOpenTrades: number;
  /** Today's loss (closed + open trades) at which no new trade opens for the rest of the day, % of the day's starting capital. */
  dailyLossLimitPct: number;
  /** A strategy stops trading for the day after this many losses in a row (0 = never). */
  pauseAfterLosses: number;
  /** A trade needs a stop-loss (the risk can't be sized without one). */
  requireStop: boolean;
  /** No new entries from these times on (IST; null = until the square-off). */
  noEntryAfterNse: string | null;
  noEntryAfterMcx: string | null;
}

export interface CopilotSettings {
  /** Off: no new trades (open ones are still managed to their exit). */
  enabled: boolean;
  startingCapital: number;
  /** The strategies whose alerts the co-pilot trades. */
  strategyIds: string[];
  /** Which products it trades: NSE / BSE index and stock F&O and MCX commodities by default (the trader's choice, 2026-12-14). */
  productKinds: ProductKind[];
  rules: CopilotRules;
  /** When the account started (or was started over): trades before it don't count. */
  startedAt: string | null;
}

export const COPILOT_RULES: CopilotRules = {
  riskPerTradePct: 1,
  maxCapitalPerTradePct: 25,
  maxOpenTrades: 3,
  dailyLossLimitPct: 3,
  pauseAfterLosses: 3,
  requireStop: true,
  noEntryAfterNse: '15:00',
  noEntryAfterMcx: '23:00',
};

export const COPILOT_DEFAULTS: CopilotSettings = {
  enabled: true,
  startingCapital: 500_000,
  strategyIds: [],
  productKinds: ['INDEX', 'STOCK', 'COMMODITY'],
  rules: COPILOT_RULES,
  startedAt: null,
};

/** A saved settings row with every field (one saved before a field existed gets its default). */
export function normalizeCopilotSettings(s: Partial<CopilotSettings> | null | undefined): CopilotSettings {
  return { ...COPILOT_DEFAULTS, ...s, rules: { ...COPILOT_RULES, ...s?.rules } };
}

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time as HH:MM');
export const copilotRulesSchema = z.object({
  riskPerTradePct: z.number().gt(0).max(10),
  maxCapitalPerTradePct: z.number().gt(0).max(100),
  maxOpenTrades: z.number().int().min(1).max(20),
  dailyLossLimitPct: z.number().gt(0).max(50),
  pauseAfterLosses: z.number().int().min(0).max(20),
  requireStop: z.boolean(),
  noEntryAfterNse: clock.nullable(),
  noEntryAfterMcx: clock.nullable(),
});
/** What the page saves (the start time is the server's: set on "start over"). */
export const copilotSettingsSchema = z.object({
  enabled: z.boolean(),
  startingCapital: z.number().min(10_000).max(1_000_000_000),
  strategyIds: z.array(z.string()).max(100),
  productKinds: z.array(z.enum(['INDEX', 'STOCK', 'COMMODITY'])).min(1),
  rules: copilotRulesSchema,
});
export type CopilotSettingsInput = z.infer<typeof copilotSettingsSchema>;

/** A co-pilot trade: a paper trade sized by risk. */
export interface CopilotTrade extends PaperTrade {
  /** ₹ one unit of quantity loses at the stop-loss (null: traded without one). */
  riskPerUnit: number | null;
  /** ₹ the whole trade loses at the stop-loss, before charges (null: no stop-loss). */
  riskAmount: number | null;
  /** How the lots were decided, in words. */
  sizing: string;
}

export type CopilotEventKind = 'OPEN' | 'CLOSE' | 'SKIP' | 'INFO';

/** One line of what the co-pilot did, and why. */
export interface CopilotEvent {
  id: string;
  at: string;
  kind: CopilotEventKind;
  text: string;
  strategyId?: string;
  tradeId?: string;
}

// ---- sizing ----------------------------------------------------------------------------------------

const round2 = (n: number) => Math.round(n * 100) / 100;
export const inrText = (n: number) => `₹${round2(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export type Sizing = { lots: number; riskPerUnit: number | null; riskAmount: number | null; text: string } | { lots: 0; reason: string };

/**
 * How many lots a trade takes: the risk per trade ÷ one lot's loss at the stop-loss, then capped by the capital per
 * trade and the free cash. 0 lots (with the reason) when even one lot breaks a rule.
 */
export function sizePosition(x: {
  side: PaperSide;
  entryPrice: number;
  stopPrice: number | null;
  lotSize: number;
  /** Money one lot ties up (premium or estimated margin). */
  perLot: number;
  capital: number;
  freeCash: number;
  rules: Pick<CopilotRules, 'riskPerTradePct' | 'maxCapitalPerTradePct' | 'requireStop'>;
}): Sizing {
  const { rules, lotSize } = x;
  const capCash = (x.capital * rules.maxCapitalPerTradePct) / 100;
  const byCap = x.perLot > 0 ? Math.floor(capCash / x.perLot + 1e-9) : Infinity;
  const byCash = x.perLot > 0 ? Math.floor(Math.max(0, x.freeCash) / x.perLot + 1e-9) : Infinity;
  const perLot = inrText(x.perLot);
  const capText = `${rules.maxCapitalPerTradePct}% of capital = ${inrText(capCash)}`;

  // A stop-loss on the wrong side (or none) can't size the risk.
  const loss = x.stopPrice === null ? null : x.side === 'BUY' ? x.entryPrice - x.stopPrice : x.stopPrice - x.entryPrice;
  if (loss === null || !(loss > 0)) {
    if (rules.requireStop) return { lots: 0, reason: 'no stop-loss — the risk can’t be sized (set a stop-loss in the strategy’s paper plan)' };
    const lots = Math.min(byCap, byCash);
    if (!(lots >= 1)) return { lots: 0, reason: byCash < byCap ? `one lot needs ${perLot}, more than the free cash ${inrText(x.freeCash)}` : `one lot needs ${perLot}, over the ${capText}` };
    return { lots, riskPerUnit: null, riskAmount: null, text: `no stop-loss: ${lots} lot${lots === 1 ? '' : 's'} by capital (${capText}, ${perLot} a lot)` };
  }

  const budget = (x.capital * rules.riskPerTradePct) / 100;
  const riskPerLot = loss * lotSize;
  const byRisk = Math.floor(budget / riskPerLot + 1e-9);
  const lots = Math.min(byRisk, byCap, byCash);
  if (!(lots >= 1)) {
    const reason =
      byRisk < 1
        ? `one lot risks ${inrText(riskPerLot)} to the stop-loss, over the ${inrText(budget)} (${rules.riskPerTradePct}%) risk per trade`
        : byCash < 1
          ? `one lot needs ${perLot}, more than the free cash ${inrText(x.freeCash)}`
          : `one lot needs ${perLot}, over the ${capText}`;
    return { lots: 0, reason };
  }
  const binding = lots === byRisk ? 'risk' : lots === byCap ? 'capital per trade' : 'free cash';
  const riskAmount = round2(riskPerLot * lots);
  const text =
    `${rules.riskPerTradePct}% risk = ${inrText(budget)} ÷ ${inrText(riskPerLot)} a lot to the stop-loss → ${byRisk} lot${byRisk === 1 ? '' : 's'}` +
    (binding === 'risk' ? '' : `; ${lots} by the ${binding} (${binding === 'free cash' ? inrText(x.freeCash) : capText})`) +
    ` · risks ${inrText(riskAmount)}`;
  return { lots, riskPerUnit: round2(loss), riskAmount, text };
}

// ---- the account -----------------------------------------------------------------------------------

/** IST calendar date of an instant (YYYY-MM-DD). */
export const istDay = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

/** A trade's result in R (net P&L ÷ its risk at the entry); null without a stop-loss or still open. */
export function rMultiple(t: Pick<CopilotTrade, 'netPnl' | 'riskAmount'>): number | null {
  return t.netPnl === null || !t.riskAmount ? null : Math.round((t.netPnl / t.riskAmount) * 100) / 100;
}

export interface CopilotAccount {
  startingCapital: number;
  /** Starting capital + every closed trade's net P&L. */
  capital: number;
  realizedPnl: number;
  /** The open trades' P&L at their last price (after charges, if closed now). */
  openPnl: number;
  /** Capital + open P&L. */
  equity: number;
  /** What the open trades tie up. */
  moneyInTrades: number;
  /** Equity − money in trades. */
  freeCash: number;
  returnPct: number;
  /** Today: closed trades' net P&L, and with the open trades' P&L. */
  todayRealized: number;
  todayPnl: number;
  /** The daily loss limit in ₹ (of the capital the day started with), and whether today's loss reached it. */
  dayLossLimit: number;
  dayLocked: boolean;
  openTrades: number;
  closedTrades: number;
  wins: number;
  losses: number;
  /** Average R of closed trades with a stop-loss. */
  avgR: number | null;
  /** Largest fall of the closed-trade equity from a high, ₹ and % of that high. */
  maxDrawdown: number;
  maxDrawdownPct: number;
  /** Strategies paused for today (losses in a row reached the rule). */
  paused: Array<{ strategyId: string; losses: number }>;
  /** Equity after each closed trade (the start first). */
  curve: Array<{ at: string; equity: number }>;
}

/** Losses in a row today, per strategy (the latest closed trades first; a win or break-even ends the run). */
export function lossStreaks(trades: CopilotTrade[], today: string): Map<string, number> {
  const out = new Map<string, number>();
  const ended = new Set<string>();
  const closed = trades.filter((t) => t.status === 'CLOSED' && t.exitAt && istDay(Date.parse(t.exitAt)) === today).sort((a, b) => (a.exitAt! < b.exitAt! ? 1 : -1));
  for (const t of closed) {
    if (ended.has(t.strategyId)) continue;
    if ((t.netPnl ?? 0) < 0) out.set(t.strategyId, (out.get(t.strategyId) ?? 0) + 1);
    else ended.add(t.strategyId);
  }
  return out;
}

/** The account from its settings and trades (open ones with `openPnl` set). */
export function copilotAccount(s: CopilotSettings, trades: CopilotTrade[], now: number): CopilotAccount {
  const since = s.startedAt ?? '';
  const mine = trades.filter((t) => t.entryAt >= since);
  const open = mine.filter((t) => t.status === 'OPEN');
  const closed = mine.filter((t) => t.status === 'CLOSED').sort((a, b) => ((a.exitAt ?? '') < (b.exitAt ?? '') ? -1 : 1));
  const today = istDay(now);
  const realizedPnl = round2(closed.reduce((n, t) => n + (t.netPnl ?? 0), 0));
  const openPnl = round2(open.reduce((n, t) => n + (t.openPnl ?? 0), 0));
  const capital = round2(s.startingCapital + realizedPnl);
  const equity = round2(capital + openPnl);
  const moneyInTrades = round2(open.reduce((n, t) => n + t.capitalUsed, 0));
  const todayRealized = round2(closed.filter((t) => t.exitAt && istDay(Date.parse(t.exitAt)) === today).reduce((n, t) => n + (t.netPnl ?? 0), 0));
  const todayPnl = round2(todayRealized + openPnl);
  const dayLossLimit = round2(((capital - todayRealized) * s.rules.dailyLossLimitPct) / 100);

  const curve = [{ at: since || closed[0]?.entryAt || new Date(now).toISOString(), equity: s.startingCapital }];
  let high = s.startingCapital;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let run = s.startingCapital;
  for (const t of closed) {
    run = round2(run + (t.netPnl ?? 0));
    curve.push({ at: t.exitAt!, equity: run });
    high = Math.max(high, run);
    if (high - run > maxDrawdown) {
      maxDrawdown = round2(high - run);
      maxDrawdownPct = Math.round(((high - run) / high) * 10_000) / 100;
    }
  }
  const rs = closed.map(rMultiple).filter((r): r is number => r !== null);
  const limit = s.rules.pauseAfterLosses;
  const paused = limit > 0 ? [...lossStreaks(closed, today)].filter(([, n]) => n >= limit).map(([strategyId, losses]) => ({ strategyId, losses })) : [];
  return {
    startingCapital: s.startingCapital,
    capital,
    realizedPnl,
    openPnl,
    equity,
    moneyInTrades,
    freeCash: round2(equity - moneyInTrades),
    returnPct: Math.round(((equity - s.startingCapital) / s.startingCapital) * 10_000) / 100,
    todayRealized,
    todayPnl,
    dayLossLimit,
    dayLocked: todayPnl <= -dayLossLimit,
    openTrades: open.length,
    closedTrades: closed.length,
    wins: closed.filter((t) => (t.netPnl ?? 0) > 0).length,
    losses: closed.filter((t) => (t.netPnl ?? 0) < 0).length,
    avgR: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 100) / 100 : null,
    maxDrawdown,
    maxDrawdownPct,
    paused,
    curve,
  };
}

/**
 * Why a new trade may not open now (null = it may): switched off, the product type, a spot leg, the entry cut-off,
 * open trades at the limit, the daily loss limit, the strategy paused.
 */
export function entryBlock(x: {
  settings: CopilotSettings;
  account: Pick<CopilotAccount, 'openTrades' | 'dayLocked' | 'dayLossLimit' | 'todayPnl' | 'paused'>;
  strategyId: string;
  productKind: ProductKind;
  legKind: 'SPOT' | 'FUT' | 'CE' | 'PE';
  market: 'NSE' | 'MCX';
  /** IST minute of the day now. */
  minute: number;
}): string | null {
  const { settings: s, account: a } = x;
  if (!s.enabled) return 'the co-pilot is switched off';
  if (!s.productKinds.includes(x.productKind)) return `${x.productKind.toLowerCase()} products aren’t in the co-pilot’s list (Risk rules → Products)`;
  if (x.legKind === 'SPOT') return 'the co-pilot trades futures and options only — choose the future or an option in the strategy’s paper plan';
  const cutoff = x.market === 'MCX' ? s.rules.noEntryAfterMcx : s.rules.noEntryAfterNse;
  if (cutoff) {
    const [h, m] = cutoff.split(':').map(Number);
    if (x.minute >= (h ?? 0) * 60 + (m ?? 0)) return `no new entries after ${cutoff}`;
  }
  if (a.openTrades >= s.rules.maxOpenTrades) return `${a.openTrades} trades open — the most allowed is ${s.rules.maxOpenTrades}`;
  if (a.dayLocked) return `daily loss limit reached (${inrText(-a.todayPnl)} of ${inrText(a.dayLossLimit)}) — no new trades today`;
  const p = a.paused.find((q) => q.strategyId === x.strategyId);
  if (p) return `the strategy lost ${p.losses} in a row today — paused until tomorrow`;
  return null;
}

/** What the page shows. */
export interface CopilotState {
  settings: CopilotSettings;
  account: CopilotAccount;
  open: CopilotTrade[];
  /** Newest first. */
  closed: CopilotTrade[];
  events: CopilotEvent[];
  now: number;
}
