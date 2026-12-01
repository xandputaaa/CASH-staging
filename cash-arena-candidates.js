'use strict';
// Experimental public-proxy candidates at the SAME pre-expiry checkpoint.
// These fixed heuristics are not tuned, calibrated or qualified. Never change
// the existing frozen settlement model or active manual decision logic.
const {evaluateProspective,digest}=require('./kalshi-prospective-model');
const VERSION='CASH_ARENA_CANDIDATES_V1';
const CONFIG=Object.freeze({trendEfficiency:0.65,rangeEfficiency:0.30,highVolatilityBps60:15,
 driftCapBps:12,meanReversionFraction:0.5,minimumBarrierBps:8,
 volatilityExpansionRatio:1.8,minimumRecentVolatilityBps60:5});
const SOURCES=new Set(['Kraken BTC/USD','Coinbase Exchange BTC-USD']);
const names=['SETTLEMENT_REFERENCE','MOMENTUM_V1','REVERSION_V1','VOLATILITY_V1','ENSEMBLE_V1'];
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const sideFor=(gap,barrier)=>gap>barrier?'YES':gap< -barrier?'NO':'WAIT';
const clamp=(x,limit)=>Math.max(-limit,Math.min(limit,x));
function evaluateCandidates({quote,spot,now=Date.now()}={}){
 const unavailable=reason=>({version:VERSION,status:'UNAVAILABLE',reason,regime:null,calls:{},realOrdersEnabled:false,automaticPromotion:false});
 if(!finite(now)||!Number.isFinite(new Date(now).getTime())||!SOURCES.has(spot?.source)||
  !Array.isArray(spot.history)||spot.history.length>72)return unavailable('PUBLIC_PROXY_HISTORY_REQUIRED');
 const qt=Date.parse(quote?.fetchedAt),st=Date.parse(spot?.fetchedAt);
 if(!finite(qt)||!finite(st)||qt>now||st>now)return unavailable('FUTURE_OR_INVALID_SOURCE_TIME');
 // Do not silently trim future or malformed samples, or combine feeds.
 let last=-Infinity;
 for(const x of spot.history){
  const t=Date.parse(x?.time);
  if(!finite(t)||t>now||t<=last||!finite(x?.price)||x.price<=1000||x.price>=10000000)
   return unavailable('INVALID_OR_FUTURE_SAMPLE');
  last=t;
 }
 const ref=evaluateProspective({quote,spot,now});
 if(!ref.inputSha256||!ref.sampleWindowSha256||!Array.isArray(ref.sampleWindow)||
  ref.indexSourceType!=='SINGLE_EXCHANGE_PROXY')return unavailable(ref.reason||'REFERENCE_NOT_READY');
 const tail=ref.sampleWindow,first=tail[0],latest=tail.at(-1);
 if(Date.parse(latest.time)!==st)return unavailable('LATEST_SAMPLE_TIME_MISMATCH');
 const changes=[],seconds=[];
 for(let i=1;i<tail.length;i++){
  changes.push(Math.log(tail[i].price/tail[i-1].price)*10000);
  seconds.push((Date.parse(tail[i].time)-Date.parse(tail[i-1].time))/1000);
 }
 const span=seconds.reduce((a,b)=>a+b,0),net=changes.reduce((a,b)=>a+b,0);
 const path=changes.reduce((a,b)=>a+Math.abs(b),0);
 const efficiency=path>0?Math.min(1,Math.abs(net)/path):0;
 const vol=(rs,ts)=>Math.sqrt(60*rs.reduce((a,b)=>a+b*b,0)/ts.reduce((a,b)=>a+b,0));
 const split=Math.floor(changes.length/2);
 const recentVol=vol(changes.slice(split),seconds.slice(split));
 const earlierVol=vol(changes.slice(0,split),seconds.slice(0,split));
 const overallVol=vol(changes,seconds);
 const expansion=recentVol>=CONFIG.minimumRecentVolatilityBps60&&recentVol>=CONFIG.volatilityExpansionRatio*earlierVol;
 const regime=overallVol>=CONFIG.highVolatilityBps60?'HIGH_VOLATILITY':
  efficiency>=CONFIG.trendEfficiency?'TREND':efficiency<=CONFIG.rangeEfficiency?'RANGE':'MIXED';
 const gap=Math.log(latest.price/quote.targetPrice)*10000;
 const barrier=Math.max(CONFIG.minimumBarrierBps,ref.barrierBps);
 const projectedDrift=clamp(net/span*(ref.leadMs/1000),CONFIG.driftCapBps);
 const meanLog=tail.reduce((a,b)=>a+Math.log(b.price),0)/tail.length;
 const pull=clamp((meanLog-Math.log(latest.price))*10000*CONFIG.meanReversionFraction,CONFIG.driftCapBps);
 const sides={
  SETTLEMENT_REFERENCE:ref.side||'WAIT',
  MOMENTUM_V1:regime==='TREND'?sideFor(gap+projectedDrift,barrier):'WAIT',
  REVERSION_V1:regime==='RANGE'?sideFor(gap+pull,barrier):'WAIT',
  VOLATILITY_V1:expansion&&regime==='TREND'?sideFor(gap+projectedDrift,barrier*1.25):'WAIT'
 };
 // Consensus is a heuristic, not independent statistical confirmation.
 const votes=Object.values(sides).filter(x=>x!=='WAIT');
 sides.ENSEMBLE_V1=votes.length>=2&&votes.every(x=>x===votes[0])?votes[0]:'WAIT';
 const at=new Date(now).toISOString();
 const configSha256=digest({version:VERSION,config:CONFIG,referenceParams:ref.modelParams,reference:ref.model});
 const inputSha256=digest({version:VERSION,configSha256,marketId:ref.marketId,at,endTime:ref.endTime,
  quoteAt:ref.quoteFetchedAt,target:ref.targetPrice,source:spot.source,sampleWindowSha256:ref.sampleWindowSha256});
 const calls=Object.fromEntries(names.map(model=>[model,{side:sides[model],frozenAt:at,
  forecastSha256:digest({model,inputSha256,side:sides[model]})}]));
 return {version:VERSION,status:'EXPERIMENTAL_CHECKPOINT',marketId:ref.marketId,at,endTime:ref.endTime,
  quoteAt:ref.quoteFetchedAt,source:spot.source,inputSha256,configSha256,regime,
  features:{efficiency,volatilityBps60:overallVol,volatilityExpansion:expansion,netChangeBps:net,spanSeconds:span},
  calls,missingModels:['MICROSTRUCTURE_V1'],calibratedProbability:null,expectedValue:null,
  independentlyWitnessed:false,realOrdersEnabled:false,automaticPromotion:false,
  caveat:'Fixed public-proxy hypotheses only; not durable frozen evidence, no validated edge or official settlement index.'};
}
module.exports={evaluateCandidates,VERSION,CONFIG};
