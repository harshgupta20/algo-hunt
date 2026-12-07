'use client';

/** The journal's data on the page: the rows and lists, today's prices, the trades — and what the filters keep. */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { buildTrades, capitalOf, chargesOf, chargesOfIds, countedOrders, filterTrades, summarize, uncountedOrders, withPrices, type JrCharges, type JrPosition, type JrView } from '@/shared/journal';
import { istToday } from '../equity/format';
import { jrApi } from './api';

export const JR_STATE_KEY = ['jr-state'] as const;

export function useJournal() {
  const state = useQuery({ queryKey: JR_STATE_KEY, queryFn: jrApi.state, refetchInterval: 60_000 });
  const today = istToday();
  const settings = state.data?.settings ?? null;
  // Every figure: the rows that count. Rows switched off make their own trades, listed apart under "Not counted".
  const built = useMemo(() => (state.data ? buildTrades(countedOrders(state.data.orders), state.data.settings) : null), [state.data]);
  const off = useMemo(() => (state.data ? buildTrades(uncountedOrders(state.data.orders), state.data.settings).trades : []), [state.data]);
  // Unlisted shares have no price to ask for
  const symbols = useMemo(() => [...new Set([...(built?.trades ?? []), ...off].filter((t) => t.listed).map((t) => t.symbol))].sort(), [built, off]);
  const quotes = useQuery({
    queryKey: ['jr-quotes', symbols.join(',')],
    queryFn: () => jrApi.quotes(symbols),
    enabled: symbols.length > 0,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const priceMap = useMemo(() => new Map((quotes.data ?? []).map((q) => [q.symbol, q])), [quotes.data]);
  const positions: JrPosition[] = useMemo(() => (built ? withPrices(built.trades, priceMap, today) : []), [built, priceMap, today]);
  const offPositions: JrPosition[] = useMemo(() => withPrices(off, priceMap, today), [off, priceMap, today]);

  // Accounts: the list's (hidden ones only when they have trades) and any other name written in the rows
  const usedAccounts = useMemo(() => [...new Set(positions.map((p) => p.account))], [positions]);
  const accounts = useMemo(() => {
    const listed = (settings?.accounts ?? []).filter((a) => !a.archived || usedAccounts.includes(a.name)).map((a) => a.name);
    return [...listed, ...usedAccounts.filter((a) => !listed.includes(a)).sort()];
  }, [settings, usedAccounts]);

  const [view, setView] = useState<JrView>({ accounts: null, strategies: null, tags: null, from: null, to: null });
  const shown = useMemo(() => filterTrades(positions, view), [positions, view]);
  const capital = useMemo(() => (settings ? capitalOf(settings, view, usedAccounts) : { capital: null, missing: [] }), [settings, view, usedAccounts]);
  // What each Buy / Sell cost on top of the price (rows switched off and unlisted shares: nothing)
  const charges = useMemo(() => (state.data ? chargesOf(state.data.orders, state.data.settings) : new Map<string, JrCharges>()), [state.data]);
  // Every charge paid so far in the trades shown — free cash is net of it
  const chargesAll = useMemo(() => shown.reduce((s, p) => s + chargesOfIds(p.orderIds, charges), 0), [shown, charges]);
  const summary = useMemo(() => summarize(shown, view, capital, chargesAll), [shown, view, capital, chargesAll]);
  const capitals = useMemo(() => new Map((settings?.accounts ?? []).map((a) => [a.name, a.capital])), [settings]);

  const ordersById = useMemo(() => new Map((state.data?.orders ?? []).map((o) => [o.id, o])), [state.data]);
  // The open trade each row belongs to (Square off from any of its rows)
  const openTradeOf = useMemo(() => {
    const m = new Map<string, JrPosition>();
    for (const p of positions) if (p.open) for (const id of p.orderIds) m.set(id, p);
    return m;
  }, [positions]);
  // The rows switched off, in the accounts / strategies / dates shown
  const offShown = useMemo(() => filterTrades(offPositions, view), [offPositions, view]);

  return { state, quotes, settings, checks: built?.checks ?? [], positions, shown, offShown, accounts, view, setView, summary, capitals, today, ordersById, openTradeOf, charges, chargesAll };
}

export type JournalData = ReturnType<typeof useJournal>;
