'use client';

/**
 * Hide figures (the eye in the Co-pilot's header, as in the Journal): every ₹ amount, price and quantity on the page
 * shows as stars — % return, R, win / loss counts and lots stay — so the account can be open with someone looking on.
 * Kept on this computer (the browser's storage) until clicked again. Number boxes are blurred by CSS while it's on.
 */
import { useSyncExternalStore } from 'react';
import { inr as inrText, signedInr as signedText } from '../paper/money';

const KEY = 'cp-hide-figures';
export const STARS = '****';

let hidden = false;
try {
  hidden = typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1';
} catch {
  /* storage blocked: shown */
}
const subs = new Set<() => void>();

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

/** Re-renders when figures are hidden / shown (the page subscribes once — every tab re-renders under it). */
export const useFiguresHidden = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => hidden,
    () => false,
  );

/** "₹****" / "−₹****" (the sign stays — the colour shows it anyway). */
const starred = (n: number) => `${n < 0 ? '−' : ''}₹${STARS}`;

/** ₹ amount or price: "₹12,340". */
export const inr = (n: number, digits = 2) => (hidden ? starred(n) : inrText(n, digits));
/** Signed ₹: "+₹1,200". */
export const signedInr = (n: number) => (hidden ? (n > 0 ? `+₹${STARS}` : starred(n)) : signedText(n));
/** A quantity: "450". */
export const qty = (n: number) => (hidden ? STARS : String(n));
/** A sentence with ₹ amounts and quantities in it (the activity, how lots were decided): the figures starred. */
export const maskText = (s: string) => (hidden ? s.replace(/₹[\d,]+(?:\.\d+)?/g, `₹${STARS}`).replace(/\((\d[\d,]*)\)/g, `(${STARS})`) : s);
/** A price shown as a plain number ("25910.5" / "112.3"): stars when hidden. */
export const num = (n: number, digits = 1) => (hidden ? STARS : n.toFixed(digits));
