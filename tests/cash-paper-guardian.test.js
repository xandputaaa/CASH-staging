'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {assessPaperEntry}=require('../cash-paper-guardian');
const now=Date.parse('2026-12-01T12:00:00Z');
const iso=t=>new Date(t).toISOString();
const input=(extra={})=>({balance:100,entries:[],stake:5,marketId:'KXBTC15M-TEST-000002',venue:'Kalshi',now,...extra});
const entry=(extra={})=>({id:1,venue:'Kalshi',marketId:'KXBTC15M-TEST-000001',side:'YES',stake:2,price:.5,units:4,placedAt:iso(now-600000),endTime:iso(now-300000),status:'PENDING',net:null,payout:null,settledAt:null,...extra});
const loss=extra=>entry({status:'LOST',net:-2,payout:0,settledAt:iso(now-200000),...extra});
test('existing cash and stake are read without mutation; never authorizes real orders',()=>{
 const state=input(),before=JSON.stringify(state);
 const out=assessPaperEntry(state);
 assert.equal(out.allowed,true);
 assert.equal(out.metrics.projectedExposurePct,5);
 assert.equal(out.realOrdersEnabled,false);
 assert.equal(JSON.stringify(state),before);
});
test('daily drawdown threshold latches through subsequent same-day recovery',()=>{
 const e=loss();
 const win=entry({id:2,marketId:'KXBTC15M-TEST-000003',status:'WON',payout:4,net:2,settledAt:iso(now-100000)});
 const out=assessPaperEntry(input({entries:[win,e]}));
 assert.equal(out.metrics.realizedEquity,100);
 assert.equal(out.metrics.dailyDrawdownPct,2);
 assert.ok(out.reasons.includes('DAILY_DRAWDOWN_HALT'));
});
test('new UTC day resets daily calculation but preserves historical max drawdown',()=>{
 const e=loss({stake:10,units:20,net:-10,placedAt:iso(now-90000000),endTime:iso(now-89000000),settledAt:iso(now-88000000)});
 const out=assessPaperEntry(input({balance:90,entries:[e],stake:2}));
 assert.equal(out.metrics.dailyDrawdownPct,0);
 assert.ok(out.reasons.includes('HISTORICAL_DRAWDOWN_HALT'));
});
test('pending stakes consume cash and aggregate exposure, including other venue',()=>{
 const e=entry({venue:'Polymarket'});
 const out=assessPaperEntry(input({balance:98,entries:[e]}));
 assert.equal(out.metrics.pendingStake,2);
 assert.ok(out.reasons.includes('PAPER_EXPOSURE_LIMIT'));
});
test('same market opposite-side entry is blocked while pending',()=>{
 const e=entry({marketId:input().marketId});
 const out=assessPaperEntry(input({balance:98,entries:[e],stake:2}));
 assert.ok(out.reasons.includes('SAME_CONTRACT_ALREADY_PENDING'));
});
test('bad balances, duplicate IDs, invalid payout and future settlements fail closed',()=>{
 for(const state of [input({balance:99}),input({balance:96,entries:[entry(),entry()]}),input({balance:98,entries:[loss({payout:1})]}),input({balance:98,entries:[loss({settledAt:iso(now+1000)})]})]){
  const out=assessPaperEntry(state);
  assert.equal(out.allowed,false);assert.equal(out.realOrdersEnabled,false);
 }
});
test('invalid policy fails closed and custom paper thresholds work',()=>{
 assert.equal(assessPaperEntry(input({policy:{dailyDrawdownPct:NaN,maxDrawdownPct:8,maxExposurePct:5}})).allowed,false);
 assert.equal(assessPaperEntry(input({stake:10,policy:{dailyDrawdownPct:2,maxDrawdownPct:8,maxExposurePct:10}})).allowed,true);
});
