'use client';

/**
 * Hide figures (the eye in the Journal's header): every ₹ amount, quantity and price in the Journal shows as stars —
 * % returns, win rates, R and counts stay — so the journal can be open with someone looking on. Kept on this
 * computer (the browser's storage) until clicked again. CSV downloads still have the figures.
 *
 * The Journal's screens format money, quantities and prices with the functions here (not ../equity/format's).
 */
import { useSyncExternalStore } from 'react';
import { inr as inrText, num, rupees as rupeesText } from '../equity/format';
import { compactInr as compactText } from '../equity/backtest/charts';

const KEY = 'jr-hide-figures';
export const STARS = '****';

let hidden = false;
try {
  hidden = typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1';
} catch {
  /* storage blocked: shown */
}
const subs = new Set<() => void>();

export const figuresHidden = () => hidden;

export function setFiguresHidden(v: boolean) {
  hidden = v;
  try {
    if (v) window.localStorage.setItem(KEY, '1');
    else window.localStorage.removeItem(KEY);
  } catch {
    /* kept for this visit only */
  }
  for (const f of subs) f();
}

/** Re-renders when figures are hidden / shown (the Journal page subscribes once — every tab re-renders under it). */
export const useFiguresHidden = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => hidden,
    () => false,
  );

const ok = (n: number | null | undefined): n is number => n !== null && n !== undefined && Number.isFinite(n);
/** "₹****" / "−₹****" (the sign stays — the colour shows it anyway). */
const starred = (n: number) => `${n < 0 ? '−' : ''}₹${STARS}`;

/** ₹ rounded: "₹12,340". */
export const inr = (n: number | null | undefined, digits = 2) => (hidden && ok(n) ? starred(n) : inrText(n, digits));
/** ₹ with paise: "₹7,467.20". */
export const rupees = (n: number | null | undefined) => (hidden && ok(n) ? starred(n) : rupeesText(n));
/** ₹ in lakh / crore: "₹1.55 L". */
export const compactInr = (n: number) => (hidden && Number.isFinite(n) ? starred(n) : compactText(n));
/** A quantity: "1,250". */
export const qty = (n: number | null | undefined) => (hidden && ok(n) ? STARS : num(n, 0));
/** A price: "1,234.5". */
export const price = (n: number | null | undefined) => (hidden && ok(n) ? STARS : num(n));
