// ---------- PORTFOLIO (virtual tracking + one place for every filing, deal, holding change and news item) ----------  (build.js inlines this file)
(()=>{const sec=$('#pf');if(!sec)return;
 const X=window.TDX||{},T=D.T||{items:[]},BY={};T.items.forEach(i=>{if(i.grp==='stocks')BY[i.sym.replace(/\.NS$/,'')]=i;});
 const EQ=D.EQ||[],EQN={},EQS={};EQ.forEach(([s,n,se])=>{EQN[s]=n;if(se)EQS[s]=se;});const serT=s=>EQS[s]?' <span class="capb" title="Trade-for-trade segment (series '+EQS[s]+'): every trade is settled by delivery, no intraday">T2T · '+EQS[s]+'</span>':'';
 const FEED=(D.P&&D.P.stocks)||{};
 const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const now=new Date(Date.now()+330*60000).toISOString(),today=now.slice(0,10),nowT=now.slice(0,10)+' '+now.slice(11,16);
 const http=location.protocol.startsWith('http');
 // "Hide amounts": rupee amounts, quantities and your buy prices show as •••• (percentages, market prices and levels stay visible)
 let hideAmt=false;try{hideAmt=localStorage.getItem('pfHide')==='1';}catch(e){}
 const MASK='<span class="mask" title="Hidden – click 👁 Show amounts">••••</span>';
 const rs=v=>v==null?'–':hideAmt?'₹'+MASK:'₹'+Math.round(v).toLocaleString('en-IN');
 const qf=v=>hideAmt?MASK:(+v).toLocaleString('en-IN');
 const rs2=v=>v==null?'–':'₹'+(v>=1000?Math.round(v).toLocaleString('en-IN'):v.toFixed(2));
 const signed=v=>v==null?'–':(v>0?'+':v<0?'−':'')+'₹'+(hideAmt?MASK:Math.abs(Math.round(v)).toLocaleString('en-IN'));
 const cost=v=>hideAmt?'₹'+MASK:rs2(v);
 const dshort=d=>{if(!d)return '';const m=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];return (+d.slice(8,10))+' '+m[+d.slice(5,7)-1]+(d.slice(0,4)!==today.slice(0,4)?' '+d.slice(0,4):'')+(d.length>10?' '+d.slice(11,16):'');};
 // ---- storage: portfolios.json via the local server (so the daily refresh tracks the stocks), browser storage as backup ----
 const valid=o=>o&&Array.isArray(o.profiles)&&o.profiles.length>0&&o.profiles.every(p=>p&&typeof p.name==='string'&&Array.isArray(p.holdings));
 const newId=()=>'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
 let ls=null;try{ls=JSON.parse(localStorage.getItem('pfData'));}catch(e){}
 let S=JSON.parse(JSON.stringify([D.PF,ls].filter(valid).sort((a,b)=>(b.updated||0)-(a.updated||0))[0]||{updated:0,profiles:[{id:'p1',name:'My Portfolio',holdings:[]}]}));
 const ALL='all';
 // always offer Portfolio 1-3; an untouched default "My Portfolio" becomes "Portfolio 1"
 const ensure3=()=>{let ch=false;S.profiles.forEach((p,i)=>{if(p.name==='My Portfolio'&&!p.holdings.length){p.name='Portfolio '+(i+1);ch=true;}});while(S.profiles.length<3){S.profiles.push({id:newId(),name:'Portfolio '+(S.profiles.length+1),holdings:[]});ch=true;}return ch;};
 let cur=localStorage.getItem('pfCur')||ALL;
 let sf='all',saved=http?'':'local',open=null,hubTab='all',edit=null,pick=null,pk='value',pd=-1,ftype='all',onlyNew=false,showN=40,exitK=null,exitR=null;
 // items newer than the previous visit are marked "new"
 const seenKey='pfSeen',prevSeen=localStorage.getItem(seenKey)||'';try{localStorage.setItem(seenKey,nowT);}catch(e){}
 const prof=()=>S.profiles.find(p=>p.id===cur);
 const isAll=()=>cur===ALL||!prof();
 const STRAT0=['Advanced GFS','GFS'];
 const strats=()=>[...new Set(STRAT0.concat(S.profiles.flatMap(p=>p.holdings.map(h=>h.strategy).filter(Boolean))))];
 // the holdings shown: every portfolio in All view, filtered by strategy
 const rows=()=>(isAll()?S.profiles:[prof()]).flatMap(p=>p.holdings.filter(h=>sf==='all'||(sf==='none'?!h.strategy:h.strategy===sf)).map(h=>({h,pr:p})));
 const keyOf=r=>r.pr.id+':'+r.h.sym;
 const posR=r=>Object.assign(pos(r.h),{pr:r.pr,key:keyOf(r)});
 const findKey=k=>{for(const p of S.profiles)for(const h of p.holdings)if(p.id+':'+h.sym===k)return{h,pr:p};return null;};
 // ---- exits: a sold position (stop loss hit, target hit or your own sale) moves to the portfolio's closed trades ----
 const EXR={sl:['crit','Stop loss hit'],target:['good','🎯 Target hit'],manual:['neutral','Sold']};
 const closedRows=()=>(isAll()?S.profiles:[prof()]).flatMap(p=>(p.closed||[]).filter(c=>sf==='all'||(sf==='none'?!c.strategy:c.strategy===sf)).map(c=>({c,pr:p})));
 const cPl=c=>(+c.qty||0)*((+c.exitPrice||0)-(+c.price||0)),cPlp=c=>c.price?c.exitPrice/c.price-1:null;
 const cR=c=>c.sl&&c.price>c.sl?(c.exitPrice-c.price)/(c.price-c.sl):null;
 const heldD=c=>c.date&&c.exitDate?Math.max(0,Math.round((Date.parse(c.exitDate)-Date.parse(c.date))/864e5)):null;
 // sell q of the holding at px on d; what stays open keeps its average price
 const bookExit=(r,q,px,d,reason)=>{const h=r.h;(r.pr.closed=r.pr.closed||[]).push({id:newId(),sym:h.sym,qty:q,price:+h.price,date:h.date||null,exitPrice:px,exitDate:d,reason,sl:h.sl??null,target:h.target??null,...(h.strategy?{strategy:h.strategy}:{}),...(h.note?{note:h.note}:{})});
   const left=+((+h.qty)-q).toFixed(6);if(left>0)h.qty=left;else r.pr.holdings=r.pr.holdings.filter(z=>z!==h);};
 // undo an exit: the shares go back into the holding (averaged in if the stock is still held)
 const undoExit=(pr,id)=>{const c=(pr.closed||[]).find(z=>z.id===id);if(!c)return;const ex=pr.holdings.find(z=>z.sym===c.sym);
   if(ex){if(ex.qty&&ex.price){ex.price=+((ex.qty*ex.price+c.qty*c.price)/(ex.qty+c.qty)).toFixed(2);ex.qty=ex.qty+c.qty;}else{ex.qty=(ex.qty||0)+c.qty;ex.price=c.price;}}
   else pr.holdings.push({sym:c.sym,qty:c.qty,price:c.price,date:c.date,note:c.note||'',sl:c.sl,target:c.target,...(c.strategy?{strategy:c.strategy}:{})});
   pr.closed=pr.closed.filter(z=>z!==c);};
 // does the entry strategy still hold today?
 const stratChk=(h,x)=>{const s=(h.strategy||'').toLowerCase();if(!s||!x||!X.SIG)return '';
   if(s==='advanced gfs')return x.adv?tag('good','setup intact'):tag('warn','now: '+(X.SIG[x.signal]?X.SIG[x.signal][1]:'no setup'));
   if(s==='gfs')return x.rsi.w>=60&&x.rsi.m>=60?tag('good','F & G still ≥ 60'):tag('warn','F / G lost 60');return '';};
 const save=async()=>{S.updated=Date.now();try{localStorage.setItem('pfData',JSON.stringify(S));}catch(e){}
   if(http){try{const r=await fetch((window.RESEARCH_API||'')+'/portfolios',{method:'POST',headers:{'Content-Type':'application/json','X-Dashboard':'1'},body:JSON.stringify(S)});saved=r.ok?'file':'local';}catch(e){saved='local';}}else saved='local';paintSave();};
 if(http)fetch((window.RESEARCH_API||'')+'/portfolios',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(o=>{if(o&&o.pinReset>(S.pinReset||0)){S.pinReset=o.pinReset;if(dropOld()){save();pub();render();}}if(valid(o)&&(o.updated||0)>(S.updated||0)){S=o;if(ensure3())save();if(typeof dropOld==='function'&&dropOld())save();pub();if(cur!==ALL&&!S.profiles.some(p=>p.id===cur))cur=ALL;saved='file';render();}else if((S.updated||0)>((o&&o.updated)||0))save();else{saved='file';paintSave();}}).catch(()=>{saved='local';paintSave();});
 if(ensure3())save();if(cur!==ALL&&!S.profiles.some(p=>p.id===cur))cur=ALL;
 // ---- PIN lock: the Portfolio tab stays hidden until the PIN / password is entered. Only a salted PBKDF2 hash is stored.
 // It is a screen lock for this dashboard – portfolios.json and dashboard.html themselves are not encrypted.
 // Forgot it: run Reset_PIN.bat (writes pinReset into portfolios.json, which cancels any PIN set before that moment).
 const rstAt=()=>Math.max((D.PF&&D.PF.pinReset)||0,S.pinReset||0);
 const dropOld=()=>{if(S.lock&&(S.lock.set||0)<=rstAt()){delete S.lock;return true;}return false;};
 if(dropOld())save();
 let unlocked=false,idleT=null,tries=0,waitTill=0;const IDLE=10*60e3;
 const hasLock=()=>!!(S.lock&&S.lock.hash);const locked=()=>hasLock()&&!unlocked;
 const pub=()=>{window.PF_LOCKED=locked();if(window.evRedraw)window.evRedraw();};
 const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
 const pinHash=async(pin,salt,it)=>{const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:it,hash:'SHA-256'},k,256));};
 const canHash=()=>!!(window.crypto&&crypto.subtle);
 const lockNow=()=>{unlocked=false;open=null;edit=null;clearTimeout(idleT);pub();render();};
 const touch=()=>{clearTimeout(idleT);if(hasLock()&&unlocked)idleT=setTimeout(()=>{if(unlocked)lockNow();},IDLE);};
 ['click','keydown','input'].forEach(ev=>sec.addEventListener(ev,touch,true));
 const askPin=(title,first)=>new Promise(res=>{const d=document.createElement('div');d.className='pinbox';d.innerHTML='<div class="card"><h3>'+title+'</h3><p class="note">'+(first?'4 to 64 characters – digits only works as a PIN, or use any password. ':'')+'</p><input type="password" id="pq1" maxlength="64" autocomplete="new-password" placeholder="'+(first?'New PIN / password':'Current PIN / password')+'">'+(first?'<input type="password" id="pq2" maxlength="64" autocomplete="new-password" placeholder="Type it again">':'')+'<div class="note neg" id="pqm"></div><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:8px"><button class="btn" id="pqc">Cancel</button><button class="btn on" id="pqo">OK</button></div></div>';document.body.appendChild(d);
   const q1=d.querySelector('#pq1'),q2=d.querySelector('#pq2'),m=d.querySelector('#pqm'),done=v=>{d.remove();res(v);};q1.focus();
   const ok=()=>{const a=q1.value;if(first){if(a.length<4){m.textContent='Use at least 4 characters.';return;}if(a!==q2.value){m.textContent='The two entries do not match.';return;}}done(a);};
   d.querySelector('#pqo').onclick=ok;d.querySelector('#pqc').onclick=()=>done(null);d.onkeydown=e=>{if(e.key==='Enter')ok();if(e.key==='Escape')done(null);};});
 const checkPin=async p=>!!p&&hasLock()&&await pinHash(p,S.lock.salt,S.lock.it)===S.lock.hash;
 const setPin=async()=>{if(!canHash()){alert('This browser cannot set a PIN here. Open the dashboard with Start_Dashboard.bat or in Edge / Chrome.');return;}
   if(hasLock()){const c=await askPin('Change PIN – enter the current one');if(c==null)return;if(!await checkPin(c)){alert('That is not the current PIN.');return;}}
   const p=await askPin(hasLock()?'New PIN / password':'Set a PIN / password for the Portfolio tab',true);if(p==null)return;
   const salt=hex(crypto.getRandomValues(new Uint8Array(16))),it=210000;S.lock={salt,hash:await pinHash(p,salt,it),it,set:Date.now()};unlocked=true;save();touch();pub();render();};
 const delPin=async()=>{const c=await askPin('Remove PIN – enter the current one');if(c==null)return;if(!await checkPin(c)){alert('That is not the current PIN.');return;}delete S.lock;unlocked=false;save();pub();render();};
 const lockScreen=()=>'<h2 style="margin-top:0">Portfolio</h2><div class="card pflock"><div class="lk-ico">🔒</div><h3>Portfolio is locked</h3><p class="note">Enter your PIN / password to open it.</p><div class="pfl-row"><input id="pfPin" type="password" maxlength="64" autocomplete="current-password" placeholder="PIN / password"><button class="btn on" id="pfUn">Unlock</button></div><div id="pfLm" class="note neg" style="min-height:18px"></div><p class="note">Forgot it? Double-click <b>Reset_PIN.bat</b> in the research folder, then reload this page.</p></div>';
 const wireLock=()=>{const i=$('#pfPin'),m=$('#pfLm');i.focus();const go=async()=>{const w=waitTill-Date.now();if(w>0){m.textContent='Too many tries – wait '+Math.ceil(w/1000)+' s.';return;}
     if(await checkPin(i.value)){unlocked=true;tries=0;touch();pub();render();}else{tries++;i.value='';if(tries>=5){waitTill=Date.now()+30e3*(tries-4);m.textContent='Wrong PIN. Locked for '+30*(tries-4)+' s.';}else m.textContent='Wrong PIN ('+tries+' of 5 before a pause).';}};
   $('#pfUn').onclick=go;i.onkeydown=e=>{if(e.key==='Enter')go();};};
 const paintSave=()=>{const e=$('#pfSave');if(!e)return;e.className='pfsave'+(saved==='local'?' warn':'');
   e.innerHTML=saved==='file'?'✓ Saved to portfolios.json – the daily refresh tracks these stocks':saved==='local'?'Saved in this browser only. Open the dashboard with <b>Start_Dashboard.bat</b> so changes are saved to portfolios.json and the daily refresh fetches prices, filings and news for your stocks (or Export and put the file in the research folder).':'';};
 // ---- position maths ----
 const pos=h=>{const x=BY[h.sym],ltp=x?x.close:null,q=+h.qty||0,c=+h.price||0,inv=q&&c?q*c:null,val=q&&ltp!=null?q*ltp:null,prev=x&&x.chg1d!=null?ltp/(1+x.chg1d):null;
   return{h,x,ltp,inv,val,pl:inv!=null&&val!=null?val-inv:null,plp:inv&&val!=null?val/inv-1:null,day:q&&prev!=null?q*(ltp-prev):null};};
 // ---- stop loss / target: where the price stands now ----
 const HS=window.HIST||{},NEAR=0.03;
 const firstHit=(sym,from,test)=>{const H=HS[sym+'.NS'];if(!H)return null;const f=(from||'').replace(/-/g,'').slice(2);for(const r of H){if(f&&r[0]<f)continue;if(test(r[1]))return '20'+r[0].slice(0,2)+'-'+r[0].slice(2,4)+'-'+r[0].slice(4);}return null;};
 const rr=p=>{const h=p.h,sl=+h.sl||null,tg=+h.target||null,l=p.ltp,c=+h.price||null,q=+h.qty||0;if(!sl&&!tg)return null;const o={sl,tg};if(l==null)return o;
   o.dSl=sl?sl/l-1:null;o.dTg=tg?tg/l-1:null;o.now=sl&&tg&&l>sl&&l<tg?(tg-l)/(l-sl):null;o.plan=sl&&tg&&c&&c>sl&&tg>c?(tg-c)/(c-sl):null;
   o.riskRs=sl&&q?q*(l-sl):null;o.rewRs=tg&&q?q*(tg-l):null;
   o.st=tg&&l>=tg?'tgt':sl&&l<=sl?'sl':sl&&l/sl-1<=NEAR?'nearSl':tg&&1-l/tg<=NEAR?'nearTg':'open';
   o.tgD=tg?firstHit(h.sym,h.date,v=>v>=tg):null;o.slD=sl?firstHit(h.sym,h.date,v=>v<=sl):null;
   // how far the price has travelled from stop loss (0) to target (1)
   o.prog=sl&&tg?(l-sl)/(tg-sl):null;return o;};
 const RRST={tgt:['good','🎯 Target hit'],sl:['crit','Stop loss hit'],nearSl:['warn','Near stop loss'],nearTg:['good','Near target'],open:['neutral','In range']};
 const rrBar=(o,c)=>{if(o.prog==null)return '';const W=140,X=v=>6+Math.max(0,Math.min(1,v))*(W-12),pe=c?(c-o.sl)/(o.tg-o.sl):null;
   return '<svg viewBox="0 0 '+W+' 16" width="'+W+'" height="16" role="img" aria-label="price between stop loss and target"><line x1="6" x2="'+(W-6)+'" y1="8" y2="8" stroke="var(--grid)" stroke-width="4" stroke-linecap="round"/>'+
     '<line x1="6" x2="'+X(o.prog)+'" y1="8" y2="8" stroke="'+(o.prog>=(pe??0)?'var(--good)':'var(--down)')+'" stroke-width="4" stroke-linecap="round" opacity=".55"/>'+
     '<line x1="6" x2="6" y1="2" y2="14" stroke="var(--crit)" stroke-width="2"/><line x1="'+(W-6)+'" x2="'+(W-6)+'" y1="2" y2="14" stroke="var(--good)" stroke-width="2"/>'+
     (pe!=null&&pe>0&&pe<1?'<line x1="'+X(pe)+'" x2="'+X(pe)+'" y1="3" y2="13" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="2 1"/>':'')+
     '<circle cx="'+X(o.prog)+'" cy="8" r="5" fill="var(--up)" stroke="var(--surface)" stroke-width="2"/></svg>';};
 const rrCell=p=>{const o=rr(p);if(!o)return '<td><span class="note">set SL / target ✎</span></td>';if(p.ltp==null)return '<td class="note">SL '+(o.sl?rs2(o.sl):'–')+' · T '+(o.tg?rs2(o.tg):'–')+'</td>';
   const st=RRST[o.st];return '<td class="rrc">'+rrBar(o,+p.h.price||null)+'<div class="note">'+(o.sl?'SL '+rs2(o.sl)+' <span class="neg">('+pct(o.dSl)+')</span>':'no SL')+' · '+(o.tg?'T '+rs2(o.tg)+' <span class="pos">('+pct(o.dTg)+')</span>':'no target')+'</div>'+
     '<div class="note">'+(o.now!=null?'R:R now <b>1 : '+o.now.toFixed(1)+'</b> · ':'')+tag(st[0],st[1])+'</div></td>';};
 // ---- one activity list per stock, from every source ----
 const TY={filing:['Filing','var(--c1)'],action:['Corporate action','var(--c2)'],result:['Results / board','var(--c3)'],deal:['Bulk / block deal','var(--c4)'],insider:['Insider / promoter','var(--c5)'],holding:['Shareholding','var(--c6)'],news:['News','var(--c7)']};
 const nseU=s=>'https://www.nseindia.com/get-quotes/equity?symbol='+encodeURIComponent(s);
 const qn=v=>v==null?'':Math.abs(v)>=1e5?(v/1e5).toFixed(2)+' lakh':Math.round(v).toLocaleString('en-IN');
 const acts=sym=>{const f=FEED[sym];if(!f)return[];const L=[];
   f.ann.forEach(a=>L.push({d:a.t,ty:a.c==='action'?'action':a.c==='results'||a.c==='meeting'?'result':a.c==='insider'?'insider':'filing',title:a.sub||'Announcement',text:a.d,u:a.u}));
   f.act.forEach(a=>L.push({d:a.t||a.ex,ty:'action',title:a.p,text:'Ex-date '+dshort(a.ex)+(a.rec?' · record date '+dshort(a.rec):''),up:a.ex>=today}));
   f.meet.forEach(m=>L.push({d:m.t,ty:'result',title:'Board meeting on '+dshort(m.md)+(m.p&&!/intimation/i.test(m.p)?' – '+m.p:''),u:m.u,up:m.md>=today}));
   f.res.forEach(r=>L.push({d:r.t,ty:'result',title:'Financial results filed – '+(r.rel||'')+(r.per?', period ended '+r.per:''),text:[r.aud,r.cons].filter(Boolean).join(' · ')}));
   f.deals.forEach(z=>L.push({d:z.d,ty:'deal',title:z.k+' deal: '+z.who+' '+(z.side==='BUY'?'bought':'sold')+' '+qn(z.q)+' shares @ ₹'+z.px,text:'Value ≈ '+rs(z.q*z.px)}));
   f.pit.forEach(p=>L.push({d:p.filed||p.from,ty:'insider',title:(p.cat||'Insider')+' – '+(p.who||'')+': '+(p.type||'')+' '+qn(p.q)+' shares'+(p.val?' (≈ '+rs(p.val)+')':''),text:[p.mode,p.from?'on '+dshort(p.from):'',p.post!=null?'holding after: '+p.post+'%':''].filter(Boolean).join(' · '),u:p.u}));
   f.shp.forEach((r,i)=>{const pv=f.shp[i-1],dl=(k,l)=>r[k]==null?'':l+' '+r[k].toFixed(2)+'%'+(pv&&pv[k]!=null?' ('+(r[k]-pv[k]>=0?'+':'')+(r[k]-pv[k]).toFixed(2)+')':'');
     L.push({d:r.filed||r.asOn,ty:'holding',title:'Shareholding pattern as on '+dshort(r.asOn),text:[dl('prom','Promoter'),dl('fii','FII'),dl('dii','DII'),dl('mf','MF'),dl('retail','Retail'),r.pledge?'Pledged '+r.pledge+'% of promoter shares':''].filter(Boolean).join(' · '),u:r.u});});
   const cut=new Date(Date.parse(today)-400*864e5).toISOString().slice(0,10);
   (f.yh.div||[]).forEach(v=>v.d>=cut&&L.push({d:v.d,ty:'action',title:'Dividend ₹'+(+v.a).toFixed(2)+' per share',text:'ex-date (Yahoo Finance)'}));
   (f.yh.split||[]).forEach(v=>L.push({d:v.d,ty:'action',title:'Split / bonus '+v.r,text:'Yahoo Finance records bonus issues as splits'}));
   f.news.forEach(n=>L.push({d:n.t,ty:'news',title:n.title,text:n.src,u:n.u}));
   return L.map(z=>Object.assign(z,{sym})).sort((a,b)=>String(b.d).localeCompare(String(a.d)));};
 const upcoming=sym=>{const f=FEED[sym];if(!f)return[];return f.act.filter(a=>a.ex>=today).map(a=>({d:a.ex,t:a.p.toLowerCase().replace(/^./,c=>c.toUpperCase())+' (ex-date)'})).concat(f.meet.filter(m=>m.md>=today).map(m=>({d:m.md,t:'Board meeting'+(m.p&&!/intimation/i.test(m.p)?' – '+m.p:'')}))).sort((a,b)=>a.d.localeCompare(b.d));};
 const item=(z,showSym)=>'<div class="fi'+(prevSeen&&z.d>prevSeen&&z.d<=nowT?' new':'')+'"><div class="fd">'+dshort(z.d)+'</div><div class="fb">'+(showSym?'<span class="fsym">'+esc(z.sym)+'</span>':'')+'<span class="ft" style="--cc:'+TY[z.ty][1]+'">'+TY[z.ty][0]+'</span>'+(z.up?'<span class="tag" style="margin-right:6px"><i style="background:var(--warn)"></i>upcoming</span>':'')+
   (z.u?'<a href="'+esc(z.u)+'" target="_blank" rel="noopener">'+esc(z.title)+'</a>':esc(z.title))+(z.text?'<div class="note">'+esc(z.text)+'</div>':'')+'</div></div>';
 // ---- profile bar & add form ----
 const bar=()=>{const P=S.profiles,rest=P.slice(3),b=(id,l,n)=>'<button class="btn pfp'+(cur===id||(id===ALL&&isAll())?' on':'')+'" data-p="'+id+'"'+(id!==ALL?' title="Double-click to rename"':'')+'>'+l+' <span class="hk">'+n+'</span></button>';
   return '<div class="pfbar">'+b(ALL,'All',P.reduce((a,p)=>a+p.holdings.length,0))+P.slice(0,3).map(p=>b(p.id,esc(p.name),p.holdings.length)).join('')+
   (rest.length?'<select id="pfOther" class="btn'+(rest.some(p=>p.id===cur)?' on':'')+'"><option value="">Others ('+rest.length+') ▾</option>'+rest.map(p=>'<option value="'+p.id+'"'+(p.id===cur?' selected':'')+'>'+esc(p.name)+' ('+p.holdings.length+')</option>').join('')+'</select>':'')+
   '<button class="btn" id="pfNew">+ New portfolio</button><span style="flex:1"></span>'+(isAll()?'':'<button class="btn" id="pfRen">Rename</button><button class="btn" id="pfDel">Delete portfolio</button>')+'<button class="btn'+(hideAmt?' on':'')+'" id="pfHide" title="Hide or show rupee amounts and quantities">'+(hideAmt?'👁 Show amounts':'👁 Hide amounts')+'</button>'+(hasLock()?'<button class="btn" id="pfLock" title="Lock the Portfolio tab now (also locks after 10 minutes without activity)">🔒 Lock</button><button class="btn" id="pfPinSet">Change PIN</button><button class="btn" id="pfPinDel">Remove PIN</button>':'<button class="btn" id="pfPinSet" title="Ask for a PIN / password before showing the Portfolio tab">🔒 Set PIN</button>')+'<button class="btn" id="pfExp" title="Download portfolios.json">Export</button><label class="btn" style="cursor:pointer">Import<input type="file" id="pfImp" accept=".json,application/json" hidden></label></div><div id="pfSave" class="pfsave"></div>';};
 const stratBar=()=>{const all=(isAll()?S.profiles:[prof()]).flatMap(p=>p.holdings),n=f=>all.filter(f).length,L=strats();
   return '<div class="fbar" style="margin:0 0 10px"><span class="note">Strategy:</span><button class="btn sfb'+(sf==='all'?' on':'')+'" data-f="all">All <span class="hk">'+all.length+'</span></button>'+L.map(z=>'<button class="btn sfb'+(sf===z?' on':'')+'" data-f="'+esc(z)+'">'+esc(z)+' <span class="hk">'+n(h=>h.strategy===z)+'</span></button>').join('')+(n(h=>!h.strategy)?'<button class="btn sfb'+(sf==='none'?' on':'')+'" data-f="none">No strategy <span class="hk">'+n(h=>!h.strategy)+'</span></button>':'')+'</div>';};
 // risk taken at entry = qty × (buy price − stop loss); a stop at/above cost means profit is locked in
 const eRisk=h=>{const q=+h.qty||0,c=+h.price||0,sl=+h.sl||0;if(!q||!c||!sl)return null;return {rs:q*(c-sl),p:(c-sl)/c};};
 const eRiskCell=h=>{const e=eRisk(h);if(!e)return '<td class="n"><span class="note">–</span></td>';return e.rs>0?'<td class="n">'+rs(e.rs)+'<div class="note">'+pu(e.p)+' of invested</div></td>':'<td class="n pos">locked '+signed(-e.rs)+'<div class="note">stop ≥ cost</div></td>';};
 const addForm=()=>'<div class="card" style="margin:12px 0"><h3>Add a stock'+(isAll()?'':' to “'+esc(prof().name)+'”')+'</h3><div class="pfadd"><label>Stock (any NSE stock, incl. T2T)<div class="lkw" style="max-width:none;min-width:0"><input id="pfQ" autocomplete="off" placeholder="Name or symbol" value="'+(pick?esc((EQN[pick]||pick)+' ('+pick+')'):'')+'"><div id="pfS" class="lks"></div></div></label>'+
   '<label>Quantity<input id="pfQty" inputmode="decimal" placeholder="blank = watch only"></label><label>Buy price ₹<input id="pfPx" inputmode="decimal" value="'+(pick&&BY[pick]?BY[pick].close:'')+'"></label><label>Buy date<input id="pfDt" type="date" value="'+today+'"></label><label>Stop loss ₹<input id="pfSl" inputmode="decimal" placeholder="optional"></label><label>Target ₹<input id="pfTg" inputmode="decimal" placeholder="optional"></label><label>Strategy<input id="pfStr" list="pfStrL" maxlength="60" placeholder="optional"><datalist id="pfStrL">'+strats().map(z=>'<option value="'+esc(z)+'">').join('')+'</datalist></label>'+(isAll()?'<label>Portfolio<select id="pfTo">'+S.profiles.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('')+'</select></label>':'')+'<label>Note<input id="pfNote" maxlength="300" placeholder="optional"></label><button class="btn on" id="pfAdd" style="height:34px">Add</button></div><div id="pfCalc" class="pfcalc"></div><div class="note" id="pfMsg" style="margin-top:6px">Adding a stock you already hold here averages the price (and updates stop loss / target if you fill them). Leave quantity blank to just watch it. Stop loss, target and strategy are optional – pick Advanced GFS / GFS or type your own strategy name.</div></div>';
 // ---- holdings table ----
 const COLP=[['Stock','name'],['Strategy','strat'],['Qty','qty'],['Avg cost','cost'],['Invested','inv'],['Last','ltp'],['Day','day'],['Value','value'],['P&L','pl'],['P&L %','plp'],['Stop loss → Target','rr'],['Risk @ entry','erisk'],['Weight','w'],['1W','r1w'],['1M','r1m'],[(X.dot?X.dot('S'):'')+'S','d'],[(X.dot?X.dot('F'):'')+'F','wk'],[(X.dot?X.dot('G'):'')+'G','m'],['GFS signal','sig'],['Activity','act'],['','']];
 const sv=(p,k,tot)=>({name:p.h.sym,strat:(p.h.strategy||'~').toLowerCase(),qty:+p.h.qty||0,cost:+p.h.price||0,inv:p.inv,erisk:(e=>e?e.rs:null)(eRisk(p.h)),ltp:p.ltp,day:p.x?p.x.chg1d:null,value:p.val,pl:p.pl,plp:p.plp,rr:(o=>o?{tgt:0,nearTg:1,open:2,nearSl:3,sl:4}[o.st]*10+(o.prog==null?5:1-Math.min(1,Math.max(0,o.prog))):null)(rr(p)),w:tot&&p.val?p.val/tot:null,r1w:p.x&&p.x.r1w,r1m:p.x&&p.x.r1m,d:p.x&&p.x.rsi.d,wk:p.x&&p.x.rsi.w,m:p.x&&p.x.rsi.m,sig:p.x?{adv:0,gfs:1,wm:2,gonly:3,none:4,rev:5,bear:6}[p.x.signal]:9,act:acts(p.h.sym).filter(z=>z.d>=new Date(Date.parse(today)-7*864e5).toISOString().slice(0,10)).length})[k];
 const alerts=()=>{const L=rows().map(posR).map(p=>({p,o:rr(p)})).filter(z=>z.o&&z.o.st&&z.o.st!=='open');if(!L.length)return '';const nm=p=>esc(p.x?p.x.name:EQN[p.h.sym]||p.h.sym);
   const line=({p,o})=>o.st==='tgt'?'🎯 <b>Target hit – '+nm(p)+'</b>: last '+rs2(p.ltp)+' ≥ target '+rs2(o.tg)+(o.tgD?' (first closed above it on '+dshort(o.tgD)+')':'')+(p.h.qty&&p.h.price?' · gain if booked at last close '+signed(p.h.qty*(p.ltp-p.h.price)):''):
     o.st==='sl'?'⛔ <b>Stop loss hit – '+nm(p)+'</b>: last '+rs2(p.ltp)+' ≤ stop loss '+rs2(o.sl)+(o.slD?' (first closed below it on '+dshort(o.slD)+')':''):
     o.st==='nearSl'?'⚠️ <b>Near stop loss – '+nm(p)+'</b>: '+rs2(p.ltp)+' is '+pu(-o.dSl)+' above stop loss '+rs2(o.sl):'↗ <b>Near target – '+nm(p)+'</b>: '+rs2(p.ltp)+' is '+pu(o.dTg)+' below target '+rs2(o.tg);
   const ord={tgt:0,sl:1,nearSl:2,nearTg:3};L.sort((a,b)=>ord[a.o.st]-ord[b.o.st]);
   const xb=({p,o})=>(o.st==='sl'||o.st==='tgt')&&p.h.qty&&p.h.price?' <button class="btn pfXit" data-key="'+p.key+'" data-r="'+(o.st==='sl'?'sl':'target')+'" title="Record the sale: moves it to Closed trades with the booked P&L">Book exit at '+(o.st==='sl'?'stop loss':'target')+'</button>':'';
   return '<div class="callout'+(L.some(z=>z.o.st==='tgt')?' blue':'')+'" style="margin:0 0 12px"><b>Stop loss & target alerts</b> <span class="note">(last close, '+(T.items.find(i=>i.grp==='stocks')||{}).date+')</span><ul class="tight">'+L.map(z=>'<li>'+line(z)+xb(z)+'</li>').join('')+'</ul></div>';};
 // the exit / sell form, under the holding's row; the reason fills in the price and the date it was first hit
 const exitPre=(p,reason)=>{const o=rr(p)||{};return reason==='sl'?{px:o.sl||'',d:o.slD||today}:reason==='target'?{px:o.tg||'',d:o.tgD||today}:{px:p.ltp??'',d:today};};
 const exitForm=p=>{const h=p.h,o=rr(p),reason=exitR||(o&&o.st==='sl'?'sl':o&&o.st==='tgt'?'target':'manual'),pre=exitPre(p,reason);
   return '<tr class="pfedit"><td colspan="'+COLP.length+'"><div class="card" style="margin:4px 0 8px"><h3>Exit '+esc(EQN[h.sym]||h.sym)+' <span class="note">· '+esc(p.pr.name)+' · holding '+qf(h.qty)+' @ '+cost(+h.price)+'</span></h3>'+
     '<div class="pfadd" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))"><label>Why<select id="xR">'+Object.entries(EXR).map(([k,[,l]])=>'<option value="'+k+'"'+(k===reason?' selected':'')+'>'+(k==='manual'?'Sold (my own exit)':l.replace('🎯 ',''))+'</option>').join('')+'</select></label>'+
     '<label>Quantity sold<input id="xQ" inputmode="decimal" value="'+esc(h.qty)+'"></label><label>Exit / sell price ₹<input id="xP" inputmode="decimal" value="'+esc(pre.px)+'"></label><label>Exit date<input id="xD" type="date" value="'+esc(pre.d)+'"></label>'+
     '<button class="btn on" id="xOk" style="height:34px">Book exit</button><button class="btn" id="xNo" style="height:34px">Cancel</button></div><div id="xCalc" class="pfcalc"></div></div></td></tr>';};
 const holdings=()=>{const P=rows().map(posR),tot=P.reduce((a,p)=>a+(p.val||0),0);
   P.sort((a,b)=>{const va=sv(a,pk,tot),vb=sv(b,pk,tot);if(va==null&&vb==null)return 0;if(va==null)return 1;if(vb==null)return -1;return (va<vb?-1:va>vb?1:0)*pd;});
   if(!P.length)return '<div class="card"><p class="note">'+(sf!=='all'?'No stocks with this strategy here.':isAll()?'No stocks in any portfolio yet – add one above.':'No stocks in this portfolio yet – add one above.')+'</p></div>';
   return '<div class="card hscroll"><table class="td"><tr>'+COLP.map(([l,k])=>'<th class="'+(k&&!['name','strat','sig','act','rr'].includes(k)?'n ':'')+(k?'srt pfh':'')+'" data-k="'+k+'">'+l+(pk===k&&k?(pd>0?' ▲':' ▼'):'')+'</th>').join('')+'</tr>'+
     P.map(p=>{const h=p.h,x=p.x,s=h.sym,a7=sv(p,'act',tot),up=upcoming(s)[0],K=p.key;
       if(edit===K)return '<tr class="pfedit"><td><b>'+esc(EQN[s]||s)+'</b><div class="note">'+s+' · '+esc(p.pr.name)+'</div></td><td><input id="eStr" list="pfStrL" value="'+esc(h.strategy||'')+'" placeholder="strategy" maxlength="60"></td><td><input id="eQty" value="'+esc(h.qty??'')+'" inputmode="decimal"></td><td><input id="ePx" value="'+esc(h.price??'')+'" inputmode="decimal"></td><td colspan="2"><input id="eDt" type="date" value="'+esc(h.date||'')+'"></td><td><input id="eSl" value="'+esc(h.sl??'')+'" placeholder="stop loss" inputmode="decimal"></td><td><input id="eTg" value="'+esc(h.target??'')+'" placeholder="target" inputmode="decimal"></td><td colspan="4"><input id="eNote" value="'+esc(h.note||'')+'" placeholder="note" maxlength="300"></td><td colspan="6"><input id="eNews" value="'+esc(h.news||'')+'" placeholder="custom news search words (optional)" maxlength="200"></td><td colspan="2"><button class="btn on" id="eOk">Save</button> <button class="btn" id="eNo">Cancel</button></td></tr>';
       return '<tr class="clk'+(open===K?' sel':'')+'" data-key="'+K+'"><td><b>'+esc(x?x.name:EQN[s]||s)+'</b> '+(x&&X.capB?X.capB(x):'')+serT(s)+'<div class="note">'+s+(x&&x.industry?' · '+esc(x.industry):'')+(h.note?' · '+esc(h.note):'')+(!x?' · <b>price after next refresh</b>':'')+(isAll()?' · <span class="capb">'+esc(p.pr.name)+'</span>':'')+'</div>'+(h.qty&&h.price?'<button class="btn pfXit pfXn" data-key="'+K+'" title="Sold it? Enter the exit / sell price (stop loss hit, target hit or your own sale)">Exit / Sell</button>':'')+'</td><td>'+(h.strategy?'<b>'+esc(h.strategy)+'</b><div>'+stratChk(h,x)+'</div>':'<span class="note">–</span>')+'</td>'+
         '<td class="n">'+(h.qty?qf(h.qty):'<span class="note">watch</span>')+'</td><td class="n">'+(h.price?cost(+h.price):'–')+'</td><td class="n">'+rs(p.inv)+'</td><td class="n">'+(p.ltp!=null?rs2(p.ltp):'–')+'</td><td class="n '+cls(x&&x.chg1d)+'">'+(x?pct(x.chg1d):'–')+(p.day!=null?'<div class="note">'+signed(p.day)+'</div>':'')+'</td>'+
         '<td class="n">'+rs(p.val)+'</td><td class="n '+cls(p.pl)+'">'+signed(p.pl)+'</td><td class="n '+cls(p.plp)+'">'+pct(p.plp)+'</td>'+rrCell(p)+eRiskCell(h)+'<td class="n">'+(tot&&p.val?pu(p.val/tot):'–')+'</td><td class="n '+cls(x&&x.r1w)+'">'+(x?pct(x.r1w):'–')+'</td><td class="n '+cls(x&&x.r1m)+'">'+(x?pct(x.r1m):'–')+'</td>'+
         (x&&X.rc?X.rc(x.rsi.d,x.zone.d)+X.rc(x.rsi.w,x.zone.w)+X.rc(x.rsi.m,x.zone.m):'<td class="n">–</td><td class="n">–</td><td class="n">–</td>')+'<td>'+(x&&X.SIG&&X.SIG[x.signal]?tag(X.SIG[x.signal][0],X.SIG[x.signal][1]):'<span class="note">–</span>')+'</td>'+
         '<td>'+(a7?'<b>'+a7+'</b> <span class="note">in 7 days</span>':'<span class="note">–</span>')+(up?'<div class="note">▸ '+dshort(up.d)+': '+esc(up.t.slice(0,40))+'</div>':'')+'</td>'+
         '<td style="white-space:nowrap">'+(h.qty&&h.price?'<button class="btn pfXit" data-key="'+K+'" title="Sold it? Enter the exit / sell price (stop loss hit, target hit or your own sale)">Exit</button> ':'')+'<button class="btn pfE" data-key="'+K+'" title="Edit">✎</button> <button class="btn pfX" data-key="'+K+'" title="Remove from '+esc(p.pr.name)+' (no exit recorded)">✕</button></td></tr>'+
         (exitK===K?exitForm(p):'')+
         (open===K?'<tr class="dt"><td colspan="'+COLP.length+'" style="padding:0"><div class="card hub" id="pfHub" style="margin:6px 0 10px"></div></td></tr>':'');}).join('')+'</table></div>';};
 const closedBox=()=>{const C=closedRows().sort((a,b)=>String(b.c.exitDate||'').localeCompare(String(a.c.exitDate||'')));if(!C.length)return '';
   const tot=C.reduce((a,z)=>a+cPl(z.c),0),inv=C.reduce((a,z)=>a+(+z.c.qty||0)*(+z.c.price||0),0),win=C.filter(z=>cPl(z.c)>0).length,n=k=>C.filter(z=>z.c.reason===k).length;
   return '<h2>Closed trades – booked P&L</h2><p class="note">'+C.length+' exit'+(C.length>1?'s':'')+' · booked <b class="'+cls(tot)+'">'+signed(tot)+'</b>'+(inv?' ('+pct(tot/inv)+' on the money put in)':'')+' · '+win+' won, '+(C.length-win)+' lost · '+n('sl')+' stop loss, '+n('target')+' target, '+n('manual')+' sold by you</p>'+
     '<div class="card hscroll"><table class="td"><tr><th>Stock</th><th>Strategy</th><th class="n">Qty</th><th class="n">Buy</th><th class="n">Exit / sell</th><th>Why</th><th class="n">P&L</th><th class="n">P&L %</th><th class="n">R</th><th class="n">Held</th><th></th></tr>'+
     C.map(({c,pr})=>{const pl=cPl(c),r=cR(c),hd=heldD(c),ex=EXR[c.reason]||EXR.manual;
       return '<tr><td><b>'+esc(EQN[c.sym]||c.sym)+'</b><div class="note">'+c.sym+(c.note?' · '+esc(c.note):'')+(isAll()?' · <span class="capb">'+esc(pr.name)+'</span>':'')+'</div></td><td>'+(c.strategy?esc(c.strategy):'<span class="note">–</span>')+'</td>'+
         '<td class="n">'+qf(c.qty)+'</td><td class="n">'+cost(+c.price)+(c.date?'<div class="note">'+dshort(c.date)+'</div>':'')+'</td><td class="n">'+rs2(+c.exitPrice)+'<div class="note">'+dshort(c.exitDate)+'</div></td><td>'+tag(ex[0],ex[1])+'</td>'+
         '<td class="n '+cls(pl)+'">'+signed(pl)+'</td><td class="n '+cls(pl)+'">'+pct(cPlp(c))+'</td><td class="n '+cls(r)+'">'+(r==null?'–':(r>0?'+':'')+r.toFixed(1)+'R')+'</td><td class="n">'+(hd==null?'–':hd+' d')+'</td>'+
         '<td style="white-space:nowrap"><button class="btn pfUx" data-p="'+pr.id+'" data-id="'+esc(c.id)+'" title="Undo this exit: the shares go back into the holding">↩ Undo</button> <button class="btn pfDx" data-p="'+pr.id+'" data-id="'+esc(c.id)+'" title="Delete this closed trade">✕</button></td></tr>';}).join('')+'</table></div>';};
 const summary=()=>{const P=rows().map(posR),inv=P.reduce((a,p)=>a+(p.inv||0),0),val=P.reduce((a,p)=>a+(p.val||0),0),day=P.reduce((a,p)=>a+(p.day||0),0),xs=P.filter(p=>p.x),c=f=>xs.filter(f).length;
   const up=[...new Set(rows().map(r=>r.h.sym))].flatMap(sy=>upcoming(sy).map(u=>({...u,s:sy}))).filter(u=>u.d<=new Date(Date.parse(today)+30*864e5).toISOString().slice(0,10)).sort((a,b)=>a.d.localeCompare(b.d));
   return '<div class="grid g4" style="margin-bottom:12px"><div class="card"><h3>Current value</h3><div class="big">'+rs(val)+'</div><div class="note">Invested '+rs(inv)+' · last close '+(T.items[0]?T.items.find(i=>i.grp==='stocks').date:'')+'</div></div>'+
     '<div class="card"><h3>Total P&L</h3><div class="big '+cls(val-inv)+'">'+(inv?signed(val-inv):'–')+'</div><div class="note">'+(inv?pct(val/inv-1)+' on invested':'add quantity & price to track P&L')+'</div>'+(()=>{const C=closedRows();if(!C.length)return '';const b=C.reduce((a,z)=>a+cPl(z.c),0);return '<div class="note">Booked from '+C.length+' exit'+(C.length>1?'s':'')+': <b class="'+cls(b)+'">'+signed(b)+'</b></div>';})()+'</div>'+
     '<div class="card"><h3>Today</h3><div class="big '+cls(day)+'">'+signed(day)+'</div><div class="note">'+(val?pct(day/(val-day))+' · NIFTY 50 '+pct((T.items.find(i=>i.sym==='^NSEI')||{}).chg1d):'')+'</div></div>'+
     '<div class="card"><h3>Your GFS strategy</h3><div class="big">'+c(p=>p.x.adv)+' <span class="note">Advanced GFS</span> · '+c(p=>p.x.gfs)+' <span class="note">GFS</span></div><div class="note">'+c(p=>p.x.signal==='rev')+' lost 60 (reversal) · '+c(p=>p.x.below>=2)+' bearish (&lt;40) · '+xs.length+' of '+P.length+' with data</div></div>'+
     (()=>{const R=P.map(rr).filter(Boolean),n=k=>R.filter(o=>o.st===k).length,risk=P.reduce((a,p)=>{const o=rr(p);return a+(o&&o.riskRs>0?o.riskRs:0);},0),rew=P.reduce((a,p)=>{const o=rr(p);return a+(o&&o.rewRs>0?o.rewRs:0);},0);
     return '<div class="card"><h3>Stop loss & targets</h3>'+(R.length?'<div class="big">'+n('tgt')+' <span class="note">target hit</span> · '+n('sl')+' <span class="note">SL hit</span></div><div class="note">'+n('nearSl')+' near SL · '+n('nearTg')+' near target · '+R.length+' of '+P.length+' have levels</div><div class="note">At risk to SL: <span class="neg">'+rs(risk)+'</span> · to target: <span class="pos">'+rs(rew)+'</span></div>':'<div class="note">Set a stop loss and / or target with ✎ to track risk and reward.</div>')+'</div>';})()+
     '<div class="card"><h3>Coming up (30 days)</h3>'+(up.length?up.slice(0,4).map(u=>'<div class="note"><b>'+dshort(u.d)+'</b> '+u.s+': '+esc(u.t)+'</div>').join(''):'<div class="note">No ex-dates or board meetings announced for these stocks.</div>')+'</div></div>';};
 // ---- feed for the whole profile ----
 const feedBox=()=>{const all=[...new Set(rows().map(r=>r.h.sym))].flatMap(acts),L=all.filter(z=>(ftype==='all'||z.ty===ftype)&&(!onlyNew||(prevSeen&&z.d>prevSeen)));const cnt=t=>all.filter(z=>z.ty===t).length;
   return '<h2>Activity – everything about your stocks in one place</h2><p>Exchange filings, corporate actions (dividend, split, bonus, rights, buyback), results & board meetings, bulk / block deals, insider & promoter trades, shareholding changes (promoter / FII / DII / MF / retail / pledge) and news – newest first.</p>'+
     '<div class="fbar" style="margin-bottom:6px"><button class="btn fty'+(ftype==='all'?' on':'')+'" data-t="all">All <span class="hk">'+all.length+'</span></button>'+Object.entries(TY).map(([k,[l]])=>'<button class="btn fty'+(ftype===k?' on':'')+'" data-t="'+k+'">'+l+' <span class="hk">'+cnt(k)+'</span></button>').join('')+'<label class="note" style="display:flex;gap:4px;align-items:center;margin-left:8px"><input type="checkbox" id="pfNewOnly"'+(onlyNew?' checked':'')+'> new since last visit</label></div>'+
     '<div class="card">'+(L.length?L.slice(0,showN).map(z=>item(z,true)).join('')+(L.length>showN?'<p style="text-align:center"><button class="btn" id="pfMore">Show more ('+(L.length-showN)+')</button></p>':''):'<p class="note">'+(rows().length?'Nothing yet for this filter. Filings and news are collected at each refresh – see the note below.':'Add stocks to see their filings and news here.')+'</p>')+'</div>';};
 // ---- per-stock hub ----
 const hub=key=>{const box=$('#pfHub'),r=findKey(key);if(!box||!r)return;const h=r.h,sym=h.sym,x=BY[sym],f=FEED[sym],L=acts(sym),p=posR(r);
   const tabs=[['all','Everything'],...Object.entries(TY).map(([k,[l]])=>[k,l])];
   const shp=f&&f.shp.length?'<div class="hscroll"><table class="td"><tr><th>Quarter (as on)</th><th class="n">Promoter</th><th class="n">FII</th><th class="n">DII</th><th class="n">of which MF</th><th class="n">Insurance</th><th class="n">Retail (&lt;₹2 L)</th><th class="n">Promoter pledge</th></tr>'+
     f.shp.slice().reverse().map((r,i,a)=>{const pv=a[i+1],c=k=>'<td class="n">'+(r[k]==null?'–':r[k].toFixed(2)+'%')+(pv&&pv[k]!=null&&r[k]!=null&&Math.abs(r[k]-pv[k])>=0.005?' <span class="'+cls(r[k]-pv[k])+'">'+(r[k]>pv[k]?'▲':'▼')+Math.abs(r[k]-pv[k]).toFixed(2)+'</span>':'')+'</td>';
       return '<tr><td><a href="'+esc(r.u)+'" target="_blank" rel="noopener">'+dshort(r.asOn)+'</a></td>'+c('prom')+c('fii')+c('dii')+c('mf')+c('ins')+c('retail')+c('pledge')+'</tr>';}).join('')+'</table></div>':'';
   box.innerHTML='<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center"><div><b style="font-size:16px">'+esc(x?x.name:EQN[sym]||sym)+'</b> <span class="note">'+sym+(x?' · '+x.date:'')+'</span></div><div style="display:flex;gap:6px;flex-wrap:wrap">'+(x?'<button class="btn" id="pfLook">Full analysis & peer comparison →</button>':'')+'<a class="btn" href="'+nseU(sym)+'" target="_blank" rel="noopener">Open on NSE ↗</a><button class="btn" id="pfHubX">Close</button></div></div>'+
     '<div class="grid g4" style="margin-top:8px"><div class="card" style="padding:10px 12px"><h3>Position · '+esc(r.pr.name)+'</h3>'+(h.strategy?'<div class="note">Strategy: <b>'+esc(h.strategy)+'</b> '+stratChk(h,x)+'</div>':'')+(h.qty?'<div class="note">'+qf(h.qty)+' @ '+cost(+h.price)+(h.date?' since '+dshort(h.date):'')+'</div><div class="big '+cls(p.pl)+'">'+signed(p.pl)+'</div><div class="note">'+pct(p.plp)+' · value '+rs(p.val)+'</div>':'<div class="note">Watch only</div>')+(()=>{const o=rr(p);if(!o)return '<div class="note" style="margin-top:4px">No stop loss / target – set with ✎</div>';
       return '<div style="margin-top:6px">'+rrBar(o,+h.price||null)+'</div><div class="note">Stop loss '+(o.sl?rs2(o.sl)+' ('+pct(o.dSl)+')'+(o.riskRs!=null?' · risk '+rs(o.riskRs):''):'–')+'</div><div class="note">Target '+(o.tg?rs2(o.tg)+' ('+pct(o.dTg)+')'+(o.rewRs!=null?' · reward '+rs(o.rewRs):''):'–')+'</div>'+
       '<div class="note">'+(o.plan!=null?'Planned R:R 1 : '+o.plan.toFixed(1):'')+(o.now!=null?(o.plan!=null?' · ':'')+'now 1 : '+o.now.toFixed(1):'')+'</div><div style="margin-top:3px">'+tag(RRST[o.st][0],RRST[o.st][1])+(o.tgD?' <span class="note">first hit '+dshort(o.tgD)+'</span>':o.slD?' <span class="note">first hit '+dshort(o.slD)+'</span>':'')+'</div>';})()+'</div>'+
     (x?'<div class="card" style="padding:10px 12px"><h3>GFS (your strategy)</h3><div class="big">'+(X.SIG&&X.SIG[x.signal]?X.SIG[x.signal][1]:'No setup')+'</div><div class="note">S '+(x.rsi.d==null?'–':x.rsi.d.toFixed(0))+' · F '+(x.rsi.w==null?'–':x.rsi.w.toFixed(0))+' · G '+(x.rsi.m==null?'–':x.rsi.m.toFixed(0))+'</div><div class="note">'+(x.zone.d?x.zone.d.label:'')+'</div></div>'+
       '<div class="card" style="padding:10px 12px"><h3>Market</h3><div class="note">Market cap '+(X.mc?X.mc(x.mcap):'–')+' '+(x.cap?'('+x.cap+')':'')+'</div><div class="note">1W '+pct(x.r1w)+' · 1M '+pct(x.r1m)+' · 1Y '+pct(x.r1y)+'</div><div class="note">'+(x.hi?'52W high '+pct(x.hi.d52)+' · ATH '+pct(x.hi.dAth):'')+'</div></div>':'<div class="card" style="padding:10px 12px"><div class="note">Prices and GFS appear after the next refresh.</div></div>')+
     '<div class="card" style="padding:10px 12px"><h3>Coming up</h3>'+(upcoming(sym).map(u=>'<div class="note"><b>'+dshort(u.d)+'</b> '+esc(u.t)+'</div>').join('')||'<div class="note">Nothing announced.</div>')+'</div></div>'+
     (shp?'<h3 style="margin:14px 0 6px">Shareholding pattern – who is buying, who is selling</h3>'+shp:'')+
     '<div class="hubt">'+tabs.map(([k,l])=>{const n=k==='all'?L.length:L.filter(z=>z.ty===k).length;return '<button class="btn hbt'+(hubTab===k?' on':'')+'" data-t="'+k+'">'+l+' <span class="hk">'+n+'</span></button>';}).join('')+'</div>'+
     (()=>{const l=L.filter(z=>hubTab==='all'||z.ty===hubTab);return l.length?l.slice(0,150).map(z=>item(z,false)).join(''):'<p class="note">'+(!f?'Not collected yet – this stock is fetched at the next refresh.':hubTab==='holding'?'No shareholding filing seen yet. Companies file once a quarter (within 21 days of quarter-end); it appears here when NSE publishes the next one.':'Nothing in this category yet.')+'</p>';})();
   box.querySelector('#pfHubX').onclick=e=>{e.stopPropagation();open=null;render();};
   if($('#pfLook'))$('#pfLook').onclick=e=>{e.stopPropagation();window.lookupStock&&window.lookupStock(sym+'.NS');};
   box.querySelectorAll('.hbt').forEach(b=>b.onclick=e=>{e.stopPropagation();hubTab=b.dataset.t;hub(key);});};
 // ---- render ----
 const render=()=>{const y=scrollY,P=D.P||{};
   if(locked()){sec.innerHTML=lockScreen();wireLock();return;}
   sec.innerHTML='<h2 style="margin-top:0">Portfolio – virtual tracking</h2><p>“All” combines every portfolio; Portfolio 1–3 can be renamed (double-click the name), and extra portfolios sit under “Others”. Prices are the last close from each refresh; nothing is bought or sold anywhere.</p>'+bar()+addForm()+stratBar()+summary()+alerts()+holdings()+closedBox()+feedBox()+
     '<p class="note" style="margin-top:14px">Sources (all public): NSE RSS feeds for announcements, corporate actions, board meetings, results, insider trading and shareholding patterns · NSE daily bulk & block deal files · Yahoo Finance dividend / split history · Google News. NSE’s feeds only carry the latest filings, so the dashboard keeps its own archive'+(P.archiveFrom?' (since '+P.archiveFrom+')':'')+' – history builds up from the day it started; for older filings use “Open on NSE”. Filings & news last collected: '+(P.generated?P.generated.slice(0,16).replace('T',' ')+' UTC':'not yet')+'.</p>';
   paintSave();scrollTo(0,y);
   $('#pfHide').onclick=()=>{hideAmt=!hideAmt;try{localStorage.setItem('pfHide',hideAmt?'1':'0');}catch(e){}render();};
   $('#pfPinSet').onclick=setPin;if($('#pfPinDel'))$('#pfPinDel').onclick=delPin;if($('#pfLock'))$('#pfLock').onclick=lockNow;
   const go=id=>{cur=id;open=null;edit=null;exitK=null;sf='all';try{localStorage.setItem('pfCur',cur);}catch(e){}render();};
   const ren=id=>{const p=S.profiles.find(z=>z.id===id);if(!p)return;const n=(prompt('Rename portfolio:',p.name)||'').trim().slice(0,60);if(!n)return;p.name=n;save();render();};
   sec.querySelectorAll('.pfp').forEach(b=>{b.onclick=()=>go(b.dataset.p);if(b.dataset.p!==ALL)b.ondblclick=()=>ren(b.dataset.p);});
   if($('#pfOther'))$('#pfOther').onchange=e=>{if(e.target.value)go(e.target.value);};
   sec.querySelectorAll('.sfb').forEach(b=>b.onclick=()=>{sf=b.dataset.f;open=null;edit=null;render();});
   $('#pfNew').onclick=()=>{const n=(prompt('Name for the new portfolio:','Portfolio '+(S.profiles.length+1))||'').trim().slice(0,60);if(!n)return;const p={id:newId(),name:n,holdings:[]};S.profiles.push(p);cur=p.id;try{localStorage.setItem('pfCur',cur);}catch(e){}save();render();};
   if($('#pfRen'))$('#pfRen').onclick=()=>ren(cur);
   if($('#pfDel'))$('#pfDel').onclick=()=>{if(S.profiles.length<=3){alert('Portfolio 1–3 always stay – rename this one, or remove its stocks, instead.');return;}if(!confirm('Delete the portfolio “'+prof().name+'” and its '+prof().holdings.length+' stocks? This cannot be undone (except from portfolios.json.bak).'))return;S.profiles=S.profiles.filter(p=>p.id!==cur);cur=ALL;save();render();};
   $('#pfExp').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}));a.download='portfolios.json';a.click();};
   $('#pfImp').onchange=e=>{const f=e.target.files[0];if(!f)return;f.text().then(t=>{let o;try{o=JSON.parse(t);}catch(x){}if(!valid(o)){alert('That file is not a portfolios.json export.');return;}if(!confirm('Replace your '+S.profiles.length+' profile(s) with the '+o.profiles.length+' in this file?'))return;S=o;ensure3();cur=ALL;save();render();});};
   // add stock with suggestions over every NSE EQ stock
   const qi=$('#pfQ'),sg=$('#pfS');let ms=[],hi=0;
   const nz=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
   const find=t=>{const n=nz(t);if(!n)return[];return EQ.map(([s,nm])=>{const a=nz(nm),b=nz(s);return[b===n?0:b.startsWith(n)?1:a.startsWith(n)?2:a.includes(n)||b.includes(n)?3:9,s,nm];}).filter(z=>z[0]<9).sort((a,b)=>a[0]-b[0]||((BY[b[1]]||{}).mcap||0)-((BY[a[1]]||{}).mcap||0)).slice(0,10);};
   const paint=()=>{sg.innerHTML=ms.map((z,i)=>'<div class="lki'+(i===hi?' on':'')+'" data-s="'+z[1]+'"><b>'+esc(z[2])+'</b>'+serT(z[1])+' <span class="note">'+z[1]+(BY[z[1]]?' · '+(BY[z[1]].cap||'')+' cap · ₹'+BY[z[1]].close:'')+'</span></div>').join('');sg.style.display=ms.length?'block':'none';sg.querySelectorAll('.lki').forEach(d=>d.onmousedown=e=>{e.preventDefault();choose(d.dataset.s);});};
   const choose=s=>{pick=s;qi.value=(EQN[s]||s)+' ('+s+')';sg.style.display='none';$('#pfPx').value=BY[s]?BY[s].close:'';$('#pfQty').focus();calc();};
   qi.oninput=()=>{pick=null;ms=find(qi.value);hi=0;paint();};qi.onblur=()=>setTimeout(()=>sg.style.display='none',150);
   qi.onkeydown=e=>{if(e.key==='ArrowDown'){hi=Math.min(ms.length-1,hi+1);paint();e.preventDefault();}else if(e.key==='ArrowUp'){hi=Math.max(0,hi-1);paint();e.preventDefault();}else if(e.key==='Enter'&&ms[hi]){e.preventDefault();choose(ms[hi][1]);}};
   const calc=()=>{const el=$('#pfCalc');if(!el)return;const v=id=>{const s=$(id).value.trim();return s&&+s>0?+s:null;},q=v('#pfQty'),c=v('#pfPx'),sl=v('#pfSl'),tg=v('#pfTg');
     if(!q||!c){el.innerHTML='<span class="note">Enter quantity and buy price to see the amount invested and the risk on this trade.</span>';return;}
     const tp=isAll()?S.profiles.find(p=>p.id===($('#pfTo')||{}).value)||S.profiles[0]:prof(),ex=pick&&tp.holdings.find(z=>z.sym===pick&&z.qty&&z.price);
     const pInv=tp.holdings.reduce((a,h)=>a+(+h.qty||0)*(+h.price||0),0),inv=q*c,bits=[];
     bits.push('<span>Investing <b>'+rs(inv)+'</b>'+(pInv?' <span class="note">('+pu(inv/(pInv+inv))+' of '+esc(tp.name)+' after this)</span>':'')+'</span>');
     if(sl){if(sl>=c)bits.push('<span class="neg">Stop loss is not below the buy price</span>');else bits.push('<span>Risk per trade <b class="neg">'+rs(q*(c-sl))+'</b> <span class="note">('+pu((c-sl)/c)+' down to stop loss)</span></span>');}
     else bits.push('<span class="note">Add a stop loss to see the risk per trade</span>');
     if(tg){if(tg<=c)bits.push('<span class="neg">Target is not above the buy price</span>');else bits.push('<span>Reward at target <b class="pos">'+rs(q*(tg-c))+'</b> <span class="note">(+'+pu((tg-c)/c)+')</span></span>');}
     if(sl&&tg&&sl<c&&tg>c)bits.push('<span>R:R <b>1:'+((tg-c)/(c-sl)).toFixed(1)+'</b></span>');
     let extra='';if(ex){const nq=ex.qty+q,na=(ex.qty*ex.price+inv)/nq,s2=sl||ex.sl;extra='<div class="note" style="margin-top:4px">Already in '+esc(tp.name)+': '+ex.qty+' @ '+rs2(ex.price)+'. After averaging: '+nq+' @ '+rs2(na)+' · invested '+rs(nq*na)+(s2&&s2<na?' · risk to stop loss '+rs(nq*(na-s2)):'')+'</div>';}
     el.innerHTML='<div class="pfcl">'+bits.join('<i class="sepd">·</i>')+'</div>'+extra;};
   ['#pfQty','#pfPx','#pfSl','#pfTg'].forEach(id=>$(id).addEventListener('input',calc));if($('#pfTo'))$('#pfTo').addEventListener('change',calc);calc();
   $('#pfAdd').onclick=()=>{const msg=$('#pfMsg');if(!pick){const m=find(qi.value);if(m.length===1||(m[0]&&m[0][0]===0))pick=m[0][1];else{msg.innerHTML='<span class="neg">Pick a stock from the list.</span>';return;}}
     const qty=$('#pfQty').value.trim(),px=$('#pfPx').value.trim(),slv=$('#pfSl').value.trim(),tgv=$('#pfTg').value.trim();if([qty,px,slv,tgv].some(v=>v&&!(+v>0))){msg.innerHTML='<span class="neg">Quantity, price, stop loss and target must be positive numbers.</span>';return;}
     if(slv&&tgv&&+slv>=+tgv){msg.innerHTML='<span class="neg">Stop loss must be below the target.</span>';return;}
     const tp=isAll()?S.profiles.find(p=>p.id===$('#pfTo').value)||S.profiles[0]:prof(),strv=$('#pfStr').value.trim().slice(0,60),H=tp.holdings,ex=H.find(z=>z.sym===pick),q=qty?+qty:null,c=px?+px:null,slN=slv?+slv:null,tgN=tgv?+tgv:null;
     if(ex){if(q&&c&&ex.qty&&ex.price){ex.price=+((ex.qty*ex.price+q*c)/(ex.qty+q)).toFixed(2);ex.qty=ex.qty+q;}else if(q){ex.qty=(ex.qty||0)+q;if(c)ex.price=c;}if(slN)ex.sl=slN;if(tgN)ex.target=tgN;if(strv)ex.strategy=strv;}
     else H.push({sym:pick,qty:q,price:c,date:$('#pfDt').value||today,note:$('#pfNote').value.trim().slice(0,300),sl:slN,target:tgN,...(strv?{strategy:strv}:{})});
     const added=pick;pick=null;save();render();$('#pfMsg').innerHTML='✓ '+esc(EQN[added]||added)+(ex?' updated (average price) in ':' added to ')+esc(tp.name)+'.'+(BY[added]?'':' Its price, GFS and filings load at the next refresh'+(http?' – <button class="btn" id="pfRefresh">Refresh now</button>':'')+'.');
     if($('#pfRefresh'))$('#pfRefresh').onclick=()=>$('#refresh').click();};
   // table
   sec.querySelectorAll('th.pfh').forEach(th=>th.onclick=()=>{const k=th.dataset.k;if(pk===k)pd=-pd;else{pk=k;pd=k==='name'?1:-1;}render();});
   sec.querySelectorAll('tr.clk[data-key]').forEach(r=>r.onclick=e=>{if(e.target.closest('button'))return;open=open===r.dataset.key?null:r.dataset.key;hubTab='all';render();});
   sec.querySelectorAll('.pfE').forEach(b=>b.onclick=e=>{e.stopPropagation();edit=b.dataset.key;exitK=null;render();});
   sec.querySelectorAll('.pfX').forEach(b=>b.onclick=e=>{e.stopPropagation();const r=findKey(b.dataset.key);if(!r)return;const s=r.h.sym;if(!confirm('Remove '+(EQN[s]||s)+' from “'+r.pr.name+'”?'))return;r.pr.holdings=r.pr.holdings.filter(z=>z!==r.h);if(open===b.dataset.key)open=null;save();render();});
   // exits
   sec.querySelectorAll('.pfXit').forEach(b=>b.onclick=e=>{e.stopPropagation();exitK=b.dataset.key;exitR=b.dataset.r||null;edit=null;render();const f=$('#xP');if(f){f.scrollIntoView({block:'center'});f.focus();}});
   if(exitK&&!findKey(exitK))exitK=null;
   if(exitK){const r=findKey(exitK),p=posR(r),h=r.h,el=$('#xCalc'),num=id=>{const s=$(id).value.trim();return s&&+s>0?+s:null;};
     const calc=()=>{const q=num('#xQ'),px=num('#xP');if(!q||!px){el.innerHTML='<span class="note">Enter the quantity sold and the exit / sell price.</span>';return;}
       const pl=q*(px-h.price),r=h.sl&&h.price>h.sl?(px-h.price)/(h.price-h.sl):null,bits=['<span>Booked P&L <b class="'+cls(pl)+'">'+signed(pl)+'</b> <span class="note">('+pct(px/h.price-1)+')</span></span>'];
       if(r!=null)bits.push('<span>'+(r>0?'+':'')+r.toFixed(1)+'R <span class="note">(risk at entry = buy − stop loss)</span></span>');
       if(q<h.qty)bits.push('<span class="note">'+qf(+(h.qty-q).toFixed(6))+' stay open at '+cost(+h.price)+'</span>');
       if(q>h.qty)bits.push('<span class="neg">More than the '+qf(h.qty)+' you hold</span>');
       el.innerHTML='<div class="pfcl">'+bits.join('<i class="sepd">·</i>')+'</div>';};
     $('#xR').onchange=()=>{exitR=$('#xR').value;const pre=exitPre(p,exitR);$('#xP').value=pre.px;$('#xD').value=pre.d;calc();};
     ['#xQ','#xP'].forEach(id=>$(id).addEventListener('input',calc));calc();
     $('#xNo').onclick=()=>{exitK=null;exitR=null;render();};
     $('#xOk').onclick=()=>{const q=num('#xQ'),px=num('#xP'),d=$('#xD').value;
       if(!q||!px){alert('Quantity sold and exit price must be positive numbers.');return;}if(q>h.qty){alert('You hold '+h.qty+' – you cannot sell more than that.');return;}if(!d){alert('Enter the exit date.');return;}
       bookExit(r,q,px,d,$('#xR').value);if(open===exitK&&!findKey(exitK))open=null;exitK=null;exitR=null;save();render();};}
   const cfind=b=>{const pr=S.profiles.find(p=>p.id===b.dataset.p);return pr?{pr,c:(pr.closed||[]).find(z=>z.id===b.dataset.id)}:{};};
   sec.querySelectorAll('.pfUx').forEach(b=>b.onclick=()=>{const {pr,c}=cfind(b);if(!c)return;if(!confirm('Undo the exit of '+(EQN[c.sym]||c.sym)+'? The '+c.qty+' shares go back into “'+pr.name+'”.'))return;undoExit(pr,c.id);save();render();});
   sec.querySelectorAll('.pfDx').forEach(b=>b.onclick=()=>{const {pr,c}=cfind(b);if(!c)return;if(!confirm('Delete this closed trade of '+(EQN[c.sym]||c.sym)+'? Its booked P&L is removed too.'))return;pr.closed=pr.closed.filter(z=>z!==c);save();render();});
   if(edit&&findKey(edit)){const h=findKey(edit).h;$('#eOk').onclick=()=>{const q=$('#eQty').value.trim(),c=$('#ePx').value.trim(),sl=$('#eSl').value.trim(),tg=$('#eTg').value.trim();if([q,c,sl,tg].some(v=>v&&!(+v>0))){alert('Quantity, price, stop loss and target must be positive numbers (or blank).');return;}if(sl&&tg&&+sl>=+tg){alert('Stop loss must be below the target.');return;}
       h.sl=sl?+sl:null;h.target=tg?+tg:null;const sn=$('#eStr').value.trim().slice(0,60);if(sn)h.strategy=sn;else delete h.strategy;
       h.qty=q?+q:null;h.price=c?+c:null;h.date=$('#eDt').value||null;h.note=$('#eNote').value.trim().slice(0,300);const nw=$('#eNews').value.trim().slice(0,200);if(nw)h.news=nw;else delete h.news;edit=null;save();render();};$('#eNo').onclick=()=>{edit=null;render();};}
   sec.querySelectorAll('.fty').forEach(b=>b.onclick=()=>{ftype=b.dataset.t;showN=40;render();});$('#pfNewOnly').onchange=e=>{onlyNew=e.target.checked;render();};if($('#pfMore'))$('#pfMore').onclick=()=>{showN+=60;render();};
   if(open)hub(open);};
 pub();render();draw.pf=()=>render();
})();
