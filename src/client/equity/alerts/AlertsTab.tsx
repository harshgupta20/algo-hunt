'use client';

/**
 * Alerts: a saved strategy (or saved scan) on a stock list, checked after every daily close — the stocks that just
 * matched go to Telegram / email (and stay here, under Signals), and with paper trades on, each is bought on paper
 * at the next open and run with the strategy's exits.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BellPlus, Pencil, Send, Trash2 } from 'lucide-react';
import type { EqAlert, EqAlertInput, EqAlertRun, EqPaperTrade, EqStockSource } from '@/shared/equity';
import { EQ_EXCHANGE_FILTERS, EQ_PRESETS, plainSymbol } from '@/shared/equity';
import { Tooltip } from '../../components/Tooltip';
import { ColumnHead, FilterSummary, NoMatchRow, useTable, type Column } from '../../components/table/ColumnFilters';
import { Badge, EmptyState, Section, Segmented, Toggle } from '../../components/ui';
import { Cell } from '../../components/form';
import { InlineSpinner } from '../../components/loaders';
import { eqApi } from '../api';
import { downloadCsv, istDateTime, num, pct, pnlClass, shortDate, signedInr } from '../format';
import { E } from '../help';
import { StockPicker, StockSymbol, type StockSource } from '../StockPicker';

/** What the Screener's "Alert me" hands over: the saved scan and its stock list. */
let prefill: { strategyId: string; source: StockSource; name: string } | null = null;
export const prefillAlert = (p: NonNullable<typeof prefill>) => (prefill = p);

/** "NIFTY 500 · NSE + BSE · ≥ ₹1,000 cr", "Swing (watchlist)", "12 picked". */
function sourceLabel(s: EqStockSource, watchlists: Array<{ id: string; name: string }>): string {
  if (s.kind === 'PICK') return `${s.symbols.length} picked`;
  if (s.kind === 'WATCHLIST') return `${watchlists.find((w) => w.id === s.id)?.name ?? 'Watchlist'} (watchlist)`;
  const parts = [EQ_PRESETS.find((p) => p.value === s.preset)?.label ?? s.preset];
  if (s.exchange && s.exchange !== 'NSE') parts.push(EQ_EXCHANGE_FILTERS.find((x) => x.value === s.exchange)!.label);
  if (s.minMcapCr) parts.push(`≥ ₹${s.minMcapCr.toLocaleString('en-IN')} cr`);
  return parts.join(' · ');
}

const blank = (strategyId = ''): EqAlertInput => ({
  name: '',
  strategyId,
  source: { kind: 'PRESET', preset: 'NIFTY500' },
  stocksLabel: '',
  channels: { telegram: true, email: true },
  paper: true,
  enabled: true,
});

