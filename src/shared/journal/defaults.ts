/** A new journal's lists — the trader renames, adds or removes any of them in Setup. */
import type { JrSettings } from './types';

const item = (id: string, name: string) => ({ id, name, aliases: [], archived: false });

export function defaultJournalSettings(): JrSettings {
  return {
    accounts: [{ ...item('acc-main', 'Main account'), broker: null, capital: null }],
    strategies: [item('st-swing', 'Swing'), item('st-positional', 'Positional'), item('st-long', 'Long term')],
    tags: [item('tg-breakout', 'Breakout'), item('tg-pullback', 'Pullback'), item('tg-reversal', 'Reversal'), item('tg-news', 'News / results')],
    fields: [],
    sources: [],
    dateOrder: 'DMY',
    stockNames: [],
  };
}
