'use client';

/**
 * The Co-pilot's short-straddle backtest: sell the ATM CE + PE, a stop loss per leg that closes both, a combined
 * target, re-entry at the new ATM, square-off by a set time — tested on past days, with a grid of stop / target
 * pairs side by side so they can be chosen from the numbers. Runs as a background job (the page polls it).
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Play, Square } from 'lucide-react';
import type { StraddleCycle, StraddleDay, StraddleJob, StraddleParamsInput, StraddleResult, StraddleSummary, StraddleUnit } from '@/shared/v2/straddle';
import { STRADDLE_EXIT_TEXT, straddleValueText } from '@/shared/v2/straddle';
import { Cell, NumberInput } from '../../components/form';
import { Badge, Card, EmptyState, Section, Segmented, StatCard } from '../../components/ui';
import { v2Api } from '../api';
import { daysAgo, istStampMs } from '../format';
import { EquityChart } from '../paper/EquityChart';
import { pnlClass } from '../paper/money';
import { copilotApi } from './api';
import { StraddleChartView } from './StraddleChartView';
import { inr, num, signedInr, useFiguresHidden } from './hide';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clock = (ms: number) => istStampMs(ms).slice(-5);
/** How a pair ended; with a trailed leg, which leg was stopped first. */
const exitText = (c: StraddleCycle) => (c.trailed ? `${c.trailed === 'CE' ? 'PE' : 'CE'} SL → ${c.trailed} ${STRADDLE_EXIT_TEXT[c.reason].toLowerCase()}` : STRADDLE_EXIT_TEXT[c.reason]);
const pts = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

type Form = Required<Omit<StraddleParamsInput, 'gridStops' | 'gridTargets'>> & { gridStops: string; gridTargets: string };

const DEFAULT_FORM: Form = {
  productId: 'NSE:NIFTY',
  from: daysAgo(91),
  to: daysAgo(1),
  entryTime: '09:20',
  lastEntryTime: '14:30',
  squareOffTime: '14:45',
  stopLoss: 30,
  stopLossUnit: 'POINTS',
  target: 60,
  targetUnit: 'POINTS',
  onLegStop: 'CLOSE_BOTH',
  trail: 20,
  trailUnit: 'POINTS',
  afterStop: 'REENTER',
  afterTarget: 'REENTER',
  maxEntriesPerDay: 0,
  lots: 1,
  slippage: 0.5,
  expiryDay: 'SAME',
  weekdays: [1, 2, 3, 4, 5],
  gridStops: '20, 30, 40, 50, 60, 80',
  gridTargets: '30, 40, 60, 80, 100, none',
};

/** Starting values when the unit is switched: the old numbers mean something else in the new unit. */
const UNIT_DEFAULTS: Record<StraddleUnit, { stopLoss: number; gridStops: string; target: number; gridTargets: string }> = {
  POINTS: { stopLoss: 30, gridStops: DEFAULT_FORM.gridStops, target: 60, gridTargets: DEFAULT_FORM.gridTargets },
  PCT: { stopLoss: 30, gridStops: '20, 25, 30, 40, 50, 75', target: 30, gridTargets: '20, 30, 40, 50, 60, none' },
};

const UNIT_HELP = {
  stop: {
    POINTS: { title: 'Points', body: 'A leg is stopped when its premium rises this many points above where it was sold (sold 100, SL 30 → stop at 130).' },
    PCT: { title: 'Percent', body: 'A leg is stopped when its premium rises this % above where it was sold (sold 100, SL 30% → stop at 130; sold 60 → stop at 78).' },
  },
  target: {
    POINTS: { title: 'Points', body: 'Both legs together have made this many points.' },
    PCT: { title: 'Percent', body: 'Both legs together have made this % of the premium collected (CE 100 + PE 90 collected, target 30% → 57 points). Under 100%.' },
  },
  trail: {
    POINTS: { title: 'Points', body: 'The kept leg’s stop sits this many points above its lowest price since the other leg was stopped (lowest 40, trail 15 → stop at 55).' },
    PCT: { title: 'Percent', body: 'The kept leg’s stop sits this % above its lowest price since the other leg was stopped (lowest 40, trail 25% → stop at 50).' },
  },
} as const;

/** A trail value's starting number in each unit. */
const TRAIL_DEFAULT: Record<StraddleUnit, number> = { POINTS: 20, PCT: 25 };

