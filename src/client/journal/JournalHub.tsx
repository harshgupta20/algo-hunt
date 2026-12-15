'use client';

/**
 * The Journal: your own trades across accounts — Overview · Holdings · Closed trades · Analysis · Charges · Rows · Setup
 * (?tab=). The filters (accounts, strategy, setup, period) apply to every tab; the figures are worked out here.
 */
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { AlertTriangle, BarChart3, Briefcase, Eye, EyeOff, ListOrdered, NotebookPen, Plus, Receipt, RefreshCw, Settings2, Wallet, X } from 'lucide-react';
import { NO_STRATEGY, NO_TAG, type JrOrder, type JrOrderInput } from '@/shared/journal';
import { QuickPeriods } from '../components/QuickPeriods';
import { QUICK_PERIODS } from '../components/periods';
import { Tooltip } from '../components/Tooltip';
import { Badge, PageHeader, Spinner, Tabs } from '../components/ui';
import { J } from './help';
import { inr, setFiguresHidden, useFiguresHidden } from './hide';
import { useJournal, type JournalData } from './useJournal';
import { OrderForm, type Held } from './OrderForm';
import { ConfirmStocks } from './StockNames';
import { Overview } from './Overview';
import { Holdings } from './Holdings';
import { ClosedTrades } from './ClosedTrades';
import { Analysis } from './Analysis';
import { Rows } from './Rows';
import { Charges } from './Charges';
import { Setup } from './Setup';

const TABS = [
  { value: 'overview' as const, label: 'Overview', icon: Wallet, help: J.tabs.overview },
  { value: 'holdings' as const, label: 'Holdings', icon: Briefcase, help: J.tabs.holdings },
  { value: 'trades' as const, label: 'Closed trades', icon: NotebookPen, help: J.tabs.trades },
  { value: 'analysis' as const, label: 'Analysis', icon: BarChart3, help: J.tabs.analysis },
  { value: 'charges' as const, label: 'Charges', icon: Receipt, help: J.tabs.charges },
  { value: 'rows' as const, label: 'Rows', icon: ListOrdered, help: J.tabs.rows },
  { value: 'setup' as const, label: 'Setup', icon: Settings2, help: J.tabs.setup },
];
export type JournalTab = (typeof TABS)[number]['value'];

