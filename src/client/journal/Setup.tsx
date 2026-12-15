'use client';

/**
 * Setup: your lists — accounts (with capital), strategies, setups, your own dropdowns — the Google Form to make
 * (exact question titles and choices) and the sheet link(s) the journal reads.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, Copy, Download, Eye, EyeOff, Plus, RefreshCw, Smartphone, Trash2 } from 'lucide-react';
import { normName, type JrField, type JrListItem, type JrSettings, type JrSheetPreview, type JrSource, type JrSourceStatus, type JrState } from '@/shared/journal';
import { NumberInput } from '../components/form';
import { InfoTip, Tooltip, type TooltipContent } from '../components/Tooltip';
import { IconButton, Section, Segmented, Toggle } from '../components/ui';
import { eqApi } from '../equity/api';
import { ago, downloadCsv, uid } from '../equity/format';
import { jrApi } from './api';
import { J } from './help';
import { JR_STATE_KEY, type JournalData } from './useJournal';
import { StockNamesEditor } from './StockNames';
import { AccountRates } from './Charges';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function Setup({ d }: { d: JournalData }) {
  const qc = useQueryClient();
  const saved = d.settings!;
  const [draft, setDraft] = useState<JrSettings>(saved);
  const dirty = !same(draft, saved);
  const set = (p: Partial<JrSettings>) => setDraft((cur) => ({ ...cur, ...p }));
  const save = useMutation({
    mutationFn: () => jrApi.saveSettings(draft),
    onSuccess: async (state: JrState) => {
      qc.setQueryData(JR_STATE_KEY, state);
      setDraft(state.settings);
      // New or changed links: read them now
      const fresh = state.settings.sources.filter((s) => s.enabled && saved.sources.find((x) => x.id === s.id)?.url !== s.url);
      if (fresh.length) {
        await Promise.all(fresh.map((s) => jrApi.sync(s.id).catch(() => null)));
        await qc.invalidateQueries({ queryKey: JR_STATE_KEY });
      }
    },
  });

  // Names written in the rows that aren't in the lists
  const missing = useMemo(() => {
    const out = { ACCOUNT: new Set<string>(), STRATEGY: new Set<string>(), TAG: new Set<string>() };
    for (const c of d.checks) if (c.value && (c.kind === 'ACCOUNT' || c.kind === 'STRATEGY' || c.kind === 'TAG') && c.value !== 'No account') out[c.kind].add(c.value);
    const has = (list: Array<{ name: string; aliases: string[] }>, v: string) => list.some((x) => [x.name, ...x.aliases].some((n) => normName(n) === normName(v)));
    return {
      accounts: [...out.ACCOUNT].filter((v) => !has(draft.accounts, v)),
      strategies: [...out.STRATEGY].filter((v) => !has(draft.strategies, v)),
      tags: [...out.TAG].filter((v) => !has(draft.tags, v)),
    };
  }, [d.checks, draft]);
  const anyMissing = missing.accounts.length + missing.strategies.length + missing.tags.length > 0;
  const item = (name: string): JrListItem => ({ id: uid(), name, aliases: [], archived: false });

  return (
    <div className="flex flex-col gap-4 pb-16">
      {anyMissing && (
        <Section title="Names in your rows that aren’t in your lists" help={J.checks.addToList}>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {missing.accounts.map((v) => (
              <AddChip key={`a${v}`} label={`Account “${v}”`} onClick={() => set({ accounts: [...draft.accounts, { ...item(v), broker: null, capital: null }] })} />
            ))}
            {missing.strategies.map((v) => (
              <AddChip key={`s${v}`} label={`Strategy “${v}”`} onClick={() => set({ strategies: [...draft.strategies, item(v)] })} />
            ))}
            {missing.tags.map((v) => (
              <AddChip key={`t${v}`} label={`Setup “${v}”`} onClick={() => set({ tags: [...draft.tags, item(v)] })} />
            ))}
          </div>
        </Section>
      )}

      <Section title="Paste your Google Sheet link here" help={J.setup.sources} actions={<TemplateButtons settings={draft} />}>
        <LinkGuide />
        <Sources draft={draft} saved={saved} statuses={d.state.data?.sources ?? []} onChange={(sources) => set({ sources })} />
      </Section>

      <Section title="Accounts" help={J.setup.accounts}>
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-[minmax(10rem,16rem)_minmax(7rem,10rem)_9rem_auto] items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-slate-500">
            <span className="flex items-center gap-1">
              Name <InfoTip content={J.setup.accName} />
            </span>
            <span className="flex items-center gap-1">
              Broker <InfoTip content={J.setup.broker} />
            </span>
            <span className="flex items-center gap-1">
              Capital ₹ <InfoTip content={J.setup.capital} />
            </span>
            <span />
          </div>
          {draft.accounts.map((a, i) => {
            const up = (p: Partial<typeof a>) => set({ accounts: draft.accounts.map((x, k) => (k === i ? { ...x, ...p } : x)) });
            return (
              <div key={a.id} className="flex flex-col gap-1 pb-1.5">
              <div className={clsx('grid grid-cols-[minmax(10rem,16rem)_minmax(7rem,10rem)_9rem_auto] items-center gap-2', a.archived && 'opacity-60')}>
                <input aria-label="Account name" className="input py-1 text-xs" value={a.name} onChange={(e) => up({ name: e.target.value })} />
                <input aria-label="Broker" className="input py-1 text-xs" placeholder="optional" value={a.broker ?? ''} onChange={(e) => up({ broker: e.target.value || null })} />
                {a.funds?.length ? (
                  <Tooltip content={{ title: 'Capital from Funds', body: 'This account’s capital is the total of the funds added and withdrawn in Holdings → Funds. Change it there.' }}>
                    <span className="px-1 text-xs tabular-nums text-slate-300">{(a.capital ?? 0).toLocaleString('en-IN')} <span className="text-[10px] text-slate-500">from Funds</span></span>
                  </Tooltip>
                ) : (
                  <NumberInput label="Capital" className="input py-1 text-xs tabular-nums" min={0} step={1000} placeholder="₹ in the account" value={a.capital} onChange={(v) => up({ capital: v > 0 ? v : null })} />
                )}
                <span className="flex items-center gap-0.5">
                  <IconButton help={a.archived ? J.setup.unarchive : J.setup.archive} onClick={() => up({ archived: !a.archived })}>
                    {a.archived ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </IconButton>
                  <IconButton help={J.setup.remove} onClick={() => window.confirm(`Delete the account “${a.name}”? Rows that use it keep the name as written.`) && set({ accounts: draft.accounts.filter((_, k) => k !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconButton>
                  {a.aliases.length > 0 && (
                    <Tooltip content={{ title: 'Old names', body: `Rows written as ${a.aliases.map((x) => `“${x}”`).join(', ')} count here too.` }}>
                      <span className="ml-1 text-[10px] text-slate-500">was {a.aliases.join(', ')}</span>
                    </Tooltip>
                  )}
                </span>
              </div>
              <AccountRates broker={a.broker} value={a.charges} onChange={(charges) => up({ charges })} />
              </div>
            );
          })}
          <div>
            <Tooltip content={J.setup.addAccount}>
              <button type="button" className="btn-ghost py-1 text-xs" onClick={() => set({ accounts: [...draft.accounts, { ...item(`Account ${draft.accounts.length + 1}`), broker: null, capital: null }] })}>
                <Plus className="h-3.5 w-3.5" /> Add an account
              </button>
            </Tooltip>
          </div>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="Strategies"
          help={J.setup.strategies}
          actions={
            <Tooltip content={J.setup.fromEquity}>
              <button
                type="button"
                className="btn-ghost py-1 text-[11px]"
                onClick={async () => {
                  const list = await eqApi.strategies().catch(() => []);
                  const have = new Set(draft.strategies.flatMap((s) => [s.name, ...s.aliases].map(normName)));
                  const add = list.map((s) => s.name).filter((n) => !have.has(normName(n)));
                  if (add.length) set({ strategies: [...draft.strategies, ...add.map(item)] });
                }}
              >
                <Plus className="h-3.5 w-3.5" /> My Equity strategies
              </button>
            </Tooltip>
          }
        >
          <ListEditor items={draft.strategies} onChange={(strategies) => set({ strategies })} noun="strategy" />
        </Section>
        <Section title="Setups / tags" help={J.setup.tags}>
          <ListEditor items={draft.tags} onChange={(tags) => set({ tags })} noun="setup" />
        </Section>
      </div>

      <Section title="Your own dropdowns" help={J.setup.fields}>
        <FieldsEditor fields={draft.fields} onChange={(fields) => set({ fields })} />
      </Section>

      <Section title="Stock names" help={J.stocks.names}>
        <StockNamesEditor value={draft.stockNames} onChange={(stockNames) => set({ stockNames })} />
      </Section>

      <Section title="Dates in the sheet" help={J.setup.dateOrder}>
        <Segmented
          label="Date order"
          value={draft.dateOrder}
          onChange={(dateOrder) => set({ dateOrder })}
          options={[
            { value: 'DMY', label: 'Day first — 07/08/2026 = 7 Aug', help: { title: 'Day first', body: 'India, UK: 07/08/2026 is 7 August.' } },
            { value: 'MDY', label: 'Month first — 07/08/2026 = 8 Jul', help: { title: 'Month first', body: 'US: 07/08/2026 is 8 July.' } },
          ]}
        />
      </Section>

      <FormGuide settings={draft} />

      <div className="fixed bottom-4 right-6 z-30 flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-900/95 px-3 py-2 shadow-lg">
        {save.error && <span className="max-w-md text-xs text-bear">{(save.error as Error).message}</span>}
        {!dirty && !save.error && <span className="text-xs text-slate-500">Saved</span>}
        <Tooltip content={J.setup.undo}>
          <button type="button" className="btn-ghost py-1.5 text-xs" disabled={!dirty} onClick={() => setDraft(saved)}>
            Undo
          </button>
        </Tooltip>
        <Tooltip content={J.setup.save}>
          <button type="button" className="btn-primary py-1.5 text-xs" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save Setup'}
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

function AddChip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip content={J.checks.addToList}>
      <button type="button" className="btn-ghost py-1 text-xs" onClick={onClick}>
        <Plus className="h-3.5 w-3.5" /> {label}
      </button>
    </Tooltip>
  );
}

function ListEditor({ items, onChange, noun }: { items: JrListItem[]; onChange: (v: JrListItem[]) => void; noun: string }) {
  const [adding, setAdding] = useState('');
  const add = () => {
    const name = adding.trim();
    if (!name || items.some((x) => normName(x.name) === normName(name))) return;
    onChange([...items, { id: uid(), name, aliases: [], archived: false }]);
    setAdding('');
  };
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((it, i) => (
        <div key={it.id} className={clsx('flex items-center gap-1.5', it.archived && 'opacity-60')}>
          <Tooltip content={J.setup.itemName} className="flex-1">
            <input aria-label={`${noun} name`} className="input w-full py-1 text-xs" value={it.name} onChange={(e) => onChange(items.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
          </Tooltip>
          {it.aliases.length > 0 && (
            <Tooltip content={{ title: 'Old names', body: `Rows written as ${it.aliases.map((x) => `“${x}”`).join(', ')} count here too.` }}>
              <span className="max-w-[8rem] truncate text-[10px] text-slate-500">was {it.aliases.join(', ')}</span>
            </Tooltip>
          )}
          <IconButton help={it.archived ? J.setup.unarchive : J.setup.archive} onClick={() => onChange(items.map((x, k) => (k === i ? { ...x, archived: !x.archived } : x)))}>
            {it.archived ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </IconButton>
          <IconButton help={J.setup.remove} onClick={() => onChange(items.filter((_, k) => k !== i))}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      ))}
      <div className="flex items-center gap-1.5">
        <input aria-label={`New ${noun}`} className="input flex-1 py-1 text-xs" placeholder={`New ${noun}…`} value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <Tooltip content={J.setup.addItem}>
          <button type="button" className="btn-ghost py-1 text-xs" onClick={add} disabled={!adding.trim()}>
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

function FieldsEditor({ fields, onChange }: { fields: JrField[]; onChange: (v: JrField[]) => void }) {
  return (
    <div className="flex flex-col gap-3">
      {fields.length === 0 && <p className="text-xs text-slate-500">None yet — e.g. “Market trend” with Up / Sideways / Down, or “Timeframe” with Daily / Weekly.</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {fields.map((f, i) => {
          const up = (p: Partial<JrField>) => onChange(fields.map((x, k) => (k === i ? { ...x, ...p } : x)));
          return (
            <div key={f.id} className="flex flex-col gap-1.5 rounded-lg border border-ink-700/60 p-2.5">
              <div className="flex items-center gap-1.5">
                <Tooltip content={J.setup.fieldName} className="flex-1">
                  <input aria-label="Dropdown name" className="input w-full py-1 text-xs font-medium" value={f.name} onChange={(e) => up({ name: e.target.value })} />
                </Tooltip>
                <IconButton help={J.setup.remove} onClick={() => onChange(fields.filter((_, k) => k !== i))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>
              <Tooltip content={J.setup.fieldOptions} className="block">
                <textarea
                  key={f.options.join('\n')}
                  aria-label="Choices, one per line"
                  rows={Math.max(3, f.options.length + 1)}
                  className="input w-full py-1 text-xs"
                  placeholder={'Up\nSideways\nDown'}
                  defaultValue={f.options.join('\n')}
                  onBlur={(e) => up({ options: [...new Set(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))] })}
                />
              </Tooltip>
              {f.aliases.length > 0 && <span className="text-[10px] text-slate-500">was {f.aliases.join(', ')}</span>}
            </div>
          );
        })}
      </div>
      <div>
        <Tooltip content={J.setup.addField}>
          <button type="button" className="btn-ghost py-1 text-xs" onClick={() => onChange([...fields, { id: uid(), name: `Question ${fields.length + 1}`, options: [], aliases: [] }])}>
            <Plus className="h-3.5 w-3.5" /> Add a dropdown
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

function CopyButton({ text, help = J.setup.copy }: { text: string; help?: TooltipContent }) {
  const [done, setDone] = useState(false);
  return (
    <IconButton
      help={help}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-bull" /> : <Copy className="h-3.5 w-3.5" />}
    </IconButton>
  );
}

function FormGuide({ settings }: { settings: JrSettings }) {
  const live = (xs: JrListItem[]) => xs.filter((x) => !x.archived).map((x) => x.name);
  const questions: Array<{ title: string; type: string; required: string; choices: string[] | null; note?: string }> = [
    { title: 'Date', type: 'Date', required: 'Optional', choices: null, note: 'empty = the day you send the form' },
    { title: 'Account', type: 'Multiple choice', required: 'Required', choices: live(settings.accounts) },
    { title: 'Action', type: 'Multiple choice', required: 'Required', choices: ['Buy', 'Sell', 'Move stop-loss / target'] },
    { title: 'Stock', type: 'Short answer', required: 'Required', choices: null, note: 'the symbol (RELIANCE), the company’s name, or your short form (RIL, Rel. Ind.) — short forms are confirmed once on the journal' },
    { title: 'Quantity', type: 'Short answer → Response validation: Number', required: 'Optional', choices: null, note: 'needed for Buy and Sell' },
    { title: 'Price', type: 'Short answer → Response validation: Number', required: 'Optional', choices: null, note: 'needed for Buy and Sell' },
    { title: 'Stop loss', type: 'Short answer → Response validation: Number', required: 'Optional', choices: null },
    { title: 'Target', type: 'Short answer → Response validation: Number', required: 'Optional', choices: null },
    { title: 'Strategy', type: 'Multiple choice + “Other”', required: 'Optional', choices: live(settings.strategies), note: '“Other” lets you type a new one on the phone' },
    { title: 'Setups', type: 'Checkboxes + “Other”', required: 'Optional', choices: live(settings.tags) },
    ...settings.fields.map((f) => ({ title: f.name, type: 'Dropdown', required: 'Optional', choices: f.options })),
    { title: 'Comments', type: 'Paragraph', required: 'Optional', choices: null },
  ];
  return (
    <Section title="Your Google Form" help={J.setup.form}>
      <ol className="mb-3 flex list-decimal flex-col gap-1 pl-5 text-xs text-slate-300">
        <li>
          Open <span className="font-medium text-slate-100">forms.google.com</span> → <span className="font-medium">Blank form</span>, name it “Trade journal”.
        </li>
        <li>Add the questions below — the titles exactly as shown (the journal finds each column by its title). Paste the choices with the copy button: Google splits them into options.</li>
        <li>
          <span className="font-medium">Responses</span> tab → <span className="font-medium">Link to Sheets</span> → create a new spreadsheet.
        </li>
        <li>
          In the sheet: <span className="font-medium">Share</span> → General access <span className="font-medium">“Anyone with the link”</span> (Viewer) → <span className="font-medium">Copy link</span>.
        </li>
        <li>Paste it at the top of this page (Paste your Google Sheet link here) → Check the link → Save Setup. New answers appear here when the app starts and once a day (or click Read now to see them at once).</li>
        <li>
          Form <span className="font-medium">Settings → Responses</span>: leave “Limit to 1 response” <span className="font-medium">OFF</span> — else it asks you to sign in and takes only one answer.
        </li>
      </ol>
      <PhoneSteps />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-ink-850 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2.5 py-2 text-left font-medium">Question title</th>
              <th className="px-2.5 py-2 text-left font-medium">Type</th>
              <th className="px-2.5 py-2 text-left font-medium">Required</th>
              <th className="px-2.5 py-2 text-left font-medium">Choices</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-700/50">
            {questions.map((q) => (
              <tr key={q.title}>
                <td className="px-2.5 py-1.5 font-medium text-slate-100">
                  <span className="inline-flex items-center gap-1">
                    {q.title}
                    <CopyButton text={q.title} help={{ title: 'Copy the title', body: `Copies “${q.title}” — paste it as the question’s title.` }} />
                  </span>
                </td>
                <td className="px-2.5 py-1.5 text-slate-300">{q.type}</td>
                <td className={clsx('px-2.5 py-1.5', q.required === 'Required' ? 'text-slate-200' : 'text-slate-500')}>{q.required}</td>
                <td className="px-2.5 py-1.5 text-slate-400">
                  {q.choices ? (
                    <span className="inline-flex items-center gap-1">
                      {q.choices.length ? q.choices.join(' · ') : <span className="text-warn">none in your list yet</span>}
                      {q.choices.length > 0 && <CopyButton text={q.choices.join('\n')} />}
                    </span>
                  ) : (
                    q.note ?? '—'
                  )}
                  {q.choices && q.note && <span className="ml-1 text-slate-500">({q.note})</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        Other titles are read too: “Stock Name”, “Buy or Sell”, “Qty”, “SL”, “Notes” (the column’s meaning shows under Check the link). Change a list here later? Change the Form’s choices too. A renamed name keeps matching old answers. “Anyone with the link” (or Publish to web) lets whoever has that long, unguessable link see the sheet — keep it to yourself.
      </p>
    </Section>
  );
}

function Sources({ draft, saved, statuses, onChange }: { draft: JrSettings; saved: JrSettings; statuses: JrSourceStatus[]; onChange: (v: JrSource[]) => void }) {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<Record<string, JrSheetPreview | string>>({});
  const check = useMutation({
    mutationFn: (s: JrSource) => jrApi.preview(s.url),
    onSuccess: (p, s) => setPreview((cur) => ({ ...cur, [s.id]: p })),
    onError: (e, s) => setPreview((cur) => ({ ...cur, [s.id]: (e as Error).message })),
  });
  const sync = useMutation({
    mutationFn: (id: string) => jrApi.sync(id),
    onSettled: () => qc.invalidateQueries({ queryKey: JR_STATE_KEY }),
  });
  const list = draft.sources;
  return (
    <div className="flex flex-col gap-3">
      {list.length === 0 && <p className="text-xs text-slate-500">No link yet — make the Form (above), publish its sheet as CSV and add the link here.</p>}
      {list.map((s, i) => {
        const up = (p: Partial<JrSource>) => onChange(list.map((x, k) => (k === i ? { ...x, ...p } : x)));
        const isSaved = saved.sources.some((x) => x.id === s.id && x.url === s.url);
        const st = statuses.find((x) => x.id === s.id);
        const pv = preview[s.id];
        return (
          <div key={s.id} className="flex flex-col gap-2 rounded-lg border border-ink-700/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip content={J.setup.sourceName}>
                <input aria-label="Link name" className="input w-40 py-1 text-xs" value={s.name} onChange={(e) => up({ name: e.target.value })} />
              </Tooltip>
              <Tooltip content={J.setup.sourceUrl} className="min-w-[16rem] flex-1">
                <input aria-label="Sheet link" className="input w-full py-1 text-xs" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?output=csv" value={s.url} onChange={(e) => up({ url: e.target.value.trim() })} />
              </Tooltip>
              <Toggle checked={s.enabled} onChange={(enabled) => up({ enabled })} label="Read it" help={J.setup.sourceOn} />
              <Tooltip content={J.setup.check}>
                <button type="button" className="btn-ghost py-1 text-xs" disabled={!s.url || check.isPending} onClick={() => check.mutate(s)}>
                  {check.isPending && check.variables?.id === s.id ? 'Checking…' : 'Check the link'}
                </button>
              </Tooltip>
              <Tooltip content={isSaved ? J.setup.sync : { ...J.setup.sync, note: 'Save Setup first — this link isn’t saved yet.' }}>
                <button type="button" className="btn-ghost py-1 text-xs" disabled={!isSaved || sync.isPending || st?.syncing} onClick={() => sync.mutate(s.id)}>
                  <RefreshCw className={clsx('h-3.5 w-3.5', (sync.isPending && sync.variables === s.id) || st?.syncing ? 'animate-spin' : '')} /> Read now
                </button>
              </Tooltip>
              <IconButton help={J.setup.removeSource} onClick={() => window.confirm(`Remove the link “${s.name}”? Its rows leave the journal when you save (they stay in the sheet).`) && onChange(list.filter((_, k) => k !== i))}>
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            </div>
            {st && isSaved && (
              <div className="text-[11px] text-slate-400">
                {st.syncedAt ? (
                  <>
                    Read {ago(st.syncedAt)}: {st.rows} row{st.rows === 1 ? '' : 's'} → {st.orders} in the journal
                    {st.added + st.changed + st.removed > 0 ? ` (last read: +${st.added} new · ${st.changed} changed · ${st.removed} removed)` : ''}
                    <DatesRead order={st.dateOrder} />
                  </>
                ) : (
                  'Not read yet'
                )}
                {st.error && <span className="ml-2 text-bear">{st.error}</span>}
                <SheetDetails columns={st.columns} issues={st.issues} />
              </div>
            )}
            {pv && (
              <div className="rounded-md bg-ink-950/40 p-2 text-[11px] text-slate-300">
                {typeof pv === 'string' ? (
                  <span className="text-bear">{pv}</span>
                ) : (
                  <>
                    <span className="font-medium text-slate-200">Link works:</span> {pv.rows} row{pv.rows === 1 ? '' : 's'}, {pv.issues.filter((x) => x.level === 'SKIPPED').length} skipped
                    <DatesRead order={pv.dateOrder} />.{' '}
                    {pv.orders.length > 0 && (
                      <span className="text-slate-400">
                        Last: {pv.orders.slice(-3).map((o) => `${o.date} ${o.action === 'MOVE' ? 'Move' : o.action === 'BUY' ? 'Buy' : 'Sell'} ${o.symbol}${o.action === 'MOVE' ? '' : ` ${o.qty} @ ${o.price}`}`).join(' · ')}
                      </span>
                    )}
                    <SheetDetails columns={pv.columns} issues={pv.issues} open />
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div>
        <Tooltip content={J.setup.addSource}>
          <button type="button" className="btn-ghost py-1 text-xs" onClick={() => onChange([...list, { id: uid(), name: list.length ? `Form ${list.length + 1}` : 'My form', url: '', enabled: true }])}>
            <Plus className="h-3.5 w-3.5" /> Add a sheet link
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

/** How the sheet's dates like 12/7/2026 were read. */
function DatesRead({ order }: { order: JrSettings['dateOrder'] | null | undefined }) {
  if (!order) return null;
  return (
    <Tooltip content={J.setup.datesRead}>
      <span className="text-slate-400"> · dates read {order === 'MDY' ? 'month first, US style (12/7/2026 = 7 Dec)' : 'day first (07/12/2026 = 7 Dec)'}</span>
    </Tooltip>
  );
}

