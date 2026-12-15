/**
 * One trade book the live worker follows tick by tick — the strategies' paper trades, or the Co-pilot's account:
 * stop-loss / trailing stop / target on every tick of a contract with an open trade (new best prices move the
 * trailing stop, the target starts it), and every few seconds a step that saves those best prices, checks deadlines
 * and trailing rules (the trader's monitor) and reloads the open trades.
 */
import type { Market, PaperExitReason, PaperTrade, V2Instrument } from '@/shared/v2';
import type { MarketCalendar } from '../calendar/MarketCalendar';
import { markChanges, newPeak, paperHit, type PaperMark } from '../paper/PaperTrader';
import type { Tick } from './ticks';

export interface BookTrader {
  monitor(cals: Record<Market, MarketCalendar>): Promise<{ open: PaperTrade[]; closed: PaperTrade[] }>;
  close(t: PaperTrade, price: number, reason: PaperExitReason): Promise<PaperTrade | null>;
}

export class TickBook {
  /** Open trades by contract token (checked on every tick). */
  private open = new Map<number, PaperTrade[]>();
  private readonly closing = new Set<string>();
  /** Best prices seen on ticks since the last step (saved by it, before it reads the trades again). */
  private readonly peaks = new Map<string, PaperMark>();
  /** When the last step ran (-Infinity: step at the next chance). */
  at = -Infinity;

  constructor(
    /** For messages: "paper trade", "co-pilot trade". */
    private readonly name: string,
    private readonly trader: BookTrader,
    private readonly saveMarks: (marks: PaperMark[]) => Promise<void>,
    private readonly now: () => number,
    /** Keeps the worker waiting for a background task (closing on a tick). */
    private readonly track: (p: Promise<void>) => void,
    private readonly error: (message: string) => void,
  ) {}

  get size(): number {
    return this.open.size;
  }

  /** The contracts with an open trade (one per token). */
  instruments(): V2Instrument[] {
    return [...this.open.values()].map((l) => l[0]!.instrument);
  }

  /** Save the best prices, check deadlines and rules, reload the open trades. Returns the trades it closed. */
  async step(cals: Record<Market, MarketCalendar>, now: number): Promise<PaperTrade[]> {
    this.at = now;
    if (this.peaks.size) {
      const peaks = [...this.peaks.values()];
      this.peaks.clear();
      await this.saveMarks(peaks);
    }
    const { open, closed } = await this.trader.monitor(cals);
    const next = new Map<number, PaperTrade[]>();
    // Ticks that came in while the trades were read aren't saved yet: keep what they saw.
    for (const t of open.map((x) => this.withTicks(x))) next.set(t.instrument.token, [...(next.get(t.instrument.token) ?? []), t]);
    this.open = next;
    return closed;
  }

  /** A trade with what its ticks saw since the last save — a better best price, an earlier start of trailing — so a stale copy never moves them back. */
  private withTicks(t: PaperTrade): PaperTrade {
    const m = this.peaks.get(t.id);
    if (!m) return t;
    const peak = m.peakPrice === undefined ? undefined : newPeak(t, m.peakPrice);
    const since = m.trailingAt && (!t.trailingAt || m.trailingAt < t.trailingAt) ? m.trailingAt : undefined;
    return peak === undefined && since === undefined ? t : { ...t, ...(peak !== undefined ? { peakPrice: peak } : {}), ...(since ? { trailingAt: since } : {}) };
  }

  ticks(ticks: Tick[]): void {
    for (const tick of ticks) {
      const list = this.open.get(tick.token);
      if (!list) continue;
      for (const [i, trade] of list.entries()) {
        if (this.closing.has(trade.id)) continue;
        const hit = paperHit(trade, tick.price);
        if (!hit) {
          const at = new Date(this.now()).toISOString();
          const changes = markChanges(trade, tick.price, at);
          if (changes.peakPrice !== undefined || changes.trailingAt) {
            const next = this.withTicks({ ...trade, ...changes });
            list[i] = next;
            this.peaks.set(trade.id, { id: trade.id, lastPrice: tick.price, at, ...(next.peakPrice !== undefined ? { peakPrice: next.peakPrice } : {}), ...(next.trailingAt ? { trailingAt: next.trailingAt } : {}) });
          }
          continue;
        }
        this.closing.add(trade.id);
        this.track(
          this.trader
            .close(trade, tick.price, hit)
            .then(() => {
              const rest = (this.open.get(tick.token) ?? []).filter((t) => t.id !== trade.id);
              if (rest.length) this.open.set(tick.token, rest);
              else this.open.delete(tick.token);
            })
            .catch((err) => this.error(`Closing ${this.name} ${trade.instrument.symbol} failed: ${err instanceof Error ? err.message : String(err)}`))
            .finally(() => this.closing.delete(trade.id)),
        );
      }
    }
  }
}
