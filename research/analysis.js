// NIFTY 50 time-cycle / astro-timing research engine
// Usage: node analysis.js data/nifty50_daily.csv
const fs = require('fs');
const file = process.argv[2] || 'data/nifty50_daily.csv';
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map(l => {
  const [d, o, h, lo, c] = l.split(',');
  return { d, t: Date.parse(d + 'T00:00:00Z'), o: +o, h: +h, l: +lo, c: +c };
}).filter(r => r.c > 0);
const N = rows.length;
const DAY = 86400000;
const ret = rows.map((r, i) => i ? Math.log(r.c / rows[i - 1].c) : 0);
const out = {};
const rad = x => x * Math.PI / 180;
const jdToDate = jd => new Date((jd - 2440587.5) * DAY);
const istDay = jd => { const dt = new Date((jd - 2440587.5) * DAY + 5.5 * 3600000); return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()); };
const fmt = t => new Date(t).toISOString().slice(0, 10);

// ---------- Astronomy (Meeus) ----------
function moonPhase(k, full) {
  const T = k / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = rad(2.5534 + 29.1053567 * k - 0.0000014 * T * T);
  const Mp = rad(201.5643 + 385.81693528 * k + 0.0107582 * T * T);
  const F = rad(160.7108 + 390.67050284 * k - 0.0016118 * T * T);
  const Om = rad(124.7746 - 1.56375588 * k + 0.0020672 * T * T);
  const s = Math.sin;
  const a = full ? [-0.40614, 0.17302, 0.01614, 0.01043] : [-0.40720, 0.17241, 0.01608, 0.01039];
  jde += a[0] * s(Mp) + a[1] * E * s(M) + a[2] * s(2 * Mp) + a[3] * s(2 * F)
    + (full ? 0.00734 : 0.00739) * E * s(Mp - M) - (full ? 0.00515 : 0.00514) * E * s(Mp + M)
    + (full ? 0.00209 : 0.00208) * E * E * s(2 * M) - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F)
    + 0.00056 * E * s(2 * Mp + M) - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F)
    + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(Om);
  return jde - 69 / 86400; // TT -> UT approx
}
const phases = [];
for (let k = Math.floor((2007.5 - 2000) * 12.3685) - 2; k < (2028.2 - 2000) * 12.3685; k++) {
  phases.push({ type: 'NM', jd: moonPhase(k, false) });
  phases.push({ type: 'FM', jd: moonPhase(k + 0.5, true) });
}
phases.forEach(p => { p.t = istDay(p.jd); p.date = fmt(p.t); p.utc = jdToDate(p.jd).toISOString().slice(0, 16); });
phases.sort((a, b) => a.jd - b.jd);

function seasons(y) {
  const Y = (y - 2000) / 1000;
  return [
    ['Mar Equinox', 2451623.80984 + 365242.37404 * Y + 0.05169 * Y * Y - 0.00411 * Y ** 3 - 0.00057 * Y ** 4],
    ['Jun Solstice', 2451716.56767 + 365241.62603 * Y + 0.00325 * Y * Y + 0.00888 * Y ** 3 - 0.0003 * Y ** 4],
    ['Sep Equinox', 2451810.21715 + 365242.01767 * Y - 0.11575 * Y * Y + 0.00337 * Y ** 3 + 0.00078 * Y ** 4],
    ['Dec Solstice', 2451900.05952 + 365242.74049 * Y - 0.06223 * Y * Y - 0.00823 * Y ** 3 + 0.00032 * Y ** 4],
  ].map(([n, jd]) => ({ type: n, jd, t: istDay(jd), date: fmt(istDay(jd)), utc: jdToDate(jd).toISOString().slice(0, 16) }));
}
const seas = []; for (let y = 2007; y <= 2028; y++) seas.push(...seasons(y));

// index of first trading day on/after time t
const idxOnAfter = t => { let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; rows[m].t < t ? lo = m + 1 : hi = m; } return lo; };

// ---------- Stats helpers ----------
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
function tstat(a, mu = 0) { return (mean(a) - mu) / (sd(a) / Math.sqrt(a.length)); }
function pNorm(z) { // two-sided p from z (normal approx)
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 1 - erf;
}
let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pct = x => (x * 100).toFixed(2) + '%';

