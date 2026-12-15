'use client';

/**
 * Funds: per account, the money added (deposits − withdrawals), what's in stocks now (at cost), the P&L booked so far,
 * the charges paid, and what's left in the demat account to buy with. Add funds / Withdraw keep a dated list per
 * account; its total is the account's capital everywhere in the Journal (Overview's % return, risk % …).
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ALL_TIME, bookedIn, chargesOfIds, type JrAccount, type JrFund, type JrState } from '@/shared/journal';
import { InfoTip, Tooltip } from '../components/Tooltip';
import { num, pnlClass, shortDate } from '../equity/format';
import { jrApi } from './api';
import { inr } from './hide';
import { AccountTag, Pnl, td } from './parts';
import { JR_STATE_KEY, type JournalData } from './useJournal';

const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

interface Row {
  acc: JrAccount | undefined;
  name: string;
  capital: number | null;
  invested: number;
  value: number;
  booked: number;
  charges: number;
  available: number | null;
}

export function FundsPanel({ d }: { d: JournalData }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ account: string; sign: 1 | -1; amount: string; date: string; note: string } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const settings = d.settings!;

  const rows = useMemo(
    () =>
      (d.view.accounts ?? d.accounts).map((name): Row => {
        const list = d.positions.filter((p) => p.account === name);
        const open = list.filter((p) => p.open);
        const acc = settings.accounts.find((a) => a.name === name);
        const capital = acc?.capital ?? null;
        const invested = open.reduce((s, p) => s + p.openCost, 0);
        const booked = bookedIn(list, ALL_TIME);
        const charges = list.reduce((s, p) => s + chargesOfIds(p.orderIds, d.charges), 0);
        return { acc, name, capital, invested, value: open.reduce((s, p) => s + (p.value ?? p.openCost), 0), booked, charges, available: capital === null ? null : capital + booked - charges - invested };
      }),
    [d.view.accounts, d.accounts, d.positions, d.charges, settings],
  );
  const tot = rows.reduce(
    (s, r) => ({ capital: s.capital + (r.capital ?? 0), invested: s.invested + r.invested, value: s.value + r.value, booked: s.booked + r.booked, charges: s.charges + r.charges, available: s.available + (r.available ?? 0) }),
    { capital: 0, invested: 0, value: 0, booked: 0, charges: 0, available: 0 },
  );

  const save = useMutation({
    mutationFn: (accounts: JrAccount[]) => jrApi.saveSettings({ ...settings, accounts }),
    onSuccess: (state: JrState) => {
      qc.setQueryData(JR_STATE_KEY, state);
      setForm(null);
    },
  });

  /** The account with its funds changed; capital follows their total. */
  const withFunds = (a: JrAccount, funds: JrFund[]): JrAccount => {
    const sum = funds.reduce((s, f) => s + f.amount, 0);
    return { ...a, funds, capital: funds.length ? (sum > 0 ? Math.round(sum * 100) / 100 : null) : a.capital };
  };
  const putFunds = (name: string, change: (a: JrAccount) => JrFund[]) => {
    const accounts = settings.accounts.map((a) => (a.name === name ? withFunds(a, change(a)) : a));
    save.mutate(accounts);
  };

  const submit = () => {
    if (!form) return;
    const amt = Number(form.amount);
    if (!(amt > 0)) return;
    putFunds(form.account, (a) => {
      const list = [...(a.funds ?? [])];
      // The capital set before (in Setup) becomes the first entry, so nothing is lost
      if (!list.length && a.capital) list.push({ id: newId(), date: form.date, amount: a.capital, note: 'Opening balance (capital from Setup)' });
      list.push({ id: newId(), date: form.date, amount: form.sign * amt, note: form.note.trim() || null });
      return list.sort((x, y) => x.date.localeCompare(y.date));
    });
  };

  const missing = rows.filter((r) => !r.acc);

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="ui-section-title text-sm font-semibold text-slate-200">Funds</h3>
        <InfoTip
          content={{
            title: 'Funds',
            body: 'Funds added = money put in − money taken out (Add funds / Withdraw). In stocks = what the shares held cost. Available = funds added + P&L booked − charges − in stocks: the cash left in the demat account to buy with.',
            note: 'The funds added are each account’s capital everywhere in the Journal.',
          }}
        />
        <span className="text-xs text-slate-400">
          {inr(tot.capital, 0)} added · {inr(tot.invested, 0)} in stocks · <span className={pnlClass(tot.available)}>{inr(tot.available, 0)} available</span>
        </span>
        {save.error && <span className="text-xs text-bear">{save.error.message}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-ink-850 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              {['Account', 'Funds added', 'In stocks (cost)', 'Worth today', 'P&L booked', 'Charges', 'Available', 'Deployed', ''].map((h, i) => (
                <th key={h || i} className={clsx('px-2.5 py-2 text-left font-medium whitespace-nowrap', i > 0 && i < 8 && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-700/50">
            {rows.map((r) => {
              const dep = r.capital ? (r.invested / r.capital) * 100 : null;
              const funds = r.acc?.funds ?? [];
              return (
                <FundsRows key={r.name}>
                  <tr className="hover:bg-ink-800/40">
                    <td className={td}>
                      <AccountTag name={r.name} accounts={d.accounts} />
                      {r.acc?.broker && <span className="ml-1.5 text-[10px] text-slate-500">{r.acc.broker}</span>}
                    </td>
                    <td className={clsx(td, 'text-right text-slate-200')}>{r.capital === null ? <span className="text-warn">not set</span> : inr(r.capital, 0)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{inr(r.invested, 0)}</td>
                    <td className={clsx(td, 'text-right text-slate-300')}>{inr(r.value, 0)}</td>
                    <td className={clsx(td, 'text-right')}>
                      <Pnl v={r.booked} />
                    </td>
                    <td className={clsx(td, 'text-right text-slate-400')}>{inr(r.charges, 0)}</td>
                    <td className={clsx(td, 'text-right font-semibold', r.available === null ? 'text-slate-600' : r.available < 0 ? 'text-bear' : 'text-bull')}>{r.available === null ? '—' : inr(r.available, 0)}</td>
                    <td className={clsx(td, 'text-right')}>
                      {dep === null ? (
                        <span className="text-slate-600">—</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-16 overflow-hidden rounded bg-ink-800">
                            <span className={clsx('block h-full rounded', dep > 100 ? 'bg-bear' : 'bg-accent/70')} style={{ width: `${Math.min(100, dep)}%` }} />
                          </span>
                          <span className="text-slate-300">{num(dep, 0)}%</span>
                        </span>
                      )}
                    </td>
                    <td className={clsx(td, 'text-right')}>
                      {r.acc ? (
                        <span className="inline-flex gap-1">
                          <button type="button" className="rounded border border-bull/50 bg-bull/10 px-2 py-0.5 text-[11px] text-bull hover:bg-bull/20" onClick={() => setForm({ account: r.name, sign: 1, amount: '', date: d.today, note: '' })}>
                            + Add funds
                          </button>
                          <button type="button" className="rounded border border-bear/50 bg-bear/10 px-2 py-0.5 text-[11px] text-bear hover:bg-bear/20" onClick={() => setForm({ account: r.name, sign: -1, amount: '', date: d.today, note: '' })}>
                            − Withdraw
                          </button>
                          <Tooltip content={{ title: 'History', body: 'Every amount added or taken out of this account.' }}>
                            <button type="button" className="btn-ghost px-2 py-0.5 text-[11px]" onClick={() => setHistory(history === r.name ? null : r.name)}>
                              History {funds.length ? `(${funds.length})` : ''}
                            </button>
                          </Tooltip>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500">add it in Setup → Accounts</span>
                      )}
                    </td>
                  </tr>
                  {form?.account === r.name && (
                    <tr className="bg-ink-850/60">
                      <td colSpan={9} className="px-4 py-2">
                        <form
                          className="flex flex-wrap items-end gap-2 text-xs"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submit();
                          }}
                        >
                          <span className={clsx('pb-1.5 font-medium', form.sign > 0 ? 'text-bull' : 'text-bear')}>{form.sign > 0 ? 'Add funds to' : 'Withdraw from'} {r.name}</span>
                          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                            Amount ₹
                            <input autoFocus inputMode="decimal" className="input w-32 py-1 text-xs tabular-nums" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                            Date
                            <input type="date" className="input py-1 text-xs" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                            Note
                            <input maxLength={120} className="input w-56 py-1 text-xs" placeholder="optional" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                          </label>
                          <button type="submit" disabled={!(Number(form.amount) > 0) || !form.date || save.isPending} className="btn-primary py-1 text-xs">
                            {save.isPending ? 'Saving…' : 'Save'}
                          </button>
                          <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setForm(null)}>
                            Cancel
                          </button>
                          {form.sign < 0 && r.available !== null && Number(form.amount) > r.available && <span className="pb-1.5 text-warn">More than the {inr(r.available, 0)} available</span>}
                        </form>
                      </td>
                    </tr>
                  )}
                  {history === r.name && (
                    <tr className="bg-ink-850/40">
                      <td colSpan={9} className="px-4 py-2">
                        {funds.length ? (
                          <ul className="flex flex-col gap-1 text-xs">
                            {funds
                              .slice()
                              .reverse()
                              .map((f) => (
                                <li key={f.id} className="flex items-center gap-3">
                                  <span className="w-24 text-slate-500">{shortDate(f.date)}</span>
                                  <span className={clsx('w-28 text-right tabular-nums', f.amount > 0 ? 'text-bull' : 'text-bear')}>
                                    {f.amount > 0 ? '+' : '−'}
                                    {inr(Math.abs(f.amount), 0)}
                                  </span>
                                  <span className="flex-1 text-slate-400">{f.note ?? ''}</span>
                                  <button
                                    type="button"
                                    className="btn-ghost px-1.5 py-0.5 text-[10px]"
                                    disabled={save.isPending}
                                    onClick={() => {
                                      if (window.confirm(`Delete this ${f.amount > 0 ? 'deposit' : 'withdrawal'} of ${Math.abs(f.amount).toLocaleString('en-IN')}?`)) putFunds(r.name, (a) => (a.funds ?? []).filter((x) => x.id !== f.id));
                                    }}
                                  >
                                    ✕
                                  </button>
                                </li>
                              ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-500">No funds entries yet{r.capital ? ` — the capital ${inr(r.capital, 0)} was set in Setup. The first Add funds / Withdraw keeps it as the opening balance.` : '.'}</p>
                        )}
                      </td>
                    </tr>
                  )}
                </FundsRows>
              );
            })}
          </tbody>
        </table>
        {missing.length > 0 && <p className="px-4 py-2 text-[11px] text-slate-500">Not in Setup → Accounts: {missing.map((m) => m.name).join(', ')} — add them there to record their funds.</p>}
      </div>
    </section>
  );
}

const FundsRows = ({ children }: { children: React.ReactNode }) => <>{children}</>;
