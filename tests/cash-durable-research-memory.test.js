'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {openResearchMemory}=require('../cash-durable-research-memory');
const {runDevelopment}=require('../cash-research-workflow');
const base=Date.parse('2026-12-01T00:00:00Z'),iso=t=>new Date(t).toISOString(),hash='a'.repeat(64);
function dataset(day,regime='ANY'){
 const start=base+day*86400000;
 const rows=Array.from({length:64},(_,i)=>{
  const at=start+i*900000+600000,end=start+(i+1)*900000;
  return {marketId:'KXBTC15M-MEM-'+day+'-'+String(i).padStart(6,'0'),at:iso(at),endTime:iso(end),quoteAt:iso(at-1000),feeAt:iso(at-1000),inputSha256:hash,yesAsk:.55,noAsk:.46,feeMultiplier:1,regime:i%2?'TREND':'RANGE',
   calls:{MOMENTUM_V1:{side:'NO',frozenAt:iso(at),forecastSha256:hash}},winner:'YES',settledAt:iso(end+1000),outcomeSha256:hash};
 });
 return {rows,rule:{model:'MOMENTUM_V1',regime},windowStart:iso(start),windowEnd:iso(start+86400000),asOf:iso(start+86400000)};
}
function setup(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cash-memory-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const clock=()=>base+4*86400000;
 return {directory,open:()=>openResearchMemory(directory,{clock})};
}
test('development results survive restart and exact repeated experiment is refused',t=>{
 const s=setup(t),a=s.open(),out=a.evaluate(dataset(0));
 assert.equal(out.record.status,'REJECTED');assert.equal(out.durable,true);
 assert.equal(s.open().get(out.id).record.status,'REJECTED');
 assert.throws(()=>s.open().evaluate(dataset(0)),/Duplicate research identity/);
 assert.equal(s.open().snapshot().reports,1);
 assert.equal(s.open().export().events.length,2);
});
test('Critic revision requires matching suggestion and fresh nonoverlapping window',t=>{
 const s=setup(t),a=s.open(),parent=a.evaluate(dataset(0));
 assert.throws(()=>a.evaluate(dataset(0,'TREND'),{parentId:parent.id}),/fresh subsequent/);
 assert.throws(()=>a.evaluate(dataset(1,'RANGE'),{parentId:parent.id}),/review suggestion/);
 const child=a.evaluate(dataset(1,'TREND'),{parentId:parent.id});
 assert.equal(child.record.revision,1);assert.equal(s.open().get(parent.id).record.childId,child.id);
 assert.throws(()=>a.evaluate(dataset(2,'TREND'),{parentId:parent.id}),/already has a revision/);
});
test('workflow requires bounded explicit window and persists replayed development rows',async t=>{
 const s=setup(t),d=dataset(0),source={readWindow:async()=>({records:new Map(d.rows.map(r=>[r.marketId,{forecast:r,outcome:{winner:r.winner,checkedAt:r.settledAt,evidenceSha256:r.outcomeSha256}}]))})};
 const result=await runDevelopment({source,memory:s.open(),rule:d.rule,windowStart:d.windowStart,windowEnd:d.windowEnd,asOf:d.asOf});
 assert.equal(result.report.base.commonCohort,64);assert.equal(result.realOrdersEnabled,false);
 await assert.rejects(runDevelopment({source,memory:s.open(),rule:d.rule,windowStart:d.windowStart,windowEnd:iso(base+2*86400000),asOf:iso(base+3*86400000)}),/24 hours/);
});