// ---------- Pivots (ZigZag on closes, using high/low) ----------
function zigzag(th) { // closing-price zigzag
  const piv = []; let dir = 0, hiI = 0, loI = 0;
  for (let i = 1; i < N; i++) {
    const c = rows[i].c;
    if (c > rows[hiI].c) hiI = i; if (c < rows[loI].c) loI = i;
    if (dir >= 0 && c < rows[hiI].c * (1 - th)) { if (dir === 0 || true) piv.push({ i: hiI, type: 'H' }); dir = -1; loI = i; }
    else if (dir <= 0 && c > rows[loI].c * (1 + th)) { piv.push({ i: loI, type: 'L' }); dir = 1; hiI = i; }
  }
  return piv.map(p => ({ ...p, d: rows[p.i].d, t: rows[p.i].t, px: rows[p.i].c }));
}
const major = zigzag(0.10), minor = zigzag(0.05);
out.pivots = { major, minorCount: minor.length };

// ---------- 1. TIME ANALYSIS ----------
const gannCal = [30, 45, 60, 90, 120, 144, 180, 240, 270, 360, 450, 540, 720];
const fibTD = [13, 21, 34, 55, 89, 144, 233, 377];
function hitRate(gaps, set, tol) { return gaps.filter(g => set.some(s => Math.abs(g - s) <= tol)).length / gaps.length; }
function baseRate(gaps, set, tol) { // random gaps drawn uniformly in same range
  const lo = Math.min(...gaps), hi = Math.max(...gaps); let h = 0, n = 20000;
  for (let k = 0; k < n; k++) { const g = Math.round(lo + rnd() * (hi - lo)); if (set.some(s => Math.abs(g - s) <= tol)) h++; }
  return h / n;
}
function timeTest(piv) {
  const cal = [], td = [];
  for (let a = 0; a < piv.length; a++) for (let b = a + 1; b < Math.min(a + 4, piv.length); b++) {
    cal.push(Math.round((piv[b].t - piv[a].t) / DAY)); td.push(piv[b].i - piv[a].i);
  }
  const gc = cal.filter(g => g <= 800), ft = td.filter(g => g <= 420);
  // Perturbation test: same count of "magic numbers", each scaled by random 0.8-1.2. Percentile of real set.
  const perturb = (gaps, set, tol) => { const real = hitRate(gaps, set, tol); let better = 0; const R = 2000; let avg = 0;
    for (let r = 0; r < R; r++) { const fake = set.map(s => Math.round(s * (0.8 + 0.4 * rnd()))); const h = hitRate(gaps, fake, tol); avg += h; if (h >= real) better++; }
    return { real, fakeAvg: avg / R, pValue: better / R }; };
  return {
    gannPerturb: perturb(gc, gannCal, 4), fibPerturb: perturb(ft, fibTD, 2),
    pairs: cal.length,
    gannCal: { hit: hitRate(gc, gannCal, 4), base: baseRate(gc, gannCal, 4) },
    fibTD: { hit: hitRate(ft, fibTD, 2), base: baseRate(ft, fibTD, 2) },
    adjacentGapsCal: piv.slice(1).map((p, k) => Math.round((p.t - piv[k].t) / DAY)),
    adjacentGapsTD: piv.slice(1).map((p, k) => p.i - piv[k].i),
  };
}
out.time = { major: timeTest(major), minor: timeTest(minor) };
const mg = out.time.minor.adjacentGapsTD; out.time.minor.medianSwingTD = mg.slice().sort((a, b) => a - b)[mg.length >> 1];
const mjg = out.time.major.adjacentGapsTD; out.time.major.medianSwingTD = mjg.slice().sort((a, b) => a - b)[mjg.length >> 1];

// ---------- helper: pivot clustering near event dates vs baseline ----------
function pivotProximity(eventTimes, piv, tolTD) {
  const evIdx = eventTimes.map(idxOnAfter).filter(i => i > 0 && i < N);
  const near = new Uint8Array(N); evIdx.forEach(i => { for (let k = -tolTD; k <= tolTD; k++) if (i + k >= 0 && i + k < N) near[i + k] = 1; });
  const cover = near.reduce((s, x) => s + x, 0) / N;
  const hits = piv.filter(p => near[p.i]).length;
  const n = piv.length, exp = n * cover, z = (hits - exp) / Math.sqrt(n * cover * (1 - cover));
  return { pivots: n, nearEvent: hits, expected: +exp.toFixed(1), hitPct: hits / n, basePct: cover, z: +z.toFixed(2), p: +pNorm(z).toFixed(3) };
}

