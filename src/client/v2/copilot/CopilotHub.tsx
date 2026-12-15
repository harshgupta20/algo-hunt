'use client';

/**
 * The Co-pilot page: a virtual-money F&O account that trades the alerts of the strategies it manages, by itself,
 * inside the risk rules set here. Tabs: Overview (the account, open and closed trades), Strategies (choose what it
 * trades; create and edit strategies and connect products right here), Risk rules, Activity (what it did and why).
 */
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Compass, Eye, EyeOff, FlaskConical, LayoutGrid, ShieldCheck, Workflow, X } from 'lucide-react';
import type { CopilotEvent, CopilotRules, CopilotSettingsInput, CopilotState, CopilotTrade } from '@/shared/v2/copilot';
import { rMultiple } from '@/shared/v2/copilot';
import type { ProductKind } from '@/shared/v2';
import { Cell, NumberInput } from '../../components/form';
import { Tooltip } from '../../components/Tooltip';
import { Badge, Card, EmptyState, IconButton, PageHeader, Section, StatCard, Tabs, Toggle } from '../../components/ui';
import { v2Api } from '../api';
import { ConnectionsTab } from '../connections/ConnectionsTab';
import { istStampIso } from '../format';
import { EquityChart } from '../paper/EquityChart';
import { pnlClass } from '../paper/money';
import { StrategiesTab } from '../strategies/StrategiesTab';
import { copilotApi } from './api';
import { StraddleTab } from './StraddleTab';
import { inr, maskText, qty, setFiguresHidden, signedInr, useFiguresHidden } from './hide';

type Tab = 'overview' | 'strategies' | 'rules' | 'activity' | 'straddle';
const TABS = [
  { value: 'overview' as const, label: 'Overview', icon: LayoutGrid, help: { title: 'Overview', body: 'The account — capital, equity, free cash, today — and the co-pilot’s open and closed trades.' } },
  { value: 'strategies' as const, label: 'Strategies', icon: Workflow, help: { title: 'Strategies', body: 'Choose which strategies the co-pilot trades. Create and edit strategies and connect them to products right here.' } },
  { value: 'rules' as const, label: 'Risk rules', icon: ShieldCheck, help: { title: 'Risk rules', body: 'Starting capital, risk per trade, limits on open trades and daily loss, losses in a row, entry cut-off and products.' } },
  { value: 'straddle' as const, label: 'Straddle backtest', icon: FlaskConical, help: { title: 'Straddle backtest', body: 'Sell the ATM CE + PE with a stop loss per leg, a target and re-entry — tested on past days with a grid of stop loss × target, to choose them from the numbers.' } },
  { value: 'activity' as const, label: 'Activity', icon: Activity, help: { title: 'Activity', body: 'Every trade the co-pilot opened, closed or skipped — and why.' } },
];

const R = (r: number | null) => (r === null ? '—' : `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}R`);
const lotsText = (t: CopilotTrade) => (t.lotSize > 1 ? `${t.lots} × ${t.lotSize}` : qty(t.quantity));
const toInput = (s: CopilotState['settings']): CopilotSettingsInput => ({ enabled: s.enabled, startingCapital: s.startingCapital, strategyIds: s.strategyIds, productKinds: s.productKinds, rules: s.rules });

