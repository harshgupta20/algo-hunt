'use client';

/**
 * A holding opened up (click its name in Holdings): the position with its stop-loss → target bar, the GFS reading,
 * the market numbers, what's coming up, the shareholding pattern, and everything filed or written about it.
 */
import { useState } from 'react';
import clsx from 'clsx';
import { Pencil } from 'lucide-react';
import type { JrOrder, JrPosition } from '@/shared/journal';
import { RS_SIGNAL } from '@/shared/research';
import { pct, pnlClass, tradingViewUrl } from '../equity/format';
import { inr, price, qty } from './hide';
import { AccountTag, Pnl } from './parts';
import { sheetChanges } from './edit';
import { ACT_TYPES, activityOf, dshort, Pill, strategyCheck, upcomingOf, type ActType, type Research } from './Research';

const NEAR = 0.03;
const STATUS = {
  tgt: { tone: 'good', label: '🎯 Target hit' },
  sl: { tone: 'crit', label: 'Stop loss hit' },
  nearSl: { tone: 'warn', label: 'Near stop loss' },
  nearTg: { tone: 'good', label: 'Near target' },
  open: { tone: 'neutral', label: 'In range' },
} as const;

/** Where the price is between the stop-loss and the target (long positions). */
export function levels(p: JrPosition) {
  const sl = p.stop, tg = p.target, l = p.ltp, c = p.avgOpen;
  if (sl === null && tg === null) return null;
  const st: keyof typeof STATUS | null =
    l === null ? null : tg !== null && l >= tg ? 'tgt' : sl !== null && l <= sl ? 'sl' : sl !== null && l / sl - 1 <= NEAR ? 'nearSl' : tg !== null && 1 - l / tg <= NEAR ? 'nearTg' : 'open';
  return {
    sl,
    tg,
    st,
    prog: sl !== null && tg !== null && l !== null ? (l - sl) / (tg - sl) : null,
    pe: sl !== null && tg !== null && c ? (c - sl) / (tg - sl) : null,
    plan: sl !== null && tg !== null && c && c > sl && tg > c ? (tg - c) / (c - sl) : null,
    now: sl !== null && tg !== null && l !== null && l > sl && l < tg ? (tg - l) / (l - sl) : null,
    risk: sl !== null && l !== null ? p.qty * (l - sl) : null,
    reward: tg !== null && l !== null ? p.qty * (tg - l) : null,
  };
}

/** Stop-loss (red, left) → target (green, right); the dot is the price, the dashed tick your cost. */
export function LevelBar({ prog, pe, width = 160 }: { prog: number | null; pe: number | null; width?: number }) {
  if (prog === null) return null;
  const X = (v: number) => 6 + Math.max(0, Math.min(1, v)) * (width - 12);
  return (
    <svg viewBox={`0 0 ${width} 16`} width={width} height={16} role="img" aria-label="price between stop loss and target">
      <line x1={6} x2={width - 6} y1={8} y2={8} className="stroke-ink-700" strokeWidth={4} strokeLinecap="round" />
      <line x1={6} x2={X(prog)} y1={8} y2={8} className={prog >= (pe ?? 0) ? 'stroke-bull' : 'stroke-bear'} strokeWidth={4} strokeLinecap="round" opacity={0.55} />
      <line x1={6} x2={6} y1={2} y2={14} className="stroke-bear" strokeWidth={2} />
      <line x1={width - 6} x2={width - 6} y1={2} y2={14} className="stroke-bull" strokeWidth={2} />
      {pe !== null && pe > 0 && pe < 1 && <line x1={X(pe)} x2={X(pe)} y1={3} y2={13} className="stroke-slate-400" strokeWidth={1.5} strokeDasharray="2 1" />}
      <circle cx={X(prog)} cy={8} r={5} className="fill-accent stroke-ink-900" strokeWidth={2} />
    </svg>
  );
}

