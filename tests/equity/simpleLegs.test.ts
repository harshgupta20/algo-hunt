/**
 * The Equity builder's simple view (one line per leg): what a line can show, how an edit moves the other side, the
 * AND / OR in each gap — and a seeded random walk of edits that must keep every step a valid strategy.
 */
import { describe, expect, it } from 'vitest';
import type { EqCondition, EqGroup, EqNode, EqOperand, EqOperator } from '../../src/shared/equity';
import { EQ_OPERATORS, EQ_TEMPLATES, all, any, cond, defaultDefinition, eqGroupSchema, ind, num, operandUnit, price, validateDefinition } from '../../src/shared/equity';
import {
  EQ_PICKS,
  copyLeg,
  defaultRight,
  fromLegs,
  legsText,
  operandOf,
  pickOf,
  removeLeg,
  simpleIssue,
  toLegs,
  withLeft,
  withRight,
  withRightKind,
  type EqPick,
  type Join,
  type SeriesOperand,
  type SimpleLegs,
} from '../../src/client/equity/strategies/simpleLegs';

const RSI14 = ind('RSI', { period: 14 }) as SeriesOperand;
const RSI_MA9 = ind('RSI', { period: 14 }, { ma: { type: 'SMA', period: 9 } }) as SeriesOperand;

describe('a line’s values', () => {
  it('every dropdown entry builds a value that reads back as itself', () => {
    for (const p of EQ_PICKS) expect(pickOf(operandOf(p.value))).toBe(p.value);
  });
  it('RSI-based MA / EMA keep the RSI length; the MA length starts at 9 (the trader’s templates)', () => {
    expect(operandOf('RSI_MA', ind('RSI', { period: 21 }))).toEqual({ kind: 'INDICATOR', indicator: 'RSI', params: { period: 21 }, ma: { type: 'SMA', period: 9 } });
    expect(operandOf('RSI_EMA', RSI_MA9)).toMatchObject({ ma: { type: 'EMA', period: 9 } });
    expect(pickOf(ind('RSI', { period: 14 }, { ma: { type: 'WMA', period: 9 } }))).toBeNull();
    expect(pickOf(ind('ATR', { period: 14 }, { ma: { type: 'SMA', period: 5 } }))).toBeNull();
    expect(pickOf({ ...(RSI14 as object), barsAgo: 1 } as EqOperand)).toBeNull();
  });
  it('the usual partner: RSI ↔ its MA, SMA(50) → SMA(100), Close → SMA(20), Volume → SMA of volume, a band → Close', () => {
    expect(defaultRight(RSI14)).toEqual(RSI_MA9);
    expect(defaultRight(RSI_MA9)).toEqual(RSI14);
    expect(defaultRight(ind('SMA', { period: 50 }) as SeriesOperand)).toEqual({ kind: 'INDICATOR', indicator: 'SMA', params: { period: 100 } });
    expect(defaultRight(price('close') as SeriesOperand)).toMatchObject({ indicator: 'SMA', params: { period: 20 } });
    expect(defaultRight(price('volume') as SeriesOperand)).toMatchObject({ indicator: 'SMA', source: 'volume' });
    expect(defaultRight(ind('BB', { period: 20, stdDev: 2 }) as SeriesOperand)).toEqual({ kind: 'PRICE', field: 'close' });
  });
});

describe('editing a leg', () => {
  const c = (left: EqOperand, right: EqOperand, op: EqOperator = 'GT') => cond('c', left, op, right);
  it('another reading starts at its usual level; new settings keep the typed number', () => {
    expect(withLeft(c(RSI14, num(70)), operandOf('ADX')).right).toEqual(num(25));
    expect(withLeft(c(RSI14, num(70)), ind('RSI', { period: 21 }) as SeriesOperand).right).toEqual(num(70));
  });
  it('a reading ⇄ a price takes a partner it can be compared with (or a number)', () => {
    const r = withLeft(c(price('close'), ind('SMA', { period: 200 })), RSI14);
    expect(r.right).toEqual(RSI_MA9);
    expect(withLeft(r, price('close') as SeriesOperand).right).toMatchObject({ indicator: 'SMA' });
    expect(withLeft(c(price('close'), ind('SMA', { period: 200 })), operandOf('ATR')).right).toEqual(num(0));
  });
  it('Volume compared with an average: the average is of the volume — and of the close again for a price', () => {
    const v = withRightKind(c(price('volume'), num(0)), 'INDICATOR');
    expect(v.right).toMatchObject({ indicator: 'SMA', source: 'volume' });
    expect(operandUnit(v.right)).toBe('volume');
    expect(withRight(v, operandOf('EMA', v.right)).right).toMatchObject({ indicator: 'EMA', source: 'volume' });
    const back = withLeft(v, price('close') as SeriesOperand);
    expect((back.right as { source?: string }).source).toBeUndefined();
  });
});

