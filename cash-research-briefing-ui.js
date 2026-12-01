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

(function(){
 const root=document.getElementById('v3StudioWorkbench');if(!root)return;
 function field(name,values){
  const label=document.createElement('label');label.textContent=name+' ';
  const select=document.createElement('select');
  for(const value of values){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option)}
  label.append(select);root.append(label);return select;
 }
 const model=field('Model',['SETTLEMENT_REFERENCE','MOMENTUM_V1','REVERSION_V1','VOLATILITY_V1','ENSEMBLE_V1']);
 const regime=field('Regime',['ANY','TREND','RANGE','HIGH_VOLATILITY','MIXED']);
 function dateField(name,value){
  const label=document.createElement('label'),input=document.createElement('input');label.textContent=name+' (UTC ISO) ';input.type='text';input.value=value;
  label.append(input);root.append(label);return input;
 }
 const now=Date.now(),start=dateField('Start',new Date(now-86400000).toISOString()),end=dateField('End',new Date(now).toISOString());
 const button=document.createElement('button'),out=document.createElement('p');button.type='button';button.textContent='Run development report';out.setAttribute('role','status');
 root.append(button,out);
 button.addEventListener('click',async()=>{
  button.disabled=true;out.textContent='Reading isolated Arena records…';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
   const params=new URLSearchParams({model:model.value,regime:regime.value,start:start.value,end:end.value});
   const response=await fetch('/api/studio-report?'+params,{cache:'no-store',signal:controller.signal});
   const result=await response.json();
   if(!response.ok||result.status!=='DEVELOPMENT_REPORT'||result.realOrdersEnabled!==false||result.report?.realOrdersEnabled!==false){
    out.textContent='Report unavailable: '+(typeof result.reason==='string'?result.reason:'INVALID_REPORT');return;
   }
   const report=result.report,m=report.base?.results?.[0];
   if(!m||!Number.isFinite(m.estimatedNetUsd)||!Number.isFinite(report.base.commonCohort))throw Error('Invalid report');
   out.textContent='Development only · '+report.base.commonCohort+' matched checkpoints · illustrative net $'+m.estimatedNetUsd.toFixed(4)+' · Critic: '+report.critique.status+'. '+report.critique.reason+(report.critique.proposedRule?' Review suggestion: '+report.critique.proposedRule.regime+'.':'')+' No automatic revisions or orders.';
  }catch{out.textContent='Report unavailable. Check configuration and source records.'}
  finally{clearTimeout(timer);button.disabled=false}
 });
})();
