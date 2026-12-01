'use strict';
// Isolated Kalshi whole-contract PAPER economics. Reuses the existing
// series-level fee preview; never adjusts legacy fractional gross ledgers.
// Quotes are not fills. Event fee overrides, depth and exact fees unverified.
const {takerPreview}=require('./kalshi-fees');
const MARKET=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const money=n=>finite(n)&&n>=0&&n<=10000;
const round=n=>Math.round(n*10000)/10000;
function previewPaperCost({quote,fees,side,stake,balance,now=Date.now()}={}){
 const fail=reason=>({mode:'PAPER_ONLY',status:'UNAVAILABLE',reason,realOrdersEnabled:false,preview:null});
 if(!finite(now)||!money(stake)||stake<=0||!money(balance)||!['YES','NO'].includes(side))return fail('INVALID_INPUT');
 const fetched=Date.parse(quote?.fetchedAt),expiry=Date.parse(quote?.endTime),feeAt=Date.parse(fees?.refreshedAt);
 if(quote?.venue!=='Kalshi'||!MARKET.test(quote.marketId||'')||quote.status!=='live'||quote.refreshFailed||
  !finite(fetched)||fetched>now||now-fetched>12000||!finite(expiry)||expiry-now<60000||expiry-now>900000||
  quote.contractRuleStatus!=='BRTI_60S_RULE_TEXT_PRESENT'||quote.strikeType!=='greater_or_equal'||quote.tieGoesToYes!==true)
  return fail('MARKET_OR_RULE_UNVERIFIED');
 if(fees?.state!=='SERIES_METADATA_LIVE'||fees.source!=='KALSHI_PUBLIC_SERIES_API'||fees.ticker!=='KXBTC15M'||
  !['quadratic','quadratic_with_maker_fees'].includes(fees.feeType)||!finite(feeAt)||feeAt>now||now-feeAt>300000||
  !finite(fees.feeMultiplier)||fees.feeMultiplier<0||fees.feeMultiplier>5)return fail('FEE_METADATA_UNVERIFIED');
 const ask=side==='YES'?quote.yesAsk:quote.noAsk;
 if(!finite(ask)||ask<=0||ask>=1)return fail('ASK_UNAVAILABLE');
 // Round the available budget DOWN, never the hypothetical cost down.
 const cap=Math.floor(Math.min(stake,balance)*10000)/10000;
 let low=1,high=10000,best=null;
 while(low<=high){
  const n=Math.floor((low+high)/2),p=takerPreview(ask,fees.feeMultiplier,n);
  if(!p)return fail('FEE_PREVIEW_UNAVAILABLE');
  if(p.hypotheticalCost<=cap){best=p;low=n+1}else high=n-1;
 }
 if(!best)return fail('INSUFFICIENT_PAPER_BUDGET');
 const cost=best.hypotheticalCost;
 return {mode:'PAPER_ONLY',status:'ILLUSTRATIVE_COSTS',realOrdersEnabled:false,preview:{
  marketId:quote.marketId,side,observedAt:quote.fetchedAt,endTime:quote.endTime,
  feeMetadataAt:fees.refreshedAt,feeMultiplier:fees.feeMultiplier,feeType:fees.feeType,
  stakeBudget:stake,balanceAtPreview:balance,observedAsk:ask,contracts:best.contracts,
  estimatedFee:best.fee,totalReserved:cost,unusedBudget:round(cap-cost),
  ifWonNet:round(best.contracts-cost),ifLostNet:round(-cost),
  ifVoidNet:null,estimatedBreakEven:cost/best.contracts,
  executionVerified:false,slippageIncluded:false,eventOverridesVerified:false,
  note:'Series fee illustration; no quote depth or fill confirmed. Void fee treatment unknown.'
 }};
}
// Read-only request adapter. The balance is explicitly a hypothetical
// client-supplied amount, not an authenticated account balance.
async function requestPaperCost({url,quoteFeed,feeFeed,clock=()=>Date.now()}={}){
 const unavailable=(status,reason)=>({status,body:{mode:'PAPER_ONLY',status:'UNAVAILABLE',reason,realOrdersEnabled:false,preview:null}});
 if(typeof url!=='string'||url.length>512)return unavailable(400,'INVALID_PREVIEW_REQUEST');
 let params;
 try{const parsed=new URL(url,'http://localhost');if(parsed.pathname!=='/api/paper-cost-preview')return unavailable(400,'INVALID_PREVIEW_REQUEST');params=parsed.searchParams}
 catch{return unavailable(400,'INVALID_PREVIEW_REQUEST')}
 const names=['marketId','side','stake','paperBalance'];
 if([...params.keys()].length!==names.length||!names.every(k=>params.getAll(k).length===1))return unavailable(400,'INVALID_PREVIEW_REQUEST');
 const marketId=params.get('marketId'),side=params.get('side'),stake=params.get('stake'),raw=params.get('paperBalance');
 if(!MARKET.test(marketId||'')||!['YES','NO'].includes(side)||!['2','5','10'].includes(stake)||
 !/^(?:0|[1-9][0-9]{0,4})(?:\\.[0-9]{1,4})?$/.test(raw||'')||Number(raw)>10000)return unavailable(400,'INVALID_PREVIEW_REQUEST');
 try{
  const [quote,fees]=await Promise.all([quoteFeed(),feeFeed()]);
  // Never roll a request over to the next contract while fetching.
  if(quote?.marketId!==marketId)return unavailable(409,'CONTRACT_CHANGED');
  const body=previewPaperCost({quote,fees,side,stake:Number(stake),balance:Number(raw),now:clock()});
  if(body.preview)body.preview.balanceSource='HYPOTHETICAL_CLIENT_INPUT';
  return {status:200,body};
 }catch{return unavailable(503,'SOURCE_UNAVAILABLE')}
}
module.exports={previewPaperCost,requestPaperCost};