export function CopilotHub() {
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get('tab') as Tab | null;
  const tab: Tab = TABS.some((t) => t.value === raw) ? raw! : 'overview';
  const go = (t: Tab) => router.push(t === 'overview' ? '/copilot' : `/copilot?tab=${t}`);
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['copilot'], queryFn: copilotApi.state, refetchInterval: 5_000 });
  const save = useMutation({ mutationFn: copilotApi.saveSettings, onSuccess: (s) => qc.setQueryData(['copilot'], s) });
  const s = state.data;
  // Hide figures: every tab re-renders under this; number boxes are blurred by CSS (globals.css) while it's on
  const hidden = useFiguresHidden();
  useEffect(() => {
    document.documentElement.toggleAttribute('data-cp-hide', hidden);
    return () => document.documentElement.removeAttribute('data-cp-hide');
  }, [hidden]);

  return (
    <div>
      <PageHeader
        title="Co-pilot · virtual F&O account"
        subtitle="Trades the alerts of the strategies you give it, by itself, with virtual money and real-time prices — sizing every trade by its stop-loss and staying inside your risk rules. Nothing is sent to your broker."
        actions={
          s && (
            <>
              <Tooltip
                content={
                  hidden
                    ? { title: 'Figures are hidden', body: 'Every ₹ amount, price and quantity shows as ****; % return, R, wins / losses and lots are shown. Click to show the figures again.' }
                    : { title: 'Hide figures', body: 'Stars (****) in place of every ₹ amount, price and quantity on this page — % return, R, wins / losses and lots stay.', note: 'Stays hidden on this computer until you click again. Number boxes are blurred until you click into them.' }
                }
              >
                <button type="button" aria-pressed={hidden} className={`btn-ghost whitespace-nowrap py-1.5 text-xs${hidden ? ' !border-warn/50 !text-warn' : ''}`} onClick={() => setFiguresHidden(!hidden)}>
                  {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  {hidden ? 'Figures hidden' : 'Hide figures'}
                </button>
              </Tooltip>
              <Badge tone={s.settings.enabled ? 'bull' : 'default'}>{s.settings.enabled ? '● On' : '○ Off'}</Badge>
              <Tooltip content={{ title: s.settings.enabled ? 'Switch off' : 'Switch on', body: s.settings.enabled ? 'No new trades. Open trades are still managed to their exit.' : 'Trade the managed strategies’ alerts again.' }}>
                <button type="button" className="btn-ghost text-xs" disabled={save.isPending} onClick={() => save.mutate({ ...toInput(s.settings), enabled: !s.settings.enabled })}>
                  {s.settings.enabled ? 'Switch off' : 'Switch on'}
                </button>
              </Tooltip>
            </>
          )
        }
      />
      <div className="mb-6">
        <Tabs value={tab} onChange={go} items={TABS} />
      </div>
      {state.error && <p className="text-sm text-bear mb-4">{(state.error as Error).message}</p>}
      {save.error && <p className="text-sm text-bear mb-4">{(save.error as Error).message}</p>}
      {!s && state.isLoading && <p className="text-sm text-slate-400">Loading…</p>}
      {s && tab === 'overview' && <Overview s={s} onGo={go} />}
      {s && tab === 'strategies' && <Strategies s={s} onSave={(x) => save.mutate(x)} saving={save.isPending} />}
      {s && tab === 'rules' && <Rules s={s} onSave={(x) => save.mutate(x)} saving={save.isPending} />}
      {s && tab === 'activity' && <ActivityList events={s.events} />}
      {tab === 'straddle' && <StraddleTab />}
    </div>
  );
}

// ---- overview ---------------------------------------------------------------------------------------

