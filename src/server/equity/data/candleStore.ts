/**
 * Daily candles kept on this computer (data/equity-candles/<token>.bin), so a scan reads them instead of asking Kite
 * stock by stock — never in the database or git. One small binary file per stock:
 *
 *   header (32 bytes)  magic · version · flags · count · from · asOf · checked (days since 1970-01-01)
 *   volume             Float64 × count
 *   open/high/low/close Int32 paise × count each (Float64 when a price isn't a whole paisa)
 *   dates              Int32 day numbers × count
 *
 * from     the first date asked for (the candles cover from here, even when the stock listed later)
 * asOf     the candles are final up to this date
 * checked  the last finished session at which they were compared with Kite — they're trusted only for that session
 *          (Kite re-adjusts old prices after a split or bonus; candles.ts compares an overlap on every update).
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Bars } from '../engine/bars';
import { internDate } from '../engine/bars';

const MAGIC = 0x31514345; // "ECQ1"
const VERSION = 1;
const HEADER = 32;
const PAISE = 1;
const DAY_MS = 86_400_000;

export interface StoredCandles {
  from: string;
  asOf: string;
  checked: string;
  bars: Bars;
}

export type StoredInfo = Omit<StoredCandles, 'bars'> & { count: number };

const dayOf = (date: string) => Math.round(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS);
const DATES = new Map<number, string>();
/** The date of a day number — one shared string per date. */
export const dateOfDay = (day: number) => {
  let s = DATES.get(day);
  if (s === undefined) {
    s = internDate(new Date(day * DAY_MS).toISOString().slice(0, 10));
    DATES.set(day, s);
  }
  return s;
};

const wholePaise = (a: Float64Array) => a.every((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 && Math.abs(v) < 2e7);

export function encodeCandles(s: StoredCandles): Buffer {
  const b = s.bars;
  const n = b.length;
  const prices = [b.open, b.high, b.low, b.close];
  const paise = prices.every(wholePaise);
  const size = HEADER + 8 * n + (paise ? 16 : 32) * n + 4 * n;
  const buf = Buffer.alloc(size);
  buf.writeUInt32LE(MAGIC, 0);
  buf.writeUInt8(VERSION, 4);
  buf.writeUInt8(paise ? PAISE : 0, 5);
  buf.writeUInt32LE(n, 8);
  buf.writeInt32LE(dayOf(s.from), 12);
  buf.writeInt32LE(dayOf(s.asOf), 16);
  buf.writeInt32LE(dayOf(s.checked), 20);
  let off = HEADER;
  for (let i = 0; i < n; i++) buf.writeDoubleLE(b.volume[i]!, off + 8 * i);
  off += 8 * n;
  for (const a of prices) {
    for (let i = 0; i < n; i++) {
      if (paise) buf.writeInt32LE(Math.round(a[i]! * 100), off + 4 * i);
      else buf.writeDoubleLE(a[i]!, off + 8 * i);
    }
    off += (paise ? 4 : 8) * n;
  }
  for (let i = 0; i < n; i++) buf.writeInt32LE(dayOf(b.date[i]!), off + 4 * i);
  return buf;
}

function header(buf: Buffer): StoredInfo & { paise: boolean } {
  if (buf.length < HEADER || buf.readUInt32LE(0) !== MAGIC || buf.readUInt8(4) !== VERSION) throw new Error('not a candle file');
  return { paise: (buf.readUInt8(5) & PAISE) !== 0, count: buf.readUInt32LE(8), from: dateOfDay(buf.readInt32LE(12)), asOf: dateOfDay(buf.readInt32LE(16)), checked: dateOfDay(buf.readInt32LE(20)) };
}

export function decodeCandles(buf: Buffer): StoredCandles {
  const h = header(buf);
  const n = h.count;
  if (buf.length !== HEADER + 8 * n + (h.paise ? 16 : 32) * n + 4 * n) throw new Error('candle file is cut short');
  let off = HEADER;
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) volume[i] = buf.readDoubleLE(off + 8 * i);
  off += 8 * n;
  const read = () => {
    const a = new Float64Array(n);
    for (let i = 0; i < n; i++) a[i] = h.paise ? buf.readInt32LE(off + 4 * i) / 100 : buf.readDoubleLE(off + 8 * i);
    off += (h.paise ? 4 : 8) * n;
    return a;
  };
  const [open, high, low, close] = [read(), read(), read(), read()];
  const date = new Array<string>(n);
  for (let i = 0; i < n; i++) date[i] = dateOfDay(buf.readInt32LE(off + 4 * i));
  return { from: h.from, asOf: h.asOf, checked: h.checked, bars: { date, open, high, low, close, volume, length: n } };
}

export function candleDir(): string {
  const pending = process.env.PENDING_WRITES_FILE?.trim() || 'data/pending-writes.json';
  return path.join(path.dirname(pending), 'equity-candles');
}

export class CandleStore {
  private index: Map<number, StoredInfo> | null = null;

  constructor(readonly dir: string = candleDir()) {}

  private file(token: number) {
    return path.join(this.dir, `${token}.bin`);
  }

  /** A stock's stored candles (null when none, or the file is damaged — it's fetched again). */
  read(token: number): StoredCandles | null {
    try {
      const f = this.file(token);
      return existsSync(f) ? decodeCandles(readFileSync(f)) : null;
    } catch {
      return null;
    }
  }

  write(token: number, s: StoredCandles): void {
    mkdirSync(this.dir, { recursive: true });
    const f = this.file(token);
    writeFileSync(`${f}.tmp`, encodeCandles(s));
    renameSync(`${f}.tmp`, f);
    this.index?.set(token, { from: s.from, asOf: s.asOf, checked: s.checked, count: s.bars.length });
  }

  /** What's stored for each token (headers only — read once, then kept up to date by write). */
  info(): Map<number, StoredInfo> {
    if (this.index) return this.index;
    const index = new Map<number, StoredInfo>();
    if (existsSync(this.dir)) {
      const head = Buffer.alloc(HEADER);
      for (const name of readdirSync(this.dir)) {
        const m = name.match(/^(\d+)\.bin$/);
        if (!m) continue;
        try {
          const fd = openSync(path.join(this.dir, name), 'r');
          try {
            if (readSync(fd, head, 0, HEADER, 0) === HEADER) {
              const { paise: _, ...h } = header(head);
              index.set(Number(m[1]), h);
            }
          } finally {
            closeSync(fd);
          }
        } catch {
          // a damaged file: as if missing
        }
      }
    }
    return (this.index = index);
  }
}