export function JournalHub() {
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get('tab') as JournalTab | null;
  const tab: JournalTab = TABS.some((t) => t.value === raw) ? raw! : 'overview';
  const go = (t: JournalTab) => router.push(`/journal?tab=${t}`);
  const d = useJournal();
  // The trade form: a new row (maybe filled in — Square off, Buy more, Move SL), or a row being changed; null = closed
  const [form, setForm] = useState<{ n: number; order: JrOrder | null; prefill?: Partial<JrOrderInput>; held?: Held } | null>(null);
  const openForm = (f: { order: JrOrder | null; prefill?: Partial<JrOrderInput>; held?: Held }) => setForm({ ...f, n: Date.now() });
  /** Square off / Buy more / Move SL from a holding or a row. */
  const onTrade = (prefill: Partial<JrOrderInput>, held?: Held) => openForm({ order: null, prefill, held });
  // Hide figures: every tab re-renders under this; number boxes are blurred by CSS (globals.css) while it's on
  const hidden = useFiguresHidden();
  useEffect(() => {
    document.documentElement.toggleAttribute('data-jr-hide', hidden);
    return () => document.documentElement.removeAttribute('data-jr-hide');
  }, [hidden]);

  return (
    <div>
      <PageHeader
        title="Journal"
        subtitle="Your own trades in every account — holdings with today’s price, P&L and % return on capital, risk to your stop-losses, R and reward : risk, and which strategy and setup works. Add trades here or in your Google Form."
        actions={
          <>
            <Tooltip content={J.refresh}>
              <button
                type="button"
                className="btn-ghost py-1.5"
                aria-label="Refresh"
                onClick={() => {
                  void d.state.refetch();
                  void d.quotes.refetch();
                }}
              >
                <RefreshCw className={clsx('h-4 w-4', (d.state.isFetching || d.quotes.isFetching) && 'animate-spin')} />
              </button>
            </Tooltip>
            <Tooltip content={hidden ? J.hide.on : J.hide.off}>
              <button type="button" aria-pressed={hidden} className={clsx('btn-ghost whitespace-nowrap py-1.5', hidden && '!border-warn/50 !text-warn')} onClick={() => setFiguresHidden(!hidden)}>
                {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                {hidden ? 'Figures hidden' : 'Hide figures'}
              </button>
            </Tooltip>
            <Tooltip content={J.add}>
              <button type="button" className="btn-primary whitespace-nowrap py-1.5" onClick={() => openForm({ order: null })} disabled={!d.settings}>
                <Plus className="h-4 w-4" /> Add trade
              </button>
            </Tooltip>
            <Tooltip content={J.page}>
              <Badge tone="accent">
                <span className="whitespace-nowrap">Stocks · delivery</span>
              </Badge>
            </Tooltip>
          </>
        }
      />
      {d.state.isLoading && <Spinner label="Opening the journal…" />}
      {d.state.error && <p className="card p-4 text-sm text-bear">Couldn’t open the journal: {(d.state.error as Error).message}</p>}
      {d.settings && (
        <>
          {form && <OrderForm key={form.n} settings={d.settings} order={form.order} prefill={form.prefill} held={form.held} onClose={() => setForm(null)} />}
          {tab !== 'setup' && <ConfirmStocks d={d} />}
          {tab !== 'setup' && <Filters d={d} />}
          {d.checks.length > 0 && tab !== 'rows' && tab !== 'setup' && (
            <Tooltip content={J.checks.banner} className="mb-4 block">
              <button type="button" onClick={() => go('rows')} className="flex w-full items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-left text-xs text-warn">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="font-semibold">
                  {d.checks.length} row{d.checks.length === 1 ? '' : 's'} to check
                </span>
                <span className="truncate text-warn/80">— {d.checks[0]!.symbol}: {d.checks[0]!.message}</span>
                <span className="ml-auto shrink-0 underline">Show</span>
              </button>
            </Tooltip>
          )}
          <div className="mb-5">
            <Tabs value={tab} onChange={go} items={TABS} />
          </div>
          {tab === 'overview' && <Overview d={d} onAccount={(a) => d.setView({ ...d.view, accounts: [a] })} onAdd={() => openForm({ order: null })} onSetup={() => go('setup')} onCharges={() => go('charges')} />}
          {tab === 'holdings' && <Holdings d={d} onTrade={onTrade} onEdit={(o) => openForm({ order: o })} />}
          {tab === 'trades' && <ClosedTrades d={d} onEdit={(o) => openForm({ order: o })} />}
          {tab === 'analysis' && <Analysis d={d} />}
          {tab === 'charges' && <Charges d={d} onSetup={() => go('setup')} />}
          {tab === 'rows' && <Rows d={d} onEdit={(o) => openForm({ order: o })} onTrade={onTrade} />}
          {tab === 'setup' && <Setup d={d} />}
        </>
      )}
    </div>
  );
}

const fyStart = (today: string) => {
  const y = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) >= 4 ? `${y}-04-01` : `${y - 1}-04-01`;
};
const minusDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

