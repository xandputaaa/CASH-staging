'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildLiveIntelligence}=require('../live-intelligence');
const now=Date.parse('2026-12-01T12:00:00Z');
const sample=()=>({name:'CASH_COGNITIVE_CORE_V1',generatedAt:new Date(now).toISOString(),tradingAllowed:false,automaticOrdersEnabled:false,inputs:{feeds:{Spot:'LIVE',Kalshi:'LIVE'},collection:'COLLECTING',monitor:'ACTIVE',auditCapacity:'AVAILABLE',evaluationRecords:23}});
const byName=(out,name)=>out.modules.find(x=>x.name===name);
test('healthy observations never imply a qualified prediction',()=>{
 const out=buildLiveIntelligence(sample(),now);
 assert.equal(out.modules.length,7);
 assert.equal(out.signal,'WAIT');assert.equal(out.realOrdersEnabled,false);
 assert.equal(byName(out,'Filter').state,'OBSERVING');
 assert.equal(byName(out,'Analyst').state,'UNVALIDATED');
 assert.match(byName(out,'Analyst').detail,/23/);
 assert.equal(byName(out,'Guardian').state,'BLOCKED');
});
test('stale, future-dated, missing and wrong-version reports fail closed',()=>{
 for(const report of [null,{...sample(),generatedAt:new Date(now-31000).toISOString()},{...sample(),generatedAt:new Date(now+3000).toISOString()},{...sample(),name:'OTHER'},{...sample(),tradingAllowed:true}]){
  const out=buildLiveIntelligence(report,now);
  assert.equal(out.sourceAt,null);assert.equal(byName(out,'Scout').state,'UNKNOWN');
  assert.equal(byName(out,'Filter').state,'UNKNOWN');assert.equal(out.signal,'WAIT');
 }
});
test('partial feeds and blocked audit capacity are exposed, not hidden',()=>{
 const report=sample();report.inputs.feeds.Kalshi='PARTIAL';report.inputs.auditCapacity='CAPTURE_BLOCKED';
 const out=buildLiveIntelligence(report,now);
 assert.equal(byName(out,'Scout').state,'PARTIAL');assert.equal(byName(out,'Filter').state,'BLOCKED');
 assert.equal(byName(out,'Logger').state,'CAPTURE_BLOCKED');assert.equal(out.signal,'WAIT');
});
test('unknown enum and invalid count cannot produce fabricated evidence',()=>{
 const report=sample();report.inputs.feeds.Kalshi='FAKE';report.inputs.evaluationRecords='500';
 const out=buildLiveIntelligence(report,now);
 assert.equal(byName(out,'Scout').state,'UNKNOWN');
 assert.match(byName(out,'Analyst').detail,/unavailable/);
});

test('healthy feeds cannot hide blocked or unknown capture capacity',()=>{
 for(const capacity of ['CAPTURE_BLOCKED','UNKNOWN',undefined]){
  const report=sample();report.inputs.auditCapacity=capacity;
  const out=buildLiveIntelligence(report,now);
  assert.equal(byName(out,'Filter').state,'BLOCKED');
  assert.match(byName(out,'Filter').detail,/audit capacity:/);
  assert.equal(out.signal,'WAIT');assert.equal(out.realOrdersEnabled,false);
 }
 const report=sample();report.inputs.auditCapacity='NEAR_LIMIT';
 const out=buildLiveIntelligence(report,now);
 assert.equal(byName(out,'Filter').state,'OBSERVING');
 assert.equal(byName(out,'Logger').state,'NEAR_LIMIT');
});
