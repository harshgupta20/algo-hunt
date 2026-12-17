/**
 * The Research tab's files and actions (the app's sign-in in src/proxy.ts covers them):
 *   GET  /api/research/page             the dashboard (research/dashboard.html)
 *   GET  /api/research/scanner_hist.js  the scanner history it loads
 *   GET  /api/research/portfolios       your portfolios   · POST saves them
 *   POST /api/research/refresh          re-runs the research pipeline · GET /api/research/status follows it
 *   POST /api/research/activity         collects filings & news only (the Journal's Activity)
 *   POST /api/research/live?every=5     an open dashboard's check: runs the scanner again when due in market hours
 *   GET  /api/research/topdown          the scanner's data (topdown.json), swapped into the open page after an update
 *   GET  /api/research/stocks           the scanner's cap / S F G RSI / GFS signal per stock (Journal → Holdings)
 *   GET  /api/research/feed             filings & news per stock
 *   POST /api/research/journal-symbols  the Journal's held stocks, so filings & news are collected for them
 */
import fs from 'node:fs';
import path from 'node:path';
import { liveTick, RESEARCH_DIR, readFeed, readPortfolios, readScannerStocks, refreshStatus, startRefresh, validPortfolios, writeJournalSymbols, writePortfolios } from '@/server/research/research';

export const dynamic = 'force-dynamic';

const API = '/api/research';
const noStore = { 'cache-control': 'no-store' };

/** Changes only from the dashboard page itself: its custom header makes browsers block cross-site requests. */
function fromPage(request: Request): boolean {
  const origin = request.headers.get('origin');
  return request.headers.get('x-dashboard') === '1' && (!origin || origin === new URL(request.url).origin);
}

const notBuilt = () =>
  new Response(
    '<!DOCTYPE html><meta charset="utf-8"><body style="font-family:system-ui;padding:2rem;color:#475569">' +
      '<h3>The research dashboard has not been built here yet.</h3>' +
      '<p>It runs in the local app: run <code>Refresh_Dashboard.bat</code> in the <code>research</code> folder once, then reload.</p></body>',
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } },
  );

async function sub(ctx: { params: Promise<{ path: string[] }> }) {
  return (await ctx.params).path.join('/');
}

export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const p = await sub(ctx);
  if (p === 'page') {
    const f = path.join(RESEARCH_DIR, 'dashboard.html');
    if (!fs.existsSync(f)) return notBuilt();
    // Tell the page where its server lives; scanner_hist.js (a relative link) already resolves to /api/research/.
    const html = fs.readFileSync(f, 'utf8').replace('<head>', `<head><script>window.RESEARCH_API=${JSON.stringify(API)}</script>`);
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } });
  }
  if (p === 'scanner_hist.js') {
    const f = path.join(RESEARCH_DIR, 'scanner_hist.js');
    if (!fs.existsSync(f)) return new Response('window.HIST={};', { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
    return new Response(fs.readFileSync(f), { headers: { 'content-type': 'text/javascript; charset=utf-8', ...noStore } });
  }
  if (p === 'portfolios') return new Response(readPortfolios(), { headers: { 'content-type': 'application/json', ...noStore } });
  if (p === 'status') return Response.json(refreshStatus(), { headers: noStore });
  if (p === 'topdown') {
    const f = path.join(RESEARCH_DIR, 'topdown.json');
    if (!fs.existsSync(f)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(f), { headers: { 'content-type': 'application/json', ...noStore } });
  }
  if (p === 'stocks') return Response.json(readScannerStocks(), { headers: noStore });
  if (p === 'feed') return Response.json(readFeed(), { headers: noStore });
  return new Response('not found', { status: 404 });
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const p = await sub(ctx);
  if (!['portfolios', 'refresh', 'activity', 'journal-symbols', 'live'].includes(p)) return new Response('not found', { status: 404 });
  if (!fromPage(request)) return new Response('forbidden', { status: 403 });
  if (p === 'live') {
    if (!fs.existsSync(RESEARCH_DIR)) return Response.json({ error: 'research folder missing' }, { status: 503 });
    return Response.json(liveTick(Number(new URL(request.url).searchParams.get('every') ?? 5)), { headers: noStore });
  }
  if (p === 'refresh' || p === 'activity') {
    if (!fs.existsSync(path.join(RESEARCH_DIR, 'build.js'))) return Response.json({ error: 'research folder missing' }, { status: 503 });
    startRefresh(p === 'activity' ? 'activity' : undefined);
    return Response.json({ ok: true });
  }
  if (p === 'journal-symbols') {
    if (!fs.existsSync(RESEARCH_DIR)) return Response.json({ error: 'research folder missing' }, { status: 503 });
    let o: { symbols?: unknown } | null = null;
    try { o = (await request.json()) as { symbols?: unknown }; } catch { /* invalid below */ }
    return writeJournalSymbols(o?.symbols) ? Response.json({ ok: true }) : new Response('invalid symbols', { status: 400 });
  }
  const body = await request.text();
  if (body.length > 1e6) return new Response('too large', { status: 413 });
  let o: unknown;
  try { o = JSON.parse(body); } catch { /* invalid below */ }
  if (!validPortfolios(o)) return new Response('invalid portfolio data', { status: 400 });
  writePortfolios(o);
  return Response.json({ ok: true });
}
