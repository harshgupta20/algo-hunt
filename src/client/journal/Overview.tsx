'use client';

/** Overview: capital, P&L and % return, money in trades, open risk; the accounts side by side; the curve, the months; what needs a look. */
import { useMemo } from 'react';
import clsx from 'clsx';
import { FileSpreadsheet, Plus, Smartphone } from 'lucide-react';
import { ALL_TIME, bookedCurve, bookedIn, monthly, stats, type JrPosition } from '@/shared/journal';
import { useTable, FilterSummary, NoMatchRow, type Column } from '../components/table/ColumnFilters';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { StatCard } from '../components/ui';
import { CurveCharts, compactInr } from '../equity/backtest/charts';
import { inr, num, pct, pnlClass, shortDate } from '../equity/format';
import { J } from './help';
import { Heads, Pnl, rText, signed, td } from './parts';
import type { JournalData } from './useJournal';
import { useChargesView } from './Charges';

interface AccountRow {
  name: string;
  broker: string | null;
  capital: number | null;
  booked: number;
  unrealized: number;
  total: number;
  returnPct: number | null;
  invested: number;
  deployedPct: number | null;
  cash: number | null;
  open: number;
  openRisk: number;
  closed: number;
  winRate: number | null;
}

const ACCOUNT_COLS: Column<AccountRow>[] = [
  { key: 'name', label: 'Account', help: J.col.account, type: 'text', value: (r) => r.name },
  { key: 'capital', label: 'Capital', align: 'right', help: J.stat.capital, type: 'number', unit: '₹', value: (r) => r.capital },
  { key: 'booked', label: 'Booked', align: 'right', help: J.stat.booked, type: 'number', unit: '₹', signed: true, value: (r) => r.booked },
  { key: 'open', label: 'Open P&L', align: 'right', help: J.stat.open, type: 'number', unit: '₹', signed: true, value: (r) => r.unrealized },
  { key: 'total', label: 'Total', align: 'right', help: J.stat.total, type: 'number', unit: '₹', signed: true, value: (r) => r.total },
  { key: 'ret', label: 'Return', align: 'right', help: J.stat.total, type: 'number', unit: '%', signed: true, value: (r) => r.returnPct },
  { key: 'invested', label: 'In trades', align: 'right', help: J.stat.invested, type: 'number', unit: '₹', value: (r) => r.invested },
  { key: 'cash', label: 'Free cash', align: 'right', help: J.stat.cash, type: 'number', unit: '₹', value: (r) => r.cash },
  { key: 'positions', label: 'Open', align: 'right', help: J.stat.positions, type: 'number', value: (r) => r.open },
  { key: 'risk', label: 'Open risk', align: 'right', help: J.stat.risk, type: 'number', unit: '₹', value: (r) => r.openRisk },
  { key: 'closed', label: 'Closed', align: 'right', help: J.stat.winRate, type: 'number', value: (r) => r.closed },
  { key: 'win', label: 'Win rate', align: 'right', help: J.stat.winRate, type: 'number', unit: '%', value: (r) => r.winRate },
];

interface MonthRow {
  month: string;
  pnl: number;
  pctOfCapital: number | null;
  trades: number;
  wins: number;
}