function AlertForm({ initial, editing, onDone }: { initial: EqAlertInput; editing: string | null; onDone: () => void }) {
  const qc = useQueryClient();
  const strategies = useQuery({ queryKey: ['eq-strategies'], queryFn: eqApi.strategies });
  const watchlists = useQuery({ queryKey: ['eq-watchlists'], queryFn: eqApi.watchlists });
  const channels = useQuery({ queryKey: ['eq-alert-channels'], queryFn: eqApi.alertChannels, staleTime: 60_000 });
  const [a, setA] = useState<EqAlertInput>(initial);
  const strategyId = a.strategyId || strategies.data?.[0]?.id || '';
  const save = useMutation({
    mutationFn: () => {
      const name = a.name.trim() || strategies.data?.find((s) => s.id === strategyId)?.name || 'My alert';
      const input = { ...a, name, strategyId, stocksLabel: sourceLabel(a.source, watchlists.data ?? []) };
      return editing ? eqApi.updateAlert(editing, input) : eqApi.createAlert(input);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['eq-alerts'] });
      onDone();
    },
  });
  const tg = channels.data?.telegram;
  const em = channels.data?.email;
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-ink-700/60 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Cell label="Alert name" help={E.alerts.name}>
          <input aria-label="Alert name" className="input w-56 py-1 text-xs" maxLength={80} placeholder="The strategy’s name" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} />
        </Cell>
        <Cell label="Strategy / scan" help={E.alerts.strategy}>
          <select aria-label="Alert strategy" className="input min-w-[16rem] py-1 text-xs" value={strategyId} onChange={(e) => setA({ ...a, strategyId: e.target.value })}>
            {!strategies.data?.length && <option value="">No saved strategies yet — save a scan from the Screener</option>}
            {strategies.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Cell>
        <Cell label="When stocks match" help={E.alerts.action}>
          <Segmented
            label="When stocks match"
            value={a.paper ? 'PAPER' : 'ALERT'}
            onChange={(v) => setA({ ...a, paper: v === 'PAPER' })}
            options={[
              { value: 'ALERT', label: 'Alert', help: E.alerts.action },
              { value: 'PAPER', label: 'Alert + paper trade', help: E.alerts.paper },
            ]}
          />
        </Cell>
      </div>
      <StockPicker value={a.source} onChange={(source) => setA({ ...a, source })} filters />
      <div className="flex flex-wrap items-center gap-4">
        <Toggle
          checked={a.channels.telegram && !!tg?.configured}
          disabled={!tg?.configured}
          onChange={(telegram) => setA({ ...a, channels: { ...a.channels, telegram } })}
          label="Telegram"
          help={{ ...E.alerts.telegram, note: tg?.detail }}
        />
        <Toggle
          checked={a.channels.email && !!em?.configured}
          disabled={!em?.configured}
          onChange={(email) => setA({ ...a, channels: { ...a.channels, email } })}
          label="Email"
          help={{ ...E.alerts.email, note: em?.detail }}
        />
        <span className="text-[11px] text-slate-500">Always kept here under Signals.</span>
        <div className="ml-auto flex items-center gap-2">
          <Tooltip content={{ title: 'Cancel', body: 'Close without saving.' }}>
            <button type="button" className="btn-ghost py-1 text-xs" onClick={onDone}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip content={E.alerts.save}>
            <button type="button" className="btn-primary py-1 text-xs" disabled={!strategyId || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? <InlineSpinner /> : <BellPlus className="h-3.5 w-3.5" />} {editing ? 'Save changes' : 'Save alert'}
            </button>
          </Tooltip>
        </div>
      </div>
      {save.error && <p className="text-xs text-bear">{(save.error as Error).message}</p>}
    </div>
  );
}

function AlertRow({ a, onEdit }: { a: EqAlert; onEdit: () => void }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => {
      const { id: _id, strategyName: _n, state: _s, createdAt: _c, updatedAt: _u, ...input } = a;
      return eqApi.updateAlert(a.id, { ...input, enabled });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['eq-alerts'] }),
  });
  const remove = useMutation({
    mutationFn: () => eqApi.removeAlert(a.id),
    onSuccess: () => (void qc.invalidateQueries({ queryKey: ['eq-alerts'] }), void qc.invalidateQueries({ queryKey: ['eq-paper'] })),
  });
  const s = a.state;
  return (
    <tr className="hover:bg-ink-800/40">
      <td className="px-2.5 py-2 align-top">
        <div className="font-medium text-slate-200">{a.name}</div>
        <div className="text-[11px] text-slate-500">{a.strategyName ?? <span className="text-warn">strategy deleted</span>}</div>
      </td>
      <td className="px-2.5 py-2 align-top text-slate-300">{a.stocksLabel}</td>
      <td className="px-2.5 py-2 align-top">
        <div className="flex flex-wrap gap-1">
          {a.paper && <Badge tone="accent">Paper</Badge>}
          {a.channels.telegram && <Badge>Telegram</Badge>}
          {a.channels.email && <Badge>Email</Badge>}
        </div>
      </td>
      <td className="px-2.5 py-2 align-top text-[11px]">
        <Tooltip content={E.alerts.lastCheck}>
          <span className="text-slate-400">{s.checked ? `${shortDate(s.checked)} · ${s.lastHits} stock${s.lastHits === 1 ? '' : 's'}` : 'Not checked yet'}</span>
        </Tooltip>
        {s.error && <div className="text-warn">{s.error}</div>}
      </td>
      <td className="px-2.5 py-2 align-top">
        <div className="flex items-center gap-1.5">
          <Toggle checked={a.enabled} onChange={(v) => toggle.mutate(v)} label={a.enabled ? 'On' : 'Off'} help={E.alerts.enabled} disabled={toggle.isPending} />
          <Tooltip content={E.alerts.edit}>
            <button type="button" aria-label={`Edit ${a.name}`} className="rounded p-1 text-slate-400 hover:bg-ink-800 hover:text-slate-200" onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={E.alerts.remove}>
            <button
              type="button"
              aria-label={`Delete ${a.name}`}
              className={clsx('rounded p-1 hover:bg-ink-800', confirm ? 'text-bear' : 'text-slate-400 hover:text-bear')}
              onClick={() => (confirm ? remove.mutate() : setConfirm(true))}
              onBlur={() => setConfirm(false)}
            >
              {confirm ? <span className="text-[11px] font-semibold">Delete?</span> : <Trash2 className="h-3.5 w-3.5" />}
            </button>
          </Tooltip>
        </div>
        {(toggle.error || remove.error) && <div className="text-[11px] text-bear">{((toggle.error ?? remove.error) as Error).message}</div>}
      </td>
    </tr>
  );
}