function Overview({ s, onGo }: { s: CopilotState; onGo: (t: Tab) => void }) {
  const a = s.account;
  const hidden = useFiguresHidden();
  const curve = useMemo(() => a.curve.slice(1).map((p) => ({ at: p.at, pnl: p.equity - a.startingCapital })), [a]);
  const strategies = useQuery({ queryKey: ['v2-strategies'], queryFn: v2Api.strategies });
  const name = (id: string) => strategies.data?.find((x) => x.id === id)?.definition.name ?? 'A strategy';
  const usedPct = a.dayLossLimit > 0 ? Math.max(0, Math.min(100, (-a.todayPnl / a.dayLossLimit) * 100)) : 0;
  return (
    <div className="flex flex-col gap-4">
      {!s.settings.strategyIds.length && (
        <Card className="border-accent/40">
          <p className="text-sm text-slate-300">
            <Compass className="inline w-4 h-4 mr-1 text-accent-soft" />
            The co-pilot isn’t trading anything yet. Choose its strategies (or create one) in{' '}
            <button type="button" className="text-accent-soft underline" onClick={() => onGo('strategies')}>
              Strategies
            </button>
            .
          </p>
        </Card>
      )}
      {a.dayLocked && <Card className="border-bear/40 text-sm text-bear">Daily loss limit reached — no new trades today. Open trades are still managed.</Card>}
      {a.paused.map((p) => (
        <Card key={p.strategyId} className="border-warn/40 text-sm text-warn">
          {name(p.strategyId)} lost {p.losses} in a row today — paused until tomorrow.
        </Card>
      ))}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard label="Equity" value={inr(a.equity, 0)} hint={`${a.returnPct >= 0 ? '+' : ''}${a.returnPct}% on ${inr(a.startingCapital, 0)}`} tone={a.equity >= a.startingCapital ? 'bull' : 'bear'} help={{ title: 'Equity', body: 'Capital plus the open trades’ P&L at their last price (after charges, as if closed now).' }} />
        <StatCard label="Capital" value={inr(a.capital, 0)} hint={`realized ${signedInr(a.realizedPnl)}`} help={{ title: 'Capital', body: 'Starting capital plus every closed trade’s net P&L. Risk per trade is a % of this.' }} />
        <StatCard label="Free cash" value={inr(a.freeCash, 0)} help={{ title: 'Free cash', body: 'Equity minus what the open trades tie up. A trade never takes more than this.' }} />
        <StatCard label="In trades" value={inr(a.moneyInTrades, 0)} hint={`${a.openTrades} open of ${s.settings.rules.maxOpenTrades}`} help={{ title: 'Money in trades', body: 'Premium of bought options; an estimated margin for futures and sold options.' }} />
        <StatCard label="Today" value={signedInr(a.todayPnl)} hint={`loss limit ${inr(a.dayLossLimit, 0)} · ${usedPct.toFixed(0)}% used`} tone={a.todayPnl > 0 ? 'bull' : a.todayPnl < 0 ? 'bear' : undefined} help={{ title: 'Today', body: 'Closed trades today plus the open trades’ P&L. When the loss reaches the daily limit, no new trades open today.' }} />
        <StatCard label="Results" value={a.avgR === null ? '—' : R(a.avgR)} hint={`${a.wins} won · ${a.losses} lost · max DD ${inr(a.maxDrawdown, 0)}`} help={{ title: 'Average R', body: 'A closed trade’s net P&L in units of what it risked at the entry (1R = the loss at the stop-loss). Max DD: the largest fall from a high.' }} />
      </div>
      <Section title="Equity curve" help={{ title: 'Equity curve', body: 'Net P&L of the account after each closed trade.' }}>
        {curve.length ? <EquityChart points={curve} hidden={hidden} /> : <EmptyState title="No closed trades yet" />}
      </Section>
      <Section title={`Open trades (${s.open.length})`} help={{ title: 'Open trades', body: 'Watched on every tick: stop-loss, trailing stop and target; square-off and expiry. Sized by risk — hover the lots for how.' }}>
        <Trades trades={s.open} open />
      </Section>
      <Section title={`Closed trades (${s.closed.length})`} help={{ title: 'Closed trades', body: 'Newest first, net of charges, with the result in R.' }}>
        <Trades trades={s.closed.slice(0, 100)} />
      </Section>
    </div>
  );
}

