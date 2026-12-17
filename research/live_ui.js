// ---------- LIVE SCANNER ----------  (build.js inlines this file)
// In the app only (it sets RESEARCH_API): every 30 s the open page asks the server whether a scanner update is due.
// During NSE hours the server re-runs the scanner step every few minutes (the interval chosen here, at least 2) and
// this swaps the new data into the Scanner without reloading — filters, sort, scroll and the open row stay.
// A tab in the background asks nothing, so no updates run for a page nobody is looking at.
(()=>{const api=window.RESEARCH_API,el=$('#live');if(!api||!el||!window.tdLive||!D.T)return;
 const OPTS=[[0,'Off'],[2,'2 min'],[5,'5 min'],[10,'10 min'],[15,'15 min']];
 let every=+(localStorage.getItem('liveEvery')||5);if(!OPTS.some(o=>o[0]===every))every=5;
 let have=Date.parse(D.T.generated)||0,pending=null,st=null,shownAt=Date.parse(D.T.generated)||null;
 const ist=ms=>new Date(ms+330*60000).toISOString().slice(11,16);
 el.innerHTML='<label class="live" title="Scanner prices update by themselves during market hours (NSE 09:15–15:30 IST, plus one update after the close) — no page reload. Each update takes about a minute.">Live <select id="liveEv">'+OPTS.map(([v,l])=>'<option value="'+v+'"'+(v===every?' selected':'')+'>'+l+'</option>').join('')+'</select> <span id="liveSt" class="sub"></span></label>';
 const paint=()=>{const s=$('#liveSt');if(!s)return;
   if(every===0){s.textContent='off';return;}
   if(!st){s.textContent='…';return;}
   if(st.error&&!st.market){s.textContent=st.error;return;}
   const upd=shownAt?'updated '+ist(shownAt)+' IST':'';
   s.textContent=st.running?'updating scanner…'+(upd?' ('+upd+')':''):
     st.market==='open'?[upd,st.nextAt?'next ~'+ist(st.nextAt):''].filter(Boolean).join(' · '):
     st.market==='closing'?[upd,'closing update soon'].filter(Boolean).join(' · '):
     'market closed'+(upd?' · '+upd:'');
   if(st.error)s.textContent+=' · '+st.error;};
 const apply=()=>{if(pending&&window.tdLive(pending)){shownAt=Date.parse(pending.generated)||Date.now();pending=null;paint();}};
 const tick=async()=>{if(every===0||document.hidden){paint();return;}
   try{const r=await fetch(api+'/live?every='+every,{method:'POST',headers:{'X-Dashboard':'1'}});if(!r.ok)throw new Error();st=await r.json();
     // A new topdown.json (written well after the one on the page): fetch it and swap it in.
     if(!st.running&&st.written&&st.written>have+30000){const t=await (await fetch(api+'/topdown',{cache:'no-store'})).json();if(t&&t.items){pending=t;have=st.written;}}
   }catch(e){st={error:'live check failed',market:null};}
   apply();paint();};
 $('#liveEv').onchange=e=>{every=+e.target.value;localStorage.setItem('liveEvery',String(every));tick();};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
 setInterval(tick,30000);setInterval(apply,3000);tick();
})();
