// Tests the "7 fixed turn dates" framework + RSI range-shift + correction classes + month/year seasonality.
// Input: data/nifty_extended.csv  Output: framework.json
const fs = require('fs'), path = require('path');
const rows = fs.readFileSync(path.join(__dirname, 'data/nifty_extended.csv'), 'utf8').trim().split('\n').slice(1).map(l => {
  const [d, o, h, lo, c, p] = l.split(','); return { d, t: Date.parse(d + 'T00:00:00Z'), o: +o, h: +h, l: +lo, c: +c, proxy: +p };
});
const N = rows.length, DAY = 864e5, out = { generated: new Date().toISOString(), lastDate: rows[N - 1].d, lastClose: rows[N - 1].c };
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const idxOnAfter = t => { let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; rows[m].t < t ? lo = m + 1 : hi = m; } return lo; };
const r4 = x => x == null || isNaN(x) ? null : +x.toFixed(4);

// ---------- RSI (Wilder) ----------
function rsi(cl, n = 14) {
  const o = Array(cl.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < cl.length; i++) {
    const d = cl[i] - cl[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; o[i] = 100 - 100 / (1 + g / (l || 1e-9)); } }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; o[i] = 100 - 100 / (1 + g / (l || 1e-9)); }
  } return o;
}
const dRSI = rsi(rows.map(r => r.c));
// weekly & monthly bars (index of last day in period)
function periodEnds(key) { const e = []; for (let i = 0; i < N; i++) if (i === N - 1 || key(rows[i + 1]) !== key(rows[i])) e.push(i); return e; }
const wkKey = r => Math.floor((r.t / DAY + 3) / 7); // weeks starting Monday
const moKey = r => r.d.slice(0, 7);
const wEnd = periodEnds(wkKey), mEnd = periodEnds(moKey);
const wRSIv = rsi(wEnd.map(i => rows[i].c)), mRSIv = rsi(mEnd.map(i => rows[i].c));
// map each day to latest COMPLETED weekly/monthly RSI (no look-ahead) and to "live" RSI
const wRSIday = Array(N).fill(null), mRSIday = Array(N).fill(null);
{ let w = -1, m = -1; for (let i = 0; i < N; i++) { while (w + 1 < wEnd.length && wEnd[w + 1] < i) w++; while (m + 1 < mEnd.length && mEnd[m + 1] < i) m++; wRSIday[i] = w >= 0 ? wRSIv[w] : null; mRSIday[i] = m >= 0 ? mRSIv[m] : null; } }

// ---------- pivots ----------
function zigzag(th) { const piv = []; let dir = 0, hiI = 0, loI = 0;
  for (let i = 1; i < N; i++) { const c = rows[i].c; if (c > rows[hiI].c) hiI = i; if (c < rows[loI].c) loI = i;
    if (dir >= 0 && c < rows[hiI].c * (1 - th)) { piv.push({ i: hiI, type: 'H' }); dir = -1; loI = i; }
    else if (dir <= 0 && c > rows[loI].c * (1 + th)) { piv.push({ i: loI, type: 'L' }); dir = 1; hiI = i; } }
  return piv.map(p => ({ ...p, d: rows[p.i].d, px: rows[p.i].c })); }
const piv5 = zigzag(0.05), piv10 = zigzag(0.10);
const pivAt = new Int8Array(N); piv5.forEach(p => pivAt[p.i] = p.type === 'H' ? 1 : -1);