function RunCard({ r }: { r: EqAlertRun }) {
  return (
    <div className="rounded-lg border border-ink-700/60 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-200">{r.alertName}</span>
        <span className="text-slate-400">
          {shortDate(r.checkDate)} close · {r.hits.length} stock{r.hits.length === 1 ? '' : 's'}
        </span>
        {r.late && (
          <Tooltip content={E.alerts.late}>
            <Badge tone="warn">Found later</Badge>
          </Tooltip>
        )}
        {r.paper && <Badge tone="accent">Paper</Badge>}
        <span className="ml-auto flex items-center gap-1.5 text-[11px]">
          {r.deliveries.map((d, i) => (
            <Tooltip
              key={i}
              content={{ ...E.alerts.delivery, title: `${d.channel === 'telegram' ? 'Telegram' : 'Email'}${d.target ? ` · ${d.target}` : ''}`, note: d.error ?? `Sent ${istDateTime(d.sentAt)}` }}
            >
              <span className={d.status === 'sent' ? 'text-slate-400' : 'text-bear'}>
                {d.status === 'sent' ? '✓' : '✗'} {d.channel === 'telegram' ? 'Telegram' : 'Email'}
              </span>
            </Tooltip>
          ))}
          <span className="text-slate-600">{istDateTime(r.ranAt)}</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {r.hits.map((h) => (
          <Tooltip
            key={h.symbol}
            content={{
              title: `${plainSymbol(h.symbol)} · ${h.name}`,
              body: h.leaves
                .map(
                  (l) =>
                    `${l.value === true ? '✓' : l.value === false ? '✗' : '?'} ${l.text}${
                      [l.left, l.right].some((v) => v !== null)
                        ? ` (${[l.left, l.right]
                            .filter((v) => v !== null)
                            .map((v) => num(v))
                            .join(' vs ')})`
                        : ''
                    }`,
                )
                .join('\n'),
              note: [h.close !== null ? `Close ₹${num(h.close)}` : null, typeof h.mcapCr === 'number' ? `Mcap ₹${num(h.mcapCr, 0)} cr` : null].filter(Boolean).join(' · ') || undefined,
            }}
          >
            <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs text-slate-200">
              <StockSymbol symbol={h.symbol} />
              {h.close !== null && <span className="tabular-nums text-slate-400">₹{num(h.close)}</span>}
            </span>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

const STATUS_LABEL = { PENDING: 'Pending', OPEN: 'Open', CLOSED: 'Closed' } as const;
const REASON: Record<string, string> = { TARGET: 'Target', STOP_LOSS: 'Stop-loss', TRAILING_STOP: 'Trailing stop', PYRAMID_STOP: 'Pyramiding stop', EXIT_RULE: 'Exit conditions', TIME: 'Time exit' };

const PAPER_COLUMNS: Column<EqPaperTrade>[] = [
  {
    key: 'stock',
    label: 'Stock',
    help: { title: 'Stock', body: 'Symbol and name (a BSE tag for a BSE listing).' },
    fields: [
      { key: 'stock', label: 'Stock', type: 'enum', value: (t) => plainSymbol(t.symbol) },
      { key: 'alert', label: 'Alert', type: 'enum', value: (t) => t.alertName },
    ],
  },
  { key: 'status', label: 'Status', help: E.alerts.paper, type: 'enum', order: ['Open', 'Pending', 'Closed'], value: (t) => STATUS_LABEL[t.status] },
  { key: 'signal', label: 'Signal', help: { title: 'Signal', body: 'The close the alert found the stock at.' }, type: 'date', value: (t) => t.signalDate },
  {
    key: 'bought',
    label: 'Bought',
    align: 'right',
    help: { title: 'Bought', body: 'Shares × average price (adds included), at the next open after the signal.' },
    type: 'number',
    unit: '₹',
    value: (t) => t.avgPrice,
  },
  {
    key: 'sold',
    label: 'Sold / last',
    align: 'right',
    help: { title: 'Sold / last close', body: 'The exit price of a closed trade; the last close of an open one.' },
    type: 'number',
    unit: '₹',
    value: (t) => t.exitPrice ?? t.lastClose,
  },
  {
    key: 'pnl',
    label: 'P&L',
    align: 'right',
    help: { title: 'P&L', body: 'Net profit or loss (open trades: at the last close).' },
    type: 'number',
    unit: '₹',
    signed: true,
    value: (t) => (t.status === 'PENDING' ? null : t.pnl),
  },
  { key: 'ret', label: 'Return', align: 'right', help: { title: 'Return', body: 'P&L ÷ money put in.' }, type: 'number', unit: '%', signed: true, value: (t) => t.returnPct },
  {
    key: 'why',
    label: 'Exit / note',
    help: { title: 'Exit / note', body: 'Why it was sold, or what happens next (pending buy, current stop, a sale at the next open).' },
    type: 'text',
    value: (t) => (t.exitReason ? REASON[t.exitReason] : t.note),
  },
];

function PaperTrades() {
  const book = useQuery({ queryKey: ['eq-paper'], queryFn: eqApi.paperBook, refetchInterval: 5 * 60_000 });
  const t = useTable(book.data?.trades, PAPER_COLUMNS);
  const s = book.data?.summary;
  return (
    <Section
      title="Paper trades"
      help={E.alerts.paper}
      actions={
        book.data?.trades.length ? (
          <Tooltip content={{ title: 'Download CSV', body: 'Every paper trade with its prices and P&L.' }}>
            <button
              type="button"
              className="btn-ghost py-1 text-xs"
              onClick={() =>
                downloadCsv(
                  'equity-paper-trades.csv',
                  ['alert', 'symbol', 'status', 'signal', 'entry_date', 'quantity', 'avg_price', 'exit_date', 'exit_price', 'exit_reason', 'last_close', 'pnl', 'return_pct'],
                  book.data!.trades.map((x) => [
                    x.alertName,
                    plainSymbol(x.symbol),
                    x.status,
                    x.signalDate,
                    x.entryDate,
                    x.quantity,
                    x.avgPrice,
                    x.exitDate,
                    x.exitPrice,
                    x.exitReason,
                    x.lastClose,
                    x.pnl,
                    x.returnPct,
                  ]),
                )
              }
            >
              Download CSV
            </button>
          </Tooltip>
        ) : undefined
      }
    >
      {book.isLoading ? (
        <p className="text-xs text-slate-500">
          <InlineSpinner /> Working out the paper trades…
        </p>
      ) : book.error ? (
        <p className="text-xs text-bear">{(book.error as Error).message}</p>
      ) : !book.data?.trades.length ? (
        <EmptyState title="No paper trades yet" hint="Set an alert with “Alert + paper trade” — each stock it finds is bought here at the next open." />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-xs">
            <Tooltip content={E.alerts.open}>
              <span className="text-slate-400">
                Open <b className="text-slate-200">{s!.open}</b>
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.pending}>
              <span className="text-slate-400">
                Pending <b className="text-slate-200">{s!.pending}</b>
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.closed}>
              <span className="text-slate-400">
                Closed <b className="text-slate-200">{s!.closed}</b> ({s!.wins} won)
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.invested}>
              <span className="text-slate-400">
                Invested <b className="text-slate-200">{signedInr(s!.invested).replace('+', '')}</b>
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.unrealised}>
              <span className="text-slate-400">
                Open P&L <b className={pnlClass(s!.unrealised)}>{signedInr(s!.unrealised)}</b>
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.realised}>
              <span className="text-slate-400">
                Realised P&L <b className={pnlClass(s!.realised)}>{signedInr(s!.realised)}</b>
              </span>
            </Tooltip>
            <span className="text-slate-500">Candles to {shortDate(book.data.asOf)}</span>
          </div>
          {book.data.notes.length > 0 && <p className="text-[11px] text-warn">{book.data.notes.join(' · ')}</p>}
          <div className="overflow-x-auto">
            <FilterSummary table={t} noun="trades" />
            <table className="w-full text-xs">
              <thead className="bg-ink-850 text-left text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  {PAPER_COLUMNS.map((c) => (
                    <ColumnHead key={c.key} table={t} k={c.key} className="px-2.5 py-2 font-medium" />
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-700/50">
                <NoMatchRow table={t} colSpan={PAPER_COLUMNS.length} />
                {t.rows.map((x) => (
                  <tr key={x.id} className="hover:bg-ink-800/40">
                    <td className="px-2.5 py-2 align-top">
                      <StockSymbol symbol={x.symbol} className="font-medium text-slate-200" />
                      <div className="text-[11px] text-slate-500">{x.alertName}</div>
                    </td>
                    <td className="px-2.5 py-2 align-top">
                      <Tooltip content={E.alerts[x.status === 'OPEN' ? 'open' : x.status === 'PENDING' ? 'pending' : 'closed']}>
                        <span>{x.status === 'OPEN' ? <Badge tone="accent">Open</Badge> : x.status === 'PENDING' ? <Badge tone="warn">Pending</Badge> : <Badge>Closed</Badge>}</span>
                      </Tooltip>
                    </td>
                    <td className="px-2.5 py-2 align-top text-slate-400">{shortDate(x.signalDate)}</td>
                    <td className="px-2.5 py-2 text-right align-top tabular-nums">
                      {x.avgPrice === null ? (
                        '—'
                      ) : (
                        <Tooltip
                          content={{
                            title: 'Buys',
                            body: x.fills
                              .filter((f) => f.side === 'BUY')
                              .map((f) => `${shortDate(f.date)}: ${f.quantity} × ₹${num(f.price)} — ${f.reason}`)
                              .join('\n'),
                          }}
                        >
                          <span>
                            {x.quantity} × ₹{num(x.avgPrice)}
                            <div className="text-[11px] text-slate-500">
                              {shortDate(x.entryDate)}
                              {x.adds ? ` · ${x.adds} add${x.adds === 1 ? '' : 's'}` : ''}
                            </div>
                          </span>
                        </Tooltip>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right align-top tabular-nums">
                      {x.exitPrice !== null ? `₹${num(x.exitPrice)}` : x.lastClose !== null ? `₹${num(x.lastClose)}` : '—'}
                      {x.exitDate && <div className="text-[11px] text-slate-500">{shortDate(x.exitDate)}</div>}
                    </td>
                    <td className={clsx('px-2.5 py-2 text-right align-top tabular-nums', pnlClass(x.pnl))}>{x.status === 'PENDING' ? '—' : signedInr(x.pnl, 2)}</td>
                    <td className={clsx('px-2.5 py-2 text-right align-top tabular-nums', pnlClass(x.returnPct))}>{pct(x.returnPct, 2)}</td>
                    <td className="px-2.5 py-2 align-top text-[11px] text-slate-400">{x.exitReason ? REASON[x.exitReason] : x.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
}

export function AlertsTab() {
  const qc = useQueryClient();
  const alerts = useQuery({ queryKey: ['eq-alerts'], queryFn: eqApi.alerts, refetchInterval: 60_000 });
  const runs = useQuery({ queryKey: ['eq-alert-runs'], queryFn: eqApi.alertRuns, refetchInterval: 60_000 });
  const channels = useQuery({ queryKey: ['eq-alert-channels'], queryFn: eqApi.alertChannels, staleTime: 60_000 });
  const [form, setForm] = useState<{ initial: EqAlertInput; editing: string | null } | null>(() => {
    if (!prefill) return null;
    const p = prefill;
    prefill = null;
    return { initial: { ...blank(p.strategyId), name: p.name, source: p.source }, editing: null };
  });
  const test = useMutation({ mutationFn: eqApi.testAlert });
  const shown = useMemo(() => (runs.data ?? []).slice(0, 60), [runs.data]);
  const done = () => {
    setForm(null);
    void qc.invalidateQueries({ queryKey: ['eq-alert-runs'] });
  };
  const ch = channels.data;

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Alerts"
        help={E.alerts.section}
        actions={
          !form && (
            <Tooltip content={E.alerts.form}>
              <button type="button" className="btn-primary py-1 text-xs" onClick={() => setForm({ initial: blank(), editing: null })}>
                <BellPlus className="h-3.5 w-3.5" /> New alert
              </button>
            </Tooltip>
          )
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <Tooltip content={E.alerts.channels}>
              <span className="cursor-help text-slate-400">
                Telegram: <span className={ch?.telegram.configured ? 'text-slate-200' : 'text-warn'}>{ch?.telegram.detail ?? '…'}</span> · Email:{' '}
                <span className={ch?.email.configured ? 'text-slate-200' : 'text-warn'}>{ch?.email.detail ?? '…'}</span>
              </span>
            </Tooltip>
            <Tooltip content={E.alerts.test}>
              <button type="button" className="btn-ghost py-0.5 text-[11px]" disabled={test.isPending || !(ch?.telegram.configured || ch?.email.configured)} onClick={() => test.mutate()}>
                {test.isPending ? <InlineSpinner /> : <Send className="h-3 w-3" />} Send a test
              </button>
            </Tooltip>
            {test.data && <span className="text-slate-400">{test.data.map((d) => `${d.status === 'sent' ? '✓' : '✗'} ${d.target ?? d.channel}${d.error ? ` (${d.error})` : ''}`).join(' · ')}</span>}
            {test.error && <span className="text-bear">{(test.error as Error).message}</span>}
          </div>
          {form && <AlertForm key={form.editing ?? 'new'} initial={form.initial} editing={form.editing} onDone={done} />}
          {alerts.data?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-ink-850 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2.5 py-2 font-medium">Alert</th>
                    <th className="px-2.5 py-2 font-medium">Stocks</th>
                    <th className="px-2.5 py-2 font-medium">Sends to</th>
                    <th className="px-2.5 py-2 font-medium">Last check</th>
                    <th className="px-2.5 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-700/50">
                  {alerts.data.map((a) => (
                    <AlertRow
                      key={a.id}
                      a={a}
                      onEdit={() =>
                        setForm({
                          initial: { name: a.name, strategyId: a.strategyId, source: a.source, stocksLabel: a.stocksLabel, channels: a.channels, paper: a.paper, enabled: a.enabled },
                          editing: a.id,
                        })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !form && !alerts.isLoading && <EmptyState title="No alerts yet" hint="Build a scan in the Screener and click “Alert me”, or click “New alert” and pick a saved strategy." />
          )}
          {alerts.error && <p className="text-xs text-bear">{(alerts.error as Error).message}</p>}
        </div>
      </Section>

      <Section title="Signals" help={E.alerts.signals}>
        {shown.length ? (
          <div className="flex flex-col gap-2">
            {shown.map((r) => (
              <RunCard key={r.id} r={r} />
            ))}
          </div>
        ) : (
          <EmptyState title="No signals yet" hint="Each close an alert checks, the stocks it finds appear here." />
        )}
      </Section>

      <PaperTrades />
    </div>
  );
}
