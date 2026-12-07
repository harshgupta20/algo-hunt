'use client';

/**
 * Stock names: the names in the sheet the journal had to guess ("RIL", "Rel. Ind.") — confirmed or corrected once
 * at the top of the journal — and the trader's own names in Setup ("RIL" → RELIANCE), which are always read that way.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, HelpCircle, Plus, Search, Trash2, X } from 'lucide-react';
import { stockKey, type JrStockGuess, type JrStockName } from '@/shared/journal';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { IconButton } from '../components/ui';
import { eqApi } from '../equity/api';
import { jrApi } from './api';
import { J } from './help';
import { JR_STATE_KEY, type JournalData } from './useJournal';

/** Type a symbol or a part of the name, pick the stock. */
export function StockSearch({ onPick, onCancel }: { onPick: (s: { symbol: string; name: string }) => void; onCancel?: () => void }) {
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['eq-stocks', 'search', q, 'BOTH'],
    queryFn: () => eqApi.stocks({ search: q, limit: 12, exchange: 'BOTH' }),
    enabled: q.trim().length > 0,
    staleTime: 60_000,
  });
  const list = results.data?.stocks.filter((s) => !s.index) ?? [];
  return (
    <span className="relative inline-flex items-center gap-1">
      <Tooltip content={J.stocks.search}>
        <input
          autoFocus
          aria-label="Search a stock"
          className="input w-48 py-0.5 text-xs"
          placeholder="Symbol or company…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onCancel?.()}
        />
      </Tooltip>
      {onCancel && (
        <IconButton help={{ title: 'Cancel', body: 'Close the search.' }} onClick={onCancel}>
          <X className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {q.trim() && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-80 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 shadow-lg">
          {list.map((s) => (
            <Tooltip key={s.symbol} content={{ title: s.symbol, body: 'Pick this stock.', note: [s.name, s.exchange === 'BSE' ? 'BSE' : 'NSE', s.sector].filter(Boolean).join(' · ') }} className="block">
              <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-ink-800" onClick={() => onPick({ symbol: s.symbol, name: s.name })}>
                <span className="w-28 font-medium text-slate-200">{s.symbol}</span>
                <span className="truncate text-slate-400">{s.name}</span>
              </button>
            </Tooltip>
          ))}
          {results.data && !list.length && <p className="p-3 text-xs text-slate-500">No NSE / BSE stock matches “{q}”.</p>}
          {results.isLoading && <p className="p-3 text-xs text-slate-500">Searching…</p>}
        </div>
      )}
    </span>
  );
}

const SEARCH = '\u0000search';

