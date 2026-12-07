/**
 * Matching what a row says (an account, a strategy, a setup) to the trader's lists in Setup — any case and
 * spacing, and old names too (a rename keeps the old name, so earlier rows and sheet answers still match).
 */
import type { JrField, JrListItem, JrSettings } from './types';

export const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** No account written (or one that's not in the list while there's only one account): the journal still counts it. */
export const NO_ACCOUNT = 'No account';
export const NO_STRATEGY = 'No strategy';
export const NO_TAG = 'No setup';

/** Name → the list's name for it: the items' own names first, then their old names. */
function index(items: Array<Pick<JrListItem, 'name' | 'aliases'>>): Map<string, string> {
  const m = new Map<string, string>();
  for (const it of items) if (!m.has(normName(it.name))) m.set(normName(it.name), it.name);
  for (const it of items) for (const n of it.aliases) if (!m.has(normName(n))) m.set(normName(n), it.name);
  return m;
}

export interface Names {
  /** The account's name in Setup (blank → the only account, or "No account"; not in the list → as written). */
  account(raw: string): string;
  strategy(raw: string | null): string | null;
  tag(raw: string): string;
  /** One of the trader's dropdowns by its name or an old name (null: not one of them). */
  field(raw: string): JrField | null;
  /** Whether a value is in the trader's list (or is one of its old names). */
  knownAccount(raw: string): boolean;
  knownStrategy(raw: string): boolean;
  knownTag(raw: string): boolean;
  /** Each account's capital, by the name the journal shows. */
  capital: Map<string, number | null>;
}

export function names(s: Pick<JrSettings, 'accounts' | 'strategies' | 'tags'> & Partial<Pick<JrSettings, 'fields'>>): Names {
  const acc = index(s.accounts);
  const strat = index(s.strategies);
  const tag = index(s.tags);
  const fields = s.fields ?? [];
  const fieldIdx = index(fields);
  const only = s.accounts.length === 1 ? s.accounts[0]!.name : null;
  const asWritten = (raw: string) => raw.trim().replace(/\s+/g, ' ');
  return {
    account: (raw) => {
      const k = normName(raw);
      if (!k) return only ?? NO_ACCOUNT;
      return acc.get(k) ?? asWritten(raw);
    },
    strategy: (raw) => (raw && normName(raw) ? (strat.get(normName(raw)) ?? asWritten(raw)) : null),
    tag: (raw) => tag.get(normName(raw)) ?? asWritten(raw),
    field: (raw) => {
      const name = fieldIdx.get(normName(raw));
      return name ? (fields.find((f) => f.name === name) ?? null) : null;
    },
    knownAccount: (raw) => !normName(raw) ? !!only : acc.has(normName(raw)),
    knownStrategy: (raw) => strat.has(normName(raw)),
    knownTag: (raw) => tag.has(normName(raw)),
    capital: new Map(s.accounts.map((a) => [a.name, a.capital])),
  };
}
