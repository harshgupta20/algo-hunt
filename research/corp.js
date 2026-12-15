// Company filings & news for the stocks in portfolios.json – public, free sources only:
//   NSE RSS feeds (announcements, corporate actions, board meetings, results, insider trading, shareholding patterns),
//   NSE daily bulk / block deal files, the shareholding & insider XBRL files those feeds link to,
//   Yahoo dividend / split history, Google News RSS.
// NSE's feeds only hold the latest filings, so every run adds them to an archive in data/corp/ (all NSE EQ stocks,
// ~13 months kept) – the longer this runs, the more history each stock has. Writes data/portfolio_feed.json for build.js.
const fs = require('fs'), path = require('path'), https = require('https'), zlib = require('zlib');
const D = path.join(__dirname, 'data', 'corp'); for (const s of ['', 'shp', 'pit', 'news', 'yh']) fs.mkdirSync(path.join(D, s), { recursive: true });
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const writeJ = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let NET = 0, REQ = 0;
const get = (url, hops = 0) => new Promise((res, rej) => {
  https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'gzip' }, timeout: 25000 }, r => {
    if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && hops < 3) { r.resume(); return res(get(new URL(r.headers.location, url).href, hops + 1)); }
    if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
    const s = r.headers['content-encoding'] === 'gzip' ? r.pipe(zlib.createGunzip()) : r; let n = 0; const b = [];
    r.on('data', d => n += d.length); s.on('data', d => b.push(d)); s.on('end', () => { NET += n; REQ++; res(Buffer.concat(b).toString('utf8')); }); s.on('error', rej);
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('timeout')); });
});

