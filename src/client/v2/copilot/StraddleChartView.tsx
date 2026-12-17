'use client';

/**
 * One straddle pair on a chart, minute by minute (15 minutes either side of the trade):
 *   index        its close, the strike sold (dashed)
 *   CE / PE      each leg's premium, where it was sold and its stop loss (sold + stop, in points or %), the buy-back marked
 *   both legs    CE + PE together, the premium collected and the target level (collected − target)
 * The trade's span is shaded; hovering shows every value at that minute.
 */
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { StraddleChart, StraddlePoint } from '@/shared/v2/straddle';
import { STRADDLE_EXIT_TEXT, straddleStopPrice, straddleTargetPoints, straddleTrailStop, straddleValueText } from '@/shared/v2/straddle';
import { Badge, Card } from '../../components/ui';
import { istClock } from '../format';
import { niceTicks } from '../paper/EquityChart';
import { useWidth } from '../paper/charts';
import { pnlClass } from '../paper/money';
import { copilotApi } from './api';
import { num, signedInr, STARS } from './hide';

const CE = 'rgb(var(--leg-ce))';
const PE = 'rgb(var(--leg-pe))';
const IDX = 'rgb(var(--accent))';
const SUM = 'rgb(var(--slate-300))';
const PAD = { l: 56, r: 12, t: 8, b: 4 };

type Line = { points: Array<{ t: number; v: number }>; color: string; width?: number };
type Level = { v: number; color: string; label: string; dash?: string };

export function StraddleChartView({ jobId, index, count, onIndex, onClose, hidden }: { jobId: string; index: number; count: number; onIndex: (n: number) => void; onClose: () => void; hidden: boolean }) {
  const q = useQuery({ queryKey: ['straddle-chart', jobId, index], queryFn: () => copilotApi.straddleChart(jobId, index), staleTime: Infinity });
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box, 320);
  const [hover, setHover] = useState<number | null>(null);
  const d = q.data;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost px-1.5 py-1" disabled={index <= 0} onClick={() => onIndex(index - 1)} aria-label="Earlier pair">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" className="btn-ghost px-1.5 py-1" disabled={index >= count - 1} onClick={() => onIndex(index + 1)} aria-label="Later pair">
          <ChevronRight className="h-4 w-4" />
        </button>
        <span className="text-xs text-slate-500">
          Pair {index + 1} of {count}
        </span>
        {d && <Header d={d} />}
        <button type="button" className="btn-ghost ml-auto px-1.5 py-1" onClick={onClose} aria-label="Close chart">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div ref={box}>
        {q.isLoading && <p className="py-16 text-center text-sm text-slate-500">Loading the minutes of this pair…</p>}
        {q.error && <p className="py-8 text-center text-sm text-bear">{(q.error as Error).message}</p>}
        {d && <Charts d={d} width={width} hover={hover} setHover={setHover} hidden={hidden} />}
      </div>
    </Card>
  );
}

function Header({ d }: { d: StraddleChart }) {
  const c = d.cycle;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
      <span className="font-medium">{c.day}</span>
      <span>
        {istClock(c.entryAt / 1000)} → {istClock(c.exitAt / 1000)}
      </span>
      <span className="text-slate-500">
        strike {c.strike} · expiry {c.expiry}
      </span>
      <Badge tone={c.reason === 'TARGET' ? 'bull' : c.reason === 'TIME' ? 'default' : c.reason === 'TRAIL' ? 'warn' : 'bear'}>
        {c.trailed ? `${c.trailed === 'CE' ? 'PE' : 'CE'} SL → ${c.trailed} ${STRADDLE_EXIT_TEXT[c.reason].toLowerCase()}` : STRADDLE_EXIT_TEXT[c.reason]}
      </Badge>
      <span className={`font-medium tabular-nums ${pnlClass(c.points)}`}>
        {c.points > 0 ? '+' : ''}
        {c.points.toFixed(1)} pts
      </span>
      <span className={`font-medium tabular-nums ${pnlClass(c.netRs)}`}>{signedInr(c.netRs)}</span>
    </div>
  );
}

