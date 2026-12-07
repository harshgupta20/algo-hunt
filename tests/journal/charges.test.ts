/**
 * Charges per row, as a contract note has them: statutory ones the same at every broker, brokerage and DP the
 * account's broker's; same-day buys and sells netted (intraday); IPO allotments free; buybacks STT + their DP only.
 */
import { describe, expect, it } from 'vitest';
import { brokerPreset, brokerageOf, chargesOf, JR_BROKERS, netOf, ratesOf, sumCharges, type JrSettings } from '../../src/shared/journal';

const settings = (charges?: JrSettings['accounts'][number]['charges']): Pick<JrSettings, 'accounts' | 'strategies' | 'tags'> => ({
  accounts: [
    { id: 'g', name: 'Groww', broker: 'Groww', capital: null, aliases: ['Lata'], archived: false, charges },
    { id: 'z', name: 'Zerodha', broker: 'zerodha kite', capital: null, aliases: [], archived: false },
    { id: 'o', name: 'Other', broker: 'Some broker', capital: null, aliases: [], archived: false },
  ],
  strategies: [],
  tags: [],
});
let n = 0;
const row = (p: Partial<Parameters<typeof chargesOf>[0][number]>) => ({ id: `r${++n}`, date: '2026-08-10', account: 'Groww', action: 'BUY' as const, symbol: 'TCS', qty: 10, price: 1000, createdAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`, ...p });
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('charges', () => {
  it('brokers: written any way; an account’s own rates first; none known = statutory only', () => {
    expect(brokerPreset('Zerodha Kite')?.name).toBe('Zerodha');
    expect(brokerPreset('groww')?.name).toBe('Groww');
    expect(brokerPreset('Upstox')).toBeNull();
    expect(ratesOf({ broker: 'Groww', charges: null }).dp).toBe(16.5);
    expect(ratesOf({ broker: 'Groww', charges: { ...JR_BROKERS.Groww!, cdsl: 3.25 } }).cdsl).toBe(3.25);
    expect(ratesOf({ broker: 'Upstox', charges: null }).delivery.pct).toBe(0);
  });

  it('brokerage: % of the order, capped, with a floor', () => {
    const g = JR_BROKERS.Groww!.delivery;
    expect(brokerageOf(g, 10_000)).toBe(10); // 0.1 %
    expect(brokerageOf(g, 1_00_000)).toBe(20); // capped
    expect(brokerageOf(g, 395.8)).toBe(5); // floor
    expect(brokerageOf(JR_BROKERS.Zerodha!.delivery, 1_00_000)).toBe(0);
  });

  it('a delivery buy and a later sell (Groww, NSE)', () => {
    const buy = row({ qty: 100, price: 500 }); // ₹50,000
    const sell = row({ action: 'SELL', date: '2026-08-20', qty: 100, price: 550 }); // ₹55,000
    const c = chargesOf([buy, sell], settings());
    const b = c.get(buy.id)!;
    near(b.brokerage, 20);
    near(b.stt, 50);
    near(b.stamp, 7.5);
    near(b.exchange, 1.535);
    near(b.sebi, 0.05);
    expect(b.dp).toBe(0);
    near(b.gst, 0.18 * (20 + 1.535 + 0.05));
    const s = c.get(sell.id)!;
    near(s.stt, 55);
    expect(s.stamp).toBe(0);
    expect([s.dp, s.cdsl]).toEqual([16.5, 3.5]);
    near(s.gst, 0.18 * (20 + 55_000 * 0.0000307 + 0.055 + 16.5 + 3.5));
    near(sumCharges(c.values()).turnover, 105_000);
  });

  it('Zerodha: no delivery brokerage; DP ₹13 + GST = ₹15.34; BSE stocks at the BSE rate', () => {
    const sell = row({ account: 'Zerodha', action: 'SELL', symbol: 'TBZ.BSE', qty: 100, price: 500 });
    const c = chargesOf([sell], settings()).get(sell.id)!;
    expect(c.brokerage).toBe(0);
    near(c.exchange, 50_000 * 0.0000375);
    near(c.dp + c.cdsl + 0.18 * (c.dp + c.cdsl), 15.34);
  });

  it('same day: netted as intraday — 0.025 % STT on the sell only, 0.003 % stamp, no DP', () => {
    const buy = row({ qty: 25, price: 2000 });
    const sell = row({ action: 'SELL', qty: 25, price: 1900 });
    const c = chargesOf([buy, sell], settings());
    expect(c.get(buy.id)!.stt).toBe(0);
    near(c.get(buy.id)!.stamp, 50_000 * 0.00003);
    near(c.get(sell.id)!.stt, 47_500 * 0.00025);
    expect(c.get(sell.id)!.dp + c.get(sell.id)!.cdsl).toBe(0);
  });

  it('one DP charge per stock per day, however many sells', () => {
    const a = row({ action: 'SELL', qty: 25, price: 1600 });
    const b = row({ action: 'SELL', qty: 15, price: 1600 });
    const c = chargesOf([a, b], settings());
    expect(c.get(a.id)!.dp + c.get(b.id)!.dp).toBe(16.5);
    near(c.get(a.id)!.brokerage + c.get(b.id)!.brokerage, 40); // two orders: two brokerages
  });

  it('IPO allotment: nothing; buyback: STT and the buyback DP only', () => {
    const ipo = row({ via: 'IPO', qty: 78, price: 192 });
    const bb = row({ action: 'SELL', via: 'BUYBACK', qty: 69, price: 250 });
    const c = chargesOf([ipo, bb], settings());
    expect(c.get(ipo.id)!.total).toBe(0);
    const x = c.get(bb.id)!;
    near(x.stt, 17.25);
    expect([x.brokerage, x.exchange, x.dp, x.buybackDp]).toEqual([0, 0, 0, 13.5]);
    near(x.gst, 0.18 * 13.5);
    expect(x.turnover).toBe(0);
  });

  it('unlisted, switched off and stop-loss moves cost nothing; old account names count as the account', () => {
    const rows = [row({ listed: false }), row({ counted: false }), row({ action: 'MOVE', qty: 0, price: 0 })];
    expect(chargesOf(rows, settings()).size).toBe(0);
    const old = row({ account: 'lata', qty: 100, price: 500 });
    expect(chargesOf([old], settings()).get(old.id)!.brokerage).toBe(20);
  });

  it('an account’s own rates: e.g. CDSL ₹3.25', () => {
    const sell = row({ action: 'SELL' });
    expect(chargesOf([sell], settings({ ...JR_BROKERS.Groww!, cdsl: 3.25 })).get(sell.id)!.cdsl).toBe(3.25);
  });

  it('closed trades: gross → charges → net, with the money put in', () => {
    const buy = row({ qty: 100, price: 500 });
    const sell = row({ action: 'SELL', date: '2026-08-20', qty: 100, price: 550 });
    const c = chargesOf([buy, sell], settings());
    const n = netOf([{ pnl: 5000, entryValue: 50_000, orderIds: [buy.id, sell.id] }], c);
    const paid = c.get(buy.id)!.total + c.get(sell.id)!.total;
    expect(n.trades).toBe(1);
    expect(n.gross).toBe(5000);
    near(n.charges, paid);
    near(n.net, 5000 - paid);
    expect(n.putIn).toBe(50_000);
  });
});