// ---------- 7 fixed dates ----------
const DATES = [['Jan 21', 0, 21, 'Anniversary'], ['Mar 21', 2, 21, 'Equinox'], ['May 17', 4, 17, 'Anniversary'], ['Jun 21', 5, 21, 'Solstice'], ['Sep 21', 8, 21, 'Equinox'], ['Oct 28', 9, 28, 'Anniversary'], ['Dec 21', 11, 21, 'Solstice']];
const Y0 = 2000, H = 20, TOL = 5;
function evStats(i) { // stats for an event at trading index i
  if (i < 20 || i + H >= N) return null;
  const c = rows[i].c; let mx = -1e9, mn = 1e9; for (let k = 1; k <= H; k++) { mx = Math.max(mx, rows[i + k].h); mn = Math.min(mn, rows[i + k].l); }
  let pv = 0, pvType = ''; for (let k = -TOL; k <= TOL; k++) if (pivAt[i + k]) { pv = 1; pvType = pivAt[i + k] > 0 ? 'Top' : 'Bottom'; break; }
  const prior = Math.log(c / rows[i - 20].c), fwd = Math.log(rows[i + H].c / c), fwd10 = Math.log(rows[i + 10].c / c);
  return { pv, pvType, fwd, fwd10, prior, absMove: Math.max(mx / c - 1, 1 - mn / c), range: (mx - mn) / c, rsi: dRSI[i], wrsi: wRSIday[i] };
}
// weekly RSI range-shift state (Bull after >60, Bear after <40)
const wState = Array(N).fill(0); { let s = 0; for (let i = 0; i < N; i++) { const v = wRSIday[i]; if (v != null) { if (v > 60) s = 1; else if (v < 40) s = -1; } wState[i] = s; } }
const rules = {
  'Reversal of prior 20d trend': (i, e) => -Math.sign(e.prior),
  'RSI contrarian (>=60 short, <=40 long)': (i, e) => e.rsi >= 60 ? -1 : e.rsi <= 40 ? 1 : 0,
  'RSI range-shift trend (weekly state)': (i, e) => wState[i],
  'Always long (base)': () => 1,
};
const evIdx = []; // all events 2000..last
for (let y = Y0; y <= 2027; y++) DATES.forEach(([name, m, d, kind]) => { const t = Date.UTC(y, m, d); if (t > rows[N - 1].t) return; const i = idxOnAfter(t); evIdx.push({ y, name, kind, i, date: rows[i]?.d }); });
function summarize(idxs) { const ss = idxs.map(evStats).filter(Boolean); const o = { n: ss.length,
  pivotHit: mean(ss.map(s => s.pv)), absMove: mean(ss.map(s => s.absMove)), range: mean(ss.map(s => s.range)), fwd: mean(ss.map(s => s.fwd)), up: mean(ss.map(s => s.fwd > 0 ? 1 : 0)) };
  o.rules = {}; for (const [k, f] of Object.entries(rules)) { const pnl = []; idxs.forEach(i => { const e = evStats(i); if (!e) return; const s = f(i, e); if (s) pnl.push(s * e.fwd); }); o.rules[k] = { trades: pnl.length, avg: mean(pnl), win: mean(pnl.map(x => x > 0 ? 1 : 0)) }; }
  return o; }
const startI = idxOnAfter(Date.UTC(Y0, 0, 1));
function randomBaseline(n, sims = 1500) { // distribution of summary stats for n random trading days
  const acc = { pivotHit: [], absMove: [], fwd: [], up: [], rules: Object.fromEntries(Object.keys(rules).map(k => [k, []])) };
  for (let s = 0; s < sims; s++) { const idx = Array.from({ length: n }, () => startI + 20 + Math.floor(rnd() * (N - startI - 20 - H - 1))); const z = summarize(idx);
    acc.pivotHit.push(z.pivotHit); acc.absMove.push(z.absMove); acc.fwd.push(z.fwd); acc.up.push(z.up); for (const k in rules) acc.rules[k].push(z.rules[k].avg); }
  return acc; }
const pval = (dist, real) => mean(dist.map(x => x >= real ? 1 : 0)); // one-sided: random >= real
const allEv = summarize(evIdx.map(e => e.i)); const base = randomBaseline(allEv.n);
out.sevenDates = { all: { ...allEv, base: { pivotHit: mean(base.pivotHit), absMove: mean(base.absMove), fwd: mean(base.fwd), up: mean(base.up) },
  p: { pivotHit: pval(base.pivotHit, allEv.pivotHit), absMove: pval(base.absMove, allEv.absMove) },
  ruleP: Object.fromEntries(Object.keys(rules).map(k => [k, { base: mean(base.rules[k]), p: pval(base.rules[k], allEv.rules[k].avg) }])) } };
