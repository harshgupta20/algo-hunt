'use client';

/**
 * Screener: which stocks meet your rules (a Chartink-style scan built right here) or a saved strategy's entry at
 * their last completed check — fresh signals first, with values, market cap, and a CSV of the list.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BellPlus, Database, RotateCcw, Save, ScanSearch } from 'lucide-react';
import type { EqGroup, EqScreenJob, EqScreenRow, EqStrategyDefinition } from '@/shared/equity';
import { EQ_READY_SCANS, EQ_TIMEFRAME, all, cond, defaultDefinition, hasErrors, ind, mcapText, num, plainSymbol, validateDefinition } from '@/shared/equity';
import { Tooltip } from '../../components/Tooltip';
import { ColumnHead, FilterSummary, NoMatchRow, useTable, type Column } from '../../components/table/ColumnFilters';
import { Badge, EmptyState, Section, Segmented } from '../../components/ui';
import { Cell } from '../../components/form';
import { InlineSpinner } from '../../components/loaders';
import { eqApi } from '../api';
import { ChartLink } from '../ChartLink';
import { countLabel, downloadCsv, duration, num as fmtNum, pct, pnlClass, shortDate } from '../format';
import { E } from '../help';
import { JobProgress } from '../JobProgress';
import { StockPicker, StockSymbol, useSymbols, type StockSource } from '../StockPicker';
import { ConditionsView } from '../strategies/ConditionsView';

type Show = 'FRESH' | 'ENTRY' | 'ALL';
type Mode = 'RULES' | 'STRATEGY';

/** The example scan: RSI (14) crosses above 60 on daily, weekly and monthly candles. */
function exampleRules(): EqGroup {
  const rsi = ind('RSI', { period: 14 });
  return all('entry', { ...cond('e1', rsi, 'CROSSES_ABOVE', num(60)), tf: '1d' }, { ...cond('e2', rsi, 'CROSSES_ABOVE', num(60)), tf: '1w' }, { ...cond('e3', rsi, 'CROSSES_ABOVE', num(60)), tf: '1M' });
}

/** Your rules and scan name, kept in this browser between visits (nothing is saved to the server unless you save a strategy). */
const RULES_KEY = 'eq-scan-rules-v1';
function loadRules(): { rules: EqGroup; name: string } | null {
  try {
    const s = JSON.parse(localStorage.getItem(RULES_KEY) ?? 'null') as { rules?: EqGroup; name?: string } | null;
    return s?.rules?.type === 'AND' || s?.rules?.type === 'OR' ? { rules: s.rules, name: s.name ?? 'My scan' } : null;
  } catch {
    return null;
  }
}
function storeRules(rules: EqGroup, name: string) {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify({ rules, name }));
  } catch {
    // Private window / storage blocked: the rules still live for this visit.
  }
}

/** A scan as a strategy: your rules as the buy conditions, on daily candles (exits only matter if it's saved and backtested). */
const scanDefinition = (rules: EqGroup, name: string): EqStrategyDefinition => ({ ...defaultDefinition(), name: name.trim() || 'My scan', timeframe: '1d', entry: { when: rules, trigger: 'WHEN_TRUE' } });

let remembered: { mode: Mode; strategy: string; rules: EqGroup; name: string; source: StockSource; jobId: string | null; show: Show } | null = null;

const td = 'px-2.5 py-2 whitespace-nowrap align-top';
const th = 'px-2.5 py-2 font-medium';

