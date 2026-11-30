'use strict';
const {Client}=require('pg');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {appendResearchEvent:append}=require('../research-journal-v2-adapter');
function event(sequence,previousHash,type,marketId){
 const body={sequence,previousHash,type,payload:{marketId}};
 return JSON.stringify({...body,hash:createHash('sha256').update(JSON.stringify(body)).digest('hex')});
}
const {createJournalRuntime}=require('../research-journal-v2-runtime');
const {NAME,digest}=require('../kalshi-prospective-model');
const now=Date.parse('2026-11-17T16:00:00Z'),iso=t=>new Date(t).toISOString();
function frozen(n){
 return {marketId:'KXBTC15M-RUNTIME-'+String(n).padStart(6,'0'),model:NAME,
  at:iso(now),endTime:iso(now+300000),side:'YES',targetPrice:85000,
  validation:'UNVALIDATED_PROXY_MODEL',realMoneyAuthorized:false,
  calibratedProbability:null,expectedValue:null,sampleWindow:[],sampleWindowSha256:digest([])};
}
function resolved(p){
 const evidenceSnapshot={venue:'Kalshi',ticker:p.marketId,status:'settled',result:'yes',
 floor_strike:85000,expiration_value:85200,strike_type:'greater_or_equal',is_provisional:false};
 return {marketId:p.marketId,winner:'YES',evidence:{status:'verified',winner:'YES',confirmationCount:2,
 checkedAt:iso(now+360000),firstObservedAt:iso(now+330000),
 evidenceSourceUrl:'https://external-api.kalshi.com/trade-api/v2/markets/'+p.marketId,
 evidenceSnapshot,evidenceSha256:digest(evidenceSnapshot)}};
}
async function runtimeChecks(a,b){
 let time=now;const clock=()=>time,stream='btc15:early:runtime1';
 const journal=await createJournalRuntime({client:a,stream,pageSize:1,clock});
 const p=frozen(1),q=frozen(2);
 assert.equal(await journal.hasForecast(p.marketId),false);
 const first=await journal.record('FORECAST',p);
 p.side='NO'; // caller mutation must never change the committed original
 await journal.record('FORECAST',q);
 assert.equal(await journal.hasForecast(p.marketId),true);
 const one=await journal.pendingPage({limit:1});
 assert.equal(one.forecasts[0].payload.side,'YES');
 assert.equal(one.nextCursor,first.sequence);
 const two=await journal.pendingPage({limit:1,after:one.nextCursor});
 assert.equal(two.forecasts[0].payload.marketId,q.marketId);
 assert.deepEqual(await journal.pendingPage({limit:1,after:two.nextCursor}),{forecasts:[],nextCursor:0});
 await assert.rejects(createJournalRuntime({client:b,stream:'btc15:early:runtime2',clock}),/Previous stream has unsettled/);
 time=now+360000;
 await journal.record('OUTCOME',resolved(p));
 assert.deepEqual((await journal.pendingPage()).forecasts.map(e=>e.payload.marketId),[q.marketId]);
 await journal.record('OUTCOME',resolved(q));
 assert.equal(journal.head.outcomeCount,2);
 assert.equal((await journal.pendingPage()).forecasts.length,0);
 const restarted=await createJournalRuntime({client:b,stream,pageSize:1,clock});
 assert.deepEqual(restarted.head,journal.head);
 const next=await createJournalRuntime({client:b,stream:'btc15:early:runtime2',clock});
 assert.equal(await next.hasForecast(p.marketId),true);
 const secondWriter=await createJournalRuntime({client:b,stream,clock});
 time=now;
 await secondWriter.record('FORECAST',frozen(3));
 await assert.rejects(journal.pendingPage(),/head changed/);
 assert.equal(journal.blocked,true);
 await assert.rejects(journal.record('FORECAST',frozen(4)),/reconcile/);
 console.log('Runtime capture, original bytes, bounded cursor, settlement, restart, cross-stream identity and stale head passed');
}
async function main(){
 if(process.env.CASH_DISPOSABLE_DB_TEST!=='1'||process.env.PGDATABASE!=='journal_test'||process.env.PGHOST!=='localhost')throw Error('Disposable test database required');
 const a=new Client(),b=new Client();
 await a.connect();
 try{
 await b.connect();
 const stream='integration:v1:s1',first=event(1,'GENESIS','FORECAST','M1');
 const results=await Promise.allSettled([append(a,stream,first,()=>true),append(b,stream,first,()=>true)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.filter(r=>r.status==='rejected').length,1);
 const hash=JSON.parse(first).hash;
 const outcome=event(2,hash,'OUTCOME','M1');
 await assert.rejects(append(a,stream,outcome,()=>false),/Semantic/);
 await append(a,stream,outcome,()=>true);
 await assert.rejects(append(b,'integration:v1:s2',first,()=>true),e=>e.code==='23505');
 const rows=(await a.query('SELECT sequence,event_type,original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence',[stream])).rows;
 assert.equal(rows.length,2);
 assert.equal(rows[0].original_event,first);
 assert.equal(rows[1].original_event,outcome);
 console.log('Concurrent append, rollback, cross-session uniqueness and byte preservation passed');
 await runtimeChecks(a,b);
 }finally{await Promise.allSettled([a.end(),b.end()]);}
}
main().catch(e=>{console.error(e);process.exitCode=1});
