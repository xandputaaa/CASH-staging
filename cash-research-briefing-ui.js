'use strict';
// UI presents bounded, deterministic answers from the read-only briefing API.
(function(){
 const root=document.getElementById('v3ResearchBriefing');if(!root)return;
 const status=document.createElement('p'),answer=document.createElement('p'),source=document.createElement('a'),select=document.createElement('select');
 status.className='v3-faint';status.setAttribute('role','status');answer.setAttribute('aria-live','polite');
 select.setAttribute('aria-label','Ask CASH topic');
 for(const [value,label] of [['overview','System overview'],['feeds','Market feeds'],['risk','Why WAIT?'],['research','Research coverage'],['storage','Journal status']]){
  const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);
 }
 source.href='/api/cognition';source.target='_blank';source.rel='noopener noreferrer';source.textContent='View source diagnostics';
 root.append(status,select,answer,source);
 let current=null,busy=false;
 function render(){
  const time=Date.parse(current?.source?.observedAt),now=Date.now();
  const valid=current?.version==='CASH_BRIEFING_V1'&&current.status==='CACHED_DIAGNOSTICS'&&current.realOrdersEnabled===false&&
   Number.isFinite(time)&&time<=now+2000&&now-time<=30000;
  status.textContent=valid?'Source updated '+new Date(time).toLocaleTimeString()+' · Read only':'Fresh evidence unavailable · WAIT';
  answer.textContent=valid&&typeof current.facts?.[select.value]==='string'?current.facts[select.value]:'No fresh source-backed answer available.';
 }
 select.addEventListener('change',render);
 async function refresh(){
  if(busy||document.hidden)return;busy=true;
  const c=new AbortController(),timeout=setTimeout(()=>c.abort(),8000);
  try{const r=await fetch('/api/research-briefing',{cache:'no-store',signal:c.signal});if(!r.ok)throw Error('Unavailable');current=await r.json()}
  catch{current=null}finally{clearTimeout(timeout);busy=false;render()}
 }
 render();void refresh();setInterval(()=>{render();void refresh()},15000);
})();