out.sevenDates.byDate = DATES.map(([name, , , kind]) => { const ids = evIdx.filter(e => e.name === name).map(e => e.i); const s = summarize(ids); const b = randomBaseline(s.n, 1000);
  const ss = ids.map(evStats).filter(Boolean);
  return { name, kind, ...s, pTurn: pval(b.pivotHit, s.pivotHit), pMove: pval(b.absMove, s.absMove), pUp: pval(b.fwd, s.fwd), pDown: mean(b.fwd.map(x => x <= s.fwd ? 1 : 0)),
    tops: ss.filter(x => x.pv && x.pvType === 'Top').length, bottoms: ss.filter(x => x.pv && x.pvType === 'Bottom').length,
    recent: evIdx.filter(e => e.name === name && e.y >= 2015).map(e => { const x = evStats(e.i); return x && { y: e.y, fwd: r4(x.fwd), pv: x.pv ? x.pvType : '' }; }).filter(Boolean) };
});
// Train/test split for direction of each date (2000-2014 train, 2015+ test)
out.sevenDates.oos = DATES.map(([name]) => { const tr = [], te = []; evIdx.filter(e => e.name === name).forEach(e => { const x = evStats(e.i); if (!x) return; (e.y < 2015 ? tr : te).push(x.fwd); });
  const dir = Math.sign(mean(tr)); return { name, trainAvg: mean(tr), trainUp: mean(tr.map(x => x > 0 ? 1 : 0)), testAvg: mean(te), testUp: mean(te.map(x => x > 0 ? 1 : 0)), dirHolds: Math.sign(mean(te)) === dir, n: [tr.length, te.length] }; });

// ---------- Hindsight-table replication (like the slides, 2020-2026) ----------
function hindsight(i) { // nearest pivot within ±10 sessions, move to next pivot
  let best = null; for (let k = 0; k <= 10; k++) for (const j of [i - k, i + k]) if (j >= 0 && j < N && pivAt[j] && !best) best = j;
  if (best == null) return null; const pi = piv5.findIndex(p => p.i === best); const nx = piv5[pi + 1];
  const endI = nx ? nx.i : N - 1; return { pivot: rows[best].d, type: pivAt[best] > 0 ? 'Top' : 'Bottom', view: pivAt[best] > 0 ? 'SHORT' : 'LONG', move: rows[endI].c / rows[best].c - 1, sessions: endI - best, ongoing: !nx };
}
out.yearTables = {}; for (let y = 2000; y <= 2026; y++) out.yearTables[y] = evIdx.filter(e => e.y === y).map(e => { const h = hindsight(e.i); const s = evStats(e.i); return { date: e.name, kind: e.kind, tradeDate: e.date, fwd20: s ? r4(s.fwd) : null, ...(h ? { ...h, move: r4(h.move) } : { pivot: null }) }; });
{ const real = evIdx.filter(e => e.y >= 2020).map(e => hindsight(e.i)); const realCov = mean(real.map(h => h ? 1 : 0)), realMove = mean(real.filter(Boolean).map(h => Math.abs(h.move)));
  const cov = [], mv = []; for (let s = 0; s < 500; s++) { const fake = real.map(() => hindsight(idxOnAfter(Date.UTC(2020, 0, 1)) + Math.floor(rnd() * (N - idxOnAfter(Date.UTC(2020, 0, 1)) - 1))));
    cov.push(mean(fake.map(h => h ? 1 : 0))); mv.push(mean(fake.filter(Boolean).map(h => Math.abs(h.move)))); }
  out.hindsightCheck = { events: real.length, realCoverage: realCov, randomCoverage: mean(cov), realAvgMove: realMove, randomAvgMove: mean(mv), pCoverage: pval(cov, realCov), pMove: pval(mv, realMove) }; }

// ---------- Month seasonality (2000+) ----------
const monthRet = []; for (let k = 1; k < mEnd.length; k++) { const i = mEnd[k]; if (rows[i].t < Date.UTC(Y0, 0, 1)) continue; if (i === N - 1 && rows[i].d.slice(5, 7) === '12' && +rows[i].d.slice(8) < 28) { /* partial month kept separately */ }
  let hv = 0, lv = 1e12; for (let j = mEnd[k - 1] + 1; j <= i; j++) { hv = Math.max(hv, rows[j].h); lv = Math.min(lv, rows[j].l); }
  monthRet.push({ ym: rows[i].d.slice(0, 7), m: +rows[i].d.slice(5, 7), r: rows[i].c / rows[mEnd[k - 1]].c - 1, range: (hv - lv) / rows[mEnd[k - 1]].c, partial: i === N - 1 }); }