describe('what opens in Advanced', () => {
  it('the templates open in Simple — entries and exits — except Volume breakout (2 × SMA of volume, Highest of the close)', () => {
    for (const t of EQ_TEMPLATES) {
      if (t.key === 'volume-breakout') {
        expect(simpleIssue(t.definition.entry.when)).toMatch(/Leg 1 uses an indicator computed on another field/);
        continue;
      }
      expect(simpleIssue(t.definition.entry.when), t.label).toBeNull();
      if (t.definition.exit.when) expect(simpleIssue(t.definition.exit.when), t.label).toBeNull();
    }
    expect(EQ_TEMPLATES.filter((t) => t.group === 'Trader')).toHaveLength(3);
    expect(simpleIssue(defaultDefinition().entry.when)).toBeNull();
  });
  it('a value candles back, a multiplier, another source, a nested group, a number as the value', () => {
    const g = (x: EqNode): EqGroup => all('g', cond('a', RSI14, 'GT', num(60)), x);
    expect(simpleIssue(g(cond('b', { ...(price('close') as object), barsAgo: 1 } as EqOperand, 'GT', price('close'))))).toBe('Leg 2 uses a value some candles back');
    expect(simpleIssue(g(cond('b', price('volume'), 'GT', ind('SMA', { period: 20 }, { source: 'volume', multiplier: 2 }))))).toMatch(/Leg 2 uses a multiplier/);
    expect(simpleIssue(g(cond('b', price('close'), 'GT', ind('SMA', { period: 20 }, { source: 'high' }))))).toMatch(/computed on another field/);
    expect(simpleIssue(g(cond('b', price('volume'), 'GT', ind('SMA', { period: 20 }, { source: 'volume' }))))).toBeNull(); // the volume's own average
    expect(simpleIssue(g(any('n', cond('x', RSI14, 'GT', num(60)))))).toBe('Leg 2 uses a group inside the conditions');
    expect(simpleIssue(g(cond('b', num(1), 'LT', RSI14)))).toBe('Leg 2 uses a number as the value');
  });
});

describe('the AND / OR between legs', () => {
  const [l1, l2, l3, l4] = [1, 2, 3, 4].map((i) => cond(`l${i}`, RSI14, 'GT', num(60)));
  const root: EqGroup = { type: 'AND', id: 'entry', children: [l1!] };
  it('Leg 1 AND Leg 2 OR Leg 3 AND Leg 4 = an OR of two AND blocks, and back — with each leg’s place for its checks', () => {
    const g = fromLegs({ legs: [l1!, l2!, l3!, l4!], joins: ['AND', 'OR', 'AND'], mode: 'AND' }, root);
    expect(g).toMatchObject({
      type: 'OR',
      id: 'entry',
      children: [
        { type: 'AND', children: [l1, l2] },
        { type: 'AND', children: [l3, l4] },
      ],
    });
    expect(eqGroupSchema.safeParse(g).success).toBe(true);
    expect(toLegs(g)).toMatchObject({ joins: ['AND', 'OR', 'AND'], mode: 'OR', paths: ['0.0', '0.1', '1.0', '1.1'] });
    expect(legsText(toLegs(g))).toBe('(Leg 1 AND Leg 2) OR (Leg 3 AND Leg 4)');
    expect(simpleIssue(g)).toBeNull();
    const f = fromLegs({ legs: [l1!, l2!, l3!], joins: ['OR', 'AND'], mode: 'AND' }, g);
    expect(toLegs(f).paths).toEqual(['0', '1.0', '1.1']);
    expect(fromLegs({ legs: [l1!, l2!], joins: ['AND'], mode: 'OR' }, g)).toMatchObject({ type: 'AND', children: [l1, l2] });
  });
  it('copy lands right below in the same block; remove keeps the other blocks', () => {
    const m: SimpleLegs = { legs: [l1!, l2!, l3!], joins: ['AND', 'OR'], mode: 'OR', paths: [] };
    expect(copyLeg(m, 1, 'x')).toMatchObject({ joins: ['AND', 'AND', 'OR'] });
    expect(copyLeg(m, 2, 'x')).toMatchObject({ joins: ['AND', 'OR', 'OR'] });
    expect(removeLeg(m, 1)).toMatchObject({ legs: [l1, l3], joins: ['OR'] });
    expect(removeLeg(m, 2)).toMatchObject({ legs: [l1, l2], joins: ['AND'] });
  });
  it('a validation check lands on its leg (paths through the blocks)', () => {
    const bad = cond('bad', RSI14, 'GT', ind('SMA', { period: 20 })); // an oscillator vs a price
    const d = { ...defaultDefinition(), entry: { when: fromLegs({ legs: [l1!, l2!, bad], joins: ['AND', 'OR'], mode: 'AND' }, root), trigger: 'WHEN_TRUE' as const } };
    const m = toLegs(d.entry.when);
    const issue = validateDefinition(d).find((i) => /compares/.test(i.message))!;
    expect(issue.path).toBe(`entry.${m.paths[2]}`);
  });
});