function Trades({ trades, open }: { trades: CopilotTrade[]; open?: boolean }) {
  const qc = useQueryClient();
  const close = useMutation({ mutationFn: copilotApi.close, onSuccess: () => qc.invalidateQueries({ queryKey: ['copilot'] }) });
  if (!trades.length) return <EmptyState title={open ? 'No open trades' : 'No closed trades yet'} />;
  const th = 'px-2 py-1.5 text-left text-[10px] font-medium uppercase tracking-wide text-slate-500';
  const td = 'px-2 py-1.5 tabular-nums whitespace-nowrap';
  return (
    <div className="overflow-x-auto">
      {close.error && <p className="text-xs text-bear mb-2">{(close.error as Error).message}</p>}
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-ink-700">
            <th className={th}>{open ? 'Entered' : 'Closed'}</th>
            <th className={th}>Contract</th>
            <th className={th}>Lots</th>
            <th className={th}>Entry</th>
            <th className={th}>{open ? 'Last' : 'Exit'}</th>
            <th className={th}>Stop / target</th>
            <th className={th}>Risk</th>
            <th className={th}>{open ? 'Open P&L' : 'Net P&L'}</th>
            <th className={th}>R</th>
            {!open && <th className={th}>Why</th>}
            {open && <th className={th} />}
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => {
            const pnl = open ? (t.openPnl ?? 0) : (t.netPnl ?? 0);
            const r = open ? (t.riskAmount ? Math.round((pnl / t.riskAmount) * 100) / 100 : null) : rMultiple(t);
            return (
              <tr key={t.id} className="border-b border-ink-800/60">
                <td className={td}>{istStampIso(open ? t.entryAt : (t.exitAt ?? t.entryAt))}</td>
                <td className={td}>
                  <Badge tone={t.side === 'BUY' ? 'bull' : 'bear'}>{t.side}</Badge> {t.instrument.symbol}
                </td>
                <td className={td}>
                  <Tooltip content={{ title: 'How the lots were decided', body: maskText(t.sizing) }}>
                    <span className="underline decoration-dotted cursor-help">{lotsText(t)}</span>
                  </Tooltip>
                </td>
                <td className={td}>{inr(t.entryPrice)}</td>
                <td className={td}>{open ? (t.lastPrice === null ? '—' : inr(t.lastPrice)) : inr(t.exitPrice ?? 0)}</td>
                <td className={td}>
                  {t.stopPrice === null ? '—' : inr(t.stopPrice)} / {t.targetPrice === null ? '—' : inr(t.targetPrice)}
                  {t.trailingAt && <span className="ml-1 text-accent-soft">trailing</span>}
                </td>
                <td className={td}>{t.riskAmount === null ? '—' : inr(t.riskAmount, 0)}</td>
                <td className={`${td} ${pnlClass(pnl)}`}>{signedInr(pnl)}</td>
                <td className={`${td} ${pnlClass(r)}`}>{R(r)}</td>
                {!open && <td className={td}>{t.exitReason?.toLowerCase().replace('_', ' ')}</td>}
                {open && (
                  <td className={td}>
                    <IconButton help={{ title: 'Close now', body: 'Close this trade at the latest price (a market order, with slippage and charges).' }} onClick={() => close.mutate(t.id)} disabled={close.isPending}>
                      <X className="w-3.5 h-3.5" />
                    </IconButton>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---- strategies --------------------------------------------------------------------------------------

function Strategies({ s, onSave, saving }: { s: CopilotState; onSave: (x: CopilotSettingsInput) => void; saving: boolean }) {
  const router = useRouter();
  const strategies = useQuery({ queryKey: ['v2-strategies'], queryFn: v2Api.strategies });
  const [connecting, setConnecting] = useState<string | null>(null);
  const managed = new Set(s.settings.strategyIds);
  const toggle = (id: string, on: boolean) => onSave({ ...toInput(s.settings), strategyIds: on ? [...managed, id] : [...managed].filter((x) => x !== id) });

  if (connecting) {
    return (
      <div className="flex flex-col gap-3">
        <div>
          <button type="button" className="btn-ghost text-xs" onClick={() => setConnecting(null)}>
            ← Back to the co-pilot’s strategies
          </button>
        </div>
        <ConnectionsTab initialStrategyId={connecting} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Section title="What the co-pilot trades" help={{ title: 'Managed strategies', body: 'The co-pilot trades every alert of these strategies on their switched-on connections (products). Their paper plan says which leg each group trades and the target / stop-loss / trailing; the co-pilot decides the lots.' }}>
        {strategies.data?.length === 0 && <EmptyState title="No strategies yet" hint="Create one below — then tick it here and connect it to an index." />}
        <div className="flex flex-col divide-y divide-ink-800">
          {strategies.data?.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 py-2">
              <Toggle checked={managed.has(x.id)} disabled={saving} onChange={(on) => toggle(x.id, on)} label={x.definition.name} help={{ title: managed.has(x.id) ? 'Managed by the co-pilot' : 'Not managed', body: 'Tick to let the co-pilot trade this strategy’s alerts in its account.' }} />
              <span className="text-xs text-slate-500">
                {x.enabledConnections} of {x.connections} connection{x.connections === 1 ? '' : 's'} on
              </span>
              {managed.has(x.id) && x.enabledConnections === 0 && <Badge tone="warn">no product switched on — it can’t alert</Badge>}
              <button type="button" className="btn-ghost py-1 text-xs ml-auto" onClick={() => setConnecting(x.id)}>
                Connect products
              </button>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Create and edit strategies" help={{ title: 'Strategies', body: 'The same strategies as Futures & Options. A new strategy needs a product connected (e.g. NIFTY) and switched on to alert.' }}>
        <StrategiesTab
          onGo={(t, id) => {
            if (t === 'connections') setConnecting(id);
            else router.push(`/v2?tab=${t}&strategy=${id}`);
          }}
        />
      </Section>
    </div>
  );
}

// ---- risk rules --------------------------------------------------------------------------------------

const KINDS: Array<{ kind: ProductKind; label: string }> = [
  { kind: 'INDEX', label: 'Index F&O' },
  { kind: 'STOCK', label: 'Stock F&O' },
  { kind: 'COMMODITY', label: 'MCX commodities' },
];

function Rules({ s, onSave, saving }: { s: CopilotState; onSave: (x: CopilotSettingsInput) => void; saving: boolean }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<CopilotSettingsInput>(() => toInput(s.settings));
  useEffect(() => setDraft(toInput(s.settings)), [s.settings]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toInput(s.settings));
  const rule = <K extends keyof CopilotRules>(k: K, v: CopilotRules[K]) => setDraft((d) => ({ ...d, rules: { ...d.rules, [k]: v } }));
  const r = draft.rules;
  const startOver = useMutation({ mutationFn: copilotApi.startOver, onSuccess: (x) => qc.setQueryData(['copilot'], x) });
  const box = 'input py-1 text-sm w-28';
  const risk = (draft.startingCapital * r.riskPerTradePct) / 100;
  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Risk rules"
        help={{ title: 'Risk rules', body: 'Checked before every trade. Changes apply to new trades; open trades keep their exits.' }}
        actions={
          <>
            {dirty && (
              <button type="button" className="btn-ghost text-xs" onClick={() => setDraft(toInput(s.settings))}>
                Undo
              </button>
            )}
            <button type="button" className="btn-primary text-xs" disabled={!dirty || saving} onClick={() => onSave(draft)}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <Cell label="Starting capital ₹" help={{ title: 'Starting capital', body: 'The virtual money the account starts with.' }}>
            <NumberInput label="Starting capital" className={box} min={10_000} step={10_000} value={draft.startingCapital} onChange={(n) => setDraft((d) => ({ ...d, startingCapital: n }))} />
          </Cell>
          <Cell label="Risk per trade %" help={{ title: 'Risk per trade', body: 'What one trade may lose at its stop-loss, % of capital. Lots = this ÷ one lot’s loss at the stop-loss.' }}>
            <NumberInput label="Risk per trade" className={box} min={0.1} max={10} step={0.1} value={r.riskPerTradePct} onChange={(n) => rule('riskPerTradePct', n)} />
            <span className="text-xs text-slate-500">= {inr(risk, 0)} now</span>
          </Cell>
          <Cell label="Capital per trade %" help={{ title: 'Capital per trade', body: 'The most one trade may tie up (premium or margin), % of capital.' }}>
            <NumberInput label="Capital per trade" className={box} min={1} max={100} value={r.maxCapitalPerTradePct} onChange={(n) => rule('maxCapitalPerTradePct', n)} />
          </Cell>
          <Cell label="Open trades at most" help={{ title: 'Open trades', body: 'No new trade while this many are open.' }}>
            <NumberInput label="Open trades at most" className={box} min={1} max={20} step={1} value={r.maxOpenTrades} onChange={(n) => rule('maxOpenTrades', Math.round(n))} />
          </Cell>
          <Cell label="Daily loss limit %" help={{ title: 'Daily loss limit', body: 'When today’s loss (closed + open trades) reaches this % of the day’s starting capital, no new trades for the rest of the day.' }}>
            <NumberInput label="Daily loss limit" className={box} min={0.5} max={50} step={0.5} value={r.dailyLossLimitPct} onChange={(n) => rule('dailyLossLimitPct', n)} />
          </Cell>
          <Cell label="Pause after losses in a row" help={{ title: 'Losses in a row', body: 'A strategy stops trading for the day after this many losses in a row (0 = never).' }}>
            <NumberInput label="Pause after losses" className={box} min={0} max={20} step={1} value={r.pauseAfterLosses} onChange={(n) => rule('pauseAfterLosses', Math.round(n))} />
          </Cell>
          <Cell label="No entries after (NSE / BSE)" help={{ title: 'Entry cut-off', body: 'No new trades from this time on (IST). Empty: until the square-off.' }}>
            <input aria-label="No entries after NSE" type="time" className={box} value={r.noEntryAfterNse ?? ''} onChange={(e) => rule('noEntryAfterNse', e.target.value || null)} />
          </Cell>
          <Cell label="No entries after (MCX)" help={{ title: 'Entry cut-off — MCX', body: 'No new MCX trades from this time on (IST). Empty: until the square-off.' }}>
            <input aria-label="No entries after MCX" type="time" className={box} value={r.noEntryAfterMcx ?? ''} onChange={(e) => rule('noEntryAfterMcx', e.target.value || null)} />
          </Cell>
          <Cell label="Stop-loss" help={{ title: 'Stop-loss required', body: 'Without a stop-loss the risk can’t be sized: the trade is skipped. Off: sized by capital per trade instead.' }}>
            <Toggle checked={r.requireStop} onChange={(v) => rule('requireStop', v)} label="Every trade needs a stop-loss" help={{ title: 'Stop-loss required', body: 'Recommended on.' }} />
          </Cell>
          <Cell label="Products" help={{ title: 'Products', body: 'Which F&O products the co-pilot trades. Futures and options only — never the index or stock itself.' }}>
            {KINDS.map(({ kind, label }) => (
              <Toggle
                key={kind}
                checked={draft.productKinds.includes(kind)}
                onChange={(on) => setDraft((d) => ({ ...d, productKinds: on ? [...d.productKinds, kind] : d.productKinds.filter((k) => k !== kind).length ? d.productKinds.filter((k) => k !== kind) : d.productKinds }))}
                label={label}
                help={{ title: label, body: `Trade ${label.toLowerCase()}.` }}
              />
            ))}
          </Cell>
        </div>
      </Section>
      <Section title="Start over" help={{ title: 'Start over', body: 'Deletes every co-pilot trade and the activity, and starts the account again from its starting capital. Close the open trades first.' }}>
        {startOver.error && <p className="text-xs text-bear mb-2">{(startOver.error as Error).message}</p>}
        <button
          type="button"
          className="btn-ghost text-xs text-bear"
          disabled={startOver.isPending}
          onClick={() => {
            if (window.confirm('Delete every co-pilot trade and start the account again from its starting capital?')) startOver.mutate();
          }}
        >
          Start the account over
        </button>
      </Section>
    </div>
  );
}

// ---- activity ----------------------------------------------------------------------------------------

const KIND: Record<CopilotEvent['kind'], { label: string; tone: 'bull' | 'bear' | 'warn' | 'accent' | 'default' }> = {
  OPEN: { label: 'Opened', tone: 'accent' },
  CLOSE: { label: 'Closed', tone: 'default' },
  SKIP: { label: 'Skipped', tone: 'warn' },
  INFO: { label: 'Settings', tone: 'default' },
};

function ActivityList({ events }: { events: CopilotEvent[] }) {
  if (!events.length) return <EmptyState title="Nothing yet" hint="Every trade the co-pilot opens, closes or skips shows here, with the reason." />;
  return (
    <Card>
      <ul className="flex flex-col divide-y divide-ink-800">
        {events.map((e) => (
          <li key={e.id} className="flex items-start gap-3 py-2 text-xs">
            <span className="shrink-0 tabular-nums text-slate-500 w-32">{istStampIso(e.at)}</span>
            <span className="shrink-0 w-16">
              <Badge tone={KIND[e.kind].tone}>{KIND[e.kind].label}</Badge>
            </span>
            <span className="text-slate-300">{maskText(e.text)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
