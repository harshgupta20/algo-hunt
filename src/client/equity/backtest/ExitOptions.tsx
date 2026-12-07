'use client';

/**
 * "Exits to compare", just above the Backtest button: every exit Compare exits can test (EQ_EXIT_KINDS — trailing
 * stop, moving averages, RSI on daily / weekly / monthly candles, MACD, ROC, DMI, ADX, Supertrend, the N-day low,
 * Bollinger, a time exit), each one click ON / OFF; ON opens its numbers to change. "+" adds the same exit again with
 * other numbers. Kept in this browser.
 */
import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { ChevronDown, ChevronRight, Plus, RotateCcw, X } from 'lucide-react';
import type { EqExitGroup, EqExitOption, EqStrategyDefinition } from '@/shared/equity';
import { EQ_EXIT_GROUPS, EQ_EXIT_LIMITS, copyExitOption, defaultExitOptions, exitKindApplies, exitKindSpec, exitOptionProblem, exitPlan, normalizeExitOptions } from '@/shared/equity';
import { Tooltip } from '../../components/Tooltip';
import { NumberInput } from '../../components/form';
import { E } from '../help';

const OPTIONS_KEY = 'eq-exit-options-v1';
const FOLD_KEY = 'eq-exit-options-folded';

/** The trader's exit options from the last visit (the defaults when none). */
export function loadExitOptions(): EqExitOption[] {
  try {
    const s = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null') as EqExitOption[] | null;
    return Array.isArray(s) ? normalizeExitOptions(s) : defaultExitOptions();
  } catch {
    return defaultExitOptions();
  }
}
export const saveExitOptions = (o: EqExitOption[]) => {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
  } catch {
    // private mode / full storage: the choice just isn't remembered
  }
};

/** The exits that will run for this strategy (yours included), and whether the list asks for too many. */
export function exitOptionsCount(def: EqStrategyDefinition, options: EqExitOption[]) {
  const exits = exitPlan(def, options).variants.length;
  const tooMany = options.filter((o) => o.on).length + 1 > EQ_EXIT_LIMITS.maxExits;
  const blocked = options.some((o) => o.on && exitKindApplies(exitKindSpec(o.kind), def.timeframe) && exitOptionProblem(o) !== null);
  return { exits, backtests: exits * (def.exit.targetPct !== null ? 2 : 1), tooMany, blocked };
}

const GROUPS: EqExitGroup[] = ['NONE', 'TRAIL', 'MA', 'RSI', 'MOMENTUM', 'TREND', 'TIME'];
const GROUP_TITLE: Partial<Record<EqExitGroup, string>> = { NONE: 'Trailing stop', TRAIL: 'Trailing stop' };

