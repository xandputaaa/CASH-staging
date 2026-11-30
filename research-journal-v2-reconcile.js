'use strict';
// Read-only reconciliation of explicitly supplied offline backup bytes against a dedicated DB.
// No discovery of live files, no migration writes, no automatic activation.
const {createHash}=require('node:crypto');
const {inventoryLegacyJournal}=require('./research-journal-v2-migration-plan');
const {validateEarlyEvent}=require('./research-journal-v2-early-bounded');
const {validateLateEvent}=require('./research-journal-v2-late-bounded');
const sha=b=>createHash('sha256').update(b).digest('hex');
const STREAM=/^btc15:(early|late):[a-zA-Z0-9_-]+$/;
const MAX_SOURCE_BYTES=24*1024*1024,MAX_TOTAL_BYTES=128*1024*1024,MAX_SOURCES=128;
function prepareSources(sources){
 if(!Array.isArray(sources)||!sources.length||sources.length>MAX_SOURCES)
  throw Error('Explicit bounded source inventory required');
 let totalBytes=0;
 const streams=new Set(),ids=new Set(),prepared=[];
 for(const source of sources){
  if(!source||typeof source.stream!=='string'||!STREAM.test(source.stream)||
     streams.has(source.stream)||!Buffer.isBuffer(source.bytes)||
     source.bytes.length>MAX_SOURCE_BYTES||typeof source.active!=='boolean'||
     !/^[a-f0-9]{64}$/.test(source.expectedSha256||''))
   throw Error('Invalid or duplicate legacy source descriptor');
  totalBytes+=source.bytes.length;
  if(totalBytes>MAX_TOTAL_BYTES)throw Error('Offline inventory byte budget exceeded');
  const bytes=Buffer.from(source.bytes);
  if(sha(bytes)!==source.expectedSha256)throw Error('Backup digest mismatch');
  const lane=source.stream.split(':').slice(0,2).join(':');
  const validate=lane==='btc15:early'?validateEarlyEvent:validateLateEvent;
  const lines=bytes.length?bytes.toString('utf8').slice(0,-1).split('\n'):[];
  const originalByMarket=new Map();
  const inventory=inventoryLegacyJournal(source.stream,bytes,events=>{
   for(const [i,event] of events.entries()){
    const id=event.payload.marketId;
    const prior=originalByMarket.get(id);
    validate(event,prior?[prior]:[]);
    if(event.type==='FORECAST'){
     const key=lane+'\0'+id;
     if(ids.has(key))throw Error('Duplicate frozen market across legacy sources');
     ids.add(key);
     originalByMarket.set(id,{event_type:'FORECAST',original_event:lines[i]});
    }
   }
   return true;
  });
  if(!source.active&&inventory.forecasts!==inventory.outcomes)
   throw Error('Completed source still has unresolved forecasts');
  streams.add(source.stream);
  prepared.push({lane,active:source.active,inventory,lines});
 }
 for(const lane of ['btc15:early','btc15:late']){
  if(prepared.filter(x=>x.lane===lane&&x.active).length!==1)
   throw Error('Exactly one explicit active source per BTC15 lane required');
 }
 return prepared;
}
async function comparePrepared(client,prepared,pageSize){
  // Reject unexpected streams in these two lanes; never silently ignore other histories.
  const known=prepared.map(x=>x.inventory.stream);
  const unexpected=await client.query(
   "SELECT stream FROM cash_research_events_v2 WHERE lane_model IN ('btc15:early','btc15:late') AND NOT (stream=ANY($1::text[])) LIMIT 1",[known]);
  if(unexpected.rows.length)throw Error('Unexpected destination stream; reconcile inventory');
  const reports=[];
  for(const source of prepared){
   const inv=source.inventory;
   let sequence=0;
   for(;;){
    const {rows}=await client.query(
     'SELECT sequence,market_id,event_type,event_hash,previous_hash,original_event FROM cash_research_events_v2 WHERE stream=$1 AND sequence>$2 ORDER BY sequence LIMIT $3',
     [inv.stream,sequence,pageSize]);
    if(rows.length>pageSize)throw Error('Destination page exceeds bound');
    if(!rows.length)break;
    for(const row of rows){
     if(sequence>=source.lines.length)throw Error('Destination contains events beyond backup');
     const original=source.lines[sequence],e=JSON.parse(original);
     if(Number(row.sequence)!==sequence+1||row.original_event!==original||
        row.event_hash!==e.hash||row.previous_hash!==e.previousHash||
        row.market_id!==e.payload.marketId||row.event_type!==e.type)
      throw Error('Destination event differs from original backup');
     sequence++;
    }
   }
   const {marketIds,...summary}=inv;
   reports.push({...summary,active:source.active,matchedEvents:sequence,missingEvents:inv.eventCount-sequence,
    pendingForecasts:inv.forecasts-inv.outcomes,
    state:sequence===inv.eventCount?'EXACT_MATCH':sequence===0?'EMPTY_DESTINATION':'EXACT_PREFIX'});
  }
 return reports;
}
async function reconcileLegacyBackup({client,sources,pageSize=128}={}){
 if(typeof client?.query!=='function'||!Number.isInteger(pageSize)||pageSize<1||pageSize>1024)
  throw Error('Dedicated client and bounded page size required');
 const prepared=prepareSources(sources);
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  const reports=await comparePrepared(client,prepared,pageSize);
  await client.query('COMMIT');
  return {version:'CASH_JOURNAL_V2_READ_ONLY_RECONCILIATION_V1',
   state:reports.every(x=>x.state==='EXACT_MATCH')?'SUPPLIED_SOURCES_MATCH':'IMPORT_REQUIRED',
   sources:reports,qualificationCredit:0,activationAuthorized:false,writesPerformed:0,
   limitation:'Only explicitly supplied offline backups were checked; completeness and exclusive cutover require separate operator approval.'};
 }catch(error){
  try{await client.query('ROLLBACK')}catch{throw Error('Reconciliation transaction uncertain; discard client')}
  throw error;
 }
}
module.exports={reconcileLegacyBackup,prepareSources,comparePrepared};
