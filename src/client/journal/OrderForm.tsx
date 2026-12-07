'use client';

/** Add or change a trade row: Buy · Sell · Move stop-loss / target — the same questions as the Google Form. */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import type { JrOrder, JrOrderInput, JrSettings } from '@/shared/journal';
import { Cell, NumberInput } from '../components/form';
import { Tooltip, type TooltipContent } from '../components/Tooltip';
import { Section, Segmented } from '../components/ui';
import { eqApi } from '../equity/api';
import { inr, istToday } from '../equity/format';
import { jrApi } from './api';
import { J } from './help';
import { sheetChanges } from './edit';
import { JR_STATE_KEY } from './useJournal';

const blank = (s: JrSettings): JrOrderInput => ({
  date: istToday(),
  account: s.accounts.find((a) => !a.archived)?.name ?? '',
  action: 'BUY',
  symbol: '',
  qty: 0,
  price: 0,
  stopLoss: null,
  target: null,
  strategy: null,
  tags: [],
  fields: {},
  comments: null,
});

/** What's held of the stock in the account (for Square off: the "All" / "Half" buttons and the line above them). */
export interface Held {
  account: string;
  symbol: string;
  qty: number;
  avg: number | null;
  ltp: number | null;
}

export function OrderForm({ settings, order, prefill, held, onClose }: { settings: JrSettings; order: JrOrder | null; prefill?: Partial<JrOrderInput>; held?: Held; onClose: () => void }) {
  const qc = useQueryClient();
  const [o, setO] = useState<JrOrderInput>(() => (order ? { ...order } : { ...blank(settings), ...prefill }));
  const [search, setSearch] = useState(order?.symbol ?? prefill?.symbol ?? '');
  const [picked, setPicked] = useState(!!(order || prefill?.symbol));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // a block, not an arrow expression: scrollIntoView returns a Promise in newer browsers, which React would take as the cleanup
    void box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const holding = held && held.account === o.account && held.symbol === o.symbol ? held : null;
  const set = (p: Partial<JrOrderInput>) => setO((cur) => ({ ...cur, ...p }));
  const results = useQuery({
    queryKey: ['eq-stocks', 'search', search, 'BOTH'],
    queryFn: () => eqApi.stocks({ search, limit: 12, exchange: 'BOTH' }),
    enabled: !picked && search.trim().length > 0,
    staleTime: 60_000,
  });
  const fromSheet = order?.source === 'SHEET';
  const changes = order ? sheetChanges(order) : [];
  const reset = useMutation({
    mutationFn: () => jrApi.updateOrder(order!.id, { ...order!, ...order!.sheet! }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: JR_STATE_KEY });
      onClose();
    },
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...o, fields: Object.fromEntries(Object.entries(o.fields).filter(([, v]) => v)) };
      return order ? jrApi.updateOrder(order.id, body) : jrApi.addOrder(body);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: JR_STATE_KEY });
      onClose();
    },
  });
  const move = o.action === 'MOVE';
  const unlisted = o.listed === false;
  const counted = o.counted !== false;
  const accounts = settings.accounts.filter((a) => !a.archived || a.name === o.account);
  const strategies = settings.strategies.filter((s) => !s.archived || s.name === o.strategy);
  const tags = settings.tags.filter((t) => !t.archived || o.tags.includes(t.name));
  const ready = !!o.symbol && !!o.date && (move ? o.stopLoss !== null || o.target !== null : o.qty > 0 && o.price > 0);
  const risk = !move && o.stopLoss !== null && o.price > 0 ? (o.price - o.stopLoss) * o.qty : null;
  const reward = !move && o.target !== null && o.price > 0 ? (o.target - o.price) * o.qty : null;

  const title = fromSheet ? `Change sheet row ${order!.row ?? ''} — ${order!.symbol}` : order ? 'Change the row' : prefill?.action === 'SELL' ? `Square off ${prefill.symbol ?? ''}` : prefill?.action === 'MOVE' ? `Move stop-loss / target — ${prefill.symbol ?? ''}` : prefill?.symbol ? `Buy more ${prefill.symbol}` : 'Add a trade row';

  return (
    <div className="mb-4 scroll-mt-4" ref={box}>
      <Section title={title} help={prefill?.action === 'SELL' ? J.trade.squareOff : J.form.section}>
        <div className="flex flex-col gap-3">
          {fromSheet && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-ink-700/60 bg-ink-950/40 px-3 py-2 text-xs text-slate-300">
              <span>
                From your Google Sheet (row {order!.row ?? '?'}). Fix any field here — the journal keeps your change over the sheet’s value, even when the sheet is read again. The sheet itself isn’t changed.
              </span>
              {changes.length > 0 && (
                <>
                  <span className="text-warn">Changed here: {changes.join(' · ')}</span>
                  <Tooltip content={J.form.reset}>
                    <button type="button" className="btn-ghost ml-auto whitespace-nowrap px-2 py-0.5 text-[11px]" disabled={reset.isPending} onClick={() => reset.mutate()}>
                      {reset.isPending ? 'Undoing…' : 'Back to the sheet’s values'}
                    </button>
                  </Tooltip>
                </>
              )}
              {reset.error && <span className="text-bear">{(reset.error as Error).message}</span>}
            </div>
          )}
          {holding && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-ink-700/60 bg-ink-950/40 px-3 py-2 text-xs text-slate-300">
              <span>
                Holding <span className="font-semibold text-slate-100">{holding.qty.toLocaleString('en-IN')}</span> {holding.symbol} in {holding.account}
                {holding.avg !== null && <> at avg {inr(holding.avg, 2)}</>}
                {holding.ltp !== null && <> · price {inr(holding.ltp, 2)}</>}
                {holding.avg !== null && o.action === 'SELL' && o.price > 0 && o.qty > 0 && (
                  <>
                    {' '}· this Sell books{' '}
                    <span className={(o.price - holding.avg) >= 0 ? 'text-bull' : 'text-bear'}>
                      {(o.price - holding.avg) >= 0 ? '+' : '−'}
                      {inr(Math.abs((o.price - holding.avg) * Math.min(o.qty, holding.qty)), 0)}
                    </span>{' '}
                    (on the average; the journal counts oldest shares first)
                  </>
                )}
              </span>
              {o.action === 'SELL' && (
                <span className="ml-auto flex items-center gap-1">
                  <Tooltip content={J.trade.all}>
                    <button type="button" aria-pressed={o.qty === holding.qty} className={clsx('py-0.5 text-[11px]', o.qty === holding.qty ? 'btn-primary' : 'btn-ghost')} onClick={() => set({ qty: holding.qty })}>
                      All {holding.qty.toLocaleString('en-IN')}
                    </button>
                  </Tooltip>
                  {holding.qty > 1 && (
                    <Tooltip content={J.trade.half}>
                      <button type="button" aria-pressed={o.qty === Math.floor(holding.qty / 2)} className={clsx('py-0.5 text-[11px]', o.qty === Math.floor(holding.qty / 2) ? 'btn-primary' : 'btn-ghost')} onClick={() => set({ qty: Math.floor(holding.qty / 2) })}>
                        Half {Math.floor(holding.qty / 2).toLocaleString('en-IN')}
                      </button>
                    </Tooltip>
                  )}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Cell label="Date" help={J.form.date}>
              <input type="date" aria-label="Date" className="input py-1 text-xs" value={o.date} max={istToday()} onChange={(e) => set({ date: e.target.value })} />
            </Cell>
            <Cell label="Account" help={J.form.account}>
              <select aria-label="Account" className="input py-1 text-xs" value={o.account} onChange={(e) => set({ account: e.target.value })}>
                {accounts.length === 0 && <option value="">No account</option>}
                {accounts.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
                {o.account && !accounts.some((a) => a.name === o.account) && <option value={o.account}>{o.account}</option>}
              </select>
            </Cell>
            <Cell label="Action" help={J.form.action}>
              <Segmented
                label="Action"
                value={o.action}
                onChange={(action) => set({ action, via: undefined })}
                options={[
                  { value: 'BUY', label: 'Buy', help: J.form.buy },
                  { value: 'SELL', label: 'Sell', help: J.form.sell },
                  { value: 'MOVE', label: 'Move SL / target', help: J.form.move },
                ]}
              />
            </Cell>
            <Cell label="Stock" help={J.form.stock} className="relative">
              <input
                aria-label="Stock"
                className="input w-52 py-1 text-xs"
                placeholder={unlisted ? 'Name of the share' : 'TATAMOTORS, Infosys…'}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (unlisted) return set({ symbol: e.target.value.trim() });
                  setPicked(false);
                  set({ symbol: '' });
                }}
              />
              {!unlisted && !picked && search.trim() && (
                <div className="absolute left-0 top-full z-20 mt-1 max-h-64 w-80 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 shadow-lg">
                  {results.data?.stocks
                    .filter((s) => !s.index)
                    .map((s) => (
                      <Tooltip key={s.symbol} content={{ title: s.symbol, body: 'Pick this stock for the row.', note: [s.name, s.exchange === 'BSE' ? 'BSE' : 'NSE', s.sector].filter(Boolean).join(' · ') }} className="block">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-ink-800"
                          onClick={() => {
                            set({ symbol: s.symbol });
                            setSearch(s.symbol);
                            setPicked(true);
                          }}
                        >
                          <span className="w-28 font-medium text-slate-200">{s.symbol}</span>
                          <span className="truncate text-slate-400">{s.name}</span>
                        </button>
                      </Tooltip>
                    ))}
                  {results.data && results.data.stocks.filter((s) => !s.index).length === 0 && <p className="p-3 text-xs text-slate-500">No NSE / BSE stock matches “{search}”.</p>}
                  {results.isLoading && <p className="p-3 text-xs text-slate-500">Searching…</p>}
                </div>
              )}
            </Cell>
            {!move && (
              <>
                <Cell label="Quantity" help={J.form.qty}>
                  <NumberInput label="Quantity" className="input w-24 py-1 text-xs tabular-nums" min={0} step={1} value={o.qty || null} onChange={(qty) => set({ qty })} />
                </Cell>
                <Cell label="Price" help={J.form.price}>
                  <NumberInput label="Price" className="input w-28 py-1 text-xs tabular-nums" min={0} step={0.05} value={o.price || null} onChange={(price) => set({ price })} />
                </Cell>
              </>
            )}
            <Cell label={move ? 'New stop loss' : 'Stop loss'} help={J.form.stopLoss}>
              <NumberInput label="Stop loss" className="input w-28 py-1 text-xs tabular-nums" min={0} step={0.05} placeholder="optional" value={o.stopLoss} onChange={(v) => set({ stopLoss: v > 0 ? v : null })} />
            </Cell>
            <Cell label={move ? 'New target' : 'Target'} help={J.form.target}>
              <NumberInput label="Target" className="input w-28 py-1 text-xs tabular-nums" min={0} step={0.05} placeholder="optional" value={o.target} onChange={(v) => set({ target: v > 0 ? v : null })} />
            </Cell>
          </div>
          {!move && (risk !== null || reward !== null || o.qty * o.price > 0) && (
            <p className="text-[11px] text-slate-400">
              {o.qty * o.price > 0 && <>Amount {inr(o.qty * o.price, 0)}</>}
              {risk !== null && risk > 0 && o.action === 'BUY' && <> · risks {inr(risk, 0)} to the stop-loss</>}
              {reward !== null && reward > 0 && o.action === 'BUY' && <> · {inr(reward, 0)} at the target</>}
              {risk !== null && reward !== null && risk > 0 && reward > 0 && o.action === 'BUY' && <> · reward : risk 1 : {(reward / risk).toFixed(1)}</>}
            </p>
          )}
          <div className="flex flex-wrap items-start gap-3">
            <Cell label="Strategy" help={J.form.strategy}>
              <select aria-label="Strategy" className="input py-1 text-xs" value={o.strategy ?? ''} onChange={(e) => set({ strategy: e.target.value || null })}>
                <option value="">—</option>
                {strategies.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
                {o.strategy && !strategies.some((s) => s.name === o.strategy) && <option value={o.strategy}>{o.strategy}</option>}
              </select>
            </Cell>
            {tags.length > 0 && (
              <Cell label="Setups" help={J.form.tags}>
                {tags.map((t) => {
                  const on = o.tags.includes(t.name);
                  return (
                    <Tooltip key={t.id} content={{ ...J.form.tag, title: t.name }}>
                      <button type="button" aria-pressed={on} className={clsx('py-0.5 text-[11px]', on ? 'btn-primary' : 'btn-ghost')} onClick={() => set({ tags: on ? o.tags.filter((x) => x !== t.name) : [...o.tags, t.name] })}>
                        {t.name}
                      </button>
                    </Tooltip>
                  );
                })}
              </Cell>
            )}
            {settings.fields.map((f) => (
              <Cell key={f.id} label={f.name} help={{ ...J.col.field, title: f.name }}>
                <select aria-label={f.name} className="input py-1 text-xs" value={o.fields[f.name] ?? ''} onChange={(e) => set({ fields: { ...o.fields, [f.name]: e.target.value } })}>
                  <option value="">—</option>
                  {f.options.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </Cell>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <OnOff
              label="Unlisted share"
              on={unlisted}
              help={J.list.formListed}
              onClick={() => {
                if (unlisted) {
                  set({ listed: true, symbol: '' });
                  setPicked(false);
                } else {
                  set({ listed: false, symbol: search.trim() });
                  setPicked(true);
                }
              }}
            />
            <OnOff label="Count in the figures" on={counted} help={J.list.formCount} onClick={() => set({ counted: !counted })} />
            {o.action === 'BUY' && <OnOff label="IPO allotment" on={o.via === 'IPO'} help={J.charges.ipo} onClick={() => set({ via: o.via === 'IPO' ? undefined : 'IPO' })} />}
            {o.action === 'SELL' && <OnOff label="Buyback" on={o.via === 'BUYBACK'} help={J.charges.buyback} onClick={() => set({ via: o.via === 'BUYBACK' ? undefined : 'BUYBACK' })} />}
          </div>
          <Cell label="Comments" help={J.form.comments}>
            <textarea aria-label="Comments" rows={2} className="input w-full max-w-2xl py-1 text-xs" placeholder="optional" value={o.comments ?? ''} onChange={(e) => set({ comments: e.target.value || null })} />
          </Cell>
          <div className="flex items-center gap-2">
            <Tooltip content={J.form.save}>
              <button
                type="button"
                className="btn-primary py-1.5 text-xs"
                disabled={!ready || save.isPending}
                onClick={() => save.mutate()}
              >
                {save.isPending ? 'Saving…' : order ? 'Save changes' : 'Add to the journal'}
              </button>
            </Tooltip>
            <Tooltip content={J.form.cancel}>
              <button type="button" className="btn-ghost py-1.5 text-xs" onClick={onClose}>
                Cancel
              </button>
            </Tooltip>
            {!o.symbol && search.trim() && <span className="text-[11px] text-warn">Pick the stock from the list</span>}
            {holding && o.action === 'SELL' && o.qty > holding.qty && <span className="text-[11px] text-warn">More than the {holding.qty} held</span>}
            {prefill && !order && <span className="text-[11px] text-slate-500">Entered here — don’t also send it in your Google Form (it would count twice).</span>}
            {save.error && <span className="text-xs text-bear">{(save.error as Error).message}</span>}
          </div>
        </div>
      </Section>
    </div>
  );
}

/** A one-click ON / OFF card. */
function OnOff({ label, on, help, onClick }: { label: string; on: boolean; help: TooltipContent; onClick: () => void }) {
  return (
    <Tooltip content={help}>
      <button
        type="button"
        aria-pressed={on}
        className={clsx('flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs', on ? 'border-accent/60 bg-accent/10 text-slate-100' : 'border-ink-700 text-slate-400 hover:border-ink-600')}
        onClick={onClick}
      >
        {label}
        <span className={clsx('rounded px-1 text-[10px] font-semibold', on ? 'bg-accent/30 text-slate-100' : 'bg-ink-800 text-slate-500')}>{on ? 'ON' : 'OFF'}</span>
      </button>
    </Tooltip>
  );
}
