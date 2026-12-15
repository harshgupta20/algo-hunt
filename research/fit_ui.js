// "Fit to screen": hide the events panel and compact every table so wide tables need little or no side-scrolling (remembered)
(()=>{const b=document.getElementById('fitBtn');if(!b)return;const set=on=>{document.body.classList.toggle('fit',on);b.classList.toggle('on',on);b.textContent=on?'⤡ Normal view':'⤢ Fit to screen';try{localStorage.setItem('fitView',on?'1':'0');}catch(e){}};
 let on=false;try{on=localStorage.getItem('fitView')==='1';}catch(e){}set(on);b.onclick=()=>set(!document.body.classList.contains('fit'));})();