// ---------- 2. ANNIVERSARY DATES ----------
function anniversaryTest(src, target, tolCal) {
  let hits = 0, tests = 0;
  const near = []; // random baseline: same test with random source dates
  const testFrom = srcList => {
    let h = 0, n = 0;
    srcList.forEach(s => {
      const sd0 = new Date(s.t);
      for (let y = sd0.getUTCFullYear() + 1; y <= 2026; y++) {
        const at = Date.UTC(y, sd0.getUTCMonth(), sd0.getUTCDate()); if (at > rows[N - 1].t) continue; n++;
        if (target.some(p => Math.abs(p.t - at) <= tolCal * DAY)) h++;
      }
    }); return [h, n];
  };
  [hits, tests] = testFrom(src);
  let bh = 0, bn = 0; for (let r = 0; r < 200; r++) { const fake = src.map(() => ({ t: rows[Math.floor(rnd() * N)].t })); const [h, n] = testFrom(fake); bh += h; bn += n; }
  const p0 = bh / bn, z = (hits - tests * p0) / Math.sqrt(tests * p0 * (1 - p0));
  return { tests, hits, hitPct: hits / tests, basePct: p0, z: +z.toFixed(2), p: +pNorm(z).toFixed(3) };
}
out.anniversary = {
  majorToMinor_pm5: anniversaryTest(major, minor, 5),
  majorToMinor_pm10: anniversaryTest(major, minor, 10),
};
// Calendar-month seasonality of pivots
const pivByMonth = Array(12).fill(0); minor.forEach(p => pivByMonth[new Date(p.t).getUTCMonth()]++);
out.anniversary.minorPivotsByMonth = pivByMonth;

// ---------- 3. LUNAR CYCLE ----------
const nm = phases.filter(p => p.type === 'NM'), fm = phases.filter(p => p.type === 'FM');
// Lunar day-of-cycle for each trading day
const lunarAge = rows.map(r => { let last = null; for (const p of nm) { if (p.t <= r.t) last = p; else break; } return last ? (r.t - last.t) / DAY : null; });
// Half-cycle returns: daily returns tagged by waxing (NM->FM) or waning (FM->NM)
const wax = [], wane = [];
for (let i = 1; i < N; i++) { const a = lunarAge[i]; if (a == null) continue; (a < 14.77 ? wax : wane).push(ret[i]); }
// Per-cycle aggregated returns (each half cycle one observation)
const halfCycles = [];
for (let k = 0; k < phases.length - 1; k++) {
  const i0 = idxOnAfter(phases[k].t), i1 = idxOnAfter(phases[k + 1].t);
  if (i0 < 1 || i1 >= N) continue;
  halfCycles.push({ from: phases[k].type, date: phases[k].date, r: Math.log(rows[i1].c / rows[i0].c), year: +phases[k].date.slice(0, 4) });
}
const waxC = halfCycles.filter(h => h.from === 'NM').map(h => h.r), waneC = halfCycles.filter(h => h.from === 'FM').map(h => h.r);
const diff = []; for (let k = 0; k < Math.min(waxC.length, waneC.length); k++) diff.push(waxC[k] - waneC[k]);
out.lunar = {
  daily: { waxMean: mean(wax), waneMean: mean(wane), waxN: wax.length, waneN: wane.length, waxUp: wax.filter(x => x > 0).length / wax.length, waneUp: wane.filter(x => x > 0).length / wane.length },
  halfCycle: { waxMean: mean(waxC), waneMean: mean(waneC), waxUp: waxC.filter(x => x > 0).length / waxC.length, waneUp: waneC.filter(x => x > 0).length / waneC.length, n: diff.length, diffMean: mean(diff), t: +tstat(diff).toFixed(2), p: +pNorm(tstat(diff)).toFixed(3) },
};
// Window around phase: return from 3 days before to 3 days after (trading days)
function eventWindow(evts, pre, post) {
  const r = []; evts.forEach(e => { const i = idxOnAfter(e.t); if (i - pre < 0 || i + post >= N || i >= N) return; r.push(Math.log(rows[i + post].c / rows[i - pre].c)); });
  // baseline: all windows of same length
  const base = []; for (let i = pre; i + post < N; i++) base.push(Math.log(rows[i + post].c / rows[i - pre].c));
  const z = (mean(r) - mean(base)) / (sd(base) / Math.sqrt(r.length));
  return { n: r.length, mean: mean(r), up: r.filter(x => x > 0).length / r.length, baseMean: mean(base), baseUp: base.filter(x => x > 0).length / base.length, z: +z.toFixed(2), p: +pNorm(z).toFixed(3) };
}
out.lunar.windows = {
  NM_fwd5: eventWindow(nm, 0, 5), FM_fwd5: eventWindow(fm, 0, 5),
  NM_pm3: eventWindow(nm, 3, 3), FM_pm3: eventWindow(fm, 3, 3),
};
// By lunar day (bucket into 8 phases)
const buckets = Array.from({ length: 8 }, () => []);
for (let i = 1; i < N; i++) { const a = lunarAge[i]; if (a == null) continue; buckets[Math.min(7, Math.floor(a / 29.53 * 8))].push(ret[i]); }
out.lunar.byOctant = buckets.map((b, k) => ({ octant: k, n: b.length, meanBps: +(mean(b) * 1e4).toFixed(2), up: +(b.filter(x => x > 0).length / b.length).toFixed(3), t: +tstat(b, mean(ret.slice(1))).toFixed(2) }));
out.lunar.pivotsNearNM = pivotProximity(nm.map(p => p.t), minor, 2);
out.lunar.pivotsNearFM = pivotProximity(fm.map(p => p.t), minor, 2);
out.lunar.majorNearNM = pivotProximity(nm.map(p => p.t), major, 2);
out.lunar.majorNearFM = pivotProximity(fm.map(p => p.t), major, 2);
// Robustness: sub-periods
out.lunar.subperiods = [[2007, 2013], [2014, 2019], [2020, 2026]].map(([a, b]) => {
  const w = halfCycles.filter(h => h.from === 'NM' && h.year >= a && h.year <= b).map(h => h.r);
  const v = halfCycles.filter(h => h.from === 'FM' && h.year >= a && h.year <= b).map(h => h.r);
  return { period: a + '-' + b, waxMean: mean(w), waneMean: mean(v), waxUp: w.filter(x => x > 0).length / w.length, waneUp: v.filter(x => x > 0).length / v.length };
});

