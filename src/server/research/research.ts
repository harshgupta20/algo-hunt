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

