'use strict';
// Typed offline research Studio and Critic. Only retrospective development;
// this path cannot consume a holdout, generate executable code or promote models.
const {compareFrozen}=require('./cash-arena-evaluation');
const {MODELS}=require('./cash-arena-journal');
const {createHypothesisLedger,fingerprint}=require('./cash-hypothesis-ledger');
const REGIMES=Object.freeze(['ANY','TREND','RANGE','HIGH_VOLATILITY','MIXED']);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(n=>Object.hasOwn(x,n));
function validateStudioRule(rule){
 if(!exact(rule,['model','regime'])||!MODELS.includes(rule.model)||!REGIMES.includes(rule.regime))
  throw Error('Invalid typed Studio rule');
 return {model:rule.model,regime:rule.regime};
}
function evaluateStudio({rows,rule,windowStart,windowEnd,asOf,stage='DEVELOPMENT'}={}){
 if(stage!=='DEVELOPMENT')throw Error('Studio development evaluation cannot consume a holdout');
 const config=validateStudioRule(rule);
 if(!Array.isArray(rows)||rows.length>160)throw Error('Invalid Studio dataset');
 // Rule abstention is explicit, not a missing observation. Preserve the
 // original calls and hashes in the supplied rows; derive a distinct rule hash.
 const datasetSha256=fingerprint(rows.map(x=>fingerprint(x)));
 const strategy={version:'CASH_STUDIO_V1',...config};
 const transformed=rows.map(row=>{
  if(!row||!REGIMES.slice(1).includes(row.regime))throw Error('Invalid source regime');
  const original=row.calls?.[config.model];
  if(!original)return {...row,calls:{}};
  if(!['YES','NO','WAIT'].includes(original.side)||original.frozenAt!==row.at||
   typeof original.forecastSha256!=='string'||!/^[a-f0-9]{64}$/.test(original.forecastSha256))
   throw Error('Malformed original frozen call');
  const side=config.regime==='ANY'||row.regime===config.regime?original.side:'WAIT';
  return {...row,calls:{STUDIO_RULE:{...original,side,
   forecastSha256:fingerprint({rule:strategy,original:original.forecastSha256,side})}}};
 });
 const inputs={rows:transformed,models:['STUDIO_RULE'],windowStart,windowEnd,asOf};
 const base=compareFrozen({...inputs,feeStress:1,slippageCents:1});
 const stressed=compareFrozen({...inputs,feeStress:2,slippageCents:3});
 const m=base.results[0],p=base.results.find(x=>x.model==='BASELINE_PRICE');
 const s=stressed.results[0],sp=stressed.results.find(x=>x.model==='BASELINE_PRICE');
 const paired=m.uncertaintyVsPrice;
 let status='INCONCLUSIVE',reason='Insufficient contiguous matched development evidence';
 if(base.commonCohort>=64&&base.commonCohort===stressed.commonCohort&&paired.status==='EXPLORATORY_RESAMPLE'){
  if(m.estimatedNetUsd<=0||m.estimatedNetUsd<=p.estimatedNetUsd||s.estimatedNetUsd<=0||s.estimatedNetUsd<=sp.estimatedNetUsd){
   status='REJECTED';reason='Nonpositive net or no improvement over price baseline under base or stress assumptions';
  }else if(paired.scenarios.every(x=>x.p05MeanDeltaUsd>0)){
   status='COMPLETED';reason='Exploratory development checks met; independent prospective evaluation still required';
  }else reason='Resampling range does not consistently favor the candidate';
 }
 // No data-dependent parameter search. A single fixed, reviewable revision
 // suggestion only for failed development runs; not evidence of causality.
 const proposedRule=status==='REJECTED'&&config.regime==='ANY'&&config.model==='MOMENTUM_V1'
  ?{model:config.model,regime:'TREND'}:status==='REJECTED'&&config.regime==='ANY'&&config.model==='REVERSION_V1'
  ?{model:config.model,regime:'RANGE'}:null;
 const plan={strategy,datasetSha256,protocolSha256:fingerprint({version:'STUDIO_DEV_V1',base:[1,1],stress:[2,3],min:64}),
  partitionSha256:fingerprint({windowStart,windowEnd}),stage:'DEVELOPMENT',parentId:null};
 const ledger=createHypothesisLedger({clock:()=>Date.parse(asOf)});
 const registration=ledger.register(plan);
 const evidenceSha256=fingerprint({base,stressed,status,reason});
 ledger.result({id:registration.payload.id,status,evidenceSha256,reason});
 return {version:'CASH_STUDIO_DEV_V1',stage:'DEVELOPMENT',rule:config,base,stressed,critique:{status,reason,proposedRule,
  requiresHumanReview:true,automaticRevision:false,holdoutConsumed:false},memoryEvents:ledger.export(),
  independentEvidenceVerified:false,automaticPromotion:false,realOrdersEnabled:false};
}
// Explicit offline CLI reads the separate Arena ledger and emits a JSON
// report plus replayable Memory events to stdout. It never rewrites source data.
if(require.main===module){
 try{
  const [directory,model,regime,windowStart,windowEnd]=process.argv.slice(2);
  if(process.argv.length!==7)throw Error('Usage: node cash-research-studio.js DIRECTORY MODEL REGIME START_ISO END_ISO');
  const {openArenaJournal}=require('./cash-arena-journal');
  const now=new Date().toISOString(),start=Date.parse(windowStart),end=Date.parse(windowEnd);
  const rows=[...openArenaJournal(directory).read().records.values()]
   .filter(({forecast:f})=>Date.parse(f.at)>=start&&Date.parse(f.endTime)<end)
   .map(({forecast:f,outcome:o})=>({...f,winner:o&&Date.parse(o.checkedAt)<=Date.parse(now)?o.winner:null,
    settledAt:o?.checkedAt||null,outcomeSha256:o?.evidenceSha256||null}));
  console.log(JSON.stringify(evaluateStudio({rows,rule:{model,regime},windowStart,windowEnd,asOf:now}),null,2));
 }catch(e){console.error('Studio blocked: '+e.message);process.exitCode=1}
}
module.exports={validateStudioRule,evaluateStudio,REGIMES};
