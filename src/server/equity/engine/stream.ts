/**
 * Indicators one candle at a time, with copyable state — for values on a LONGER timeframe than the check, read on
 * the candle still forming (the trader's choice, 2026-12-06, "like Chartink"): a weekly RSI on a daily check is the
 * RSI over the completed weeks plus one step with this week so far. The engine commits each completed week / month
 * into a pipeline, and for every check copies it and pushes the week- / month-to-date candle.
 *
 * Every step mirrors indicators.ts operation for operation (same order of additions, same seeding, same na
 * handling), so a committed pipeline gives exactly the column functions' numbers — tests compare the two candle by
 * candle for every indicator, output and moving average.
 */
import type { EqOperand, PriceField } from '@/shared/equity';
import { EQ_INDICATOR } from '@/shared/equity';
import { RsiCalculator } from '../../services/indicator/rsi';
import { Ema, Rma } from '../../services/indicator/types';

export interface Candle {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A pipeline: push the next candle, get the value (NaN = none yet); `clone` copies its whole state. */
export interface CandleStep {
  push(c: Candle): number;
  clone(): CandleStep;
}

interface ValueStep {
  push(x: number): number;
  clone(): ValueStep;
}

/** A deep copy of plain state: numbers, arrays and the indicator classes (their fields are numbers and arrays). */
function copy<T>(x: T): T {
  if (Array.isArray(x)) return x.slice() as T;
  if (x === null || typeof x !== 'object') return x;
  const out = Object.create(Object.getPrototypeOf(x)) as Record<string, unknown>;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) out[k] = copy(v);
  return out as T;
}

const num = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? NaN : v);

/** TradingView skips na values in a source series (indicators.ts definedOnly): a na passes through as na, state untouched. */
function dense(inner: ValueStep): ValueStep {
  return {
    push: (x) => (Number.isFinite(x) ? inner.push(x) : NaN),
    clone: () => dense(inner.clone()),
  };
}

/** A step over a class instance and its push method. */
function wrap<T extends object>(acc: T, push: (acc: T, x: number) => number | undefined): ValueStep {
  return { push: (x) => num(push(acc, x)), clone: () => wrap(copy(acc), push) };
}

function smaStep(n: number, s = { buf: [] as number[], sum: 0, i: 0 }): ValueStep {
  return {
    push(x) {
      // indicators.ts sma: sum += x[i]; if (i >= n) sum -= x[i - n]; value once i + 1 >= n.
      s.sum += x;
      s.buf.push(x);
      if (s.i >= n) s.sum -= s.buf.shift()!;
      const out = s.i + 1 >= n ? s.sum / n : NaN;
      s.i++;
      return out;
    },
    clone: () => smaStep(n, copy(s)),
  };
}

function wmaStep(n: number, s = { buf: [] as number[] }): ValueStep {
  const norm = (n * (n + 1)) / 2;
  return {
    push(x) {
      s.buf.push(x);
      if (s.buf.length > n) s.buf.shift();
      if (s.buf.length < n) return NaN;
      let sum = 0;
      for (let j = 0; j < n; j++) sum += (n - j) * s.buf[n - 1 - j]!;
      return sum / norm;
    },
    clone: () => wmaStep(n, copy(s)),
  };
}

const emaStep = (n: number) => wrap(new Ema(n), (a, x) => a.push(x));
const rmaStep = (n: number) => wrap(new Rma(n), (a, x) => a.push(x));
const rsiStep = (n: number) => wrap(new RsiCalculator(n), (a, x) => a.update(x));

function maStep(type: 'SMA' | 'EMA' | 'WMA', n: number): ValueStep {
  return dense(type === 'EMA' ? emaStep(n) : type === 'WMA' ? wmaStep(n) : smaStep(n));
}

function macdStep(fast: number, slow: number, signal: number, output: string, s = { f: new Ema(fast), sl: new Ema(slow), g: new Ema(signal) }): ValueStep {
  return {
    push(x) {
      const a = s.f.push(x);
      const b = s.sl.push(x);
      if (a === undefined || b === undefined) return NaN;
      const line = a - b;
      const v = s.g.push(line);
      if (output === 'line') return line;
      if (v === undefined) return NaN;
      return output === 'signal' ? v : line - v;
    },
    clone: () => macdStep(fast, slow, signal, output, copy(s)),
  };
}

