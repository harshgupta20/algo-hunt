// Downloads this week's economic calendar from ForexFactory (public JSON feed, ~15 KB)
// and merges it into data/ff_events.json so past weeks stay visible after the feed rolls over.
// Scheduled events further ahead (Fed, RBI, Budget, holidays…) live in events.json – edit that by hand.
const fs = require('fs'), path = require('path'), https = require('https'), zlib = require('zlib');
const OUT = path.join(__dirname, 'data', 'ff_events.json');
const URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

const get = url => new Promise((res, rej) => {
  https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'gzip' }, timeout: 20000 }, r => {
    if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
    const s = r.headers['content-encoding'] === 'gzip' ? r.pipe(zlib.createGunzip()) : r;
    let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); s.on('error', rej);
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('timeout')); });
});

(async () => {
  let old = { fetched: null, events: [] };
  try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { }
  let feed;
  try { feed = JSON.parse(await get(URL)); }
  catch (e) { console.log('ForexFactory feed not reachable (' + e.message + ') – keeping ' + old.events.length + ' cached events'); return; }
  const key = e => e.date.slice(0, 16) + '|' + e.country + '|' + e.title;
  const m = new Map(old.events.map(e => [key(e), e]));
  feed.filter(e => ['High', 'Medium', 'Holiday'].includes(e.impact)).forEach(e => {
    m.set(key(e), { date: e.date, country: e.country, title: e.title, impact: e.impact, forecast: e.forecast || '', previous: e.previous || '' });
  });
  const keepFrom = Date.now() - 21 * 864e5;   // keep three weeks of history
  const events = [...m.values()].filter(e => new Date(e.date).getTime() >= keepFrom).sort((a, b) => new Date(a.date) - new Date(b.date));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const weekEnd = feed.reduce((m, e) => e.date > m ? e.date : m, old.weekEnd || '');
  fs.writeFileSync(OUT, JSON.stringify({ fetched: new Date().toISOString(), source: URL, weekEnd, events }, null, 1));
  console.log('ForexFactory: ' + feed.length + ' events this week, ' + events.length + ' high/medium kept');
})();
