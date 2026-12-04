'use strict';
// Read-only presentation of existing CASH cognitive diagnostics.
// No independent prediction, trade execution, journal writes or model updates.
(function(){
 function buildLiveIntelligence(report,now=Date.now()){
  const input=report?.inputs;
  const timestamp=Date.parse(report?.generatedAt);
  const fresh=Number.isFinite(now)&&Number.isFinite(timestamp)&&timestamp<=now+2000&&now-timestamp<=30000;
  const valid=fresh&&report?.name==='CASH_COGNITIVE_CORE_V1'&&report.tradingAllowed===false&&report.automaticOrdersEnabled===false&&input&&typeof input==='object';
  const known=(value,allowed)=>allowed.includes(value)?value:'UNKNOWN';
  const feeds=['LIVE','PARTIAL','STALE','OFFLINE'];
  const spot=valid?known(input.feeds?.Spot,feeds):'UNKNOWN';
  const kalshi=valid?known(input.feeds?.Kalshi,feeds):'UNKNOWN';
  const collection=valid?known(input.collection,['COLLECTING','DEGRADED','NO_ELIGIBLE_QUOTES','STALLED','NOT_STARTED']):'UNKNOWN';
  const capacity=valid?known(input.auditCapacity,['AVAILABLE','NEAR_LIMIT','CAPTURE_BLOCKED']):'UNKNOWN';
  const monitor=valid?known(input.monitor,['ACTIVE','STALE','STARTING']):'UNKNOWN';
  const count=valid&&Number.isSafeInteger(input.evaluationRecords)&&input.evaluationRecords>=0?input.evaluationRecords:null;
  const ready=valid&&spot==='LIVE'&&kalshi==='LIVE'&&collection==='COLLECTING'&&monitor==='ACTIVE'&&['AVAILABLE','NEAR_LIMIT'].includes(capacity);
  const module=(name,state,detail)=>({name,state,detail});
  return {version:'CASH_LIVE_INTELLIGENCE_V1',sourceAt:valid?report.generatedAt:null,signal:'WAIT',realOrdersEnabled:false,
   modules:[
    module('Scout',kalshi==='LIVE'?'OBSERVED':kalshi,'Kalshi feed: '+kalshi+'; spot reference: '+spot),
    module('Filter',ready?'OBSERVING':valid?'BLOCKED':'UNKNOWN','Scanner: '+monitor+'; collection: '+collection+'; audit capacity: '+capacity+'; freshness and capture only, not full trade validation.'),
    module('Analyst','UNVALIDATED',count===null?'Experimental evaluation unavailable.':'Experimental scored observations: '+count+'. No calibrated settlement probability.'),
    module('Strategist','RESEARCH ONLY','No validated adaptive strategy selection or model agreement established.'),
    module('Guardian','BLOCKED','Independent validation and executable net edge are not established.'),
    module('Signal','WAIT','No qualified trading recommendation. Manual research only.'),
    module('Logger',capacity,'Existing audit capacity: '+capacity+'. Journal V2 migration and independent attestation not established.')
   ]};
 }
 if(typeof module==='object'&&module.exports){module.exports={buildLiveIntelligence};return}
 if(typeof document==='undefined')return;
 const target=document.getElementById('v3LiveIntelligence');
 if(!target)return;
 const status=document.createElement('p');
 status.className='v3-faint';status.setAttribute('role','status');
 const rows=document.createElement('div');
 target.append(status,rows);
 function render(report){
  status.textContent=report.sourceAt?'Evidence updated '+new Date(report.sourceAt).toLocaleTimeString()+' · WAIT · Read-only':'Current evidence unavailable · WAIT · Read-only';
  rows.replaceChildren();
  for(const item of report.modules){
   const row=document.createElement('div');row.className='v3-card compact';row.style.marginTop='10px';
   const header=document.createElement('div');header.className='v3-row';
   const title=document.createElement('strong');title.textContent=item.name;
   const badge=document.createElement('span');badge.className='v3-badge';badge.textContent=item.state;
   const detail=document.createElement('p');detail.className='v3-faint';detail.style.marginTop='8px';detail.textContent=item.detail;
   header.append(title,badge);row.append(header,detail);rows.append(row);
  }
 }
 let busy=false,last=null;
 async function refresh(){
  if(busy||document.hidden)return;
  busy=true;const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetch('/api/cognition',{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('Unavailable');
   last=await response.json();
  }catch{last=null}
  finally{clearTimeout(timeout);busy=false;render(buildLiveIntelligence(last))}
 }
 render(buildLiveIntelligence(null));
 setInterval(()=>{render(buildLiveIntelligence(last));void refresh()},15000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){render(buildLiveIntelligence(last));void refresh()}});
 void refresh();
})();