const numbers = (s: string) => s.split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n > 0);
const targets = (s: string) => s.split(/[\s,]+/).filter(Boolean).map((t) => (/^(none|no|-|—)$/i.test(t) ? null : Number(t))).filter((n) => n === null || (Number.isFinite(n) && n > 0)) as Array<number | null>;

export function StraddleTab() {
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const hidden = useFiguresHidden();

  const upstox = useQuery({ queryKey: ['upstox-status'], queryFn: v2Api.optionsStatus, refetchInterval: 60_000 });
  const products = useQuery({ queryKey: ['v2-products', 'INDEX'], queryFn: () => v2Api.products({ kind: 'INDEX', limit: 200 }) });
  const indexes = (products.data ?? []).filter((p) => p.market !== 'MCX' && p.hasOptions);

  // Pick up the last run (after a reload or coming back to the tab).
  const latest = useQuery({ queryKey: ['straddle-latest'], queryFn: copilotApi.latestStraddle, enabled: jobId === null, staleTime: Infinity });
  useEffect(() => {
    if (jobId === null && latest.data?.job) {
      setJobId(latest.data.job.id);
      if (latest.data.job.result) {
        const p = latest.data.job.result.params;
        setForm({
          ...p,
          stopLossUnit: p.stopLossUnit ?? 'POINTS',
          targetUnit: p.targetUnit ?? 'POINTS',
          onLegStop: p.onLegStop ?? 'CLOSE_BOTH',
          trail: p.trail ?? 20,
          trailUnit: p.trailUnit ?? 'POINTS',
          gridStops: p.gridStops.join(', '), gridTargets: p.gridTargets.map((t) => (t === null ? 'none' : t)).join(', ') });
      }
    }
  }, [latest.data, jobId]);

  const job = useQuery({
    queryKey: ['straddle-job', jobId],
    queryFn: () => copilotApi.straddleJob(jobId!),
    enabled: jobId !== null,
    refetchInterval: (q) => ((q.state.data as StraddleJob | undefined)?.status === 'RUNNING' ? 1_000 : false),
  });
  const j = job.data;
  const running = j?.status === 'RUNNING';

  const run = async (over: Partial<Form> = {}) => {
    const f = { ...form, ...over };
    setForm(f);
    setError(null);
    setStarting(true);
    try {
      const started = await copilotApi.startStraddle({ ...f, gridStops: numbers(f.gridStops), gridTargets: targets(f.gridTargets) });
      setJobId(started.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const loginUpstox = () => {
    sessionStorage.setItem('upstox-return', '/copilot?tab=straddle');
    window.location.href = v2Api.upstoxLoginUrl;
  };

  const time = (k: 'entryTime' | 'lastEntryTime' | 'squareOffTime', label: string, body: string) => (
    <Cell label={label} help={{ title: label, body }}>
      <input type="time" className="input w-28" value={form[k]} onChange={(e) => set(k, e.target.value)} />
    </Cell>
  );

  return (
    <div className="space-y-4">
      {upstox.data && !upstox.data.connected && (
        <Card className="flex flex-wrap items-center gap-3 border-warn/40">
          <span className="text-sm text-warn">Upstox isn’t logged in — the past option prices (expired contracts) come from Upstox.</span>
          <span className="text-xs text-slate-500">{upstox.data.lastError ?? 'Upstox ends every login at 3:30 AM, so log in once a day before running.'}</span>
          <button type="button" className="btn-primary ml-auto text-xs" onClick={loginUpstox}>
            Log in to Upstox
          </button>
        </Card>
      )}

      <Section
        title="Short straddle — sell ATM CE + PE"
        help={{
          title: 'How it is tested',
          body: 'At the entry time the ATM call and put (strike nearest the index) of the nearest expiry are sold. If either leg’s premium rises by the stop loss, that leg is bought back at the stop and the other leg in the same minute. If the two legs together have made the target, both are bought back. After a stop (and a target, if chosen) a new ATM pair is sold in the same minute. Everything is bought back at the square-off time.',
          note: '1-minute candles: the index from Kite, every option as it was listed then (expired contracts included) from Upstox — about the last six months. Charges (brokerage, STT, exchange, GST, stamp) and slippage are taken off.',
        }}
        actions={
          running ? (
            <button type="button" className="btn-ghost text-xs" onClick={() => jobId && copilotApi.cancelStraddle(jobId).then(() => job.refetch())}>
              <Square className="h-3.5 w-3.5" /> Cancel
            </button>
          ) : (
            <button type="button" className="btn-primary text-xs" disabled={starting || !upstox.data?.connected || form.weekdays.length === 0} onClick={() => run()}>
              <Play className="h-3.5 w-3.5" /> {starting ? 'Starting…' : 'Run backtest'}
            </button>
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Cell label="Index" help={{ title: 'Index', body: 'NSE / BSE indices with options. (MCX isn’t available: Upstox keeps no expired MCX contracts.)' }}>
            <select className="input" value={form.productId} onChange={(e) => set('productId', e.target.value)}>
              {(indexes.length ? indexes : [{ id: 'NSE:NIFTY', symbol: 'NIFTY' }]).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.symbol}
                </option>
              ))}
            </select>
          </Cell>
          <Cell label="Period" help={{ title: 'Period', body: 'Trading days from – to. Upstox keeps about six months of expired contracts.' }}>
            <input type="date" className="input w-36" value={form.from} onChange={(e) => set('from', e.target.value)} />
            <input type="date" className="input w-36" value={form.to} onChange={(e) => set('to', e.target.value)} />
          </Cell>
          <Cell label="Quick period" help={{ title: 'Quick period', body: 'Up to yesterday.' }}>
            {[
              ['1M', 30],
              ['3M', 91],
              ['6M', 182],
            ].map(([l, d]) => (
              <button key={l} type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setForm((f) => ({ ...f, from: daysAgo(d as number), to: daysAgo(1) }))}>
                {l}
              </button>
            ))}
          </Cell>
          <Cell
            label="Days to trade"
            className="sm:col-span-2"
            help={{ title: 'Days to trade', body: 'Click a day to trade it (filled) or skip it (empty). Skipped days aren’t tested at all — compare the “By weekday” table to see which days to avoid.', note: 'Sat / Sun only matter on a special session (e.g. Budget day, Muhurat).' }}
          >
            {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
              const on = form.weekdays.includes(wd);
              return (
                <button
                  key={wd}
                  type="button"
                  aria-pressed={on}
                  className={`w-11 rounded border px-1.5 py-1 text-xs ${on ? 'border-accent bg-accent text-white' : 'border-ink-700 bg-ink-800 text-slate-500 line-through'}`}
                  onClick={() => set('weekdays', on ? form.weekdays.filter((d) => d !== wd) : [...form.weekdays, wd].sort())}
                >
                  {WEEKDAYS[wd]}
                </button>
              );
            })}
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => set('weekdays', [1, 2, 3, 4, 5])}>
              Mon–Fri
            </button>
          </Cell>
          <Cell label="Expiry" help={{ title: 'Which expiry', body: 'The nearest expiry. On the expiry day itself: trade that day’s expiry (premiums small, moves fast), or the next one.' }}>
            <Segmented
              label="Expiry day"
              value={form.expiryDay}
              onChange={(v) => set('expiryDay', v)}
              options={[
                { value: 'SAME', label: 'Nearest', help: { title: 'Nearest', body: 'On the expiry day, that day’s expiry.' } },
                { value: 'NEXT', label: 'Next on expiry day', help: { title: 'Next on expiry day', body: 'On the expiry day, the following expiry.' } },
              ]}
            />
          </Cell>

          {time('entryTime', 'First entry', 'The first pair is sold at the close of the minute ending at this time.')}
          {time('lastEntryTime', 'No new entry after', 'No new pair (or re-entry) after this time.')}
          {time('squareOffTime', 'Square off', 'Everything still open is bought back at this time.')}
          <Cell label="Lots" help={{ title: 'Lots', body: 'Lots per leg (the lot size of each expiry is used).' }}>
            <NumberInput label="Lots" className="input w-20" min={1} max={100} value={form.lots} onChange={(n) => set('lots', n)} />
          </Cell>

          <Cell
            label={`Stop loss (${form.stopLossUnit === 'PCT' ? '% of premium' : 'points'} / leg)`}
            help={{ title: 'Stop loss', body: 'Per leg, in points or in % of the premium that leg was sold at. When a leg’s premium rises that much above where it was sold, that leg is bought back there and the other leg at once.' }}
          >
            <div className="flex items-center gap-2">
              <NumberInput label="Stop loss" className="input w-20" min={1} max={2000} value={form.stopLoss} onChange={(n) => set('stopLoss', n)} />
              <Segmented
                label="Stop loss in"
                value={form.stopLossUnit}
                onChange={(u) => u !== form.stopLossUnit && setForm((f) => ({ ...f, stopLossUnit: u, stopLoss: UNIT_DEFAULTS[u].stopLoss, gridStops: UNIT_DEFAULTS[u].gridStops }))}
                options={[
                  { value: 'POINTS', label: 'Points', help: UNIT_HELP.stop.POINTS },
                  { value: 'PCT', label: '%', help: UNIT_HELP.stop.PCT },
                ]}
              />
            </div>
          </Cell>
          <Cell
            label={`Target (${form.targetUnit === 'PCT' ? '% of collected' : 'points'}, both legs)`}
            help={{ title: 'Target', body: 'Both legs together: (CE sold − CE now) + (PE sold − PE now), in points or in % of the premium collected (CE sold + PE sold). Empty = no target (stop or square-off only).' }}
          >
            <div className="flex items-center gap-2">
              <input
                type="number"
                className="input w-20"
                min={1}
                max={form.targetUnit === 'PCT' ? 99 : undefined}
                placeholder="none"
                value={form.target ?? ''}
                onChange={(e) => set('target', e.target.value === '' ? null : Math.max(1, Number(e.target.value)))}
              />
              <Segmented
                label="Target in"
                value={form.targetUnit}
                onChange={(u) => u !== form.targetUnit && setForm((f) => ({ ...f, targetUnit: u, target: f.target === null ? null : UNIT_DEFAULTS[u].target, gridTargets: UNIT_DEFAULTS[u].gridTargets }))}
                options={[
                  { value: 'POINTS', label: 'Points', help: UNIT_HELP.target.POINTS },
                  { value: 'PCT', label: '%', help: UNIT_HELP.target.PCT },
                ]}
              />
            </div>
          </Cell>
          <Cell
            label="When one leg’s SL hits"
            help={{
              title: 'When one leg’s stop loss hits',
              body: 'Close both: the other leg is bought back in the same minute. Trail the other: only the stopped leg is bought back; the other stays open with a trailing stop that follows its lowest price and locks in its profit. If both legs hit their stop in the same minute, both are bought back.',
            }}
          >
            <Segmented
              label="When one leg’s stop loss hits"
              value={form.onLegStop}
              onChange={(v) => set('onLegStop', v)}
              options={[
                { value: 'CLOSE_BOTH', label: 'Close both', help: { title: 'Close both', body: 'Buy back the other leg at once (as before).' } },
                { value: 'TRAIL_OTHER', label: 'Trail the other', help: { title: 'Trail the other leg', body: 'Keep the other leg open with a trailing stop, set below.' } },
              ]}
            />
          </Cell>
          {form.onLegStop === 'TRAIL_OTHER' && (
            <Cell
              label={`Trail the other leg by (${form.trailUnit === 'PCT' ? '% of its low' : 'points'})`}
              help={{
                title: 'Trailing stop',
                body: 'From the minute the first leg is stopped, the kept leg’s stop sits this far above the lowest price it has made since, in points or in % of that lowest price. It only moves down, and never sits above the leg’s own stop loss. The pair ends when it is hit (then “after a stop” applies), at the target, or at the square-off.',
              }}
            >
              <div className="flex items-center gap-2">
                <NumberInput label="Trail" className="input w-20" min={0.5} max={2000} step={0.5} value={form.trail} onChange={(n) => set('trail', n)} />
                <Segmented
                  label="Trail in"
                  value={form.trailUnit}
                  onChange={(u) => u !== form.trailUnit && setForm((f) => ({ ...f, trailUnit: u, trail: TRAIL_DEFAULT[u] }))}
                  options={[
                    { value: 'POINTS', label: 'Points', help: UNIT_HELP.trail.POINTS },
                    { value: 'PCT', label: '%', help: UNIT_HELP.trail.PCT },
                  ]}
                />
              </div>
            </Cell>
          )}
          <Cell label="After a stop" help={{ title: 'After a stop loss', body: 'Sell a new ATM pair in the same minute, or stop for the day. With a trailing stop, this applies when the kept leg’s trailing stop is hit.' }}>
            <Segmented
              label="After a stop"
              value={form.afterStop}
              onChange={(v) => set('afterStop', v)}
              options={[
                { value: 'REENTER', label: 'Re-enter', help: { title: 'Re-enter', body: 'Sell the new ATM pair at once.' } },
                { value: 'STOP', label: 'Stop for day', help: { title: 'Stop for the day', body: 'No more pairs that day.' } },
              ]}
            />
          </Cell>
          <Cell label="After a target" help={{ title: 'After the target', body: 'Sell a new ATM pair in the same minute, or stop for the day.' }}>
            <Segmented
              label="After a target"
              value={form.afterTarget}
              onChange={(v) => set('afterTarget', v)}
              options={[
                { value: 'REENTER', label: 'Re-enter', help: { title: 'Re-enter', body: 'Sell the new ATM pair at once.' } },
                { value: 'STOP', label: 'Stop for day', help: { title: 'Stop for the day', body: 'No more pairs that day.' } },
              ]}
            />
          </Cell>

          <Cell label="Max pairs per day" help={{ title: 'Max pairs per day', body: 'Entries + re-entries per day at most. 0 = no limit (until the last-entry time).' }}>
            <NumberInput label="Max pairs per day" className="input w-20" min={0} max={50} value={form.maxEntriesPerDay} onChange={(n) => set('maxEntriesPerDay', n)} />
          </Cell>
          <Cell label="Slippage (points / fill)" help={{ title: 'Slippage', body: 'Points lost on every fill of every leg: sold this much lower, bought back this much higher. 0.5–1 is realistic for Nifty ATM.' }}>
            <NumberInput label="Slippage" className="input w-20" min={0} max={20} step={0.5} value={form.slippage} onChange={(n) => set('slippage', n)} />
          </Cell>
          <Cell label={`Compare stop losses (${form.stopLossUnit === 'PCT' ? '%' : 'points'})`} help={{ title: 'Grid: stop losses', body: 'Every stop loss here is tested with every target below, on the same days. Same unit as the stop loss above.' }}>
            <input className="input w-48" value={form.gridStops} onChange={(e) => set('gridStops', e.target.value)} />
          </Cell>
          <Cell label={`Compare targets (${form.targetUnit === 'PCT' ? '%' : 'points'})`} help={{ title: 'Grid: targets', body: 'Both legs together, in the same unit as the target above. “none” = no target.' }}>
            <input className="input w-48" value={form.gridTargets} onChange={(e) => set('gridTargets', e.target.value)} />
          </Cell>
        </div>
        {error && <p className="mt-3 text-sm text-bear">{error}</p>}
      </Section>

      {j && running && (
        <Card>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>{j.phase}</span>
            <span>{j.total > 1 ? `${Math.round((j.done / j.total) * 100)}%` : ''}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded bg-ink-800">
            <div className="h-full bg-accent transition-all" style={{ width: `${j.total > 0 ? (j.done / j.total) * 100 : 0}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-500">The first run fetches every option it trades from Upstox (a few minutes for three months); runs after that read from memory.</p>
        </Card>
      )}
      {j?.status === 'FAILED' && <p className="text-sm text-bear">Backtest failed: {j.error}</p>}
      {j?.status === 'CANCELLED' && <p className="text-sm text-slate-400">Cancelled.</p>}
      {j?.result && !running && <Results jobId={j.id} r={j.result} hidden={hidden} onPick={(stopLoss, target) => run({ stopLoss, target, stopLossUnit: j.result!.params.stopLossUnit ?? 'POINTS', targetUnit: j.result!.params.targetUnit ?? 'POINTS' })} />}
      {!j && !latest.isLoading && <EmptyState title="No backtest yet" hint="Set the rules above and run it — the grid shows which stop loss and target worked best." />}
    </div>
  );
}

function Results({ jobId, r, hidden, onPick }: { jobId: string; r: StraddleResult; hidden: boolean; onPick: (stopLoss: number, target: number | null) => void }) {
  const s = r.main.summary;
  // The pair on the chart (its index in r.main.cycles, oldest first), or null.
  const [chart, setChart] = useState<number | null>(null);
  useEffect(() => setChart(null), [jobId]);
  const openDay = (day: string) => {
    const i = r.main.cycles.findIndex((c) => c.day === day);
    if (i >= 0) setChart(i);
  };
  const p = r.params;
  const curve = useMemo(() => {
    let run = 0;
    return r.main.cycles.map((c) => ({ at: new Date(c.exitAt).toISOString(), pnl: (run += c.netRs) }));
  }, [r]);
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-400">
        {r.product.symbol} · {r.tested.length} trading days ({r.tested[0]} → {r.tested.at(-1)}) · {p.weekdays.length === 7 ? 'every day' : [1, 2, 3, 4, 5, 6, 0].filter((d) => p.weekdays.includes(d)).map((d) => WEEKDAYS[d]).join(', ')} · stop loss {straddleValueText(p.stopLoss, p.stopLossUnit)} per leg · target {straddleValueText(p.target, p.targetUnit)}
        {p.targetUnit === 'PCT' && p.target !== null ? ' of premium collected' : ''}
        {p.onLegStop === 'TRAIL_OTHER' ? ` · on one leg’s stop, trail the other by ${straddleValueText(p.trail, p.trailUnit)}${p.trailUnit === 'PCT' ? ' of its low' : ''}` : ''} · {p.lots} lot · slippage {p.slippage} per fill · {r.stats.fetched} fetched,{' '}
        {r.stats.cached} from memory, {r.stats.seconds}s
      </p>
      {r.notes.map((n) => (
        <p key={n} className="text-xs text-warn">
          {n}
        </p>
      ))}
      <SummaryCards s={s} trailed={p.onLegStop === 'TRAIL_OTHER'} />
      {curve.length > 1 && (
        <Card>
          <h3 className="mb-2 text-sm font-semibold text-slate-200">Equity curve (net, after charges)</h3>
          <EquityChart points={curve} hidden={hidden} />
        </Card>
      )}
      <Grid r={r} onPick={onPick} />
      <Weekdays days={r.main.days} />
      {chart !== null && <StraddleChartView jobId={jobId} index={chart} count={r.main.cycles.length} onIndex={setChart} onClose={() => setChart(null)} hidden={hidden} />}
      <Cycles cycles={r.main.cycles} open={chart} onOpen={setChart} />
      <Days days={r.main.days} onOpen={openDay} />
    </div>
  );
}

function SummaryCards({ s, trailed }: { s: StraddleSummary; trailed: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Net P&L" value={<span className={pnlClass(s.netRs)}>{signedInr(s.netRs)}</span>} hint={`${pts(s.points)} points · charges ${inr(s.chargesRs, 0)}`} help={{ title: 'Net P&L', body: 'After slippage and charges, for the lots chosen.' }} />
      <StatCard label="Win rate" value={`${s.winRatePct.toFixed(1)}%`} hint={`${s.wins} won · ${s.losses} lost of ${s.cycles} pairs`} help={{ title: 'Win rate', body: 'Pairs (sell CE + PE, then buy back) that made money after charges.' }} />
      <StatCard label="Per day" value={<span className={pnlClass(s.avgDayRs)}>{signedInr(s.avgDayRs)}</span>} hint={`${s.greenDays} green · ${s.redDays} red of ${s.days} days`} help={{ title: 'Per day', body: 'Average net per trading day tested.' }} />
      <StatCard label="Max drawdown" value={<span className="text-bear">{inr(s.maxDrawdownRs, 0)}</span>} hint={`best day ${signedInr(s.bestDayRs)} · worst ${signedInr(s.worstDayRs)}`} help={{ title: 'Max drawdown', body: 'The largest fall from a high of the running net P&L — the pain to be ready for.' }} />
      {trailed ? (
        <StatCard
          label="Exits"
          value={`${s.cycles - (s.trails ?? 0) - s.targets - s.timeExits} / ${s.trails ?? 0} / ${s.targets} / ${s.timeExits}`}
          hint={`stop loss / trailing stop / target / square-off · a leg stopped in ${s.stops}`}
          help={{ title: 'How pairs ended', body: 'By the last leg out: both legs stopped in the same minute, the kept leg’s trailing stop, the target, or the square-off. “A leg stopped in” counts every pair where one leg’s stop loss was hit.' }}
        />
      ) : (
        <StatCard label="Exits" value={`${s.stops} / ${s.targets} / ${s.timeExits}`} hint="stop loss / target / square-off" help={{ title: 'How pairs ended', body: 'Stop losses, targets and square-offs at the set time.' }} />
      )}
      <StatCard label="Pairs sold" value={s.cycles} hint={`most in one day: ${s.maxCyclesDay}`} help={{ title: 'Pairs sold', body: 'First entries plus re-entries.' }} />
    </div>
  );
}

function Grid({ r, onPick }: { r: StraddleResult; onPick: (stopLoss: number, target: number | null) => void }) {
  const stops = [...new Set(r.grid.map((g) => g.stopLoss))].sort((a, b) => a - b);
  const tgts = [...new Set(r.grid.map((g) => g.target))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  if (r.grid.length < 2) return null;
  const best = r.grid.reduce((b, g) => (g.summary.netRs > b.summary.netRs ? g : b), r.grid[0]!);
  const cell = (sl: number, t: number | null) => r.grid.find((g) => g.stopLoss === sl && g.target === t);
  return (
    <Section
      title="Stop loss × target — net P&L"
      help={{ title: 'The grid', body: 'Every pair of stop loss (rows) and target (columns) on the same days. Each cell: net ₹, win rate, max drawdown. Click a cell to see its trades (it runs again, from memory).', note: 'The best cell in the past is not a promise: prefer a region of good cells over a single lucky one, and watch the drawdown.' }}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500">
              <th className="p-2 text-left">SL {r.params.stopLossUnit === 'PCT' ? '%' : 'pts'} \ target {r.params.targetUnit === 'PCT' ? '%' : 'pts'}</th>
              {tgts.map((t) => (
                <th key={String(t)} className="p-2 text-right">
                  {straddleValueText(t, r.params.targetUnit)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stops.map((sl) => (
              <tr key={sl} className="border-t border-ink-800">
                <td className="p-2 font-medium text-slate-300">{straddleValueText(sl, r.params.stopLossUnit)}</td>
                {tgts.map((t) => {
                  const g = cell(sl, t);
                  if (!g) return <td key={String(t)} />;
                  const main = sl === r.params.stopLoss && t === r.params.target;
                  return (
                    <td key={String(t)} className="p-1 text-right">
                      <button type="button" className={`w-full rounded px-2 py-1 text-right hover:bg-ink-800 ${main ? 'ring-1 ring-accent' : ''} ${g === best ? 'bg-bull/10' : ''}`} onClick={() => onPick(sl, t)}>
                        <div className={`tabular-nums font-medium ${pnlClass(g.summary.netRs)}`}>{signedInr(g.summary.netRs)}</div>
                        <div className="text-[10px] text-slate-500">
                          {g.summary.winRatePct.toFixed(0)}% · dd {inr(g.summary.maxDrawdownRs, 0)}
                        </div>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Outlined: the stop / target shown below. Green: the best net in this period (SL {straddleValueText(best.stopLoss, r.params.stopLossUnit)}, target {straddleValueText(best.target, r.params.targetUnit)}).
      </p>
    </Section>
  );
}

function Weekdays({ days }: { days: StraddleDay[] }) {
  const rows = [1, 2, 3, 4, 5].map((wd) => {
    const list = days.filter((d) => d.weekday === wd);
    return { label: WEEKDAYS[wd]!, list };
  });
  const expiry = days.filter((d) => d.expiryDay);
  const other = days.filter((d) => !d.expiryDay);
  const line = (label: string, list: StraddleDay[]) => {
    const net = list.reduce((s, d) => s + d.netRs, 0);
    return (
      <tr key={label} className="border-t border-ink-800">
        <td className="p-2 text-slate-300">{label}</td>
        <td className="p-2 text-right">{list.length}</td>
        <td className={`p-2 text-right tabular-nums ${pnlClass(net)}`}>{signedInr(net)}</td>
        <td className={`p-2 text-right tabular-nums ${pnlClass(net)}`}>{list.length ? signedInr(net / list.length) : '—'}</td>
        <td className="p-2 text-right">{list.filter((d) => d.netRs > 0).length}</td>
        <td className="p-2 text-right">{list.reduce((s, d) => s + d.stops, 0)}</td>
      </tr>
    );
  };
  return (
    <Section title="By weekday" help={{ title: 'By weekday', body: 'Which days help and which hurt — the expiry day is often the most different.' }}>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-500">
            <th className="p-2 text-left">Day</th>
            <th className="p-2 text-right">Days</th>
            <th className="p-2 text-right">Net</th>
            <th className="p-2 text-right">Per day</th>
            <th className="p-2 text-right">Green days</th>
            <th className="p-2 text-right">Stops</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => line(r.label, r.list))}
          {line('Expiry days', expiry)}
          {line('Other days', other)}
        </tbody>
      </table>
    </Section>
  );
}

function Days({ days, onOpen }: { days: StraddleDay[]; onOpen: (day: string) => void }) {
  const [all, setAll] = useState(false);
  const list = [...days].reverse();
  const shown = all ? list : list.slice(0, 20);
  return (
    <Section title="Day by day" help={{ title: 'Day by day', body: 'Net per day (newest first): pairs sold and stops hit. Click a day to chart its first pair.' }} actions={list.length > 20 && <button type="button" className="btn-ghost text-xs" onClick={() => setAll(!all)}>{all ? 'Show 20' : `Show all ${list.length}`}</button>}>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-500">
            <th className="p-2 text-left">Date</th>
            <th className="p-2 text-left">Day</th>
            <th className="p-2 text-right">Pairs</th>
            <th className="p-2 text-right">Stops</th>
            <th className="p-2 text-right">Points</th>
            <th className="p-2 text-right">Net</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((d) => (
            <tr key={d.day} className={`border-t border-ink-800 ${d.cycles ? 'cursor-pointer hover:bg-ink-850' : ''}`} onClick={() => d.cycles && onOpen(d.day)}>
              <td className="p-2">{d.day}</td>
              <td className="p-2">
                {WEEKDAYS[d.weekday]} {d.expiryDay && <Badge tone="warn">expiry</Badge>}
              </td>
              <td className="p-2 text-right">{d.cycles}</td>
              <td className="p-2 text-right">{d.stops}</td>
              <td className={`p-2 text-right tabular-nums ${pnlClass(d.points)}`}>{pts(d.points)}</td>
              <td className={`p-2 text-right tabular-nums ${pnlClass(d.netRs)}`}>{signedInr(d.netRs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Cycles({ cycles, open, onOpen }: { cycles: StraddleCycle[]; open: number | null; onOpen: (index: number) => void }) {
  const [all, setAll] = useState(false);
  const list = [...cycles].reverse();
  const shown = all ? list : list.slice(0, 30);
  if (!cycles.length) return null;
  return (
    <Section title="Every pair" help={{ title: 'Every pair', body: 'Each sell of the ATM CE + PE and how it ended. Prices include slippage. Click a row for its chart.' }} actions={list.length > 30 && <button type="button" className="btn-ghost text-xs" onClick={() => setAll(!all)}>{all ? 'Show 30' : `Show all ${list.length}`}</button>}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500">
              <th className="p-2 text-left">Date</th>
              <th className="p-2 text-left">In → out</th>
              <th className="p-2 text-right">Strike</th>
              <th className="p-2 text-right">Index in → out</th>
              <th className="p-2 text-right">CE sold → back</th>
              <th className="p-2 text-right">PE sold → back</th>
              <th className="p-2 text-left">Exit</th>
              <th className="p-2 text-right">Points</th>
              <th className="p-2 text-right">Net</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c, k) => {
              const i = cycles.length - 1 - k; // newest first on screen, oldest first in the list
              return (
              <tr key={`${c.entryAt}-${c.strike}`} className={`cursor-pointer border-t border-ink-800 hover:bg-ink-850 ${open === i ? 'bg-ink-850' : ''}`} onClick={() => onOpen(i)}>
                <td className="p-2">{c.day}</td>
                <td className="p-2">
                  {clock(c.entryAt)} → {clock(c.exitAt)}
                </td>
                <td className="p-2 text-right">{c.strike}</td>
                <td className="p-2 text-right tabular-nums">
                  {num(c.spotIn, 0)} → {num(c.spotOut, 0)}
                </td>
                <td className="p-2 text-right tabular-nums">
                  {num(c.ceIn)} → {num(c.ceOut)}
                </td>
                <td className="p-2 text-right tabular-nums">
                  {num(c.peIn)} → {num(c.peOut)}
                </td>
                <td className="p-2">
                  <Badge tone={c.reason === 'TARGET' ? 'bull' : c.reason === 'TIME' ? 'default' : c.reason === 'TRAIL' ? 'warn' : 'bear'}>{exitText(c)}</Badge>
                </td>
                <td className={`p-2 text-right tabular-nums ${pnlClass(c.points)}`}>{pts(c.points)}</td>
                <td className={`p-2 text-right tabular-nums ${pnlClass(c.netRs)}`}>{signedInr(c.netRs)}</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