const fullM = monthRet.filter(x => !x.partial);
out.months = Array.from({ length: 12 }, (_, m) => { const a = fullM.filter(x => x.m === m + 1); return { m: m + 1, n: a.length, avg: mean(a.map(x => x.r)), med: median(a.map(x => x.r)), up: mean(a.map(x => x.r > 0 ? 1 : 0)), absAvg: mean(a.map(x => Math.abs(x.r))), range: mean(a.map(x => x.range)), best: Math.max(...a.map(x => x.r)), worst: Math.min(...a.map(x => x.r)) }; });
out.monthGrid = fullM.concat(monthRet.filter(x => x.partial)).map(x => ({ ym: x.ym, r: r4(x.r) }));
// ---------- Years & digits ----------
const yEnd = periodEnds(r => r.d.slice(0, 4)); out.years = [];
for (let k = 1; k < yEnd.length; k++) { const y = +rows[yEnd[k]].d.slice(0, 4); let hv = 0, lv = 1e12; for (let j = yEnd[k - 1] + 1; j <= yEnd[k]; j++) { hv = Math.max(hv, rows[j].c); lv = Math.min(lv, rows[j].c); }
  out.years.push({ y, r: r4(rows[yEnd[k]].c / rows[yEnd[k - 1]].c - 1), maxDD: r4(lv / rows[yEnd[k - 1]].c - 1), partial: yEnd[k] === N - 1, proxy: rows[yEnd[k]].proxy }); }
out.yearDigits = Array.from({ length: 10 }, (_, d) => { const a = out.years.filter(y => y.y % 10 === d && !y.partial); return { digit: d, years: a.map(x => x.y), avg: mean(a.map(x => x.r)), rets: a.map(x => x.r) }; });

// ---------- RSI regime strategies ----------
const ret = rows.map((r, i) => i ? r.c / rows[i - 1].c - 1 : 0);
function perf(pos, a, b) { let eq = 1, pk = 1, dd = 0, ex = 0; const dr = []; for (let i = a + 1; i < b; i++) { const p = pos(i - 1); ex += p; const x = p * ret[i]; dr.push(x); eq *= 1 + x; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1); }
  const yrs = (rows[b - 1].t - rows[a].t) / (365.25 * DAY); return { CAGR: r4(eq ** (1 / yrs) - 1), maxDD: r4(dd), sharpe: +(mean(dr) / sd(dr) * Math.sqrt(252)).toFixed(2), exposure: r4(ex / (b - a - 1)) }; }
const mState = Array(N).fill(0); for (let i = 0; i < N; i++) mState[i] = mRSIday[i] != null && mRSIday[i] >= 60 ? 1 : 0;
const strat = { 'Buy & Hold': () => 1, 'Weekly RSI range-shift (long in Bull state)': i => wState[i] === 1 ? 1 : 0, 'Monthly RSI >= 60 (slide rule)': i => mState[i], 'Weekly Bull OR Monthly>=60': i => (wState[i] === 1 || mState[i]) ? 1 : 0 };
const s2015 = idxOnAfter(Date.UTC(2015, 0, 1));
out.rsiStrategies = Object.fromEntries(Object.entries(strat).map(([k, f]) => [k, { full: perf(f, startI, N), y2000_14: perf(f, startI, s2015), y2015_26: perf(f, s2015, N) }]));
// Monthly RSI>60 phases (like slide)
out.mRsiPhases = []; { let st = null; for (let k = 14; k < mEnd.length; k++) { const v = mRSIv[k], i = mEnd[k]; if (v >= 60 && st == null) st = k; if ((v < 60 || k === mEnd.length - 1) && st != null) { const s = mEnd[st];
  if (k - st >= 3) { let mx = 0; for (let q = st; q <= k; q++) mx = Math.max(mx, mRSIv[q]); out.mRsiPhases.push({ start: rows[s].d, end: rows[i].d, startClose: Math.round(rows[s].c), endClose: Math.round(rows[i].c), ret: r4(rows[i].c / rows[s].c - 1), months: k - st, maxRSI: +mx.toFixed(1), ongoing: v >= 60 }); }
  st = null; } } }

