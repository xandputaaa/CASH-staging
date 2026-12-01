'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHypothesisLedger,fingerprint}=require('../cash-hypothesis-ledger');
const H=x=>fingerprint(x);
const clock=()=>Date.parse('2026-12-01T00:00:00Z');
const make=(n=0,extra={})=>({strategy:{family:'momentum',threshold:n},datasetSha256:H('data'),protocolSha256:H('protocol'),partitionSha256:H('development'),stage:'DEVELOPMENT',parentId:null,...extra});
const reject=(ledger,id)=>ledger.result({id,status:'REJECTED',reason:'Synthetic test failure',evidenceSha256:H('test evidence')});
test('canonical strategy identity rejects duplicate research regardless of key order',()=>{
 const ledger=createHypothesisLedger({clock});
 const first=ledger.register(make()).payload.id;
 assert.throws(()=>ledger.register(make(0,{strategy:{threshold:0,family:'momentum'}})),/Duplicate/);
 assert.equal(ledger.snapshot().hypotheses,1);
 reject(ledger,first);
 assert.throws(()=>ledger.register(make()),/Duplicate/);
 assert.equal(ledger.get(first).status,'REJECTED');
});
test('preserves results and bounded revision ancestry without promotion',()=>{
 const ledger=createHypothesisLedger({clock});
 let parentId=ledger.register(make()).payload.id;
 for(let n=1;n<=3;n++){
  reject(ledger,parentId);
  const prior=parentId;
  parentId=ledger.register(make(n,{parentId})).payload.id;
  assert.equal(ledger.get(parentId).revision,n);
  assert.equal(ledger.get(prior).childId,parentId);
  assert.throws(()=>ledger.register(make(n+100,{parentId:prior})),/Parent already/);
 }
 reject(ledger,parentId);
 assert.throws(()=>ledger.register(make(4,{parentId})),/Revision not permitted/);
 assert.equal(ledger.snapshot().automaticPromotion,false);
 assert.equal(ledger.snapshot().realOrdersEnabled,false);
});
test('replay detects tampering and caller mutations do not affect original records',()=>{
 const ledger=createHypothesisLedger({clock}),plan=make();
 const event=ledger.register(plan),id=event.payload.id;
 plan.strategy.threshold=99;event.payload.plan.strategy.threshold=88;
 reject(ledger,id);
 const original=ledger.export(),restored=createHypothesisLedger({events:original,clock});
 assert.deepEqual(restored.snapshot(),ledger.snapshot());
 assert.equal(restored.get(id).plan.strategy.threshold,0);
 original[0].payload.plan.strategy.threshold=77;
 assert.throws(()=>createHypothesisLedger({events:original,clock}),/integrity mismatch/);
 assert.equal(ledger.get(id).plan.strategy.threshold,0);
});
test('exact holdout partition is reserved once and cannot be used for development',()=>{
 const ledger=createHypothesisLedger({clock});
 const partitionSha256=H('holdout');
 const id=ledger.register(make(0,{stage:'HOLDOUT',partitionSha256})).payload.id;
 reject(ledger,id);
 assert.throws(()=>ledger.register(make(1,{stage:'HOLDOUT',partitionSha256})),/already reserved/);
 assert.throws(()=>ledger.register(make(1,{partitionSha256})),/cannot be reused/);
 assert.throws(()=>ledger.register(make(1,{parentId:id})),/Revision not permitted/);
 ledger.register(make(2));
 assert.throws(()=>ledger.register(make(3,{stage:'HOLDOUT'})),/Partition already used/);
});
test('invalid input or duplicate outcome does not advance ledger',()=>{
 const ledger=createHypothesisLedger({clock});
 assert.throws(()=>ledger.register(make(0,{strategy:{threshold:NaN}})),/plain JSON/);
 const id=ledger.register(make()).payload.id;reject(ledger,id);
 const before=ledger.snapshot();
 assert.throws(()=>reject(ledger,id),/Invalid or duplicate/);
 assert.deepEqual(ledger.snapshot(),before);
 assert.equal(before.durable,false);
});
