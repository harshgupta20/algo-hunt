'use client';

/**
 * A strategy's conditions ("Buy when", the exit conditions) in the simple view — one line per leg (SimpleLegs) — or
 * the Advanced view (the full GroupEditor), with a switch. Conditions open in Simple unless they use something a line
 * can't show (then Advanced, saying why; Simple comes back once that's removed).
 */
import { useState } from 'react';
import clsx from 'clsx';
import { Info } from 'lucide-react';
import type { EqGroup, EqTimeframe, ValidationIssue } from '@/shared/equity';
import { Tooltip } from '../../components/Tooltip';
import { E } from '../help';
import { GroupEditor } from './ConditionEditor';
import { SimpleLegs } from './SimpleLegsView';
import { simpleIssue } from './simpleLegs';

export function ConditionsView({
  group,
  onChange,
  tf,
  issues,
  path,
  label,
}: {
  group: EqGroup;
  onChange: (g: EqGroup) => void;
  tf: EqTimeframe;
  issues: ValidationIssue[];
  path: string;
  label: string;
}) {
  const issue = simpleIssue(group);
  const [view, setView] = useState<'simple' | 'advanced'>(() => (issue ? 'advanced' : 'simple'));
  const simple = view === 'simple' && !issue;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {issue && !simple && (
          <Tooltip content={E.simple.blocked}>
            <p className="flex w-fit cursor-help items-center gap-1.5 text-[11px] text-slate-500">
              <Info className="h-3.5 w-3.5 shrink-0" />
              Shown in Advanced — {issue}.
            </p>
          </Tooltip>
        )}
        <div role="radiogroup" aria-label={`${label} view`} className="ml-auto flex overflow-hidden rounded-lg border border-ink-700 text-xs">
          {(['simple', 'advanced'] as const).map((v) => {
            const on = v === 'simple' ? simple : !simple;
            const blocked = v === 'simple' && !!issue;
            return (
              <Tooltip key={v} content={v === 'advanced' ? E.simple.advanced : blocked ? { ...E.simple.blocked, note: `${issue}.` } : E.simple.view} side="bottom">
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={blocked}
                  onClick={() => setView(v)}
                  className={clsx(
                    'px-2.5 py-1 font-semibold',
                    on ? 'bg-accent text-white' : 'bg-ink-800 text-slate-400 hover:text-slate-200',
                    blocked && 'cursor-not-allowed opacity-50 hover:text-slate-400',
                  )}
                >
                  {v === 'simple' ? 'Simple' : 'Advanced'}
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>
      {simple ? <SimpleLegs group={group} onChange={onChange} tf={tf} issues={issues} path={path} /> : <GroupEditor group={group} onChange={onChange} tf={tf} issues={issues} path={path} />}
    </div>
  );
}
