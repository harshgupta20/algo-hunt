'use client';

/**
 * The Equity builder's simple view (the trader's ask, 2026-12-06): one line per condition, numbered Leg 1, Leg 2 …
 *
 *   [All legs (AND) | Any leg (OR)]  must be true · 2 legs                     (daily candles)
 *   Leg 1  [RSI ▾] (14)                    [Crosses above ▾] [Indicator ▾] [RSI-based MA ▾] (RSI 14, MA 9)  ⧉ 🗑
 *      [AND]
 *   Leg 2  [Close ▾]                       [Greater than ▾]  [Indicator ▾] [SMA ▾] (200)                    ⧉ 🗑
 *   [+ Add leg]
 *
 * The AND / OR in each gap is clickable (AND joins first; OR is drawn across the list and splits the blocks). Every
 * condition reads the strategy's own candles (step 1). The logic is simpleLegs.ts; the full editor is GroupEditor.
 */
import { Fragment } from 'react';
import clsx from 'clsx';
import { Copy, Plus, Trash2 } from 'lucide-react';
import type { EqCondition, EqGroup, EqLegTimeframe, EqTimeframe, ValidationIssue } from '@/shared/equity';
import { EQ_INDICATOR, EQ_LEG_TIMEFRAMES, EQ_OPERATORS } from '@/shared/equity';
import { Tooltip, type TooltipContent } from '../../components/Tooltip';
import { IconButton } from '../../components/ui';
import { NumberInput } from '../../components/form';
import { E } from '../help';
import { uid } from '../format';
import { newCondition } from './ConditionEditor';
import {
  EQ_PICKS,
  copyLeg,
  fromLegs,
  legsText,
  operandOf,
  pickOf,
  removeLeg,
  toLegs,
  withLeft,
  withRight,
  withRightKind,
  type EqPick,
  type Join,
  type SeriesOperand,
  type SimpleLegs as Legs,
} from './simpleLegs';

/** A compact dropdown, as wide as its chosen option where the browser can (Chrome / Edge: field-sizing). */
const sel = 'input py-1 pl-2 pr-7 text-xs [field-sizing:content]';
const numberBox = 'input px-1 py-1 text-center text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
const box = `${numberBox} w-12`;

type Indicator = Extract<SeriesOperand, { kind: 'INDICATOR' }>;

