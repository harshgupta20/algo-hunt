'use client';

/** The Equity section (NSE cash stocks): Strategies · Backtest · Screener · Alerts · Returns · Watchlists, chosen by ?tab=. */
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BellRing, FlaskConical, ListChecks, ScanSearch, TrendingUp, Workflow } from 'lucide-react';
import type { EqStrategyDefinition } from '@/shared/equity';
import { Tooltip } from '../components/Tooltip';
import { Badge, PageHeader, Tabs } from '../components/ui';
import { E } from './help';
import { AlertsTab, prefillAlert } from './alerts/AlertsTab';
import { BacktestTab } from './backtest/BacktestTab';
import { ReturnsTab } from './returns/ReturnsTab';
import { ScreenerTab } from './screener/ScreenerTab';
import { StrategiesTab } from './strategies/StrategiesTab';
import { WatchlistsTab } from './watchlists/WatchlistsTab';

const TABS = [
  { value: 'strategies' as const, label: 'Strategies', icon: Workflow, help: E.tabs.strategies },
  { value: 'backtest' as const, label: 'Backtest', icon: FlaskConical, help: E.tabs.backtest },
  { value: 'screener' as const, label: 'Screener', icon: ScanSearch, help: E.tabs.screener },
  { value: 'alerts' as const, label: 'Alerts', icon: BellRing, help: E.tabs.alerts },
  { value: 'returns' as const, label: 'Returns', icon: TrendingUp, help: E.tabs.returns },
  { value: 'watchlists' as const, label: 'Watchlists', icon: ListChecks, help: E.tabs.watchlists },
];
type Tab = (typeof TABS)[number]['value'];

export function EquityHub() {
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get('tab') as Tab | null;
  const tab: Tab = TABS.some((t) => t.value === raw) ? raw! : 'strategies';
  const strategy = params.get('strategy') ?? undefined;
  // A history entry to show on the Backtest tab (the AI's "Open the backtest").
  const history = params.get('history') ?? undefined;
  // The builder's unsaved strategy, handed to Backtest / Screener ("Backtest without saving").
  const [draft, setDraft] = useState<EqStrategyDefinition | null>(null);
  const go = (t: Tab, opts: { strategyId?: string; draft?: EqStrategyDefinition } = {}) => {
    if (opts.draft) setDraft(opts.draft);
    router.push(`/equity?tab=${t}${opts.strategyId ? `&strategy=${opts.strategyId}` : ''}`);
  };

  return (
    <div>
      <PageHeader
        title="Equity · Stock strategies"
        subtitle="Strategies for NSE cash stocks and indices — separate from F&O. Build one (or start from your trader’s templates), backtest it over years on any stocks or indices (NIFTY, BANKNIFTY, SENSEX…) with your money, scan NSE / BSE stocks with your own rules or a strategy, and see how much each one moved — 1D to 3Y."
        actions={
          <Tooltip content={E.page}>
            <Badge tone="accent">NSE cash</Badge>
          </Tooltip>
        }
      />
      <div className="mb-6">
        <Tabs value={tab} onChange={(t) => go(t)} items={TABS} />
      </div>
      {tab === 'strategies' && <StrategiesTab key={strategy ?? ''} editId={strategy} onGo={(t, o) => go(t, o)} />}
      {tab === 'backtest' && <BacktestTab key={`${strategy ?? ''}-${history ?? ''}`} initialStrategyId={strategy} initialHistory={history} draft={draft} />}
      {tab === 'screener' && <ScreenerTab key={strategy ?? ''} initialStrategyId={strategy} draft={draft} onAlert={(p) => (prefillAlert(p), go('alerts'))} />}
      {tab === 'alerts' && <AlertsTab />}
      {tab === 'returns' && <ReturnsTab />}
      {tab === 'watchlists' && <WatchlistsTab />}
    </div>
  );
}