const mcap = (v: number | null) => (v === null ? '—' : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L Cr` : `₹${Math.round(v).toLocaleString('en-IN')} Cr`);
const fr = (v: number | null, d = 1) => (v === null ? '—' : pct(v * 100, d));
const card = 'rounded-lg border border-ink-700/70 bg-ink-900/60 p-3';
const h4 = 'mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500';

export function StockDetail({ p, rs, today, accounts, rows, onEdit, onClose }: { p: JrPosition; rs: Research; today: string; accounts: readonly string[]; rows: JrOrder[]; onEdit: (o: JrOrder) => void; onClose: () => void }) {
  const [tab, setTab] = useState<ActType | 'all'>('all');
  const s = rs.stocks[p.symbol];
  const f = rs.feed?.stocks[p.symbol];
  const L = activityOf(p.symbol, f, today);
  const lv = levels(p);
  const chk = strategyCheck(p.strategy, s);
  const up = upcomingOf(f, today);
  const pl = p.unrealized;
  const plPct = p.avgOpen && p.ltp !== null ? (p.ltp / p.avgOpen - 1) * 100 : null;
  const tv = p.listed ? tradingViewUrl(p.symbol, '1d') : null;
  const list = L.filter((z) => tab === 'all' || z.ty === tab);

  return (
    <div className="flex flex-col gap-3 bg-ink-850/50 px-4 py-3 font-sans text-xs" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b className="text-base text-slate-100">{s?.name ?? p.name ?? p.symbol}</b>{' '}
          <span className="text-slate-500">
            {p.symbol}
            {rs.date && s ? ` · ${rs.date}` : ''}
            {s?.industry ? ` · ${s.industry}` : p.sector ? ` · ${p.sector}` : ''}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tv && (
            <a className="btn-ghost px-2 py-1 text-[11px]" href={tv} target="_blank" rel="noreferrer">
              Chart on TradingView ↗
            </a>
          )}
          {p.listed && /^[A-Z0-9&-]+$/.test(p.symbol) && (
            <a className="btn-ghost px-2 py-1 text-[11px]" href={`https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(p.symbol)}`} target="_blank" rel="noreferrer">
              Open on NSE ↗
            </a>
          )}
          <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className={card}>
          <div className={h4}>
            Position · <AccountTag name={p.account} accounts={accounts} />
          </div>
          {p.strategy && (
            <div className="text-slate-400">
              Strategy: <b className="text-slate-200">{p.strategy}</b> {chk && <Pill tone={chk.tone}>{chk.label}</Pill>}
            </div>
          )}
          <div className="text-slate-400">
            {qty(p.qty)} @ {price(p.avgOpen)} since {dshort(p.openDate, today)} ({p.days} d)
          </div>
          <div className={clsx('my-1 text-2xl font-semibold tabular-nums', pnlClass(pl))}>
            <Pnl v={pl} />
          </div>
          <div className="text-slate-400">
            <span className={pnlClass(plPct)}>{pct(plPct, 1)}</span> · value {p.value === null ? '—' : inr(p.value, 0)}
          </div>
          {lv ? (
            <div className="mt-2 flex flex-col gap-0.5 text-slate-400">
              <LevelBar prog={lv.prog} pe={lv.pe} />
              <div>
                Stop loss {lv.sl === null ? '—' : <>{price(lv.sl)} <span className="text-bear">({pct(p.toStopPct, 1)})</span>{lv.risk !== null && ` · risk ${inr(lv.risk, 0)}`}</>}
              </div>
              <div>
                Target {lv.tg === null ? '—' : <>{price(lv.tg)} <span className="text-bull">({pct(p.toTargetPct, 1)})</span>{lv.reward !== null && ` · reward ${inr(lv.reward, 0)}`}</>}
              </div>
              {(lv.plan !== null || lv.now !== null) && (
                <div>
                  {lv.plan !== null && `Planned R:R 1 : ${lv.plan.toFixed(1)}`}
                  {lv.plan !== null && lv.now !== null && ' · '}
                  {lv.now !== null && `now 1 : ${lv.now.toFixed(1)}`}
                </div>
              )}
              {lv.st && (
                <div className="mt-0.5">
                  <Pill tone={STATUS[lv.st].tone}>{STATUS[lv.st].label}</Pill>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-2 text-slate-500">No stop loss / target — set one with SL.</div>
          )}
        </div>

        <div className={card}>
          <div className={h4}>GFS (your strategy)</div>
          {s ? (
            <>
              <div className="text-2xl font-semibold text-slate-100">{RS_SIGNAL[s.signal]?.label ?? 'No setup'}</div>
              <div className="mt-1 text-slate-400">
                <span className="text-sky-400">S</span> {s.rsi.d === null ? '–' : Math.round(s.rsi.d)} · <span className="text-orange-400">F</span> {s.rsi.w === null ? '–' : Math.round(s.rsi.w)} · <span className="text-emerald-400">G</span>{' '}
                {s.rsi.m === null ? '–' : Math.round(s.rsi.m)}
              </div>
              {s.zone.d && <div className="text-slate-500">{s.zone.d}</div>}
            </>
          ) : (
            <div className="text-slate-500">Not in the research scanner (it covers liquid NSE stocks).</div>
          )}
        </div>

        <div className={card}>
          <div className={h4}>Market</div>
          {s ? (
            <div className="flex flex-col gap-0.5 text-slate-400">
              <div>
                Market cap {mcap(s.mcap)} {s.cap && `(${s.cap})`}
              </div>
              <div>
                1W <span className={pnlClass(s.r1w)}>{fr(s.r1w)}</span> · 1M <span className={pnlClass(s.r1m)}>{fr(s.r1m)}</span> · 1Y <span className={pnlClass(s.r1y)}>{fr(s.r1y)}</span>
              </div>
              <div>
                52W high {fr(s.d52)} · ATH {fr(s.dAth)}
              </div>
            </div>
          ) : (
            <div className="text-slate-500">—</div>
          )}
        </div>

        <div className={card}>
          <div className={h4}>Coming up</div>
          {up.length ? (
            up.map((u) => (
              <div key={u.d + u.t} className="text-slate-400">
                <b className="text-slate-200">{dshort(u.d, today)}</b> {u.t}
              </div>
            ))
          ) : (
            <div className="text-slate-500">Nothing announced.</div>
          )}
        </div>
      </div>

      <div>
        <div className={h4}>Entries — fix a wrong one here (✎); a Google Form row keeps your fix when the sheet is read again</div>
        <table className="text-xs">
          <tbody>
            {[...rows]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((o) => {
                const ch = sheetChanges(o);
                return (
                  <tr key={o.id} className="border-t border-ink-700/60">
                    <td className="py-1 pr-3 text-slate-400">{dshort(o.date, today)}</td>
                    <td className={clsx('pr-3 font-medium', o.action === 'BUY' ? 'text-bull' : o.action === 'SELL' ? 'text-bear' : 'text-slate-300')}>{o.action === 'BUY' ? 'Buy' : o.action === 'SELL' ? 'Sell' : o.action}</td>
                    <td className="pr-3 text-right tabular-nums text-slate-200">{qty(o.qty)}</td>
                    <td className="pr-3 tabular-nums text-slate-400">@ {price(o.price)}</td>
                    <td className="pr-3 tabular-nums text-slate-400">
                      SL {o.stopLoss !== null ? price(o.stopLoss) : '—'} · T {o.target !== null ? price(o.target) : '—'}
                    </td>
                    <td className="pr-3 text-slate-400">{o.strategy ?? '—'}</td>
                    <td className="pr-3 text-slate-500">
                      {o.source === 'SHEET' ? `Google Form · sheet row ${o.row ?? '?'}` : 'entered in the app'}
                      {ch.length > 0 && (
                        <span className="ml-1 text-warn" title={ch.join(' · ')}>
                          · fixed here
                        </span>
                      )}
                    </td>
                    <td>
                      <button type="button" className="inline-flex items-center gap-1 rounded border border-accent/50 px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/10" onClick={() => onEdit(o)}>
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {f && f.shp.length > 0 && (
        <div>
          <div className={h4}>Shareholding pattern — who is buying, who is selling</div>
          <div className="overflow-x-auto">
            <table className="text-xs">
              <thead className="text-[10px] uppercase text-slate-500">
                <tr>
                  {['Quarter (as on)', 'Promoter', 'FII', 'DII', 'of which MF', 'Insurance', 'Retail (<₹2 L)', 'Promoter pledge'].map((h, i) => (
                    <th key={h} className={clsx('px-2.5 py-1 font-medium', i ? 'text-right' : 'text-left')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {f.shp
                  .slice()
                  .reverse()
                  .map((r, i, a) => {
                    const pv = a[i + 1];
                    const c = (k: 'prom' | 'fii' | 'dii' | 'mf' | 'ins' | 'retail' | 'pledge') => {
                      const v = r[k], q = pv?.[k];
                      return (
                        <td key={k} className="px-2.5 py-1 text-right tabular-nums text-slate-300">
                          {v == null ? '–' : `${v.toFixed(2)}%`}
                          {v != null && q != null && Math.abs(v - q) >= 0.005 && (
                            <span className={clsx('ml-1', v > q ? 'text-bull' : 'text-bear')}>
                              {v > q ? '▲' : '▼'}
                              {Math.abs(v - q).toFixed(2)}
                            </span>
                          )}
                        </td>
                      );
                    };
                    return (
                      <tr key={r.asOn}>
                        <td className="px-2.5 py-1">
                          {r.u ? (
                            <a href={r.u} target="_blank" rel="noopener noreferrer" className="text-slate-200 hover:text-accent-soft">
                              {dshort(r.asOn, today)}
                            </a>
                          ) : (
                            dshort(r.asOn, today)
                          )}
                        </td>
                        {c('prom')}
                        {c('fii')}
                        {c('dii')}
                        {c('mf')}
                        {c('ins')}
                        {c('retail')}
                        {c('pledge')}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {(['all', ...Object.keys(ACT_TYPES)] as Array<ActType | 'all'>).map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={clsx('rounded-md border px-2 py-0.5', tab === k ? 'border-accent/60 bg-accent/10 text-accent-soft' : 'border-ink-700 text-slate-400 hover:text-slate-200')}>
            {k === 'all' ? 'Everything' : ACT_TYPES[k].label} <span className="text-slate-500">{k === 'all' ? L.length : L.filter((z) => z.ty === k).length}</span>
          </button>
        ))}
      </div>
      <ul className="max-h-[28rem] divide-y divide-ink-700/50 overflow-y-auto rounded-lg border border-ink-700/60">
        {list.slice(0, 150).map((z, i) => (
          <li key={`${z.d}-${i}`} className="flex gap-3 px-3 py-1.5">
            <span className="w-24 shrink-0 text-slate-500">{dshort(z.d, today)}</span>
            <div className="min-w-0">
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
        {!list.length && (
          <li className="px-3 py-4 text-center text-slate-500">
            {!f ? 'Not collected yet — use “Fetch filings & news” in Activity below the table.' : tab === 'holding' ? 'No shareholding filing seen yet. Companies file once a quarter (within 21 days of quarter-end).' : 'Nothing in this category yet.'}
          </li>
        )}
      </ul>
    </div>
  );
}
