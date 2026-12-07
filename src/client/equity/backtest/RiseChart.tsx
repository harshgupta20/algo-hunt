'use client';

/**
 * One trigger on its candles: the signal, the buy at the next open, the trade until your exit (shaded) with its
 * highest point and the sale, the 1W · 2W · 1M · 3M · 6M windows after the buy, and the buy / target / stop-loss
 * levels. Hover a candle for its prices and how far it is from the buy.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { EqRiseResult, EqRiseTrigger } from '@/shared/equity';
import { Tooltip } from '../../components/Tooltip';
import { InlineSpinner } from '../../components/loaders';
import { eqApi } from '../api';
import { ChartLink } from '../ChartLink';
import { pct, shortDate } from '../format';
import { E } from '../help';
import { ticks, useWidth } from './charts';

const UP = 'rgb(var(--chart-up))';
const DOWN = 'rgb(var(--chart-down))';
const ACCENT = 'rgb(var(--accent))';
const PEAK = 'rgb(var(--warn))';
const MUTED = 'rgb(var(--slate-500))';
const TEXT = 'rgb(var(--slate-300))';
const GRID = 'rgb(var(--ink-700))';
const PRICE_H = 300;
const PAD = { top: 30, right: 64, bottom: 22, left: 8 };

const REASON: Record<string, string> = { TARGET: 'target', STOP_LOSS: 'stop-loss', TRAILING_STOP: 'trailing stop', PYRAMID_STOP: 'pyramid stop', EXIT_RULE: 'exit rule', TIME: 'time exit', END: 'still held' };

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : v.toLocaleString('en-IN', { maximumFractionDigits: 2 }));

export function RiseChart({ r, t, onClose }: { r: EqRiseResult; t: EqRiseTrigger; onClose: () => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  // From ~2 months before the signal to past the 6-month window and the sale.
  const from = addDays(t.signalDate, -75);
  const last = [addDays(t.entryDate ?? t.signalDate, 190), t.trade ? addDays(t.trade.exitDate, 20) : ''].sort().at(-1)!;
  const to = last > r.to ? r.to : last;
  const q = useQuery({ queryKey: ['eq-candles', t.symbol, from, to], queryFn: () => eqApi.candles(t.symbol, from, to), staleTime: Infinity, retry: false });
  const candles = q.data ?? [];
  const n = candles.length;

  const at = useMemo(() => new Map(candles.map((c, i) => [c.date, i])), [candles]);
  const sig = at.get(t.signalDate);
  const buyI = t.entryDate ? at.get(t.entryDate) : undefined;
  const exitI = t.trade ? at.get(t.trade.exitDate) : undefined;
  const peakI = t.trade ? at.get(t.trade.peakDate) : undefined;
  const buy = t.entryPrice;
  const target = buy !== null && r.definition.exit.targetPct !== null ? buy * (1 + r.definition.exit.targetPct / 100) : null;
  const stop = buy !== null && r.definition.exit.stopLossPct !== null ? buy * (1 - r.definition.exit.stopLossPct / 100) : null;
  // The best point within the longest window measured (when it's after the sale, it's what the exit left behind).
  const best = (() => {
    if (buyI === undefined) return null;
    for (let w = r.windows.length - 1; w >= 0; w--) {
      const m = t.moves[w];
      if (m) return { i: buyI + m.peakDay - 1, pct: m.risePct, label: r.windows[w]!.label };
    }
    return null;
  })();

  const plotW = Math.max(100, width - PAD.left - PAD.right);
  const band = plotW / Math.max(1, n);
  const x = (i: number) => PAD.left + i * band + band / 2;
  const body = Math.max(1.2, Math.min(9, band * 0.62));
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) (lo = Math.min(lo, c.low)), (hi = Math.max(hi, c.high));
  for (const v of [target, stop]) if (v !== null && n) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  const tk = n ? ticks(lo, hi, 6) : [0, 1];
  const ylo = Math.min(lo, tk[0]!);
  const yhi = Math.max(hi, tk.at(-1)!);
  const y = (v: number) => PAD.top + (1 - (v - ylo) / (yhi - ylo || 1)) * PRICE_H;
  const height = PAD.top + PRICE_H + PAD.bottom;
  const bottom = PAD.top + PRICE_H;
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 90))));
  const h = hover !== null ? candles[hover] : null;
  const tipLeft = hover !== null ? Math.min(width - 220, Math.max(0, x(hover) - 110)) : 0;
  const levels = [
    buy !== null ? { v: buy, label: `Buy ${fmt(buy)}`, color: ACCENT } : null,
    target !== null ? { v: target, label: `Target +${r.definition.exit.targetPct}%`, color: MUTED } : null,
    stop !== null ? { v: stop, label: `Stop −${r.definition.exit.stopLossPct}%`, color: MUTED } : null,
  ].filter((l): l is { v: number; label: string; color: string } => l !== null);

  return (
    <div className="card p-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-sm font-semibold text-slate-100">{t.symbol}</span>
        <span className="text-slate-500">{t.name}</span>
        <ChartLink symbol={t.symbol} tf={r.definition.timeframe} when={shortDate(t.signalDate)} />
        <span className="text-slate-400">
          Triggered {shortDate(t.signalDate)}
          {t.entryDate && buy !== null ? ` · bought ${shortDate(t.entryDate)} at ₹${fmt(buy)}` : ' · not bought'}
        </span>
        {t.trade && (
          <span className="text-slate-400">
            · peak <span className="font-semibold text-slate-100">{pct(t.trade.peakPct, 1)}</span> on day {t.trade.peakDay} · {t.trade.exitReason === 'END' ? `still held on ${shortDate(t.trade.exitDate)} at` : `sold ${shortDate(t.trade.exitDate)} (${REASON[t.trade.exitReason] ?? t.trade.exitReason}) at`} <span className="font-semibold text-slate-100">{pct(t.trade.resultPct, 1)}</span>
          </span>
        )}
        <Tooltip content={{ title: 'Close the chart', body: 'Back to the list of triggers.' }} className="ml-auto">
          <button type="button" aria-label="Close the chart" className="btn-ghost px-1.5 py-1" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
      <div ref={box} className="relative w-full select-none">
        {q.isLoading && (
          <p className="flex items-center gap-2 py-10 text-xs text-slate-500">
            <InlineSpinner /> Loading {t.symbol}’s candles…
          </p>
        )}
        {q.error && <p className="py-6 text-xs text-bear">{(q.error as Error).message}</p>}
        {n > 0 && width > 0 && (
          <svg
            role="img"
            aria-label={`${t.symbol}: candles around the trigger on ${t.signalDate}, the buy, the peak and the sale`}
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const b = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
              const i = Math.floor((e.clientX - b.left - PAD.left) / band);
              setHover(i >= 0 && i < n ? i : null);
            }}
          >
            {/* The trade, buy to sale */}
            {buyI !== undefined && (exitI ?? buyI) >= buyI && <rect x={x(buyI) - band / 2} y={PAD.top} width={((exitI ?? n - 1) - buyI + 1) * band} height={PRICE_H} fill={ACCENT} opacity={0.07} />}
            {/* Price grid */}
            {tk.map((v) => (
              <g key={`g${v}`}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth={0.6} />
                <text x={width - PAD.right + 6} y={y(v) + 3} fontSize="10" fill={MUTED}>
                  {fmt(v)}
                </text>
              </g>
            ))}
            {/* The windows after the buy */}
            {buyI !== undefined &&
              r.windows.map((w) => {
                const i = buyI + w.days - 1;
                if (i >= n) return null;
                return (
                  <g key={w.key}>
                    <line x1={x(i)} x2={x(i)} y1={PAD.top - 12} y2={bottom} stroke={MUTED} strokeWidth={0.7} strokeDasharray="2 3" />
                    <text x={x(i)} y={PAD.top - 15} fontSize="10" fill={MUTED} textAnchor="middle">
                      {w.label}
                    </text>
                  </g>
                );
              })}
            {/* Buy / target / stop levels */}
            {levels.map((l) => (
              <g key={l.label}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(l.v)} y2={y(l.v)} stroke={l.color} strokeWidth={0.9} strokeDasharray="6 4" />
                <text x={PAD.left + 4} y={y(l.v) - 3} fontSize="10" fontWeight="600" fill={l.color} stroke="rgb(var(--ink-900))" strokeWidth={3} paintOrder="stroke">
                  {l.label}
                </text>
              </g>
            ))}
            {/* Candles */}
            {candles.map((c, i) => {
              const color = c.close >= c.open ? UP : DOWN;
              return (
                <g key={c.date}>
                  <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth={1} />
                  <rect x={x(i) - body / 2} y={Math.min(y(c.open), y(c.close))} width={body} height={Math.max(1, Math.abs(y(c.open) - y(c.close)))} fill={color} />
                </g>
              );
            })}
            {/* The signal close */}
            {sig !== undefined && <circle cx={x(sig)} cy={y(candles[sig]!.close)} r={3} fill="none" stroke={ACCENT} strokeWidth={1.5} />}
            {/* Buy marker under the buy candle */}
            {buyI !== undefined && (
              <g>
                <path d={`M${x(buyI)},${y(candles[buyI]!.low) + 5}l5,8h-10z`} fill={ACCENT} />
                <text x={x(buyI)} y={y(candles[buyI]!.low) + 24} fontSize="10" fontWeight="600" fill={ACCENT} textAnchor="middle">
                  Buy
                </text>
              </g>
            )}
            {/* The best point in the longest window (when it isn't the trade's own peak) */}
            {best && best.i < n && best.i !== peakI && (
              <g>
                <path d={`M${x(best.i)},${y(candles[best.i]!.high) - 6}l4,-4l4,4l-4,4z`} transform={`translate(-4,0)`} fill="none" stroke={PEAK} strokeWidth={1.4} />
                <text x={x(best.i)} y={y(candles[best.i]!.high) - 14} fontSize="10" fontWeight="600" fill={PEAK} textAnchor={x(best.i) > width - PAD.right - 80 ? 'end' : 'middle'}>
                  {pct(best.pct, 1)} best in {best.label}
                </text>
              </g>
            )}
            {/* The trade's peak */}
            {peakI !== undefined && t.trade && (
              <g>
                <circle cx={x(peakI)} cy={y(candles[peakI]!.high) - 6} r={3.5} fill={PEAK} />
                <text x={x(peakI)} y={y(candles[peakI]!.high) - 13} fontSize="10" fontWeight="600" fill={PEAK} textAnchor={x(peakI) > width - PAD.right - 80 ? 'end' : 'middle'}>
                  {pct(t.trade.peakPct, 1)} peak
                </text>
              </g>
            )}
            {/* The sale */}
            {exitI !== undefined && t.trade && t.trade.exitReason !== 'END' && (
              <g>
                <path d={`M${x(exitI)},${y(candles[exitI]!.low) + 13}l-5,-8h10z`} fill={TEXT} />
                <text x={x(exitI)} y={y(candles[exitI]!.low) + 24} fontSize="10" fontWeight="600" fill={TEXT} textAnchor={x(exitI) > width - PAD.right - 80 ? 'end' : 'middle'}>
                  Sold {pct(t.trade.resultPct, 1)}
                </text>
              </g>
            )}
            {/* Time axis */}
            {candles.map((c, i) =>
              i % every === 0 ? (
                <text key={`t${c.date}`} x={x(i)} y={height - 6} fontSize="10" fill={MUTED} textAnchor="middle">
                  {shortDate(c.date).replace(/ \d{4}$/, i === 0 || c.date.slice(0, 4) !== candles[i - every]?.date.slice(0, 4) ? ` ${c.date.slice(2, 4)}` : '')}
                </text>
              ) : null,
            )}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={bottom} stroke={MUTED} strokeWidth={0.6} />}
          </svg>
        )}
        {h && (
          <div className="pointer-events-none absolute top-1 z-10 w-[220px] rounded-md border border-ink-700 bg-ink-900/95 px-2.5 py-1.5 text-[11px] shadow-lg" style={{ left: tipLeft }}>
            <p className="font-semibold text-slate-200">
              {shortDate(h.date)}
              {hover === sig ? ' · triggered' : hover === buyI ? ' · bought' : hover === peakI ? ' · peak' : hover === exitI ? ' · sold' : ''}
            </p>
            <p className="tabular-nums text-slate-400">
              O {fmt(h.open)} · H {fmt(h.high)} · L {fmt(h.low)} · C {fmt(h.close)}
            </p>
            {buy !== null && buyI !== undefined && hover! >= buyI && (
              <p className="tabular-nums text-slate-400">
                Day {hover! - buyI + 1} · high {pct((h.high / buy - 1) * 100, 1)} · close {pct((h.close / buy - 1) * 100, 1)} vs the buy
              </p>
            )}
          </div>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <Tooltip content={E.rise.chartLegend}>
          <span className="cursor-help">
            <span style={{ color: ACCENT }}>○</span> triggered · <span style={{ color: ACCENT }}>▲</span> buy (next open) · shaded = held until your exit · <span style={{ color: PEAK }}>●</span> highest while held · <span style={{ color: PEAK }}>◇</span> highest in the longest window · dotted lines = 1W … 6M after the buy
          </span>
        </Tooltip>
        {t.moves.some(Boolean) && (
          <span className="tabular-nums">
            {r.windows.map((w, i) => (t.moves[i] ? `${w.label} ${pct(t.moves[i]!.risePct, 1)}` : null)).filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
    </div>
  );
}
