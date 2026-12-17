/**
 * The short-straddle backtest (shared/v2/straddle.ts has the rules). Minute by minute on the index's 1-minute candles:
 *
 *   enter     at a minute's close: the listed strike nearest the index close that has both a CE and a PE on the
 *             day's expiry; each leg sold at its own close of that minute (or its last trade before it that day)
 *   stop      a leg's candle high reaching sold + stop (points, or sold × (1 + stop%)) → bought back at that price (the open if it opened past it);
 *             the other leg at its close of that minute. Checked from the minute after entry. A stop and a target
 *             in the same minute count as the stop (the cautious reading).
 *   trail     (onLegStop = TRAIL_OTHER) one leg stopped: it alone is bought back; the other's trailing stop starts at
 *             its close that minute + trail and is checked from the next minute (candle high), then lowered from
 *             each candle's low. Both stopped in the same minute: both bought back, as without trailing.
 *   target    the pair's combined profit at a minute's close (points, or that % of the premium collected)
 *   time      bought back at the close of the minute ending at the square-off time (or the day's last candle)
 *
 * Candles come from the OptionsHistory (Kite index + Upstox contracts in the app); each contract's day is asked once
 * per run and kept, so the grid's other stop / target pairs read from memory.
 */
import type { V2Instrument, V2Product } from '@/shared/v2';
import { straddleCombos, straddleDays, straddleStopPrice, straddleSummary, straddleTargetPoints, straddleTrailStop, straddleValueText, type StraddleCycle, type StraddleExit, type StraddleParams, type StraddleResult, type StraddleGridRow } from '@/shared/v2/straddle';
import { dateStartMs, lastCompleteDay, type MarketCalendar } from '../calendar/MarketCalendar';
import type { RawCandle } from '../engine/candles';
import type { HistoryStats, OptionsHistory } from '../data/OptionsHistory';
import { roundTripCharges } from '../paper/charges';

const MINUTE = 60_000;
const DAY = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const round2 = (n: number) => Math.round(n * 100) / 100;
const at = (day: string, hhmm: string) => dateStartMs(day) + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))) * MINUTE;

export class StraddleCancelled extends Error {
  constructor() {
    super('Backtest cancelled');
    this.name = 'StraddleCancelled';
  }
}

export interface StraddleDeps {
  history: OptionsHistory;
  cal: MarketCalendar;
  product: V2Product;
  now: () => number;
  progress?: (done: number, total: number, phase: string) => void;
  cancelled?: () => boolean;
}

type Pair = { CE?: V2Instrument; PE?: V2Instrument };
/** One contract's candles of one day, by candle open time (seconds). */
type Bars = { byTime: Map<number, RawCandle>; list: RawCandle[] };