function bollingerStep(n: number, k: number, output: string, s = { buf: [] as number[] }): ValueStep {
  return {
    push(x) {
      s.buf.push(x);
      if (s.buf.length > n) s.buf.shift();
      if (s.buf.length < n) return NaN;
      let mean = 0;
      for (let j = 0; j < n; j++) mean += s.buf[j]!;
      mean /= n;
      let v = 0;
      for (let j = 0; j < n; j++) {
        const dev = s.buf[j]! - mean;
        if (Math.abs(dev) > 1e-10) v += dev * dev;
      }
      const std = Math.sqrt(v / n);
      const upper = mean + k * std;
      const lower = mean - k * std;
      switch (output) {
        case 'upper':
          return upper;
        case 'lower':
          return lower;
        case 'percentB':
          return upper !== lower ? (x - lower) / (upper - lower) : NaN;
        case 'bandwidth':
          return mean !== 0 ? ((upper - lower) / mean) * 100 : NaN;
        default:
          return mean;
      }
    },
    clone: () => bollingerStep(n, k, output, copy(s)),
  };
}

/** Highest / lowest of the PREVIOUS n values, the current one excluded (indicators.ts extreme). */
function extremeStep(n: number, kind: 'max' | 'min', s = { buf: [] as number[] }): ValueStep {
  return {
    push(x) {
      let out = NaN;
      if (s.buf.length === n) {
        let v = kind === 'max' ? -Infinity : Infinity;
        for (const y of s.buf) v = kind === 'max' ? Math.max(v, y) : Math.min(v, y);
        out = v;
      }
      s.buf.push(x);
      if (s.buf.length > n) s.buf.shift();
      return out;
    },
    clone: () => extremeStep(n, kind, copy(s)),
  };
}

function rocStep(n: number, s = { buf: [] as number[] }): ValueStep {
  return {
    push(x) {
      s.buf.push(x);
      if (s.buf.length > n + 1) s.buf.shift();
      if (s.buf.length < n + 1) return NaN;
      const past = s.buf[0]!;
      return past !== 0 ? (100 * (x - past)) / past : NaN;
    },
    clone: () => rocStep(n, copy(s)),
  };
}

/** True range then its Wilder average (indicators.ts trueRange + atr). */
function atrStep(n: number, s = { prevClose: NaN, i: 0, rma: new Rma(n) }): CandleStep {
  return {
    push(c) {
      const hl = c.high - c.low;
      const tr = s.i === 0 ? hl : Math.max(hl, Math.abs(c.high - s.prevClose), Math.abs(c.low - s.prevClose));
      s.prevClose = c.close;
      s.i++;
      return num(s.rma.push(tr));
    },
    clone: () => atrStep(n, copy(s)),
  };
}

function supertrendStep(
  n: number,
  mult: number,
  output: string,
  s = { atr: atrStep(n), finalUpper: undefined as number | undefined, finalLower: undefined as number | undefined, st: undefined as number | undefined, dir: 1, prevClose: NaN, i: 0 },
): CandleStep {
  return {
    push(c) {
      const a = s.atr.push(c);
      const pc = s.i > 0 ? s.prevClose : c.close;
      s.prevClose = c.close;
      s.i++;
      if (!Number.isFinite(a)) return NaN;
      const hl2 = (c.high + c.low) / 2;
      const basicUpper = hl2 + mult * a;
      const basicLower = hl2 - mult * a;
      const prevUpper = s.finalUpper ?? basicUpper;
      const prevLower = s.finalLower ?? basicLower;
      const fu = basicUpper < prevUpper || pc > prevUpper ? basicUpper : prevUpper;
      const fl = basicLower > prevLower || pc < prevLower ? basicLower : prevLower;
      if (s.st === undefined) {
        s.st = fu;
        s.dir = -1;
      } else if (s.st === prevUpper) {
        s.dir = c.close <= fu ? -1 : 1;
        s.st = s.dir === -1 ? fu : fl;
      } else {
        s.dir = c.close >= fl ? 1 : -1;
        s.st = s.dir === 1 ? fl : fu;
      }
      s.finalUpper = fu;
      s.finalLower = fl;
      return output === 'direction' ? s.dir : s.st;
    },
    clone: () => {
      const { atr, ...rest } = s;
      return supertrendStep(n, mult, output, { ...copy(rest), atr: atr.clone() });
    },
  };
}

