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
 const beforeRejectedAppend=secondWriter.head;
 time=now+300000;
 await assert.rejects(secondWriter.record('FORECAST',frozen(4)),/outside pre-expiry freeze window/);
 assert.deepEqual(secondWriter.head,beforeRejectedAppend);
 assert.equal(secondWriter.blocked,true);
 const count=await b.query('SELECT COUNT(*) AS n FROM cash_research_events_v2 WHERE stream=$1 AND market_id=$2',[stream,frozen(4).marketId]);
 assert.equal(Number(count.rows[0].n),0);
 await assert.rejects(journal.pendingPage(),/head changed/);
 assert.equal(journal.blocked,true);
 await assert.rejects(journal.record('FORECAST',frozen(4)),/reconcile/);
 console.log('Runtime capture, original bytes, bounded cursor, settlement, restart, cross-stream identity and stale head passed');
}
const {createEarlyJournalScanner}=require('../research-journal-v2-early-scanner');
async function scannerChecks(a,b){
 let time=now;const clock=()=>time,stream='btc15:early:scanner1';
 const id='KXBTC15M-SCANNER-000001';
 let lookups=0,spotReads=0;
 const quotes={query:async()=>({venue:'Kalshi',marketId:id,status:'live',
  fetchedAt:iso(time),endTime:iso(now+300000),openTime:iso(now-300000),
  targetPrice:85000,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',
  tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46})};
 const spot={update:async()=>{spotReads++;
  const history=Array.from({length:25},(_,i)=>({time:iso(time-(24-i)*15000),price:85500+i,source:'Kraken BTC/USD'}));
  return {status:'live',source:'Kraken BTC/USD',price:history.at(-1).price,fetchedAt:iso(time),history};
 }};
 const results={lookup:async({marketId})=>{lookups++;assert.equal(marketId,id);
  return resolved({marketId}).evidence;
 }};
 const journal=await createJournalRuntime({client:a,stream,clock,pageSize:1});
 const scanner=createEarlyJournalScanner({journal,quotes,spot,results,clock,settlementReadsPerScan:1});
 const one=scanner.scan();assert.equal(scanner.scan(),one);
 assert.deepEqual(await one,{created:1,resolved:0,recordedWait:0});
 assert.equal(scanner.snapshot().pending,1);
 assert.equal(lookups,0);
 assert.deepEqual(await scanner.scan(),{created:0,resolved:0,recordedWait:0});
 assert.equal(spotReads,1);
 const before=(await journal.pendingPage()).forecasts[0];
 const restored=await createJournalRuntime({client:b,stream,clock,pageSize:1});
 const afterRestart=createEarlyJournalScanner({journal:restored,quotes,spot,results,clock});
 time=now+360000;
 assert.deepEqual(await afterRestart.scan(),{created:0,resolved:1,recordedWait:0});
 assert.equal(afterRestart.snapshot().forecasts,1);
 assert.equal(afterRestart.snapshot().outcomes,1);
 assert.equal(afterRestart.snapshot().pending,0);
 assert.equal(afterRestart.snapshot().realMoneyAuthorized,false);
 assert.equal(lookups,1);
 const original=(await b.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 AND sequence=1',[stream])).rows[0].original_event;
 assert.deepEqual(JSON.parse(original),before);
 await afterRestart.scan();assert.equal(lookups,1);
 console.log('Early scanner preserved original freeze, blocked duplicate, and settled after restart');
}
const {createLateJournalScanner}=require('../research-journal-v2-late-scanner');
async function lateScannerChecks(a,b){
 let time=now-60000;const clock=()=>time,stream='btc15:late:scanner1';
 const id='KXBTC15M-SCANNER-000001'; // same contract as early lane, separate frozen model.
 let lookups=0,wrongStrike=true;
 const quotes={query:async()=>({venue:'Kalshi',marketId:id,status:'live',
  fetchedAt:iso(time),endTime:iso(now+180000),openTime:iso(now-300000),
  targetPrice:85000,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',
  tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46})};
 const spot={update:async()=>{
  const history=Array.from({length:25},(_,i)=>({time:iso(time-(24-i)*15000),price:85500+i,source:'Kraken BTC/USD'}));
  return {status:'live',source:'Kraken BTC/USD',price:history.at(-1).price,fetchedAt:iso(time),history};
 }};
 const results={lookup:async({marketId})=>{lookups++;assert.equal(marketId,id);
  const evidence=resolved({marketId}).evidence;
  if(wrongStrike){evidence.evidenceSnapshot.floor_strike=85100;evidence.evidenceSha256=digest(evidence.evidenceSnapshot)}
  return evidence;
 }};
 const feeFeed={query:async()=>({state:'SERIES_METADATA_LIVE',feeType:'quadratic',feeMultiplier:1,refreshedAt:iso(time)})};
 const journal=await createJournalRuntime({client:a,stream,clock,pageSize:1});
 const scanner=createLateJournalScanner({journal,quotes,spot,results,feeFeed,clock});
 assert.deepEqual(await scanner.scan(),{created:0,resolved:0,recordedWait:0});
 assert.equal(scanner.snapshot().lastReason,'BEFORE_LATE_CHECKPOINT');
 time=now;
 assert.deepEqual(await scanner.scan(),{created:1,resolved:0,recordedWait:0});
 const original=(await journal.pendingPage()).forecasts[0];
 assert.equal(original.payload.leadMs,180000);
 assert.equal(original.payload.feeScheduleAtFreeze.multiplier,1);
 assert.deepEqual(original.payload.publicAskAtFreeze,{YES:.55,NO:.46});
 assert.equal(Object.hasOwn(original.payload,'sampleWindow'),false);
 assert.equal(lookups,0);
 assert.deepEqual(await scanner.scan(),{created:0,resolved:0,recordedWait:0});
 const restored=await createJournalRuntime({client:b,stream,pageSize:1,clock});
 const next=createLateJournalScanner({journal:restored,quotes,spot,results,feeFeed,clock});
 time=now+360000;
 assert.deepEqual(await next.scan(),{created:0,resolved:0,recordedWait:0});
 assert.equal(next.snapshot().pending,1);
 wrongStrike=false;
 assert.deepEqual(await next.scan(),{created:0,resolved:1,recordedWait:0});
 assert.equal(next.snapshot().pending,0);
 assert.equal(next.snapshot().outcomes,1);
 assert.equal(next.snapshot().canExecuteOrders,false);
 const saved=(await b.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 AND sequence=1',[stream])).rows[0].original_event;
 assert.deepEqual(JSON.parse(saved),original);
 await next.scan();assert.equal(lookups,2);
 console.log('Late scanner respected checkpoint window, separate lane, frozen fee metadata, restart and strike validation');
}
const {reconcileLegacyBackup}=require('../research-journal-v2-reconcile');
function backup(stream,lines,active=true){
 const bytes=Buffer.from(lines.length?lines.join('\n')+'\n':'');
 return {stream,bytes,active,expectedSha256:createHash('sha256').update(bytes).digest('hex')};
}
async function reconciliationChecks(a){
 const streams=['btc15:early:scanner1','btc15:late:scanner1'];
 const sources=[];
 for(const stream of streams){
  const {rows}=await a.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence',[stream]);
  assert.equal(rows.length,2);
  sources.push(backup(stream,rows.map(r=>r.original_event)));
 }
 const exact=await reconcileLegacyBackup({client:a,sources,pageSize:1});
 assert.equal(exact.state,'SUPPLIED_SOURCES_MATCH');
 assert.equal(exact.writesPerformed,0);
 assert.equal(exact.activationAuthorized,false);
 assert.deepEqual(exact.sources.map(s=>[s.matchedEvents,s.missingEvents,s.pendingForecasts]),[[2,0,0],[2,0,0]]);
 // Byte-equivalent JSON is not an exact original record. Hash still validates
 // because event hashing uses JSON.stringify, but backup bytes must be preserved.
 const early=sources[0].bytes.toString('utf8').trimEnd().split('\n');
 await assert.rejects(reconcileLegacyBackup({client:a,sources:[
  backup(streams[0],[' '+early[0],early[1]]),sources[1]]}),/differs from original backup/);
 // A valid, additional completed source has not yet been copied.
 const p=frozen(99),q=resolved(p);
 const first={sequence:1,type:'FORECAST',recordedAt:iso(now),payload:p,previousHash:'GENESIS'};
 const freeze={...first,hash:digest(first)};
 const last={sequence:2,type:'OUTCOME',recordedAt:iso(now+360000),payload:q,previousHash:freeze.hash};
 const outcome={...last,hash:digest(last)};
 const absent=backup('btc15:early:archive99',[JSON.stringify(freeze),JSON.stringify(outcome)],false);
 const partial=await reconcileLegacyBackup({client:a,sources:[...sources,absent]});
 assert.equal(partial.state,'IMPORT_REQUIRED');
 assert.equal(partial.sources[2].missingEvents,2);
 await assert.rejects(reconcileLegacyBackup({client:a,sources:[
  ...sources,backup('btc15:early:duplicate',early,false)]}),/Duplicate frozen market/);
 await assert.rejects(reconcileLegacyBackup({client:a,sources:[sources[0],{...sources[1],expectedSha256:'0'.repeat(64)}]}),/Backup digest mismatch/);
 const stillExact=await reconcileLegacyBackup({client:a,sources});
 assert.deepEqual(stillExact,exact);
 console.log('Read-only legacy reconciliation preserved exact original bytes and rejected missing, duplicate, and modified backups');
}
const {rehearseLegacyImport}=require('../research-journal-v2-import-rehearsal');
const {validateEarlyEvent}=require('../research-journal-v2-early-bounded');
function completedArchive(n){
 const p=frozen(n),q=resolved(p);
 const first={sequence:1,type:'FORECAST',recordedAt:iso(now),payload:p,previousHash:'GENESIS'};
 const freeze={...first,hash:digest(first)};
 const last={sequence:2,type:'OUTCOME',recordedAt:iso(now+360000),payload:q,previousHash:freeze.hash};
 const outcome={...last,hash:digest(last)};
 return backup('btc15:early:import'+n,[' '+JSON.stringify(freeze),JSON.stringify(outcome)],false);
}
async function importRehearsalChecks(a){
 const sources=[];
 for(const stream of ['btc15:early:scanner1','btc15:late:scanner1']){
  const {rows}=await a.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence',[stream]);
  sources.push(backup(stream,rows.map(r=>r.original_event)));
 }
 const archive1=completedArchive(100),archive2=completedArchive(101);
 const all=[...sources,archive1,archive2];
 // An exact, previously imported prefix must not be rewritten.
 await append(a,archive1.stream,archive1.bytes.toString('utf8').split('\n')[0],validateEarlyEvent);
 const before=await reconcileLegacyBackup({client:a,sources:all});
 assert.deepEqual(before.sources.map(x=>x.missingEvents),[0,0,1,2]);
 let inserts=0;
 const fault={connectionParameters:a.connectionParameters,query:async(sql,args)=>{
  if(sql.startsWith('INSERT INTO')&&++inserts===2)throw Error('Synthetic interruption');
  return a.query(sql,args);
 }};
 await assert.rejects(rehearseLegacyImport({client:fault,sources:all,pageSize:1}),/Synthetic interruption/);
 assert.equal(inserts,2);
 assert.deepEqual(await reconcileLegacyBackup({client:a,sources:all}),before);
 const result=await rehearseLegacyImport({client:a,sources:all,pageSize:1});
 assert.equal(result.state,'DISPOSABLE_IMPORT_REHEARSED');
 assert.equal(result.inserted,3);
 assert.equal(result.activationAuthorized,false);
 assert.equal(result.qualificationCredit,0);
 for(const source of all){
  const {rows}=await a.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence',[source.stream]);
  assert.equal(rows.map(r=>r.original_event).join('\n')+'\n',source.bytes.toString('utf8'));
 }
 assert.equal((await rehearseLegacyImport({client:a,sources:all})).inserted,0);
 const exact=await reconcileLegacyBackup({client:a,sources:all});
 assert.equal(exact.state,'SUPPLIED_SOURCES_MATCH');
 const altered=backup(archive1.stream,archive1.bytes.toString('utf8').trimEnd().split('\n').map(x=>x.trim()),false);
 await assert.rejects(rehearseLegacyImport({client:a,sources:[...sources,altered,archive2]}),/differs from original backup/);
 assert.deepEqual(await reconcileLegacyBackup({client:a,sources:all}),exact);
 await assert.rejects(rehearseLegacyImport({client:{connectionParameters:{host:'example.invalid',database:'journal_test'},query:()=>{throw Error('Must not query remote')}},sources:all}),/Disposable local connection/);
 console.log('Atomic disposable import preserved exact prefix and bytes, rolled back interruption, and safely retried');
}
const {createDualResearchService}=require('../research-journal-v2-dual-service');
async function dualServiceChecks(a,b){
 const sources=[];
 for(const [stream,active] of [['btc15:early:scanner1',true],['btc15:late:scanner1',true],['btc15:early:import100',false],['btc15:early:import101',false]]){
  const {rows}=await a.query('SELECT original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence',[stream]);
  assert.equal(rows.length,2);
  sources.push(backup(stream,rows.map(r=>r.original_event),active));
 }
 let time=now,reads=0;
 const id='KXBTC15M-DUAL-000001';
 const quotes={query:async()=>{reads++;return {venue:'Kalshi',marketId:id,status:'live',
  fetchedAt:iso(time),endTime:iso(now+180000),openTime:iso(now-300000),
  targetPrice:85000,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',
  tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46}}};
 const spot={update:async()=>{
  const history=Array.from({length:25},(_,i)=>({time:iso(time-(24-i)*15000),price:85500+i,source:'Kraken BTC/USD'}));
  return {status:'live',source:'Kraken BTC/USD',price:history.at(-1).price,fetchedAt:iso(time),history};
 }};
 const results={lookup:async({marketId})=>{assert.equal(marketId,id);return resolved({marketId}).evidence}};
 const opts={earlyClient:a,lateClient:b,sources,quotes,spot,results,clock:()=>time,pageSize:1};
 await assert.rejects(createDualResearchService({...opts,lateClient:a}),/Two dedicated/);
 await assert.rejects(createDualResearchService({...opts,sources:sources.slice(0,2)}),/Unexpected destination stream/);
 await assert.rejects(createDualResearchService({...opts,sources:[...sources,completedArchive(102)]}),/Migration incomplete/);
 assert.equal(reads,0);
 const service=await createDualResearchService(opts);
 assert.equal(reads,0); // construction must not scan or schedule.
 const before=service.snapshot();
 assert.equal(before.early.forecasts,1);
 assert.equal(before.late.forecasts,1);
 assert.equal(before.activationAuthorized,false);
 const scan=service.scan();assert.equal(service.scan(),scan);
 assert.deepEqual(await scan,{early:{created:1,resolved:0,recordedWait:0},late:{created:1,resolved:0,recordedWait:0}});
 assert.equal(service.snapshot().early.pending,1);
 assert.equal(service.snapshot().late.pending,1);
 time=now+360000;
 assert.deepEqual(await service.scan(),{early:{created:0,resolved:1,recordedWait:0},late:{created:0,resolved:1,recordedWait:0}});
 assert.equal(service.snapshot().early.pending,0);
 assert.equal(service.snapshot().late.pending,0);
 assert.equal(service.snapshot().realMoneyAuthorized,false);
 assert.equal(service.snapshot().independentQualification,0);
 await assert.rejects(createDualResearchService(opts),/beyond backup/);
 console.log('Dual-lane startup audit refused incomplete backups and ran both frozen models without replacing legacy history');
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
 await scannerChecks(a,b);
 await lateScannerChecks(a,b);
 await reconciliationChecks(a);
 await importRehearsalChecks(a);
 await dualServiceChecks(a,b);
 await runtimeChecks(a,b);
 }finally{await Promise.allSettled([a.end(),b.end()]);}
}
main().catch(e=>{console.error(e);process.exitCode=1});
