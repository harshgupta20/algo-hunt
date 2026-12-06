/**
 * The words of an Equity alert (Telegram / email): the stocks a check found with each condition's values, and the
 * paper trades that filled or closed since the last check. Telegram takes 4,096 characters — a long list is cut,
 * pointing to Equity → Alerts for the rest.
 */
import type { EqAlertHit, EqPaperTrade } from '@/shared/equity';
import { mcapText, plainSymbol } from '@/shared/equity';

export interface Message {
  subject: string;
  text: string;
  html: string;
}

const MAX_TEXT = 3_800;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "4 Dec 2026". */
export const dayText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const val = (n: number | null) => (n === null ? '' : Math.abs(n) >= 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : String(Math.round(n * 100) / 100));

function html(lines: string[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5">${lines.map((l, i) => (i === 0 ? `<h3 style="margin:0 0 8px">${esc(l)}</h3>` : l ? `<div>${esc(l)}</div>` : '<br/>')).join('')}</div>`;
}

/** Lines until the text would pass Telegram's limit, then a pointer to the app. */
function fit(lines: string[], more: string): string[] {
  const out: string[] = [];
  let size = 0;
  for (const [i, l] of lines.entries()) {
    if (size + l.length + 1 > MAX_TEXT) {
      out.push(`… ${lines.length - i} more lines — ${more}`);
      break;
    }
    out.push(l);
    size += l.length + 1;
  }
  return out;
}

export function alertMessage(
  a: { name: string; strategyName: string; stocksLabel: string; paper: boolean; perBuy: string | null },
  run: { checkDate: string; late: boolean; hits: EqAlertHit[] },
): Message {
  const n = run.hits.length;
  const detailed = n <= 10;
  const lines = [
    `🔔 ${a.name} — ${n} stock${n === 1 ? '' : 's'} on ${dayText(run.checkDate)}`,
    ...(run.late ? ['⏱ Found later — the app was closed or Kite logged out at that close'] : []),
    `Strategy: ${a.strategyName} · Stocks: ${a.stocksLabel}`,
    '',
  ];
  for (const h of run.hits) {
    const cap = typeof h.mcapCr === 'number' ? ` · ${mcapText(h.mcapCr)}` : '';
    lines.push(`• ${plainSymbol(h.symbol)}${h.exchange === 'BSE' ? ' (BSE)' : ''} ${h.close === null ? '' : money(h.close)}${cap}`);
    if (detailed) {
      for (const l of h.leaves) {
        const vals = [l.left, l.right].filter((v) => v !== null).map(val);
        lines.push(`   ${l.value === true ? '✓' : l.value === false ? '✗' : '?'} ${l.text}${vals.length ? ` (${vals.join(' vs ')})` : ''}`);
      }
    }
  }
  if (a.paper) lines.push('', `📒 Paper trades: each is bought at the next open${a.perBuy ? ` (${a.perBuy} a buy)` : ''} and follows the strategy’s exits.`);
  const text = fit(lines, 'see Equity → Alerts').join('\n');
  return { subject: `Equity alert · ${a.name} · ${n} stock${n === 1 ? '' : 's'} · ${dayText(run.checkDate)}`, text, html: html(text.split('\n')) };
}

/** Paper trades bought or sold since the last check. */
export function paperMessage(alertName: string, bought: EqPaperTrade[], sold: EqPaperTrade[]): Message {
  const lines = [`📒 ${alertName} — paper trades`, ''];
  for (const t of bought) lines.push(`🟢 Bought ${plainSymbol(t.symbol)} · ${t.quantity} at ${money(t.avgPrice ?? 0)} (open ${dayText(t.entryDate!)})`);
  for (const t of sold) {
    const pct = t.returnPct === null ? '' : ` (${t.returnPct >= 0 ? '+' : ''}${t.returnPct.toFixed(2)}%)`;
    lines.push(`🔴 Sold ${plainSymbol(t.symbol)} · ${t.quantity} at ${money(t.exitPrice ?? 0)} on ${dayText(t.exitDate!)} — ${REASON[t.exitReason ?? 'END']} · P&L ${money(t.pnl)}${pct}`);
  }
  const text = fit(lines, 'see Equity → Alerts → Paper trades').join('\n');
  return { subject: `Equity paper trades · ${alertName} · ${bought.length} bought · ${sold.length} sold`, text, html: html(text.split('\n')) };
}

const REASON: Record<NonNullable<EqPaperTrade['exitReason']> | 'END', string> = {
  TARGET: 'target',
  STOP_LOSS: 'stop-loss',
  TRAILING_STOP: 'trailing stop',
  PYRAMID_STOP: 'pyramiding stop',
  EXIT_RULE: 'exit conditions',
  TIME: 'time exit',
  END: 'still held',
};
