'use strict';
// Separate, simulated whole-contract wallet. Does not read or change legacy
// CASH cash state. All money uses integer 0.0001 USD units. No orders.
const {openIsolatedStore}=require('./cash-isolated-event-store');
const {previewPaperCost}=require('./cash-paper-cost-preview');
const {validOutcome}=require('./cash-arena-journal');
const INITIAL=1000000; // $100 illustrative paper account
const POLICY=Object.freeze({dailyDrawdownBps:200,maxDrawdownBps:800,maxExposureBps:500});
const time=x=>typeof x==='string'?Date.parse(x):NaN;
const units=x=>Math.round(x*10000);
const day=t=>new Date(t).toISOString().slice(0,10);
const ID=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function initial(){return {cash:INITIAL,reserved:0,realized:INITIAL,peak:INITIAL,dayPeak:INITIAL,day:null,dailyHalt:false,historicalHalt:false,voidHalt:false,last:-Infinity,records:new Map()}}
function advance(s,now){
 if(!Number.isFinite(now)||now<s.last)throw Error('Paper wallet clock regressed');
 const d=day(now);if(d!==s.day){s.day=d;s.dayPeak=s.realized;s.dailyHalt=false}
 s.last=now;
}
function reasons(s,id,cost){
 const why=[];
 if(s.dailyHalt)why.push('DAILY_DRAWDOWN_HALT');
 if(s.historicalHalt)why.push('HISTORICAL_DRAWDOWN_HALT');
 if(s.voidHalt)why.push('VOID_FEE_REVIEW_REQUIRED');
 if(s.records.has(id))why.push('DUPLICATE_MARKET');
 if(cost>s.cash)why.push('INSUFFICIENT_PAPER_CASH');
 if(s.realized<=0||(s.reserved+cost)*10000>s.realized*POLICY.maxExposureBps)why.push('PAPER_EXPOSURE_LIMIT');
 return why;
}
function normalizeQuote(q){
 return Object.fromEntries(['venue','marketId','status','fetchedAt','endTime','refreshFailed','contractRuleStatus','strikeType','tieGoesToYes','targetPrice','targetSource','yesAsk','noAsk'].map(k=>[k,q?.[k]??null]));
}
function normalizeFees(f){
 return Object.fromEntries(['state','source','ticker','feeType','feeMultiplier','refreshedAt'].map(k=>[k,f?.[k]??null]));
}
function calculate(s,p,at){
 if(!exact(p,['type','quote','fees','side','stake'])||![2,5,10].includes(p.stake)||
  !Number.isFinite(p.quote?.targetPrice)||p.quote.targetPrice<=1000||p.quote.targetSource!=='KALSHI_FLOOR_STRIKE')
  throw Error('Invalid paper reserve request');
 const preview=previewPaperCost({quote:p.quote,fees:p.fees,side:p.side,stake:p.stake,balance:s.cash/10000,now:at}).preview;
 if(!preview||!ID.test(preview.marketId))throw Error('Fee-inclusive preview unavailable');
 const cost=units(preview.totalReserved),why=reasons(s,preview.marketId,cost);
 if(!Number.isSafeInteger(cost)||cost<=0||why.length)throw Error('Paper Guardian: '+(why.join(', ')||'INVALID_COST'));
 return {marketId:preview.marketId,side:p.side,endTime:preview.endTime,targetPrice:p.quote.targetPrice,contracts:preview.contracts,
  fee:units(preview.estimatedFee),cost,ask:preview.observedAsk,placedAt:new Date(at).toISOString(),status:'PENDING',payout:null};
}
function replayWallet(events){
 const s=initial();
 for(const e of events){
  const at=time(e.recordedAt),p=e.payload;advance(s,at);
  if(p?.type==='RESERVE'){
   const entry=calculate(s,p,at);s.records.set(entry.marketId,entry);s.cash-=entry.cost;s.reserved+=entry.cost;
  }else if(p?.type==='SETTLE'){
   if(!exact(p,['type','outcome']))throw Error('Invalid paper settlement fields');
   const o=p.outcome,r=s.records.get(o?.marketId);
   if(!r||r.status!=='PENDING'||!validOutcome(r,o,at))throw Error('Invalid or repeated paper settlement');
   // Void fees are unverified. Preserve the reserve, record the evidence,
   // and permanently block new reservations until a separately reviewed policy.
   if(o.winner==='VOID'){r.status='VOID_REVIEW';s.voidHalt=true;continue}
   r.payout=o.winner===r.side?r.contracts*10000:0;
   r.status=o.winner===r.side?'WON':'LOST';s.reserved-=r.cost;s.cash+=r.payout;
   s.realized+=r.payout-r.cost;
   s.peak=Math.max(s.peak,s.realized);s.dayPeak=Math.max(s.dayPeak,s.realized);
   if((s.dayPeak-s.realized)*10000>=s.dayPeak*POLICY.dailyDrawdownBps)s.dailyHalt=true;
   if((s.peak-s.realized)*10000>=s.peak*POLICY.maxDrawdownBps)s.historicalHalt=true;
  }else throw Error('Unknown paper wallet event');
  if(![s.cash,s.reserved,s.realized].every(x=>Number.isSafeInteger(x)&&x>=0)||s.cash+s.reserved!==s.realized)
   throw Error('Paper wallet accounting mismatch');
 }
 return s;
}
function summarize(s,now){
 advance(s,now);
 return {mode:'ISOLATED_NET_PAPER_SIMULATION',balanceUsd:s.cash/10000,reservedUsd:s.reserved/10000,realizedEquityUsd:s.realized/10000,
  dailyHalt:s.dailyHalt,historicalHalt:s.historicalHalt,voidHalt:s.voidHalt,dayUtc:s.day,
  policy:POLICY,records:[...s.records.values()].map(x=>({...x,costUsd:x.cost/10000,feeUsd:x.fee/10000})),
  legacyWalletModified:false,realOrdersEnabled:false,executionVerified:false,slippageIncluded:false};
}
function openNetPaperWallet(directory,{clock=()=>Date.now()}={}){
 const store=openIsolatedStore({directory,filename:'cash-paper-net-v1.jsonl',validate:replayWallet,clock});
 return {
  snapshot(){return summarize(store.read(),clock())},
  reserve({quote,fees,side,stake}){
   const next=store.append((state,now)=>{advance(state,now);const p={type:'RESERVE',quote:normalizeQuote(quote),fees:normalizeFees(fees),side,stake};calculate(state,p,now);return p});
   return summarize(next,clock());
  },
  settle(outcome){
   const next=store.append(()=>({type:'SETTLE',outcome:structuredClone(outcome)}));
   return summarize(next,clock());
  }
 };
}
module.exports={openNetPaperWallet,replayWallet,POLICY};
