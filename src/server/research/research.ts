/**
 * The Research tab: the NIFTY research dashboard in research/ (time cycles, framework tests, top-down scanner,
 * events, filings and portfolios). Its scripts write their output next to themselves; this module serves that
 * output and runs the refresh pipeline, as research/server.js does when the dashboard is used on its own.
 *
 * It needs the research/ folder and a writable disk, so it works in the local / desktop app only.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { RsFeed, RsStocks } from '@/shared/research';

export const RESEARCH_DIR = path.join(process.cwd(), 'research');
const PORTFOLIOS = path.join(RESEARCH_DIR, 'portfolios.json');

/** The refresh pipeline, in order: [shown step name, script, arguments]. Same as research/server.js. */
const STEPS: [string, string, string[]?][] = [
  ['Downloading NIFTY data', 'fetch.js'],
  ['Time-cycle research', 'analysis.js', ['data/nifty50_daily.csv']],
  ['Framework tests', 'framework.js'],
  ['Scanner: world → indices → sectors → themes → stocks', 'topdown.js'],
  ['Events calendar (ForexFactory)', 'events.js'],
  ['Filings & news for your portfolio stocks', 'corp.js'],
  ['Building dashboard', 'build.js'],
];

interface RefreshState { running: boolean; step: string; error: string | null; started: number; log: string }
let state: RefreshState = { running: false, step: '', error: null, started: 0, log: '' };

export function refreshStatus() {
  return { ...state, elapsed: Math.round((Date.now() - state.started) / 1000) };
}

/** Only the filings & news step (and rebuilding the dashboard with it): what the Journal's Activity needs. */
const ACTIVITY_STEPS = STEPS.slice(-2);

/** Starts the pipeline (all of it, or only filings & news) unless it is already running. */
export function startRefresh(only?: 'activity'): void {
  if (state.running) return;
  const steps = only === 'activity' ? ACTIVITY_STEPS : STEPS;
  state = { running: true, step: '', error: null, started: Date.now(), log: '' };
  // A live scanner update writes the same files: let it finish first.
  if (live.child) {
    state.step = 'Waiting for the live scanner update to finish';
    live.child.once('close', () => runSteps(steps));
    return;
  }
  runSteps(steps);
}

function runSteps(steps: typeof STEPS): void {
  let i = 0;
  const next = () => {
    const step = steps[i++];
    if (!step) { state.running = false; state.step = 'done'; return; }
    const [name, script, args = []] = step;
    state.step = name;
    const child = spawn(process.execPath, [script, ...args], { cwd: RESEARCH_DIR });
    const add = (d: Buffer) => { state.log = (state.log + d.toString()).slice(-6000); };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', (e) => { state.running = false; state.error = `${name} failed (${e.message})`; });
    child.on('close', (code) => {
      if (code !== 0) { state.running = false; state.error = `${name} failed (check internet)`; return; }
      next();
    });
  };
  next();
}

/*
 * Live scanner: while a dashboard is open (it asks every 30 s) and NSE is open, only the scanner step (topdown.js)
 * runs again every few minutes; the page then swaps in the new topdown.json without reloading. Nothing runs when
 * nobody is looking, and never at the same time as a full refresh.
 */
const LIVE_MIN_EVERY_MIN = 2;
const IST = 330 * 60_000;
const live: { child: ReturnType<typeof spawn> | null; lastStart: number; lastEnd: number; error: string | null; seconds: number | null } = {
  child: null,
  lastStart: 0,
  lastEnd: 0,
  error: null,
  seconds: null,
};

function nseHolidays(): Set<string> {
  try {
    const e = JSON.parse(fs.readFileSync(path.join(RESEARCH_DIR, 'events.json'), 'utf8')) as { nseHolidays?: unknown };
    return new Set(Array.isArray(e.nseHolidays) ? e.nseHolidays.filter((d): d is string => typeof d === 'string') : []);
  } catch {
    return new Set();
  }
}

