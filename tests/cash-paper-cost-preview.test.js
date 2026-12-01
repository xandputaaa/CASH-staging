'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {previewPaperCost,requestPaperCost}=require('../cash-paper-cost-preview');
const {takerPreview}=require('../kalshi-fees');
const now=Date.parse('2026-12-01T12:00:00Z'),iso=t=>new Date(t).toISOString();
const input=()=>({now,stake:5,balance:100,side:'YES',quote:{venue:'Kalshi',marketId:'KXBTC15M-TEST-000001',status:'live',fetchedAt:iso(now-1000),endTime:iso(now+120000),contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',strikeType:'greater_or_equal',tieGoesToYes:true,yesAsk:.55,noAsk:.46},fees:{state:'SERIES_METADATA_LIVE',source:'KALSHI_PUBLIC_SERIES_API',ticker:'KXBTC15M',feeType:'quadratic',feeMultiplier:1,refreshedAt:iso(now-1000)}});
test('whole contracts plus estimated fee stay inside both cash and stake limits',()=>{
 for(const balance of [100,5,2.5]){
  const i=input();i.balance=balance;
  const p=previewPaperCost(i).preview;
  assert.ok(Number.isInteger(p.contracts)&&p.contracts>0);
  assert.ok(p.totalReserved<=Math.min(i.stake,balance));
  assert.ok(takerPreview(.55,1,p.contracts+1).hypotheticalCost>Math.min(i.stake,balance));
  assert.equal(p.ifWonNet,Math.round((p.contracts-p.totalReserved)*10000)/10000);
  assert.equal(p.ifLostNet,-p.totalReserved);
  assert.equal(p.ifVoidNet,null);
 }
});
test('fee can reduce affordable contract count compared with fee-free sizing',()=>{
 const i=input();i.stake=5.5;
 const out=previewPaperCost(i);
 assert.equal(out.preview.contracts,9);
 assert.equal(out.realOrdersEnabled,false);
 assert.equal(out.preview.executionVerified,false);
 assert.equal(out.preview.slippageIncluded,false);
});
test('unknown or stale fee and market inputs fail closed',()=>{
 for(const mutate of [i=>i.fees.refreshedAt=iso(now-300001),i=>i.fees.refreshedAt=iso(now+1),i=>i.fees.source='unknown',i=>i.quote.fetchedAt=iso(now-12001),i=>i.quote.endTime=iso(now+59999),i=>i.quote.tieGoesToYes=false,i=>i.quote.yesAsk=1]){
  const i=input();mutate(i);
  const out=previewPaperCost(i);assert.equal(out.status,'UNAVAILABLE');assert.equal(out.preview,null);assert.equal(out.realOrdersEnabled,false);
 }
});
test('insufficient budget never invents a fractional contract',()=>{
 const i=input();i.balance=.55;
 assert.equal(previewPaperCost(i).reason,'INSUFFICIENT_PAPER_BUDGET');
});
test('preview leaves existing cash state and input objects unchanged',()=>{
 const i=input(),before=JSON.stringify(i);
 previewPaperCost(i);assert.equal(JSON.stringify(i),before);
});

const requestUrl='/api/paper-cost-preview?marketId=KXBTC15M-TEST-000001&side=YES&stake=5&paperBalance=95.25';
function requestInputs(url=requestUrl){
 const i=input();return {url,quoteFeed:async()=>i.quote,feeFeed:async()=>i.fees,clock:()=>now};
}
test('read-only request exposes a whole-contract fee preview for the requested contract',async()=>{
 const out=await requestPaperCost(requestInputs());
 assert.equal(out.status,200);assert.equal(out.body.status,'ILLUSTRATIVE_COSTS');
 assert.equal(out.body.preview.marketId,input().quote.marketId);
 assert.equal(out.body.preview.balanceAtPreview,95.25);
 assert.equal(out.body.preview.balanceSource,'HYPOTHETICAL_CLIENT_INPUT');
 assert.equal(out.body.realOrdersEnabled,false);
});
test('malformed or duplicate query fields fail before any feed call',async()=>{
 for(const url of [requestUrl+'&stake=5',requestUrl+'&extra=1',requestUrl.replace('stake=5','stake=1'),requestUrl.replace('95.25','Infinity'),requestUrl.replace('95.25','1e2'),requestUrl.replace('95.25','10001'),requestUrl.replace('YES','BUY'),'/api/paper-cost-preview']){
  let called=0;
  const opts=requestInputs(url);opts.quoteFeed=opts.feeFeed=async()=>{called++;throw Error('Unexpected feed')};
  const out=await requestPaperCost(opts);
  assert.equal(out.status,400);assert.equal(out.body.preview,null);assert.equal(called,0);
 }
});
test('market rollover fails instead of substituting a different contract',async()=>{
 const opts=requestInputs();opts.quoteFeed=async()=>({...input().quote,marketId:'KXBTC15M-TEST-000002'});
 const out=await requestPaperCost(opts);assert.equal(out.status,409);assert.equal(out.body.reason,'CONTRACT_CHANGED');assert.equal(out.body.preview,null);
});
test('feed failure or stale fee returns no cost preview',async()=>{
 const opts=requestInputs();opts.feeFeed=async()=>{throw Error('offline')};
 const out=await requestPaperCost(opts);assert.equal(out.status,503);assert.equal(out.body.preview,null);
 opts.feeFeed=async()=>({...input().fees,refreshedAt:iso(now-300001)});
 const stale=await requestPaperCost(opts);assert.equal(stale.status,200);assert.equal(stale.body.reason,'FEE_METADATA_UNVERIFIED');
});