/** The sheet's stock names the journal guessed (or couldn't find): confirm or correct each once. */
export function ConfirmStocks({ d }: { d: JournalData }) {
  const qc = useQueryClient();
  const [hidden, setHidden] = useState(false);
  const [searching, setSearching] = useState<string | null>(null);
  const guesses = useMemo(() => {
    const m = new Map<string, JrStockGuess>();
    for (const st of d.state.data?.sources ?? [])
      for (const g of st.guesses ?? []) {
        const had = m.get(stockKey(g.text));
        if (had) had.rows = [...had.rows, ...g.rows];
        else m.set(stockKey(g.text), { ...g, rows: [...g.rows] });
      }
    return [...m.values()];
  }, [d.state.data]);
  const save = useMutation({
    mutationFn: (names: JrStockName[]) => {
      const s = d.settings!;
      const keys = new Set(names.map((n) => stockKey(n.text)));
      return jrApi.saveSettings({ ...s, stockNames: [...s.stockNames.filter((n) => !keys.has(stockKey(n.text))), ...names] });
    },
    onSuccess: (state) => qc.setQueryData(JR_STATE_KEY, state),
  });
  if (!guesses.length || hidden || !d.settings) return null;
  const pick = (text: string, symbol: string) => {
    setSearching(null);
    save.mutate([{ text, symbol }]);
  };

  return (
    <section className="card mb-4 border-warn/40 p-3">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <HelpCircle className="h-4 w-4 text-warn" />
        <h3 className="text-sm font-semibold text-slate-200">Stock names to confirm</h3>
        <InfoTip content={J.stocks.confirm} />
        <span className="text-[11px] text-slate-500">
          {guesses.length} name{guesses.length === 1 ? '' : 's'} in your sheet — confirm once, then {guesses.length === 1 ? 'it’s' : 'they’re'} always read that way
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {guesses.filter((g) => g.symbol).length > 1 && (
            <Tooltip content={J.stocks.allRight}>
              <button type="button" className="btn-ghost whitespace-nowrap py-1 text-xs" disabled={save.isPending} onClick={() => save.mutate(guesses.filter((g) => g.symbol).map((g) => ({ text: g.text, symbol: g.symbol! })))}>
                <Check className="h-3.5 w-3.5" /> All correct
              </button>
            </Tooltip>
          )}
          <IconButton help={J.stocks.later} onClick={() => setHidden(true)}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-ink-700/50 text-xs">
        {guesses.map((g) => (
          <li key={g.text} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="w-40 truncate font-medium text-slate-100">“{g.text}”</span>
            <Tooltip content={{ title: 'Rows', body: `Sheet row${g.rows.length === 1 ? '' : 's'} ${g.rows.join(', ')}.` }}>
              <span className="w-14 text-[11px] text-slate-500">
                {g.rows.length} row{g.rows.length === 1 ? '' : 's'}
              </span>
            </Tooltip>
            <span className="text-slate-500">→</span>
            {g.symbol ? (
              <span className="min-w-[15rem]">
                <span className="font-medium text-slate-200">{g.symbol}</span> <span className="text-slate-400">{g.name}</span>
              </span>
            ) : (
              <span className="min-w-[15rem] text-warn">no stock found — pick it</span>
            )}
            <span className="ml-auto flex items-center gap-1.5">
              {searching === g.text ? (
                <StockSearch onPick={(s) => pick(g.text, s.symbol)} onCancel={() => setSearching(null)} />
              ) : (
                <>
                  {g.symbol && (
                    <Tooltip content={J.stocks.right}>
                      <button type="button" className="btn-ghost whitespace-nowrap px-2 py-0.5 text-[11px]" disabled={save.isPending} onClick={() => pick(g.text, g.symbol!)}>
                        <Check className="h-3.5 w-3.5" /> Right
                      </button>
                    </Tooltip>
                  )}
                  {g.others.length > 0 ? (
                    <Tooltip content={J.stocks.other}>
                      <select
                        aria-label={`A different stock for ${g.text}`}
                        className="input max-w-[16rem] py-0.5 text-[11px]"
                        value=""
                        disabled={save.isPending}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === SEARCH) setSearching(g.text);
                          else if (v) pick(g.text, v);
                        }}
                      >
                        <option value="">{g.symbol ? 'Not this one…' : 'Pick the stock…'}</option>
                        {g.others.map((o) => (
                          <option key={o.symbol} value={o.symbol}>
                            {o.symbol} — {o.name}
                          </option>
                        ))}
                        <option value={SEARCH}>Search another…</option>
                      </select>
                    </Tooltip>
                  ) : (
                    <Tooltip content={J.stocks.other}>
                      <button type="button" className="btn-ghost whitespace-nowrap px-2 py-0.5 text-[11px]" disabled={save.isPending} onClick={() => setSearching(g.text)}>
                        <Search className="h-3.5 w-3.5" /> {g.symbol ? 'Another stock' : 'Find the stock'}
                      </button>
                    </Tooltip>
                  )}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {save.isPending && <p className="mt-1 text-[11px] text-slate-500">Saving — reading your sheet again…</p>}
      {save.error && <p className="mt-1 text-xs text-bear">{(save.error as Error).message}</p>}
    </section>
  );
}

/** Setup: the trader's own stock names (draft — saved with Save Setup). */
export function StockNamesEditor({ value, onChange }: { value: JrStockName[]; onChange: (v: JrStockName[]) => void }) {
  const [picking, setPicking] = useState<number | null>(null);
  const up = (i: number, p: Partial<JrStockName>) => onChange(value.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <div className="flex flex-col gap-1.5">
      {value.length === 0 && <p className="text-xs text-slate-500">None yet — when the journal guesses a name in your sheet (“RIL”, “Rel. Ind.”) and you confirm it, it’s added here.</p>}
      {value.length > 0 && (
        <div className="grid grid-cols-[minmax(8rem,14rem)_minmax(10rem,1fr)_auto] items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-slate-500">
          <span className="flex items-center gap-1">
            As you write it <InfoTip content={J.stocks.text} />
          </span>
          <span className="flex items-center gap-1">
            Stock <InfoTip content={J.stocks.stock} />
          </span>
          <span />
        </div>
      )}
      {value.map((n, i) => (
        <div key={i} className="grid grid-cols-[minmax(8rem,14rem)_minmax(10rem,1fr)_auto] items-center gap-2">
          <input aria-label="As you write it" className="input py-1 text-xs" placeholder="e.g. RIL" value={n.text} onChange={(e) => up(i, { text: e.target.value })} />
          <span>
            {picking === i ? (
              <StockSearch
                onPick={(s) => {
                  up(i, { symbol: s.symbol });
                  setPicking(null);
                }}
                onCancel={() => setPicking(null)}
              />
            ) : (
              <Tooltip content={J.stocks.stock}>
                <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setPicking(i)}>
                  {n.symbol ? <span className="font-medium text-slate-200">{n.symbol}</span> : <span className="text-warn">Pick the stock</span>}
                </button>
              </Tooltip>
            )}
          </span>
          <IconButton help={J.stocks.remove} onClick={() => onChange(value.filter((_, k) => k !== i))}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      ))}
      <div>
        <Tooltip content={J.stocks.add}>
          <button
            type="button"
            className="btn-ghost py-1 text-xs"
            onClick={() => {
              onChange([...value, { text: '', symbol: '' }]);
              setPicking(value.length);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Add a stock name
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