/** NSE's session (09:15–15:30 IST, Mon–Fri, not a listed holiday), plus 15 minutes after for the closing prices. */
export function marketLive(now: number, holidays: Set<string> = nseHolidays()): { open: boolean; afterClose: boolean } {
  const t = new Date(now + IST);
  const day = t.toISOString().slice(0, 10);
  const wd = t.getUTCDay();
  const mins = t.getUTCHours() * 60 + t.getUTCMinutes();
  const trading = wd >= 1 && wd <= 5 && !holidays.has(day);
  return { open: trading && mins >= 9 * 60 + 15 && mins < 15 * 60 + 30, afterClose: trading && mins >= 15 * 60 + 30 && mins < 15 * 60 + 45 };
}

/** When topdown.json was last written (ms), or null. */
function scannerWritten(): number | null {
  try {
    return fs.statSync(path.join(RESEARCH_DIR, 'topdown.json')).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Called by an open dashboard: starts a scanner update when one is due. `everyMin` is the page's chosen interval
 * (at least 2 minutes: one run takes about a minute and Yahoo shouldn't be asked faster).
 */
export function liveTick(everyMin: number, now = Date.now()) {
  const every = Math.max(LIVE_MIN_EVERY_MIN, Math.min(60, Number.isFinite(everyMin) ? everyMin : 5)) * 60_000;
  const m = marketLive(now);
  const written = scannerWritten();
  const last = Math.max(live.lastStart, written ?? 0);
  // After 15:30 one more run catches the closing prices, if none ran since the close.
  const closeMs = Date.parse(new Date(now + IST).toISOString().slice(0, 10) + 'T15:30:00Z') - IST;
  const due = (m.open && now - last >= every) || (m.afterClose && last < closeMs);
  if (due && !live.child && !state.running && fs.existsSync(path.join(RESEARCH_DIR, 'topdown.js'))) {
    live.lastStart = now;
    live.error = null;
    const child = spawn(process.execPath, ['topdown.js'], { cwd: RESEARCH_DIR });
    live.child = child;
    child.stdout.resume();
    child.stderr.resume();
    child.on('error', (e) => { live.error = e.message; });
    child.on('close', (code) => {
      live.child = null;
      live.lastEnd = Date.now();
      live.seconds = Math.round((live.lastEnd - live.lastStart) / 1000);
      if (code !== 0) live.error = 'scanner update failed (check internet)';
    });
  }
  const next = m.open ? Math.max(now, last + every) : null;
  return {
    market: m.open ? 'open' : m.afterClose ? 'closing' : 'closed',
    running: !!live.child,
    written,
    nextAt: live.child ? null : next,
    seconds: live.seconds,
    error: live.error,
    everyMin: every / 60_000,
  };
}

/** A JSON file read again only when it changes on disk. */
function cachedJson<T>(file: string, shape: (raw: unknown) => T, empty: T): () => T {
  let at = -1;
  let value = empty;
  return () => {
    let m: number;
    try {
      m = fs.statSync(file).mtimeMs;
    } catch {
      return empty;
    }
    if (m !== at) {
      try {
        value = shape(JSON.parse(fs.readFileSync(file, 'utf8')));
        at = m;
      } catch {
        return value;
      }
    }
    return value;
  };
}

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the scripts' own JSON
const CAPS = ['Large', 'Mid', 'Small'];
const SIGNALS = ['adv', 'gfs', 'wm', 'rev', 'bear', 'gonly', 'none'];
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The scanner's stocks, cut down to what the Journal shows. */
export const readScannerStocks = cachedJson<RsStocks>(
  path.join(RESEARCH_DIR, 'topdown.json'),
  (raw) => {
    const out: RsStocks = { date: null, stocks: {} };
    for (const i of ((raw as Raw).items ?? []) as Raw[]) {
      if (i.grp !== 'stocks' || typeof i.sym !== 'string') continue;
      out.date ??= i.date ?? null;
      out.stocks[i.sym.replace(/\.NS$/, '')] = {
        name: String(i.name ?? i.sym),
        cap: CAPS.includes(i.cap) ? i.cap : null,
        industry: i.industry ?? null,
        rsi: { d: n(i.rsi?.d), w: n(i.rsi?.w), m: n(i.rsi?.m) },
        zone: { d: i.zone?.d?.label ?? null, w: i.zone?.w?.label ?? null, m: i.zone?.m?.label ?? null },
        signal: SIGNALS.includes(i.signal) ? i.signal : 'none',
        mcap: n(i.mcap),
        r1w: n(i.r1w),
        r1m: n(i.r1m),
        r1y: n(i.r1y),
        d52: n(i.hi?.d52),
        dAth: n(i.hi?.dAth),
      };
    }
    return out;
  },
  { date: null, stocks: {} },
);

/** Filings & news per stock (data/portfolio_feed.json). */
export const readFeed = cachedJson<RsFeed>(
  path.join(RESEARCH_DIR, 'data', 'portfolio_feed.json'),
  (raw) => ({ generated: (raw as Raw).generated ?? null, archiveFrom: (raw as Raw).archiveFrom ?? null, stocks: (raw as Raw).stocks ?? {} }),
  { generated: null, archiveFrom: null, stocks: {} },
);

const JOURNAL_SYMBOLS = path.join(RESEARCH_DIR, 'journal_symbols.json');
const SYMBOL = /^[A-Z0-9&-]{1,20}$/;

/** The Journal's held stocks, for corp.js to collect filings & news for. Returns false when the list isn't valid. */
export function writeJournalSymbols(symbols: unknown): boolean {
  if (!Array.isArray(symbols) || symbols.length > 1000 || !symbols.every((s) => typeof s === 'string' && SYMBOL.test(s))) return false;
  const next = JSON.stringify({ symbols: [...new Set(symbols as string[])].sort() });
  let prev = '';
  try {
    prev = fs.readFileSync(JOURNAL_SYMBOLS, 'utf8');
  } catch {
    /* first time */
  }
  if (prev !== next) fs.writeFileSync(JOURNAL_SYMBOLS, next);
  return true;
}

export function readPortfolios(): string {
  return fs.existsSync(PORTFOLIOS) ? fs.readFileSync(PORTFOLIOS, 'utf8') : '{}';
}

export function writePortfolios(o: unknown): void {
  if (fs.existsSync(PORTFOLIOS)) fs.copyFileSync(PORTFOLIOS, `${PORTFOLIOS}.bak`);
  fs.writeFileSync(PORTFOLIOS, JSON.stringify(o, null, 1));
}

// ---- portfolio validation (same rules as research/server.js) ----
const SYM = /^[A-Z0-9&-]{1,20}$/;
const str = (v: unknown, n: number) => v == null || (typeof v === 'string' && v.length <= n);
const num = (v: unknown) => v == null || v === '' || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object';
const validLock = (l: unknown) =>
  l == null ||
  (isObj(l) && typeof l.salt === 'string' && /^[0-9a-f]{16,64}$/.test(l.salt) && typeof l.hash === 'string' && /^[0-9a-f]{64}$/.test(l.hash) &&
    Number.isInteger(l.it) && (l.it as number) >= 1e4 && (l.it as number) <= 2e6 && num(l.set));
const validHolding = (h: unknown) =>
  isObj(h) && typeof h.sym === 'string' && SYM.test(h.sym) && num(h.qty) && num(h.price) && num(h.sl) && num(h.target) &&
  str(h.date, 10) && str(h.note, 300) && str(h.strategy, 60) && str(h.news, 200);
/** A closed trade: a holding (or part of one) sold — stop loss hit, target hit or your own sale. */
const validClosed = (c: unknown) =>
  isObj(c) && str(c.id, 40) && typeof c.sym === 'string' && SYM.test(c.sym) && num(c.qty) && num(c.price) && num(c.exitPrice) &&
  num(c.sl) && num(c.target) && str(c.date, 10) && str(c.exitDate, 10) && (c.reason == null || ['sl', 'target', 'manual'].includes(c.reason as string)) &&
  str(c.note, 300) && str(c.strategy, 60);
export const validPortfolios = (o: unknown): boolean =>
  isObj(o) && validLock(o.lock) && num(o.pinReset) && Array.isArray(o.profiles) && o.profiles.length >= 1 && o.profiles.length <= 50 &&
  o.profiles.every((p) => isObj(p) && str(p.id, 40) && typeof p.name === 'string' && p.name.length <= 60 &&
    Array.isArray(p.holdings) && p.holdings.length <= 500 && p.holdings.every(validHolding) &&
    (p.closed == null || (Array.isArray(p.closed) && p.closed.length <= 5000 && p.closed.every(validClosed))));