function Charts({ d, width, hover, setHover, hidden }: { d: StraddleChart; width: number; hover: number | null; setHover: (t: number | null) => void; hidden: boolean }) {
  const c = d.cycle;
  const times = [...new Set([...d.spot, ...d.ce, ...d.pe].map((p) => p.t))].sort((a, b) => a - b);
  if (times.length < 2) return <p className="py-8 text-center text-sm text-slate-500">No minutes to draw for this pair.</p>;
  const t0 = times[0]!;
  const t1 = times.at(-1)! + 60;
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (width - PAD.l - PAD.r);
  const inSec = c.entryAt / 1000;
  const outSec = c.exitAt / 1000;

  const line = (pts: StraddlePoint[]) => pts.map((p) => ({ t: p.t + 60, v: p.c }));
  // Both legs together: on the minutes both traded (a leg's last close carried).
  const sum: Array<{ t: number; v: number }> = [];
  let ceLast: number | null = null;
  let peLast: number | null = null;
  const ceBy = new Map(d.ce.map((p) => [p.t, p.c]));
  const peBy = new Map(d.pe.map((p) => [p.t, p.c]));
  for (const t of times) {
    ceLast = ceBy.get(t) ?? ceLast;
    peLast = peBy.get(t) ?? peLast;
    if (ceLast !== null && peLast !== null) sum.push({ t: t + 60, v: ceLast + peLast });
  }
  const sold = c.ceIn + c.peIn;
  const ceStop = straddleStopPrice(c.ceIn, d.stopLoss, d.stopLossUnit);
  const peStop = straddleStopPrice(c.peIn, d.stopLoss, d.stopLossUnit);
  const targetPts = d.target === null ? null : straddleTargetPoints(sold, d.target, d.targetUnit);
  // The kept leg's trailing stop, minute by minute, as the backtest moved it (from its close when the other was stopped).
  const trailLine: Array<{ t: number; v: number }> = [];
  const stopSec = c.stopAt ? c.stopAt / 1000 : null;
  if (c.trailed && d.trail && stopSec !== null) {
    const bars = c.trailed === 'CE' ? d.ce : d.pe;
    const cap = c.trailed === 'CE' ? ceStop : peStop;
    const first = bars.find((b) => b.t + 60 === stopSec);
    if (first) {
      let lowest = first.c;
      let stop = straddleTrailStop(lowest, cap, d.trail.amount, d.trail.unit);
      for (const b of bars) {
        if (b.t < stopSec || b.t >= outSec) continue;
        trailLine.push({ t: b.t, v: stop }, { t: b.t + 60, v: stop });
        lowest = Math.min(lowest, b.l);
        stop = Math.min(stop, straddleTrailStop(lowest, cap, d.trail.amount, d.trail.unit));
      }
    }
  }
  const ceOutSec = c.trailed === 'PE' && stopSec !== null ? stopSec : outSec;
  const peOutSec = c.trailed === 'CE' && stopSec !== null ? stopSec : outSec;

  const at = (pts: StraddlePoint[], t: number) => {
    let v: number | null = null;
    for (const p of pts) {
      if (p.t > t) break;
      v = p.c;
    }
    return v;
  };
  const hv = hover === null ? null : { spot: at(d.spot, hover), ce: at(d.ce, hover), pe: at(d.pe, hover) };
  const show = (v: number | null, digits = 1) => (v === null ? '—' : num(v, digits));

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const t = t0 + ((px - PAD.l) / (width - PAD.l - PAD.r)) * (t1 - t0);
    if (t < t0 || t > t1) return setHover(null);
    setHover(times.reduce((b, m) => (Math.abs(m - t) < Math.abs(b - t) ? m : b), times[0]!));
  };
  const common = { width, x, t0, t1, inSec, outSec, hover, onMove, onLeave: () => setHover(null), hidden };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span>{hover === null ? 'Hover the chart for each minute' : `${istClock(hover)}–${istClock(hover + 60)}`}</span>
        {hv && (
          <>
            <span style={{ color: IDX }}>Index {show(hv.spot, 1)}</span>
            <span style={{ color: CE }}>CE {show(hv.ce)}</span>
            <span style={{ color: PE }}>PE {show(hv.pe)}</span>
            <span>Both {hv.ce !== null && hv.pe !== null ? num(hv.ce + hv.pe) : '—'}</span>
          </>
        )}
      </div>
      <Panel title="Index" height={120} {...common} lines={[{ points: line(d.spot), color: IDX }]} levels={[{ v: c.strike, color: IDX, label: `strike ${c.strike}`, dash: '4 3' }]} />
      <Panel
        title={`CE ${c.ceSymbol} · PE ${c.peSymbol}`}
        height={200}
        {...common}
        lines={[
          { points: line(d.ce), color: CE },
          { points: line(d.pe), color: PE },
          ...(trailLine.length ? [{ points: trailLine, color: 'rgb(var(--warn))', width: 1.25 }] : []),
        ]}
        levels={[
          { v: c.ceIn, color: CE, label: 'CE sold', dash: '2 3' },
          { v: ceStop, color: CE, label: 'CE stop', dash: '6 3' },
          { v: c.peIn, color: PE, label: 'PE sold', dash: '2 3' },
          { v: peStop, color: PE, label: 'PE stop', dash: '6 3' },
        ]}
        marks={[
          { t: inSec, v: c.ceIn, color: CE },
          { t: inSec, v: c.peIn, color: PE },
          { t: ceOutSec, v: c.ceOut, color: CE, out: true },
          { t: peOutSec, v: c.peOut, color: PE, out: true },
        ]}
      />
      <Panel
        title="Both legs together (premium to buy back)"
        height={120}
        {...common}
        lines={[{ points: sum, color: SUM }]}
        levels={[{ v: sold, color: SUM, label: 'collected', dash: '2 3' }, ...(targetPts !== null ? [{ v: sold - targetPts, color: 'rgb(var(--bull))', label: 'target', dash: '6 3' }] : [])]}
      />
      <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-slate-500">
        <span>Shaded: the trade. ● sold · ◆ bought back.</span>
        <span>Dotted: where each leg was sold · dashed: its stop loss (sold + {straddleValueText(d.stopLoss, d.stopLossUnit)}){targetPts !== null ? ` · green: target (${straddleValueText(d.target, d.targetUnit)}${d.targetUnit === 'PCT' ? ` = ${targetPts} pts` : ''})` : ''}{trailLine.length && d.trail ? ` · amber: ${c.trailed}’s trailing stop (${straddleValueText(d.trail.amount, d.trail.unit)} above its low)` : ''}.</span>
      </div>
    </div>
  );
}