// ---------- 4. EQUINOX / SOLSTICE ----------
out.seasonal = {};
['Mar Equinox', 'Jun Solstice', 'Sep Equinox', 'Dec Solstice'].forEach(name => {
  const ev = seas.filter(s => s.type === name && s.t <= rows[N - 1].t && s.t >= rows[0].t);
  const detail = ev.map(e => {
    const i = idxOnAfter(e.t); if (i < 10 || i + 10 >= N) return null;
    const before = Math.log(rows[i].c / rows[i - 10].c), after = Math.log(rows[i + 10].c / rows[i].c);
    // turn: is there a minor pivot within ±5 trading days?
    const piv = minor.find(p => Math.abs(p.i - i) <= 5);
    return { year: e.date.slice(0, 4), date: e.date, before10: before, after10: after, reversal: Math.sign(before) !== Math.sign(after), pivot: piv ? piv.type + '@' + piv.d : '' };
  }).filter(Boolean);
  // baseline reversal rate: random days
  let rv = 0, rn = 0; for (let i = 10; i + 10 < N; i++) { rn++; if (Math.sign(Math.log(rows[i].c / rows[i - 10].c)) !== Math.sign(Math.log(rows[i + 10].c / rows[i].c))) rv++; }
  out.seasonal[name] = {
    fwd10: eventWindow(ev, 0, 10), fwd20: eventWindow(ev, 0, 20),
    reversalRate: detail.filter(d => d.reversal).length / detail.length, baseReversal: rv / rn,
    pivotProx: pivotProximity(ev.map(e => e.t), minor, 5), detail,
  };
});
const allSeas = seas.filter(s => s.t <= rows[N - 1].t);
out.seasonal.all = { pivotProx: pivotProximity(allSeas.map(e => e.t), minor, 5), majorProx: pivotProximity(allSeas.map(e => e.t), major, 5) };