// ---------- Correction classifier (10% swings) ----------
const mIdxOf = i => { let lo = 0, hi = mEnd.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; mEnd[m] < i ? lo = m + 1 : hi = m; } return lo; };
out.corrections = []; for (let k = 0; k < piv10.length; k++) { const p = piv10[k]; if (p.type !== 'H') continue; const lowP = piv10[k + 1]; const ongoing = !lowP; const li = lowP ? lowP.i : (() => { let b = p.i; for (let j = p.i; j < N; j++) if (rows[j].c < rows[b].c) b = j; return b; })();
  if (rows[p.i].t < Date.UTC(1999, 0, 1)) continue; const fall = 1 - rows[li].c / rows[p.i].c; if (fall < 0.1) continue;
  const mh = mIdxOf(p.i), ml = mIdxOf(li); let lowR = 100, hiR = 0; for (let q = Math.max(0, mh - 3); q <= ml; q++) { if (mRSIv[q] != null) { if (q <= mh) hiR = Math.max(hiR, mRSIv[q]); if (q >= mh) lowR = Math.min(lowR, mRSIv[q]); } }
  const cls = lowR >= 50 ? 'Retracement' : lowR >= 40 ? 'Reversal (bear)' : 'Recession / crash';
  const f = n => li + n < N ? r4(rows[li + n].c / rows[li].c - 1) : null; const recI = (() => { for (let j = li; j < N; j++) if (rows[j].c >= rows[p.i].c) return j; return null; })();
  out.corrections.push({ high: rows[p.i].d, low: rows[li].d, hi: Math.round(rows[p.i].c), lo: Math.round(rows[li].c), fall: r4(fall), sessions: li - p.i, mRsiHigh: +hiR.toFixed(1), mRsiLow: +lowR.toFixed(1), cls, fwd6m: f(126), fwd12m: f(252), recoverSessions: recI ? recI - li : null, proxy: rows[p.i].proxy }); }
out.correctionClassStats = ['Retracement', 'Reversal (bear)', 'Recession / crash'].map(c => { const a = out.corrections.filter(x => x.cls === c); return { cls: c, n: a.length, avgFall: mean(a.map(x => x.fall)), avgSessions: mean(a.map(x => x.sessions)), avg12m: mean(a.filter(x => x.fwd12m != null).map(x => x.fwd12m)), up12m: mean(a.filter(x => x.fwd12m != null).map(x => x.fwd12m > 0 ? 1 : 0)) }; });

// ---------- Current state ----------
const L = N - 1; const sma = n => mean(rows.slice(L - n + 1).map(r => r.c));
const liveW = rsi([...wEnd.map(i => rows[i].c)]).at(-1), liveM = mRSIv.at(-1);
const prevYearEnd = yEnd[yEnd.length - 2];
out.current = { date: rows[L].d, close: rows[L].c, chg1d: rows[L].c / rows[L - 1].c - 1, ytd: rows[L].c / rows[prevYearEnd].c - 1, dRSI: dRSI[L], wRSI: liveW, mRSI: liveM, wState: wState[L] === 1 ? 'Bull' : wState[L] === -1 ? 'Bear' : 'Neutral',
  sma20: sma(20), sma50: sma(50), sma200: sma(200), ath: Math.max(...rows.map(r => r.c)), athDate: rows.reduce((b, r) => r.c > b.c ? r : b).d,
  lastPivots: piv5.slice(-6).map(p => ({ d: p.d, type: p.type, px: Math.round(p.px) })), mRsiHistory: mEnd.slice(-36).map((i, k) => ({ m: rows[i].d.slice(0, 7), v: +mRSIv[mEnd.length - 36 + k].toFixed(1) })),
  wRsiHistory: wEnd.slice(-104).map((i, k) => ({ d: rows[i].d, v: +wRSIv[wEnd.length - 104 + k].toFixed(1), c: Math.round(rows[i].c) })) };
// Price levels that would put the CURRENT monthly / weekly RSI at a threshold (solve by bisection)
function levelFor(ends, target) { const cl = ends.map(i => rows[i].c); let lo = cl.at(-1) * 0.6, hi = cl.at(-1) * 1.5;
  for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; cl[cl.length - 1] = mid; rsi(cl).at(-1) < target ? lo = mid : hi = mid; } return Math.round((lo + hi) / 2); }
out.current.levels = { mRSI60: levelFor(mEnd, 60), mRSI50: levelFor(mEnd, 50), wRSI60: levelFor(wEnd, 60), wRSI40: levelFor(wEnd, 40) };
out.jan21 = evIdx.filter(e => e.name === 'Jan 21').map(e => { const x = evStats(e.i); return x && { y: e.y, fwd20: r4(x.fwd), pv: x.pv ? x.pvType : '', prior: r4(x.prior) }; }).filter(Boolean);
// next events (2026-12 .. 2027-12)
out.upcoming = []; for (const y of [2026, 2027]) DATES.forEach(([name, m, d, kind]) => { const t = Date.UTC(y, m, d); if (t >= rows[L].t) { const bd = out.sevenDates.byDate.find(b => b.name === name); const o = out.sevenDates.oos.find(b => b.name === name);
  out.upcoming.push({ date: new Date(t).toISOString().slice(0, 10), name, kind, daysAway: Math.round((t - rows[L].t) / DAY), histAvg20: bd.fwd, histUp: bd.up, turnRate: bd.pivotHit, avgMove: bd.absMove, pTurn: bd.pTurn, oosHolds: o.dirHolds }); } });