function Panel(p: {
  title: string;
  height: number;
  width: number;
  x: (t: number) => number;
  t0: number;
  t1: number;
  inSec: number;
  outSec: number;
  hover: number | null;
  onMove: (e: React.MouseEvent<SVGSVGElement>) => void;
  onLeave: () => void;
  hidden: boolean;
  lines: Line[];
  levels: Level[];
  marks?: Array<{ t: number; v: number; color: string; out?: boolean }>;
}) {
  const H = p.height;
  const vals = [...p.lines.flatMap((l) => l.points.map((q) => q.v)), ...p.levels.map((l) => l.v), ...(p.marks ?? []).map((m) => m.v)];
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const padV = (hi - lo || Math.abs(hi) * 0.01 || 1) * 0.08;
  lo -= padV;
  hi += padV;
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const ticks = niceTicks(lo, hi).filter((v) => v >= lo && v <= hi);
  const path = (pts: Line['points']) => pts.map((q, i) => `${i ? 'L' : 'M'}${p.x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join('');
  return (
    <div>
      <div className="text-[11px] text-slate-500">{p.title}</div>
      <svg width={p.width} height={H} onMouseMove={p.onMove} onMouseLeave={p.onLeave} className="block">
        <rect x={p.x(p.inSec)} y={PAD.t} width={Math.max(1, p.x(p.outSec) - p.x(p.inSec))} height={H - PAD.t - PAD.b} fill="rgb(var(--accent))" opacity={0.07} />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={p.width - PAD.r} y1={y(v)} y2={y(v)} stroke="rgb(var(--ink-800))" />
            <text x={PAD.l - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="rgb(var(--slate-500))">
              {p.hidden ? STARS : v.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
            </text>
          </g>
        ))}
        {p.levels.map((l) => (
          <g key={l.label}>
            <line x1={PAD.l} x2={p.width - PAD.r} y1={y(l.v)} y2={y(l.v)} stroke={l.color} strokeDasharray={l.dash} opacity={0.7} />
            <text x={p.width - PAD.r - 2} y={y(l.v) - 3} textAnchor="end" fontSize={9} fill={l.color}>
              {l.label}
            </text>
          </g>
        ))}
        {p.lines.map((l, i) => (
          <path key={i} d={path(l.points)} fill="none" stroke={l.color} strokeWidth={l.width ?? 1.5} />
        ))}
        {(p.marks ?? []).map((m, i) =>
          m.out ? (
            <rect key={i} x={p.x(m.t) - 4} y={y(m.v) - 4} width={8} height={8} transform={`rotate(45 ${p.x(m.t)} ${y(m.v)})`} fill={m.color} stroke="rgb(var(--ink-900))" />
          ) : (
            <circle key={i} cx={p.x(m.t)} cy={y(m.v)} r={4} fill={m.color} stroke="rgb(var(--ink-900))" />
          ),
        )}
        {p.hover !== null && <line x1={p.x(p.hover + 60)} x2={p.x(p.hover + 60)} y1={PAD.t} y2={H - PAD.b} stroke="rgb(var(--slate-500))" strokeDasharray="2 2" />}
      </svg>
    </div>
  );
}
