'use strict';
// Disposable-database rehearsal only. No live migration CLI, no filesystem operations,
// no source deletion, no automatic cutover. Requires a separate production review.
const {prepareSources,comparePrepared}=require('./research-journal-v2-reconcile');
async function rehearseLegacyImport({client,sources,pageSize=128}={}){
 if(process.env.CASH_DISPOSABLE_DB_TEST!=='1'||process.env.PGDATABASE!=='journal_test'||
    process.env.PGHOST!=='localhost'||typeof client?.query!=='function')
  throw Error('Disposable journal_test database required');
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1024)throw Error('Invalid import page size');
 const prepared=prepareSources(sources);
 // Docker-published PostgreSQL can report a bridge address even for a local client.
 if(!['localhost','127.0.0.1','::1'].includes(client.connectionParameters?.host)||
    client.connectionParameters?.database!=='journal_test')throw Error('Disposable local connection required');
 const identity=await client.query('SELECT current_database() AS database_name');
 if(identity.rows.length!==1||identity.rows[0].database_name!=='journal_test')
  throw Error('Disposable local database identity required');
 await client.query('BEGIN');
 try{
  // This conflicts with all other table writers, including regular appends.
  // No writer can invalidate the comparison between preflight and commit.
  await client.query('LOCK TABLE cash_research_events_v2 IN SHARE ROW EXCLUSIVE MODE');
  const before=await comparePrepared(client,prepared,pageSize);
  let inserted=0;
  for(const [i,source] of prepared.entries()){
   for(let j=before[i].matchedEvents;j<source.lines.length;j++){
    const original=source.lines[j],event=JSON.parse(original);
    await client.query(
     'INSERT INTO cash_research_events_v2 (stream,sequence,market_id,event_type,event_hash,previous_hash,original_event) VALUES ($1,$2,$3,$4,$5,$6,$7)',
     [source.inventory.stream,event.sequence,event.payload.marketId,event.type,event.hash,event.previousHash,original]);
    inserted++;
   }
  }
  const after=await comparePrepared(client,prepared,pageSize);
  if(after.some(x=>x.state!=='EXACT_MATCH'))throw Error('Import reconciliation incomplete');
  await client.query('COMMIT');
  return {state:'DISPOSABLE_IMPORT_REHEARSED',inserted, sources:after,
   qualificationCredit:0,activationAuthorized:false};
 }catch(error){
  try{await client.query('ROLLBACK')}catch{throw Error('Import transaction uncertain; discard client and reconcile')}
  throw error;
 }
}
module.exports={rehearseLegacyImport};
