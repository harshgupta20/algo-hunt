// Builds dashboard.html from framework.json + results.json (self-contained, works offline)
const fs = require('fs'), path = require('path');
const F = JSON.parse(fs.readFileSync(path.join(__dirname, 'framework.json'), 'utf8'));
const R = JSON.parse(fs.readFileSync(path.join(__dirname, 'results.json'), 'utf8'));
const astro = R.calendar.filter(c => /Moon|Equinox|Solstice/.test(c.event)).slice(0, 40);
const TDF = path.join(__dirname, 'topdown.json'), T = fs.existsSync(TDF) ? JSON.parse(fs.readFileSync(TDF, 'utf8')) : null;
// ---------- upcoming events for the sidebar ----------
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')); } catch (e) { return d; } };
const EM = readJ('events.json', { events: [], nseHolidays: [] }), FFD = readJ('data/ff_events.json', { events: [] });
const istOf = iso => { const t = new Date(Date.parse(iso) + 330 * 60000).toISOString(); return [t.slice(0, 10), t.slice(11, 16)]; };
const EVI = [];
FFD.events.forEach(e => { const [d, t] = istOf(e.date); EVI.push({ d, t: e.impact === 'Holiday' ? '' : t, title: e.title + (e.impact === 'Holiday' ? ' (holiday)' : ''), cat: 'global', country: e.country, impact: e.impact === 'Holiday' ? 'Medium' : e.impact, fc: e.forecast, pv: e.previous, src: 'ff' }); });
const ffEnd = FFD.weekEnd ? istOf(FFD.weekEnd)[0] : '';
// a hand-listed global event inside the week ForexFactory already covers would appear twice
EM.events.filter(e => !(e.cat === 'global' && ffEnd && e.date <= ffEnd)).forEach(e => EVI.push({ d: e.date, t: e.time || '', title: e.title, cat: e.cat, country: e.country || (e.cat === 'india' ? 'INR' : ''), impact: e.impact || 'Medium', note: e.note || '', verify: !!e.verify, src: 'manual' }));
// NIFTY monthly expiry: last Tuesday of the month, moved to the previous trading day for weekends / NSE holidays
{ const hol = new Set(EM.nseHolidays || []), d0 = new Date(F.lastDate + 'T00:00:00Z');
  for (let k = 0; k < 13; k++) { const y = d0.getUTCFullYear(), m = d0.getUTCMonth() + k; let d = new Date(Date.UTC(y, m + 1, 0)); while (d.getUTCDay() !== 2) d = new Date(d - 864e5);
    let moved = false; while (hol.has(d.toISOString().slice(0, 10)) || [0, 6].includes(d.getUTCDay())) { d = new Date(d - 864e5); moved = true; }
    EVI.push({ d: d.toISOString().slice(0, 10), t: '15:30', title: 'NIFTY monthly F&O expiry', cat: 'india', country: 'INR', impact: 'Medium', note: moved ? 'moved earlier – holiday on the last Tuesday' : 'last Tuesday of the month', src: 'calc' }); } }
// our own dates: the seven turn dates, pivot anniversaries, Gann calendar counts, moon phases, equinox / solstice
F.upcoming.forEach(u => EVI.push({ d: u.date, t: '', title: u.name + ' turn date (' + u.kind + ')', cat: 'turn', impact: 'High', note: 'since 2000: avg 20-day ' + (u.histAvg20 * 100).toFixed(1) + '%, up ' + Math.round(u.histUp * 100) + '% of years', src: 'framework' }));
R.calendar.forEach(c => { let m;
  if (/Moon|Equinox|Solstice/.test(c.event)) EVI.push({ d: c.date, t: c.utc ? istOf(c.utc + ':00Z')[1] : '', title: c.event, cat: 'astro', impact: /Equinox|Solstice/.test(c.event) ? 'High' : 'Medium', src: 'framework' });
  else if (m = c.event.match(/^Anniversary of major (TOP|BOTTOM) (\S+) \((\d+)\)/)) EVI.push({ d: c.date, t: '', title: 'Anniversary of major ' + m[1].toLowerCase() + ' (' + m[2].slice(0, 4) + ')', cat: 'gann', impact: 'Medium', note: 'NIFTY ' + m[1].toLowerCase() + ' ' + Number(m[3]).toLocaleString('en-IN') + ' on ' + m[2], src: 'framework' });
  else if (m = c.event.match(/^(\d+) cal-days from (top|bottom) (\S+)/)) EVI.push({ d: c.date, t: '', title: 'Gann ' + m[1] + ' days from ' + m[2], cat: 'gann', impact: 'Medium', note: 'counted from the ' + m[2] + ' on ' + m[3], src: 'framework' }); });
// ex-dates and board meetings of stocks in the user's portfolios
const PFD = readJ('portfolios.json', { updated: 0, profiles: [] }), PFEED = readJ('data/portfolio_feed.json', { stocks: {} });
for (const [sym, x] of Object.entries(PFEED.stocks)) { x.act.forEach(a => a.ex && EVI.push({ d: a.ex, t: '', title: sym + ' ex-date: ' + a.p.toLowerCase().replace(/^./, c => c.toUpperCase()), cat: 'mine', country: '', impact: 'High', note: x.name, src: 'nse' }));
  x.meet.forEach(m => m.md && EVI.push({ d: m.md, t: '', title: sym + ' board meeting' + (m.p && !/intimation/i.test(m.p) ? ' – ' + m.p : ''), cat: 'mine', impact: 'High', note: x.name, src: 'nse' })); }