/** Wilder's +DI / −DI and ADX (indicators.ts dmi). */
function dmiStep(
  n: number,
  smoothing: number,
  output: 'plus' | 'minus' | 'adx',
  s = { prev: null as Candle | null, tr: new Rma(n), p: new Rma(n), m: new Rma(n), ax: new Rma(smoothing), pdi: NaN, mdi: NaN },
): CandleStep {
  return {
    push(c) {
      const prev = s.prev;
      s.prev = { ...c };
      if (!prev) return NaN;
      const up = c.high - prev.high;
      const down = prev.low - c.low;
      const t = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
      const a = s.tr.push(t);
      const pv = s.p.push(up > down && up > 0 ? up : 0);
      const mv = s.m.push(down > up && down > 0 ? down : 0);
      if (a === undefined || pv === undefined || mv === undefined) return NaN;
      if (a !== 0) {
        s.pdi = (100 * pv) / a;
        s.mdi = (100 * mv) / a;
      }
      if (!Number.isFinite(s.pdi)) return NaN;
      const sum = s.pdi + s.mdi;
      const v = s.ax.push((100 * Math.abs(s.pdi - s.mdi)) / (sum === 0 ? 1 : sum));
      return output === 'plus' ? s.pdi : output === 'minus' ? s.mdi : num(v);
    },
    clone: () => dmiStep(n, smoothing, output, copy(s)),
  };
}

const fieldOf = (c: Candle, f: PriceField) => c[f];

/** A value step fed from one field of each candle. */
function onField(f: PriceField, inner: ValueStep): CandleStep {
  return { push: (c) => inner.push(fieldOf(c, f)), clone: () => onField(f, inner.clone()) };
}

/** A candle step followed by value steps (the indicator's own moving average, then the multiplier). */
function then(head: CandleStep, tail: ValueStep | null, mult: number): CandleStep {
  return {
    push(c) {
      let v = head.push(c);
      if (tail) v = tail.push(v);
      return mult === 1 ? v : v * mult;
    },
    clone: () => then(head.clone(), tail ? tail.clone() : null, mult),
  };
}

/** The pipeline of a price / indicator operand — the same value per candle as indicators.ts operandColumn. */
export function operandStream(o: Exclude<EqOperand, { kind: 'NUMBER' }>): CandleStep {
  if (o.kind === 'PRICE') {
    const f = o.field;
    const step: CandleStep = { push: (c) => fieldOf(c, f), clone: () => step };
    return step;
  }
  const spec = EQ_INDICATOR[o.indicator];
  const p = (name: string) => o.params[name] ?? spec.params.find((x) => x.name === name)!.default;
  const src = o.source ?? spec.defaultSource ?? 'close';
  const out = o.output ?? spec.outputs?.[0]?.value ?? '';
  let head: CandleStep;
  switch (o.indicator) {
    case 'SMA':
      head = onField(src, dense(smaStep(p('period'))));
      break;
    case 'EMA':
      head = onField(src, dense(emaStep(p('period'))));
      break;
    case 'WMA':
      head = onField(src, dense(wmaStep(p('period'))));
      break;
    case 'RSI':
      head = onField(src, dense(rsiStep(p('period'))));
      break;
    case 'MACD':
      head = onField(src, macdStep(p('fast'), p('slow'), p('signal'), out || 'line'));
      break;
    case 'BB':
      head = onField(src, bollingerStep(p('period'), p('stdDev'), out || 'mid'));
      break;
    case 'ATR':
      head = atrStep(p('period'));
      break;
    case 'SUPERTREND':
      head = supertrendStep(p('period'), p('multiplier'), out || 'value');
      break;
    case 'ADX':
      head = dmiStep(p('period'), p('smoothing'), 'adx');
      break;
    case 'DMI':
      head = dmiStep(p('period'), 14, out === 'minus' ? 'minus' : 'plus');
      break;
    case 'HIGHEST':
      head = onField(src, extremeStep(p('period'), 'max'));
      break;
    case 'LOWEST':
      head = onField(src, extremeStep(p('period'), 'min'));
      break;
    case 'ROC':
      head = onField(src, rocStep(p('period')));
      break;
  }
  return then(head, o.ma ? maStep(o.ma.type, o.ma.period) : null, o.multiplier !== undefined && o.multiplier !== 1 ? o.multiplier : 1);
}