export async function runStraddleBacktest(deps: StraddleDeps, p: StraddleParams): Promise<StraddleResult> {
  const started = deps.now();
  const stats: HistoryStats = { fetched: 0, cached: 0 };
  const notes: string[] = [];
  const { cal, product, history } = deps;
  const check = () => {
    if (deps.cancelled?.()) throw new StraddleCancelled();
  };

  // Days: trading days in range, through the last complete one.
  const last = lastCompleteDay(cal, deps.now());
  const to = p.to < last ? p.to : last;
  if (to < p.to) notes.push(`Ends on ${to}, the last complete trading day.`);
  const allDays: string[] = [];
  for (let d = p.from; d <= to; d = addDays(d, 1)) if (cal.isTradingDay(d)) allDays.push(d);
  if (!allDays.length) throw new Error('No trading days in that period');

  deps.progress?.(0, 1, 'Contract lists');
  const list = await history.contracts(product, { from: p.from, to }, { options: true, futures: false }, stats);
  notes.push(...list.notes);
  const inGap = (d: string) => list.gaps.some((g) => d >= g.from && d <= g.to);
  const covered = allDays.filter((d) => list.coveredFrom !== null && d >= list.coveredFrom && !inGap(d));
  const dropped = allDays.length - covered.length;
  const wanted = new Set(p.weekdays);
  const days = covered.filter((d) => wanted.has(new Date(`${d}T00:00:00Z`).getUTCDay()));
  if (covered.length && !days.length) throw new Error('None of the chosen weekdays fall in that period');
  if (dropped) notes.push(`${dropped} day${dropped === 1 ? '' : 's'} skipped: the option history doesn’t reach ${dropped === allDays.length ? 'them' : 'all of them'} (Upstox keeps about six months of expired contracts).`);
  if (!days.length) throw new Error('The option history has none of these days — pick a more recent period (Upstox keeps about six months).');

  // Options by expiry → strike → CE / PE.
  const chain = new Map<string, Map<number, Pair>>();
  for (const c of list.contracts) {
    if ((c.kind !== 'CE' && c.kind !== 'PE') || !c.expiry || c.strike === null) continue;
    const byStrike = chain.get(c.expiry) ?? new Map<number, Pair>();
    chain.set(c.expiry, byStrike);
    const pair = byStrike.get(c.strike) ?? {};
    pair[c.kind] = c;
    byStrike.set(c.strike, pair);
  }
  const expiries = [...chain.keys()].sort();
  const expiryDays = new Set(expiries);
  const expiryFor = (day: string) => expiries.find((e) => (p.expiryDay === 'NEXT' ? e > day : e >= day)) ?? null;

  // The index, 1 minute, whole period.
  deps.progress?.(0, 1, 'Index candles');
  const spotRows = await history.candles(list.spot, '1m', days[0]!, days.at(-1)!, stats);
  const spotByDay = new Map<string, RawCandle[]>();
  for (const c of spotRows) {
    const d = new Date(c.time * 1000 + 330 * MINUTE).toISOString().slice(0, 10);
    spotByDay.set(d, [...(spotByDay.get(d) ?? []), c]);
  }

  const bars = new Map<string, Promise<Bars>>();
  const dayBars = (inst: V2Instrument, day: string): Promise<Bars> => {
    const key = `${inst.id}|${day}`;
    let b = bars.get(key);
    if (!b) {
      b = history.candles(inst, '1m', day, day, stats).then((rows) => {
        const sorted = [...rows].sort((a, z) => a.time - z.time);
        return { byTime: new Map(sorted.map((r) => [r.time, r])), list: sorted };
      });
      bars.set(key, b);
    }
    return b;
  };
  /** The last close at or before `time` that day (null: nothing traded yet). */
  const lastClose = (b: Bars, time: number): number | null => {
    let out: number | null = null;
    for (const r of b.list) {
      if (r.time > time) break;
      out = r.close;
    }
    return out;
  };

  const combos = straddleCombos(p);
  const total = combos.length * days.length;
  let done = 0;
  const noData = new Set<string>();

  async function simulateDay(day: string, stopLoss: number, target: number | null): Promise<StraddleCycle[]> {
    const spot = spotByDay.get(day) ?? [];
    const expiry = expiryFor(day);
    const strikes = expiry ? chain.get(expiry) : undefined;
    if (!spot.length || !expiry || !strikes) {
      noData.add(day);
      return [];
    }
    const listed = [...strikes.entries()].filter(([, pr]) => pr.CE && pr.PE).map(([k]) => k);
    if (!listed.length) {
      noData.add(day);
      return [];
    }
    const entryMs = at(day, p.entryTime);
    const lastEntryMs = at(day, p.lastEntryTime);
    const squareMs = at(day, p.squareOffTime);
    const slip = p.slippage;
    const cycles: StraddleCycle[] = [];
    let entries = 0;
    let stopped = false;
    /** After one leg's stop with TRAIL_OTHER: the leg kept open, the stopped leg's exit price, and the trailing stop. */
    type Kept = { leg: 'CE' | 'PE'; out: number; stopAt: number; lowest: number; stop: number };
    let pos: null | { ce: V2Instrument; pe: V2Instrument; ceB: Bars; peB: Bars; strike: number; ceIn: number; peIn: number; ceLast: number; peLast: number; spotIn: number; entryAt: number; kept: Kept | null } = null;

    /** Each leg's buy-back price now (before slippage): the stopped leg stays at its stop. */
    const outsNow = (c: NonNullable<typeof pos>) => ({ ce: c.kept?.leg === 'PE' ? c.kept.out : c.ceLast, pe: c.kept?.leg === 'CE' ? c.kept.out : c.peLast });

    const close = (exitAt: number, spotOut: number, ceOutNow: number, peOutNow: number, reason: StraddleExit) => {
      const c = pos!;
      const ceOut = c.kept?.leg === 'PE' ? c.kept.out : ceOutNow;
      const peOut = c.kept?.leg === 'CE' ? c.kept.out : peOutNow;
      const ceFill = ceOut + slip;
      const peFill = peOut + slip;
      const quantity = c.ce.lotSize * p.lots;
      const points = round2(c.ceIn - ceFill + (c.peIn - peFill));
      const grossRs = round2(points * quantity);
      const chargesRs = round2(roundTripCharges(c.ce, quantity, ceFill, c.ceIn) + roundTripCharges(c.pe, quantity, peFill, c.peIn));
      cycles.push({ day, entryAt: c.entryAt, exitAt, expiry, strike: c.strike, ceId: c.ce.id, peId: c.pe.id, ceSymbol: c.ce.symbol, peSymbol: c.pe.symbol, spotIn: c.spotIn, spotOut, ceIn: c.ceIn, peIn: c.peIn, ceOut: round2(ceFill), peOut: round2(peFill), reason, trailed: c.kept?.leg ?? null, stopAt: c.kept?.stopAt ?? null, points, quantity, grossRs, chargesRs, netRs: round2(grossRs - chargesRs) });
      pos = null;
    };

    for (const s of spot) {
      const closeMs = s.time * 1000 + MINUTE;
      if (closeMs > squareMs && !pos) break;
      if (pos) {
        const ce = pos.ceB.byTime.get(s.time);
        const pe = pos.peB.byTime.get(s.time);
        const slCe = straddleStopPrice(pos.ceIn, stopLoss, p.stopLossUnit);
        const slPe = straddleStopPrice(pos.peIn, stopLoss, p.stopLossUnit);
        if (ce) pos.ceLast = ce.close;
        if (pe) pos.peLast = pe.close;
        const targetHit = () => {
          if (target === null) return false;
          const o = outsNow(pos!);
          return pos!.ceIn - (o.ce + slip) + (pos!.peIn - (o.pe + slip)) >= straddleTargetPoints(pos!.ceIn + pos!.peIn, target, p.targetUnit);
        };
        const k = pos.kept;
        if (k) {
          // One leg already stopped: only the kept leg's trailing stop, the target and the time are left.
          const b = k.leg === 'CE' ? ce : pe;
          if (b && b.high >= k.stop) {
            const out = Math.max(k.stop, b.open);
            close(closeMs, s.close, out, out, 'TRAIL');
            if (p.afterStop === 'STOP') stopped = true;
          } else if (targetHit()) {
            close(closeMs, s.close, pos.ceLast, pos.peLast, 'TARGET');
            if (p.afterTarget === 'STOP') stopped = true;
          } else if (closeMs >= squareMs) {
            close(closeMs, s.close, pos.ceLast, pos.peLast, 'TIME');
            break;
          } else if (b) {
            // Follow the lowest price; the stop only moves down.
            k.lowest = Math.min(k.lowest, b.low);
            k.stop = Math.min(k.stop, straddleTrailStop(k.lowest, k.leg === 'CE' ? slCe : slPe, p.trail, p.trailUnit));
          }
        } else {
          const hitCe = !!ce && ce.high >= slCe;
          const hitPe = !!pe && pe.high >= slPe;
          if (hitCe !== hitPe && p.onLegStop === 'TRAIL_OTHER') {
            // One leg stopped: buy it back, keep the other open with a trailing stop from its price now.
            const leg = hitCe ? 'PE' : 'CE';
            const out = hitCe ? Math.max(slCe, ce!.open) : Math.max(slPe, pe!.open);
            const now = leg === 'CE' ? pos.ceLast : pos.peLast;
            pos.kept = { leg, out, stopAt: closeMs, lowest: now, stop: straddleTrailStop(now, leg === 'CE' ? slCe : slPe, p.trail, p.trailUnit) };
            if (targetHit()) {
              close(closeMs, s.close, pos.ceLast, pos.peLast, 'TARGET');
              if (p.afterTarget === 'STOP') stopped = true;
            } else if (closeMs >= squareMs) {
              close(closeMs, s.close, pos.ceLast, pos.peLast, 'TIME');
              break;
            }
          } else if (hitCe || hitPe) {
            const ceOut = hitCe ? Math.max(slCe, ce!.open) : pos.ceLast;
            const peOut = hitPe ? Math.max(slPe, pe!.open) : pos.peLast;
            close(closeMs, s.close, ceOut, peOut, hitCe && hitPe ? 'SL_BOTH' : hitCe ? 'SL_CE' : 'SL_PE');
            if (p.afterStop === 'STOP') stopped = true;
          } else if (targetHit()) {
            close(closeMs, s.close, pos.ceLast, pos.peLast, 'TARGET');
            if (p.afterTarget === 'STOP') stopped = true;
          } else if (closeMs >= squareMs) {
            close(closeMs, s.close, pos.ceLast, pos.peLast, 'TIME');
            break;
          }
        }
      }
      if (!pos && !stopped && closeMs >= entryMs && closeMs <= lastEntryMs && (p.maxEntriesPerDay === 0 || entries < p.maxEntriesPerDay)) {
        const strike = listed.reduce((best, k) => (Math.abs(k - s.close) < Math.abs(best - s.close) ? k : best), listed[0]!);
        const pair = strikes.get(strike)!;
        const [ceB, peB] = await Promise.all([dayBars(pair.CE!, day), dayBars(pair.PE!, day)]);
        const ceIn = lastClose(ceB, s.time);
        const peIn = lastClose(peB, s.time);
        if (ceIn !== null && peIn !== null && ceIn > slip && peIn > slip) {
          entries++;
          pos = { ce: pair.CE!, pe: pair.PE!, ceB, peB, strike, ceIn: round2(ceIn - slip), peIn: round2(peIn - slip), ceLast: ceIn, peLast: peIn, spotIn: s.close, entryAt: closeMs, kept: null };
        }
      }
    }
    if (pos) {
      const lastSpot = spot.at(-1)!;
      close(lastSpot.time * 1000 + MINUTE, lastSpot.close, (pos as { ceLast: number }).ceLast, (pos as { peLast: number }).peLast, 'TIME');
    }
    return cycles;
  }

  const grid: StraddleGridRow[] = [];
  let main: StraddleResult['main'] | null = null;
  for (const combo of combos) {
    const cycles: StraddleCycle[] = [];
    for (const day of days) {
      check();
      deps.progress?.(done, total, `SL ${straddleValueText(combo.stopLoss, p.stopLossUnit)} · target ${straddleValueText(combo.target, p.targetUnit)} · ${day}`);
      cycles.push(...(await simulateDay(day, combo.stopLoss, combo.target)));
      done++;
    }
    const tested = days.filter((d) => !noData.has(d));
    const dayRows = straddleDays(tested, cycles, expiryDays);
    const summary = straddleSummary(dayRows, cycles);
    grid.push({ ...combo, summary });
    if (!main) main = { summary, days: dayRows, cycles };
  }
  deps.progress?.(total, total, 'Done');

  const tested = days.filter((d) => !noData.has(d));
  if (noData.size) notes.push(`${noData.size} day${noData.size === 1 ? '' : 's'} had no index candles or no listed strikes and weren’t traded: ${[...noData].sort().slice(0, 5).join(', ')}${noData.size > 5 ? '…' : ''}.`);
  return {
    params: p,
    product: { id: product.id, symbol: product.symbol },
    tested,
    notes,
    main: main!,
    grid,
    stats: { ...stats, seconds: Math.round((deps.now() - started) / 1000) },
  };
}