// ---- random edits ---------------------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 2 ** 32);
}

describe('random walk of simple edits', () => {
  it('every step is a valid group the simple view can show, and the joins read back as set', () => {
    const picks = EQ_PICKS.map((p) => p.value);
    for (let seed = 1; seed <= 30; seed++) {
      const r = rng(seed);
      const pickAny = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
      let g: EqGroup = defaultDefinition().entry.when;
      for (let step = 0; step < 120; step++) {
        const m = toLegs(g);
        const n = m.legs.length;
        const i = Math.floor(r() * Math.max(1, n));
        const c = m.legs[i] as EqCondition | undefined;
        const action = n === 0 ? 0 : Math.floor(r() * 9);
        if ((action === 0 || action === 7) && n >= 6) continue;
        let want: SimpleLegs | null = null;
        const setRow = (next: EqCondition) => (want = { ...m, legs: m.legs.map((x, j) => (j === i ? next : x)) });
        switch (action) {
          case 0:
            want = { ...m, legs: [...m.legs, cond(`n${seed}-${step}`, RSI14, 'CROSSES_ABOVE', num(60))], joins: n ? [...m.joins, m.joins[m.joins.length - 1] ?? m.mode] : [] };
            break;
          case 1:
            if (n > 1) want = removeLeg(m, i);
            break;
          case 2:
            setRow(withLeft(c!, operandOf(pickAny(picks) as EqPick, c!.left)));
            break;
          case 3:
            setRow({ ...c!, op: pickAny(EQ_OPERATORS).value });
            break;
          case 4:
            setRow(withRightKind(c!, r() < 0.5 ? 'NUMBER' : 'INDICATOR'));
            break;
          case 5:
            if (c!.right.kind !== 'NUMBER') setRow(withRight(c!, operandOf(pickAny(picks) as EqPick, c!.right)));
            break;
          case 6: {
            const j: Join = r() < 0.5 ? 'AND' : 'OR';
            want = { ...m, joins: m.joins.map(() => j), mode: j };
            break;
          }
          case 7:
            want = copyLeg(m, i, `c${seed}-${step}`);
            break;
          case 8:
            if (n > 1) {
              const k = Math.floor(r() * (n - 1));
              want = { ...m, joins: m.joins.map((x, q) => (q === k ? (x === 'AND' ? 'OR' : 'AND') : x)) };
            }
            break;
        }
        if (!want) continue;
        const w: SimpleLegs = want;
        g = fromLegs(w, g);
        expect(eqGroupSchema.safeParse(g).success).toBe(true);
        expect(simpleIssue(g)).toBeNull();
        const now = toLegs(g);
        expect(now.legs.map((l) => l.id)).toEqual(w.legs.map((l) => l.id));
        expect(now.joins).toEqual(w.joins);
        // Only the trader's own pick of the compared indicator can leave values that can't be compared.
        const d = { ...defaultDefinition(), name: 'walk', entry: { when: g, trigger: 'WHEN_TRUE' as const } };
        const errors = validateDefinition(d).filter((x) => x.severity === 'error' && !/compares/.test(x.message) && !/put the number on the right/.test(x.message));
        expect(errors, JSON.stringify(errors)).toEqual([]);
        if (action === 2) {
          const row = now.legs[i]!;
          const [lu, ru] = [operandUnit(row.left), operandUnit(row.right)];
          expect(ru === null || ru === lu).toBe(true);
        }
      }
    }
  }, 60_000);
});
