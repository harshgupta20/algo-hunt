// ---------- SCANNER (top-down GFS) ----------  (source for the Top-Down tab; build.js inlines this file)
function mlChart(el,o){ // o:{x,series:[{y,color,name,w,dash}],area:[lo,hi],yr,band,refs,fmt,tfmt,h}
  const W=Math.max(el.clientWidth,320),H=o.h||240,m={l:56,r:14,t:10,b:24},iw=W-m.l-m.r,ih=H-m.t-m.b,n=o.x.length;
  let lo,hi;if(o.yr){[lo,hi]=o.yr;}else{const all=o.series.flatMap(s=>s.y).concat(o.area?o.area.flat():[]).concat((o.refs||[]).map(r=>r.y)).filter(v=>v!=null);lo=Math.min(...all);hi=Math.max(...all);const p=(hi-lo)*.06;lo-=p;hi+=p;}
  const X=i=>m.l+i/(n-1)*iw,Y=v=>m.t+ih-(v-lo)/(hi-lo)*ih;
  let s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+(o.label||'')+'">';
  (o.ticks||Array.from({length:5},(_,k)=>lo+(hi-lo)*k/4)).forEach(v=>{s+='<line class="gl" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'"/><text class="tk" x="'+(m.l-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+(o.fmt||fmt)(v)+'</text>';});
  if(o.band)s+='<rect x="'+m.l+'" width="'+iw+'" y="'+Y(o.band[1])+'" height="'+(Y(o.band[0])-Y(o.band[1]))+'" fill="var(--band)"/>';
  if(o.area){const[a,b]=o.area;let top='',bot='';for(let i=0;i<n;i++)if(a[i]!=null)top+=(top?'L':'M')+X(i).toFixed(1)+','+Y(b[i]).toFixed(1);for(let i=n-1;i>=0;i--)if(a[i]!=null)bot+='L'+X(i).toFixed(1)+','+Y(a[i]).toFixed(1);if(top)s+='<path d="'+top+bot+'Z" fill="var(--band)" stroke="none"/>';}
  (o.refs||[]).forEach(r=>{s+='<line x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(r.y)+'" y2="'+Y(r.y)+'" stroke="var(--ink2)" stroke-dasharray="4 4"/><text class="tk" x="'+(m.l+4)+'" y="'+(Y(r.y)-4)+'">'+r.label+'</text>';});
  const nx=Math.min(6,n);for(let k=0;k<nx;k++){const i=Math.round(k*(n-1)/(nx-1));s+='<text class="tk" x="'+X(i)+'" y="'+(H-6)+'" text-anchor="'+(k===0?'start':k===nx-1?'end':'middle')+'">'+o.x[i].slice(0,7)+'</text>';}
  o.series.forEach(se=>{let d='';se.y.forEach((v,i)=>{if(v==null)return;d+=(d?'L':'M')+X(i).toFixed(1)+','+Y(v).toFixed(1);});s+='<path d="'+d+'" fill="none" stroke="'+se.color+'" stroke-width="'+(se.w||2)+'"'+(se.dash?' stroke-dasharray="'+se.dash+'"':'')+' stroke-linejoin="round"/>';});
  s+='<line class="xh" y1="'+m.t+'" y2="'+(m.t+ih)+'" stroke="var(--axis)" style="display:none"/><rect x="'+m.l+'" y="'+m.t+'" width="'+iw+'" height="'+ih+'" fill="transparent" class="hit"/></svg><div class="tip"></div>';
  el.innerHTML=s;const svg=el.querySelector('svg'),tip=el.querySelector('.tip'),xh=svg.querySelector('.xh');
  svg.querySelector('.hit').onmousemove=e=>{const b=svg.getBoundingClientRect(),sx=(e.clientX-b.left)*W/b.width,i=Math.max(0,Math.min(n-1,Math.round((sx-m.l)/iw*(n-1))));
    xh.setAttribute('x1',X(i));xh.setAttribute('x2',X(i));xh.style.display='';
    tip.innerHTML='<b>'+o.x[i]+'</b>'+o.series.filter(se=>se.name).map(se=>'<br><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+se.color+';margin-right:5px"></i>'+se.name+': '+(se.y[i]==null?'–':(o.tfmt||o.fmt||fmt)(se.y[i]))).join('');
    tip.style.display='block';const px=X(i)*b.width/W;tip.style.left=(px+12+tip.offsetWidth>b.width?px-tip.offsetWidth-12:px+12)+'px';tip.style.top='8px';};
  svg.querySelector('.hit').onmouseleave=()=>{tip.style.display='none';xh.style.display='none';};
}
(()=>{let T=D.T;const el=$('#td');if(!T){el.innerHTML='<p>No top-down data – run Refresh_Dashboard.bat.</p>';return;}
 let I=T.items,STK=I.filter(x=>x.grp==='stocks');
 const GR=[['world','1 · World markets','US first, then China, UK, Germany, Japan, Korea, commodities, currency and crypto · USD/INR rising = rupee weakening (risk-off for India)'],['india','2 · Indian indices','Broad market and size segments'],['sectors','3 · Sectors','NSE sector indices · click a sector to see its large, mid and small cap stocks'],['themes','3c · Themes','Equal-weight index of each theme’s stocks (edit themes.json to add themes or stocks) · click a theme to see its stocks by cap'],['stocks','4 · Stocks','All liquid NSE stocks (avg traded value ≥ ₹'+T.liquidity.minTurnoverCr+' Cr/day and market cap ≥ ₹'+T.liquidity.minMcapCr+' Cr, out of '+T.liquidity.nseEq+' NSE EQ stocks) · cap = AMFI method: rank by market cap 1–100 Large, 101–250 Mid, rest Small']];
 const HS=window.HIST||{};
 const POS=['#dbe9fb','#9dc8f7','#519ced','#2370cd','#0f4a96'],NEG=['#fde0e0','#f7a8a8','#ef6b6b','#d63a3b','#9e2223'];
 const SIG={adv:['good','Advanced GFS'],gfs:['good','GFS · dip to 40'],wm:['neutral','F & G ≥60'],rev:['warn','F lost 60'],bear:['crit','Bearish <40'],gonly:['neutral','G ≥60 (monthly only)'],none:null};
 const ORD={adv:0,gfs:1,wm:2,gonly:3,none:4,rev:5,bear:6};
 const HI={ath:['good','ATH this week'],nearAth:['good','Near ATH (≤5%)'],new52:['good','52W high this week'],multi:['neutral',null],near52:['neutral','Near 52W high']};
 const arrow=z=>!z?'':/Crossed above|Back above/.test(z.label)?' ↑':/Broke/.test(z.label)?' ↓':'';
 const rc=(v,z)=>{if(v==null)return '<td class="hc empty n">–</td>';const zc=v>=70?' zH2':v>=60?' zH1':v<30?' zL2':v<40?' zL1':'';
   const sup=z&&(z.code==='sup'||z.code==='brk');return '<td class="hc'+zc+'" title="'+(z?z.label:'')+'"'+(sup?' style="box-shadow:inset 0 0 0 2px var(--warn)"':'')+'>'+v.toFixed(0)+arrow(z)+'</td>';};
 const BBS={'Above upper band':'Above ▲','Near upper band':'Near up','Upper half':'Upper','Lower half':'Lower','Near lower band':'Near low','Below lower band':'Below ▼'};
 const bc=b=>b?'<td class="n" title="%B '+(b.pb*100).toFixed(0)+' · width '+(b.bw*100).toFixed(1)+'%'+(b.squeeze?' · squeeze':'')+'">'+BBS[b.pos]+(b.squeeze?' <span class="tag" style="padding:0 5px">sqz</span>':'')+'</td>':'<td class="n">–</td>';
 const dot=v=>'<i class="tfd" style="background:var(--tf'+v+')"></i>';
 const px=v=>v>=1000?fmt(v):v.toFixed(2);
 const mc=cr=>cr==null?'':cr>=1e5?'₹'+(cr/1e5).toFixed(2)+' L Cr':'₹'+Math.round(cr).toLocaleString('en-IN')+' Cr';
 const capB=x=>x.cap?'<span class="capb cap'+x.cap[0]+'">'+x.cap+'</span>':'';
 const hiCells=x=>{const h=x.hi;if(!h)return '<td class="n">–</td><td class="n">–</td><td></td>';const t=HI[h.code];
   return '<td class="n" title="52-week high '+px(h.h52)+' on '+h.h52d+'">'+(h.d52>-0.0005?'<b>at high</b>':pct(h.d52))+'</td><td class="n" title="All-time high '+px(h.ath)+' on '+h.athd+' (data since '+h.since+(x.cut?'; history from '+x.cut+' after an unadjusted corporate event':'')+')">'+(h.dAth>-0.0005?'<b>at ATH</b>':pct(h.dAth))+'</td><td>'+(t?tag(t[0],t[1]||h.label):'')+'</td>';};
 const nameCell=x=>'<td><b>'+x.name+'</b>'+(x.grp==='stocks'?'<div class="note">'+capB(x)+(x.turnover?' ₹'+x.turnover.toFixed(x.turnover<10?1:0)+' Cr/day':'')+' · '+(x.industry||'')+'</div>':x.grp==='themes'?'<div class="note">'+x.members.length+' stocks · '+cnt(STK.filter(s=>x.members.includes(s.sym)),s=>s.adv)+' Advanced GFS</div>':x.region?' <span class="note">'+x.region+'</span>':'')+'</td>';
 let filt='all',cap='all',indF='all',q='',sel=null,sub=null,showAll=false,openInd=null;
 const row=(x,nest,sc)=>'<tr class="clk'+((nest?sub:sel)===x.sym?' sel':'')+'" data-s="'+x.sym+'"'+(nest?' data-n="1"':'')+'>'+nameCell(x)+'<td class="n">'+px(x.close)+'</td>'+(sc==='stocks'?'<td class="n" title="'+(x.capRank?'Market-cap rank '+x.capRank+' of all NSE stocks':'')+'">'+(x.mcap?mc(x.mcap).replace('₹',''):'–')+'</td>':'')+'<td class="n '+cls(x.chg1d)+'">'+pct(x.chg1d)+'</td><td class="n '+cls(x.r1w)+'">'+pct(x.r1w)+'</td><td class="n '+cls(x.r1m)+'">'+pct(x.r1m)+'</td><td class="n '+cls(x.r3m)+'">'+pct(x.r3m)+'</td><td class="n '+cls(x.r1y)+'">'+pct(x.r1y)+'</td>'+rc(x.rsi.d,x.zone.d)+rc(x.rsi.w,x.zone.w)+rc(x.rsi.m,x.zone.m)+bc(x.bb.d)+bc(x.bb.w)+bc(x.bb.m)+hiCells(x)+'<td>'+(SIG[x.signal]?tag(SIG[x.signal][0],SIG[x.signal][1]+(x.adv&&x.advDays?' · '+x.advDays+'d':'')+(x.gfs&&x.gfsDays?' · '+x.gfsDays+'d':'')):'<span class="note">–</span>')+'</td></tr>';
 const COLS=[['Name','name',''],['Close','close','n'],['1D','chg1d','n'],['1W','r1w','n'],['1M','r1m','n'],['3M','r3m','n'],['1Y','r1y','n'],[dot('S')+'S','d','n'],[dot('F')+'F','w','n'],[dot('G')+'G','m','n'],['BB S','bbd','n'],['BB F','bbw','n'],['BB G','bbm','n'],['vs 52W H','d52','n'],['vs ATH','dAth','n'],['Highs','hi',''],['GFS signal','signal','']];
 const HIO={ath:0,nearAth:1,new52:2,multi:3,near52:4,none:5};
 const SORTS=[['signal','GFS signal (default)'],['mcap','Market cap'],['turnover','Traded value / day'],['chg1d','1D change'],['r1w','1W return'],['r1m','1M return'],['r3m','3M return'],['r1y','1Y return'],['d','Son (daily) RSI'],['w','Father (weekly) RSI'],['m','Grandfather (monthly) RSI'],['d52','Closest to 52W high'],['dAth','Closest to ATH'],['hi','Highs status'],['bbd','Bollinger %B (daily)'],['name','Name A–Z']];
 // ---- Excel-style filter & sort: one state per table (world, india, sectors, themes, stocks; drill-down lists use the stocks state) ----
 const SCOPES=['world','india','sectors','themes','stocks'],SCN={world:'World markets',india:'Indian indices',sectors:'Sectors',themes:'Themes',stocks:'Stocks'};
 const ST=(()=>{let s=null;try{s=JSON.parse(localStorage.getItem('scanXF'));}catch(e){}s=s&&s.v===1?s:{v:1};SCOPES.forEach(k=>{s[k]=s[k]||{sk:'signal',sd:1,f:{}};});return s;})();
 const saveST=()=>{try{localStorage.setItem('scanXF',JSON.stringify(ST));}catch(e){}};
 const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const pf=(l,g)=>({l,t:'num',pct:1,get:g});
 const rf=(l,k)=>({l,t:'num',get:x=>x.rsi[k]});
 const bf=(l,k)=>({l,t:'cat',get:x=>x.bb[k]?BBS[x.bb[k].pos]:'–',sv:x=>x.bb[k]?x.bb[k].pb:null,sl:['%B low → high','%B high → low']});
 const FD={name:{l:'Name',t:'text',get:x=>x.name},sym:{l:'Symbol',t:'text',get:x=>x.sym.replace(/\.NS$|^THEME:/g,'')},
  cap:{l:'Cap size',t:'cat',get:x=>x.cap||'Unclassified',sv:x=>({Large:0,Mid:1,Small:2})[x.cap]??3,sl:['Large → Small','Small → Large']},
  mcap:{l:'Market cap (₹ Cr)',t:'num',get:x=>x.mcap??null},turnover:{l:'Traded value (₹ Cr/day)',t:'num',get:x=>x.turnover??null},industry:{l:'Industry',t:'cat',get:x=>x.industry||'–'},
  close:{l:'Close',t:'num',get:x=>x.close},chg1d:pf('1D change',x=>x.chg1d==null?null:x.chg1d*100),r1w:pf('1W return',x=>x.r1w==null?null:x.r1w*100),r1m:pf('1M return',x=>x.r1m==null?null:x.r1m*100),r3m:pf('3M return',x=>x.r3m==null?null:x.r3m*100),r1y:pf('1Y return',x=>x.r1y==null?null:x.r1y*100),
  d:rf('S · daily RSI','d'),w:rf('F · weekly RSI','w'),m:rf('G · monthly RSI','m'),bbd:bf('Bollinger daily','d'),bbw:bf('Bollinger weekly','w'),bbm:bf('Bollinger monthly','m'),
  d52:pf('vs 52W high',x=>x.hi?x.hi.d52*100:null),dAth:pf('vs ATH',x=>x.hi?x.hi.dAth*100:null),
  hi:{l:'Highs',t:'cat',get:x=>!x.hi||x.hi.code==='none'?'None':(HI[x.hi.code][1]||x.hi.label),sv:x=>x.hi?HIO[x.hi.code]:null,sl:['Nearest to highs first','Farthest first']},
  signal:{l:'GFS signal',t:'cat',get:x=>SIG[x.signal]?SIG[x.signal][1]:'None',sv:x=>ORD[x.signal],sl:['Strongest first','Weakest first']}};
 const NAMEF=sc=>sc==='stocks'?['name','sym','cap','turnover','industry']:['name','sym'];
 const colsFor=sc=>sc==='stocks'?[COLS[0],COLS[1],['Mkt cap ₹','mcap','n'],...COLS.slice(2)]:COLS;
 const colKeys=(k,sc)=>k==='name'?NAMEF(sc):[k];
 const LOWFIRST={name:1,sym:1,hi:1,signal:1,cap:1,industry:1};
 const sl=(d,dir)=>d.t==='num'?(dir>0?'Smallest to Largest':'Largest to Smallest'):d.sl?d.sl[dir>0?0:1]:(dir>0?'A to Z':'Z to A');
 const svf=(k,x)=>{const d=FD[k],v=d.sv?d.sv(x):d.get(x);return typeof v==='string'?v.toLowerCase():v;};
 const isDef=sc=>ST[sc].sk==='signal'&&ST[sc].sd===1;
 const sortL=(l,sc)=>{const{sk,sd}=ST[sc];if(sk==='signal'){if(!(sc==='world'&&sd===1))l.sort((a,b)=>sd*((ORD[a.signal]-ORD[b.signal])||(b.score-a.score)));return l;}
   return l.sort((a,b)=>{const va=svf(sk,a),vb=svf(sk,b);if(va==null&&vb==null)return 0;if(va==null)return 1;if(vb==null)return -1;return (va<vb?-1:va>vb?1:0)*sd;});};
 const NOPS={eq:'equals',ne:'does not equal',gt:'is greater than',ge:'is greater than or equal to',lt:'is less than',le:'is less than or equal to',bw:'is between',top:'Top N items',bot:'Bottom N items',topp:'Top N %',botp:'Bottom N %',avgA:'Above average',avgB:'Below average',blank:'is blank',nblank:'is not blank'};
 const TOPS={eq:'equals',ne:'does not equal',beg:'begins with',end:'ends with',has:'contains',not:'does not contain'};
 const SYMB={eq:'=',ne:'≠',gt:'>',ge:'≥',lt:'<',le:'≤'},NOVAL={avgA:1,avgB:1,blank:1,nblank:1},SINGLE={top:1,bot:1,topp:1,botp:1,avgA:1,avgB:1};
 // "equals 5" matches what the table shows as 5, i.e. to the number of decimals typed
 const near=(a,v)=>{const dec=(String(v).split('.')[1]||'').length;return Math.abs(a-v)<0.5*10**-dec+1e-9;};
 const ncmp=(op,a,v,v2)=>op==='blank'?a==null:op==='nblank'?a!=null:a==null?false:op==='eq'?near(a,v):op==='ne'?!near(a,v):op==='gt'?a>v:op==='ge'?a>=v:op==='lt'?a<v:op==='le'?a<=v:op==='bw'?a>=Math.min(v,v2)&&a<=Math.max(v,v2):true;
 const tcmp=(op,a,v)=>{a=String(a||'').toLowerCase();v=String(v||'').toLowerCase().trim();return op==='eq'?a===v:op==='ne'?a!==v:op==='beg'?a.startsWith(v):op==='end'?a.endsWith(v):op==='has'?a.includes(v):op==='not'?!a.includes(v):true;};
 const thr=(l,k,c)=>{if(!SINGLE[c.op])return null;const vs=l.map(x=>FD[k].get(x)).filter(v=>v!=null).sort((a,b)=>b-a);if(!vs.length)return null;
   if(c.op==='avgA'||c.op==='avgB')return vs.reduce((a,b)=>a+b,0)/vs.length;
   let n=Math.max(1,+c.v||10);if(c.op==='topp'||c.op==='botp')n=Math.max(1,Math.round(vs.length*n/100));n=Math.min(n,vs.length);return c.op==='top'||c.op==='topp'?vs[n-1]:vs[vs.length-n];};
 const cpass=(c,a,t)=>c.op==='top'||c.op==='topp'?a!=null&&t!=null&&a>=t:c.op==='bot'||c.op==='botp'?a!=null&&t!=null&&a<=t:c.op==='avgA'?a!=null&&a>t:c.op==='avgB'?a!=null&&a<t:ncmp(c.op,a,+c.v,+c.v2);
 const applyF=(l,sc)=>{const F=ST[sc].f,ks=Object.keys(F).filter(k=>FD[k]);if(!ks.length)return l.slice();const TH={};ks.forEach(k=>{if(F[k].c)TH[k]=F[k].c.map(c=>c&&c.op?thr(l,k,c):null);});
   return l.filter(x=>ks.every(k=>{const f=F[k],d=FD[k],a=d.get(x);if(f.s)return f.s.includes(a);const r=[];f.c.forEach((c,i)=>{if(c&&c.op)r.push(d.t==='text'?tcmp(c.op,a,c.v):cpass(c,a,TH[k][i]));});return !r.length||(f.j==='or'?r.some(Boolean):r.every(Boolean));}));};
 const apply=(l,sc)=>sortL(applyF(l,sc),sc);
 const fv=(d,v)=>v+(d.pct?'%':'');
 const cdesc=(d,c)=>c.op==='top'||c.op==='bot'?(c.op==='top'?'top ':'bottom ')+(c.v||10):c.op==='topp'||c.op==='botp'?(c.op==='topp'?'top ':'bottom ')+(c.v||10)+'%':c.op==='avgA'?'above average':c.op==='avgB'?'below average':c.op==='blank'?'is blank':c.op==='nblank'?'is not blank':c.op==='bw'?'between '+fv(d,c.v)+' and '+fv(d,c.v2):d.t==='text'?TOPS[c.op]+' “'+c.v+'”':SYMB[c.op]+' '+fv(d,c.v);
 const desc=(k,f)=>{const d=FD[k];if(f.s)return d.l+' = '+(f.s.length<=3?f.s.join(', '):f.s.length+' values');return d.l+' '+f.c.filter(c=>c&&c.op).map(c=>cdesc(d,c)).join(f.j==='or'?' OR ':' AND ');};
 const nAct=()=>SCOPES.reduce((a,sc)=>a+Object.keys(ST[sc].f).length,0);
 // visible "formula bar" above each filtered / re-sorted table
 const chips=(sc,shown,total)=>{const s=ST[sc],ks=Object.keys(s.f);if(!ks.length&&isDef(sc))return '';const d=FD[s.sk];
   return '<div class="xchips">'+(ks.length?'<span class="xcnt">'+FUN+' Filtered: '+shown+' of '+total+' shown</span>'+ks.map(k=>'<span class="xchip">'+esc(desc(k,s.f[k]))+'<button class="xx" data-sc="'+sc+'" data-k="'+k+'" title="Remove this filter">✕</button></span>').join(''):'')+
   (!isDef(sc)?'<span class="xchip srt">Sorted: '+d.l+' · '+sl(d,s.sd)+(s.sd>0?' ▲':' ▼')+'<button class="xx" data-sc="'+sc+'" data-k="__sort" title="Back to default order (GFS signal)">✕</button></span>':'')+
   '<button class="btn xclr" data-sc="'+sc+'">Clear '+(ks.length&&!isDef(sc)?'filters & sort':ks.length?'filters':'sort')+'</button></div>';};
 const FUN='<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M.8 1.2h8.4L6 5v3.8L4 7.8V5z" fill="currentColor"/></svg>';
 const headF=sc=>{const s=ST[sc];return '<tr>'+colsFor(sc).map(([l,k,c])=>{const ks=colKeys(k,sc),fon=ks.some(z=>s.f[z]),son=ks.includes(s.sk);
   return '<th class="'+c+' srt'+(son?' on':'')+(fon?' fon':'')+'" data-k="'+k+'" data-sc="'+sc+'" title="Click to sort · use the ▾ button for Excel-style filter & sort">'+l+(son?(s.sd>0?' ▲':' ▼'):'')+'<button class="xf'+(fon?' on':'')+'" data-k="'+k+'" data-sc="'+sc+'" title="'+(fon?'Filtered – click to change':'Filter & sort')+'">'+(fon?FUN:'▾')+'</button></th>';}).join('')+'</tr>';};
 // ---- the drop-down menu ----
 const scopeList=sc=>sc==='stocks'?STK:I.filter(x=>x.grp===sc);
 const closeM=()=>{const m=$('#xm');if(m)m.remove();document.removeEventListener('mousedown',outM,true);};
 const outM=e=>{const m=$('#xm');if(m&&!m.contains(e.target))closeM();};
 const openM=(btn,sc,col)=>{closeM();const keys=colKeys(col,sc);let k=keys.find(z=>ST[sc].f[z])||keys[0];let dr,q='';
   const m=document.createElement('div');m.id='xm';m.className='xm';m.setAttribute('role','dialog');document.body.appendChild(m);
   const init=()=>{const d=FD[k],f=ST[sc].f[k];q='';
     if(d.t==='cat'){const cnt={};scopeList(sc).forEach(x=>{const v=d.get(x);if(!cnt[v])cnt[v]={n:0,o:d.sv?d.sv(x):v};cnt[v].n++;});
       const vals=Object.keys(cnt).sort((a,b)=>{const A=cnt[a].o,B=cnt[b].o;return A==null?1:B==null?-1:typeof A==='number'?A-B:String(A).localeCompare(String(B));});
       dr={vals,cnt,on:new Set(f&&f.s?f.s:vals)};}
     else dr={c:f&&f.c?f.c.map(c=>Object.assign({},c)):[{op:d.t==='text'?'has':'gt',v:'',v2:''},{op:'',v:'',v2:''}],j:f&&f.j||'and'};};
   const pos=()=>{const r=btn.getBoundingClientRect();m.style.left=Math.max(8,Math.min(r.left,innerWidth-m.offsetWidth-8))+'px';const top=r.bottom+4;m.style.top=(top+m.offsetHeight>innerHeight-8?Math.max(8,innerHeight-m.offsetHeight-8):top)+'px';};
   const condRow=(i,d)=>{const c=dr.c[i]||(dr.c[i]={op:'',v:'',v2:''}),ops=d.t==='text'?TOPS:NOPS;
     return '<div class="xc" data-i="'+i+'"><select class="xop">'+(i?'<option value="">(no second condition)</option>':'<option value="">(none)</option>')+Object.entries(ops).filter(([o])=>!i||!SINGLE[o]).map(([o,l])=>'<option value="'+o+'"'+(c.op===o?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
     '<input type="text" class="xv" inputmode="'+(d.t==='num'?'decimal':'text')+'" value="'+esc(c.v)+'" placeholder="'+(SINGLE[c.op]&&!NOVAL[c.op]?'N (10)':'value')+'"'+(NOVAL[c.op]||!c.op?' style="visibility:hidden"':'')+'>'+
     (c.op==='bw'?'<input type="text" class="xv2" inputmode="decimal" value="'+esc(c.v2)+'" placeholder="and">':'')+'</div>';};
   const draw=()=>{const d=FD[k],f=ST[sc].f[k];let h=keys.length>1?'<div class="xfld"><span class="note">Column:</span><select id="xmF">'+keys.map(z=>'<option value="'+z+'"'+(z===k?' selected':'')+'>'+FD[z].l+(ST[sc].f[z]?' ✓ filtered':'')+'</option>').join('')+'</select></div>':'<div class="xh">'+d.l+' <span class="note">· '+SCN[sc]+'</span></div>';
     h+='<button class="xi" data-a="asc"><b>'+(d.t==='num'?'1→9':'A→Z')+'</b>Sort '+sl(d,1)+'</button><button class="xi" data-a="desc"><b>'+(d.t==='num'?'9→1':'Z→A')+'</b>Sort '+sl(d,-1)+'</button>'+
       '<button class="xi" data-a="unsort"'+(isDef(sc)?' disabled':'')+'><b>↺</b>Clear sort (back to GFS signal order)</button><hr>'+
       '<button class="xi" data-a="clear"'+(f?'':' disabled')+'><b>✕</b>Clear filter from “'+d.l+'”</button>';
     if(d.t==='cat'){const vis=dr.vals.filter(v=>!q||v.toLowerCase().includes(q.toLowerCase()));const all=vis.every(v=>dr.on.has(v));
       h+='<div class="xh2">Filter by values</div><div style="padding:0 8px"><input type="text" id="xmQ" placeholder="Search" value="'+esc(q)+'"></div><div class="xlist"><label><input type="checkbox" id="xmAll"'+(all?' checked':'')+'> <b>(Select all'+(q?' search results':'')+')</b></label>'+
         vis.map(v=>'<label><input type="checkbox" class="xmV" data-i="'+dr.vals.indexOf(v)+'"'+(dr.on.has(v)?' checked':'')+'> '+esc(v)+' <span class="hk">'+dr.cnt[v].n+'</span></label>').join('')+'</div>';}
     else{const single=SINGLE[dr.c[0].op]||NOVAL[dr.c[0].op];
       h+='<div class="xh2">'+(d.t==='text'?'Text filter':'Number filter')+(d.pct?' <span class="note">(in %: 5 means +5%)</span>':'')+'</div><div style="padding:0 8px">'+condRow(0,d)+
         (single?'':'<div class="xj"><label><input type="radio" name="xj" value="and"'+(dr.j!=='or'?' checked':'')+'> And</label><label><input type="radio" name="xj" value="or"'+(dr.j==='or'?' checked':'')+'> Or</label></div>'+condRow(1,d))+'</div>';}
     h+='<div class="xerr" id="xmE"></div><div class="xok"><button class="btn" data-a="cancel">Cancel</button><button class="btn on" data-a="ok">OK</button></div>';
     m.innerHTML=h;pos();
     if($('#xmF'))$('#xmF').onchange=e=>{k=e.target.value;init();draw();};
     m.querySelectorAll('.xi,[data-a]').forEach(b=>b.onclick=()=>act(b.dataset.a));
     if(d.t==='cat'){const qi=$('#xmQ');qi.oninput=()=>{q=qi.value;draw();const n=$('#xmQ');n.focus();n.setSelectionRange(n.value.length,n.value.length);};
       $('#xmAll').onchange=e=>{dr.vals.filter(v=>!q||v.toLowerCase().includes(q.toLowerCase())).forEach(v=>e.target.checked?dr.on.add(v):dr.on.delete(v));draw();};
       m.querySelectorAll('.xmV').forEach(c=>c.onchange=()=>{const v=dr.vals[+c.dataset.i];c.checked?dr.on.add(v):dr.on.delete(v);$('#xmAll').checked=dr.vals.filter(v=>!q||v.toLowerCase().includes(q.toLowerCase())).every(v=>dr.on.has(v));});}
     else{m.querySelectorAll('.xc').forEach(row=>{const i=+row.dataset.i,c=dr.c[i];row.querySelector('.xop').onchange=e=>{c.op=e.target.value;draw();const inp=m.querySelector('.xc[data-i="'+i+'"] .xv');if(inp&&inp.style.visibility!=='hidden')inp.focus();};
         row.querySelector('.xv').oninput=e=>{c.v=e.target.value;};const v2=row.querySelector('.xv2');if(v2)v2.oninput=e=>{c.v2=e.target.value;};});
       m.querySelectorAll('input[name=xj]').forEach(r=>r.onchange=()=>{dr.j=r.value;});}
     m.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();act('ok');}else if(e.key==='Escape')closeM();};};
   const act=a=>{const s=ST[sc],d=FD[k];
     if(a==='cancel')return closeM();
     if(a==='asc'||a==='desc'){s.sk=k;s.sd=a==='asc'?1:-1;}
     else if(a==='unsort'){s.sk='signal';s.sd=1;}
     else if(a==='clear')delete s.f[k];
     else if(a==='ok'){if(d.t==='cat'){let on=[...dr.on];if(q){const vis=new Set(dr.vals.filter(v=>v.toLowerCase().includes(q.toLowerCase())));on=on.filter(v=>vis.has(v));}
         if(!on.length){$('#xmE').textContent='Select at least one value.';return;}if(on.length===dr.vals.length)delete s.f[k];else s.f[k]={s:on};}
       else{const cs=dr.c.filter(c=>c.op).map(c=>({op:c.op,v:String(c.v).trim(),v2:String(c.v2||'').trim()}));
         if(SINGLE[cs[0]&&cs[0].op]||NOVAL[cs[0]&&cs[0].op])cs.length=1;
         for(const c of cs){if(NOVAL[c.op])continue;if(SINGLE[c.op]){if(c.v!==''&&!(+c.v>0)){$('#xmE').textContent='N must be a positive number.';return;}continue;}
           if(c.v===''){$('#xmE').textContent='Enter a value for “'+(d.t==='text'?TOPS:NOPS)[c.op]+'”.';return;}
           if(d.t==='num'&&(isNaN(+c.v)||(c.op==='bw'&&(c.v2===''||isNaN(+c.v2))))){$('#xmE').textContent='Enter a number'+(c.op==='bw'?' in both boxes':'')+'.';return;}}
         if(!cs.length)delete s.f[k];else s.f[k]={c:cs,j:dr.j};}}
     saveST();closeM();render();};
   init();draw();setTimeout(()=>document.addEventListener('mousedown',outM,true),0);const f=m.querySelector('#xmQ,.xv');if(f&&f.style.visibility!=='hidden')f.focus();};
 addEventListener('scroll',()=>{if($('#xm'))closeM();},{passive:true});
 // the detail panel opens directly under the clicked row (only once per page, first match)
 const placed={};
 const table=(l,nest,sc)=>'<table class="td">'+headF(sc)+l.map(r=>{let s=row(r,nest,sc);const id=nest?'tdSub':'tdDetail';if((nest?sub:sel)===r.sym&&!placed[id]){placed[id]=1;s+='<tr class="dt"><td colspan="'+colsFor(sc).length+'" style="padding:0"><div id="'+id+'" class="card" style="margin:6px 0 10px"></div></td></tr>';}return s;}).join('')+'</table>';
 // sector index -> NIFTY 500 industries
 const PSUB=new Set(['SBIN','BANKBARODA','PNB','CANBK','UNIONBANK','INDIANB','BANKINDIA','MAHABANK','IOB','UCOBANK','CENTRALBK','PSB']);
 const base=x=>x.sym.replace('.NS','');const isBank=x=>x.industry==='Financial Services'&&/\bBank\b/i.test(x.name);const ind=(...a)=>x=>a.includes(x.industry);
 const SECMAP={'IT':ind('Information Technology'),'Private Bank':x=>isBank(x)&&!PSUB.has(base(x)),'PSU Bank':x=>isBank(x)&&PSUB.has(base(x)),'Bank Nifty':isBank,'Fin Nifty':ind('Financial Services'),'Auto':ind('Automobile and Auto Components'),'FMCG':ind('Fast Moving Consumer Goods'),'Pharma':ind('Healthcare'),'Healthcare':ind('Healthcare'),'Metal':ind('Metals & Mining'),'Realty':ind('Realty'),'Energy':ind('Oil Gas & Consumable Fuels','Power'),'Oil & Gas':ind('Oil Gas & Consumable Fuels'),'Infra':ind('Construction','Construction Materials','Capital Goods','Power','Telecommunication'),'Media':ind('Media Entertainment & Publication'),'Consumption':ind('Fast Moving Consumer Goods','Consumer Durables','Consumer Services'),'Consumer Durables':ind('Consumer Durables'),'Chemicals':ind('Chemicals'),'Commodities':ind('Chemicals','Metals & Mining','Construction Materials')};
 const cnt=(l,f)=>l.filter(f).length;
 const byCap=(list0,ttl)=>{if(!list0.length)return '<p class="note">No stocks match.</p>';const list=apply(list0,'stocks');const n=c=>cnt(list,x=>x.cap===c);
   return '<h3 style="margin:14px 0 6px">'+ttl+' · '+list.length+' stocks: '+['Large','Mid','Small'].map(c=>n(c)+' '+c).join(' · ')+' · '+cnt(list,x=>x.adv)+' Advanced GFS · '+cnt(list,x=>x.gfs)+' GFS</h3>'+chips('stocks',list.length,list0.length)+(list.length?'':'<p class="note">No stocks pass the column filters.</p>')+
   ['Large','Mid','Small',undefined].map(c=>{const l=list.filter(x=>x.cap===c);if(!l.length)return '';
     return '<div class="caph">'+(c?c+' caps':'Unclassified')+' <span class="note">('+l.length+')</span></div><div class="hscroll">'+table(l,true,'stocks')+'</div>';}).join('');};
 const zoneHas=(x,c)=>['d','w','m'].some(k=>x.zone[k]&&c.includes(x.zone[k].code));
 const pass=x=>filt==='all'||(filt==='adv'&&x.adv)||(filt==='gfs'&&x.gfs)||(filt==='wm'&&['wm','gfs','adv'].includes(x.signal))||(filt==='sup'&&zoneHas(x,['sup','brk']))||(filt==='rev'&&zoneHas(x,['rev']))||(filt==='bear'&&x.below>=2)||(filt==='hi'&&x.hi&&x.hi.code!=='none');
 const summary=()=>GR.map(([g,t])=>{const l=I.filter(x=>x.grp===g);const br=k=>{const m=l.filter(x=>x.rsi[k]!=null);return m.length?Math.round(cnt(m,x=>x.rsi[k]>=60)/m.length*100)+'%':'–';};
   return '<div class="card"><h3>'+t+'</h3><div class="big">'+cnt(l,x=>x.adv)+' <span class="note">Advanced GFS</span> · '+cnt(l,x=>x.gfs)+' <span class="note">GFS</span></div><div class="note" style="margin-top:4px">'+l.length+' tracked · '+cnt(l,x=>x.below>=2)+' bearish · '+cnt(l,x=>x.hi&&['ath','nearAth','new52'].includes(x.hi.code))+' at/near highs</div><div class="note">RSI ≥60: '+dot('S')+'S '+br('d')+' · '+dot('F')+'F '+br('w')+' · '+dot('G')+'G '+br('m')+'</div></div>';}).join('');
 const industries=()=>{const m={};STK.forEach(x=>{(m[x.industry]=m[x.industry]||[]).push(x);});const pc=(l,k)=>{const v=l.filter(x=>x.rsi[k]!=null);return v.length?cnt(v,x=>x.rsi[k]>=60)/v.length:null;};
   const rows=Object.entries(m).map(([k,l])=>({k,l,adv:cnt(l,x=>x.adv),gfs:cnt(l,x=>x.gfs),s:pc(l,'d'),f:pc(l,'w'),g:pc(l,'m'),hi:cnt(l,x=>x.hi&&['ath','nearAth','new52','multi'].includes(x.hi.code)),bear:cnt(l,x=>x.below>=2)})).sort((a,b)=>(b.adv/b.l.length+b.g)-(a.adv/a.l.length+a.g));
   const bcell=v=>{if(v==null)return '<td class="hc n">–</td>';const zc=v>=.6?' zH2':v>=.4?' zH1':v<.15?' zL1':'';return '<td class="hc'+zc+'">'+Math.round(v*100)+'%</td>';};
   return '<div class="card hscroll"><table class="td"><tr><th>Industry</th><th class="n">Stocks</th><th class="n">Large / Mid / Small</th><th class="n">Advanced GFS</th><th class="n">GFS</th><th class="n">'+dot('S')+'S ≥60</th><th class="n">'+dot('F')+'F ≥60</th><th class="n">'+dot('G')+'G ≥60</th><th class="n">Near highs</th><th class="n">Bearish</th></tr>'+
   rows.map(r=>'<tr class="clk'+(openInd===r.k?' sel':'')+'" data-i="'+r.k+'"><td><b>'+r.k+'</b> <span class="note">'+(openInd===r.k?'▾':'▸')+'</span></td><td class="n">'+r.l.length+'</td><td class="n">'+['Large','Mid','Small'].map(c=>cnt(r.l,x=>x.cap===c)).join(' / ')+'</td><td class="n"><b>'+r.adv+'</b></td><td class="n"><b>'+r.gfs+'</b></td>'+bcell(r.s)+bcell(r.f)+bcell(r.g)+'<td class="n">'+r.hi+'</td><td class="n">'+r.bear+'</td></tr>'+(openInd===r.k?'<tr class="dt"><td colspan="10" style="padding:0 0 10px">'+byCap(r.l.filter(pass),r.k)+'</td></tr>':'')).join('')+'</table></div>';};
 const stocksTable=()=>{let l=STK.filter(x=>pass(x)&&(cap==='all'||x.cap===cap)&&(indF==='all'||x.industry===indF)&&(!q||(x.name+' '+x.sym).toLowerCase().includes(q)));const tot=l.length;l=apply(l,'stocks');const n=l.length,lim=showAll?n:60;
   const inds=[...new Set(STK.map(x=>x.industry))].sort();
   return '<div class="fbar" style="margin:0 0 8px"><span class="note">Cap:</span>'+['all','Large','Mid','Small'].map(c=>'<button class="btn cbtn'+(cap===c?' on':'')+'" data-c="'+c+'">'+(c==='all'?'All caps':c+' cap')+' <span class="hk">'+(c==='all'?STK.length:cnt(STK,x=>x.cap===c))+'</span></button>').join('')+
     '<select id="indSel"><option value="all">All industries</option>'+inds.map(i=>'<option'+(indF===i?' selected':'')+'>'+i+'</option>').join('')+'</select><input id="stkQ" class="btn" placeholder="Search stock…" value="'+q.replace(/"/g,'')+'" style="width:160px"></div>'+
     chips('stocks',n,tot)+'<div class="card hscroll">'+(n?table(l.slice(0,lim),false,'stocks')+(n>lim?'<p style="text-align:center"><button class="btn" id="showAll">Show all '+n+' stocks</button></p>':''):(Object.keys(ST.stocks.f).length?'<p class="note">No stocks pass the column filters – see the filter bar above.</p>':'<p class="note">None match.</p>'))+'</div>';};
 let BT=T.backtest;const bts=k=>BT.stats[k];
 const btRow=(key,label)=>['gfs','adv','base'].map(k=>{const s=bts(key+'|'+k);if(!s)return '';return '<tr'+(k==='base'?' style="color:var(--ink2)"':'')+'><td>'+(k==='gfs'?'<b>'+label+'</b>':'')+'</td><td>'+(k==='adv'?'Advanced GFS':k==='gfs'?'GFS':'Any day (baseline)')+'</td><td class="n">'+s.n.toLocaleString()+'</td>'+s.avg.map(v=>'<td class="n '+cls(v)+'">'+pct(v,2)+'</td>').join('')+'<td class="n">'+pu(s.win[1])+'</td><td class="n">'+pu(s.win[2])+'</td><td class="n neg">'+pct(s.mae)+'</td></tr>';}).join('');
 const btTable=()=>'<div class="card hscroll"><table><tr><th>Level</th><th>Signal</th><th class="n">Signals</th><th class="n">Avg 10d</th><th class="n">Avg 20d</th><th class="n">Avg 60d</th><th class="n">Win 20d</th><th class="n">Win 60d</th><th class="n">Worst dip in 20d (avg)</th></tr>'+
   btRow('world','World markets')+btRow('india','Indian indices')+btRow('sectors','Sectors')+btRow('themes','Themes')+btRow('cap:Large','Large caps')+btRow('cap:Mid','Mid caps')+btRow('cap:Small','Small caps')+'</table></div>';
 const recent=()=>'<div class="card hscroll"><h3>Signals in the last 12 months (latest 25)</h3><table><tr><th>Date</th><th>Name</th><th>Level</th><th>Signal</th><th class="n">Next 20 sessions</th></tr>'+BT.recent.slice(0,25).map(r=>'<tr><td>'+r.d+'</td><td>'+r.name+'</td><td class="note">'+r.grp+'</td><td>'+r.s+'</td><td class="n '+cls(r.f20)+'">'+(r.f20==null?'<span class="note">open</span>':pct(r.f20))+'</td></tr>').join('')+'</table></div>';
 const FB=[['all','All'],['adv','Advanced GFS'],['gfs','GFS'],['wm','F & G ≥60'],['sup','At 40 support'],['rev','Lost 60 (reversal)'],['bear','Bearish'],['hi','Near 52W / ATH / multi-year high']];
 const render=()=>{const y=scrollY;for(const k in placed)delete placed[k];el.innerHTML=lookupBox()+'<div class="callout blue"><b>GFS = Grandfather (monthly, G) · Father (weekly, F) · Son (daily, S)</b> — RSI(14) range-shift at 60/40.<ul class="tight"><li><b>Advanced GFS</b>: S, F and G all ≥ 60 → instrument is performing.</li><li><b>GFS</b>: F and G ≥ 60, S at/near 40 (RSI '+T.near40[0]+'–'+T.near40[1]+') → mid/long term strong, daily at support, good odds of resuming up.</li><li>Zones: ≥60 outperforming · falls below 60 = reversal warning (↓) · at 40 = support (amber outline) · below 40 = bearish. Bollinger Bands 20, 2 SD on each timeframe.</li></ul></div>'+
   '<div class="grid g4">'+summary()+'</div>'+
   '<div class="fbar"><span class="note">Show:</span>'+FB.map(([k,l])=>'<button class="btn fbtn'+(filt===k?' on':'')+'" data-f="'+k+'">'+l+'</button>').join('')+'<span class="note" style="margin-left:10px">Sort all tables:</span><select id="sortSel">'+(SORTS.some(o=>o[0]===ST.stocks.sk)?'':'<option value="'+ST.stocks.sk+'" selected>'+FD[ST.stocks.sk].l+'</option>')+SORTS.map(([k,l])=>'<option value="'+k+'"'+(ST.stocks.sk===k?' selected':'')+'>'+l+'</option>').join('')+'</select><button class="btn" id="sortDir" title="Reverse order">'+(ST.stocks.sd>0?'▲ asc':'▼ desc')+'</button>'+(nAct()?'<button class="btn" id="xAll" style="border-color:var(--up);color:var(--up)">'+FUN+' '+nAct()+' column filter'+(nAct()>1?'s':'')+' on · clear all</button>':'')+'</div><p class="note" style="margin:4px 0 0">Each column header has a <b>▾</b> button with Excel-style options: sort A→Z / Z→A or smallest→largest, equals, does not equal, begins with, contains, greater / less than, between, Top 10, above average, and value checklists. A filtered column turns blue with a funnel, and a bar above the table lists every active filter.</p>'+
   '<div class="hlegend" style="margin-top:10px"><span>RSI cell:</span><i style="background:var(--zL2)"></i><span>&lt;30</span><i style="background:var(--zL1)"></i><span>30–40</span><i style="background:var(--neutral)"></i><span>40–60</span><i style="background:var(--zH1)"></i><span>60–70</span><i style="background:var(--zH2)"></i><span>≥70</span><i style="box-shadow:inset 0 0 0 2px var(--warn)"></i><span>at 40 support</span><span>↑/↓ recent cross · click any row for charts</span></div>'+
   GR.slice(0,4).map(([g,t,sb])=>{const l0=I.filter(x=>x.grp===g&&pass(x)),l=apply(l0,g);return '<h2>'+t+'</h2><p>'+sb+'</p>'+chips(g,l.length,l0.length)+'<div class="card hscroll">'+(l.length?table(l,false,g):'<p class="note">None match this filter.</p>')+'</div>';}).join('')+
   '<h2>3b · Industry breadth (all liquid NSE stocks)</h2><p>Each NSE industry built from its stocks (“Other” = not in NSE’s classified indices) · click a row to list them by Large / Mid / Small cap</p>'+industries()+
   '<h2>'+GR[4][1]+'</h2><p>'+GR[4][2]+'</p>'+stocksTable()+
   '<h2>Backtest – does the signal add anything?</h2><p>Every fresh entry into each state since '+BT.from+' (weekly/monthly RSI use the bar in progress, so no look-ahead), compared with buying on any day.</p>'+btTable()+
   '<div class="callout">Reading it: <b>GFS (dip to 40 inside a strong F/G trend)</b> is the better entry signal; <b>Advanced GFS</b> mostly confirms strength rather than adding return – use it to choose <i>what</i> to own, and GFS dips to choose <i>when</i>. Signals across stocks overlap in time, so they are not independent trades.</div>'+recent()+
   '<p class="note">Prices: Yahoo Finance, adjusted for splits and bonus issues (not for dividends – same as NSE/TradingView charts; set "dividendAdjust": true in topdown.config.json to change). Bad ticks are removed; splits Yahoo booked without adjusting history are re-adjusted; where a demerger/unadjusted event was detected the stock’s history starts after it (hover “From ATH”). 52W high and ATH use intraday highs. Market cap & traded value: Yahoo, '+T.generated.slice(0,10)+'. Last refresh downloaded '+T.net.mb+' MB ('+T.net.full+' full histories, '+T.net.recent+' daily updates, '+T.net.seconds+' s).'+(T.stale.length?' Cached data used for: '+T.stale.join(', ')+'.':'')+(T.unavailable&&T.unavailable.length?' Not available from Yahoo: '+T.unavailable.join(', ')+'.':'')+'</p>';
   el.querySelectorAll('.fbtn').forEach(b=>b.onclick=()=>{filt=b.dataset.f;render();});
   $('#sortSel').onchange=e=>{const k=e.target.value;SCOPES.forEach(sc=>{ST[sc].sk=k;ST[sc].sd=LOWFIRST[k]?1:-1;});saveST();render();};$('#sortDir').onclick=()=>{const d=-ST.stocks.sd;SCOPES.forEach(sc=>ST[sc].sd=d);saveST();render();};
   if($('#xAll'))$('#xAll').onclick=()=>{SCOPES.forEach(sc=>ST[sc].f={});saveST();render();};
   el.querySelectorAll('.xf').forEach(b=>b.onclick=e=>{e.stopPropagation();openM(b,b.dataset.sc,b.dataset.k);});
   el.querySelectorAll('.xx').forEach(b=>b.onclick=e=>{e.stopPropagation();const s=ST[b.dataset.sc];if(b.dataset.k==='__sort'){s.sk='signal';s.sd=1;}else delete s.f[b.dataset.k];saveST();render();});
   el.querySelectorAll('.xclr').forEach(b=>b.onclick=e=>{e.stopPropagation();const s=ST[b.dataset.sc];s.f={};s.sk='signal';s.sd=1;saveST();render();});
   el.querySelectorAll('th.srt').forEach(th=>th.onclick=e=>{e.stopPropagation();if(e.target.closest('.xf'))return;const s=ST[th.dataset.sc],k=th.dataset.k;if(s.sk===k)s.sd=-s.sd;else{s.sk=k;s.sd=LOWFIRST[k]?1:-1;}saveST();render();});
   el.querySelectorAll('.cbtn').forEach(b=>b.onclick=()=>{cap=b.dataset.c;showAll=false;render();});
   $('#indSel').onchange=e=>{indF=e.target.value;render();};
   const qi=$('#stkQ');qi.oninput=()=>{clearTimeout(qi.t);qi.t=setTimeout(()=>{q=qi.value.trim().toLowerCase();render();const n=$('#stkQ');n.focus();n.setSelectionRange(n.value.length,n.value.length);},300);};
   if($('#showAll'))$('#showAll').onclick=()=>{showAll=true;render();};
   scrollTo(0,y);detail($('#tdDetail'),sel,'a');detail($('#tdSub'),sub,'b');
   el.querySelectorAll('tr.clk').forEach(r=>r.onclick=e=>{e.stopPropagation();if(r.dataset.i){openInd=openInd===r.dataset.i?null:r.dataset.i;sub=null;}else if(r.dataset.n)sub=sub===r.dataset.s?null:r.dataset.s;else{sel=sel===r.dataset.s?null:r.dataset.s;sub=null;}render();});lookupWire();};
 const detail=(box,sym,p)=>{if(!box||!sym)return;const x=I.find(i=>i.sym===sym);if(!x)return;const hist=HS[x.sym];const sg=SIG[x.signal];
   const tf=(k,lab,v)=>{const z=x.zone[k],b=x.bb[k];return '<div class="card" style="padding:10px 12px"><h3>'+dot(v)+lab+'</h3>'+(x.rsi[k]==null?'<div class="note">No data</div>':'<div class="big">'+x.rsi[k].toFixed(1)+'</div><div class="note">'+z.label+'</div><div class="note">BB: '+(b?b.pos+' (%B '+(b.pb*100).toFixed(0)+')'+(b.squeeze?' · squeeze':''):'–')+'</div>')+'</div>';};
   const h=x.hi;const hiCard=h?'<div class="card" style="padding:10px 12px"><h3>Highs</h3><div class="note">52W high <b>'+px(h.h52)+'</b> ('+h.h52d+') · '+pct(h.d52)+'</div><div class="note">ATH <b>'+px(h.ath)+'</b> ('+h.athd+') · '+pct(h.dAth)+'</div><div class="note">'+(h.label||'Not near highs')+'</div>'+(x.mcap?'<div class="note">'+capB(x)+' '+mc(x.mcap)+' · rank '+x.capRank+'</div>':'')+'</div>':'';
   // sector drill-down: build its stock tables, but the nested tables must not open another detail panel
   let secList='';if(x.grp==='themes'&&p==='a')secList=byCap(STK.filter(s=>x.members.includes(s.sym)).filter(pass),x.name+' stocks');else if(x.grp==='sectors'&&p==='a')secList=SECMAP[x.name]?byCap(STK.filter(SECMAP[x.name]).filter(pass),x.name+' stocks'):'<p class="note">No industry mapping for this index.</p>';
   box.innerHTML='<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px"><div><b style="font-size:16px">'+x.name+'</b> <span class="note">'+(x.grp==='themes'?'equal-weight theme index':x.sym)+' · '+x.date+(x.industry?' · '+x.industry:'')+'</span></div><div>'+(sg?tag(sg[0],sg[1]):'')+' <button class="btn tdClose">Close</button></div></div>'+
   '<div class="grid g4" style="margin-top:8px">'+tf('d','Son · daily','S')+tf('w','Father · weekly','F')+tf('m','Grandfather · monthly','G')+hiCard+'</div>'+
   '<div class="grid g2" style="margin-top:10px"><div><h3 class="note">'+(hist?'Price with Bollinger Bands (20, 2) – daily, last 250 sessions · dashed = 52W high':'Monthly close with Bollinger Bands (20, 2)')+'</h3><div class="chart" id="tdP'+p+'"></div></div><div><h3 class="note">RSI(14): '+(hist?dot('S')+'Son daily '+dot('F')+'Father weekly ':'')+dot('G')+'Grandfather monthly</h3><div class="chart" id="tdR'+p+'"></div></div></div>'+secList;
   box.querySelector('.tdClose').onclick=e=>{e.stopPropagation();if(p==='c')look=null;else if(p==='a'){sel=null;sub=null;}else sub=null;render();};
   let xs,cl,u,mi,lw,rs;
   if(hist){const H=hist,c=H.map(r=>r[1]);const bbAt=i=>{if(i<19)return null;const w=c.slice(i-19,i+1),m=w.reduce((a,b)=>a+b,0)/20,sd=Math.sqrt(w.reduce((a,b)=>a+(b-m)**2,0)/20);return[m+2*sd,m,m-2*sd];};
     const idx=H.map((_,i)=>i).slice(Math.max(0,H.length-250)),B=idx.map(bbAt);xs=idx.map(i=>'20'+H[i][0].slice(0,2)+'-'+H[i][0].slice(2,4)+'-'+H[i][0].slice(4));cl=idx.map(i=>c[i]);u=B.map(b=>b&&b[0]);mi=B.map(b=>b&&b[1]);lw=B.map(b=>b&&b[2]);
     rs=[{y:idx.map(i=>H[i][2]),color:'var(--tfS)',w:1.5,name:'S daily'},{y:idx.map(i=>H[i][3]),color:'var(--tfF)',name:'F weekly'},{y:idx.map(i=>H[i][4]),color:'var(--tfG)',name:'G monthly'}];}
   else{const H=x.mhist;xs=H.map(r=>r[0]);cl=H.map(r=>r[1]);u=H.map(r=>r[2]);mi=H.map(r=>r[3]);lw=H.map(r=>r[4]);rs=[{y:H.map(r=>r[5]),color:'var(--tfG)',name:'G monthly'}];}
   mlChart($('#tdP'+p),{x:xs,area:[lw,u],refs:h&&hist?[{y:h.h52,label:'52W high '+px(h.h52)}]:[],series:[{y:mi,color:'var(--ink2)',w:1,dash:'4 4',name:'BB mid'},{y:u,color:'var(--axis)',w:1,name:'Upper'},{y:lw,color:'var(--axis)',w:1,name:'Lower'},{y:cl,color:'var(--ink)',name:'Close'}],fmt:px,label:x.name+' price with Bollinger Bands'});
   mlChart($('#tdR'+p),{x:xs,series:rs,yr:[10,95],ticks:[20,40,60,80],band:[40,60],refs:[{y:60,label:'60'},{y:40,label:'40'}],fmt:v=>v.toFixed(0),tfmt:v=>v.toFixed(0),label:'RSI daily weekly monthly'});};
 // ---------- STOCK LOOKUP: search any stock → market data, GFS status, sector / peer comparison ----------
 let look=null,lkM='signal',lkCap='all';
 let N50=I.find(i=>i.sym==='^NSEI');
 const secOf=x=>I.filter(s=>s.grp==='sectors'&&SECMAP[s.name]&&SECMAP[s.name](x));
 const themesOf=x=>I.filter(t=>t.grp==='themes'&&t.members.includes(x.sym));
 const peersOf=x=>x.grp!=='stocks'?[]:x.industry&&x.industry!=='Other'?STK.filter(s=>s.industry===x.industry):(()=>{const t=themesOf(x);return t.length?STK.filter(s=>t.some(th=>th.members.includes(s.sym))):[];})();
 const peerLabel=x=>x.industry&&x.industry!=='Other'?x.industry+' (NSE industry)':themesOf(x).length?'its themes ('+themesOf(x).map(t=>t.name).join(', ')+')':'–';
 const LKM=[['signal','GFS strength (default)'],['r1w','1W return'],['r1m','1M return'],['r3m','3M return'],['r1y','1Y return'],['d','S · daily RSI'],['w','F · weekly RSI'],['m','G · monthly RSI'],['mcap','Market cap'],['d52','Closest to 52W high']];
 const rankBy=(l,k)=>l.slice().sort((a,b)=>{if(k==='signal')return (ORD[a.signal]-ORD[b.signal])||(b.score-a.score);const va=FD[k].get(a),vb=FD[k].get(b);if(va==null&&vb==null)return 0;if(va==null)return 1;if(vb==null)return -1;return vb-va;});
 const avgOf=(l,f)=>{const v=l.map(f).filter(z=>z!=null&&!isNaN(z));return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;};
 const medOf=(l,f)=>{const v=l.map(f).filter(z=>z!=null&&!isNaN(z)).sort((a,b)=>a-b);if(!v.length)return null;const m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2;};
 // one row of the dot strip: every peer is a grey tick, the stock is a blue dot, dashed line = peer median
 const strip=(l,x,k,lab)=>{const g=FD[k].get,vals=l.map(g).filter(v=>v!=null).sort((a,b)=>a-b);const me=g(x);if(!vals.length||me==null)return '';
   const q=p=>vals[Math.min(vals.length-1,Math.max(0,Math.round(p*(vals.length-1))))];let lo=q(.03),hi=q(.97);if(hi===lo){lo-=1;hi+=1;}
   const W=320,X=v=>8+Math.max(0,Math.min(1,(v-lo)/(hi-lo)))*(W-16),rk=vals.filter(v=>v>me).length+1,md=medOf(l,g);
   const f=v=>k==='mcap'?mc(v):FD[k].pct?(v>0?'+':'')+v.toFixed(1)+'%':v.toFixed(0);
   return '<tr><td>'+lab+'</td><td class="n"><b>'+f(me)+'</b></td><td class="n">'+f(md)+'</td><td class="n"><b>'+rk+'</b> / '+vals.length+'</td><td style="width:340px"><svg viewBox="0 0 '+W+' 22" width="100%" height="22" role="img" aria-label="'+lab+': rank '+rk+' of '+vals.length+'">'+
     '<line x1="8" x2="'+(W-8)+'" y1="11" y2="11" stroke="var(--grid)"/>'+vals.map(v=>'<line x1="'+X(v).toFixed(1)+'" x2="'+X(v).toFixed(1)+'" y1="5" y2="17" stroke="var(--axis)" stroke-width="1.5"/>').join('')+
     '<line x1="'+X(md)+'" x2="'+X(md)+'" y1="1" y2="21" stroke="var(--ink2)" stroke-dasharray="2 2"/><circle cx="'+X(me)+'" cy="11" r="6" fill="var(--up)" stroke="var(--surface)" stroke-width="2"/></svg></td><td class="n note">'+(rk<=Math.ceil(vals.length*.25)?'top quarter':rk>Math.floor(vals.length*.75)?'bottom quarter':'middle')+'</td></tr>';};
 const cmpRow=(lab,o,me)=>{if(!o)return '';const r=k=>{const v=o[k];return '<td class="n '+cls(v)+'">'+pct(v)+'</td>';};
   return '<tr'+(me?' class="sel"':'')+'><td>'+lab+'</td>'+r('r1w')+r('r1m')+r('r3m')+r('r1y')+rc(o.rsi.d,o.zone&&o.zone.d)+rc(o.rsi.w,o.zone&&o.zone.w)+rc(o.rsi.m,o.zone&&o.zone.m)+'<td>'+(o.signal&&SIG[o.signal]?tag(SIG[o.signal][0],SIG[o.signal][1]):o.sigTxt||'<span class="note">–</span>')+'</td></tr>';};
 const lookupBox=()=>'<div class="card lk"><div class="lkbar"><b>🔍 Stock lookup</b><div class="lkw"><input id="lkQ" class="btn" autocomplete="off" placeholder="Type a stock name or NSE symbol – e.g. Sun Pharma, HAL, TATAMOTORS" value="'+(look?esc((I.find(i=>i.sym===look)||{}).name||''):'')+'"><div id="lkS" class="lks"></div></div>'+(look?'<button class="btn" id="lkX">Clear</button>':'')+'<span class="note">Market data, your GFS status, and how it ranks against its sector and peers.</span></div>'+(look?'<div id="lkP"></div>':'')+'</div>';
 const lookupPanel=()=>{const box=$('#lkP');if(!box||!look)return;const x=I.find(i=>i.sym===look);if(!x){box.innerHTML='';return;}
   const P=peersOf(x),secs=secOf(x),ths=themesOf(x),sameCap=P.filter(p=>p.cap===x.cap);
   const PL=lkCap==='same'?sameCap:P;
   const ind={name:'Industry average',r1w:avgOf(PL,p=>p.r1w),r1m:avgOf(PL,p=>p.r1m),r3m:avgOf(PL,p=>p.r3m),r1y:avgOf(PL,p=>p.r1y),rsi:{d:medOf(PL,p=>p.rsi.d),w:medOf(PL,p=>p.rsi.w),m:medOf(PL,p=>p.rsi.m)},sigTxt:'<span class="note">'+cnt(PL,p=>p.adv)+' of '+PL.length+' Advanced GFS · '+cnt(PL,p=>p.gfs)+' GFS</span>'};
   const pctG=k=>{const v=PL.filter(p=>p.rsi[k]!=null);return v.length?Math.round(cnt(v,p=>p.rsi[k]>=60)/v.length*100):null;};
   // plain-language read-out using the user's GFS rules
   const secPerf=secs.find(s=>s.adv)||ths.find(t=>t.adv),secAny=secs[0]||ths[0];
   const breadth=pctG('m');
   const rel=N50&&x.r3m!=null?x.r3m-N50.r3m:null;
   const rk=PL.length?rankBy(PL,lkM).findIndex(p=>p.sym===x.sym)+1:0;
   const lines=[];
   lines.push('<b>'+x.name+'</b> is '+(SIG[x.signal]?'<b>'+SIG[x.signal][1]+'</b>'+(x.adv&&x.advDays?' for '+x.advDays+' days':x.gfs&&x.gfsDays?' for '+x.gfsDays+' days':''):'in <b>no GFS setup</b>')+' – S '+(x.rsi.d==null?'–':x.rsi.d.toFixed(0))+' · F '+(x.rsi.w==null?'–':x.rsi.w.toFixed(0))+' · G '+(x.rsi.m==null?'–':x.rsi.m.toFixed(0))+'.');
   if(secAny)lines.push('Sector: '+(secPerf?'<b>'+secPerf.name+'</b> is Advanced GFS → the sector is performing.':(secs.concat(ths)).map(s=>s.name+' is '+(SIG[s.signal]?SIG[s.signal][1]:'not in a GFS setup')).join('; ')+'.'));
   if(P.length)lines.push('Peers ('+peerLabel(x)+'): '+cnt(P,p=>p.adv)+' of '+P.length+' are Advanced GFS; '+(breadth==null?'–':breadth+'%')+' have monthly RSI ≥ 60. '+x.name+' ranks <b>'+rk+' of '+PL.length+'</b> by '+LKM.find(m=>m[0]===lkM)[1].replace(' (default)','')+(lkCap==='same'?' among '+x.cap+' caps':'')+'.');
   if(rel!=null)lines.push('Versus NIFTY 50 over 3 months: <b class="'+cls(rel)+'">'+(rel>0?'outperforming by ':'underperforming by ')+pu(Math.abs(rel))+'</b>.');
   const ranked=rankBy(PL,lkM);
   box.innerHTML='<div class="callout blue" style="margin-top:12px"><ul class="tight">'+lines.map(l=>'<li>'+l+'</li>').join('')+'</ul></div>'+
     '<div id="lkD" class="card" style="margin-top:10px"></div>'+
     '<h3 style="margin:16px 0 6px">Comparison with its sector, themes and the market</h3><div class="card hscroll"><table class="td"><tr><th></th><th class="n">1W</th><th class="n">1M</th><th class="n">3M</th><th class="n">1Y</th><th class="n">'+dot('S')+'S</th><th class="n">'+dot('F')+'F</th><th class="n">'+dot('G')+'G</th><th>GFS signal</th></tr>'+
       cmpRow('<b>'+x.name+'</b>',x,true)+(P.length?cmpRow('Peers – '+(lkCap==='same'?x.cap+' caps in ':'')+(x.industry&&x.industry!=='Other'?x.industry:'its themes')+' <span class="note">(avg return, median RSI)</span>',ind):'')+secs.map(s=>cmpRow('Sector index: '+s.name,s)).join('')+ths.map(t=>cmpRow('Theme: '+t.name,t)).join('')+cmpRow('NIFTY 50',N50)+'</table></div>'+
     (P.length?'<h3 style="margin:16px 0 6px">Where it sits among '+PL.length+' peers – '+peerLabel(x)+(lkCap==='same'?' · '+x.cap+' caps only':'')+'</h3><div class="card hscroll"><table class="td"><tr><th>Measure</th><th class="n">'+esc(x.name)+'</th><th class="n">Peer median</th><th class="n">Rank</th><th>Spread of peers (grey) · this stock (blue) · median (dashed)</th><th class="n"></th></tr>'+
       [['r1w','1W return'],['r1m','1M return'],['r3m','3M return'],['r1y','1Y return'],['d','S · daily RSI'],['w','F · weekly RSI'],['m','G · monthly RSI'],['d52','vs 52W high'],['mcap','Market cap']].map(([k,l])=>strip(PL,x,k,l)).join('')+'</table><p class="note">Rank 1 = highest value. The strip spans the peers’ 3rd–97th percentile; extremes sit at the ends.</p></div>'+
     '<div class="fbar" style="margin-top:14px"><b>Peers ranked top to bottom by</b><select id="lkM">'+LKM.map(([k,l])=>'<option value="'+k+'"'+(lkM===k?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
       '<button class="btn cbtn'+(lkCap==='all'?' on':'')+'" data-lc="all">All caps <span class="hk">'+P.length+'</span></button>'+(x.cap?'<button class="btn cbtn'+(lkCap==='same'?' on':'')+'" data-lc="same">'+x.cap+' caps only <span class="hk">'+sameCap.length+'</span></button>':'')+'<span class="note">click a peer to look it up</span></div>'+
     '<div class="card hscroll"><table class="td"><tr><th class="n" style="width:34px">#</th><th>Stock</th><th class="n">Mkt cap ₹</th><th class="n">1W</th><th class="n">1M</th><th class="n">3M</th><th class="n">1Y</th><th class="n">'+dot('S')+'S</th><th class="n">'+dot('F')+'F</th><th class="n">'+dot('G')+'G</th><th class="n">vs 52W H</th><th>GFS signal</th></tr>'+
       ranked.map((p,i)=>'<tr class="clk lkp'+(p.sym===x.sym?' sel':'')+'" data-s="'+p.sym+'"><td class="n">'+(i+1)+'</td><td>'+(p.sym===x.sym?'▶ ':'')+'<b>'+p.name+'</b> '+capB(p)+'</td><td class="n">'+(p.mcap?mc(p.mcap).replace('₹',''):'–')+'</td>'+['r1w','r1m','r3m','r1y'].map(k=>'<td class="n '+cls(p[k])+'">'+pct(p[k])+'</td>').join('')+rc(p.rsi.d,p.zone.d)+rc(p.rsi.w,p.zone.w)+rc(p.rsi.m,p.zone.m)+'<td class="n">'+(p.hi?pct(p.hi.d52):'–')+'</td><td>'+(SIG[p.signal]?tag(SIG[p.signal][0],SIG[p.signal][1]):'<span class="note">–</span>')+'</td></tr>').join('')+'</table></div>':
     '<p class="note" style="margin-top:12px">'+(x.grp==='stocks'?'No NSE industry or theme for this stock, so there is no peer group.':'Peer ranking is for stocks; this is '+(x.grp==='themes'?'a theme index – click it in the Themes table to see its stocks.':'an index.')+'</p>'));
   detail($('#lkD'),x.sym,'c');
   $('#lkM')&&($('#lkM').onchange=e=>{lkM=e.target.value;lookupPanel();});
   box.querySelectorAll('[data-lc]').forEach(b=>b.onclick=()=>{lkCap=b.dataset.lc;lookupPanel();});
   box.querySelectorAll('tr.lkp').forEach(r=>r.onclick=e=>{e.stopPropagation();if(r.dataset.s!==look){look=r.dataset.s;render();$('#lkQ').scrollIntoView({block:'start'});scrollBy(0,-70);}});};
 const lookupWire=()=>{const qi=$('#lkQ'),sg=$('#lkS');if(!qi)return;let hi=0,ms=[];
   const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
   const find=t=>{const n=norm(t);if(!n)return [];const sc=x=>{const a=norm(x.name),b=norm(x.sym.replace(/\.NS$|^THEME:/,''));return b===n?0:b.startsWith(n)?1:a.startsWith(n)?2:a.includes(n)||b.includes(n)?3:9;};
     return I.map(x=>[sc(x),x]).filter(z=>z[0]<9).sort((a,b)=>a[0]-b[0]||(b[1].mcap||0)-(a[1].mcap||0)).slice(0,10).map(z=>z[1]);};
   const paint=()=>{sg.innerHTML=ms.map((x,i)=>'<div class="lki'+(i===hi?' on':'')+'" data-s="'+x.sym+'"><b>'+esc(x.name)+'</b> <span class="note">'+esc(x.sym.replace(/\.NS$/,'').replace(/^THEME:/,'theme'))+' · '+(x.grp==='stocks'?(x.cap||'')+' cap · '+(x.industry||''):GR.find(g=>g[0]===x.grp)[1].replace(/^[\dc]+ · /,''))+'</span></div>').join('')||(qi.value.trim()?'<div class="lki note">No match among the '+I.length+' tracked instruments</div>':'');sg.style.display=sg.innerHTML?'block':'none';
     sg.querySelectorAll('.lki[data-s]').forEach(d=>d.onmousedown=e=>{e.preventDefault();pick(d.dataset.s);});};
   const pick=s=>{look=s;lkCap='all';render();};
   qi.oninput=()=>{ms=find(qi.value);hi=0;paint();};
   qi.onfocus=()=>{if(look)qi.select();};
   qi.onkeydown=e=>{if(e.key==='ArrowDown'){hi=Math.min(ms.length-1,hi+1);paint();e.preventDefault();}else if(e.key==='ArrowUp'){hi=Math.max(0,hi-1);paint();e.preventDefault();}else if(e.key==='Enter'&&ms[hi])pick(ms[hi].sym);else if(e.key==='Escape'){sg.style.display='none';}};
   qi.onblur=()=>setTimeout(()=>{sg.style.display='none';},150);
   if($('#lkX'))$('#lkX').onclick=()=>{look=null;render();};
   lookupPanel();};
 window.TDX={rc,SIG,capB,mc,dot};window.lookupStock=s=>{look=s;lkCap='all';show('td');setTimeout(()=>{const q=$('#lkQ');if(q){q.scrollIntoView({block:'start'});scrollBy(0,-70);}},0);};
 // Live updates (live_ui.js): swap in new scanner data and redraw in place, keeping filters, sort, scroll and the open row.
 // Returns false while a filter menu is open or the search box is in use, so the caller tries again shortly.
 window.tdLive=nt=>{if($('#xm')||(document.activeElement&&document.activeElement.id==='lkQ'))return false;
   T=D.T=nt;I=T.items;STK=I.filter(x=>x.grp==='stocks');BT=T.backtest;N50=I.find(i=>i.sym==='^NSEI');
   if(el.classList.contains('on'))render();return true;};
 render();draw.td=()=>render();
})();
