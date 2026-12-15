// Scanner (top-down GFS): world markets -> Indian indices -> sectors -> themes -> all liquid NSE stocks.
// G = Grandfather (monthly RSI), F = Father (weekly RSI), S = Son (daily RSI). RSI(14) Wilder, Bollinger(20, 2 SD).
// Advanced GFS: daily, weekly and monthly RSI all >= 60.   GFS: weekly & monthly >= 60, daily at/near 40.
// Weekly/monthly values on any day use the bar in progress (what a trader sees live) - no look-ahead in the backtest.
// Data: Yahoo Finance (gzip). Full history is downloaded once per symbol and cached in data/topdown/; later runs fetch
// only the last month and append it (a full re-download happens automatically if a split/bonus re-adjusted history).
const fs = require('fs'), https = require('https'), path = require('path'), zlib = require('zlib');
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'topdown.config.json'), 'utf8'));
const THEMES = fs.existsSync(path.join(__dirname, 'themes.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'themes.json'), 'utf8')) : {};
const [NEAR_LO, NEAR_HI] = CFG.gfsNear40 || [35, 45];
const DIV_ADJ = !!CFG.dividendAdjust; // false = split/bonus-adjusted prices (as on NSE/TradingView charts); true = also dividend-adjusted
// stocks in the user's portfolios (portfolios.json) are always analysed, however illiquid
const PF_SYMS = (() => { try { return new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'portfolios.json'), 'utf8')).profiles.flatMap(p => p.holdings.map(h => h.sym.replace(/\.NS$/, '') + '.NS'))); } catch (e) { return new Set(); } })();
const MIN_TURNOVER = CFG.minTurnoverCr ?? 5, MIN_MCAP = CFG.minMcapCr ?? 500; // liquidity filter for the all-NSE universe (₹ crore)
const cache = path.join(__dirname, 'data', 'topdown'); fs.mkdirSync(cache, { recursive: true });
const NET = { bytes: 0, full: 0, recent: 0, requests: 0 };

// gzip-aware GET that counts bytes on the wire
function httpGet(url, headers = {}) { return new Promise((res, rej) => {
  const r = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'gzip', ...headers }, timeout: 45000 }, x => {
    const parts = []; x.on('data', d => { parts.push(d); NET.bytes += d.length; }); x.on('end', () => { NET.requests++; let buf = Buffer.concat(parts);
      try { if (x.headers['content-encoding'] === 'gzip') buf = zlib.gunzipSync(buf); } catch (e) { }
      res({ body: buf.toString('utf8'), status: x.statusCode, cookies: (x.headers['set-cookie'] || []).map(c => c.split(';')[0]) }); }); });
  r.on('error', rej); r.on('timeout', () => r.destroy(new Error('timeout'))); }); }