/** "(14)", "(RSI 14, MA 9)", "(20, 2) [Upper band]": the indicator's settings, each in a small box. */
function Settings({ value, onChange, label }: { value: SeriesOperand; onChange: (o: SeriesOperand) => void; label: string }) {
  if (value.kind !== 'INDICATOR') return null;
  const spec = EQ_INDICATOR[value.indicator];
  const ma = value.ma;
  const name = ma ? `RSI-based ${ma.type === 'SMA' ? 'MA' : ma.type}` : '';
  const boxes: Array<{ key: string; tag?: string; v: number; min: number; max: number; integer: boolean; help: TooltipContent; set: (x: number) => Indicator }> = spec.params.map((p) => ({
    key: p.name,
    ...(ma ? { tag: 'RSI' } : {}),
    v: value.params[p.name] ?? p.default,
    min: p.min,
    max: p.max,
    integer: p.integer,
    help: ma
      ? { title: `${name} · RSI length`, body: 'The RSI’s own length — TradingView’s “RSI Length”.', example: 'RSI(14) with a 9-period average → (RSI 14, MA 9)' }
      : { title: `${spec.short} · ${p.label}`, body: `Allowed ${p.min}–${p.max}${p.integer ? ' (whole number)' : ''}.`, note: `Default ${p.default}.` },
    set: (x) => ({ ...value, params: { ...value.params, [p.name]: x } }),
  }));
  if (ma)
    boxes.push({
      key: 'ma',
      tag: ma.type === 'SMA' ? 'MA' : ma.type,
      v: ma.period,
      min: 1,
      max: 500,
      integer: true,
      help: {
        title: `${name} · ${ma.type === 'SMA' ? 'MA' : ma.type} length`,
        body: 'How many RSI values the average covers — TradingView’s “MA Length”.',
        example: 'RSI(14) with a 9-period average → (RSI 14, MA 9)',
      },
      set: (x) => ({ ...value, ma: { ...ma, period: x } }),
    });
  const outputs = spec.outputs;
  return (
    <>
      <span className="inline-flex items-center gap-0.5 text-xs text-slate-500">
        (
        {boxes.map((b, i) => (
          <span key={`${pickOf(value)}-${b.key}`} className="inline-flex items-center gap-0.5">
            {i > 0 && ','}
            {b.tag && <span className="pl-0.5 text-[10px] font-semibold text-slate-400">{b.tag}</span>}
            <Tooltip content={b.help}>
              <NumberInput
                label={`${label} ${b.help.title}`}
                className={box}
                min={b.min}
                max={b.max}
                step={b.integer ? 1 : 0.1}
                value={b.v}
                onChange={(x) => onChange(b.set(b.integer ? Math.round(x) : x))}
              />
            </Tooltip>
          </span>
        ))}
        )
      </span>
      {outputs && (
        <Tooltip content={{ ...E.simple.output, title: `${spec.short} · line` }}>
          <select
            aria-label={`${label} line`}
            className={sel}
            value={value.output ?? outputs[0]!.value}
            onChange={(e) => {
              const { output: _o, ...rest } = value;
              onChange(e.target.value === outputs[0]!.value ? rest : { ...rest, output: e.target.value });
            }}
          >
            {outputs.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Tooltip>
      )}
    </>
  );
}

function ValueSelect({ value, onChange, label }: { value: SeriesOperand; onChange: (o: SeriesOperand) => void; label: string }) {
  const pick = pickOf(value);
  const info = EQ_PICKS.find((p) => p.value === pick);
  return (
    <>
      <Tooltip content={{ ...E.simple.value, note: info?.body }}>
        <select aria-label={`${label} indicator`} className={clsx(sel, 'font-semibold')} value={pick ?? ''} onChange={(e) => onChange(operandOf(e.target.value as EqPick, value))}>
          {(['Price', 'Indicators'] as const).map((g) => (
            <optgroup key={g} label={g}>
              {EQ_PICKS.filter((p) => p.group === g).map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Tooltip>
      <Settings value={value} onChange={onChange} label={label} />
    </>
  );
}

/** The candles a leg reads: Daily / Weekly / Monthly (its own, else the strategy's). */
function TimeframeSelect({ c, tf, name, onChange }: { c: EqCondition; tf: EqTimeframe; name: string; onChange: (c: EqCondition) => void }) {
  return (
    <Tooltip content={{ ...E.simple.timeframe, note: `${E.simple.timeframe.note} This strategy is checked at every ${tf === '1w' ? 'weekly' : 'daily'} close.` }}>
      <select aria-label={`${name} timeframe`} className={sel} value={c.tf ?? tf} onChange={(e) => onChange({ ...c, tf: e.target.value as EqLegTimeframe })}>
        {EQ_LEG_TIMEFRAMES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
    </Tooltip>
  );
}

function LegRow({ n, c, tf, issues, onChange, onCopy, onRemove }: { n: number; c: EqCondition; tf: EqTimeframe; issues: ValidationIssue[]; onChange: (c: EqCondition) => void; onCopy: () => void; onRemove: () => void }) {
  const left = c.left as SeriesOperand;
  const right = c.right;
  const name = `Leg ${n}`;
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-2">
      <div className="flex items-start gap-2">
        {/* The controls wrap on a narrow screen; copy / remove stay on the first line, at the right. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <Tooltip content={E.simple.leg}>
            <span className="mr-1 inline-flex h-6 cursor-help items-center whitespace-nowrap rounded-md bg-accent/15 px-2 text-[11px] font-bold text-accent-soft">{name}</span>
          </Tooltip>
          <TimeframeSelect c={c} tf={tf} name={name} onChange={onChange} />
          <ValueSelect label={name} value={left} onChange={(o) => onChange(withLeft(c, o))} />
          <Tooltip content={E.simple.operator}>
            <select
              aria-label={`${name} comparison`}
              className={clsx(sel, 'border-accent/40 bg-accent/5 font-semibold text-accent-soft')}
              value={c.op}
              onChange={(e) => onChange({ ...c, op: e.target.value as EqCondition['op'] })}
            >
              {EQ_OPERATORS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Tooltip>
          <Tooltip content={E.simple.rightKind}>
            <select
              aria-label={`${name} compared with`}
              className={sel}
              value={right.kind === 'NUMBER' ? 'NUMBER' : 'INDICATOR'}
              onChange={(e) => onChange(withRightKind(c, e.target.value as 'NUMBER' | 'INDICATOR'))}
            >
              <option value="NUMBER">Number</option>
              <option value="INDICATOR">Indicator</option>
            </select>
          </Tooltip>
          {right.kind === 'NUMBER' ? (
            <Tooltip content={E.simple.number}>
              <NumberInput label={`${name} number`} className={clsx(numberBox, 'w-20 font-semibold')} value={right.value} onChange={(value) => onChange({ ...c, right: { kind: 'NUMBER', value } })} />
            </Tooltip>
          ) : (
            <ValueSelect label={`${name} compared`} value={right} onChange={(o) => onChange(withRight(c, o))} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 pt-px">
          <IconButton help={E.simple.copy} onClick={onCopy} className="rounded-md p-1.5 text-slate-500 hover:bg-ink-800 hover:text-slate-200">
            <Copy className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton help={E.simple.remove} onClick={onRemove} className="rounded-md p-1.5 text-slate-500 hover:bg-bear/10 hover:text-bear">
            <Trash2 className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>
      {issues.map((i) => (
        <p key={i.message} className={clsx('mt-1.5 text-[11px]', i.severity === 'error' ? 'text-bear' : 'text-warn')}>
          {i.message}
        </p>
      ))}
    </div>
  );
}

/** The AND / OR in the gap between two legs — click to switch. OR is drawn across the list: it splits the blocks. */
function JoinButton({ join, gap, onToggle }: { join: Join; gap: number; onToggle: () => void }) {
  const help: TooltipContent =
    join === 'AND'
      ? { ...E.simple.joinAnd, body: `Leg ${gap + 1} and Leg ${gap + 2} must both be true. Click to make it OR.` }
      : { ...E.simple.joinOr, body: 'Either side of this line is enough: the legs above it, or the legs below it. Click to make it AND.' };
  const pill = (
    <Tooltip content={help}>
      <button
        type="button"
        aria-label={`Between leg ${gap + 1} and leg ${gap + 2}: ${join}`}
        onClick={onToggle}
        className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-[10px] font-bold tracking-widest text-accent-soft hover:bg-accent/20"
      >
        {join}
      </button>
    </Tooltip>
  );
  return join === 'AND' ? (
    <div className="flex items-center gap-2 pl-5">
      <span className="h-3 w-px bg-accent/40" />
      {pill}
    </div>
  ) : (
    <div className="flex items-center gap-2 py-1">
      <span className="h-px flex-1 bg-accent/30" />
      {pill}
      <span className="h-px flex-1 bg-accent/30" />
    </div>
  );
}

/** All legs / any leg (sets every gap), then the legs with the AND / OR in each gap. Shown only when `simpleIssue` is null. */
export function SimpleLegs({ group, onChange, tf, issues, path }: { group: EqGroup; onChange: (g: EqGroup) => void; tf: EqTimeframe; issues: ValidationIssue[]; path: string }) {
  const m = toLegs(group);
  const set = (next: Legs) => onChange(fromLegs(next, group));
  const n = m.legs.length;
  const allAnd = n > 1 ? m.joins.every((j) => j === 'AND') : m.mode === 'AND';
  const allOr = n > 1 ? m.joins.every((j) => j === 'OR') : m.mode === 'OR';
  const blocks: number[][] = [];
  m.legs.forEach((_, i) => (i === 0 || m.joins[i - 1] === 'OR' ? blocks.push([i]) : blocks[blocks.length - 1]!.push(i)));
  const toggle = (gap: number) => set({ ...m, joins: m.joins.map((j, k) => (k === gap ? (j === 'AND' ? 'OR' : 'AND') : j)) });
  // The group's own checks (empty, too many …); each leg shows its own under it.
  const own = issues.filter((i) => i.path === path);
  const row = (i: number) => {
    const c = m.legs[i]!;
    const at = `${path}.${m.paths[i]}`;
    return (
      <LegRow
        key={c.id}
        n={i + 1}
        c={c}
        tf={tf}
        issues={issues.filter((x) => x.path === at || x.path.startsWith(`${at}.`))}
        onChange={(next) => set({ ...m, legs: m.legs.map((x, j) => (j === i ? next : x)) })}
        onCopy={() => set(copyLeg(m, i, uid()))}
        onRemove={() => set(removeLeg(m, i))}
      />
    );
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="mb-0.5 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Legs logic" className="flex overflow-hidden rounded-lg border border-ink-700 text-xs">
          {(['AND', 'OR'] as const).map((l) => {
            const on = l === 'AND' ? allAnd : allOr;
            return (
              <Tooltip key={l} content={l === 'AND' ? E.simple.all : E.simple.any}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set({ ...m, joins: m.joins.map(() => l), mode: l })}
                  className={clsx('px-3 py-1.5 font-semibold', on ? 'bg-accent text-white' : 'bg-ink-900 text-slate-400 hover:text-slate-200')}
                >
                  {l === 'AND' ? 'All legs' : 'Any leg'} <span className={clsx('font-normal', on ? 'text-white/75' : 'text-slate-500')}>({l})</span>
                </button>
              </Tooltip>
            );
          })}
        </div>
        {allAnd || allOr ? (
          <span className="text-[12px] text-slate-400">{`${allAnd ? 'must be true' : 'is enough'} · ${n} leg${n === 1 ? '' : 's'}`}</span>
        ) : (
          <Tooltip content={E.simple.mixed}>
            <span className="cursor-help text-[12px] text-slate-400">
              <span className="font-semibold text-fg">{legsText(m)}</span> · AND joins first
            </span>
          </Tooltip>
        )}
        <Tooltip content={E.simple.candles} className="ml-auto">
          <span className="cursor-help text-[11px] text-slate-500">checked at every {tf === '1w' ? 'weekly' : 'daily'} close</span>
        </Tooltip>
      </div>
      {own.map((i) => (
        <p key={i.message} className={clsx('text-[11px]', i.severity === 'error' ? 'text-bear' : 'text-warn')}>
          {i.message}
        </p>
      ))}
      {blocks.map((b, bi) => (
        <Fragment key={m.legs[b[0]!]!.id}>
          {bi > 0 && <JoinButton join="OR" gap={b[0]! - 1} onToggle={() => toggle(b[0]! - 1)} />}
          <div className={clsx('flex flex-col gap-1.5', blocks.length > 1 && b.length > 1 && 'border-l-2 border-accent/40 pl-2')}>
            {b.map((i, k) => (
              <Fragment key={m.legs[i]!.id}>
                {k > 0 && <JoinButton join="AND" gap={i - 1} onToggle={() => toggle(i - 1)} />}
                {row(i)}
              </Fragment>
            ))}
          </div>
        </Fragment>
      ))}
      {n === 0 && <p className="text-xs text-warn">No legs yet — add one.</p>}
      <div className="mt-0.5">
        <Tooltip content={E.simple.add}>
          <button
            type="button"
            className="btn-ghost py-1 text-xs"
            onClick={() => set({ ...m, legs: [...m.legs, newCondition()], joins: n ? [...m.joins, m.joins[m.joins.length - 1] ?? m.mode] : [] })}
          >
            <Plus className="h-3.5 w-3.5" /> Add leg
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