// ---------- 5. PATTERN ANALOGS ----------
const L = 60; const lp = rows.map(r => Math.log(r.c));
function zwin(end) { const w = lp.slice(end - L + 1, end + 1); const m = mean(w), s = sd(w) || 1; return w.map(x => (x - m) / s); }
function corr(a, b) { let s = 0; for (let k = 0; k < a.length; k++) s += a[k] * b[k]; return s / (a.length - 1); }
function analogs(end, maxEnd, top = 10, horizon = 20) {
  const q = zwin(end); const cands = [];
  for (let e = L; e <= maxEnd - horizon; e++) cands.push({ e, c: corr(q, zwin(e)) });
  cands.sort((a, b) => b.c - a.c); const pick = [];
  for (const c of cands) { if (pick.every(p => Math.abs(p.e - c.e) > 30)) pick.push(c); if (pick.length >= top) break; }
  return pick;
}
const cur = analogs(N - 1, N - 1 - 60, 10, 60);
out.analogs = cur.map(a => ({ end: rows[a.e].d, corr: +a.c.toFixed(3), f5: Math.log(rows[a.e + 5].c / rows[a.e].c), f10: Math.log(rows[a.e + 10].c / rows[a.e].c), f20: Math.log(rows[a.e + 20].c / rows[a.e].c), f60: Math.log(rows[a.e + 60].c / rows[a.e].c) }));
out.analogsPath = cur.map(a => ({ end: rows[a.e].d, path: Array.from({ length: 61 }, (_, k) => +((rows[a.e + k].c / rows[a.e].c - 1) * 100).toFixed(2)) }));
// Walk-forward skill test of analog method (predict sign of 20d fwd return) 2018+ every 5 days
let hit = 0, tot = 0; const sigRets = [];
const startWF = idxOnAfter(Date.UTC(2018, 0, 1));
for (let i = startWF; i + 20 < N; i += 5) {
  const pk = analogs(i, i, 10, 20); const pred = mean(pk.map(a => Math.log(rows[a.e + 20].c / rows[a.e].c)));
  const act = Math.log(rows[i + 20].c / rows[i].c); tot++; if (Math.sign(pred) === Math.sign(act)) hit++;
  sigRets.push({ pred, act });
}
const upBase = sigRets.filter(s => s.act > 0).length / sigRets.length;
const longOnly = sigRets.filter(s => s.pred > 0);
out.analogSkill = { tests: tot, hitRate: hit / tot, alwaysLongHit: upBase, avgActWhenPredUp: mean(longOnly.map(s => s.act)), avgActWhenPredDown: mean(sigRets.filter(s => s.pred <= 0).map(s => s.act)), nUp: longOnly.length };

// ---------- 6. BACKTEST (train 2007-2020) & FORWARD TEST (2021-2026) ----------
const split = idxOnAfter(Date.UTC(2021, 0, 1));
function perf(posFn, a, b) {
  let eq = 1, peak = 1, mdd = 0; const dr = []; let inMkt = 0, trades = 0, prev = 0;
  for (let i = a + 1; i < b; i++) { const p = posFn(i - 1); if (p && !prev) trades++; prev = p; inMkt += p; const r = p * (Math.exp(ret[i]) - 1) - (p && !posFn(i - 2) ? 0.0005 : 0); dr.push(r); eq *= 1 + r; peak = Math.max(peak, eq); mdd = Math.min(mdd, eq / peak - 1); }
  const yrs = (rows[b - 1].t - rows[a].t) / (365.25 * DAY);
  const sh = mean(dr) / sd(dr) * Math.sqrt(252);
  return { CAGR: Math.pow(eq, 1 / yrs) - 1, totalRet: eq - 1, maxDD: mdd, sharpe: +sh.toFixed(2), exposure: inMkt / (b - a - 1), trades };
}
const strategies = {
  'Buy & Hold': i => 1,
  'Lunar: long waxing (NM->FM)': i => lunarAge[i + 1] != null && lunarAge[i + 1] < 14.77 ? 1 : 0,
  'Lunar: long waning (FM->NM)': i => lunarAge[i + 1] != null && lunarAge[i + 1] >= 14.77 ? 1 : 0,
};
// Seasonal: long for 20 TD after each equinox/solstice where training fwd20 mean > baseline
const seasWin = new Uint8Array(N); const seasPick = [];
['Mar Equinox', 'Jun Solstice', 'Sep Equinox', 'Dec Solstice'].forEach(name => {
  const ev = seas.filter(s => s.type === name);
  const train = ev.filter(e => e.t < rows[split].t).map(e => { const i = idxOnAfter(e.t); return i + 20 < split ? Math.log(rows[i + 20].c / rows[i].c) : null; }).filter(x => x != null);
  const baseD = mean(ret.slice(1, split)) * 20;
  if (mean(train) > baseD) { seasPick.push(name); ev.forEach(e => { const i = idxOnAfter(e.t); for (let k = 0; k < 20 && i + k < N; k++) seasWin[i + k] = 1; }); }
});
strategies['Seasonal: long 20d after ' + (seasPick.join('/') || 'none')] = i => seasWin[i + 1];
// Trend filter benchmark (200-DMA) – a non-astro control
const sma = rows.map((r, i) => i >= 199 ? mean(rows.slice(i - 199, i + 1).map(x => x.c)) : null);
strategies['Control: Close > 200-DMA'] = i => sma[i] && rows[i].c > sma[i] ? 1 : 0;
strategies['Combo: 200-DMA + waxing moon'] = i => (sma[i] && rows[i].c > sma[i] ? 1 : 0) * (lunarAge[i + 1] != null && lunarAge[i + 1] < 14.77 ? 1 : 0);
out.backtest = Object.fromEntries(Object.entries(strategies).map(([k, f]) => [k, { train: perf(f, 201, split), test: perf(f, split, N) }]));
out.seasonalPicked = seasPick;