async function fetchSym(sym, mode) { // mode: full | recent | monthly ; returns raw rows [date, close, high]
  const q = mode === 'monthly' ? 'range=max&interval=1mo' : mode === 'recent' ? 'range=1mo&interval=1d' : 'period1=0&period2=9999999999&interval=1d';
  const r = await httpGet(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?${q}`);
  let j; try { j = JSON.parse(r.body).chart.result[0]; } catch (e) { throw new Error(sym + ': bad response'); }
  const qq = j.indicators.quote[0], ac = (j.indicators.adjclose || [{}])[0].adjclose, off = j.meta.gmtoffset || 0, m = new Map();
  // Yahoo 'close' is already split- AND bonus-adjusted (bonus issues are booked as splits); 'adjclose' additionally removes dividends
  (j.timestamp || []).forEach((t, i) => { const c = qq.close[i]; if (c == null || c <= 0) return; const h = qq.high[i] > 0 ? qq.high[i] : c; const f = DIV_ADJ && ac && ac[i] > 0 ? ac[i] / c : 1;
    m.set(new Date((t + off) * 1000).toISOString().slice(0, 10), [+(c * f).toPrecision(7), +(Math.max(h, c) * f).toPrecision(7)]); });
  const rows = [...m].map(([d, v]) => [d, v[0], v[1]]).sort((a, b) => a[0].localeCompare(b[0]));
  if (mode === 'full') NET.full++; if (mode === 'recent') NET.recent++;
  if (rows.length < (mode === 'monthly' ? 20 : mode === 'recent' ? 1 : 30)) throw new Error(sym + ': too few rows');
  return rows;
}
// Remove Yahoo bad ticks: a close >45% away from the median of its 10 neighbours (e.g. one-day 100x spikes),
// and intraday highs more than 25% above the day's close/previous close (bad prints).
function clean(rows) { const c = rows.map(r => r[1]), keep = [];
  for (let i = 0; i < rows.length; i++) { const nb = c.slice(Math.max(0, i - 5), i).concat(c.slice(i + 1, i + 6)).sort((a, b) => a - b);
    const med = nb.length ? nb[nb.length >> 1] : c[i]; if (nb.length >= 4 && (c[i] / med > 1.45 || c[i] / med < 0.55)) continue; keep.push([...rows[i]]); }
  keep.forEach((r, i) => { const ref = Math.max(r[1], i ? keep[i - 1][1] : r[1]); if (r[2] > ref * 1.25) r[2] = ref; });
  return keep; }
// Stocks: a one-day fall of >30% that never recovers (next 10 closes stay >25% below the prior 10) is an
// unadjusted split (if the ratio matches a common split ratio -> history rescaled) or a demerger/capital event
// (e.g. Tata Motors PV Oct-2025, Bajaj Finserv May-2008) -> use history after it only.
function cutBreaks(rows) { rows = rows.map(r => [...r]); const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }; let cut = null; const fixed = [];
  for (let i = 10; i < rows.length - 1; i++) { if (rows[i][1] / rows[i - 1][1] >= 0.7) continue; const c = rows.map(r => r[1]);
    if (med(c.slice(i, i + 10)) / med(c.slice(i - 10, i)) >= 0.75) continue;
    const r = c[i] / c[i - 1], k = [1.5, 2, 2.5, 3, 4, 5, 10].find(k => Math.abs(r * k - 1) < 0.02);
    if (k) { for (let j = 0; j < i; j++) { rows[j][1] /= k; rows[j][2] /= k; } fixed.push(rows[i][0] + ' ÷' + k); }
    else cut = i; }
  return { rows: cut == null ? rows : rows.slice(cut), cut: cut == null ? null : rows[cut][0], fixed }; }
const file = sym => path.join(cache, sym.replace(/[^A-Za-z0-9.-]/g, '_') + '.csv');
const readCache = sym => fs.existsSync(file(sym)) ? fs.readFileSync(file(sym), 'utf8').trim().split('\n').map(l => { const [d, c, h] = l.split(','); return [d, +c, +(h || c)]; }) : null;
const today = new Date().toISOString().slice(0, 10), daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
async function load(sym) {
  const old = readCache(sym);
  // incremental: cached history recent enough -> fetch last month and append; re-download all if overlapping closes changed (split/bonus)
  if (old && old.length >= 60 && old[old.length - 1][0] >= daysAgo(25)) {
    try { const rec = await fetchSym(sym, 'recent'), byD = new Map(old.map(r => [r[0], r])), first = rec[0][0];
      const changed = rec.slice(0, -1).some(r => { const o = byD.get(r[0]); return o && o !== old[old.length - 1] && Math.abs(r[1] / o[1] - 1) > 0.005; });
      if (!changed) { const rows = old.filter(r => r[0] < first).concat(rec); fs.writeFileSync(file(sym), rows.map(r => r.join(',')).join('\n')); return { rows, live: true }; }
    } catch (e) { }
  }
  for (let a = 0; a < 2; a++) {
    try { const rows = await fetchSym(sym, 'full'); fs.writeFileSync(file(sym), rows.map(r => r.join(',')).join('\n')); return { rows, live: true }; }
    catch (e) { if (/too few/.test(e.message)) break; }
  }
  // Some NSE indices only have monthly history on Yahoo -> Grandfather (monthly) view only
  try { return { rows: await fetchSym(sym, 'monthly'), live: true, monthly: true }; } catch (e) { }
  if (old) return { rows: old, live: false };
  return null;
}

// ---------- indicators ----------
function rsiSeries(c, n = 14) { const out = Array(c.length).fill(null); if (c.length <= n) return out; let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const ch = c[i] - c[i - 1]; ch > 0 ? g += ch : l -= ch; } g /= n; l /= n; out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) { const ch = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(ch, 0)) / n; l = (l * (n - 1) + Math.max(-ch, 0)) / n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  return out; }
const wkKey = d => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
const moKey = d => d.slice(0, 7);
// For each day: RSI of the higher timeframe with the current (partial) bar closing at today's close.
function liveHigherRsi(dates, c, keyFn, n = 14) {
  const out = Array(c.length).fill(null), barIdx = Array(c.length);
  let done = [], g = null, l = null, cnt = 0, cur = null;
  const seedOrUpdate = (prev, x) => { const ch = x - prev; cnt++;
    if (cnt <= n) { g = (g || 0) + Math.max(ch, 0); l = (l || 0) + Math.max(-ch, 0); if (cnt === n) { g /= n; l /= n; } }
    else { g = (g * (n - 1) + Math.max(ch, 0)) / n; l = (l * (n - 1) + Math.max(-ch, 0)) / n; } };
  for (let i = 0; i < c.length; i++) {
    const k = keyFn(dates[i]);
    if (cur !== null && k !== cur) { const last = c[i - 1]; if (done.length) seedOrUpdate(done[done.length - 1], last); done.push(last); }
    cur = k; barIdx[i] = done.length;
    if (cnt >= n && done.length) { const ch = c[i] - done[done.length - 1];
      const gg = (g * (n - 1) + Math.max(ch, 0)) / n, ll = (l * (n - 1) + Math.max(-ch, 0)) / n; out[i] = ll === 0 ? 100 : 100 - 100 / (1 + gg / ll); }
  }
  return { out, barIdx };
}
function bars(dates, c, keyFn) { const b = []; let cur = null; dates.forEach((d, i) => { const k = keyFn(d); if (k !== cur) { b.push({ k, c: c[i] }); cur = k; } else b[b.length - 1].c = c[i]; }); return b; }
function bb(closes, n = 20, k = 2) { if (closes.length < n) return null; const w = closes.slice(-n), m = w.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); return { m, u: m + k * sd, l: m - k * sd }; }
function bbInfo(closes) { const b = bb(closes); if (!b) return null; const c = closes[closes.length - 1], pb = (c - b.l) / (b.u - b.l), bw = (b.u - b.l) / b.m;
  const hist = []; for (let i = Math.max(20, closes.length - 120); i <= closes.length; i++) { const x = bb(closes.slice(0, i)); if (x) hist.push((x.u - x.l) / x.m); }
  const rank = hist.filter(v => v <= bw).length / hist.length;
  const pos = pb > 1 ? 'Above upper band' : pb >= 0.8 ? 'Near upper band' : pb < 0 ? 'Below lower band' : pb <= 0.2 ? 'Near lower band' : pb >= 0.5 ? 'Upper half' : 'Lower half';
  return { pb: +pb.toFixed(3), bw: +bw.toFixed(4), squeeze: rank <= 0.1, pos, u: b.u, m: b.m, l: b.l }; }
// Zone per user's rules with a "recent cross" look-back (k bars)
function zone(series, k) { const v = series.filter(x => x != null); if (!v.length) return null; const r = v[v.length - 1], recent = v.slice(-k - 1, -1);
  if (r >= 60) return { code: 'bull', label: recent.some(x => x < 60) ? 'Crossed above 60' : 'Above 60 · outperforming' };
  if (r >= 40) { if (recent.some(x => x >= 60)) return { code: 'rev', label: 'Broke 60 · reversal' };
    if (r <= NEAR_HI) return { code: 'sup', label: 'At 40 · support' }; if (recent.some(x => x < 40)) return { code: 'reclaim', label: 'Back above 40' }; return { code: 'range', label: 'Range 40–60' }; }
  if (r >= NEAR_LO) return { code: recent.some(x => x >= 40) ? 'brk' : 'sup', label: recent.some(x => x >= 40) ? 'Broke 40 · testing support' : 'At 40 · support' };
  return { code: 'bear', label: recent.some(x => x >= 40) ? 'Broke 40 · bearish' : 'Below 40 · bearish' }; }

function highs(dates, c, h) { const N = c.length, last = dates[N - 1], ago = y => { const t = new Date(last); t.setUTCFullYear(t.getUTCFullYear() - y); return t.toISOString().slice(0, 10); };
  const maxSince = from => { let v = -1, at = null; for (let i = 0; i < N; i++) if (dates[i] >= from && h[i] >= v) { v = h[i]; at = dates[i]; } return { v, at }; };
  const ath = maxSince('0000'), h52 = maxSince(ago(1)), close = c[N - 1], recent = dates[Math.max(0, N - 5)];
  const years = (new Date(last) - new Date(dates[0])) / 3.156e10;
  let multi = null; for (const y of [10, 5, 3, 2]) { if (years < y + 0.5) continue; const m = maxSince(ago(y)); if (close >= m.v * 0.95 && m.v < ath.v) { multi = y; break; } }
  const code = ath.at >= recent ? 'ath' : close >= ath.v * 0.95 ? 'nearAth' : h52.at >= recent ? 'new52' : multi ? 'multi' : close >= h52.v * 0.95 ? 'near52' : 'none';
  const label = { ath: 'ATH this week', nearAth: 'Near ATH (≤5%)', new52: '52W high this week', multi: 'Near ' + multi + '-year high', near52: 'Near 52W high', none: '' }[code];
  return { h52: h52.v, h52d: h52.at, d52: close / h52.v - 1, ath: ath.v, athd: ath.at, dAth: close / ath.v - 1, since: dates[0].slice(0, 4), code, label }; }
const isAdv = (d, w, m) => d >= 60 && w >= 60 && m >= 60;
const isGfs = (d, w, m) => w >= 60 && m >= 60 && d >= NEAR_LO && d <= NEAR_HI;

function analyseMonthly(meta, rows) {
  const dates = rows.map(r => r[0]), c = rows.map(r => r[1]), mb = bars(dates, c, moKey), mc = mb.map(b => b.c), ms = rsiSeries(mc), N = mc.length;
  const m = ms[N - 1], ret = k => N > k ? mc[N - 1] / mc[N - 1 - k] - 1 : null;
  return { ...meta, hi: highs(dates, c, rows.map(r => r[2] || r[1])), monthlyOnly: true, date: dates[dates.length - 1], close: c[c.length - 1], chg1d: null, r1w: null, r1m: ret(1), r3m: ret(3), r1y: ret(12),
    rsi: { d: null, w: null, m: m && +m.toFixed(1) }, zone: { d: null, w: null, m: zone(ms, 2) }, bb: { d: null, w: null, m: bbInfo(mc) },
    adv: false, gfs: false, advDays: 0, gfsDays: 0, above: m >= 60 ? 1 : 0, below: m < 40 ? 1 : 0, signal: m >= 60 ? 'gonly' : m < 40 ? 'bear' : 'none',
    score: (m || 0) / 100 * 2, hist: null,
    mhist: mb.slice(-60).map((b, i, arr) => { const j = N - arr.length + i, x = j >= 19 ? bb(mc.slice(j - 19, j + 1)) : null; return [b.k, +b.c.toPrecision(6), x && +x.u.toPrecision(6), x && +x.m.toPrecision(6), x && +x.l.toPrecision(6), ms[j] == null ? null : +ms[j].toFixed(1)]; }) };
}
function analyse(meta, rows) {
  const dates = rows.map(r => r[0]), c = rows.map(r => r[1]), hh = rows.map(r => r[2] || r[1]), N = c.length;
  const rd = rsiSeries(c), W = liveHigherRsi(dates, c, wkKey), M = liveHigherRsi(dates, c, moKey);
  const wb = bars(dates, c, wkKey), mb = bars(dates, c, moKey);
  const wSeries = rsiSeries(wb.map(b => b.c)), mSeries = rsiSeries(mb.map(b => b.c));
  const ret = k => N > k ? c[N - 1] / c[N - 1 - k] - 1 : null;
  const d = rd[N - 1], w = W.out[N - 1], m = M.out[N - 1];
  // how long has the current Advanced GFS / GFS state been running
  const runLen = f => { let k = 0; for (let i = N - 1; i >= 0 && rd[i] != null && W.out[i] != null && M.out[i] != null && f(rd[i], W.out[i], M.out[i]); i--) k++; return k; };
  const adv = d != null && w != null && m != null && isAdv(d, w, m), gfs = d != null && w != null && m != null && isGfs(d, w, m);
  const above = [d, w, m].filter(x => x >= 60).length, below = [d, w, m].filter(x => x != null && x < 40).length;
  let signal = adv ? 'adv' : gfs ? 'gfs' : (w >= 60 && m >= 60) ? 'wm' : below >= 2 ? 'bear' : (m >= 60 && w < 60 && w >= 40) ? 'rev' : 'none';
  // history for charts (last 250 sessions)
  const H = 269, s0 = Math.max(0, N - H), hist = [], r0 = v => v == null ? null : Math.round(v);
  for (let i = s0; i < N; i++) hist.push([dates[i].slice(2).replace(/-/g, ''), +c[i].toPrecision(6), r0(rd[i]), r0(W.out[i]), r0(M.out[i])]);
  return { ...meta, hi: highs(dates, c, hh), date: dates[N - 1], close: c[N - 1], chg1d: ret(1), r1w: ret(5), r1m: ret(21), r3m: ret(63), r1y: ret(252),
    rsi: { d: d && +d.toFixed(1), w: w && +w.toFixed(1), m: m && +m.toFixed(1) },
    zone: { d: zone(rd, 5), w: zone(wSeries, 3), m: zone(mSeries, 2) },
    bb: { d: bbInfo(c), w: bbInfo(wb.map(b => b.c)), m: bbInfo(mb.map(b => b.c)) },
    adv, gfs, advDays: adv ? runLen(isAdv) : 0, gfsDays: gfs ? runLen(isGfs) : 0, above, below, signal,
    score: (d || 0) / 100 + (w || 0) / 100 * 1.5 + (m || 0) / 100 * 2, hist,
    _bt: { dates, c, rd, w: W.out, m: M.out } };
}

// ---------- backtest: fresh entries into each state, forward returns vs all-days baseline ----------
function backtest(list, from = '2005-01-01') {
  const H = [10, 20, 60], acc = {};
  const add = (key, fw) => { const a = acc[key] || (acc[key] = { n: 0, s: H.map(() => 0), w: H.map(() => 0), k: H.map(() => 0), mae: 0 }); a.n++;
    H.forEach((h, j) => { if (fw[j] != null) { a.s[j] += fw[j]; a.w[j] += fw[j] > 0; a.k[j]++; } }); a.mae += fw.mae; };
  const recent = [];
  list.forEach(x => { const { dates, c, rd, w, m } = x._bt, keys = [x.grp].concat(x.cap ? ['cap:' + x.cap] : []); let prevA = false, prevG = false, lastG = -999, lastA = -999;
    for (let i = 1; i < c.length; i++) { if (rd[i] == null || w[i] == null || m[i] == null) continue;
      const A = isAdv(rd[i], w[i], m[i]), G = isGfs(rd[i], w[i], m[i]);
      const fw = H.map(h => i + h < c.length ? c[i + h] / c[i] - 1 : null); let lo = c[i]; for (let j = i + 1; j <= Math.min(i + 20, c.length - 1); j++) lo = Math.min(lo, c[j]); fw.mae = lo / c[i] - 1;
      if (dates[i] >= from) {
        keys.forEach(g => add(g + '|base', fw));
        if (A && !prevA && i - lastA > 10) { keys.forEach(g => add(g + '|adv', fw)); lastA = i; if (i >= c.length - 260) recent.push({ name: x.name, grp: x.cap ? x.cap + ' cap' : x.grp, d: dates[i], s: 'Advanced GFS', f20: fw[1] }); }
        if (G && !prevG && i - lastG > 10) { keys.forEach(g => add(g + '|gfs', fw)); lastG = i; if (i >= c.length - 260) recent.push({ name: x.name, grp: x.cap ? x.cap + ' cap' : x.grp, d: dates[i], s: 'GFS', f20: fw[1] }); }
      }
      prevA = A; prevG = G; } });
  const out = {}; Object.entries(acc).forEach(([k, a]) => { out[k] = { n: a.n, avg: a.s.map((s, j) => a.k[j] ? s / a.k[j] : null), win: a.w.map((s, j) => a.k[j] ? s / a.k[j] : null), mae: a.mae / a.n }; });
  return { horizons: H, from, stats: out, recent: recent.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 40) };
}

// ---------- universe: all liquid NSE stocks (EQ series) + NSE industry + market caps ----------
async function csvCached(url, name, test) { const f = path.join(__dirname, 'data', name); let csv = null;
  try { const r = await httpGet(url); if (test.test(r.body)) { csv = r.body; fs.writeFileSync(f, csv); } } catch (e) { }
  if (!csv && fs.existsSync(f)) csv = fs.readFileSync(f, 'utf8'); return csv; }
const parseCsv = csv => !csv ? [] : csv.trim().split(/\r?\n/).slice(1).map(l => (l.match(/("[^"]*"|[^,]+)/g) || []).map(s => s.replace(/"/g, '').trim()));
const tidy = n => n.replace(/\s+(Ltd\.?|Limited)$/i, '').replace(/\.$/, '');
async function universe() {
  const eq = parseCsv(await csvCached('https://archives.nseindia.com/content/equities/EQUITY_L.csv', 'EQUITY_L.csv', /^SYMBOL/)).filter(p => /^(EQ|BE|BZ)$/.test(p[2])).map(p => ({ sym: p[0] + '.NS', name: tidy(p[1]), ...(p[2] !== 'EQ' ? { series: p[2] } : {}) }));
  const ind = {}, idx = {};
  for (const [u, n, key] of [['ind_nifty500list.csv', 'nifty500.csv', 'n500'], ['ind_niftytotalmarket_list.csv', 'niftytotalmarket.csv', 'tm'], ['ind_niftymicrocap250_list.csv', 'niftymicrocap250.csv', 'micro']]) {
    parseCsv(await csvCached('https://www.niftyindices.com/IndexConstituent/' + u, n, /^Company Name/)).forEach(p => { const s = p[2] + '.NS'; ind[s] = ind[s] || p[1]; (idx[s] = idx[s] || []).push(key); }); }
  return { eq, ind, idx };
}
async function quotes(syms) { const f = path.join(__dirname, 'data', 'quotes.json'), out = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  try { const a = await httpGet('https://fc.yahoo.com'); const cookie = a.cookies.join('; ');
    const crumb = (await httpGet('https://query1.finance.yahoo.com/v1/test/getcrumb', { Cookie: cookie })).body.trim(); if (!crumb || crumb.length > 20) throw new Error('no crumb');
    for (let i = 0; i < syms.length; i += 100) {
      const r = await httpGet('https://query1.finance.yahoo.com/v7/finance/quote?fields=marketCap,regularMarketPrice,averageDailyVolume3Month,averageDailyVolume10Day&crumb=' + encodeURIComponent(crumb) + '&symbols=' + syms.slice(i, i + 100).map(encodeURIComponent).join(','), { Cookie: cookie });
      try { (JSON.parse(r.body).quoteResponse.result || []).forEach(q => { out[q.symbol] = { mc: q.marketCap || null, px: q.regularMarketPrice || null, v3: q.averageDailyVolume3Month || null, v10: q.averageDailyVolume10Day || null }; }); } catch (e) { } }
    fs.writeFileSync(f, JSON.stringify(out));
  } catch (e) { console.warn('  quote fetch failed (' + e.message + '), using cached values'); }
  return out; }

// equal-weight theme index from member closes (daily rebalanced; members join when they list)
function themeIndex(memberRows) { const maps = memberRows.map(r => new Map(r.map(x => [x[0], x[1]])));
  const dates = [...new Set(memberRows.flatMap(r => r.map(x => x[0])))].sort(), need = Math.min(3, maps.length); let lvl = 100, prev = null; const out = [];
  for (const d of dates) { if (!prev) { if (maps.filter(m => m.has(d)).length < need) continue; }  // start once enough members trade
    else { let s = 0, n = 0; maps.forEach(m => { const a = m.get(prev), b = m.get(d); if (a && b) { s += b / a - 1; n++; } }); if (n) lvl *= 1 + s / n; }
    out.push([d, +lvl.toPrecision(7), +lvl.toPrecision(7)]); prev = d; }
  return out; }

(async () => {
  const t0 = Date.now();
  const U = await universe(), themeSyms = new Set(Object.values(THEMES).flat().map(s => s.replace(/\.NS$/, '') + '.NS'));
  const Q = await quotes(U.eq.map(s => s.sym));
  // cap class: AMFI method = rank by market cap across all listed companies (1-100 Large, 101-250 Mid, rest Small)
  U.eq.filter(s => Q[s.sym] && Q[s.sym].mc).sort((a, b) => Q[b.sym].mc - Q[a.sym].mc).forEach((s, k) => { s.mcap = Math.round(Q[s.sym].mc / 1e7); s.capRank = k + 1; s.cap = k < 100 ? 'Large' : k < 250 ? 'Mid' : 'Small'; });
  U.eq.forEach(s => { const q = Q[s.sym]; s.turnover = q && q.px && q.v3 ? Math.round(q.px * q.v3 / 1e5) / 100 : null; s.industry = U.ind[s.sym] || 'Other'; s.idx = U.idx[s.sym] || []; });
  const liquid = s => (s.turnover >= MIN_TURNOVER && s.mcap >= MIN_MCAP) || s.idx.includes('n500') || themeSyms.has(s.sym) || PF_SYMS.has(s.sym);
  const stockList = U.eq.filter(liquid);
  console.log(`  NSE universe: ${U.eq.length} EQ stocks -> ${stockList.length} liquid (avg turnover >= ₹${MIN_TURNOVER} Cr/day & mcap >= ₹${MIN_MCAP} Cr, plus NIFTY 500 and theme members): ` + ['Large', 'Mid', 'Small'].map(c => stockList.filter(s => s.cap === c).length + ' ' + c).join(', '));
  const groups = [['world', CFG.world.map(([s, n, r]) => ({ sym: s, name: n, region: r }))], ['india', CFG.india.map(([s, n]) => ({ sym: s, name: n }))],
    ['sectors', CFG.sectors.map(([s, n]) => ({ sym: s, name: n }))], ['stocks', stockList]];
  const jobs = groups.flatMap(([g, l]) => l.map(x => ({ ...x, grp: g })));
  const res = new Array(jobs.length), keepRows = {}; let next = 0, done = 0, stale = [], unavailable = [];
  await Promise.all(Array.from({ length: 10 }, async () => { while (next < jobs.length) { const i = next++, j = jobs[i]; const r = await load(j.sym);
    if (r) { if (!r.live) stale.push(j.name); let rows = r.monthly ? r.rows : clean(r.rows);
      if (j.grp === 'stocks' && !r.monthly) { const b = cutBreaks(rows); rows = b.rows; if (b.fixed.length) j.fixed = b.fixed; if (b.cut) j.cut = b.cut; }
      // reject series with holes (Yahoo sometimes has years missing): no gap > 16 days (daily; covers Chinese holidays) / 45 days (monthly) in the last 2 years
      const lim = r.monthly ? 45 : 16, k0 = rows.findIndex(x => x[0] >= daysAgo(730)), tail = k0 < 0 ? [] : rows.slice(Math.max(0, k0 - 1));
      const gap = tail.some((x, k) => k && (new Date(x[0]) - new Date(tail[k - 1][0])) / 864e5 > lim);
      const tooOld = tail.length < 2 || tail[tail.length - 1][0] < daysAgo(10);
      if (j.grp === 'stocks' && rows.length < 30) unavailable.push(j.name);
      else if (gap || tooOld) unavailable.push(j.name);
      else { res[i] = r.monthly ? analyseMonthly(j, rows) : analyse(j, rows); if (themeSyms.has(j.sym)) keepRows[j.sym] = rows; } }
    else unavailable.push(j.name); if (++done % 200 === 0) console.log('  ' + done + '/' + jobs.length + ' · ' + (NET.bytes / 1048576).toFixed(1) + ' MB'); } }));
  // themes -> equal-weight index per theme, analysed like an index
  for (const [name, list] of Object.entries(THEMES)) { const mem = [...new Set(list.map(s => s.replace(/\.NS$/, '') + '.NS'))].filter(s => keepRows[s]);
    if (mem.length < 3) { console.warn('  theme ' + name + ': only ' + mem.length + ' members with data, skipped'); continue; }
    const rows = themeIndex(mem.map(s => keepRows[s])); if (rows.length < 60) continue;
    res.push(analyse({ sym: 'THEME:' + name, name, grp: 'themes', members: mem }, rows)); }
  const ok = res.filter(Boolean);
  const bt = backtest(ok.filter(x => x._bt));
  const hist = {}; ok.forEach(x => { if (x.hist) hist[x.sym] = x.hist; delete x.hist; });
  const out = { generated: new Date().toISOString(), near40: [NEAR_LO, NEAR_HI], liquidity: { minTurnoverCr: MIN_TURNOVER, minMcapCr: MIN_MCAP, nseEq: U.eq.length },
    net: { mb: +(NET.bytes / 1048576).toFixed(1), requests: NET.requests, full: NET.full, recent: NET.recent, seconds: Math.round((Date.now() - t0) / 1000) },
    stale, unavailable, backtest: bt, items: ok.map(({ _bt, ...x }) => x) };
  fs.writeFileSync(path.join(__dirname, 'topdown.json'), JSON.stringify(out));
  fs.writeFileSync(path.join(__dirname, 'topdown_hist.json'), JSON.stringify(hist));
  const cnt = g => ok.filter(x => x.grp === g); const s = g => `${g}: ${cnt(g).length} (AdvGFS ${cnt(g).filter(x => x.adv).length}, GFS ${cnt(g).filter(x => x.gfs).length})`;
  console.log('topdown.json written ·', ['world', 'india', 'sectors', 'themes', 'stocks'].map(s).join(' · '));
  console.log(`  data downloaded: ${out.net.mb} MB in ${out.net.requests} requests (${NET.full} full histories, ${NET.recent} incremental) · ${out.net.seconds}s`);
})().catch(e => { console.error('TOPDOWN FAILED:', e.message); process.exit(1); });