/** The one-click ON / OFF switch. */
function OnOff({ on, onChange, name }: { on: boolean; onChange: (v: boolean) => void; name: string }) {
  return (
    <Tooltip content={{ ...E.exitOptions.toggle, note: on ? 'ON now — click to leave it out.' : 'OFF now — click to compare it.' }}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${name}: ${on ? 'on' : 'off'}`}
        onClick={() => onChange(!on)}
        className={clsx('w-11 shrink-0 rounded-md border py-0.5 text-[10px] font-bold tracking-wide transition-colors', on ? 'border-accent bg-accent text-white' : 'border-ink-700 bg-ink-900 text-slate-500 hover:text-slate-300')}
      >
        {on ? 'ON' : 'OFF'}
      </button>
    </Tooltip>
  );
}

function OptionCard({ o, def, first, skip, onChange, onCopy, onRemove }: { o: EqExitOption; def: EqStrategyDefinition; first: boolean; skip: string | undefined; onChange: (o: EqExitOption) => void; onCopy: () => void; onRemove: () => void }) {
  const k = exitKindSpec(o.kind);
  const tf = def.timeframe;
  const title = k.title(tf);
  const problem = o.on ? exitOptionProblem(o) : null;
  return (
    <div className={clsx('flex flex-col gap-1.5 rounded-lg border px-2 py-1.5', o.on ? 'border-accent/50 bg-accent/5' : 'border-ink-700 bg-ink-950/30')}>
      <div className="flex items-center gap-2">
        <OnOff on={o.on} name={title} onChange={(on) => onChange({ ...o, on })} />
        <Tooltip content={{ title, body: k.help, example: k.example, note: EQ_EXIT_GROUPS[k.group].label }} className="min-w-0 flex-1">
          <button type="button" className={clsx('block w-full truncate text-left text-[12px]', o.on ? 'font-medium text-slate-100' : 'text-slate-400 hover:text-slate-200')} onClick={() => onChange({ ...o, on: !o.on })}>
            {title}
            {!first && <span className="ml-1 text-[10px] text-slate-500">(copy)</span>}
          </button>
        </Tooltip>
        {k.params.length > 0 && (
          <Tooltip content={E.exitOptions.copy}>
            <button type="button" aria-label={`Add ${title} again`} className="rounded p-0.5 text-slate-500 hover:bg-ink-700 hover:text-slate-200" onClick={onCopy}>
              <Plus className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
        {!first && (
          <Tooltip content={E.exitOptions.remove}>
            <button type="button" aria-label={`Remove this ${title}`} className="rounded p-0.5 text-slate-500 hover:bg-ink-700 hover:text-slate-200" onClick={onRemove}>
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      {o.on && k.params.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[3.25rem]">
          {k.params.map((p) => (
            <Tooltip key={p.name} content={{ title: p.label, body: `${p.min}${p.unit ?? ''} to ${p.max}${p.unit ?? ''}${p.integer ? ', a whole number' : ''}.`, note: `Starts at ${p.default}${p.unit ?? ''}.` }}>
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                {p.label}
                <NumberInput
                  label={`${title}: ${p.label}`}
                  min={p.min}
                  max={p.max}
                  step={p.integer ? 1 : p.max <= 10 ? 0.5 : 1}
                  className="input w-16 py-0.5 text-[11px] tabular-nums"
                  value={o.params[p.name] ?? p.default}
                  onChange={(v) => onChange({ ...o, params: { ...o.params, [p.name]: p.integer ? Math.round(v) : v } })}
                />
                {p.unit && <span className="text-slate-500">{p.unit}</span>}
              </label>
            </Tooltip>
          ))}
        </div>
      )}
      {o.on && (problem || skip) && (
        <p className={clsx('pl-[3.25rem] text-[10px]', problem ? 'text-warn' : 'text-slate-500')}>
          {problem ?? (skip === 'SAME' ? (
            <Tooltip content={E.exitOptions.same}>
              <span className="cursor-help">Same as another row — shown once</span>
            </Tooltip>
          ) : (
            <Tooltip content={E.exitOptions.notHere}>
              <span className="cursor-help">Not for a {tf === '1w' ? 'weekly' : 'daily'} strategy — left out</span>
            </Tooltip>
          ))}
        </p>
      )}
    </div>
  );
}

export function ExitOptions({ options, onChange, def }: { options: EqExitOption[]; onChange: (o: EqExitOption[]) => void; def: EqStrategyDefinition }) {
  // Read after the first render (the server has no localStorage — the page must render the same first).
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      setFolded(localStorage.getItem(FOLD_KEY) === '1');
    } catch {
      // open
    }
  }, []);
  const fold = (f: boolean) => {
    setFolded(f);
    try {
      localStorage.setItem(FOLD_KEY, f ? '1' : '0');
    } catch {
      // not remembered
    }
  };
  const tf = def.timeframe;
  const plan = useMemo(() => exitPlan(def, options), [def, options]);
  const { exits, backtests, tooMany } = exitOptionsCount(def, options);
  const onCount = options.filter((o) => o.on && exitKindApplies(exitKindSpec(o.kind), tf)).length;
  const hasTarget = def.exit.targetPct !== null;
  const isDefault = JSON.stringify(options) === JSON.stringify(defaultExitOptions());
  const shown = options.filter((o) => exitKindApplies(exitKindSpec(o.kind), tf));
  const firstIds = new Set<string>();
  const seenKinds = new Set<string>();
  for (const o of options) if (!seenKinds.has(o.kind)) (seenKinds.add(o.kind), firstIds.add(o.id));
  const setOne = (next: EqExitOption) => onChange(options.map((x) => (x.id === next.id ? next : x)));
  const setAll = (on: boolean) => onChange(options.map((x) => ({ ...x, on })));
  const copy = (o: EqExitOption) => {
    const c = copyExitOption(o, options);
    const at = options.map((x) => x.kind).lastIndexOf(o.kind);
    onChange([...options.slice(0, at + 1), c, ...options.slice(at + 1)]);
  };

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/30 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <Tooltip content={{ title: folded ? 'Show the exits' : 'Fold the exits', body: folded ? 'Open the list of exits to switch on and off.' : 'Fold the list to one line — the choice stays.' }}>
          <button type="button" className="btn-ghost px-1 py-0.5" aria-expanded={!folded} aria-label={folded ? 'Show the exits to compare' : 'Fold the exits to compare'} onClick={() => fold(!folded)}>
            {folded ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </Tooltip>
        <Tooltip content={E.exitOptions.section}>
          <span className="cursor-help text-[12px] font-semibold text-slate-200">Exits to compare</span>
        </Tooltip>
        <Tooltip content={E.exitOptions.count}>
          <span className={clsx('cursor-help tabular-nums', tooMany ? 'text-warn' : 'text-slate-400')}>
            {onCount} on + yours = {exits} exits{hasTarget ? ` × with / without target = ${backtests} backtests` : ''}
          </span>
        </Tooltip>
        <div className="ml-auto flex items-center gap-1.5">
          <Tooltip content={E.exitOptions.allOn}>
            <button type="button" className="btn-ghost py-0.5 text-[11px]" onClick={() => setAll(true)}>
              All on
            </button>
          </Tooltip>
          <Tooltip content={E.exitOptions.allOff}>
            <button type="button" className="btn-ghost py-0.5 text-[11px]" onClick={() => setAll(false)}>
              All off
            </button>
          </Tooltip>
          {!isDefault && (
            <Tooltip content={E.exitOptions.reset}>
              <button type="button" className="btn-ghost py-0.5 text-[11px]" onClick={() => onChange(defaultExitOptions())}>
                <RotateCcw className="h-3 w-3" /> Defaults
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      {folded ? (
        <p className="mt-1 truncate pl-7 text-[11px] text-slate-500">{plan.variants.map((v) => v.label).join(' · ')}</p>
      ) : (
        <div className="mt-2 flex flex-col gap-2.5 border-t border-ink-700/60 pt-2">
          {GROUPS.filter((g) => g !== 'TRAIL').map((g) => {
            const inGroup = shown.filter((o) => (g === 'NONE' ? ['NONE', 'TRAIL'] : [g]).includes(exitKindSpec(o.kind).group));
            if (!inGroup.length) return null;
            return (
              <div key={g} className="flex flex-col gap-1">
                <Tooltip content={{ title: GROUP_TITLE[g] ?? EQ_EXIT_GROUPS[g].label, body: g === 'NONE' ? `${EQ_EXIT_GROUPS.NONE.help} ${EQ_EXIT_GROUPS.TRAIL.help}` : EQ_EXIT_GROUPS[g].help }}>
                  <span className="cursor-help self-start text-[10px] font-semibold uppercase tracking-wider text-slate-500">{GROUP_TITLE[g] ?? EQ_EXIT_GROUPS[g].label}</span>
                </Tooltip>
                <div className="grid items-start gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                  {inGroup.map((o) => (
                    <OptionCard key={o.id} o={o} def={def} first={firstIds.has(o.id)} skip={plan.skipped.get(o.id)} onChange={setOne} onCopy={() => copy(o)} onRemove={() => onChange(options.filter((x) => x.id !== o.id))} />
                  ))}
                </div>
              </div>
            );
          })}
          <p className={clsx('text-[10px]', tooMany ? 'text-warn' : 'text-slate-500')}>
            {tooMany ? `Too many exits on — at most ${EQ_EXIT_LIMITS.maxExits} in one comparison. Switch some off.` : 'Your entry, stop-loss and money per buy stay the same on every row; your own exit is always compared. Kept in this browser.'}
          </p>
        </div>
      )}
    </div>
  );
}
