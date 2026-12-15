/**
 * The Co-pilot: a virtual-money account that trades the alerts of the strategies it manages, sized by the stop-loss
 * (risk per trade, % of capital), inside its limits — open trades, daily loss, losses in a row, entry cut-off — with
 * the paper trader's exits. Separate from the strategies' paper trades.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { CopilotSettings, CopilotTrade } from '../../src/shared/v2/copilot';
import { COPILOT_DEFAULTS, copilotAccount, copilotSettingsSchema, entryBlock, lossStreaks, normalizeCopilotSettings, rMultiple, sizePosition } from '../../src/shared/v2/copilot';
import type { PaperPlan, StrategyDefinition } from '../../src/shared/v2';
import { ProductService } from '../../src/server/v2/data/ProductService';
import { roundTripCharges } from '../../src/server/v2/paper/charges';
import { CopilotService } from '../../src/server/v2/copilot/CopilotService';
import { MemoryCopilotStore } from '../../src/server/v2/copilot/store';
import { V2Service } from '../../src/server/v2/V2Service';
import { FixtureV2Provider, MemoryV2Store, NSE_SESSION, RecordingChannels, and, candlesAt, cond, config, fut, ind, ist, ladder, legSeries, momentumCloses, num, spot, strategy, timesEndingAt } from '../helpers/v2Fakes';

const D = '2026-10-07';
const NOW = ist(D, '11:00') + 30_000;

describe('co-pilot sizing and rules', () => {
  const rules = { riskPerTradePct: 1, maxCapitalPerTradePct: 25, requireStop: true };

  it('lots = risk per trade ÷ one lot’s loss at the stop-loss (₹5,00,000 · 1% = ₹5,000 ÷ ₹753.75 → 6 lots)', () => {
    const s = sizePosition({ side: 'BUY', entryPrice: 100.5, stopPrice: 90.45, lotSize: 75, perLot: 7537.5, capital: 500_000, freeCash: 500_000, rules });
    expect(s).toMatchObject({ lots: 6, riskPerUnit: 10.05, riskAmount: 4522.5 });
    expect('text' in s && s.text).toContain('1% risk = ₹5,000 ÷ ₹753.75 a lot to the stop-loss → 6 lots');
  });

  it('a sell’s stop-loss is above the entry; the capital per trade and the free cash cap the lots', () => {
    // Sell at 100, stop 101: ₹75 a lot → 66 by risk; 25% = ₹1,25,000 ÷ ₹7,500 → 16 by capital.
    expect(sizePosition({ side: 'SELL', entryPrice: 100, stopPrice: 101, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 500_000, rules })).toMatchObject({ lots: 16 });
    expect(sizePosition({ side: 'SELL', entryPrice: 100, stopPrice: 101, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 30_000, rules })).toMatchObject({ lots: 4 });
  });

  it('no trade when even one lot breaks a rule — and says which', () => {
    expect(sizePosition({ side: 'BUY', entryPrice: 100, stopPrice: 30, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 500_000, rules })).toEqual({
      lots: 0,
      reason: 'one lot risks ₹5,250 to the stop-loss, over the ₹5,000 (1%) risk per trade',
    });
    expect(sizePosition({ side: 'BUY', entryPrice: 100, stopPrice: null, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 500_000, rules })).toMatchObject({ lots: 0, reason: expect.stringMatching(/no stop-loss/) });
    // A stop on the wrong side can't size the risk either.
    expect(sizePosition({ side: 'BUY', entryPrice: 100, stopPrice: 110, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 500_000, rules })).toMatchObject({ lots: 0 });
    // Stop not required: sized by capital alone.
    expect(sizePosition({ side: 'BUY', entryPrice: 100, stopPrice: null, lotSize: 75, perLot: 7500, capital: 500_000, freeCash: 500_000, rules: { ...rules, requireStop: false } })).toMatchObject({ lots: 16, riskAmount: null });
  });

  const trade = (x: Partial<CopilotTrade>): CopilotTrade =>
    ({ id: 't', strategyId: 'S', status: 'CLOSED', entryAt: `${D}T05:00:00.000Z`, exitAt: `${D}T06:00:00.000Z`, netPnl: 0, capitalUsed: 0, riskAmount: 1000, ...x }) as CopilotTrade;

  it('the account: capital, equity, free cash, today, R, drawdown', () => {
    const s: CopilotSettings = { ...COPILOT_DEFAULTS, startedAt: `${D}T03:00:00.000Z` };
    const trades = [
      trade({ id: 'a', netPnl: 3000, exitAt: `${D}T04:00:00.000Z` }),
      trade({ id: 'b', netPnl: -1000, exitAt: `${D}T05:00:00.000Z` }),
      trade({ id: 'c', status: 'OPEN', exitAt: null, netPnl: null, openPnl: -500, capitalUsed: 20_000 }),
    ];
    const a = copilotAccount(s, trades, NOW);
    expect(a).toMatchObject({ capital: 502_000, realizedPnl: 2000, openPnl: -500, equity: 501_500, moneyInTrades: 20_000, freeCash: 481_500, todayRealized: 2000, todayPnl: 1500, openTrades: 1, wins: 1, losses: 1, avgR: 1, maxDrawdown: 1000 });
    expect(a.curve.map((p) => p.equity)).toEqual([500_000, 503_000, 502_000]);
    expect(rMultiple({ netPnl: -1000, riskAmount: 1000 })).toBe(-1);
    // Trades before the start don't count.
    expect(copilotAccount({ ...s, startedAt: `${D}T23:00:00.000Z` }, trades, NOW).capital).toBe(500_000);
  });

  it('limits: open trades, daily loss limit, losses in a row, entry cut-off, products and legs', () => {
    const s = COPILOT_DEFAULTS;
    const base = { settings: s, strategyId: 'S', productKind: 'INDEX' as const, legKind: 'CE' as const, market: 'NSE' as const, minute: 11 * 60 };
    const acc = { openTrades: 0, dayLocked: false, dayLossLimit: 15_000, todayPnl: 0, paused: [] };
    expect(entryBlock({ ...base, account: acc })).toBeNull();
    expect(entryBlock({ ...base, account: { ...acc, openTrades: 3 } })).toMatch(/most allowed is 3/);
    expect(entryBlock({ ...base, account: { ...acc, dayLocked: true, todayPnl: -15_200 } })).toMatch(/daily loss limit reached \(₹15,200 of ₹15,000\)/);
    expect(entryBlock({ ...base, account: { ...acc, paused: [{ strategyId: 'S', losses: 3 }] } })).toMatch(/lost 3 in a row/);
    expect(entryBlock({ ...base, minute: 15 * 60, account: acc })).toMatch(/after 15:00/);
    // NSE index + stock F&O and MCX by default; MCX trades into the evening, until its own cut-off.
    expect(entryBlock({ ...base, productKind: 'STOCK', account: acc })).toBeNull();
    expect(entryBlock({ ...base, productKind: 'COMMODITY', market: 'MCX', minute: 22 * 60, account: acc })).toBeNull();
    expect(entryBlock({ ...base, productKind: 'COMMODITY', market: 'MCX', minute: 23 * 60, account: acc })).toMatch(/after 23:00/);
    // A product type taken off the list is refused.
    expect(entryBlock({ ...base, settings: { ...s, productKinds: ['INDEX'] }, productKind: 'STOCK', account: acc })).toMatch(/stock products/);
    expect(entryBlock({ ...base, legKind: 'SPOT', account: acc })).toMatch(/futures and options only/);
    expect(entryBlock({ ...base, settings: { ...s, enabled: false }, account: acc })).toMatch(/switched off/);

    // Three losses in a row today pause the strategy; a win ends the run.
    const losses = [1, 2, 3].map((i) => trade({ id: `l${i}`, netPnl: -100, exitAt: `${D}T0${4 + i}:00:00.000Z` }));
    expect(lossStreaks(losses, D).get('S')).toBe(3);
    expect(lossStreaks([...losses, trade({ id: 'w', netPnl: 50, exitAt: `${D}T09:00:00.000Z` })], D).get('S')).toBeUndefined();
    expect(copilotAccount({ ...s, startedAt: null }, losses, NOW).paused).toEqual([{ strategyId: 'S', losses: 3 }]);
    // −3% of the day's starting capital locks the day.
    expect(copilotAccount({ ...s, startedAt: null }, [trade({ netPnl: -15_000 })], NOW)).toMatchObject({ dayLossLimit: 15_000, dayLocked: true });
  });

  it('settings: saved ones get new fields’ defaults; the page’s input is checked', () => {
    expect(normalizeCopilotSettings({ startingCapital: 1_000_000, rules: { riskPerTradePct: 2 } as CopilotSettings['rules'] })).toMatchObject({ startingCapital: 1_000_000, rules: { riskPerTradePct: 2, maxOpenTrades: 3 }, productKinds: ['INDEX', 'STOCK', 'COMMODITY'] });
    const ok = { enabled: true, startingCapital: 500_000, strategyIds: [], productKinds: ['INDEX'], rules: COPILOT_DEFAULTS.rules };
    expect(copilotSettingsSchema.safeParse(ok).success).toBe(true);
    expect(copilotSettingsSchema.safeParse({ ...ok, rules: { ...ok.rules, riskPerTradePct: 0 } }).success).toBe(false);
    expect(copilotSettingsSchema.safeParse({ ...ok, rules: { ...ok.rules, noEntryAfterNse: '25:00' } }).success).toBe(false);
    expect(copilotSettingsSchema.safeParse({ ...ok, productKinds: [] }).success).toBe(false);
  });
});

describe('co-pilot — end to end through the scanner', () => {
  const niftySpot = spot('NSE:NIFTY', 'NIFTY 50');
  const niftyFut = { ...fut('NSE:NIFTY', '2026-10-27'), lotSize: 75 };
  const niftyOpts = ladder('NSE:NIFTY', '2026-10-13', 24_800, 25_200, 50).map((o) => ({ ...o, lotSize: 75 }));
  const atmCe = niftyOpts.find((o) => o.kind === 'CE' && o.strike === 25_000)!;
  const S: StrategyDefinition = {
    ...strategy(
      [
        { id: 'A', kind: 'FUT' },
        { id: 'B', kind: 'CE', strikeOffset: 0 },
      ],
      and(cond(ind(legSeries('A'), 'RSI', { period: 14 }), 'GT', ind(legSeries('B'), 'RSI', { period: 14 })), cond(ind(legSeries('B'), 'RSI', { period: 14 }), 'CROSSED_ABOVE', num(60))),
    ),
    name: 'Future leads the call',
  };

  function setup() {
    const clock = { now: NOW };
    const store = new MemoryV2Store(() => clock.now);
    const provider = new FixtureV2Provider([niftySpot, niftyFut, ...niftyOpts]);
    const nse15 = timesEndingAt(ist(D, '10:45'), 15, 65, NSE_SESSION);
    provider.set(niftySpot, '15m', candlesAt(nse15, Array.from({ length: 65 }, (_, i) => 25_000 + i * 0.1)));
    provider.set(niftyFut, '15m', candlesAt(nse15, Array.from({ length: 65 }, (_, i) => 25_100 + i * 0.5)));
    provider.set(atmCe, '15m', candlesAt(nse15, momentumCloses(14), { spread: 0.5 }));
    provider.ltp.set(niftySpot.token, 25_010);
    provider.ltp.set(atmCe.token, 100);
    const channels = new RecordingChannels();
    const copilot = new MemoryCopilotStore();
    const svc = new V2Service({ store, provider, products: new ProductService(store, provider), channels, clock: () => clock.now, copilot });
    const pilot = new CopilotService({ store: copilot, v2: store, provider, clock: () => clock.now });
    return { clock, store, provider, channels, svc, copilot, pilot };
  }

  let env: ReturnType<typeof setup>;
  beforeEach(async () => {
    env = setup();
    await env.svc.syncProducts();
  });

  async function connect(opts: { manage?: boolean; plan?: (p: PaperPlan) => PaperPlan; rules?: Partial<CopilotSettings['rules']> } = {}) {
    env.clock.now = ist(D, '09:30');
    const s = await env.svc.createStrategy(S);
    const [c] = await env.svc.createConnections(s.id, ['NSE:NIFTY'], config());
    await env.svc.enableConnection(c!.id);
    if (opts.plan) await env.svc.savePaperPlan(s.id, opts.plan(await env.svc.paperPlan(s.id)));
    const { settings } = await env.pilot.state();
    await env.pilot.saveSettings({ ...settings, strategyIds: opts.manage === false ? [] : [s.id], rules: { ...settings.rules, ...opts.rules } });
    env.clock.now = NOW;
    return { s, c: c! };
  }

  it('trades a managed strategy’s alert in its own account, sized by risk — the paper trade stays separate', async () => {
    const { s } = await connect();
    const { run } = await env.svc.scan();
    expect(run.errors).toEqual([]);
    // Paper: the plan's 1 lot. Co-pilot: 1% of ₹5,00,000 ÷ (₹100.50 − ₹90.45) × 75 → 6 lots.
    expect(env.store.data.paperTrades).toHaveLength(1);
    const st = await env.pilot.state();
    expect(st.open).toHaveLength(1);
    expect(st.open[0]).toMatchObject({ strategyId: s.id, side: 'BUY', lots: 6, quantity: 450, entryPrice: 100.5, stopPrice: 90.45, targetPrice: 120.6, riskPerUnit: 10.05, riskAmount: 4522.5, capitalUsed: 45_225 });
    expect(st.account).toMatchObject({ openTrades: 1, moneyInTrades: 45_225 });
    const text = env.channels.sent[0]!.message.text;
    expect(text).toContain('📄 Paper: BUY 1 lot (75)');
    expect(text).toContain('🧭 Co-pilot: BUY 6 lots (450) NIFTY2026101325000CE @ ₹100.5 · target ₹120.6 · stop ₹90.45 · 1% risk = ₹5,000');
    expect(st.events.map((e) => e.kind)).toEqual(['OPEN', 'INFO']);

    // The target closes it at the next scan (net of charges), in R of its risk.
    env.clock.now = NOW + 5 * 60_000;
    env.provider.ltp.set(atmCe.token, 121);
    const next = await env.svc.scan();
    expect(next.run.notes.join(' ')).toMatch(/Co-pilot: closed 1 trade/);
    const after = await env.pilot.state();
    const charges = roundTripCharges(atmCe, 450, 100.5, 120.6);
    const net = Math.round((20.1 * 450 - charges) * 100) / 100;
    expect(after.closed[0]).toMatchObject({ status: 'CLOSED', exitReason: 'TARGET', exitPrice: 120.6, netPnl: net });
    expect(after.account).toMatchObject({ capital: 500_000 + net, openTrades: 0, wins: 1, avgR: Math.round((net / 4522.5) * 100) / 100 });
    expect(after.events[0]).toMatchObject({ kind: 'CLOSE', text: expect.stringMatching(/target hit · P&L \+₹[\d,.]+ \(1\.\d+R\)/) });
  });

  it('ignores strategies it doesn’t manage', async () => {
    await connect({ manage: false });
    await env.svc.scan();
    expect(env.store.data.paperTrades).toHaveLength(1);
    expect((await env.pilot.state()).open).toEqual([]);
    expect(env.channels.sent[0]!.message.text).not.toMatch(/Co-pilot/);
  });

  it('no stop-loss, or after the entry cut-off: no trade, and says why', async () => {
    await connect({ plan: (p) => ({ ...p, stopPct: null }) });
    await env.svc.scan();
    const st = await env.pilot.state();
    expect(st.open).toEqual([]);
    expect(st.events[0]).toMatchObject({ kind: 'SKIP', text: expect.stringMatching(/no stop-loss/) });
    expect(env.channels.sent[0]!.message.text).toMatch(/🧭 Co-pilot: no trade — no stop-loss/);

    env = setup();
    await env.svc.syncProducts();
    await connect({ rules: { noEntryAfterNse: '10:30' } });
    await env.svc.scan();
    expect((await env.pilot.state()).events[0]).toMatchObject({ kind: 'SKIP', text: expect.stringMatching(/no new entries after 10:30/) });
  });

  it('closes by hand; starts over only with nothing open', async () => {
    await connect();
    await env.svc.scan();
    const [open] = (await env.pilot.state()).open;
    await expect(env.pilot.startOver()).rejects.toMatchObject({ status: 409 });
    env.provider.ltp.set(atmCe.token, 95);
    expect(await env.pilot.close(open!.id)).toMatchObject({ exitReason: 'MANUAL', exitPrice: 94.5, lots: 6 });
    await expect(env.pilot.close(open!.id)).rejects.toMatchObject({ status: 404 });
    expect((await env.pilot.state()).account.capital).toBeLessThan(500_000);
    const fresh = await env.pilot.startOver();
    expect(fresh.closed).toEqual([]);
    expect(fresh.account.capital).toBe(500_000);
    expect(fresh.events[0]!.text).toMatch(/Started over \(1 trade deleted\)/);
  });

  it('keeps only strategies that exist', async () => {
    const { s } = await connect();
    const st = await env.pilot.saveSettings({ ...(await env.pilot.state()).settings, strategyIds: [s.id, 'gone', s.id] });
    expect(st.settings.strategyIds).toEqual([s.id]);
  });
});

describe('co-pilot page — hide figures', () => {
  it('stars every ₹ amount, price and quantity; % and R stay; shown again when switched back', async () => {
    const { inr, maskText, qty, setFiguresHidden, signedInr } = await import('../../src/client/v2/copilot/hide');
    setFiguresHidden(true);
    expect(inr(502_000, 0)).toBe('₹****');
    expect(signedInr(-1200)).toBe('−₹****');
    expect(signedInr(1200)).toBe('+₹****');
    expect(qty(450)).toBe('****');
    expect(maskText('Future leads the call: BUY 6 lots (450) NIFTY2026101325000CE @ ₹100.5 · 1% risk = ₹5,000 ÷ ₹753.75 a lot → 6 lots · risks ₹4,522.5 (1.2R)')).toBe(
      'Future leads the call: BUY 6 lots (****) NIFTY2026101325000CE @ ₹**** · 1% risk = ₹**** ÷ ₹**** a lot → 6 lots · risks ₹**** (1.2R)',
    );
    setFiguresHidden(false);
    expect(inr(502_000, 0)).toBe('₹5,02,000');
    expect(maskText('@ ₹100.5')).toBe('@ ₹100.5');
  });
});
