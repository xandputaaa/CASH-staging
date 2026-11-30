'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {NAME,digest}=require('../kalshi-prospective-model');
const {createEarlyBoundedJournal,validateEarlyEvent,validateEarlySnapshot}=require('../research-journal-v2-early-bounded');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const now=Date.parse('2026-11-17T16:00:00Z'),iso=t=>new Date(t).toISOString(),stream='btc15:early:test';
function freeze(i,previousHash='GENESIS',extra={}){
 const body={sequence:i,type:'FORECAST',recordedAt:iso(now),previousHash,payload:{
 marketId:'KXBTC15M-TEST-'+String(i).padStart(6,'0'),model:NAME,
 at:iso(now),endTime:iso(now+300000),side:'YES',targetPrice:85000,
 validation:'UNVALIDATED_PROXY_MODEL',realMoneyAuthorized:false,
 calibratedProbability:null,expectedValue:null,sampleWindow:[],sampleWindowSha256:digest([]),...extra}};
 return {...body,hash:sha(body)};
}
function settle(f,extra={}){
 const evidenceSnapshot={venue:'Kalshi',ticker:f.payload.marketId,status:'settled',
 result:'yes',floor_strike:85000,expiration_value:85200,strike_type:'greater_or_equal',is_provisional:false};
 const evidence={status:'verified',winner:'YES',confirmationCount:2,
 checkedAt:iso(now+360000),firstObservedAt:iso(now+330000),
 evidenceSourceUrl:'https://external-api.kalshi.com/trade-api/v2/markets/'+f.payload.marketId,
 evidenceSnapshot,evidenceSha256:sha(evidenceSnapshot),...extra};
 const body={sequence:f.sequence+1,type:'OUTCOME',recordedAt:evidence.checkedAt,
 previousHash:f.hash,payload:{marketId:f.payload.marketId,winner:'YES',evidence}};
 return {...body,hash:sha(body)};
}
const row=e=>({sequence:e.sequence,market_id:e.payload.marketId,event_type:e.type,event_hash:e.hash,previous_hash:e.previousHash,original_event:JSON.stringify(e)});
function db(events){
 const calls=[],rows=events.map(row);
 return {calls,async query(sql,args){
 calls.push(sql);
 if(sql.startsWith('BEGIN')||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[]};
 if(sql.includes('market_id=$2'))return {rows:rows.filter(r=>r.market_id===args[1]&&r.event_type==='FORECAST'&&r.sequence<args[2])};
 if(sql.includes('sequence>$2'))return {rows:rows.filter(r=>r.sequence>args[1]).slice(0,args[2])};
 throw Error('Unexpected query: '+sql);
 }};
}
test('early bounded semantic replay verifies 641 synthetic freezes',async()=>{
 let head='GENESIS';const events=Array.from({length:641},(_,i)=>{
 const e=freeze(i+1,head);head=e.hash;return e;
 });
 const store=await createEarlyBoundedJournal({client:db(events),stream,pageSize:17});
 assert.deepEqual(store.head,{sequence:641,headHash:head,forecastCount:641,outcomeCount:0});
});
test('early bounded replay validates outcome against original forecast',async()=>{
 const f=freeze(1),o=settle(f),client=db([f,o]);
 const store=await createEarlyBoundedJournal({client,stream,pageSize:1});
 assert.deepEqual(store.head,{sequence:2,headHash:o.hash,forecastCount:1,outcomeCount:1});
 assert.equal(client.calls.at(-1),'COMMIT');
 assert.throws(()=>validateEarlyEvent(settle(f,{confirmationCount:1}),[row(f)]),/saved outcome invalid/);
 assert.throws(()=>validateEarlyEvent(o,[]),/missing forecast/);
 assert.throws(()=>validateEarlyEvent(o,[row(freeze(2))]),/prior identity/);
});
test('early bounded recovery rejects correctly hashed unsafe or malformed forecasts',async()=>{
 for(const extra of [{realMoneyAuthorized:true},{endTime:'invalid'},{sampleWindowSha256:'bad'}]){
 const client=db([freeze(1,'GENESIS',extra)]);
 await assert.rejects(createEarlyBoundedJournal({client,stream}),/saved forecast invalid/);
 assert.equal(client.calls.at(-1),'ROLLBACK');
 }
});
test('early snapshot cannot accept inconsistent counters or cross-lane stream',async()=>{
 const f=freeze(1);
 await assert.rejects(validateEarlySnapshot({sequence:1,headHash:f.hash,forecastCount:0,outcomeCount:1},db([f]),stream,1),/counters mismatch/);
 await assert.rejects(createEarlyBoundedJournal({client:db([]),stream:'btc15:late:test'}),/early journal stream/);
});
