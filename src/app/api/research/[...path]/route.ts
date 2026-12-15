/**
 * The research data the Journal uses (the app's sign-in in src/proxy.ts covers it):
 *   GET  /api/research/stocks           the scanner's cap / S F G RSI / GFS signal per stock (Journal → Holdings)
 *   GET  /api/research/feed             filings & news per stock
 *   POST /api/research/activity         collects filings & news · GET /api/research/status follows it
 *   POST /api/research/journal-symbols  the Journal's held stocks, so filings & news are collected for them
 */
import fs from 'node:fs';
import { RESEARCH_DIR, readFeed, readScannerStocks, refreshStatus, startRefresh, writeJournalSymbols } from '@/server/research/research';

export const dynamic = 'force-dynamic';

const noStore = { 'cache-control': 'no-store' };

/** Changes only from the app's own pages: their custom header makes browsers block cross-site requests. */
function fromPage(request: Request): boolean {
  const origin = request.headers.get('origin');
  return request.headers.get('x-dashboard') === '1' && (!origin || origin === new URL(request.url).origin);
}

async function sub(ctx: { params: Promise<{ path: string[] }> }) {
  return (await ctx.params).path.join('/');
}

export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const p = await sub(ctx);
  if (p === 'status') return Response.json(refreshStatus(), { headers: noStore });
  if (p === 'stocks') return Response.json(readScannerStocks(), { headers: noStore });
  if (p === 'feed') return Response.json(readFeed(), { headers: noStore });
  return new Response('not found', { status: 404 });
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const p = await sub(ctx);
  if (p !== 'activity' && p !== 'journal-symbols') return new Response('not found', { status: 404 });
  if (!fromPage(request)) return new Response('forbidden', { status: 403 });
  if (!fs.existsSync(RESEARCH_DIR)) return Response.json({ error: 'research folder missing' }, { status: 503 });
  if (p === 'activity') {
    startRefresh('activity');
    return Response.json({ ok: true });
  }
  let o: { symbols?: unknown } | null = null;
  try { o = (await request.json()) as { symbols?: unknown }; } catch { /* invalid below */ }
  return writeJournalSymbols(o?.symbols) ? Response.json({ ok: true }) : new Response('invalid symbols', { status: 400 });
}
