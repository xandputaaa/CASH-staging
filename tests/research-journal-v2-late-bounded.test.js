'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {validateLateEvent,validateLateSnapshot,createLateBoundedJournal}=require('../research-journal-v2-late-bounded');
const {verifyLateCheckpointSemantics}=require('../late-checkpoint-store');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const iso=x=>new Date(x).toISOString(),now=Date.parse('2026-11-17T16:00:00Z');
const stream='btc15:late:test';
function forecast(i,previousHash='GENESIS',overrides={}){
 const body={sequence:i,recordedAt:iso(now),type:'FORECAST',previousHash,payload:{
 marketId:'KXBTC15M-TEST-'+String(i).padStart(6,'0'),model:'KXBTC15M_LATE_CHECKPOINT_SHADOW_V1',
 sourceType:'SINGLE_EXCHANGE_PROXY',indexSourceType:'SINGLE_EXCHANGE_PROXY',
 at:iso(now),endTime:iso(now+180000),leadMs:180000,side:'YES',
 officialStrikeAtFreeze:85000,strikeTypeAtFreeze:'greater_or_equal',
 inputCommitment:'a'.repeat(64),sampleCommitment:'b'.repeat(64),
 validation:'UNVALIDATED_LATE_CHECKPOINT',realMoneyAuthorized:false,calibratedProbability:null,expectedValue:null,...overrides}};
 return {...body,hash:sha(body)};
}
function outcome(f,i=f.sequence+1,previousHash=f.hash,overrides={}){
 const body={sequence:i,recordedAt:iso(now+240000),type:'OUTCOME',previousHash,payload:{
 marketId:f.payload.marketId,winner:'VOID',checkedAt:iso(now+240000),
 firstObservedAt:iso(now+210000),confirmationCount:2,evidenceSha256:'c'.repeat(64),
 numericRuleStatus:'VOID',...overrides}};
 return {...body,hash:sha(body)};
}
function row(e){return {sequence:e.sequence,event_type:e.type,market_id:e.payload.marketId,event_hash:e.hash,previous_hash:e.previousHash,original_event:JSON.stringify(e)}}
function client(events){
 const calls=[],rows=events.map(row);
 return {calls,async query(sql,args){
 calls.push(sql);
 if(sql.startsWith('BEGIN')||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[]};
 if(sql.includes('market_id=$2'))return {rows:rows.filter(r=>r.market_id===args[1]&&r.event_type==='FORECAST'&&r.sequence<args[2])};
 if(sql.includes('sequence>$2'))return {rows:rows.filter(r=>r.sequence>args[1]).slice(0,args[2])};
 throw Error('Unexpected query: '+sql);
 }};
}
test('late bounded replay shares legacy semantics and preserves the original chain',async()=>{
 const f=forecast(1),o=outcome(f),events=[f,o],db=client(events);
 const legacy=verifyLateCheckpointSemantics(events);
 assert.equal(legacy.headHash,o.hash);
 const store=await createLateBoundedJournal({client:db,stream,pageSize:1});
 assert.deepEqual(store.head,{sequence:2,headHash:o.hash,forecastCount:1,outcomeCount:1});
 assert.equal(db.calls.at(-1),'COMMIT');
 assert.equal(validateLateEvent(o,[row(f)]),true);
});
test('bounded recovery exceeds legacy capacity without retaining whole history',async()=>{
 let prev='GENESIS';const events=Array.from({length:641},(_,i)=>{
 const e=forecast(i+1,prev);prev=e.hash;return e;
 });
 const store=await createLateBoundedJournal({client:client(events),stream,pageSize:17});
 assert.equal(store.head.sequence,641);
 assert.equal(store.head.forecastCount,641);
 assert.equal(store.head.headHash,prev);
});
test('a valid hash does not excuse invalid semantics; snapshot rolls back',async()=>{
 const f=forecast(1,'GENESIS',{realMoneyAuthorized:true}),db=client([f]);
 await assert.rejects(createLateBoundedJournal({client:db,stream,pageSize:1}),/forecast source or timing/);
 assert.equal(db.calls.at(-1),'ROLLBACK');
});
test('late outcome rejects missing, mismatched or corrupted prior event',()=>{
 const f=forecast(1),o=outcome(f);
 assert.throws(()=>validateLateEvent(o,[]),/missing forecast/);
 assert.throws(()=>validateLateEvent(o,[row(forecast(2))]),/prior identity/);
 const corrupted=row(f);corrupted.original_event=JSON.stringify({...f,hash:'0'.repeat(64)});
 assert.throws(()=>validateLateEvent(o,[corrupted]),/row identity/);
 assert.throws(()=>validateLateEvent(outcome(f,2,f.hash,{confirmationCount:1}),[row(f)]),/evidence inconsistent/);
});
test('snapshot rejects counters inconsistent with the original chain',async()=>{
 const f=forecast(1);
 await assert.rejects(validateLateSnapshot({sequence:1,headHash:f.hash,forecastCount:0,outcomeCount:1},client([f]),stream,1),/counters mismatch/);
});