// chart series: weekly closes since 2000 + 5% pivots since 2018 + daily last 400
out.weekly = wEnd.filter(i => rows[i].t >= Date.UTC(2000, 0, 1)).map(i => [rows[i].d, Math.round(rows[i].c)]);
out.daily = rows.slice(-400).map((r, k) => [r.d, +r.c.toFixed(1), dRSI[N - 400 + k] != null ? +dRSI[N - 400 + k].toFixed(1) : null]);
out.pivots5 = piv5.filter(p => p.d >= '2015-01-01').map(p => ({ d: p.d, type: p.type, px: Math.round(p.px) }));
// ---------- MONTHLY TOTAL MOVEMENT (down% + up% from previous month close) ----------
out.monthMove = []; for (let k = 1; k < mEnd.length; k++) { const a = mEnd[k - 1], b = mEnd[k]; if (rows[b].t < Date.UTC(Y0, 0, 1)) continue;
  const ref = rows[a].c; let hi = 0, lo = 1e12, hiI = a + 1, loI = a + 1; for (let j = a + 1; j <= b; j++) { if (rows[j].h > hi) { hi = rows[j].h; hiI = j; } if (rows[j].l < lo) { lo = rows[j].l; loI = j; } }
  const up = Math.max(0, hi / ref - 1), dn = Math.max(0, 1 - lo / ref);
  out.monthMove.push({ ym: rows[b].d.slice(0, 7), up: r4(up), dn: r4(dn), total: r4(up + dn), net: r4(rows[b].c / ref - 1), first: loI < hiI ? 'down' : 'up', hiD: rows[hiI].d, loD: rows[loI].d, partial: b === N - 1 }); }
out.monthMoveAvg = Array.from({ length: 12 }, (_, m) => { const a = out.monthMove.filter(x => +x.ym.slice(5) === m + 1 && !x.partial);
  return { m: m + 1, up: mean(a.map(x => x.up)), dn: mean(a.map(x => x.dn)), total: mean(a.map(x => x.total)), downFirst: mean(a.map(x => x.first === 'down' ? 1 : 0)), maxTotal: Math.max(...a.map(x => x.total)) }; });

// ---------- CALENDAR-DATE SCANNER (every MM-DD, 2000+) ----------
const s0 = idxOnAfter(Date.UTC(Y0, 0, 1)); const dayRet = i => rows[i].c / rows[i - 1].c - 1;
const baseUp = mean(rows.slice(s0).map((r, k) => dayRet(s0 + k) > 0 ? 1 : 0)); const baseAbs = mean(rows.slice(s0).map((r, k) => Math.abs(dayRet(s0 + k))));
const baseRange = mean(rows.slice(s0).map(r => (r.h - r.l) / r.c));
function binomP(k, n, p) { // two-sided exact binomial
  const pmf = j => { let lc = 0; for (let q = 1; q <= j; q++) lc += Math.log((n - j + q) / q); return Math.exp(lc + j * Math.log(p) + (n - j) * Math.log(1 - p)); };
  const pk = pmf(k); let s = 0; for (let j = 0; j <= n; j++) { const v = pmf(j); if (v <= pk * (1 + 1e-9)) s += v; } return Math.min(1, s); }