const COLUMNS: Column<EqScreenRow>[] = [
  {
    key: 'stock',
    label: 'Stock',
    help: { title: 'Stock', body: 'Symbol and name (a BSE tag for a BSE listing).' },
    fields: [
      { key: 'stock', label: 'Stock', type: 'enum', value: (r) => plainSymbol(r.symbol) },
      { key: 'name', label: 'Name', type: 'text', value: (r) => r.name },
      { key: 'exchange', label: 'Exchange', type: 'enum', value: (r) => r.exchange ?? 'Index' },
    ],
  },
  { key: 'asOf', label: 'As of', help: E.screener.asOf, type: 'date', value: (r) => r.asOf },
  { key: 'close', label: 'Close', align: 'right', help: { title: 'Close', body: 'Closing price at the last check.' }, type: 'number', unit: '₹', value: (r) => r.close },
  { key: 'change', label: 'Change', align: 'right', help: E.screener.change, type: 'number', unit: '%', signed: true, value: (r) => r.changePct },
  { key: 'mcap', label: 'Mcap (₹ cr)', align: 'right', help: E.screener.mcap, type: 'number', value: (r) => r.mcapCr ?? null },
  {
    key: 'entry',
    label: 'Entry',
    help: E.screener.entry,
    type: 'enum',
    order: ['Fresh signal', 'True', 'No', 'Unknown', 'Data error'],
    value: (r) => (r.error ? 'Data error' : r.fresh ? 'Fresh signal' : r.entry === true ? 'True' : r.entry === false ? 'No' : 'Unknown'),
  },
  { key: 'exit', label: 'Exit', help: E.screener.exit, type: 'enum', order: ['Exit true', 'No', 'Unknown'], value: (r) => (r.exit === true ? 'Exit true' : r.exit === false ? 'No' : 'Unknown') },
  {
    key: 'conditions',
    label: 'Conditions',
    help: E.screener.values,
    fields: [
      { key: 'met', label: 'Conditions met', type: 'enum', noSort: true, value: (r) => r.leaves.filter((l) => l.value === true).map((l) => l.text) },
      { key: 'notMet', label: 'Conditions not met', type: 'enum', noSort: true, value: (r) => r.leaves.filter((l) => l.value === false).map((l) => l.text) },
      { key: 'metCount', label: 'How many met', type: 'number', value: (r) => r.leaves.filter((l) => l.value === true).length },
    ],
  },
];