// ---------- symbols & company names ----------
const PF = readJ(process.env.PF_FILE || path.join(__dirname, 'portfolios.json'), { profiles: [] });
// …plus the stocks held in the app's Journal (journal_symbols.json, written by algo-hunt when the Journal is opened)
const JS = readJ(path.join(__dirname, 'journal_symbols.json'), { symbols: [] });
const MINE = [...new Set(PF.profiles.flatMap(p => p.holdings.map(h => h.sym.replace(/\.NS$/, ''))).concat((JS.symbols || []).filter(s => typeof s === 'string' && /^[A-Z0-9&-]{1,20}$/.test(s))))];
const eqCsv = ['EQUITY_L.csv'].map(f => path.join(__dirname, 'data', f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).slice(1).join('\n')).join('\n');
const NAME = {}, BYNAME = {};
const norm = s => String(s).toLowerCase().replace(/&amp;/g, '&').replace(/&/g, ' and ').replace(/\b(limited|ltd)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
eqCsv.trim().split(/\r?\n/).forEach(l => { const p = (l.match(/("[^"]*"|[^,]+)/g) || []).map(s => s.replace(/"/g, '').trim()); if (!/^(EQ|BE|BZ)$/.test(p[2]) || NAME[p[0]]) return; NAME[p[0]] = p[1].replace(/\s+(Ltd\.?|Limited)$/i, ''); BYNAME[norm(p[1])] = p[0]; });
const symOf = (title, link) => { const m = String(link || '').match(/\/corporate\/([A-Z0-9&-]+)_\d{8}/); if (m && NAME[m[1]]) return m[1]; return BYNAME[norm(String(title).replace(/\s+-\s+Ex-Date.*$/i, ''))] || null; };

// ---------- RSS ----------
const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const ddmmm = s => { const m = String(s).match(/(\d{1,2})-(\w{3})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/); return m ? m[3] + '-' + MON[m[2]] + '-' + m[1].padStart(2, '0') + (m[4] ? ' ' + m[4] + ':' + m[5] : '') : null; };
const toIst = s => { const t = Date.parse(s); if (isNaN(t)) return ddmmm(s); const d = new Date(t + 330 * 60000).toISOString(); return d.slice(0, 10) + ' ' + d.slice(11, 16); };
const unx = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const items = xml => xml.split(/<item>/).slice(1).map(i => { const g = t => unx((i.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>')) || [])[1]); return { title: g('title'), link: g('link'), desc: g('description'), pub: g('pubDate'), src: g('source') }; });
const RSS = 'https://nsearchives.nseindia.com/content/RSS/';

// announcement subjects that are debt / fund housekeeping, not equity news
const NOISE = /Declaration of NAV|Security Cover|Redemption|Payment of Interest|Regulation 51|Debt Service|Personal Guarantor|Commercial Paper|Non-Convertible|\bNCD|Statement of value for/i;
const CATS = [['action', /bonus|split|sub-?division|rights issue|\brights\b|buy ?-?back|dividend|record date|demerger|amalgamation|merger|scheme of arrangement|face value/i],
  ['results', /financial result|outcome of board meeting|quarterly result|audited|unaudited/i],
  ['insider', /insider|SAST|regulation 29|regulation 31|reg\.? ?7|pledge|encumbrance|substantial acquisition|promoter/i],
  ['capital', /fund raising|allotment|\bQIP\b|preferential|warrant|alteration of capital|ESOP|ESOS|ESPS|issue of securities/i],
  ['orders', /order|contract|bagging/i], ['corp', /acquisition|disposal|sale or disposal|joint venture|investment|incorporat|subsidiar|agreement/i],
  ['meeting', /board meeting|shareholders meeting|\bAGM\b|\bEGM\b|postal ballot|e-voting/i],
  ['mgmt', /director|\bKMP\b|\bSMP\b|resignation|appointment|change in management|auditor|\bCEO\b|\bCFO\b/i], ['rating', /credit rating/i],
  ['legal', /litigation|dispute|penalt|order\(?s\)? passed|action\(?s\)? initiated|tax|insolvency|fraud|default/i],
  ['investor', /analyst|investor meet|con\.? call|presentation|press release|earnings call/i]];
const catOf = s => (CATS.find(([, r]) => r.test(s)) || ['other'])[0];

const month = t => t.slice(0, 7), annFile = m => path.join(D, 'ann-' + m + '.json');
const stats = {};
async function feed(name, fn) { try { const it = items(await get(RSS + name + '.xml')); const n = fn(it); stats[name] = it.length + ' items, ' + n + ' new'; } catch (e) { stats[name] = 'failed: ' + e.message; } }

(async () => {
  const t0 = Date.now();
  // 1. announcements – archived for every NSE EQ stock
  await feed('Online_announcements', it => { let add = 0; const by = {};
    it.forEach(x => { const s = symOf(x.title, x.link); if (!s) return; const [d, subj] = x.desc.split('|SUBJECT:'); const sub = (subj || '').trim(); if (NOISE.test(sub + ' ' + d)) return;
      const t = ddmmm(x.pub) || ''; if (!t) return; (by[month(t)] = by[month(t)] || []).push({ s, t, sub, d: d.trim().slice(0, 400), u: x.link, c: catOf(sub + ' ' + d) }); });
    for (const [m, l] of Object.entries(by)) { const f = annFile(m), a = readJ(f, []), seen = new Set(a.map(z => z.u + z.t)); l.forEach(z => { if (!seen.has(z.u + z.t)) { a.push(z); seen.add(z.u + z.t); add++; } }); writeJ(f, a); }
    return add; });
  // 2. corporate actions, board meetings, results – small rolling lists for every stock
  const roll = (file, rows, keyF, keepDays = 400) => { const f = path.join(D, file), a = readJ(f, []), seen = new Set(a.map(keyF)); let add = 0;
    rows.forEach(r => { const k = keyF(r); if (!seen.has(k)) { a.push(r); seen.add(k); add++; } });
    const cut = new Date(Date.now() - keepDays * 864e5).toISOString().slice(0, 10); writeJ(f, a.filter(r => (r.ex || r.md || r.t || '9') >= cut)); return add; };
  await feed('Corporate_action', it => roll('act.json', it.map(x => { const s = symOf(x.title); const g = k => ((x.desc.match(new RegExp(k + ':([^|]*)')) || [])[1] || '').trim();
    return s && { s, ex: ddmmm(x.title.split('Ex-Date:')[1] || '') , rec: ddmmm(g('RECORD DATE')), p: g('PURPOSE'), t: ddmmm(x.pub) }; }).filter(Boolean), r => r.s + r.ex + r.p));
  await feed('Board_Meetings', it => roll('meet.json', it.map(x => { const s = symOf(x.title, x.link); const [p, md] = x.desc.split('|Meeting Date:');
    return s && { s, md: ddmmm(md || ''), p: p.trim(), t: ddmmm(x.pub), u: x.link }; }).filter(Boolean), r => r.s + r.md + r.p));
  await feed('Financial_Results', it => roll('res.json', it.map(x => { const s = symOf(x.title); const g = k => ((x.desc.match(new RegExp(k + ':([^|]*)')) || [])[1] || '').trim();
    return s && { s, t: ddmmm(x.pub), per: g('PERIOD ENDED'), rel: g('RELATING TO'), aud: g('AUDITED/UNAUDITED'), cons: g('CONSOLIDATED/NON-CONSOLIDATED') }; }).filter(Boolean), r => r.s + r.t + r.per + r.cons));
  await feed('Insider_Trading', it => roll('pit_idx.json', it.map(x => { const s = symOf(x.title, x.link); return s && { s, t: ddmmm(x.pub), u: x.link }; }).filter(Boolean), r => r.u, 800));
  await feed('Shareholding_Pattern', it => roll('shp_idx.json', it.map(x => { const s = symOf(x.title, x.link); const g = k => ((x.desc.match(new RegExp(k + ' ?: ?([^|]*)')) || [])[1] || '').trim();
    return s && { s, t: ddmmm(x.pub), asOn: ddmmm(g('AS ON DATE')), prom: +g('PR_AND_PRGRP') || 0, u: x.link }; }).filter(Boolean), r => r.u, 800));
  // 3. bulk & block deals (today's files) – archived for every stock
  for (const [kind, file] of [['Bulk', 'bulk.csv'], ['Block', 'block.csv']]) {
    try { const csv = await get('https://archives.nseindia.com/content/equities/' + file); const rows = csv.trim().split(/\r?\n/).slice(1).map(l => l.split(',').map(s => s.trim())).filter(p => p.length >= 7 && p[1]);
      const by = {}; rows.forEach(p => { const d = ddmmm(p[0].replace(/^(\d+)-(\w)(\w+)-/, (m, a, b, c) => a + '-' + b + c.toLowerCase() + '-')); if (!d) return; (by[month(d)] = by[month(d)] || []).push({ s: p[1], d, k: kind, who: p[3], side: p[4], q: +p[5], px: +p[6] }); });
      let add = 0; for (const [m, l] of Object.entries(by)) { const f = path.join(D, 'deals-' + m + '.json'), a = readJ(f, []), seen = new Set(a.map(z => z.s + z.d + z.k + z.who + z.side + z.q));
        l.forEach(z => { const k = z.s + z.d + z.k + z.who + z.side + z.q; if (!seen.has(k)) { a.push(z); seen.add(k); add++; } }); writeJ(f, a); }
      stats[kind + ' deals'] = rows.length + ' rows, ' + add + ' new'; } catch (e) { stats[kind + ' deals'] = 'failed: ' + e.message; } }
  // keep ~13 months of the monthly archives
  const keepM = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 7);
  fs.readdirSync(D).filter(f => /^(ann|deals)-\d{4}-\d{2}\.json$/.test(f) && f.slice(-12, -5) < keepM).forEach(f => fs.unlinkSync(path.join(D, f)));

  // ---------- 4. deeper data for portfolio stocks only ----------
  const mine = new Set(MINE);
  const xv = (xml, tag, ctx) => { const m = xml.match(new RegExp('<[\\w-]+:' + tag + '\\s[^>]*contextRef="' + ctx + '"[^>]*>([^<]*)<')); return m ? m[1].trim() : null; };
  const pc = v => v == null || v === '' || isNaN(+v) ? null : Math.round(+v * 10000) / 100;
  // shareholding pattern XBRL → promoter / FII / DII / MF / insurance / retail / pledge
  for (const r of readJ(path.join(D, 'shp_idx.json'), []).filter(r => mine.has(r.s))) {
    const f = path.join(D, 'shp', r.s + '.json'), a = readJ(f, []); if (a.some(z => z.u === r.u)) continue;
    try { const x = await get(r.u); const P = 'ShareholdingAsAPercentageOfTotalNumberOfShares';
      const row = { asOn: r.asOn, filed: r.t, u: r.u, prom: pc(xv(x, P, 'ShareholdingOfPromoterAndPromoterGroup_ContextI')), fii: pc(xv(x, P, 'InstitutionsForeign_ContextI')), dii: pc(xv(x, P, 'InstitutionsDomestic_ContextI')),
        mf: pc(xv(x, P, 'MutualFundsOrUTI_ContextI')), ins: pc(xv(x, P, 'InsuranceCompanies_ContextI')), retail: pc(xv(x, P, 'ResidentIndividualShareholdersHoldingNominalShareCapitalUpToRsTwoLakh_ContextI')),
        pub: pc(xv(x, P, 'PublicShareholding_ContextI')), pledge: pc(xv(x, 'EncumberedShareUnderPledgedAsPercentageOfTotalNumberOfShares', 'ShareholdingOfPromoterAndPromoterGroup_ContextI')) };
      if (row.prom == null) row.prom = r.prom;
      const out = a.filter(z => z.asOn !== row.asOn).concat(row).sort((p, q) => p.asOn.localeCompare(q.asOn)); writeJ(f, out); await sleep(250); } catch (e) { stats['shp ' + r.s] = e.message; } }
  // insider / promoter trades XBRL
  for (const r of readJ(path.join(D, 'pit_idx.json'), []).filter(r => mine.has(r.s))) {
    const f = path.join(D, 'pit', r.s + '.json'), a = readJ(f, []); if (a.some(z => z.u === r.u)) continue;
    try { const x = await get(r.u); const ctxs = [...new Set([...x.matchAll(/contextRef="(ChangeInHoldingOfSecurities\d+I)"/g)].map(m => m[1]))];
      ctxs.forEach(c => { const g = t => xv(x, t, c); a.push({ u: r.u, filed: r.t, who: g('NameOfThePerson'), cat: g('CategoryOfPerson'), type: g('SecuritiesAcquiredOrDisposedTransactionType'), q: +g('SecuritiesAcquiredOrDisposedNumberOfSecurity') || null,
        val: +g('SecuritiesAcquiredOrDisposedValueOfSecurity') || null, from: g('DateOfAllotmentAdviceOrAcquisitionOfSharesOrSaleOfSharesSpecifyFromDate'), mode: g('ModeOfAcquisitionOrDisposal'), post: +g('SecuritiesHeldPostAcquistionOrDisposalPercentageOfShareholding') }); });
      writeJ(f, a); await sleep(250); } catch (e) { stats['pit ' + r.s] = e.message; } }
  // dividends & splits/bonus history (Yahoo) – refreshed weekly
  for (const s of MINE) { const f = path.join(D, 'yh', s + '.json'), o = readJ(f, null); if (o && Date.now() - o.at < 6 * 864e5) continue;
    try { const j = JSON.parse(await get('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '.NS?range=10y&interval=1mo&events=div%7Csplit')); const ev = (j.chart.result[0] || {}).events || {};
      writeJ(f, { at: Date.now(), div: Object.values(ev.dividends || {}).map(d => ({ d: new Date(d.date * 1000 + 330 * 60000).toISOString().slice(0, 10), a: d.amount })).sort((a, b) => b.d.localeCompare(a.d)),
        split: Object.values(ev.splits || {}).map(d => ({ d: new Date(d.date * 1000 + 330 * 60000).toISOString().slice(0, 10), r: d.splitRatio })).sort((a, b) => b.d.localeCompare(a.d)) }); await sleep(200); } catch (e) { stats['yahoo ' + s] = e.message; } }
  // news (Google News RSS) – an optional per-holding "news" text overrides the search words
  // a headline must mention the company: its symbol or the distinctive start of its name
  const GENERIC = /^(the|tata|adani|bajaj|hdfc|icici|aditya|birla|mahindra|reliance|jsw|godrej|indian|india|bharat|hindustan|state|bank|national|power|oil|sun|new|great|united|kotak|axis|jindal|shree|sri|shri|max|jk|gujarat|punjab|central|union)$/i;
  const keyRe = s => { const w = (NAME[s] || s).replace(/[^A-Za-z0-9 &]/g, ' ').split(/\s+/).filter(Boolean); const k = GENERIC.test(w[0] || '') && w[1] ? w[0] + '\\s+' + w[1] : w[0]; return new RegExp('\\b(' + s.replace(/[^A-Z0-9]/gi, '') + '|' + k + ')\\b', 'i'); };
  const qOver = {}; PF.profiles.forEach(p => p.holdings.forEach(h => { if (h.news) qOver[h.sym.replace(/\.NS$/, '')] = h.news; }));
  for (const s of MINE) { const f = path.join(D, 'news', s + '.json'), a = readJ(f, []);
    const nm = NAME[s] || s, short = nm.split(' ').length <= 2, q = qOver[s] || (short ? [nm + ' share', nm + ' shares', nm + ' Ltd', nm + ' Limited', nm + ' stock', nm + ' Q1', nm + ' Q2', nm + ' Q3', nm + ' Q4', s + ' share'] : [nm, s + ' share', s + ' shares', s + ' stock']).map(z => '"' + z + '"').join(' OR '), kr = qOver[s] ? null : keyRe(s);
    try { const it = items(await get('https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:30d') + '&hl=en-IN&gl=IN&ceid=IN:en'));
      const seen = new Set(a.map(z => z.title)); it.forEach(x => { const title = x.title.replace(/\s+-\s+[^-]+$/, ''); if (seen.has(title) || (kr && !kr.test(title))) return; seen.add(title); a.push({ t: toIst(x.pub), title, src: x.src || (x.title.match(/-\s+([^-]+)$/) || [])[1] || '', u: x.link }); });
      const cut = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10); writeJ(f, a.filter(z => z.t >= cut && (!kr || kr.test(z.title))).sort((p, q) => q.t.localeCompare(p.t)).slice(0, 80)); await sleep(400); } catch (e) { stats['news ' + s] = e.message; } }

  // ---------- 5. per-stock bundle for the dashboard ----------
  const annAll = fs.readdirSync(D).filter(f => /^ann-/.test(f)).flatMap(f => readJ(path.join(D, f), [])).filter(z => mine.has(z.s));
  const dealAll = fs.readdirSync(D).filter(f => /^deals-/.test(f)).flatMap(f => readJ(path.join(D, f), [])).filter(z => mine.has(z.s));
  const act = readJ(path.join(D, 'act.json'), []), meet = readJ(path.join(D, 'meet.json'), []), res = readJ(path.join(D, 'res.json'), []);
  const out = { generated: new Date().toISOString(), archiveFrom: fs.readdirSync(D).filter(f => /^ann-/.test(f)).sort()[0]?.slice(4, 11) || null, stocks: {} };
  for (const s of MINE) { const by = l => l.filter(z => z.s === s).map(({ s, ...r }) => r);
    out.stocks[s] = { name: NAME[s] || s, ann: by(annAll).sort((a, b) => b.t.localeCompare(a.t)), act: by(act).sort((a, b) => (b.ex || '').localeCompare(a.ex || '')), meet: by(meet).sort((a, b) => (b.md || '').localeCompare(a.md || '')),
      res: by(res).sort((a, b) => b.t.localeCompare(a.t)), deals: by(dealAll).sort((a, b) => b.d.localeCompare(a.d)), shp: readJ(path.join(D, 'shp', s + '.json'), []), pit: readJ(path.join(D, 'pit', s + '.json'), []).sort((a, b) => (b.from || '').localeCompare(a.from || '')),
      yh: readJ(path.join(D, 'yh', s + '.json'), { div: [], split: [] }), news: readJ(path.join(D, 'news', s + '.json'), []) }; }
  writeJ(path.join(__dirname, 'data', 'portfolio_feed.json'), out);
  console.log('Filings & news: ' + MINE.length + ' portfolio stocks · ' + Object.entries(stats).map(([k, v]) => k + ': ' + v).join(' · ') + ' · ' + (NET / 1e6).toFixed(1) + ' MB in ' + REQ + ' requests, ' + Math.round((Date.now() - t0) / 1000) + ' s');
})();