const piv5Days = piv5.filter(p => rows[p.i].t >= Date.UTC(Y0, 0, 1)); const lastY = +rows[N - 1].d.slice(0, 4);
const pivExpected = piv5Days.length * 7 / 365.25; // ±3 calendar days window
const cal = [];
for (let m = 0; m < 12; m++) for (let d = 1; d <= 31; d++) {
  const t0 = Date.UTC(2001, m, d); if (new Date(t0).getUTCMonth() !== m) continue; // skip invalid dates (Feb 29 handled below)
  const key = String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const day = [], f5 = [], yrsOut = [];
  for (let y = Y0; y <= lastY; y++) { const t = Date.UTC(y, m, d); if (new Date(t).getUTCDate() !== d) continue; const i = idxOnAfter(t); if (i >= N || i < 1) continue;
    const exact = rows[i].t === t; const r1 = exact ? dayRet(i) : null; const r5 = i + 5 < N ? rows[i + 5].c / rows[i - 1].c - 1 : null; // from prior close through 5 sessions
    if (exact) day.push({ y, r: r1, rg: (rows[i].h - rows[i].l) / rows[i - 1].c }); if (r5 != null) f5.push({ y, r: r5 }); yrsOut.push({ y, r1: r1 == null ? null : r4(r1), r5: r5 == null ? null : r4(r5) }); }
  // pivots within ±3 calendar days of this date in any year
  const pv = piv5Days.filter(p => { const pd = new Date(rows[p.i].t); for (const yy of [pd.getUTCFullYear() - 1, pd.getUTCFullYear(), pd.getUTCFullYear() + 1]) { if (Math.abs(rows[p.i].t - Date.UTC(yy, m, d)) <= 3 * DAY) return true; } return false; });
  const ups = day.filter(x => x.r > 0).length, n = day.length;
  const tr = day.filter(x => x.y < 2015), te = day.filter(x => x.y >= 2015);
  const upTr = tr.length ? tr.filter(x => x.r > 0).length / tr.length : null, upTe = te.length ? te.filter(x => x.r > 0).length / te.length : null;
  const f5up = f5.length ? f5.filter(x => x.r > 0).length / f5.length : null;
  cal.push({ key, m: m + 1, d, n, up: n ? ups / n : null, avg: mean(day.map(x => x.r)), absAvg: mean(day.map(x => Math.abs(x.r))), medAbs: median(day.map(x => Math.abs(x.r))), range: mean(day.map(x => x.rg)), maxUp: Math.max(0, ...day.map(x => x.r)), maxDn: Math.min(0, ...day.map(x => x.r)),
    p: n >= 8 ? binomP(ups, n, baseUp) : 1, upTrain: upTr, upTest: upTe, nTr: tr.length, nTe: te.length,
    f5n: f5.length, f5avg: mean(f5.map(x => x.r)), f5up, f5p: f5.length >= 8 ? binomP(f5.filter(x => x.r > 0).length, f5.length, 0.56) : 1,
    pivots: pv.length, tops: pv.filter(p => p.type === 'H').length, bottoms: pv.filter(p => p.type === 'L').length,
    pivP: (() => { let s = 0, term = Math.exp(-pivExpected); for (let k = 0; k < pv.length; k++) { s += term; term *= pivExpected / (k + 1); } return Math.max(0, 1 - s); })(),
    years: yrsOut });
}
// Benjamini–Hochberg FDR on daily-direction p-values
{ const ord = cal.map((c, i) => [c.p, i]).sort((a, b) => a[0] - b[0]); const M = ord.length; let minq = 1;
  for (let k = M - 1; k >= 0; k--) { minq = Math.min(minq, ord[k][0] * M / (k + 1)); cal[ord[k][1]].q = minq; } }
cal.forEach(c => { c.oosHolds = c.upTrain != null && c.upTest != null && c.nTe >= 5 && ((c.upTrain >= 0.6 && c.upTest >= 0.6) || (c.upTrain <= 0.4 && c.upTest <= 0.4)); });
out.calendarScan = { baseUp, baseAbs, baseRange, pivExpected, years: [Y0, lastY], dates: cal.map(c => { const o = {}; for (const k in c) o[k] = typeof c[k] === 'number' ? r4(c[k]) : c[k]; return o; }) };
// how many "consistent" dates would chance produce? simulate shuffled daily returns
{ const all = rows.slice(s0).map((r, k) => dayRet(s0 + k)); let cnt = 0; const sims = 200;
  for (let s = 0; s < sims; s++) { cal.forEach(c => { const n = c.n; if (n < 8) return; let u = 0; for (let k = 0; k < n; k++) if (all[Math.floor(rnd() * all.length)] > 0) u++; if (u / n >= 0.75 || u / n <= 0.25) cnt++; }); }
  out.calendarScan.chanceExtremeDates = cnt / sims; out.calendarScan.realExtremeDates = cal.filter(c => c.n >= 8 && (c.up >= 0.75 || c.up <= 0.25)).length; }
fs.writeFileSync(path.join(__dirname, 'framework.json'), JSON.stringify(out));
console.log('framework.json written');
