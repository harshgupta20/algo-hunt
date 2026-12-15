// Downloads NIFTY 50 (2007+) and SENSEX (1997+) from Yahoo Finance and builds an extended series.
// Pre-2007-09-17 values are SENSEX scaled to NIFTY level (proxy), flagged with proxy=1.
const fs = require('fs'), https = require('https'), path = require('path');
const dir = path.join(__dirname, 'data'); if (!fs.existsSync(dir)) fs.mkdirSync(dir);
const get = sym => new Promise((res, rej) => {
  https.get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=0&period2=9999999999&interval=1d`,
    { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'gzip' } }, r => { const b = []; r.on('data', d => b.push(d)); r.on('end', () => { let s; try { let buf = Buffer.concat(b); if (r.headers['content-encoding'] === 'gzip') buf = require('zlib').gunzipSync(buf); s = buf.toString(); res(JSON.parse(s).chart.result[0]); } catch (e) { rej(new Error(sym + ': ' + String(s).slice(0, 200))); } }); }).on('error', rej);
});
const toRows = j => { const q = j.indicators.quote[0]; const m = new Map();
  j.timestamp.forEach((t, i) => { if (q.close[i] == null || q.close[i] <= 0) return; const d = new Date((t + 19800) * 1000).toISOString().slice(0, 10);
    m.set(d, { d, o: q.open[i] || q.close[i], h: q.high[i] || q.close[i], l: q.low[i] || q.close[i], c: q.close[i] }); });
  return [...m.values()].sort((a, b) => a.d.localeCompare(b.d)); };
(async () => {
  const [n, s] = await Promise.all([get('^NSEI'), get('^BSESN')]);
  const nifty = toRows(n), sensex = toRows(s);
  const first = nifty[0].d, sx = sensex.find(r => r.d >= first);
  const k = nifty[0].c / sx.c;
  const proxy = sensex.filter(r => r.d < first).map(r => ({ d: r.d, o: r.o * k, h: r.h * k, l: r.l * k, c: r.c * k, proxy: 1 }));
  const all = [...proxy, ...nifty.map(r => ({ ...r, proxy: 0 }))];
  const f = x => +x.toFixed(2);
  fs.writeFileSync(path.join(dir, 'nifty50_daily.csv'), 'Date,Open,High,Low,Close,Volume\n' + nifty.map(r => [r.d, f(r.o), f(r.h), f(r.l), f(r.c), 0].join(',')).join('\n'));
  fs.writeFileSync(path.join(dir, 'nifty_extended.csv'), 'Date,Open,High,Low,Close,Proxy\n' + all.map(r => [r.d, f(r.o), f(r.h), f(r.l), f(r.c), r.proxy].join(',')).join('\n'));
  console.log(`NIFTY ${nifty.length} rows (${first} -> ${nifty.at(-1).d}, last ${f(nifty.at(-1).c)}); extended ${all.length} rows from ${all[0].d} (SENSEX x ${k.toFixed(4)})`);
})().catch(e => { console.error('FETCH FAILED:', e.message); process.exit(1); });