function Leaves({ row }: { row: EqScreenRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.leaves.map((l, i) => (
        <span key={i} className={clsx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]', l.value === true ? 'border-accent/30 bg-accent/10 text-slate-200' : l.value === false ? 'border-ink-700 text-slate-400' : 'border-warn/30 text-warn')}>
          <span aria-hidden>{l.value === true ? '✓' : l.value === false ? '✗' : '?'}</span>
          {l.text}
          {(l.left !== null || l.right !== null) && (
            <span className="tabular-nums text-slate-500">
              ({[l.left, l.right].filter((v) => v !== null).map((v) => fmtNum(v)).join(' vs ')})
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

/** How many stocks' candles are on this computer for the last close (those scan with no Kite request). */
function CandleStore() {
  const st = useQuery({ queryKey: ['eq-candle-status'], queryFn: eqApi.candleStatus, refetchInterval: 30_000 });
  const d = st.data;
  if (!d) return null;
  return (
    <Tooltip content={{ ...E.screener.candles, ...(d.error ? { note: `Last problem: ${d.error}` } : {}) }}>
      <span className="flex cursor-help flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
        <Database className="h-3.5 w-3.5" />
        Ready to scan instantly (close of {shortDate(d.session)}):
        {d.groups.map((g) => (
          <span key={g.group} className={g.ready === g.total && g.total ? 'text-slate-300' : ''}>
            {g.label} {g.ready.toLocaleString('en-IN')}/{g.total.toLocaleString('en-IN')}
          </span>
        ))}
        {d.running ? <span className="text-accent-soft">· updating{d.current ? ` (${d.current})` : ''}{d.etaSeconds ? ` · ~${duration(d.etaSeconds)} left` : ''}</span> : !d.kite ? <span className="text-warn">· log in to Kite to fill it</span> : null}
      </span>
    </Tooltip>
  );
}

export function ScreenerTab({ initialStrategyId, draft, onAlert }: { initialStrategyId?: string; draft: EqStrategyDefinition | null; onAlert?: (p: { strategyId: string; source: StockSource; name: string }) => void }) {
  const qc = useQueryClient();
  const strategies = useQuery({ queryKey: ['eq-strategies'], queryFn: eqApi.strategies });
  const [mode, setMode] = useState<Mode>(() => (initialStrategyId || draft ? 'STRATEGY' : (remembered?.mode ?? 'RULES')));
  const [strategy, setStrategy] = useState(() => (initialStrategyId ? initialStrategyId : draft ? 'draft' : (remembered?.strategy ?? '')));
  const [rules, setRules] = useState<EqGroup>(() => remembered?.rules ?? exampleRules());
  const [name, setName] = useState(() => remembered?.name ?? 'My scan');
  const [source, setSource] = useState<StockSource>(remembered?.source ?? { kind: 'PRESET', preset: 'NIFTY500' });
  const [show, setShow] = useState<Show>(remembered?.show ?? 'ENTRY');
  const [jobId, setJobId] = useState<string | null>(remembered?.jobId ?? null);
  const [savedId, setSavedId] = useState<string | null>(null);
  useEffect(() => {
    if (remembered) return;
    const s = loadRules();
    if (s) (setRules(s.rules), setName(s.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the first visit
  }, []);
  useEffect(() => {
    remembered = { mode, strategy, rules, name, source, jobId, show };
  }, [mode, strategy, rules, name, source, jobId, show]);
  useEffect(() => storeRules(rules, name), [rules, name]);
  useEffect(() => {
    if (jobId) return;
    eqApi.latestScreen().then((j) => j && (qc.setQueryData(['eq-screen-job', j.id], j), setJobId(j.id)), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);
  useEffect(() => {
    if (!strategy && strategies.data?.length) setStrategy(strategies.data[0]!.id);
  }, [strategy, strategies.data]);

  const scan = useMemo(() => scanDefinition(rules, name), [rules, name]);
  const issues = useMemo(() => validateDefinition(scan), [scan]);
  const blocked = mode === 'RULES' && hasErrors(issues);
  const firstError = issues.find((i) => i.severity === 'error');

  // A scan from stored candles takes a second or two: ask often at first, then every second.
  const job = useQuery({
    queryKey: ['eq-screen-job', jobId],
    queryFn: () => eqApi.screenJob(jobId!),
    enabled: jobId !== null,
    retry: false,
    refetchInterval: (q) => (q.state.data?.status === 'RUNNING' ? (Date.now() - q.state.data.startedAt < 5_000 ? 250 : 1000) : false),
  });
  const j = job.data;
  const running = j?.status === 'RUNNING';
  const { symbols, loading } = useSymbols(source);
  const run = useMutation({
    mutationFn: () => eqApi.startScreen({ ...(mode === 'RULES' ? { definition: scan } : strategy === 'draft' ? { definition: draft! } : { strategyId: strategy }), symbols }),
    onSuccess: (s: EqScreenJob) => {
      qc.setQueryData(['eq-screen-job', s.id], s);
      setJobId(s.id);
    },
  });
  const save = useMutation({
    mutationFn: () => eqApi.createStrategy(scan),
    onSuccess: (s) => {
      setSavedId(s.id);
      void qc.invalidateQueries({ queryKey: ['eq-strategies'] });
    },
  });
  useEffect(() => setSavedId(null), [rules, name]);
  const alertMe = useMutation({
    mutationFn: async () => (savedId ? savedId : (await eqApi.createStrategy(scan)).id),
    onSuccess: (id) => {
      setSavedId(id);
      void qc.invalidateQueries({ queryKey: ['eq-strategies'] });
      onAlert?.({ strategyId: id, source, name: scan.name });
    },
  });
  const cancel = useMutation({ mutationFn: () => eqApi.cancelScreen(jobId!), onSuccess: (c) => qc.setQueryData(['eq-screen-job', c.id], c) });
  const result = j?.status === 'DONE' ? j.result : undefined;
  const rows = useMemo(() => (result?.rows ?? []).filter((r) => show === 'ALL' || (show === 'FRESH' ? r.fresh : r.entry === true)), [result, show]);
  const hasExit = !!result?.rows.some((r) => r.exit !== null);
  const hasMcap = !!result?.rows.some((r) => r.mcapCr !== undefined);
  const columns = useMemo(() => COLUMNS.filter((c) => (c.key !== 'exit' || hasExit) && (c.key !== 'mcap' || hasMcap)), [hasExit, hasMcap]);
  const t = useTable(rows, columns);
  const counts = { fresh: result?.rows.filter((r) => r.fresh).length ?? 0, entry: result?.rows.filter((r) => r.entry === true).length ?? 0, all: result?.rows.length ?? 0 };
  const canRun = (mode === 'RULES' ? !blocked : !!strategy) && symbols.length > 0 && !loading && !running && !run.isPending;

  return (
    <div className="flex flex-col gap-4">
      <Section title={mode === 'RULES' ? 'Scan stocks with your rules' : 'Screen stocks with a strategy'} help={mode === 'RULES' ? E.screener.rulesSection : E.screener.section}>
        <div className="flex flex-col gap-4">
          <Cell label="Scan with" help={E.screener.mode}>
            <Segmented
              label="Scan with"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'RULES', label: 'My rules', help: E.screener.rules },
                { value: 'STRATEGY', label: 'A strategy', help: E.backtest.strategy },
              ]}
            />
          </Cell>
          {mode === 'RULES' ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <Cell label="Scan name" help={E.screener.name}>
                  <input aria-label="Scan name" className="input w-56 py-1 text-xs" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                </Cell>
                <Tooltip content={E.screener.rulesTf}>
                  <span className="mb-1 cursor-help text-[11px] text-slate-500">Checked at every daily close · each leg on its own candles</span>
                </Tooltip>
                <Cell label="Ready-made scan" help={{ title: 'Ready-made scans', body: 'Load a ready-made scan into the rules below, then change any number, line or timeframe. Loading one replaces the rules you have now.' }}>
                  <select
                    aria-label="Ready-made scan"
                    className="input w-64 py-1 text-xs"
                    value=""
                    onChange={(e) => {
                      const s = EQ_READY_SCANS.find((x) => x.id === e.target.value);
                      if (s) (setRules(s.rules()), setName(s.name));
                    }}
                  >
                    <option value="">Load a ready-made scan…</option>
                    {EQ_READY_SCANS.map((s) => (
                      <option key={s.id} value={s.id} title={s.note}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Cell>
                <div className="ml-auto flex items-center gap-2">
                  <Tooltip content={E.screener.reset}>
                    <button type="button" className="btn-ghost py-1 text-xs" onClick={() => (setRules(exampleRules()), setName('My scan'))}>
                      <RotateCcw className="h-3.5 w-3.5" /> Start again
                    </button>
                  </Tooltip>
                  {onAlert && (
                    <Tooltip content={E.screener.alert}>
                      <button type="button" className="btn-ghost py-1 text-xs" disabled={blocked || alertMe.isPending} onClick={() => alertMe.mutate()}>
                        {alertMe.isPending ? <InlineSpinner /> : <BellPlus className="h-3.5 w-3.5" />} Alert me
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip content={savedId ? E.screener.saved : E.screener.save}>
                    <button type="button" className="btn-ghost py-1 text-xs" disabled={blocked || save.isPending || !!savedId} onClick={() => save.mutate()}>
                      {save.isPending ? <InlineSpinner /> : <Save className="h-3.5 w-3.5" />} {savedId ? 'Saved as a strategy' : 'Save as a strategy'}
                    </button>
                  </Tooltip>
                </div>
              </div>
              <ConditionsView label="Scan for" group={rules} onChange={setRules} tf="1d" issues={issues} path="entry" />
              {firstError && <p className="text-xs text-bear">{firstError.message}</p>}
              {(save.error || alertMe.error) && <p className="text-xs text-bear">{((save.error ?? alertMe.error) as Error).message}</p>}
            </div>
          ) : (
            <Cell label="Strategy" help={E.backtest.strategy}>
              <select aria-label="Strategy" className="input py-1.5 text-sm min-w-[18rem]" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                {!strategies.data?.length && !draft && <option value="">No saved strategies yet</option>}
                {draft && <option value="draft">Unsaved: {draft.name || 'new strategy'}</option>}
                {strategies.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {EQ_TIMEFRAME[s.definition.timeframe].label}
                  </option>
                ))}
              </select>
            </Cell>
          )}
          <StockPicker value={source} onChange={setSource} filters />
          <div className="flex flex-wrap items-center gap-3">
            <Tooltip content={E.screener.run}>
              <button type="button" className="btn-primary" disabled={!canRun} onClick={() => run.mutate()}>
                {run.isPending || running ? <InlineSpinner /> : <ScanSearch className="w-4 h-4" />} {mode === 'RULES' ? 'Scan' : 'Screen'} {symbols.length ? countLabel(symbols) : 'stocks'}
              </button>
            </Tooltip>
          </div>
          <CandleStore />
          {j && running && <JobProgress job={j} onCancel={() => cancel.mutate()} cancelling={cancel.isPending} />}
          {j?.status === 'CANCELLED' && <p className="text-xs text-slate-400">Screen cancelled.</p>}
          {j?.status === 'FAILED' && <p className="text-xs text-bear">{j.error}</p>}
          {(run.error || job.error) && <p className="text-xs text-bear">{((run.error ?? job.error) as Error).message}</p>}
        </div>
      </Section>

      {result && (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-2">
            <h3 className="ui-section-title text-sm font-semibold text-slate-200">{result.strategyName}</h3>
            <Segmented
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { value: 'FRESH', label: `Fresh signals (${counts.fresh})`, help: E.screener.fresh },
                { value: 'ENTRY', label: `Entry true (${counts.entry})`, help: E.screener.entry },
                { value: 'ALL', label: `All (${counts.all})`, help: E.screener.filter },
              ]}
            />
            <Tooltip content={{ title: 'Download CSV', body: 'Every stock with its exchange, market cap, signal and condition values.' }} className="ml-auto">
              <button
                type="button"
                className="btn-ghost py-1 text-xs"
                onClick={() =>
                  downloadCsv(
                    `equity-screen-${result.strategyName.replace(/\W+/g, '-')}.csv`,
                    ['symbol', 'exchange', 'name', 'mcap_cr', 'as_of', 'close', 'change_pct', 'entry', 'fresh', 'exit', 'conditions'],
                    result.rows.map((r) => [
                      plainSymbol(r.symbol),
                      r.exchange ?? 'INDEX',
                      r.name,
                      r.mcapCr ?? null,
                      r.asOf,
                      r.close,
                      r.changePct,
                      r.entry,
                      r.fresh,
                      r.exit,
                      r.leaves.map((l) => `${l.value === true ? 'Y' : l.value === false ? 'N' : '?'} ${l.text}`).join(' | '),
                    ]),
                  )
                }
              >
                Download CSV
              </button>
            </Tooltip>
          </div>
          <p className="px-4 pb-2 text-[11px] text-slate-500">{result.notes.join(' ')}</p>
          {rows.length ? (
            <div className="overflow-x-auto">
              <FilterSummary table={t} noun="stocks" />
              <table className="w-full text-xs">
                <thead className="bg-ink-850 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {columns.map((c) => (
                      <ColumnHead key={c.key} table={t} k={c.key} className={th} />
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-700/50">
                  <NoMatchRow table={t} colSpan={columns.length} />
                  {t.rows.map((r) => (
                    <tr key={r.symbol} className="hover:bg-ink-800/40">
                      <td className={td}>
                        <div className="flex items-center gap-1.5">
                          <Tooltip content={{ title: plainSymbol(r.symbol), body: r.name }}>
                            <StockSymbol symbol={r.symbol} className="font-medium text-slate-200" />
                          </Tooltip>
                          <ChartLink symbol={r.symbol} tf={result.timeframe} />
                        </div>
                      </td>
                      <td className={clsx(td, 'text-slate-400')}>{shortDate(r.asOf)}</td>
                      <td className={clsx(td, 'text-right tabular-nums')}>{fmtNum(r.close)}</td>
                      <td className={clsx(td, 'text-right tabular-nums', pnlClass(r.changePct))}>{pct(r.changePct, 2)}</td>
                      {hasMcap && (
                        <td className={clsx(td, 'text-right tabular-nums text-slate-300')}>
                          <Tooltip content={E.screener.mcap}>
                            <span>{r.mcapCr === undefined ? '—' : mcapText(r.mcapCr).replace(/^₹| cr$/g, '')}</span>
                          </Tooltip>
                        </td>
                      )}
                      <td className={td}>
                        {r.error ? (
                          <span className="text-warn">{r.error}</span>
                        ) : r.fresh ? (
                          <Tooltip content={E.screener.fresh}>
                            <Badge tone="accent">Fresh signal</Badge>
                          </Tooltip>
                        ) : r.entry === true ? (
                          <Badge>True</Badge>
                        ) : r.entry === false ? (
                          <span className="text-slate-500">No</span>
                        ) : (
                          <span className="text-warn">?</span>
                        )}
                      </td>
                      {hasExit && <td className={td}>{r.exit === true ? <Badge>Exit true</Badge> : r.exit === false ? <span className="text-slate-500">No</span> : <span className="text-slate-600">—</span>}</td>}
                      <td className={td}>
                        <Leaves row={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title={show === 'FRESH' ? 'No fresh signals at the last check' : show === 'ENTRY' ? 'No stock meets the entry right now' : 'No stocks'} hint={show !== 'ALL' ? 'Switch to “All” to see every stock’s values.' : undefined} />
          )}
        </section>
      )}
    </div>
  );
}
