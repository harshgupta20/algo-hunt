// ---------- EVENTS SIDEBAR ----------  (build.js inlines this file)
(()=>{const E=D.EV,side=$('#side');if(!E||!side)return;
 // category colours = categorical slots 1-5 in fixed order; every item also carries its category name as text
 const CAT={global:['Global','Global macro (ForexFactory + central banks)','var(--c1)'],india:['India','India (RBI, Budget, expiry, holidays)','var(--c2)'],turn:['Turn date','Our 7 turn dates','var(--c3)'],gann:['Gann','Gann counts & pivot anniversaries','var(--c4)'],astro:['Moon / astro','New & full moon, equinox, solstice','var(--c5)'],mine:['My stocks','Ex-dates and board meetings of stocks in your portfolios','var(--c6)']};
 const LS='evSide';let st={};try{st=JSON.parse(localStorage.getItem(LS))||{};}catch(e){}
 st.cats=Object.assign({global:1,india:1,turn:1,gann:1,astro:1,mine:1},st.cats||{});if(st.hi==null)st.hi=0;if(!st.range)st.range=30;
 const save=()=>{try{localStorage.setItem(LS,JSON.stringify(st));}catch(e){}};
 const MNS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const istNow=()=>new Date(Date.now()+330*60000).toISOString();
 const dl=(d,today)=>{const x=new Date(d+'T00:00:00Z');return DOW[x.getUTCDay()]+' '+x.getUTCDate()+' '+MNS[x.getUTCMonth()]+(d.slice(0,4)!==today.slice(0,4)?' '+d.slice(0,4):'');};
 const rel=n=>n===0?'today':n===1?'tomorrow':'in '+n+' days';
 const imp=e=>e.cat==='global'||e.cat==='india'||e.cat==='mine'?'<span class="imp"><i style="background:var('+(e.impact==='High'?'--crit':'--warn')+')"></i>'+(e.impact==='High'?'High':'Med')+'</span>':'';
 const item=(e,past)=>{const c=CAT[e.cat];return '<div class="ev'+(past?' past':'')+(e.cat==='turn'||e.cat==='gann'||e.cat==='astro'?' go':'')+'" style="--cc:'+c[2]+'" data-cat="'+e.cat+'">'+
   '<div class="evt">'+(e.t||'<span class="note">all day</span>')+'</div><div class="evb"><div class="evh">'+(e.country?'<span class="cc">'+esc(e.country)+'</span>':'')+esc(e.title)+' '+imp(e)+'</div>'+
   '<div class="note">'+c[0]+(e.fc||e.pv?' · fcst '+esc(e.fc||'–')+' · prev '+esc(e.pv||'–'):'')+(e.note?' · '+esc(e.note):'')+(e.verify?' · <b>to confirm</b>':'')+'</div></div></div>';};
 const draw=()=>{const now=istNow(),today=now.slice(0,10),hm=now.slice(11,16),end=new Date(Date.parse(today)+st.range*864e5).toISOString().slice(0,10);
   const inR=E.items.filter(e=>e.d>=today&&e.d<=end&&!(e.cat==='mine'&&window.PF_LOCKED)),hiOk=e=>!st.hi||!(e.cat==='global'||e.cat==='india')||e.impact==='High';
   const L=inR.filter(e=>st.cats[e.cat]&&hiOk(e));
   const isPast=e=>e.d===today&&e.t&&e.t<hm;
   const nb=L.find(e=>!isPast(e)&&(e.impact==='High'));
   const days={};L.forEach(e=>(days[e.d]=days[e.d]||[]).push(e));
   side.innerHTML='<div class="sh"><b>Upcoming events</b><button class="btn sclose" title="Hide the events panel">✕</button></div><div class="note">All times IST · today '+dl(today,today)+'</div>'+
     (nb?'<div class="nextb" style="--cc:'+CAT[nb.cat][2]+'"><div class="note">Next key event · '+rel(Math.round((Date.parse(nb.d)-Date.parse(today))/864e5))+'</div><b>'+esc(nb.title)+'</b><div class="note">'+dl(nb.d,today)+(nb.t?' · '+nb.t+' IST':'')+' · '+CAT[nb.cat][0]+'</div></div>':'')+
     '<div class="sctl"><select id="evR">'+[[7,'Next 7 days'],[14,'Next 2 weeks'],[30,'Next 30 days'],[90,'Next 3 months'],[365,'Next 12 months']].map(([v,l])=>'<option value="'+v+'"'+(st.range==v?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
     '<label class="note" title="Applies to global and India events"><input type="checkbox" id="evHi"'+(st.hi?' checked':'')+'> High impact only</label></div>'+
     '<div class="scats">'+Object.entries(CAT).map(([k,c])=>'<button class="evc'+(st.cats[k]?' on':'')+'" data-c="'+k+'" title="'+c[1]+'" style="--cc:'+c[2]+'"><i></i>'+c[0]+' <span class="hk">'+inR.filter(e=>e.cat===k&&hiOk(e)).length+'</span></button>').join('')+'</div>'+
     (L.length?Object.entries(days).map(([d,l])=>{const n=Math.round((Date.parse(d)-Date.parse(today))/864e5);return '<div class="evd'+(n===0?' today':'')+'"><b>'+dl(d,today)+'</b> <span class="note">'+rel(n)+'</span></div>'+l.map(e=>item(e,isPast(e))).join('');}).join(''):'<p class="note">No events in this range for the selected types.</p>')+
     '<p class="note sfoot">Global: <a href="https://www.forexfactory.com/calendar" target="_blank" rel="noopener">ForexFactory</a> weekly feed'+(E.ffFetched?' (fetched '+E.ffFetched.slice(0,16).replace('T',' ')+' UTC)':' (not fetched yet)')+' – it only publishes the current week, so later weeks come from <b>events.json</b> (Fed, BoJ, ECB, US CPI/jobs, RBI, Budget, NSE holidays – official calendars; edit to add). Turn, Gann and moon dates come from this dashboard’s own research. Click one of those to open its tab.</p>';
   $('#evR').onchange=e=>{st.range=+e.target.value;save();draw();};$('#evHi').onchange=e=>{st.hi=e.target.checked?1:0;save();draw();};
   side.querySelectorAll('.evc').forEach(b=>b.onclick=()=>{st.cats[b.dataset.c]=st.cats[b.dataset.c]?0:1;save();draw();});
   side.querySelectorAll('.ev.go').forEach(r=>r.onclick=()=>{show(r.dataset.cat==='turn'?'dates':'cal');if(innerWidth<1200)document.body.classList.remove('sideopen');});
   side.querySelector('.sclose').onclick=()=>toggle(false);};
 window.evRedraw=()=>draw();
 const wide=()=>innerWidth>=1200;
 const toggle=on=>{if(wide()){document.body.classList.toggle('noside',!on);st.hidden=on?0:1;save();}else document.body.classList.toggle('sideopen',on);$('#evBtn').classList.toggle('on',on);};
 if(st.hidden)document.body.classList.add('noside');
 $('#evBtn').classList.toggle('on',wide()&&!st.hidden);
 $('#evBtn').onclick=()=>toggle(wide()?document.body.classList.contains('noside'):!document.body.classList.contains('sideopen'));
 const hh=()=>document.documentElement.style.setProperty('--hh',$('header').offsetHeight+'px');hh();addEventListener('resize',hh);
 draw();setInterval(draw,5*60000);
})();
