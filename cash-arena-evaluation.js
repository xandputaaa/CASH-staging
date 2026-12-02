'use strict';
// Offline comparison of caller-supplied frozen research rows. This does NOT
// authenticate evidence hashes, establish independence or promote a model.
// Exactly one shared checkpoint per market and a predeclared evaluation window.
const {takerPreview}=require('./kalshi-fees');
const {pairedUncertainty}=require('./cash-arena-uncertainty');
const ID=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
const HEX=/^[a-f0-9]{64}$/;
const NAME=/^[A-Za-z0-9_-]{1,64}$/;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const stamp=x=>typeof x==='string'?Date.parse(x):NaN;
const price=x=>finite(x)&&x>0&&x<1;
function compareFrozen({rows,models,windowStart,windowEnd,asOf,slippageCents=1,feeStress=1}={}){
 const start=stamp(windowStart),end=stamp(windowEnd),now=stamp(asOf);
 if(![start,end,now].every(finite)||start>=end||end>now||
  !Array.isArray(rows)||rows.length>10000||!Array.isArray(models)||models.length<1||models.length>20||
  !models.every(x=>typeof x==='string'&&NAME.test(x))||new Set(models).size!==models.length||
  models.some(x=>['BASELINE_YES','BASELINE_NO','BASELINE_PRICE','BASELINE_WAIT'].includes(x))||
  !finite(slippageCents)||slippageCents<0||slippageCents>20||
  ![1,2].includes(feeStress))throw Error('Invalid comparison configuration');
 const names=[...models,'BASELINE_YES','BASELINE_NO','BASELINE_PRICE','BASELINE_WAIT'];
 const seen=new Set(),cohort=[];let pending=0,voids=0,missingCost=0,missingCalls=0;
 for(const row of rows){
  const at=stamp(row?.at),expiry=stamp(row?.endTime),quoteAt=stamp(row?.quoteAt),feeAt=stamp(row?.feeAt),settled=stamp(row?.settledAt);
  if(!row||!ID.test(row.marketId||'')||seen.has(row.marketId)||!finite(at)||!finite(expiry)||
   at<start||expiry>=end||expiry-at<60000||expiry-at>900000||!finite(quoteAt)||quoteAt>at||at-quoteAt>12000||
   !HEX.test(row.inputSha256||''))throw Error('Invalid or duplicate frozen checkpoint');
  seen.add(row.marketId);
  if(!row.calls||typeof row.calls!=='object'||Array.isArray(row.calls)||Object.keys(row.calls).some(n=>!models.includes(n)))
   throw Error('Invalid model call set');
  const calls=Object.create(null);
  for(const n of models){
   if(!Object.hasOwn(row.calls,n)){calls[n]='MISSING';continue}
   const x=row.calls[n];
   if(!x||!['YES','NO','WAIT'].includes(x.side)||stamp(x.frozenAt)!==at||!HEX.test(x.forecastSha256||''))
    throw Error('Invalid or noncontemporaneous forecast');
   calls[n]=x.side;
  }
  if(row.winner===null){pending++;continue}
  if(!['YES','NO','VOID'].includes(row.winner)||!finite(settled)||settled<expiry||settled>now||!HEX.test(row.outcomeSha256||''))
   throw Error('Invalid outcome evidence reference');
  if(row.winner==='VOID'){voids++;continue}
  if(!price(row.yesAsk)||!price(row.noAsk)||!finite(row.feeMultiplier)||row.feeMultiplier<0||row.feeMultiplier>5||
   !finite(feeAt)||feeAt>at||at-feeAt>300000){missingCost++;continue}
  const yes= row.yesAsk+slippageCents/100,no=row.noAsk+slippageCents/100;
  if(!price(yes)||!price(no)){missingCost++;continue}
  const y=takerPreview(yes,row.feeMultiplier),n=takerPreview(no,row.feeMultiplier);
  if(!y||!n){missingCost++;continue}
  if(models.some(k=>calls[k]==='MISSING')){missingCalls++;continue}
  calls.BASELINE_YES='YES';calls.BASELINE_NO='NO';
  calls.BASELINE_PRICE=row.yesAsk>row.noAsk?'YES':row.yesAsk<row.noAsk?'NO':'WAIT';
  calls.BASELINE_WAIT='WAIT';
  const cost=p=>Math.ceil((p.hypotheticalCost+(feeStress-1)*p.fee-1e-12)*10000);
  cohort.push({expiry,marketId:row.marketId,winner:row.winner,calls,costs:{YES:cost(y),NO:cost(n)}});
 }
 cohort.sort((a,b)=>a.expiry-b.expiry||a.marketId.localeCompare(b.marketId));
 // No overlapping settlement windows in this simple one-contract path.
 // The caller must also verify embargo and dataset provenance independently.
 for(let i=1;i<cohort.length;i++)if(cohort[i].expiry-cohort[i-1].expiry<900000)throw Error('Overlapping BTC15 contract windows');
 const results=names.map(model=>{
  let hits=0,misses=0,wait=0,spent=0,net=0,peak=0,drawdown=0;
  for(const row of cohort){
   const side=row.calls[model];
   if(side==='WAIT'){wait++;continue}
   const correct=side===row.winner,cost=row.costs[side];
   if(correct)hits++;else misses++;
   spent+=cost;net+=(correct?10000:0)-cost;peak=Math.max(peak,net);drawdown=Math.max(drawdown,peak-net);
  }
  const count=hits+misses;
  const netAt=(row,side)=>side==='WAIT'?0:(side===row.winner?10000:0)-row.costs[side];
  const uncertaintyVsPrice=pairedUncertainty({
   expiries:cohort.map(row=>row.expiry),
   deltas:cohort.map(row=>netAt(row,row.calls[model])-netAt(row,row.calls.BASELINE_PRICE))
  });
  return {model,hits,misses,wait,coverage:cohort.length?count/cohort.length:null,
   accuracy:count?hits/count:null,estimatedCostUsd:spent/10000,estimatedNetUsd:net/10000,
   returnOnCost:spent?net/spent:null,maxCumulativeDrawdownUsd:drawdown/10000,
   calibratedProbability:null,uncertaintyVsPrice};
 });
 return {version:'CASH_ARENA_OFFLINE_V1',mode:'PAPER_RESEARCH_ONLY',
  windowStart,windowEnd,asOf,slippageCents,feeStress,totalRows:rows.length,
  pending,voids,missingCost,missingCalls,commonCohort:cohort.length,results,
  independentEvidenceVerified:false,holdoutVerified:false,realOrdersEnabled:false,automaticPromotion:false,
  caveat:'Conditional one-contract gross payout minus estimated stressed entry costs. No verified fills, capacity, portfolio sizing or evidence authentication.'};
}
module.exports={compareFrozen};
