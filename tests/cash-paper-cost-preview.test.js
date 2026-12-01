'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {previewPaperCost}=require('../cash-paper-cost-preview');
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