// every main-board NSE stock: EQ + trade-for-trade BE/BZ (EQUITY_L.csv); SME platform deliberately left out
const EQL = (() => { const out = [], seen = new Set(); for (const f of ['EQUITY_L.csv']) { try { fs.readFileSync(path.join(__dirname, 'data', f), 'utf8').trim().split(/\r?\n/).slice(1).map(l => (l.match(/("[^"]*"|[^,]+)/g) || []).map(z => z.replace(/"/g, '').trim())).filter(p => /^(EQ|BE|BZ)$/.test(p[2]) && !seen.has(p[0])).forEach(p => { seen.add(p[0]); out.push(p[2] === 'EQ' ? [p[0], p[1].replace(/\s+(Ltd\.?|Limited)$/i, '')] : [p[0], p[1].replace(/\s+(Ltd\.?|Limited)$/i, ''), p[2]]); }); } catch (e) { } } return out; })();
const seenEv = new Set(), EV = { items: EVI.filter(e => { const k = e.d + '|' + e.title + '|' + e.t; if (seenEv.has(k)) return false; seenEv.add(k); return true; }).sort((a, b) => a.d.localeCompare(b.d) || (a.t || '99').localeCompare(b.t || '99')), ffFetched: FFD.fetched || null, ffEnd };
const data = { F, T, EV, PF: PFD, P: PFEED, EQ: EQL, lunar: { half: R.lunar.halfCycle, near: [R.lunar.pivotsNearNM, R.lunar.pivotsNearFM], sub: R.lunar.subperiods }, seasonal: Object.fromEntries(['Mar Equinox', 'Jun Solstice', 'Sep Equinox', 'Dec Solstice'].map(k => [k, { f10: R.seasonal[k].fwd10, f20: R.seasonal[k].fwd20 }])), astro, analogSkill: R.analogSkill, backtest: R.backtest };
const json = JSON.stringify(data).replace(/</g, '\\u003c');

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nifty 50 Universe</title>
<style>
:root{color-scheme:light;--page:#f9f9f9;--surface:#fff;--ink:#191919;--ink2:#666;--grid:#e7e7e7;--axis:#c2c2c2;--border:rgba(11,11,11,.1);
--up:#257de0;--down:#ec4647;--neutral:#efefef;--good:#0aac23;--warn:#fbb315;--crit:#dc3c3d;--goodtxt:#006c10;--band:rgba(37,125,224,.07);--tfS:#257de0;--tfF:#f47230;--tfG:#00b894;--c1:#257de0;--c2:#f47230;--c3:#00b894;--c4:#f2a600;--c5:#ee7fac;--c6:#008a17;--c7:#6a4ce2;--tgrid:#d9d9d9;--zH2:#0a7d2c;--zH2t:#fff;--zH1:#cdeed6;--zH1t:#0b3d1a;--zL1:#fbd9d9;--zL1t:#6b1414;--zL2:#c62828;--zL2t:#fff}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme=light])){color-scheme:dark;--page:#0b0b0b;--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.1);--up:#338ced;--down:#eb6263;--neutral:#383838;--goodtxt:#53c556;--band:rgba(51,140,237,.10);--tfS:#338ced;--tfF:#e76624;--tfG:#00a888;--c1:#338ced;--c2:#e76624;--c3:#00a888;--c4:#d28e05;--c5:#e24d8b;--c6:#0aac23;--c7:#9887ef;--tgrid:#3f3f3f;--zH2:#17803d;--zH2t:#fff;--zH1:#153d26;--zH1t:#8fe0ab;--zL1:#43191a;--zL1t:#f4aaaa;--zL2:#b3302f;--zL2t:#fff;}}
:root[data-theme=dark]{color-scheme:dark;--page:#0b0b0b;--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.1);--up:#338ced;--down:#eb6263;--neutral:#383838;--goodtxt:#53c556;--band:rgba(51,140,237,.10);--tfS:#338ced;--tfF:#e76624;--tfG:#00a888;--c1:#338ced;--c2:#e76624;--c3:#00a888;--c4:#d28e05;--c5:#e24d8b;--c6:#0aac23;--c7:#9887ef;--tgrid:#3f3f3f;--zH2:#17803d;--zH2t:#fff;--zH1:#153d26;--zH1t:#8fe0ab;--zL1:#43191a;--zL1t:#f4aaaa;--zL2:#b3302f;--zL2t:#fff;}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--page);color:var(--ink)}
header{position:sticky;top:0;z-index:5;background:var(--surface);border-bottom:1px solid var(--border);padding:10px 20px;display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}header>.btn{padding:5px 8px;font-size:13px}
header h1{font-size:16px;margin:0;font-weight:650}.px{font-size:22px;font-weight:650}.sub{color:var(--ink2);font-size:12px}
nav{display:flex;gap:3px;flex-wrap:wrap;margin-left:auto}nav button{border:1px solid var(--border);background:transparent;color:var(--ink);padding:5px 9px;border-radius:999px;cursor:pointer;font:inherit;font-size:13px}
nav button.on{background:var(--ink);color:var(--surface)}
main{flex:1;min-width:0;margin:0;padding:16px 16px 60px}.layout{display:flex;align-items:flex-start}section{display:none}section.on{display:block}
.grid{display:grid;gap:12px}.g4{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.g2{grid-template-columns:repeat(auto-fit,minmax(420px,1fr))}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 16px}
.card h3{margin:0 0 4px;font-size:12px;font-weight:600;color:var(--ink2);text-transform:uppercase;letter-spacing:.04em}
.big{font-size:24px;font-weight:650}.note{color:var(--ink2);font-size:12.5px}
h2{font-size:17px;margin:22px 0 4px}h2+p{margin-top:0;color:var(--ink2)}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:7px 8px;border-bottom:1px solid var(--grid);text-align:left;vertical-align:top}
th{color:var(--ink2);font-weight:600;font-size:12px}td.n,th.n{white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.tag{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--border);white-space:nowrap}
.tag i{width:8px;height:8px;border-radius:50%;display:inline-block}
.pos{color:var(--goodtxt)}.neg{color:var(--down)}
.chart{position:relative}.chart svg{display:block;width:100%;height:auto;overflow:visible}
.tip{position:absolute;pointer-events:none;background:var(--surface);border:1px solid var(--border);box-shadow:0 4px 14px rgba(0,0,0,.12);border-radius:8px;padding:6px 9px;font-size:12px;white-space:nowrap;display:none;z-index:3}
.tk{fill:var(--ink2);font-size:11px;font-variant-numeric:tabular-nums}.gl{stroke:var(--grid);stroke-width:1}
select,.btn{font:inherit;padding:5px 8px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--ink)}
.callout{border-left:3px solid var(--warn);padding:8px 12px;background:var(--surface);border-radius:6px;margin:10px 0;font-size:13px}
.callout.blue{border-color:var(--up)}ul.tight{margin:6px 0;padding-left:18px}ul.tight li{margin:3px 0}
.meter{height:8px;border-radius:4px;background:var(--neutral);position:relative;margin:8px 0 2px}.meter b{position:absolute;top:-4px;width:3px;height:16px;background:var(--ink);border-radius:2px}
.meter s{position:absolute;top:0;height:8px;border-left:1px dashed var(--ink2)}
.hscroll{overflow-x:auto}table.heat{border-collapse:separate;border-spacing:2px;width:100%;font-size:11.5px;font-variant-numeric:tabular-nums}table.heat th{font-size:11px;text-align:center;padding:4px 3px;border:0;white-space:nowrap}table.heat tr>th:first-child{text-align:right;padding-right:8px}
.hc{text-align:center;padding:6px 2px;border:0;border-radius:4px;min-width:42px;cursor:default}.hc.empty{background:transparent}.zH2{background:var(--zH2)!important;color:var(--zH2t)!important}.zH1{background:var(--zH1)!important;color:var(--zH1t)!important}.zL1{background:var(--zL1)!important;color:var(--zL1t)!important}.zL2{background:var(--zL2)!important;color:var(--zL2t)!important}.hc:hover{outline:2px solid var(--ink);outline-offset:-1px}.sep{border-left:8px solid transparent!important;background-clip:padding-box}
tr.foot th{color:var(--ink)}tr.foot:first-of-type td{border-top:2px solid var(--surface)}.vd{text-align:center;border:0;padding:4px 0}.hk{font-weight:400;color:var(--ink2);font-size:10px}
table.cal .hc{min-width:26px;padding:5px 0;font-size:10.5px;cursor:pointer}table.cal th{font-size:10px;padding:2px 0}.hc.rep{box-shadow:inset 0 0 0 2px var(--ink)}.btn.on{background:var(--ink);color:var(--surface)}.mbtn,.vbtn{cursor:pointer;font-size:12.5px}tr.clk{cursor:pointer}.btn.pfXn{margin-top:4px;padding:2px 9px;font-size:12px;font-weight:600;color:#fff;background:#dc2626;border-color:#dc2626;cursor:pointer}.btn.pfXn:hover{background:#b91c1c}tr.clk:hover td{background:var(--neutral)}
.tfd{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:0}table.td{font-variant-numeric:tabular-nums}table.td td{vertical-align:middle;padding:6px 7px}table.td td.hc{border-radius:4px;border:2px solid var(--surface);min-width:44px;font-weight:600}tr.sel td{background:var(--neutral)}.fbtn,.cbtn{cursor:pointer;font-size:12.5px}.fbar{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0 0;align-items:center}.capb{display:inline-block;font-size:10.5px;font-weight:600;padding:0 6px;border-radius:4px;border:1px solid var(--border);color:var(--ink)}.caph{font-weight:650;margin:10px 0 4px;font-size:13px}tr.dt>td{border-bottom:0}table.td{border:1px solid var(--tgrid)}table.td th{white-space:normal;line-height:1.2;vertical-align:bottom;padding:5px 4px}table.td td{padding:4px 5px}main table.td td:first-child{min-width:150px}main table.td td.hc{min-width:34px}
body.fit aside#side{display:none}body.fit main{padding:10px 8px 60px}body.fit table.td{font-size:11.5px}body.fit table.td .note{font-size:10.5px}body.fit table.td td{padding:3px 4px}body.fit table.td th{font-size:10.5px;padding:4px 3px}body.fit main table.td td:first-child{min-width:130px}body.fit main table.td td.hc{min-width:30px}table.td th,table.td td{border:1px solid var(--tgrid)}table.td tr:first-child th{border-bottom:1px solid var(--axis)}table.td td.hc{border:1px solid var(--tgrid)!important;border-radius:0}table.td tr.dt>td{border-left:0;border-right:0}.capb.capL,.capb.capM,.capb.capS{color:#fff;font-weight:700;border-color:transparent}.capL{background:#1f6fd1}.pflock{max-width:420px;margin:40px auto;text-align:center;padding:28px}.lk-ico{font-size:34px}.pfl-row{display:flex;gap:6px;justify-content:center;margin:12px 0 4px}.pfl-row input{flex:1;max-width:240px}.pinbox{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:50}.pinbox .card{width:min(380px,92vw)}.pinbox input{display:block;width:100%;box-sizing:border-box;margin-top:8px}.mask{letter-spacing:1px;color:var(--ink2)}.capM{background:#5b3fd6}.capS{background:#c2521a}th.srt{cursor:pointer;user-select:none}th.srt:hover,th.srt.on{color:var(--ink)}#rstat{max-width:260px}table.td .note{font-size:11.5px}table.td{font-size:12.5px}table.td td{padding:5px 6px}table.td td:first-child{min-width:175px}table.td td.hc{min-width:38px}tr.dt .card{position:sticky;left:0;max-width:calc(100vw - 80px)}
.hlegend{display:flex;align-items:center;gap:2px;font-size:11px;color:var(--ink2);margin:6px 0 10px}.hlegend i{width:26px;height:12px;display:inline-block;border-radius:2px}.hlegend span{margin:0 6px}

/* events sidebar */
aside#side{width:320px;flex:none;position:sticky;top:var(--hh,58px);height:calc(100vh - var(--hh,58px));overflow-y:auto;background:var(--surface);border-left:1px solid var(--border);padding:12px 14px 30px;font-size:13px}
body.noside aside#side{display:none}
@media (max-width:1199px){aside#side{display:none;position:fixed;right:0;top:var(--hh,58px);z-index:8;box-shadow:-8px 0 24px rgba(0,0,0,.18)}body.sideopen aside#side{display:block}}
#side .sh{display:flex;justify-content:space-between;align-items:center;font-size:15px}#side .sclose{padding:1px 7px;font-size:11px}
#side .nextb{margin:10px 0;padding:8px 10px;border-radius:8px;background:var(--page);border-left:4px solid var(--cc)}
#side .sctl{display:flex;gap:8px;align-items:center;justify-content:space-between;margin:8px 0}#side .sctl label{display:flex;gap:4px;align-items:center;cursor:pointer}
#side .scats{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}
.evc{font:inherit;font-size:12px;border:1px solid var(--border);background:transparent;color:var(--ink2);border-radius:999px;padding:2px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.evc i{width:9px;height:9px;border-radius:2px;background:var(--cc);opacity:.35}.evc.on{color:var(--ink);border-color:var(--cc)}.evc.on i{opacity:1}
.evd{position:sticky;top:-12px;background:var(--surface);padding:8px 0 4px;margin-top:6px;border-bottom:1px solid var(--grid);z-index:1}.evd.today b{color:var(--up)}
.ev{display:flex;gap:8px;padding:6px 0 6px 8px;border-left:3px solid var(--cc);margin:5px 0}.ev.go{cursor:pointer}.ev.go:hover{background:var(--neutral)}.ev.past{opacity:.5}
.evt{width:42px;flex:none;font-variant-numeric:tabular-nums;font-weight:600;font-size:12px}.evh{font-weight:550}.evb{min-width:0}
.cc{font-size:10.5px;font-weight:700;border:1px solid var(--border);border-radius:4px;padding:0 4px;margin-right:5px;color:var(--ink2)}
.imp{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:var(--ink2);font-weight:500;white-space:nowrap}.imp i{width:7px;height:7px;border-radius:50%;display:inline-block}
.sfoot{margin-top:14px;border-top:1px solid var(--grid);padding-top:8px}.sfoot a{color:var(--up)}
#evBtn.on{background:var(--ink);color:var(--surface)}
.lk{margin-bottom:14px;border-color:var(--up)}.lkbar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.lkw{position:relative;flex:1;min-width:280px;max-width:560px}.lkw input{width:100%;font-size:14px;padding:7px 10px}
.lks{display:none;position:absolute;left:0;right:0;top:100%;margin-top:3px;z-index:12;background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.16);max-height:380px;overflow:auto}
.lki{padding:6px 10px;cursor:pointer}.lki.on,.lki[data-s]:hover{background:var(--neutral)}
/* portfolio */
.pfbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:12px}.pfp{cursor:pointer}.pfsave{font-size:12px;color:var(--ink2)}.pfsave.warn{color:var(--crit)}
.pfcalc{margin-top:10px;padding:8px 10px;border-radius:6px;background:var(--neutral);font-size:13px}.pfcl{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.sepd{font-style:normal;color:var(--ink2)}
.pfadd{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px;align-items:end}.pfadd>label:first-child{grid-column:span 2}.pfadd select{font:inherit;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--ink)}.pfadd label{font-size:12px;color:var(--ink2);display:flex;flex-direction:column;gap:3px}.pfadd input{font:inherit;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--ink);min-width:0}
@media (max-width:900px){.pfadd{grid-template-columns:1fr 1fr}}
.hub{padding:4px 2px}.hubt{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0}.hubt .btn{cursor:pointer;font-size:12.5px}
.fi{display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--grid)}.fi .fd{width:92px;flex:none;font-size:12px;color:var(--ink2);font-variant-numeric:tabular-nums}.fi .fb{min-width:0;flex:1}.fi .ft{display:inline-block;font-size:11px;border-left:3px solid var(--cc);padding:0 6px;margin-right:6px;color:var(--ink2)}
.fi a{color:var(--ink)}.fi a:hover{color:var(--up)}.fi.new .fd::after{content:' • new';color:var(--up);font-weight:600}.fsym{font-weight:650;margin-right:6px}
.rrc{min-width:150px}.rrc svg{display:block}.pfedit input{font:inherit;width:100%;padding:3px 5px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--ink)}
/* Excel-style column filter & sort */
th.srt{white-space:nowrap}
.xf{border:1px solid var(--border);background:var(--surface);color:var(--ink2);border-radius:4px;width:17px;height:17px;padding:0;margin-left:4px;font-size:10px;cursor:pointer;vertical-align:-3px;display:inline-flex;align-items:center;justify-content:center}
.xf:hover{border-color:var(--ink2);color:var(--ink)}.xf.on{background:var(--up);color:#fff;border-color:var(--up)}
th.fon{color:var(--up);box-shadow:inset 0 -2px 0 var(--up)}
.xchips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 8px;font-size:12.5px}
.xcnt{font-weight:600;color:var(--up)}.xchip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--up);background:var(--band);border-radius:999px;padding:2px 3px 2px 10px}
.xchip.srt{border-color:var(--axis);background:var(--surface)}
.xx{border:0;background:transparent;color:var(--ink2);cursor:pointer;font-size:11px;padding:1px 5px;border-radius:999px}.xx:hover{background:var(--neutral);color:var(--ink)}.xclr{font-size:12px;padding:2px 9px;cursor:pointer}
.xm{position:fixed;z-index:30;width:300px;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);padding:8px;font-size:13px}
.xm .xi{display:flex;gap:8px;align-items:center;width:100%;text-align:left;border:0;background:transparent;color:var(--ink);padding:6px 8px;border-radius:6px;cursor:pointer;font:inherit}
.xm .xi:hover:not(:disabled){background:var(--neutral)}.xm .xi:disabled{color:var(--ink2);opacity:.55;cursor:default}.xm .xi b{width:34px;flex:none;text-align:center;font-size:11px;font-weight:600;color:var(--ink2)}
.xm hr{border:0;border-top:1px solid var(--grid);margin:6px 0}.xm .xh{font-weight:650;padding:2px 8px 6px}.xm .xh2{font-weight:600;padding:4px 8px 2px;font-size:12.5px}
.xm .xlist{max-height:230px;overflow:auto;border:1px solid var(--grid);border-radius:6px;padding:4px 8px;margin:6px 0}.xm .xlist label{display:flex;gap:7px;align-items:center;padding:2px 0;cursor:pointer}
.xm input[type=text]{font:inherit;padding:5px 7px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--ink);width:100%;min-width:0}
.xm .xc{display:flex;gap:6px;margin:5px 0}.xm .xc select{flex:1.4;min-width:0}.xm .xc input{flex:1}.xm .xj{display:flex;gap:14px;padding:0 8px;font-size:12.5px}.xm .xj label{display:flex;gap:4px;align-items:center}
.xm .xok{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}.xm .xerr{color:var(--down);font-size:12px;padding:0 8px}.xm .xfld{display:flex;gap:6px;align-items:center;padding:2px 8px 6px}
.live{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--ink2);margin-left:6px}.live select{font:inherit;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:6px;padding:1px 4px}
</style></head><body>
<header><h1>Nifty 50 Universe</h1><div><span class="px" id="hClose"></span> <span id="hChg"></span><div class="sub" id="hDate"></div></div>
<nav id="nav"></nav><button class="btn" id="refresh" title="Download the latest data and rebuild">⟳ Refresh</button><span class="sub" id="rstat"></span><span id="live"></span><button class="btn" id="fitBtn" title="Fit tables to the screen: hides the events panel and makes tables compact">⤢ Fit to screen</button><button class="btn" id="evBtn" title="Show / hide upcoming events">📅 Events</button><button class="btn" id="theme" title="Toggle theme">◐</button></header>
<div class="layout"><main>
<section id="today"></section><section id="td"></section><section id="pf"></section><section id="heat"></section><section id="scan"></section><section id="dates"></section><section id="years"></section><section id="rsi"></section><section id="season"></section><section id="tests"></section><section id="cal"></section>
</main><aside id="side" aria-label="Upcoming events"></aside></div>
<script src="scanner_hist.js"></script>
<script>
const D=${json};const F=D.F;
const $=s=>document.querySelector(s);const pct=(x,d=1)=>x==null||isNaN(x)?'–':(x>0&&d!==0?'+':'')+(x*100).toFixed(d)+'%';const pu=x=>x==null||isNaN(x)?'–':(x*100).toFixed(1)+'%';
const cls=x=>x>0?'pos':x<0?'neg':'';const fmt=x=>x==null?'–':Math.round(x).toLocaleString('en-IN');
const STATUS={good:['var(--good)','Bullish window'],warn:['var(--warn)','Caution'],neutral:['var(--ink2)','Neutral'],crit:['var(--crit)','Bearish']};
const tag=(k,label)=>'<span class="tag"><i style="background:'+STATUS[k][0]+'"></i>'+(label||STATUS[k][1])+'</span>';
// ---------- tabs ----------
const TABS=[['today','Today'],['td','Scanner'],['pf','Portfolio'],['heat','Heatmaps'],['scan','Date Scanner'],['dates','7 Turn Dates'],['years','Year Tables'],['rsi','RSI & Corrections'],['season','Seasonality'],['tests','Backtests'],['cal','Calendar']];
$('#nav').innerHTML=TABS.map(([id,l],k)=>'<button data-t="'+id+'"'+(k?'':' class="on"')+'>'+l+'</button>').join('');
const show=id=>{document.querySelectorAll('section').forEach(s=>s.classList.toggle('on',s.id===id));document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.t===id));history.replaceState(null,"","#"+id);scrollTo(0,0);draw[id]&&draw[id]();};
$('#nav').onclick=e=>{if(e.target.dataset.t)show(e.target.dataset.t)};
$('#theme').onclick=()=>{const r=document.documentElement;const dark=r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;r.dataset.theme=dark?'light':'dark';const cur=document.querySelector('section.on');draw[cur.id]&&draw[cur.id]();};
// ---------- refresh button ----------
$('#refresh').onclick=async()=>{const st=$('#rstat');if(location.protocol==='file:'){st.innerHTML='Open the dashboard with <b>Start_Dashboard.bat</b> to use this button (or double-click Refresh_Dashboard.bat).';return;}
  try{const r=await fetch((window.RESEARCH_API||'')+'/refresh',{method:'POST',headers:{'X-Dashboard':'1'}});if(!r.ok)throw 0;}catch(e){st.textContent='Refresh server not running – start Start_Dashboard.bat';return;}
  $('#refresh').disabled=true;const poll=async()=>{try{const s=await (await fetch((window.RESEARCH_API||'')+'/status')).json();st.textContent=s.running?'Refreshing: '+s.step+' ('+s.elapsed+'s)…':s.error?'Refresh failed: '+s.error:'Done – reloading';if(s.running)return setTimeout(poll,1500);$('#refresh').disabled=false;if(!s.error)setTimeout(()=>location.reload(),600);}catch(e){setTimeout(poll,2000);}};poll();};
