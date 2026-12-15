'use client';

/**
 * The research dashboard's view of the stocks held (research/, served at /api/research/*): cap size, S / F / G RSI and
 * the GFS signal from its top-down scanner, and Activity — filings, corporate actions, results, deals, insider trades,
 * shareholding changes and news. The Journal tells it which stocks are held, so filings & news are collected for them.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { RS_SIGNAL, type RsFeed, type RsFeedStock, type RsSignal, type RsStock, type RsStocks } from '@/shared/research';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { inr } from './hide';
import { td } from './parts';

const BASE = '/api/research';
const getJson = async <T,>(path: string): Promise<T> => {
  const r = await fetch(BASE + path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`Research data unavailable (${r.status})`);
  return (await r.json()) as T;
};
// Changes need the dashboard header (the server refuses requests without it from other sites)
const post = (path: string, body?: unknown) =>
  fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dashboard': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });

export interface Research {
  stocks: Record<string, RsStock>;
  /** The close the scanner used. */
  date: string | null;
  feed: RsFeed | null;
  /** The research data couldn't be read (the hosted app has no research/ folder). */
  unavailable: boolean;
}

/** The scanner's data and the feed; tells the server which stocks are held (`symbols`). */
export function useResearch(symbols: string[]): Research {
  const stocks = useQuery({ queryKey: ['rs-stocks'], queryFn: () => getJson<RsStocks>('/stocks'), staleTime: 5 * 60_000, retry: false });
  const feed = useQuery({ queryKey: ['rs-feed'], queryFn: () => getJson<RsFeed>('/feed'), staleTime: 5 * 60_000, retry: false });
  // NSE symbols only: filings & news are collected from NSE (a BSE-only stock like KABRAEXTRU.BSE has none there)
  const nse = useMemo(() => symbols.filter((s) => /^[A-Z0-9&-]{1,20}$/.test(s)), [symbols]);
  const key = nse.join(',');
  useEffect(() => {
    if (nse.length) void post('/journal-symbols', { symbols: nse }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the list, by value
  }, [key]);
  return { stocks: stocks.data?.stocks ?? {}, date: stocks.data?.date ?? null, feed: feed.data ?? null, unavailable: stocks.isError };
}

// ---------- small pieces for the holdings table ----------

const CAP_CLS: Record<string, string> = {
  Large: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  Mid: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
  Small: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
};

export function CapTag({ cap }: { cap: RsStock['cap'] | undefined }) {
  if (!cap) return null;
  return (
    <Tooltip content={{ title: `${cap} cap`, body: 'By market cap rank (SEBI / AMFI style): Large = top 100, Mid = 101–250, Small = the rest.' }}>
      <span className={clsx('ml-1.5 rounded border px-1 py-px text-[9px] font-semibold uppercase tracking-wide', CAP_CLS[cap])}>{cap}</span>
    </Tooltip>
  );
}

const TONE_DOT: Record<string, string> = { good: 'bg-bull', neutral: 'bg-slate-500', warn: 'bg-warn', crit: 'bg-bear' };

export function Pill({ tone, children }: { tone: 'good' | 'neutral' | 'warn' | 'crit'; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-ink-700 bg-ink-850 px-1.5 py-px font-sans text-[10px] text-slate-300">
      <i className={clsx('h-1.5 w-1.5 rounded-full', TONE_DOT[tone])} />
      {children}
    </span>
  );
}

export function SignalPill({ signal }: { signal: RsSignal | undefined }) {
  const s = signal ? RS_SIGNAL[signal] : null;
  if (!s) return <span className="text-slate-600">—</span>;
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

/** Does the strategy's setup still hold today? (For the strategies named Advanced GFS or GFS.) */
export function strategyCheck(strategy: string | null, s: RsStock | undefined): { tone: 'good' | 'warn'; label: string } | null {
  // "Advanced GFS", "Advance GFS", "AGFS", "Adv GFS" … all mean Advanced GFS
  const k = (strategy ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!s || !k) return null;
  if (['advancedgfs', 'advancegfs', 'advgfs', 'agfs'].includes(k)) return s.signal === 'adv' ? { tone: 'good', label: 'setup intact' } : { tone: 'warn', label: `now: ${RS_SIGNAL[s.signal]?.label ?? 'no setup'}` };
  if (k === 'gfs') return (s.rsi.w ?? 0) >= 60 && (s.rsi.m ?? 0) >= 60 ? { tone: 'good', label: 'F & G still ≥ 60' } : { tone: 'warn', label: 'F / G lost 60' };
  return null;
}

const RSI_NAME = { d: 'S — son (daily)', w: 'F — father (weekly)', m: 'G — grandfather (monthly)' } as const;
/** Each of S / F / G its own colour (as in the research dashboard): S blue, F orange, G green. */
const RSI_TONE = {
  d: { dot: 'bg-sky-400', text: 'text-sky-400', tint: 'bg-sky-500/[0.07]' },
  w: { dot: 'bg-orange-400', text: 'text-orange-400', tint: 'bg-orange-500/[0.07]' },
  m: { dot: 'bg-emerald-400', text: 'text-emerald-400', tint: 'bg-emerald-500/[0.07]' },
} as const;
const rsiHead = (k: 'd' | 'w' | 'm', l: string) => (
  <span className={clsx('inline-flex items-center gap-1 font-semibold', RSI_TONE[k].text)}>
    <i className={clsx('h-2 w-2 rounded-full', RSI_TONE[k].dot)} />
    {l}
  </span>
);
/** Header titles for the S / F / G columns. */
export const RSI_LABELS = { rsiD: rsiHead('d', 'S'), rsiW: rsiHead('w', 'F'), rsiM: rsiHead('m', 'G') };

/** One RSI cell, shaded by zone: ≥70 / ≥60 green, <40 / <30 red; in between, its column's colour. */
export function RsiCell({ s, k }: { s: RsStock | undefined; k: 'd' | 'w' | 'm' }) {
  const v = s?.rsi[k] ?? null;
  if (v === null) return <td className={clsx(td, 'text-center text-slate-600', RSI_TONE[k].tint)}>—</td>;
  const bg = v >= 70 ? 'bg-bull/30 text-bull' : v >= 60 ? 'bg-bull/15 text-bull' : v < 30 ? 'bg-bear/30 text-bear' : v < 40 ? 'bg-bear/15 text-bear' : clsx(RSI_TONE[k].tint, RSI_TONE[k].text);
  return (
    <td className={clsx(td, 'text-center font-semibold', bg)}>
      <Tooltip content={{ title: `RSI ${RSI_NAME[k]}`, body: `${v.toFixed(1)}${s?.zone[k] ? ` · ${s.zone[k]}` : ''}` }}>
        <span>{Math.round(v)}</span>
      </Tooltip>
    </td>
  );
}

// ---------- Activity: everything about the stocks in one place ----------

export type ActType = 'filing' | 'action' | 'result' | 'deal' | 'insider' | 'holding' | 'news';
export const ACT_TYPES: Record<ActType, { label: string; dot: string }> = {
  filing: { label: 'Filing', dot: 'bg-sky-400' },
  action: { label: 'Corporate action', dot: 'bg-violet-400' },
  result: { label: 'Results / board', dot: 'bg-amber-400' },
  deal: { label: 'Bulk / block deal', dot: 'bg-teal-400' },
  insider: { label: 'Insider / promoter', dot: 'bg-pink-400' },
  holding: { label: 'Shareholding', dot: 'bg-lime-400' },
  news: { label: 'News', dot: 'bg-slate-400' },
};

export interface ActItem {
  sym: string;
  d: string;
  ty: ActType;
  title: string;
  text?: string;
  u?: string;
  /** An ex-date or board meeting still ahead. */
  up?: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dshort = (d: string | undefined, today: string) =>
  !d ? '' : `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}${d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : ''}${d.length > 10 ? ` ${d.slice(11, 16)}` : ''}`;
const qn = (v: number | undefined) => (v == null ? '' : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)} lakh` : Math.round(v).toLocaleString('en-IN'));
const daysAgo = (today: string, n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

/** Every item for one stock, newest first (same sources and wording as the research dashboard's Portfolio). */
export function activityOf(sym: string, f: RsFeedStock | undefined, today: string): ActItem[] {
  if (!f) return [];
  const L: ActItem[] = [];
  const tShp = (r: RsFeedStock['shp'][number], pv: RsFeedStock['shp'][number] | undefined, k: 'prom' | 'fii' | 'dii' | 'mf' | 'retail', l: string) => {
    const v = r[k];
    if (v == null) return '';
    const p = pv?.[k];
    return `${l} ${v.toFixed(2)}%${p != null ? ` (${v - p >= 0 ? '+' : ''}${(v - p).toFixed(2)})` : ''}`;
  };
  for (const a of f.ann ?? [])
    L.push({ sym, d: a.t, ty: a.c === 'action' ? 'action' : a.c === 'results' || a.c === 'meeting' ? 'result' : a.c === 'insider' ? 'insider' : 'filing', title: a.sub || 'Announcement', text: a.d, u: a.u });
  for (const a of f.act ?? []) L.push({ sym, d: a.t || a.ex, ty: 'action', title: a.p, text: `Ex-date ${dshort(a.ex, today)}${a.rec ? ` · record date ${dshort(a.rec, today)}` : ''}`, up: a.ex >= today });
  for (const m of f.meet ?? []) L.push({ sym, d: m.t, ty: 'result', title: `Board meeting on ${dshort(m.md, today)}${m.p && !/intimation/i.test(m.p) ? ` – ${m.p}` : ''}`, u: m.u, up: m.md >= today });
  for (const r of f.res ?? []) L.push({ sym, d: r.t, ty: 'result', title: `Financial results filed – ${r.rel ?? ''}${r.per ? `, period ended ${r.per}` : ''}`, text: [r.aud, r.cons].filter(Boolean).join(' · ') });
  for (const z of f.deals ?? []) L.push({ sym, d: z.d, ty: 'deal', title: `${z.k} deal: ${z.who} ${z.side === 'BUY' ? 'bought' : 'sold'} ${qn(z.q)} shares @ ₹${z.px}`, text: `Value ≈ ${inr(z.q * z.px, 0)}` });
  for (const p of f.pit ?? [])
    L.push({
      sym,
      d: p.filed || p.from || '',
      ty: 'insider',
      title: `${p.cat || 'Insider'} – ${p.who ?? ''}: ${p.type ?? ''} ${qn(p.q)} shares${p.val ? ` (≈ ${inr(p.val, 0)})` : ''}`,
      text: [p.mode, p.from ? `on ${dshort(p.from, today)}` : '', p.post != null ? `holding after: ${p.post}%` : ''].filter(Boolean).join(' · '),
      u: p.u,
    });
  (f.shp ?? []).forEach((r, i, a) => {
    const pv = a[i - 1];
    L.push({
      sym,
      d: r.filed || r.asOn,
      ty: 'holding',
      title: `Shareholding pattern as on ${dshort(r.asOn, today)}`,
      text: [tShp(r, pv, 'prom', 'Promoter'), tShp(r, pv, 'fii', 'FII'), tShp(r, pv, 'dii', 'DII'), tShp(r, pv, 'mf', 'MF'), tShp(r, pv, 'retail', 'Retail'), r.pledge ? `Pledged ${r.pledge}% of promoter shares` : ''].filter(Boolean).join(' · '),
      u: r.u,
    });
  });
  const cut = daysAgo(today, 400);
  for (const v of f.yh?.div ?? []) if (v.d >= cut) L.push({ sym, d: v.d, ty: 'action', title: `Dividend ₹${(+v.a).toFixed(2)} per share`, text: 'ex-date (Yahoo Finance)' });
  for (const v of f.yh?.split ?? []) L.push({ sym, d: v.d, ty: 'action', title: `Split / bonus ${v.r}`, text: 'Yahoo Finance records bonus issues as splits' });
  for (const n of f.news ?? []) L.push({ sym, d: n.t, ty: 'news', title: n.title, text: n.src, u: n.u });
  return L.sort((a, b) => String(b.d).localeCompare(String(a.d)));
}

/** Ex-dates and board meetings still ahead, soonest first. */
export function upcomingOf(f: RsFeedStock | undefined, today: string): Array<{ d: string; t: string }> {
  if (!f) return [];
  return [
    ...(f.act ?? []).filter((a) => a.ex >= today).map((a) => ({ d: a.ex, t: `${a.p.toLowerCase().replace(/^./, (c) => c.toUpperCase())} (ex-date)` })),
    ...(f.meet ?? []).filter((m) => m.md >= today).map((m) => ({ d: m.md, t: `Board meeting${m.p && !/intimation/i.test(m.p) ? ` – ${m.p}` : ''}` })),
  ].sort((a, b) => a.d.localeCompare(b.d));
}

/** The Activity column: items in the last 7 days and the next ex-date / board meeting. */
export function ActivityCell({ sym, rs, today }: { sym: string; rs: Research; today: string }) {
  const f = rs.feed?.stocks[sym];
  if (!f) return <span className="text-slate-600">—</span>;
  const week = daysAgo(today, 7);
  const n = activityOf(sym, f, today).filter((z) => z.d >= week).length;
  const up = upcomingOf(f, today)[0];
  return (
    <span className="font-sans">
      {n ? (
        <>
          <b className="text-slate-200">{n}</b> <span className="text-slate-500">in 7 days</span>
        </>
      ) : (
        <span className="text-slate-600">—</span>
      )}
      {up && <span className="block text-[10px] text-warn">▸ {dshort(up.d, today)}: {up.t.slice(0, 40)}</span>}
    </span>
  );
}

const SEEN_KEY = 'jr-activity-seen';

/** Activity — everything about the stocks held, in one place, newest first. */
export function ActivitySection({ symbols, rs, today }: { symbols: string[]; rs: Research; today: string }) {
  const qc = useQueryClient();
  const [type, setType] = useState<ActType | 'all'>('all');
  const [stock, setStock] = useState<string>('all');
  const [onlyNew, setOnlyNew] = useState(false);
  const [showN, setShowN] = useState(40);
  const [run, setRun] = useState<{ running: boolean; text: string } | null>(null);
  // "new" = newer than the previous visit
  const [prevSeen] = useState(() => {
    try {
      return window.localStorage.getItem(SEEN_KEY) ?? '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    const now = new Date(Date.now() + 330 * 60000).toISOString();
    try {
      window.localStorage.setItem(SEEN_KEY, `${now.slice(0, 10)} ${now.slice(11, 16)}`);
    } catch {
      /* storage blocked */
    }
  }, []);

  const all = useMemo(() => symbols.flatMap((s) => activityOf(s, rs.feed?.stocks[s], today)), [symbols, rs.feed, today]);
  const shown = all.filter((z) => (type === 'all' || z.ty === type) && (stock === 'all' || z.sym === stock) && (!onlyNew || (prevSeen && z.d > prevSeen)));
  const missing = symbols.filter((s) => !rs.feed?.stocks[s] && /^[A-Z0-9&-]{1,20}$/.test(s));
  const cnt = (t: ActType) => all.filter((z) => z.ty === t && (stock === 'all' || z.sym === stock)).length;

  // Collect filings & news now (research/corp.js), following it until it's done
  const fetchNow = async () => {
    setRun({ running: true, text: 'Starting…' });
    try {
      const r = await post('/activity');
      if (!r.ok) throw new Error(r.status === 503 ? 'The research folder isn’t here (local app only).' : `Couldn’t start (${r.status}).`);
    } catch (e) {
      setRun({ running: false, text: e instanceof Error ? e.message : 'Couldn’t start.' });
      return;
    }
    const poll = async () => {
      try {
        const s = (await getJson<{ running: boolean; step: string; error: string | null; elapsed: number }>('/status'));
        if (s.running) {
          setRun({ running: true, text: `${s.step} (${s.elapsed}s)…` });
          setTimeout(poll, 2000);
          return;
        }
        setRun({ running: false, text: s.error ? `Failed: ${s.error}` : 'Done.' });
        void qc.invalidateQueries({ queryKey: ['rs-feed'] });
      } catch {
        setTimeout(poll, 3000);
      }
    };
    void poll();
  };

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Activity — everything about your stocks in one place</h3>
        <InfoTip
          content={{
            title: 'Activity',
            body: 'Exchange filings, corporate actions (dividend, split, bonus, rights, buyback), results & board meetings, bulk / block deals, insider & promoter trades, shareholding changes (promoter / FII / DII / MF / retail / pledge) and news — newest first.',
            note: 'Collected from public sources (NSE, Yahoo Finance, Google News) by the research dashboard for the stocks you hold. NSE’s feeds only carry the latest filings, so history builds up from the day collecting started.',
          }}
        />
        <span className="text-xs text-slate-500">
          {rs.feed?.generated ? `last collected ${rs.feed.generated.slice(0, 16).replace('T', ' ')} UTC` : 'not collected yet'}
          {missing.length > 0 && rs.feed && ` · ${missing.length} stock${missing.length === 1 ? '' : 's'} not collected yet`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {run && <span className={clsx('text-xs', run.text.startsWith('Failed') || run.text.startsWith('Couldn') || run.text.startsWith('The research') ? 'text-bear' : 'text-slate-400')}>{run.text}</span>}
          <Tooltip content={{ title: 'Fetch filings & news', body: 'Collects the latest filings, corporate actions, deals, shareholding and news for every stock held (takes a few minutes; needs internet).' }}>
            <button type="button" className="btn-ghost px-2 py-0.5 text-[11px]" disabled={run?.running} onClick={() => void fetchNow()}>
              ⟳ Fetch filings & news
            </button>
          </Tooltip>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2 text-[11px]">
        {(['all', ...Object.keys(ACT_TYPES)] as Array<ActType | 'all'>).map((k) => (
          <button key={k} type="button" onClick={() => { setType(k); setShowN(40); }} className={clsx('rounded-md border px-2 py-0.5', type === k ? 'border-accent/60 bg-accent/10 text-accent-soft' : 'border-ink-700 text-slate-400 hover:text-slate-200')}>
            {k === 'all' ? 'All' : ACT_TYPES[k].label} <span className="text-slate-500">{k === 'all' ? all.filter((z) => stock === 'all' || z.sym === stock).length : cnt(k)}</span>
          </button>
        ))}
        <select value={stock} onChange={(e) => { setStock(e.target.value); setShowN(40); }} className="ml-1 rounded-md border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-slate-300">
          <option value="all">All stocks</option>
          {symbols.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label className="ml-1 flex items-center gap-1 text-slate-400">
          <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> new since last visit
        </label>
      </div>
      <ul className="divide-y divide-ink-700/50 border-t border-ink-700/50">
        {shown.slice(0, showN).map((z, i) => (
          <li key={`${z.sym}-${z.d}-${i}`} className={clsx('flex gap-3 px-4 py-2 text-xs', prevSeen && z.d > prevSeen && 'bg-accent/5')}>
            <span className="w-20 shrink-0 text-slate-500">{dshort(z.d, today)}</span>
            <div className="min-w-0">
              <span className="mr-1.5 font-semibold text-slate-200">{z.sym}</span>
              <span className="mr-1.5 inline-flex items-center gap-1 text-[10px] text-slate-400">
                <i className={clsx('h-1.5 w-1.5 rounded-full', ACT_TYPES[z.ty].dot)} />
                {ACT_TYPES[z.ty].label}
              </span>
              {z.up && <span className="mr-1.5 text-[10px] text-warn">upcoming</span>}
              {z.u ? (
                <a href={z.u} target="_blank" rel="noopener noreferrer" className="text-slate-200 hover:text-accent-soft">
                  {z.title}
                </a>
              ) : (
                <span className="text-slate-200">{z.title}</span>
              )}
              {z.text && <div className="text-[11px] text-slate-500">{z.text}</div>}
            </div>
          </li>
        ))}
        {!shown.length && (
          <li className="px-4 py-6 text-center text-xs text-slate-500">
            {rs.unavailable
              ? 'Research data isn’t available here (it runs in the local app).'
              : !symbols.length
                ? 'Nothing held.'
                : 'Nothing yet for this filter. Click “Fetch filings & news” to collect them for the stocks you hold.'}
          </li>
        )}
      </ul>
      {shown.length > showN && (
        <div className="py-2 text-center">
          <button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => setShowN(showN + 60)}>
            Show more ({shown.length - showN})
          </button>
        </div>
      )}
    </section>
  );
}