function SheetDetails({ columns, issues, open = false }: { columns: JrSourceStatus['columns']; issues: JrSourceStatus['issues']; open?: boolean }) {
  if (!columns.length && !issues.length) return null;
  return (
    <details className="mt-1" open={open}>
      <summary className="cursor-pointer text-slate-400">
        {columns.filter((c) => c.means).length} of {columns.length} columns read{issues.length ? ` · ${issues.length} row${issues.length === 1 ? '' : 's'} to look at` : ''}
      </summary>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
        <span className="flex items-center gap-1 text-slate-500">
          Columns <InfoTip content={J.setup.columns} />
        </span>
        {columns.map((c, i) => (
          <span key={i} className={c.means ? 'text-slate-300' : 'text-slate-600 line-through'}>
            {c.title}
            {c.means && c.means !== c.title ? <span className="text-slate-500"> → {c.means}</span> : null}
          </span>
        ))}
      </div>
      {issues.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto">
          <li className="flex items-center gap-1 text-slate-500">
            Rows <InfoTip content={J.setup.issues} />
          </li>
          {issues.map((x, i) => (
            <li key={i} className={x.level === 'SKIPPED' ? 'text-bear' : 'text-warn'}>
              Row {x.row}: {x.message}
              {x.level === 'SKIPPED' ? ' — skipped' : ''}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

const DATA_COLUMNS = ['Date', 'Account', 'Action', 'Stock', 'Quantity', 'Price', 'Stop loss', 'Target', 'Strategy', 'Setups'];
const templateTitles = (settings: JrSettings) => [...DATA_COLUMNS, ...settings.fields.map((f) => f.name), 'Comments'];

/** A sheet to type trades into (instead of, or as well as, the Form): its column titles. */
function TemplateButtons({ settings }: { settings: JrSettings }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <Tooltip content={J.setup.copyTitles}>
        <button
          type="button"
          className="btn-ghost whitespace-nowrap py-1 text-[11px]"
          onClick={() =>
            void navigator.clipboard?.writeText(templateTitles(settings).join('\t')).then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            })
          }
        >
          {done ? <Check className="h-3.5 w-3.5 text-bull" /> : <Copy className="h-3.5 w-3.5" />} Column titles
        </button>
      </Tooltip>
      <Tooltip content={J.setup.template}>
        <button type="button" className="btn-ghost whitespace-nowrap py-1 text-[11px]" onClick={() => downloadCsv('trade-journal-template.csv', templateTitles(settings), [])}>
          <Download className="h-3.5 w-3.5" /> Sheet template
        </button>
      </Tooltip>
    </>
  );
}

/** What can be linked, and how the link is made. */
function LinkGuide() {
  return (
    <div className="mb-3 grid gap-2 text-[11px] text-slate-400 md:grid-cols-3">
      <div className="rounded-md border border-ink-700/60 p-2.5">
        <p className="mb-0.5 font-semibold text-slate-200">1 · Your Google Form’s sheet</p>
        Fill the Form on your phone after each trade; its answers land in a Google Sheet. Make it with “Your Google Form” below, then link that sheet here.
      </div>
      <div className="rounded-md border border-ink-700/60 p-2.5">
        <p className="mb-0.5 font-semibold text-slate-200">2 · Or a Google Sheet you type in</p>
        A blank Google Sheet with the column titles (Column titles / Sheet template, top right), one trade per row, new rows at the bottom. Works from the Google Sheets app on the phone too.
      </div>
      <div className="rounded-md border border-ink-700/60 p-2.5">
        <p className="mb-0.5 font-semibold text-slate-200">Getting the link</p>
        In the sheet: <span className="text-slate-200">Share → “Anyone with the link” (Viewer) → Copy link</span>, paste it below, Check the link, Save Setup.{' '}
        <span className="text-warn">A Google Doc won’t work</span> — it has no columns to read; it has to be a Google Sheet.
      </div>
    </div>
  );
}

/** Filling the Form on the phone. */
function PhoneSteps() {
  return (
    <div className="mb-3 rounded-lg border border-accent/30 p-3">
      <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-slate-200">
        <Smartphone className="h-4 w-4 text-accent" /> On your phone
        <InfoTip content={J.setup.phone} />
      </div>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-xs text-slate-300">
        <li>
          In the Form (on the computer): <span className="font-medium">Send</span> → the 🔗 link tab → tick <span className="font-medium">Shorten URL</span> → Copy. Send that link to yourself (WhatsApp / email).
        </li>
        <li>
          Open it on the phone. Android (Chrome): <span className="font-medium">⋮ → Add to Home screen</span>. iPhone (Safari): <span className="font-medium">Share → Add to Home Screen</span>.
        </li>
        <li>After each trade: tap the icon, fill it, Submit. It lands in the sheet at once, and here when Algo Hunt starts and once a day while it runs — click Read now (Setup) to see it at once.</li>
        <li>
          Square off from the phone: Action <span className="font-medium">Sell</span> with all the shares (or a part to book part). New stop-loss: Action <span className="font-medium">Move stop-loss / target</span>.
        </li>
        <li>Sent a wrong one? Fix or delete that row in the sheet — the journal follows. Account and strategy can also be changed here, on any row.</li>
      </ol>
    </div>
  );
}