// ---------- chart helpers (SVG, one y-axis each, hover tooltips) ----------
function lineChart(el,o){ // o:{x:[labels],y:[vals],h,fmt,refs:[{y,label}],band:[lo,hi],marks:[{i,label,up}],log,color}
  const W=Math.max(el.clientWidth,320),H=o.h||240,m={l:52,r:14,t:10,b:24},iw=W-m.l-m.r,ih=H-m.t-m.b;
  const ys=o.y.filter(v=>v!=null);let lo=Math.min(...ys,...(o.refs||[]).map(r=>r.y)),hi=Math.max(...ys,...(o.refs||[]).map(r=>r.y));if(o.yr){lo=o.yr[0];hi=o.yr[1];}
  const pad=(hi-lo)*.06;if(!o.yr){lo-=pad;hi+=pad;}const T=v=>o.log?Math.log(v):v;
  const X=i=>m.l+i/(o.y.length-1)*iw,Y=v=>m.t+ih-(T(v)-T(lo))/(T(hi)-T(lo))*ih;
  let s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+(o.label||'')+'">';
  const ticks=o.ticks||Array.from({length:5},(_,k)=>o.log?Math.exp(T(lo)+(T(hi)-T(lo))*k/4):lo+(hi-lo)*k/4);
  ticks.forEach(v=>{s+='<line class="gl" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'"/><text class="tk" x="'+(m.l-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+(o.fmt||fmt)(v)+'</text>';});
  if(o.band)s+='<rect x="'+m.l+'" width="'+iw+'" y="'+Y(o.band[1])+'" height="'+(Y(o.band[0])-Y(o.band[1]))+'" fill="var(--band)"/>';
  (o.refs||[]).forEach(r=>{s+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(r.y)+'" y2="'+Y(r.y)+'" stroke="var(--ink2)" stroke-dasharray="4 4"/><text class="tk" x="'+(W-m.r)+'" y="'+(Y(r.y)-4)+'" text-anchor="end">'+r.label+'</text>';});
  const nx=Math.min(6,o.x.length);for(let k=0;k<nx;k++){const i=Math.round(k*(o.x.length-1)/(nx-1));s+='<text class="tk" x="'+X(i)+'" y="'+(H-6)+'" text-anchor="'+(k===0?'start':k===nx-1?'end':'middle')+'">'+o.x[i].slice(0,o.xl||7)+'</text>';}
  let d='';o.y.forEach((v,i)=>{if(v==null)return;d+=(d?'L':'M')+X(i).toFixed(1)+','+Y(v).toFixed(1);});
  s+='<path d="'+d+'" fill="none" stroke="'+(o.color||'var(--up)')+'" stroke-width="2" stroke-linejoin="round"/>';
  (o.marks||[]).forEach(mk=>{const v=o.y[mk.i];if(v==null)return;s+='<circle cx="'+X(mk.i)+'" cy="'+Y(v)+'" r="4.5" fill="'+(mk.up?'var(--up)':'var(--down)')+'" stroke="var(--surface)" stroke-width="2"/>';if(mk.label)s+='<text class="tk" x="'+X(mk.i)+'" y="'+(Y(v)+(mk.label==='H'?-9:17))+'" text-anchor="middle">'+mk.label+'</text>';});
  s+='<line id="xh" y1="'+m.t+'" y2="'+(m.t+ih)+'" stroke="var(--axis)" style="display:none"/><circle id="xd" r="4" fill="'+(o.color||'var(--up)')+'" stroke="var(--surface)" stroke-width="2" style="display:none"/>';
  s+='<rect x="'+m.l+'" y="'+m.t+'" width="'+iw+'" height="'+ih+'" fill="transparent" class="hit"/></svg><div class="tip"></div>';
  el.innerHTML=s;const svg=el.querySelector('svg'),tip=el.querySelector('.tip'),xh=svg.querySelector('#xh'),xd=svg.querySelector('#xd');
  svg.querySelector('.hit').onmousemove=e=>{const b=svg.getBoundingClientRect(),sx=(e.clientX-b.left)*W/b.width;const i=Math.max(0,Math.min(o.y.length-1,Math.round((sx-m.l)/iw*(o.y.length-1))));const v=o.y[i];if(v==null)return;
    xh.setAttribute('x1',X(i));xh.setAttribute('x2',X(i));xh.style.display='';xd.setAttribute('cx',X(i));xd.setAttribute('cy',Y(v));xd.style.display='';
    tip.innerHTML='<b>'+o.x[i]+'</b><br>'+(o.name||'Value')+': '+(o.tfmt||o.fmt||fmt)(v)+(o.extra?o.extra(i):'');tip.style.display='block';const px=X(i)*b.width/W;tip.style.left=Math.min(px+12,b.width-tip.offsetWidth-4)+'px';tip.style.top=(Y(v)*b.height/H-40)+'px';};
  svg.querySelector('.hit').onmouseleave=()=>{tip.style.display='none';xh.style.display='none';xd.style.display='none';};
}
function barChart(el,o){ // o:{labels,vals,fmt,h,ref,tip:i=>html}
  const W=Math.max(el.clientWidth,320),H=o.h||220,m={l:46,r:10,t:12,b:24},iw=W-m.l-m.r,ih=H-m.t-m.b;
  let lo=Math.min(0,...o.vals),hi=Math.max(0,...o.vals);const raw=(hi-lo)/4,mag=Math.pow(10,Math.floor(Math.log10(raw))),st=[1,2,2.5,5,10].map(f=>f*mag).find(f=>f>=raw);lo=Math.floor(lo/st)*st;hi=Math.ceil(hi/st)*st;const nt=Math.round((hi-lo)/st);const Y=v=>m.t+ih-(v-lo)/(hi-lo)*ih;
  const bw=iw/o.vals.length,gap=Math.max(2,bw*.28);let s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+(o.label||'')+'">';
  for(let k=0;k<=nt;k++){const v=lo+st*k;s+='<line class="gl" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'"/><text class="tk" x="'+(m.l-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+o.fmt(v)+'</text>';}
  o.vals.forEach((v,i)=>{const x=m.l+i*bw+gap/2,w=bw-gap,y0=Y(0),y1=Y(v),top=Math.min(y0,y1),h=Math.max(1,Math.abs(y1-y0)),r=Math.min(4,w/2,h);
    const c=o.color?o.color(v,i):(v>=0?'var(--up)':'var(--down)');
    const p=v>=0?'M'+x+','+(top+h)+'V'+(top+r)+'Q'+x+','+top+' '+(x+r)+','+top+'H'+(x+w-r)+'Q'+(x+w)+','+top+' '+(x+w)+','+(top+r)+'V'+(top+h)+'Z':'M'+x+','+top+'V'+(top+h-r)+'Q'+x+','+(top+h)+' '+(x+r)+','+(top+h)+'H'+(x+w-r)+'Q'+(x+w)+','+(top+h)+' '+(x+w)+','+(top+h-r)+'V'+top+'Z';
    s+='<path d="'+p+'" fill="'+c+'"/><rect data-i="'+i+'" x="'+(m.l+i*bw)+'" y="'+m.t+'" width="'+bw+'" height="'+ih+'" fill="transparent"/><text class="tk" x="'+(x+w/2)+'" y="'+(H-6)+'" text-anchor="middle">'+o.labels[i]+'</text>';});
  s+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(0)+'" y2="'+Y(0)+'" stroke="var(--axis)"/>';
  if(o.ref!=null)s+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(o.ref)+'" y2="'+Y(o.ref)+'" stroke="var(--ink2)" stroke-dasharray="4 4"/><text class="tk" x="'+(W-m.r)+'" y="'+(Y(o.ref)-4)+'" text-anchor="end">'+o.refLabel+'</text>';
  el.innerHTML=s+'</svg><div class="tip"></div>';const svg=el.querySelector('svg'),tip=el.querySelector('.tip');
  svg.onmousemove=e=>{const i=e.target.dataset.i;if(i==null){tip.style.display='none';return;}const b=svg.getBoundingClientRect();tip.innerHTML=o.tip(+i);tip.style.display='block';tip.style.left=Math.min(e.clientX-b.left+12,b.width-tip.offsetWidth-4)+'px';tip.style.top=(e.clientY-b.top-44)+'px';};
  svg.onmouseleave=()=>tip.style.display='none';
}
// ---------- derived ----------
const C=F.current;const verdict=b=>{const rec=b.recent.length?b.recent.filter(r=>r.fwd>0).length/b.recent.length:null;
  if(b.fwd>=0.02&&b.up>=0.65)return['good','Bullish window'];if(b.fwd<0||b.up<0.5||(rec!=null&&rec<0.5))return['warn','Caution'];return['neutral','Neutral'];};
const byName=Object.fromEntries(F.sevenDates.byDate.map(b=>[b.name,b]));const oos=Object.fromEntries(F.sevenDates.oos.map(b=>[b.name,b]));
$('#hClose').textContent=fmt(C.close);$('#hChg').innerHTML='<span class="'+cls(C.chg1d)+'">'+pct(C.chg1d,2)+'</span> · YTD <span class="'+cls(C.ytd)+'">'+pct(C.ytd)+'</span>';
$('#hDate').textContent='Close of '+C.date+' · data refreshed '+F.generated.slice(0,16).replace('T',' ')+' UTC';
const draw={};
// ---------- TODAY ----------
(()=>{const trend=C.close>C.sma50&&C.sma50>C.sma200?['good','Uptrend']:C.close<C.sma50&&C.sma50<C.sma200?['crit','Downtrend']:['neutral','Mixed'];
 const nxt=F.upcoming[0],nb=byName[nxt.name],v=verdict(nb);const cm=new Date(C.date).getUTCMonth();const ms=F.months[cm];
 const mPhase=C.mRSI>=60?['good','Bull phase (≥60)']:C.mRSI>=50?['neutral','Below 60 – no bull phase']:['warn','Weak (<50)'];
 const wS=C.wState==='Bull'?['good','Bullish range-shift']:C.wState==='Bear'?['crit','Bearish range-shift']:['neutral','Neutral'];
 const lastCorr=F.corrections[F.corrections.length-1];
 const meter=(v)=>'<div class="meter"><s style="left:40%"></s><s style="left:60%"></s><b style="left:calc('+Math.max(0,Math.min(100,v))+'% - 1px)"></b></div><div class="note" style="display:flex;justify-content:space-between"><span>0</span><span>40</span><span>60</span><span>100</span></div>';
 $('#today').innerHTML='<div class="grid g4">'+
 '<div class="card"><h3>Trend (DMA)</h3><div class="big">'+fmt(C.close)+'</div>'+tag(trend[0],trend[1])+'<div class="note" style="margin-top:6px">20-DMA '+fmt(C.sma20)+' · 50-DMA '+fmt(C.sma50)+' · 200-DMA '+fmt(C.sma200)+'<br>All-time closing high '+fmt(C.ath)+' ('+C.athDate+') · '+pct(C.close/C.ath-1)+'</div></div>'+
 '<div class="card"><h3>Weekly RSI (range shift)</h3><div class="big">'+C.wRSI.toFixed(1)+'</div>'+tag(wS[0],wS[1])+meter(C.wRSI)+'<div class="note">Weekly close &lt; <b>'+fmt(C.levels.wRSI60)+'</b> → RSI loses 60 · &lt; <b>'+fmt(C.levels.wRSI40)+'</b> → loses 40</div></div>'+
 '<div class="card"><h3>Monthly RSI (bull-phase rule)</h3><div class="big">'+C.mRSI.toFixed(1)+'</div>'+tag(mPhase[0],mPhase[1])+meter(C.mRSI)+'<div class="note">Month-end close ≥ <b>'+fmt(C.levels.mRSI60)+'</b> → monthly RSI back above 60 (new bull phase per the slides)</div></div>'+
 '<div class="card"><h3>Next turn date</h3><div class="big">'+nxt.name+' <span class="note">in '+nxt.daysAway+' days</span></div>'+tag(v[0],v[1])+'<div class="note" style="margin-top:6px">'+nxt.kind+' · since 2000: avg 20-day '+pct(nb.fwd)+', up '+pct(nb.up,0)+' of years, turn within ±5 sessions '+pct(nb.pivotHit,0)+' (random days: '+pct(F.sevenDates.all.base.pivotHit,0)+')</div></div>'+
 '</div><div class="grid g2" style="margin-top:12px">'+
 '<div class="card"><h3>Price – last 400 sessions (5% swing pivots marked)</h3><div class="chart" id="cPrice"></div></div>'+
 '<div class="card"><h3>Daily RSI(14) – 40/60 zone shaded</h3><div class="chart" id="cRsi"></div></div></div>'+
 '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>Correction status</h3><p style="margin:4px 0">Latest 10%+ decline: <b>'+lastCorr.high+' → '+lastCorr.low+'</b> ('+fmt(lastCorr.hi)+' → '+fmt(lastCorr.lo)+', '+pct(-lastCorr.fall)+', '+lastCorr.sessions+' sessions). Lowest monthly RSI <b>'+lastCorr.mRsiLow+'</b> → class: <b>'+lastCorr.cls+'</b>.</p><p class="note">Slide classes: green “retracement” = monthly RSI held above ~50; purple “reversal” = RSI 40–50 (2010-11, 2015-16 type); blue “recession” = RSI &lt;40 (2008, 2020).</p></div>'+
 '<div class="card"><h3>This month (seasonality since 2000)</h3><p style="margin:4px 0"><b>'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][cm]+'</b>: avg '+pct(ms.avg)+', up in '+pct(ms.up,0)+' of years, avg absolute move '+pu(ms.absAvg)+'.</p><p class="note">Next month: '+(()=>{const n=F.months[(cm+1)%12];return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][(cm+1)%12]+' avg '+pct(n.avg)+', up '+pct(n.up,0)+' of years';})()+'</p></div></div>'+
 '<div class="callout blue"><b>Signal summary (auto):</b> '+[
   C.close>C.sma200?'Price above 200-DMA (primary trend up).':'Price below 200-DMA (primary trend down).',
   C.wState==='Bull'?'Weekly RSI is in a bullish range shift – dips toward weekly RSI 40–50 are buyable while '+fmt(C.levels.wRSI40)+' holds.':'Weekly RSI not in bullish range.',
   C.mRSI>=60?'Monthly RSI ≥ 60 – bull phase active.':'Monthly RSI below 60 – a month-end close above '+fmt(C.levels.mRSI60)+' is the trigger for a new bull phase.',
   'Next date '+nxt.name+' ('+nxt.date+'): '+v[1].toLowerCase()+'.'].join(' ')+'</div>';
 draw.today=()=>{const x=F.daily.map(d=>d[0]);const pv=F.pivots5.map(p=>({i:x.indexOf(p.d),up:p.type==='L',label:p.type==='H'?'H':'L'})).filter(p=>p.i>=0);
  lineChart($('#cPrice'),{x,y:F.daily.map(d=>d[1]),name:'Close',marks:pv.map(p=>({...p,up:p.up})),label:'NIFTY close, last 400 sessions'});
  lineChart($('#cRsi'),{x,y:F.daily.map(d=>d[2]),name:'RSI',yr:[10,90],ticks:[20,40,60,80],band:[40,60],refs:[{y:60,label:'60'},{y:40,label:'40'}],fmt:v=>v.toFixed(0),tfmt:v=>v.toFixed(1),label:'Daily RSI 14'});};
})();
// ---------- HEATMAPS ----------
(()=>{const MN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const POS=['#dbe9fb','#9dc8f7','#519ced','#2370cd','#0f4a96'],NEG=['#fde0e0','#f7a8a8','#ef6b6b','#d63a3b','#9e2223'];
 const cell=(v,cap,tip,extra)=>{if(v==null||isNaN(v))return '<td class="hc empty"></td>';const k=Math.min(4,Math.floor(Math.abs(v)/cap*5));const bg=(v>=0?POS:NEG)[k];
   return '<td class="hc" style="background:'+bg+';color:'+(k>=3?'#fff':'#191919')+'" data-tip="'+tip+'">'+(v*100).toFixed(1)+(extra||'')+'</td>';};
 const legend=cap=>'<div class="hlegend"><span>'+pct(-cap,0)+' or worse</span>'+NEG.slice().reverse().map(c=>'<i style="background:'+c+'"></i>').join('')+POS.map(c=>'<i style="background:'+c+'"></i>').join('')+'<span>'+pct(cap,0)+' or better</span></div>';
 const stat=(a,f)=>{const v=a.filter(x=>x!=null);return v.length?f(v):null;};const avg=a=>stat(a,v=>v.reduce((s,x)=>s+x,0)/v.length);const upr=a=>stat(a,v=>v.filter(x=>x>0).length/v.length);
 // month x year
 const g={};F.monthGrid.forEach(x=>{const[y,m]=x.ym.split('-');(g[y]=g[y]||{})[+m]=x.r;});const yrs=Object.keys(g).filter(y=>y>='2000').sort().reverse();const yr=Object.fromEntries(F.years.map(y=>[y.y,y]));
 let t1='<table class="heat"><tr><th>Year</th>'+MN.map(m=>'<th>'+m+'</th>').join('')+'<th class="sep">Year</th></tr>';
 yrs.forEach(y=>{t1+='<tr><th>'+y+'</th>'+MN.map((m,i)=>{const v=g[y][i+1];const partial=y===F.lastDate.slice(0,4)&&i+1===+F.lastDate.slice(5,7);return cell(v,0.08,m+' '+y+': '+pct(v)+(partial?' (month to date)':''),partial?'*':'');}).join('')+(yr[y]?cell(yr[y].r,0.4,y+' full year: '+pct(yr[y].r)+(yr[y].partial?' (YTD)':'')).replace('class="hc"','class="hc sep"'):'<td></td>')+'</tr>';});
 const col=i=>yrs.filter(y=>!(y===F.lastDate.slice(0,4)&&i+1===+F.lastDate.slice(5,7))).map(y=>g[y][i+1]);
 t1+='<tr class="foot"><th>Average</th>'+MN.map((m,i)=>cell(avg(col(i)),0.04,m+' average since 2000: '+pct(avg(col(i))))).join('')+'<td class="sep"></td></tr>';
 t1+='<tr class="foot"><th>Up %</th>'+MN.map((m,i)=>{const u=upr(col(i));return '<td class="hc" style="background:'+(u>=0.6?POS[1]:u<0.5?NEG[1]:'var(--neutral)')+';color:#191919" data-tip="'+m+': up in '+Math.round(u*100)+'% of years">'+Math.round(u*100)+'</td>';}).join('')+'<td class="sep"></td></tr></table>';
 // 7 dates x year
 const names=F.sevenDates.byDate.map(b=>b.name);const ys2=Object.keys(F.yearTables).sort().reverse();
 let t2='<table class="heat"><tr><th>Year</th>'+names.map(n=>'<th>'+n+'<div class="hk">'+byName[n].kind+'</div></th>').join('')+'</tr>';
 ys2.forEach(y=>{t2+='<tr><th>'+y+'</th>'+names.map(n=>{const r=F.yearTables[y].find(e=>e.date===n);if(!r||r.fwd20==null)return '<td class="hc empty"></td>';const mk=r.pivot?(r.type==='Top'?' ▼':' ▲'):'';
   return cell(r.fwd20,0.08,n+' '+y+' ('+r.tradeDate+'): next 20 sessions '+pct(r.fwd20)+(r.pivot?' · nearest '+r.type.toLowerCase()+' '+r.pivot+' ('+r.view+' '+pct(r.move)+' in '+r.sessions+' sessions)':' · no 5% pivot within ±10 sessions'),mk);}).join('')+'</tr>';});
 const colD=n=>ys2.map(y=>{const r=F.yearTables[y].find(e=>e.date===n);return r?r.fwd20:null;});
 t2+='<tr class="foot"><th>Average</th>'+names.map(n=>cell(avg(colD(n)),0.04,n+' average 20-session return: '+pct(avg(colD(n))))).join('')+'</tr>';
 t2+='<tr class="foot"><th>Up %</th>'+names.map(n=>{const u=upr(colD(n));return '<td class="hc" style="background:'+(u>=0.65?POS[1]:u<0.5?NEG[1]:'var(--neutral)')+';color:#191919" data-tip="'+n+': up in '+Math.round(u*100)+'% of years">'+Math.round(u*100)+'</td>';}).join('')+'</tr>';
 t2+='<tr class="foot"><th>Verdict</th>'+names.map(n=>{const v=verdict(byName[n]);return '<td class="vd">'+tag(v[0],v[1].replace(' window',''))+'</td>';}).join('')+'</tr></table>';
 $('#heat').innerHTML='<h2>Heatmaps – the whole history at a glance</h2><p>Blue = up, red = down; darker = bigger move. Hover any cell for details. Numbers are % returns.</p>'+
 '<div class="card hwrap"><h3>Turn dates × year – return over the next 20 sessions after each date</h3>'+legend(0.08)+'<div class="hscroll">'+t2+'</div><p class="note">▲ = a 5% swing <b>bottom</b> within ±10 sessions of the date, ▼ = a swing <b>top</b>. Pre-Sep-2007 rows use the SENSEX proxy.</p></div>'+
 '<div class="card hwrap" style="margin-top:12px"><h3>Monthly returns × year</h3>'+legend(0.08)+'<div class="hscroll">'+t1+'</div><p class="note">Year column uses a wider scale (±40%). * = current month, month to date (excluded from averages). Up % cells: blue ≥ 60%, red &lt; 50%.</p></div><div class="tip" id="htip"></div>';
 const tip=$('#htip');$('#heat').onmousemove=e=>{const d=e.target.dataset&&e.target.dataset.tip;if(!d){tip.style.display='none';return;}tip.textContent=d;tip.style.display='block';tip.style.position='fixed';tip.style.left=Math.min(e.clientX+14,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(e.clientY+16)+'px';};
 $('#heat').onmouseleave=()=>tip.style.display='none';
})();
// ---------- DATE SCANNER & MONTHLY MOVEMENT ----------
(()=>{const S=F.calendarScan,DT=S.dates,MN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const POS=['#dbe9fb','#9dc8f7','#519ced','#2370cd','#0f4a96'],NEG=['#fde0e0','#f7a8a8','#ef6b6b','#d63a3b','#9e2223'],SEQ=['#e3effd','#cce3fd','#9dc8f7','#6aabf1','#338ced','#2370cd','#1757ac','#0e3d7e'];
 const dv=(v,cap)=>{const k=Math.min(4,Math.floor(Math.abs(v)/cap*5));return[(v>=0?POS:NEG)[k],k>=3?'#fff':'#191919'];};
 const sq=(v,edges)=>{let k=0;while(k<edges.length&&v>=edges[k])k++;return[SEQ[k],k>=4?'#fff':'#191919'];};
 const fmtD=k=>{const[m,d]=k.split('-');return (+d)+' '+MN[+m-1];};
 const arrow=r=>r==null?'<span class="note">·</span>':r>0?'<b class="pos">▲</b>':'<b class="neg">▼</b>';
 const METRICS={
  up:{label:'Up % (direction)',val:d=>d.up,col:d=>d.n<8?['transparent','var(--ink2)']:dv(d.up-S.baseUp,0.3),txt:d=>d.n<8?'':Math.round(d.up*100),leg:'red = falls more often · blue = rises more often (all-days '+Math.round(S.baseUp*100)+'%)'},
  avg:{label:'Avg day return',val:d=>d.avg,col:d=>dv(d.avg,0.012),txt:d=>(d.avg*100).toFixed(1),leg:'average % change on that date'},
  move:{label:'Movement (median |move|)',val:d=>d.medAbs,col:d=>sq(d.medAbs,[.004,.006,.008,.01,.012,.015,.02]),txt:d=>(d.medAbs*100).toFixed(1),leg:'typical size of the day move, up or down (all-days avg '+(S.baseAbs*100).toFixed(2)+'%)'},
  range:{label:'Day range (high–low)',val:d=>d.range,col:d=>sq(d.range,[.01,.012,.014,.016,.018,.021,.025]),txt:d=>(d.range*100).toFixed(1),leg:'average intraday high-to-low range %'},
  f5:{label:'Next 5 sessions',val:d=>d.f5avg,col:d=>dv(d.f5avg,0.025),txt:d=>(d.f5avg*100).toFixed(1),leg:'% move from the prior close through the next 5 sessions'},
  piv:{label:'Turn clusters',val:d=>d.pivots,col:d=>sq(d.pivots,[2,3,4,5,6,7,8]),txt:d=>d.pivots,leg:'number of 5% swing highs/lows within ±3 days of the date, 2000–'+S.years[1]+' (expected ≈ '+S.pivExpected.toFixed(1)+')'}};
 let metric='up';
 const grid=()=>{const M=METRICS[metric];let t='<table class="heat cal"><tr><th></th>'+Array.from({length:31},(_,i)=>'<th>'+(i+1)+'</th>').join('')+'</tr>';
  for(let m=1;m<=12;m++){t+='<tr><th>'+MN[m-1]+'</th>';for(let d=1;d<=31;d++){const x=DT.find(z=>z.m===m&&z.d===d);if(!x){t+='<td class="hc empty"></td>';continue;}const[c,tc]=M.col(x);
    const star=x.oosHolds&&x.n>=15&&(x.up>=0.75||x.up<=0.3)?' rep':'';t+='<td class="hc'+star+'" data-k="'+x.key+'" style="background:'+c+';color:'+tc+'">'+M.txt(x)+'</td>';}t+='</tr>';}
  $('#calGrid').innerHTML=t+'</table>';$('#calLeg').textContent=M.leg;};
 const detail=k=>{const x=DT.find(z=>z.key===k);if(!x)return;const ys=x.years.slice().reverse();
  $('#calDet').innerHTML='<h3>'+fmtD(k)+' – every year since '+S.years[0]+'</h3><div class="grid g4" style="margin:6px 0 10px">'+
   '<div><div class="note">Closed up</div><div class="big">'+(x.n?Math.round(x.up*100)+'%':'–')+'</div><div class="note">of '+x.n+' years it was a trading day</div></div>'+
   '<div><div class="note">Avg / median move</div><div class="big">'+pct(x.avg,2)+'</div><div class="note">typical size '+pu(x.medAbs)+' · biggest ▲'+pu(x.maxUp)+' ▼'+pu(-x.maxDn)+'</div></div>'+
   '<div><div class="note">2000–14 → 2015+ up %</div><div class="big">'+(x.upTrain==null?'–':Math.round(x.upTrain*100))+' → '+(x.upTest==null?'–':Math.round(x.upTest*100))+'</div><div class="note">'+(x.oosHolds?'pattern held in the later period':'pattern did not hold / too few years')+'</div></div>'+
   '<div><div class="note">Next 5 sessions</div><div class="big">'+pct(x.f5avg)+'</div><div class="note">up '+Math.round(x.f5up*100)+'% of '+x.f5n+' years · turns nearby: '+x.pivots+' ('+x.tops+' tops / '+x.bottoms+' bottoms)</div></div></div>'+
   '<div class="hscroll"><table class="heat"><tr><th>Year</th>'+ys.map(y=>'<th>'+String(y.y).slice(2)+'</th>').join('')+'</tr><tr><th>Day</th>'+ys.map(y=>{if(y.r1==null)return '<td class="hc empty note" title="holiday/weekend">–</td>';const[c,tc]=dv(y.r1,0.02);return '<td class="hc" style="background:'+c+';color:'+tc+'" data-tip="'+y.y+': '+pct(y.r1,2)+'">'+(y.r1*100).toFixed(1)+'</td>';}).join('')+'</tr>'+
   '<tr><th>5 sess.</th>'+ys.map(y=>{if(y.r5==null)return '<td class="hc empty"></td>';const[c,tc]=dv(y.r5,0.05);return '<td class="hc" style="background:'+c+';color:'+tc+'" data-tip="'+y.y+' next 5 sessions: '+pct(y.r5)+'">'+(y.r5*100).toFixed(1)+'</td>';}).join('')+'</tr></table></div><p class="note">Day = that date’s % change (– = market closed). 5 sess. = from the prior close through the next 5 sessions (holidays roll to the next session).</p>';};
 // repeating dates table
 const rep=DT.filter(x=>x.oosHolds&&x.n>=15&&(x.up>=0.75||x.up<=0.3)).sort((a,b)=>a.p-b.p);
 const repT='<table><tr><th>Date</th><th>Direction</th><th class="n">Up %</th><th class="n">Avg</th><th class="n">Typical size</th><th class="n">2000–14</th><th class="n">2015+</th><th>Last 10 years (old → new)</th><th class="n">Next 5 sess.</th></tr>'+rep.map(x=>'<tr data-k="'+x.key+'" class="clk"><td><b>'+fmtD(x.key)+'</b></td><td>'+(x.up>=0.5?tag('good','Up day'):tag('crit','Down day'))+'</td><td class="n">'+Math.round(x.up*100)+'% <span class="note">of '+x.n+'</span></td><td class="n '+cls(x.avg)+'">'+pct(x.avg,2)+'</td><td class="n">'+pu(x.medAbs)+'</td><td class="n">'+Math.round(x.upTrain*100)+'%</td><td class="n">'+Math.round(x.upTest*100)+'%</td><td style="letter-spacing:2px">'+x.years.filter(y=>y.r1!=null).slice(-10).map(y=>arrow(y.r1)).join('')+'</td><td class="n '+cls(x.f5avg)+'">'+pct(x.f5avg)+'</td></tr>').join('')+'</table>';
 const win=DT.filter(x=>x.f5p<0.02).sort((a,b)=>a.m-b.m||a.d-b.d);
 const winT='<table><tr><th>Start date</th><th class="n">Avg next 5 sessions</th><th class="n">Up %</th><th class="n">Years</th></tr>'+win.map(x=>'<tr data-k="'+x.key+'" class="clk"><td><b>'+fmtD(x.key)+'</b></td><td class="n '+cls(x.f5avg)+'">'+pct(x.f5avg)+'</td><td class="n">'+Math.round(x.f5up*100)+'%</td><td class="n">'+x.f5n+'</td></tr>').join('')+'</table>';
 const turns=DT.filter(x=>x.pivots>=8).sort((a,b)=>a.m-b.m||a.d-b.d);
 const turnT='<table><tr><th>Date (±3 days)</th><th class="n">Turns</th><th class="n">Tops</th><th class="n">Bottoms</th><th>Mostly</th></tr>'+turns.map(x=>'<tr data-k="'+x.key+'" class="clk"><td><b>'+fmtD(x.key)+'</b></td><td class="n">'+x.pivots+'</td><td class="n">'+x.tops+'</td><td class="n">'+x.bottoms+'</td><td>'+(x.tops>=x.bottoms+3?tag('crit','Tops'):x.bottoms>=x.tops+3?tag('good','Bottoms'):tag('neutral','Both'))+'</td></tr>').join('')+'</table>';
 // monthly total movement heatmap
 const MM=F.monthMove,MA=F.monthMoveAvg,g={};MM.forEach(x=>{const[y,m]=x.ym.split('-');(g[y]=g[y]||{})[+m]=x;});const yrs=Object.keys(g).sort().reverse();
 let mvMode='total';
 const mvGrid=()=>{const E={total:[.04,.06,.08,.10,.13,.18,.25],up:[.02,.03,.045,.06,.08,.11,.15],dn:[.02,.03,.045,.06,.08,.11,.15]}[mvMode];
  let t='<table class="heat"><tr><th>Year</th>'+MN.map(m=>'<th>'+m+'</th>').join('')+'</tr>';
  yrs.forEach(y=>{t+='<tr><th>'+y+'</th>'+MN.map((mn,i)=>{const x=g[y][i+1];if(!x)return '<td class="hc empty"></td>';const v=x[mvMode];const[c,tc]=sq(v,E);
   const tipTxt=mn+' '+y+(x.partial?' (month to date)':'')+': total movement '+pu(x.total)+' = '+(x.first==='down'?'down '+pu(x.dn)+' (low '+x.loD+') then up '+pu(x.up)+' (high '+x.hiD+')':'up '+pu(x.up)+' (high '+x.hiD+') then down '+pu(x.dn)+' (low '+x.loD+')')+' · net close '+pct(x.net);
   return '<td class="hc" style="background:'+c+';color:'+tc+'" data-tip="'+tipTxt+'">'+(v*100).toFixed(1)+(x.partial?'*':'')+'</td>';}).join('')+'</tr>';});
  t+='<tr class="foot"><th>Average</th>'+MA.map(a=>{const v=a[mvMode];const[c,tc]=sq(v,E);return '<td class="hc" style="background:'+c+';color:'+tc+'">'+(v*100).toFixed(1)+'</td>';}).join('')+'</tr>';
  t+='<tr class="foot"><th>Fell first</th>'+MA.map(a=>'<td class="hc" style="background:var(--neutral);color:var(--ink)" data-tip="Low came before the high in '+Math.round(a.downFirst*100)+'% of years">'+Math.round(a.downFirst*100)+'%</td>').join('')+'</tr></table>';
  $('#mvGrid').innerHTML=t;};
 const big=MA.reduce((b,a,i)=>a.total>MA[b].total?i:b,0),small=MA.reduce((b,a,i)=>a.total<MA[b].total?i:b,0);
 $('#scan').innerHTML='<h2>Date scanner – does any calendar date repeat?</h2><p>Every date from 1 Jan to 31 Dec, tested on '+S.years[0]+'–'+S.years[1]+'. Click any cell for its year-by-year history.</p>'+
 '<div class="callout"><b>Honest check first:</b> with 366 dates, chance alone gives about <b>'+Math.round(S.chanceExtremeDates)+'</b> dates that rise or fall in ≥75% of years; the data has <b>'+S.realExtremeDates+'</b>. So most “magic dates” are luck – no single date survives a multiple-testing correction. What deserves attention: dates whose pattern held in <i>both</i> 2000–14 and 2015+ (outlined cells), and multi-day <b>windows</b> where neighbouring dates agree.</div>'+
 '<div class="card hwrap"><div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px"><b style="margin-right:6px">Colour by:</b>'+Object.entries(METRICS).map(([k,v])=>'<button class="btn mbtn'+(k===metric?' on':'')+'" data-m="'+k+'">'+v.label+'</button>').join('')+'</div><div class="note" id="calLeg"></div><div class="hscroll" id="calGrid"></div><p class="note">Outlined cell = repeated in the same direction in both periods (≥75% or ≤30% up overall, 15+ years). Blank = needs 8+ years.</p></div>'+
 '<div class="card" style="margin-top:12px" id="calDet"><p class="note">Click a date in the grid or the tables to see every year.</p></div>'+
 '<div class="grid g2" style="margin-top:12px"><div class="card" style="overflow-x:auto"><h3>Dates that repeated in both periods</h3>'+repT+'</div>'+
 '<div><div class="card" style="overflow-x:auto"><h3>Strong 5-session windows (p &lt; 0.02)</h3>'+winT+'<p class="note">Neighbouring dates agreeing (e.g. 22–26 Nov, 24–26 Jun, 25–26 Dec) is more convincing than one lone date.</p></div>'+
 '<div class="card" style="overflow-x:auto;margin-top:12px"><h3>Turn clusters (8+ swing turns within ±3 days)</h3>'+turnT+'<p class="note">Expected by chance ≈ '+S.pivExpected.toFixed(1)+' per date.</p></div></div></div>'+
 '<h2>Monthly total movement</h2><p>Down-leg + up-leg measured from the previous month’s close – e.g. down 4% and up 8% = <b>12% total movement</b>. Hover for the order (which came first) and dates.</p>'+
 '<div class="callout blue">Most movement: <b>'+MN[big]+'</b> (avg '+pu(MA[big].total)+'). Least: <b>'+MN[small]+'</b> ('+pu(MA[small].total)+'). Biggest single month: '+(()=>{const b=MM.reduce((a,x)=>x.total>a.total?x:a);return b.ym+' ('+pu(b.total)+')';})()+'.</div>'+
 '<div class="card hwrap"><div style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><b style="margin-right:6px">Show:</b><button class="btn vbtn on" data-v="total">Total movement</button><button class="btn vbtn" data-v="up">Up-leg only</button><button class="btn vbtn" data-v="dn">Down-leg only</button><span class="note" style="margin-left:8px">lighter = calmer · darker = bigger movement</span></div><div class="hscroll" id="mvGrid"></div><p class="note">* = current month so far. “Fell first” = share of years where the month’s low came before its high.</p></div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><table><tr><th>Month</th><th class="n">Avg up-leg</th><th class="n">Avg down-leg</th><th class="n">Avg total movement</th><th class="n">Largest total</th><th class="n">Low came first</th></tr>'+MA.map((a,i)=>'<tr><td>'+MN[i]+'</td><td class="n pos">+'+pu(a.up)+'</td><td class="n neg">−'+pu(a.dn)+'</td><td class="n"><b>'+pu(a.total)+'</b></td><td class="n">'+pu(a.maxTotal)+'</td><td class="n">'+Math.round(a.downFirst*100)+'%</td></tr>').join('')+'</table></div><div class="tip" id="stip"></div>';
 grid();mvGrid();
 const sec=$('#scan'),tip=$('#stip');
 sec.onclick=e=>{const b=e.target.closest('.mbtn');if(b){metric=b.dataset.m;sec.querySelectorAll('.mbtn').forEach(x=>x.classList.toggle('on',x===b));grid();return;}
  const v=e.target.closest('.vbtn');if(v){mvMode=v.dataset.v;sec.querySelectorAll('.vbtn').forEach(x=>x.classList.toggle('on',x===v));mvGrid();return;}
  const k=e.target.closest('[data-k]');if(k){detail(k.dataset.k);$('#calDet').scrollIntoView({behavior:'smooth',block:'center'});}};
 sec.onmousemove=e=>{const c=e.target.closest('[data-k],[data-tip]');if(!c){tip.style.display='none';return;}let s=c.dataset.tip;
  if(!s&&c.dataset.k&&c.tagName==='TD'){const x=DT.find(z=>z.key===c.dataset.k);s=fmtD(x.key)+': up '+(x.n?Math.round(x.up*100):'–')+'% of '+x.n+' yrs · avg '+pct(x.avg,2)+' · typical move '+pu(x.medAbs)+' · next 5 sess. '+pct(x.f5avg)+' · turns '+x.pivots+' (click for detail)';}
  if(!s){tip.style.display='none';return;}tip.textContent=s;tip.style.display='block';tip.style.position='fixed';tip.style.left=Math.min(e.clientX+14,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(e.clientY+16)+'px';};
 sec.onmouseleave=()=>tip.style.display='none';
 detail(rep.length?rep[0].key:DT[0].key);
})();
// ---------- 7 DATES ----------
(()=>{const a=F.sevenDates.all,h=F.hindsightCheck;
 let t='<h2>The seven fixed dates – tested 2000–'+F.lastDate.slice(0,4)+'</h2><p>Each date is moved to the next trading session. “Turn” = a 5% swing high/low within ±5 sessions. Baselines use 1,000+ sets of random dates.</p>';
 t+='<div class="grid g4"><div class="card"><h3>Turn rate on the 7 dates</h3><div class="big">'+pct(a.pivotHit,0)+'</div><div class="note">Random dates: '+pct(a.base.pivotHit,0)+' · p = '+a.p.pivotHit.toFixed(2)+'</div></div>'+
 '<div class="card"><h3>Avg max move in next 20 sessions</h3><div class="big">'+pu(a.absMove)+'</div><div class="note">Random dates: '+pu(a.base.absMove)+' · p = '+a.p.absMove.toFixed(2)+'</div></div>'+
 '<div class="card"><h3>Slide-style tables (2020–26)</h3><div class="big">'+pct(h.realCoverage,0)+'</div><div class="note">of dates “explained” by a nearby pivot – random dates: '+pct(h.randomCoverage,0)+'. Avg move '+pu(h.realAvgMove)+' vs random '+pu(h.randomAvgMove)+'.</div></div>'+
 '<div class="card"><h3>Avg 20-day return after date</h3><div class="big">'+pct(a.fwd)+'</div><div class="note">Random dates: '+pct(a.base.fwd)+' · up '+pct(a.up,0)+' vs '+pct(a.base.up,0)+'</div></div></div>';
 t+='<div class="callout"><b>Reading this honestly:</b> as <i>turn dates</i> the seven dates do not beat random dates – a pivot appears near them about as often as near any day, and the slide-style “VIEW / what happened” column can be produced for random dates just as convincingly, because it is filled in after the fact. The value is in <b>direction</b> for specific dates (below), not in turns.</div>';
 t+='<div class="card" style="margin-top:12px"><h3>Average 20-session return after each date (dashed = all-days average)</h3><div class="chart" id="cDates"></div></div>';
 t+='<div class="card" style="margin-top:12px;overflow-x:auto"><table><tr><th>Date</th><th>Type</th><th class="n">Years</th><th class="n">Avg 20d</th><th class="n">Up %</th><th class="n">Turn ±5</th><th class="n">Tops / Bottoms</th><th class="n">2000–14 avg</th><th class="n">2015+ avg</th><th class="n">2015+ up%</th><th>Holds OOS?</th><th>Verdict</th></tr>'+
 F.sevenDates.byDate.map(b=>{const o=oos[b.name],v=verdict(b);return '<tr><td><b>'+b.name+'</b></td><td>'+b.kind+'</td><td class="n">'+b.n+'</td><td class="n '+cls(b.fwd)+'">'+pct(b.fwd)+'</td><td class="n">'+pct(b.up,0)+'</td><td class="n">'+pct(b.pivotHit,0)+'</td><td class="n">'+b.tops+' / '+b.bottoms+'</td><td class="n '+cls(o.trainAvg)+'">'+pct(o.trainAvg)+'</td><td class="n '+cls(o.testAvg)+'">'+pct(o.testAvg)+'</td><td class="n">'+pct(o.testUp,0)+'</td><td>'+(o.dirHolds?'Yes':'No')+'</td><td>'+tag(v[0],v[1])+'</td></tr>';}).join('')+'</table>'+
 '<p class="note">Rules tested on all 7 dates: '+Object.entries(a.rules).map(([k,r])=>k+': '+pct(r.avg)+' per trade (win '+pct(r.win,0)+', random-date p '+a.ruleP[k].p.toFixed(2)+')').join(' · ')+'</p></div>';
 t+='<div class="card" style="margin-top:12px"><h3>Your notes vs data</h3><ul class="tight">'+
 '<li><b>“28 Oct bottom banta hai”</b> – partly yes: Oct 28 has '+byName['Oct 28'].bottoms+' bottoms vs '+byName['Oct 28'].tops+' tops nearby and the best avg 20-day return ('+pct(byName['Oct 28'].fwd)+').</li>'+
 '<li><b>“21/22 March major top or bottom”</b> – mostly <i>bottoms</i> ('+byName['Mar 21'].bottoms+' vs '+byName['Mar 21'].tops+'); strongest bullish date, held in 2015+ ('+pct(oos['Mar 21'].testUp,0)+' up).</li>'+
 '<li><b>“21/22 Sept same”</b> – the weakest date: avg '+pct(byName['Sep 21'].fwd)+', up only '+pct(byName['Sep 21'].up,0)+'. Treat as caution, not a bottom.</li>'+
 '<li><b>“17/18 May very powerful”</b> – mostly bottoms ('+byName['May 17'].bottoms+' vs '+byName['May 17'].tops+'), up '+pct(byName['May 17'].up,0)+', but the 2000–14 direction did not carry over.</li>'+
 '<li><b>“21 Jan bade crashes / turn”</b> – when a turn occurs it is usually a top ('+byName['Jan 21'].tops+' vs '+byName['Jan 21'].bottoms+'); since 2013, 20 days after Jan 21 was negative in '+F.jan21.filter(j=>j.y>=2013&&j.fwd20<0).length+' of '+F.jan21.filter(j=>j.y>=2013).length+' years. January is NIFTY’s weakest month (up '+pct(F.months[0].up,0)+').</li>'+
 '<li><b>New/full moon “mood”</b> – no measurable effect (see Backtests tab).</li></ul></div>';
 $('#dates').innerHTML=t;
 draw.dates=()=>{const b=F.sevenDates.byDate;barChart($('#cDates'),{labels:b.map(x=>x.name),vals:b.map(x=>x.fwd),fmt:v=>(v*100).toFixed(1)+'%',ref:a.base.fwd,refLabel:'all days '+pct(a.base.fwd),tip:i=>'<b>'+b[i].name+'</b> ('+b[i].kind+')<br>Avg 20d: '+pct(b[i].fwd)+'<br>Up: '+pct(b[i].up,0)+' of '+b[i].n+' years',label:'Average 20 day return after each date'});};
})();
// ---------- YEAR TABLES ----------
(()=>{const ys=Object.keys(F.yearTables).sort().reverse();
 $('#years').innerHTML='<h2>Year tables – same format as your slides, generated from data</h2><p>Pick a year. “Nearest pivot” = closest 5% swing high/low within ±10 sessions of the date, and the move to the next swing. <b>View is hindsight</b> – known only after the move.</p>'+
 '<div style="margin:8px 0"><select id="ySel">'+ys.map(y=>'<option>'+y+'</option>').join('')+'</select> <span class="note" id="yRet"></span></div><div class="card" style="overflow-x:auto" id="yTab"></div>'+
 '<div class="card" style="margin-top:12px"><h3>Calendar-year returns (bars) – '+F.years[0].y+'–'+F.years[F.years.length-1].y+'</h3><div class="chart" id="cYears"></div><p class="note">Pre-Sep-2007 values use SENSEX scaled to NIFTY (proxy). Year-digit idea (“9, 0, 1 years repeat”): each digit has only 2–3 years of data – too few to test. Digit 7 years: '+F.yearDigits[7].years.map((y,k)=>y+' '+pct(F.yearDigits[7].rets[k])).join(', ')+'.</p></div>';
 const render=()=>{const y=$('#ySel').value,rows=F.yearTables[y],yr=F.years.find(z=>z.y==y);$('#yRet').innerHTML='Calendar-year return: <b class="'+cls(yr&&yr.r)+'">'+pct(yr&&yr.r)+'</b>'+(yr&&yr.partial?' (YTD)':'')+(yr&&yr.proxy?' · proxy data':'');
  $('#yTab').innerHTML='<table><tr><th>Event</th><th>Date</th><th>Nearest pivot</th><th>View (hindsight)</th><th class="n">Move %</th><th class="n">Sessions</th><th class="n">20d from date</th></tr>'+rows.map(r=>'<tr><td>'+r.kind+'</td><td>'+r.date+' <span class="note">('+r.tradeDate+')</span></td><td>'+(r.pivot?r.type+' '+r.pivot:'<span class="note">none within ±10</span>')+'</td><td>'+(r.pivot?tag(r.view==='LONG'?'good':'crit',r.view):'')+'</td><td class="n '+cls(r.move)+'">'+(r.pivot?pct(r.move):'')+(r.ongoing?' <span class="note">ongoing</span>':'')+'</td><td class="n">'+(r.pivot?r.sessions:'')+'</td><td class="n '+cls(r.fwd20)+'">'+pct(r.fwd20)+'</td></tr>').join('')+'</table>';};
 $('#ySel').onchange=render;render();
 draw.years=()=>barChart($('#cYears'),{labels:F.years.map(y=>"'"+String(y.y).slice(2)),vals:F.years.map(y=>y.r),fmt:v=>(v*100).toFixed(0)+'%',tip:i=>'<b>'+F.years[i].y+'</b>: '+pct(F.years[i].r)+(F.years[i].partial?' (YTD)':'')+'<br>Worst drawdown in year: '+pct(F.years[i].maxDD),label:'Calendar year returns'});
})();
// ---------- RSI & CORRECTIONS ----------
(()=>{const ph=F.mRsiPhases,cs=F.correctionClassStats;
 $('#rsi').innerHTML='<h2>RSI range shift & monthly bull phases</h2><p>Weekly RSI: bullish range-shift after it crosses 60 (40 becomes support); bearish after it falls under 40 (60 becomes resistance).</p>'+
 '<div class="grid g2"><div class="card"><h3>Weekly RSI – last 2 years</h3><div class="chart" id="cW"></div></div><div class="card"><h3>Monthly RSI – last 3 years (60 = bull-phase line)</h3><div class="chart" id="cM"></div></div></div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><h3>Monthly RSI ≥ 60 phases (3+ months)</h3><table><tr><th>Start</th><th>End</th><th class="n">Months</th><th class="n">Start close</th><th class="n">End close</th><th class="n">Return</th><th class="n">Peak RSI</th></tr>'+ph.slice().reverse().map(p=>'<tr><td>'+p.start+'</td><td>'+p.end+'</td><td class="n">'+p.months+'</td><td class="n">'+fmt(p.startClose)+'</td><td class="n">'+fmt(p.endClose)+'</td><td class="n '+cls(p.ret)+'">'+pct(p.ret)+'</td><td class="n">'+p.maxRSI+'</td></tr>').join('')+'</table><p class="note">The slides merge phases where RSI only briefly touched 60 (e.g. Nov 2020 → Feb 2026 as one). Strict monthly closes split them.</p></div>'+
 '<h2>Corrections ≥10% – classified by lowest monthly RSI</h2><p>Retracement ≥50 · Reversal 40–50 · Recession/crash &lt;40. Matches the slide figures (e.g. 2024-25: RSI 83.2 → 53.2).</p>'+
 '<div class="grid g4">'+cs.map(c=>'<div class="card"><h3>'+c.cls+'</h3><div class="big">'+c.n+'</div><div class="note">avg fall '+pct(-c.avgFall)+' over '+Math.round(c.avgSessions)+' sessions<br>12 months after the low: avg '+pct(c.avg12m)+', up '+pct(c.up12m,0)+'</div></div>').join('')+'</div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><table><tr><th>High</th><th>Low</th><th class="n">From</th><th class="n">To</th><th class="n">Fall</th><th class="n">Sessions</th><th class="n">mRSI high</th><th class="n">mRSI low</th><th>Class</th><th class="n">12m after low</th></tr>'+F.corrections.slice().reverse().map(c=>'<tr><td>'+c.high+(c.proxy?'*':'')+'</td><td>'+c.low+'</td><td class="n">'+fmt(c.hi)+'</td><td class="n">'+fmt(c.lo)+'</td><td class="n neg">'+pct(-c.fall)+'</td><td class="n">'+c.sessions+'</td><td class="n">'+c.mRsiHigh+'</td><td class="n">'+c.mRsiLow+'</td><td>'+tag(c.cls==='Retracement'?'good':c.cls.startsWith('Rev')?'warn':'crit',c.cls)+'</td><td class="n '+cls(c.fwd12m)+'">'+pct(c.fwd12m)+'</td></tr>').join('')+'</table><p class="note">* proxy (SENSEX-scaled) period.</p></div>'+
 '<div class="callout">RSI as a <b>timing rule</b> underperformed buy-and-hold (see Backtests). Use it to read the regime and set levels, not as a standalone exit signal.</div>';
 draw.rsi=()=>{const w=C.wRsiHistory,m=C.mRsiHistory;lineChart($('#cW'),{x:w.map(d=>d.d),y:w.map(d=>d.v),name:'Weekly RSI',yr:[10,90],ticks:[20,40,60,80],band:[40,60],refs:[{y:60,label:'60'},{y:40,label:'40'}],fmt:v=>v.toFixed(0),tfmt:v=>v.toFixed(1),extra:i=>'<br>Close: '+fmt(w[i].c)});
  lineChart($('#cM'),{x:m.map(d=>d.m),y:m.map(d=>d.v),name:'Monthly RSI',yr:[30,90],ticks:[40,50,60,70,80],refs:[{y:60,label:'60'}],fmt:v=>v.toFixed(0),tfmt:v=>v.toFixed(1)});};
})();
// ---------- SEASONALITY ----------
(()=>{const M=F.months,names=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const maxAbs=M.reduce((b,m,i)=>m.absAvg>M[b].absAvg?i:b,0),minAbs=M.reduce((b,m,i)=>m.absAvg<M[b].absAvg?i:b,0);
 $('#season').innerHTML='<h2>Month-by-month behaviour since 2000</h2><p>Checks the slide claims: “March is the biggest month”, “December is the quietest”, “Feb–May most active”.</p>'+
 '<div class="callout blue">Biggest month by size of move: <b>'+names[maxAbs]+'</b> (avg absolute move '+pu(M[maxAbs].absAvg)+') – but its average <i>return</i> is '+pct(M[2].avg)+': March is big in <b>both</b> directions. Quietest: <b>'+names[minAbs]+'</b> ('+pu(M[minAbs].absAvg)+'), December next ('+pu(M[11].absAvg)+'). Weakest month: January (up only '+pct(M[0].up,0)+' of years). Strongest: November & December.</div>'+
 '<div class="grid g2"><div class="card"><h3>Average monthly return</h3><div class="chart" id="cMr"></div></div><div class="card"><h3>Average size of monthly move (absolute)</h3><div class="chart" id="cMa"></div></div></div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><table><tr><th>Month</th><th class="n">Avg</th><th class="n">Median</th><th class="n">Up %</th><th class="n">Avg |move|</th><th class="n">Avg high-low range</th><th class="n">Best</th><th class="n">Worst</th></tr>'+M.map((m,i)=>'<tr><td>'+names[i]+'</td><td class="n '+cls(m.avg)+'">'+pct(m.avg)+'</td><td class="n '+cls(m.med)+'">'+pct(m.med)+'</td><td class="n">'+pct(m.up,0)+'</td><td class="n">'+pu(m.absAvg)+'</td><td class="n">'+pu(m.range)+'</td><td class="n pos">'+pct(m.best)+'</td><td class="n neg">'+pct(m.worst)+'</td></tr>').join('')+'</table></div>';
 draw.season=()=>{barChart($('#cMr'),{labels:names,vals:M.map(m=>m.avg),fmt:v=>(v*100).toFixed(1)+'%',tip:i=>'<b>'+names[i]+'</b><br>Avg '+pct(M[i].avg)+' · median '+pct(M[i].med)+'<br>Up '+pct(M[i].up,0)+' of '+M[i].n+' years'});
  barChart($('#cMa'),{labels:names,vals:M.map(m=>m.absAvg),fmt:v=>(v*100).toFixed(1)+'%',color:()=>'var(--up)',tip:i=>'<b>'+names[i]+'</b><br>Avg absolute move '+pu(M[i].absAvg)+'<br>Avg high-low range '+pu(M[i].range)});};
})();
// ---------- BACKTESTS ----------
(()=>{const rs=F.rsiStrategies,bt=D.backtest,L=D.lunar,S=D.seasonal;
 const row=(k,v,a,b)=>'<tr><td>'+k+'</td><td class="n '+cls(v[a].CAGR)+'">'+pct(v[a].CAGR)+'</td><td class="n neg">'+pct(v[a].maxDD)+'</td><td class="n">'+v[a].sharpe+'</td><td class="n '+cls(v[b].CAGR)+'">'+pct(v[b].CAGR)+'</td><td class="n neg">'+pct(v[b].maxDD)+'</td><td class="n">'+v[b].sharpe+'</td><td class="n">'+pct(v[b].exposure,0)+'</td></tr>';
 $('#tests').innerHTML='<h2>Backtest (in-sample) and forward test (out-of-sample)</h2><p>Every idea turned into a mechanical rule. 0.05% cost per entry on astro rules.</p>'+
 '<div class="card" style="overflow-x:auto"><h3>Astro / seasonal rules – train 2007–2020 → test 2021–'+F.lastDate.slice(0,4)+'</h3><table><tr><th>Strategy</th><th class="n">Train CAGR</th><th class="n">Max DD</th><th class="n">Sharpe</th><th class="n">Test CAGR</th><th class="n">Max DD</th><th class="n">Sharpe</th><th class="n">Exposure</th></tr>'+Object.entries(bt).map(([k,v])=>row(k,v,'train','test')).join('')+'</table></div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><h3>RSI regime rules – 2000–2014 → 2015–'+F.lastDate.slice(0,4)+'</h3><table><tr><th>Strategy</th><th class="n">2000–14 CAGR</th><th class="n">Max DD</th><th class="n">Sharpe</th><th class="n">2015+ CAGR</th><th class="n">Max DD</th><th class="n">Sharpe</th><th class="n">Exposure</th></tr>'+Object.entries(rs).map(([k,v])=>row(k,v,'y2000_14','y2015_26')).join('')+'</table></div>'+
 '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>Lunar cycle (new moon / full moon)</h3><p>Waxing half avg '+pct(L.half.waxMean,2)+' (up '+pct(L.half.waxUp,0)+') vs waning '+pct(L.half.waneMean,2)+' (up '+pct(L.half.waneUp,0)+'), p = '+L.half.p+'.</p><p>Turns within ±2 days of a new moon: '+pct(L.near[0].hitPct,0)+' vs '+pct(L.near[0].basePct,0)+' random; full moon '+pct(L.near[1].hitPct,0)+'.</p><p class="note">Which half is better flips between periods ('+L.sub.map(s=>s.period+': '+(s.waxMean>s.waneMean?'waxing':'waning')).join(', ')+') → no reliable edge.</p></div>'+
 '<div class="card"><h3>Equinox / solstice (exact astronomical dates)</h3><table><tr><th>Event</th><th class="n">10d avg</th><th class="n">10d up</th><th class="n">20d avg</th><th class="n">20d up</th><th class="n">p (10d)</th></tr>'+Object.entries(S).map(([k,v])=>'<tr><td>'+k+'</td><td class="n '+cls(v.f10.mean)+'">'+pct(v.f10.mean)+'</td><td class="n">'+pct(v.f10.up,0)+'</td><td class="n '+cls(v.f20.mean)+'">'+pct(v.f20.mean)+'</td><td class="n">'+pct(v.f20.up,0)+'</td><td class="n">'+v.f10.p+'</td></tr>').join('')+'</table><p class="note">Normal 10-day return ≈ '+pct(S['Mar Equinox'].f10.baseMean)+'. Data from 2007.</p></div></div>'+
 '<div class="card" style="margin-top:12px"><h3>Pattern-analog forecasting (walk-forward)</h3><p>Predicting 20-day direction from the 10 most similar past 60-day shapes: <b>'+pu(D.analogSkill.hitRate)+'</b> correct vs <b>'+pu(D.analogSkill.alwaysLongHit)+'</b> for “always up”. No skill.</p></div>';
})();
// ---------- CALENDAR ----------
(()=>{const up=F.upcoming;
 $('#cal').innerHTML='<h2>Upcoming dates</h2><p>The seven framework dates with their historical record, plus exact astronomical events (IST date).</p>'+
 '<div class="card" style="overflow-x:auto"><table><tr><th>Date</th><th>Event</th><th class="n">Days</th><th class="n">Hist. avg 20d</th><th class="n">Up %</th><th class="n">Turn ±5</th><th>Verdict</th></tr>'+up.map(u=>{const v=verdict(byName[u.name]);return '<tr><td>'+u.date+'</td><td><b>'+u.name+'</b> · '+u.kind+'</td><td class="n">'+u.daysAway+'</td><td class="n '+cls(u.histAvg20)+'">'+pct(u.histAvg20)+'</td><td class="n">'+pct(u.histUp,0)+'</td><td class="n">'+pct(u.turnRate,0)+'</td><td>'+tag(v[0],v[1])+'</td></tr>';}).join('')+'</table></div>'+
 '<div class="card" style="margin-top:12px;overflow-x:auto"><h3>Astronomical events</h3><table><tr><th>Date (IST)</th><th>Event</th><th>UTC time</th></tr>'+D.astro.map(a=>'<tr><td>'+a.date+'</td><td>'+a.event+'</td><td class="note">'+(a.utc||'')+'</td></tr>').join('')+'</table></div>';
})();
${fs.readFileSync(path.join(__dirname, 'td_ui.js'), 'utf8')}
${fs.readFileSync(path.join(__dirname, 'pf_ui.js'), 'utf8')}
${fs.readFileSync(path.join(__dirname, 'ev_ui.js'), 'utf8')}
${fs.readFileSync(path.join(__dirname, 'fit_ui.js'), 'utf8')}
${fs.readFileSync(path.join(__dirname, 'live_ui.js'), 'utf8')}
// ---------- init ----------
history.scrollRestoration='manual';addEventListener('load',()=>setTimeout(()=>scrollTo(0,0),0));const start=(location.hash||'#today').slice(1);show(TABS.some(t=>t[0]===start)?start:'today');
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{const cur=document.querySelector('section.on');draw[cur.id]&&draw[cur.id]();},150);});
<\/script></body></html>`;
fs.writeFileSync(path.join(__dirname, 'dashboard.html'), html);
const HF = path.join(__dirname, 'topdown_hist.json');
fs.writeFileSync(path.join(__dirname, 'scanner_hist.js'), 'window.HIST=' + (fs.existsSync(HF) ? fs.readFileSync(HF, 'utf8') : '{}') + ';');
console.log('dashboard.html built (' + (html.length / 1024).toFixed(0) + ' KB)');
