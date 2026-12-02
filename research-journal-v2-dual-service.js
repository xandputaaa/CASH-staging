'use strict';
// Explicitly assembled dual-lane service for disposable integration tests.
// No environment discovery, timers, production startup, or automatic migration.
const {prepareSources,comparePrepared}=require('./research-journal-v2-reconcile');
const {auditJournalPages}=require('./research-journal-v2-paged-audit');
const {validateEarlySnapshot}=require('./research-journal-v2-early-bounded');
const {validateLateSnapshot}=require('./research-journal-v2-late-bounded');
const {createJournalRuntime}=require('./research-journal-v2-runtime');
const {createEarlyJournalScanner}=require('./research-journal-v2-early-scanner');
const {createLateJournalScanner}=require('./research-journal-v2-late-scanner');
async function createDualResearchService({earlyClient,lateClient,sources,quotes,spot,results,feeFeed,clock=()=>Date.now(),pageSize=128}={}){
 if(process.env.CASH_DISPOSABLE_DB_TEST!=='1'||process.env.PGDATABASE!=='journal_test'||process.env.PGHOST!=='localhost')
  throw Error('Disposable dual-lane integration only');
 if(!earlyClient||!lateClient||earlyClient===lateClient||!Number.isInteger(pageSize)||pageSize<1||pageSize>1024)
  throw Error('Two dedicated database clients and valid page size required');
 for(const client of [earlyClient,lateClient]){
  if(typeof client.query!=='function'||!['localhost','127.0.0.1','::1'].includes(client.connectionParameters?.host)||
     client.connectionParameters?.database!=='journal_test')throw Error('Disposable local connection required');
  const identity=await client.query('SELECT current_database() AS database_name');
  if(identity.rows.length!==1||identity.rows[0].database_name!=='journal_test')throw Error('Disposable database identity required');
 }
 const prepared=prepareSources(sources);
 // Initial assembly requires exact copies of the supplied backups, including
 // completed sessions. It is intentionally not a production restart protocol.
 await earlyClient.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 let reports,heads;
 try{
  reports=await comparePrepared(earlyClient,prepared,pageSize);
  if(reports.some(r=>r.state!=='EXACT_MATCH'))throw Error('Migration incomplete; scanner startup refused');
  heads=new Map();
  for(const source of prepared){
   const stream=source.inventory.stream;
   const head=await auditJournalPages(earlyClient,stream,{pageSize});
   const validate=source.lane==='btc15:early'?validateEarlySnapshot:validateLateSnapshot;
   if(await validate(head,earlyClient,stream,pageSize)!==true)throw Error('Source semantic audit failed');
   heads.set(stream,head);
  }
  await earlyClient.query('COMMIT');
 }catch(error){
  try{await earlyClient.query('ROLLBACK')}catch{throw Error('Startup audit transaction uncertain; discard client')}
  throw error;
 }
 const active=lane=>prepared.find(s=>s.lane===lane&&s.active).inventory.stream;
 const earlyStream=active('btc15:early'),lateStream=active('btc15:late');
 const early=await createJournalRuntime({client:earlyClient,stream:earlyStream,pageSize,clock});
 const late=await createJournalRuntime({client:lateClient,stream:lateStream,pageSize,clock});
 for(const [stream,runtime] of [[earlyStream,early],[lateStream,late]]){
  const expected=heads.get(stream),actual=runtime.head;
  if(['sequence','headHash','forecastCount','outcomeCount'].some(k=>actual[k]!==expected[k]))
   throw Error('Active journal changed during assembly; reconcile before startup');
 }
 const a=createEarlyJournalScanner({journal:early,quotes,spot,results,clock});
 const b=createLateJournalScanner({journal:late,quotes,spot,results,feeFeed,clock});
 let inflight=null;
 function snapshot(){
  return {version:'CASH_DUAL_JOURNAL_REHEARSAL_V1',early:a.snapshot(),late:b.snapshot(),
   sourceCount:reports.length,activationAuthorized:false,independentQualification:0,
   realMoneyAuthorized:false,canExecuteOrders:false};
 }
 function scan(){
  if(inflight)return inflight;
  if(early.blocked||late.blocked)return Promise.reject(Error('Dual journal blocked; reconcile before retry'));
  // Serialize lanes to avoid duplicate concurrent requests through shared feeds.
  inflight=(async()=>{
   const earlyResult=await a.scan();
   if(early.blocked)throw Error('Early journal blocked; late scan suppressed');
   const lateResult=await b.scan();
   if(late.blocked)throw Error('Late journal blocked; reconcile before retry');
   return {early:earlyResult,late:lateResult};
  })().finally(()=>{inflight=null});
  return inflight;
 }
 return {scan,snapshot};
}
module.exports={createDualResearchService};