function Filters({ d }: { d: JournalData }) {
  const { view, setView, accounts, settings, positions, today } = d;
  const strategies = useMemo(() => {
    const listed = (settings?.strategies ?? []).map((s) => s.name);
    const used = [...new Set(positions.map((p) => p.strategy ?? NO_STRATEGY))];
    return [...listed, ...used.filter((s) => !listed.includes(s)).sort()];
  }, [settings, positions]);
  const tags = useMemo(() => {
    const listed = (settings?.tags ?? []).map((s) => s.name);
    const used = [...new Set(positions.flatMap((p) => (p.tags.length ? p.tags : [NO_TAG])))];
    return [...listed, ...used.filter((s) => !listed.includes(s)).sort()];
  }, [settings, positions]);
  /**
   * Click: only this account (click it again: all). Ctrl / ⌘ / Shift-click: add it to the ones shown or take it out.
   * (A plain click used to add — with two accounts, Zerodha then Groww made both = All.)
   */
  const pick = (a: string, add: boolean) => {
    const cur = view.accounts ?? [];
    const next = add ? (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]) : cur.length === 1 && cur[0] === a ? [] : [a];
    setView({ ...view, accounts: next.length && next.length < accounts.length ? next : null });
  };
  const fy = fyStart(today);
  const lastFy = { from: `${Number(fy.slice(0, 4)) - 1}-04-01`, to: minusDay(fy) };
  const period = (from: string | null, to: string | null) => setView({ ...view, from, to });
  const on = (from: string | null, to: string | null) => view.from === from && view.to === to;

  return (
    <div className="card mb-4 flex flex-col gap-2.5 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-16 text-[10px] font-medium uppercase tracking-wide text-slate-500">Accounts</span>
        <Tooltip content={J.filter.allAccounts}>
          <button type="button" aria-pressed={!view.accounts} className={clsx('py-1 text-xs', !view.accounts ? 'btn-primary' : 'btn-ghost')} onClick={() => setView({ ...view, accounts: null })}>
            All
          </button>
        </Tooltip>
        {accounts.map((a) => {
          const sel = !!view.accounts?.includes(a);
          const acc = settings?.accounts.find((x) => x.name === a);
          return (
            <Tooltip key={a} content={{ ...J.filter.account, title: a, note: [acc?.broker, acc?.capital ? `Capital ${inr(acc.capital, 0)}` : 'No capital set (Setup)'].filter(Boolean).join(' · ') }}>
              <button type="button" aria-pressed={sel} className={clsx('py-1 text-xs', sel ? 'btn-primary' : 'btn-ghost')} onClick={(e) => pick(a, e.ctrlKey || e.metaKey || e.shiftKey)}>
                {a}
              </button>
            </Tooltip>
          );
        })}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Tooltip content={J.filter.strategy}>
            <select aria-label="Strategy" className="input py-1 text-xs" value={view.strategies?.[0] ?? ''} onChange={(e) => setView({ ...view, strategies: e.target.value ? [e.target.value] : null })}>
              <option value="">All strategies</option>
              {strategies.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Tooltip>
          <Tooltip content={J.filter.tag}>
            <select aria-label="Setup" className="input py-1 text-xs" value={view.tags?.[0] ?? ''} onChange={(e) => setView({ ...view, tags: e.target.value ? [e.target.value] : null })}>
              <option value="">All setups</option>
              {tags.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Tooltip>
          {(view.strategies || view.tags) && (
            <Tooltip content={{ title: 'Clear', body: 'All strategies and setups again.' }}>
              <button type="button" className="btn-ghost px-1.5 py-1" aria-label="Clear strategy and setup" onClick={() => setView({ ...view, strategies: null, tags: null })}>
                <X className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex w-16 items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">Period</span>
        <Tooltip content={J.filter.all}>
          <button type="button" aria-pressed={on(null, null)} className={clsx('py-1 text-xs', on(null, null) ? 'btn-primary' : 'btn-ghost')} onClick={() => period(null, null)}>
            All time
          </button>
        </Tooltip>
        <Tooltip content={J.filter.fy}>
          <button type="button" aria-pressed={on(fy, today)} className={clsx('py-1 text-xs', on(fy, today) ? 'btn-primary' : 'btn-ghost')} onClick={() => period(fy, today)}>
            This FY
          </button>
        </Tooltip>
        <Tooltip content={J.filter.lastFy}>
          <button type="button" aria-pressed={on(lastFy.from, lastFy.to)} className={clsx('py-1 text-xs', on(lastFy.from, lastFy.to) ? 'btn-primary' : 'btn-ghost')} onClick={() => period(lastFy.from, lastFy.to)}>
            Last FY
          </button>
        </Tooltip>
        <QuickPeriods keys={QUICK_PERIODS} end={today} to={today} value={{ from: view.from ?? '', to: view.to ?? '' }} onPick={(r) => period(r.from, r.to)} help={J.filter.quick} />
        <div className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">
          <Tooltip content={J.filter.from}>
            <input type="date" aria-label="From" className="input py-1 text-xs" value={view.from ?? ''} max={view.to ?? today} onChange={(e) => period(e.target.value || null, view.to)} />
          </Tooltip>
          →
          <Tooltip content={J.filter.to}>
            <input type="date" aria-label="To" className="input py-1 text-xs" value={view.to ?? ''} min={view.from ?? undefined} onChange={(e) => period(view.from, e.target.value || null)} />
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