const MONTH_COLS: Column<MonthRow>[] = [
  { key: 'month', label: 'Month', help: J.overview.months, type: 'text', value: (r) => r.month },
  { key: 'pnl', label: 'Booked', align: 'right', help: J.stat.booked, type: 'number', unit: '₹', signed: true, value: (r) => r.pnl },
  { key: 'pct', label: '% capital', align: 'right', help: J.overview.months, type: 'number', unit: '%', signed: true, value: (r) => r.pctOfCapital },
  { key: 'trades', label: 'Closed', align: 'right', help: J.stat.winRate, type: 'number', value: (r) => r.trades },
  { key: 'wins', label: 'Won', align: 'right', help: J.stat.winRate, type: 'number', value: (r) => r.wins },
];

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function Overview({ d, onAccount, onAdd, onSetup, onCharges }: { d: JournalData; onAccount: (name: string) => void; onAdd: () => void; onSetup: () => void; onCharges: () => void }) {
  const { summary: s, shown, view, settings, capitals } = d;
  const charges = useChargesView(d);
  const open = useMemo(() => shown.filter((p) => p.open), [shown]);

  const accountRows = useMemo(() => {
    const names = view.accounts ?? d.accounts;
    return names.map((name): AccountRow => {
      const list = shown.filter((p) => p.account === name);
      const op = list.filter((p) => p.open);
      const acc = settings?.accounts.find((a) => a.name === name);
      const capital = acc?.capital ?? null;
      const booked = bookedIn(list, view);
      const unrealized = op.reduce((x, p) => x + (p.unrealized ?? 0), 0);
      const invested = op.reduce((x, p) => x + p.openCost, 0);
      const closed = stats(list.filter((p) => !p.open && p.closeDate && (!view.from || p.closeDate >= view.from) && (!view.to || p.closeDate <= view.to)));
      return {
        name,
        broker: acc?.broker ?? null,
        capital,
        booked,
        unrealized,
        total: booked + unrealized,
        returnPct: capital ? ((booked + unrealized) / capital) * 100 : null,
        invested,
        deployedPct: capital ? (invested / capital) * 100 : null,
        cash: capital ? capital + bookedIn(list, ALL_TIME) - invested : null,
        open: op.length,
        openRisk: op.reduce((x, p) => x + (p.riskNow ?? 0), 0),
        closed: closed.trades,
        winRate: closed.winRate,
      };
    });
  }, [view, d.accounts, shown, settings]);
  const accT = useTable(accountRows, ACCOUNT_COLS);

  const months = useMemo(() => monthly(shown, view).map((m): MonthRow => ({ ...m, pctOfCapital: s.capital ? (m.pnl / s.capital) * 100 : null })), [shown, view, s.capital]);
  const monthT = useTable(months, MONTH_COLS, { sort: { key: 'month', desc: true } });
  const curve = useMemo(() => bookedCurve(shown, view, s.capital), [shown, view, s.capital]);

  const attention = useMemo(
    () =>
      open
        .map((p) => ({
          p,
          why:
            p.stop === null
              ? { text: 'No stop-loss', tone: 'warn' as const }
              : p.ltp !== null && p.ltp * (p.direction === 'LONG' ? 1 : -1) <= p.stop * (p.direction === 'LONG' ? 1 : -1)
                ? { text: `Below the stop-loss ${num(p.stop)}`, tone: 'bear' as const }
                : p.toStopPct !== null && Math.abs(p.toStopPct) <= 3
                  ? { text: `${pct(p.toStopPct, 1)} to the stop-loss`, tone: 'warn' as const }
                  : p.target !== null && p.ltp !== null && p.toTargetPct !== null && p.toTargetPct <= 0
                    ? { text: `Past the target ${num(p.target)}`, tone: 'bull' as const }
                    : null,
        }))
        .filter((x): x is { p: JrPosition; why: NonNullable<typeof x.why> } => !!x.why),
    [open],
  );
  const biggest = useMemo(() => [...open].sort((a, b) => (b.value ?? b.openCost) - (a.value ?? a.openCost)).slice(0, 6), [open]);
  const closedShown = s.stats.trades;

  return (
    <div className="flex flex-col gap-4">
      {!d.state.data?.orders.length && <GetStarted onAdd={onAdd} onSetup={onSetup} linked={(settings?.sources.length ?? 0) > 0} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Capital" value={s.capital ? compactInr(s.capital) : '—'} hint={s.capitalMissing.length ? `No capital set: ${s.capitalMissing.join(', ')}` : `${(view.accounts ?? d.accounts).length} account${(view.accounts ?? d.accounts).length === 1 ? '' : 's'}`} help={J.stat.capital} />
        <StatCard label="Total P&L" value={<Pnl v={s.total} />} hint={s.returnPct !== null ? `${pct(s.returnPct, 2)} on capital` : 'Set the capital in Setup for %'} tone={s.total > 0 ? 'bull' : s.total < 0 ? 'bear' : undefined} help={J.stat.total} />
        <StatCard label="Booked" value={<Pnl v={s.booked} />} hint={s.bookedPct !== null ? `${pct(s.bookedPct, 2)} · ${closedShown} closed trade${closedShown === 1 ? '' : 's'}` : `${closedShown} closed trades`} help={J.stat.booked} />
        <StatCard label="Open P&L" value={<Pnl v={s.unrealized} />} hint={`${s.open} position${s.open === 1 ? '' : 's'}${s.noPrice ? ` · ${s.noPrice} without a price` : ''}`} help={J.stat.open} />
        <StatCard label="Today" value={s.dayChange === null ? '—' : <Pnl v={s.dayChange} />} hint={d.quotes.data?.some((q) => q.from === 'KITE') ? 'Kite prices' : 'Last stored closes — log in to Kite for live prices'} help={J.stat.today} />
        <StatCard label="Money in trades" value={compactInr(s.invested)} hint={s.deployedPct !== null ? `${num(s.deployedPct, 1)}% of capital · worth ${compactInr(s.value)}` : `worth ${compactInr(s.value)}`} help={J.stat.invested} />
        <StatCard label="Free cash" value={s.cash === null ? '—' : compactInr(s.cash)} hint={s.capital ? `${num((s.cash! / s.capital) * 100, 1)}% of capital` : undefined} help={J.stat.cash} />
        <StatCard label="Open risk" value={compactInr(s.openRisk)} hint={`${s.openRiskPct !== null ? `${num(s.openRiskPct, 2)}% of capital` : ''}${s.noStop ? `${s.openRiskPct !== null ? ' · ' : ''}${s.noStop} without a stop-loss` : ''}` || undefined} help={J.stat.risk} />
        <StatCard label="If all stops hit" value={<Pnl v={s.atStop} />} hint="the holdings’ P&L at their stop-losses" help={J.stat.atStop} />
        <StatCard
          label="Win rate"
          value={s.stats.winRate === null ? '—' : `${num(s.stats.winRate, 0)}%`}
          hint={s.stats.trades ? `PF ${s.stats.profitFactor === null ? '—' : num(s.stats.profitFactor, 2)} · avg ${rText(s.stats.avgR)} · ${signed(s.stats.expectancy)} a trade` : 'no closed trades in the period'}
          help={{ ...J.stat.winRate, note: `${J.stat.profitFactor.title}: ${J.stat.profitFactor.body} ${J.stat.avgR.title}: ${J.stat.avgR.body}` }}
        />
      </div>
      {charges.total.charges.total > 0 && (
        <p className="-mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
          <Tooltip content={J.charges.overview}>
            <span>
              Charges {inr(charges.total.charges.total, 0)} ({num((charges.total.charges.total / (charges.total.charges.turnover || 1)) * 100, 3)}% of the turnover)
            </span>
          </Tooltip>
          <span>·</span>
          <Tooltip content={J.charges.after}>
            <span>
              booked after charges <Pnl v={charges.total.booked - charges.total.charges.total} />
            </span>
          </Tooltip>
          <Tooltip content={{ title: 'Charges tab', body: 'Brokerage, DP charges, taxes and other charges per account, with each rate.' }}>
            <button type="button" className="text-accent-soft hover:underline" onClick={onCharges}>
              Breakdown →
            </button>
          </Tooltip>
        </p>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Accounts</h3>
          <InfoTip content={J.overview.accounts} />
        </div>
        <div className="overflow-x-auto">
          <FilterSummary table={accT} noun="accounts" />
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={accT} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={accT} colSpan={ACCOUNT_COLS.length} />
              {accT.rows.map((r) => (
                  <tr key={r.name} className="cursor-pointer hover:bg-ink-800/60" onClick={() => onAccount(r.name)}>
                    <td className={clsx(td, 'font-sans font-medium text-slate-200')}>
                      <Tooltip content={{ title: r.name, body: 'Click the row to show only this account.', note: r.broker ?? undefined }}>
                        <span>
                          {r.name}
                          {r.broker && <span className="ml-1.5 text-[10px] font-normal text-slate-500">{r.broker}</span>}
                        </span>
                      </Tooltip>
                    </td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{r.capital ? inr(r.capital, 0) : <span className="text-warn">not set</span>}</td>
                    <td className={clsx(td, 'text-right')}>
                      <Pnl v={r.booked} />
                    </td>
                    <td className={clsx(td, 'text-right')}>
                      <Pnl v={r.unrealized} />
                    </td>
                    <td className={clsx(td, 'text-right font-semibold')}>
                      <Pnl v={r.total} />
                    </td>
                    <td className={clsx(td, 'text-right font-semibold', pnlClass(r.returnPct))}>{pct(r.returnPct, 2)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>
                      {inr(r.invested, 0)}
                      {r.deployedPct !== null && <span className="ml-1 text-[10px] text-slate-500">{num(r.deployedPct, 0)}%</span>}
                    </td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{r.cash === null ? '—' : inr(r.cash, 0)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{r.open}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>
                      {inr(r.openRisk, 0)}
                      {r.capital ? <span className="ml-1 text-[10px] text-slate-500">{num((r.openRisk / r.capital) * 100, 1)}%</span> : null}
                    </td>
                    <td className={clsx(td, 'text-right text-slate-400')}>{r.closed}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{r.winRate === null ? '—' : `${num(r.winRate, 0)}%`}</td>
                  </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">Needs a look</h3>
            <InfoTip content={J.overview.attention} />
            <span className="text-[11px] text-slate-500">{attention.length ? `${attention.length} holding${attention.length === 1 ? '' : 's'}` : 'nothing right now'}</span>
          </div>
          <ul className="flex flex-col divide-y divide-ink-700/50 text-xs">
            {attention.slice(0, 12).map(({ p, why }) => (
              <li key={p.key} className="flex items-center gap-2 py-1.5">
                <span className="w-28 font-medium text-slate-200">{p.symbol}</span>
                <span className="w-24 truncate text-[11px] text-slate-500">{p.account}</span>
                <span className={clsx('text-[11px]', why.tone === 'bear' ? 'text-bear' : why.tone === 'bull' ? 'text-bull' : 'text-warn')}>{why.text}</span>
                <span className="ml-auto tabular-nums">
                  <Pnl v={p.unrealized} p={p.avgOpen && p.ltp ? ((p.ltp - p.avgOpen) / p.avgOpen) * 100 * (p.direction === 'LONG' ? 1 : -1) : null} />
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card p-4">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">Biggest holdings</h3>
            <InfoTip content={J.overview.biggest} />
          </div>
          <ul className="flex flex-col gap-1.5 text-xs">
            {biggest.map((p) => {
              const v = p.value ?? p.openCost;
              const w = s.capital ? (v / s.capital) * 100 : s.value ? (v / s.value) * 100 : 0;
              return (
                <li key={p.key} className="flex items-center gap-2">
                  <span className="w-28 font-medium text-slate-200">{p.symbol}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded bg-ink-800">
                    <div className="h-full rounded bg-accent/70" style={{ width: `${Math.min(100, w)}%` }} />
                  </div>
                  <span className="w-16 text-right tabular-nums text-slate-300">{num(w, 1)}%</span>
                  <span className="w-20 text-right tabular-nums text-slate-400">{compactInr(v)}</span>
                </li>
              );
            })}
            {!biggest.length && <li className="text-slate-500">Nothing held.</li>}
          </ul>
          {biggest.length > 0 && <p className="mt-2 text-[10px] text-slate-500">{s.capital ? '% of the capital' : '% of the holdings’ value (no capital set)'}</p>}
        </section>
      </div>

      <section className="card p-4">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Booked P&L</h3>
          <InfoTip content={J.overview.curve} />
          {curve.length > 0 && (
            <span className="text-[11px] text-slate-500">
              {shortDate(curve[0]!.date)} → {shortDate(curve.at(-1)!.date)}
              {s.capital ? ` · falls from the best as % of the ${compactInr(s.capital)} capital` : ' · set the capital in Setup to see the falls from the best as %'}
            </span>
          )}
        </div>
        {curve.length > 1 ? <CurveCharts points={curve} capital={s.capital === null ? null : 0} label="Booked P&L" help={J.overview.curve} /> : <p className="py-6 text-center text-xs text-slate-500">Nothing booked in the period yet.</p>}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="ui-section-title text-sm font-semibold text-slate-200">Months</h3>
          <InfoTip content={J.overview.months} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-ink-850 text-[10px] text-slate-500">
              <Heads table={monthT} />
            </thead>
            <tbody className="divide-y divide-ink-700/50">
              <NoMatchRow table={monthT} colSpan={MONTH_COLS.length} />
              {monthT.rows.map((m) => (
                <tr key={m.month}>
                  <td className={clsx(td, 'font-sans text-slate-200')}>{monthLabel(m.month)}</td>
                  <td className={clsx(td, 'text-right font-semibold')}>
                    <Pnl v={m.pnl} />
                  </td>
                  <td className={clsx(td, 'text-right', pnlClass(m.pctOfCapital))}>{pct(m.pctOfCapital, 2)}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>{m.trades}</td>
                  <td className={clsx(td, 'text-right text-slate-300')}>
                    {m.wins}
                    {m.trades > 0 && <span className="ml-1 text-[10px] text-slate-500">{num((m.wins / m.trades) * 100, 0)}%</span>}
                  </td>
                </tr>
              ))}
              {!months.length && (
                <tr>
                  <td colSpan={MONTH_COLS.length} className="py-6 text-center text-slate-500">
                    No Sells in the period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** No rows yet: the two ways in — here, or from the phone through the Google Form. */
function GetStarted({ onAdd, onSetup, linked }: { onAdd: () => void; onSetup: () => void; linked: boolean }) {
  return (
    <section className="card border-accent/40 p-4">
      <h3 className="ui-section-title mb-1 text-sm font-semibold text-slate-200">Start your journal</h3>
      <p className="mb-3 text-xs text-slate-400">Two ways to put trades in — use either or both; everything below fills in from them.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-ink-700 p-3">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Plus className="h-4 w-4 text-accent" /> On this computer
          </div>
          <p className="mb-2 text-[11px] text-slate-400">Add each Buy and Sell here. Square off, Buy more and Move SL then sit on every holding.</p>
          <Tooltip content={J.add}>
            <button type="button" className="btn-primary whitespace-nowrap py-1 text-xs" onClick={onAdd}>
              Add trade
            </button>
          </Tooltip>
        </div>
        <div className="rounded-lg border border-ink-700 p-3">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Smartphone className="h-4 w-4 text-accent" /> From your phone (Google Form)
          </div>
          <p className="mb-2 text-[11px] text-slate-400">
            Make the Google Form once, open it on your phone from the home screen, and paste its responses sheet’s link in Setup — new rows show up here when the app starts and once a day (or click Read now in Setup).
          </p>
          <Tooltip content={{ title: 'Google Form and sheet link', body: 'Setup → “Paste your Google Sheet link here”: the steps for the form, the phone shortcut and where the link goes.' }}>
            <button type="button" className="btn-ghost inline-flex items-center gap-1.5 whitespace-nowrap py-1 text-xs" onClick={onSetup}>
              <FileSpreadsheet className="h-3.5 w-3.5" /> {linked ? 'Sheet link (Setup)' : 'Set up the Google Form'}
            </button>
          </Tooltip>
        </div>
      </div>
    </section>
  );
}
