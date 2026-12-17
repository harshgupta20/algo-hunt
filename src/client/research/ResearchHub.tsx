'use client';

/**
 * The Research tab: the NIFTY research dashboard (research/, shown whole in a frame) and My scans — your own
 * Chartink-style scans of NSE / BSE stocks with RSI, RSI MA, Bollinger, DMI / ADX, MACD, Supertrend, moving averages…
 * on daily, weekly and monthly candles (the Equity screener, the same engine and saved strategies). Chosen by ?view=.
 * The dashboard frame stays loaded while My scans is open, so going back keeps its tab, filters and scroll.
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { LayoutDashboard, ScanSearch } from 'lucide-react';
import { Tabs } from '../components/ui';
import { prefillAlert } from '../equity/alerts/AlertsTab';
import { ScreenerTab } from '../equity/screener/ScreenerTab';

const VIEWS = [
  { value: 'dashboard' as const, label: 'Dashboard', icon: LayoutDashboard, help: { title: 'Research dashboard', body: 'Scanner (GFS), portfolio, heatmaps, turn dates, seasonality, backtests and the events calendar.' } },
  {
    value: 'scans' as const,
    label: 'My scans',
    icon: ScanSearch,
    help: {
      title: 'My scans',
      body: 'Scan stocks with your own rules: RSI, RSI MA, Bollinger Bands, DMI / ADX, MACD, Supertrend, moving averages and more, each on daily, weekly or monthly candles. Start from a ready-made scan or build your own, and save it as a strategy to run again.',
    },
  },
];
type View = (typeof VIEWS)[number]['value'];

export function ResearchHub() {
  const params = useSearchParams();
  const router = useRouter();
  const view: View = params.get('view') === 'scans' ? 'scans' : 'dashboard';
  const go = (v: View) => router.replace(v === 'dashboard' ? '/research' : '/research?view=scans');

  return (
    <div className="-m-6 flex h-[calc(100%+3rem)] flex-col">
      <div className="border-b border-ink-800 px-4 py-2">
        <Tabs value={view} onChange={go} items={VIEWS} />
      </div>
      <iframe src="/api/research/page" title="Research" className={view === 'dashboard' ? 'block min-h-0 w-full flex-1 border-0' : 'hidden'} />
      {view === 'scans' && (
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <ScreenerTab draft={null} onAlert={(p) => (prefillAlert(p), router.push('/equity?tab=alerts'))} />
        </div>
      )}
    </div>
  );
}