// ---------- 7. CURRENT STATE ----------
const last = N - 1, c = rows[last].c;
const ema = (p, n) => { let e = rows[0].c; const k = 2 / (n + 1); for (let i = 1; i <= p; i++) e = rows[i].c * k + e * (1 - k); return e; };
let g = 0, l = 0; for (let i = last - 13; i <= last; i++) { const d = rows[i].c - rows[i - 1].c; d > 0 ? g += d : l -= d; }
const hi52 = Math.max(...rows.slice(last - 251).map(r => r.h)), lo52 = Math.min(...rows.slice(last - 251).map(r => r.l));
const athI = rows.reduce((b, r, i) => r.h > rows[b].h ? i : b, 0);
out.current = {
  date: rows[last].d, close: c, sma20: mean(rows.slice(last - 19).map(r => r.c)), sma50: mean(rows.slice(last - 49).map(r => r.c)), sma200: sma[last],
  rsi14: 100 - 100 / (1 + g / (l || 1e-9)), hi52, lo52, ath: rows[athI].h, athDate: rows[athI].d,
  chg5: c / rows[last - 5].c - 1, chg20: c / rows[last - 20].c - 1, chg60: c / rows[last - 60].c - 1, chg250: c / rows[last - 250].c - 1,
  vol20ann: sd(ret.slice(last - 19)) * Math.sqrt(252), lunarAge: lunarAge[last],
  lastMinorPivots: minor.slice(-8), lastMajorPivots: major.slice(-6),
  last30: rows.slice(-30).map(r => [r.d, r.c]),
};
// ---------- 8. FORWARD CALENDAR (to Dec 2027) ----------
const nowT = rows[last].t, endT = Date.UTC(2027, 11, 31);
const cal = [];
phases.filter(p => p.t > nowT && p.t <= endT).forEach(p => cal.push({ date: p.date, event: p.type === 'NM' ? 'New Moon' : 'Full Moon', utc: p.utc }));
seas.filter(s => s.t > nowT && s.t <= endT).forEach(s => cal.push({ date: s.date, event: s.type, utc: s.utc }));
// Anniversaries of major pivots
major.forEach(p => { const d = new Date(p.t); [2026, 2027].forEach(y => { const at = Date.UTC(y, d.getUTCMonth(), d.getUTCDate()); if (at > nowT && at <= endT) cal.push({ date: fmt(at), event: `Anniversary of major ${p.type === 'H' ? 'TOP' : 'BOTTOM'} ${p.d} (${Math.round(p.px)})` }); }); });
// Time-count projections from recent major/minor pivots (calendar Gann counts)
[...major.slice(-3), ...minor.slice(-3)].forEach(p => gannCal.forEach(n => { const at = p.t + n * DAY; if (at > nowT && at <= endT) cal.push({ date: fmt(at), event: `${n} cal-days from ${p.type === 'H' ? 'top' : 'bottom'} ${p.d}` }); }));
cal.sort((a, b) => a.date.localeCompare(b.date));
out.calendar = cal;
out.phasesCheck = phases.filter(p => p.date >= '2026-11-01' && p.date <= '2027-02-28');
out.seasCheck = seas.filter(s => s.date >= '2026-01-01' && s.date <= '2027-12-31');
fs.writeFileSync('results.json', JSON.stringify(out, null, 1));
console.log('done');
