// Local server for the dashboard: serves dashboard.html and runs the refresh pipeline when the ⟳ Refresh button is pressed.
// Listens on 127.0.0.1 only (not reachable from other computers). Started by Start_Dashboard.bat.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const PORT = 8765, dir = __dirname;
const STEPS = [['Downloading NIFTY data', 'fetch.js'], ['Time-cycle research', 'analysis.js', ['data/nifty50_daily.csv']], ['Framework tests', 'framework.js'],
  ['Scanner: world → indices → sectors → themes → stocks', 'topdown.js'], ['Events calendar (ForexFactory)', 'events.js'], ['Filings & news for your portfolio stocks', 'corp.js'], ['Building dashboard', 'build.js']];
const PFF = path.join(dir, 'portfolios.json');
// only the dashboard page itself may change things: a custom header forces browsers to block cross-site requests
const fromPage = q => q.headers['x-dashboard'] === '1' && (!q.headers.origin || q.headers.origin === 'http://127.0.0.1:' + PORT);
const SYM = /^[A-Z0-9&-]{1,20}$/, str = (v, n) => v == null || (typeof v === 'string' && v.length <= n), num = v => v == null || v === '' || (typeof v === 'number' && isFinite(v) && v >= 0);
const validLock = l => l == null || (typeof l === 'object' && /^[0-9a-f]{16,64}$/.test(l.salt) && /^[0-9a-f]{64}$/.test(l.hash) && Number.isInteger(l.it) && l.it >= 1e4 && l.it <= 2e6 && num(l.set));
const validPf = o => o && typeof o === 'object' && validLock(o.lock) && num(o.pinReset) && Array.isArray(o.profiles) && o.profiles.length >= 1 && o.profiles.length <= 50 && o.profiles.every(p => p && str(p.id, 40) && typeof p.name === 'string' && p.name.length <= 60 && Array.isArray(p.holdings) && p.holdings.length <= 500 &&
  p.holdings.every(h => h && SYM.test(h.sym) && num(h.qty) && num(h.price) && num(h.sl) && num(h.target) && str(h.date, 10) && str(h.note, 300) && str(h.strategy, 60) && str(h.news, 200)) &&
  (p.closed == null || (Array.isArray(p.closed) && p.closed.length <= 5000 && p.closed.every(c => c && str(c.id, 40) && SYM.test(c.sym) && num(c.qty) && num(c.price) && num(c.exitPrice) && num(c.sl) && num(c.target) &&
    str(c.date, 10) && str(c.exitDate, 10) && (c.reason == null || ['sl', 'target', 'manual'].includes(c.reason)) && str(c.note, 300) && str(c.strategy, 60)))));
let st = { running: false, step: '', error: null, started: 0, log: '' };
function run() {
  st = { running: true, step: '', error: null, started: Date.now(), log: '' }; let i = 0;
  const next = () => {
    if (i >= STEPS.length) { st.running = false; st.step = 'done'; return; }
    const [name, f, args] = STEPS[i++]; st.step = name;
    const p = spawn(process.execPath, [f, ...(args || [])], { cwd: dir });
    const add = d => { st.log = (st.log + d).slice(-6000); process.stdout.write(d); }; p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('close', code => { if (code !== 0) { st.running = false; st.error = name + ' failed (check internet)'; return; } next(); });
  };
  next();
}
http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (q.method === 'POST' && u === '/portfolios') {
    if (!fromPage(q)) { r.writeHead(403); return r.end('forbidden'); }
    let b = ''; q.on('data', d => { b += d; if (b.length > 1e6) q.destroy(); });
    q.on('end', () => { let o; try { o = JSON.parse(b); } catch (e) { } if (!validPf(o)) { r.writeHead(400); return r.end('invalid portfolio data'); }
      if (fs.existsSync(PFF)) fs.copyFileSync(PFF, PFF + '.bak'); fs.writeFileSync(PFF, JSON.stringify(o, null, 1)); r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"ok":true}'); });
    return; }
  if (u === '/portfolios') { r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return r.end(fs.existsSync(PFF) ? fs.readFileSync(PFF) : '{}'); }
  if (q.method === 'POST' && u === '/refresh') { if (!fromPage(q)) { r.writeHead(403); return r.end('forbidden'); } if (!st.running) run(); r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"ok":true}'); }
  if (u === '/status') { r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return r.end(JSON.stringify({ ...st, elapsed: Math.round((Date.now() - st.started) / 1000) })); }
  const f = u === '/' ? 'dashboard.html' : u === '/scanner_hist.js' ? 'scanner_hist.js' : null;
  if (!f || !fs.existsSync(path.join(dir, f))) { r.writeHead(404); return r.end('not found'); }
  r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  fs.createReadStream(path.join(dir, f)).pipe(r);
}).on('error', e => { if (e.code === 'EADDRINUSE') { console.log('Dashboard server already running on port ' + PORT); process.exit(0); } throw e; })
  .listen(PORT, '127.0.0.1', () => console.log('Nifty 50 Universe running at http://127.0.0.1:' + PORT + '  (keep this window open; close it to stop)'));
