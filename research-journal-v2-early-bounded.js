'use strict';
// Dedicated PostgreSQL connection only; never runs a migration or connects at import.
const {createHash}=require('node:crypto');
const {verifyProspectiveForecast,verifyProspectiveOutcome}=require('./prospective-monitor');
const {createBoundedJournalHead}=require('./research-journal-v2-bounded-head');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function parseOriginal(row){
 const event=JSON.parse(row.original_event),{hash,...body}=event;
 if(event.type!==row.event_type||!Number.isSafeInteger(event.sequence)||event.sequence<1||
    sha(body)!==hash)throw Error('Early semantic row identity mismatch');
 return event;
}
function validateEarlyEvent(event,prior){
 if(!Array.isArray(prior)||prior.length>1)throw Error('Early semantic prior count invalid');
 if(event.type==='FORECAST')return verifyProspectiveForecast(event.payload,prior.length>0);
 if(event.type!=='OUTCOME'||prior.length!==1)throw Error('Early semantic missing forecast');
 const earlier=parseOriginal(prior[0]);
 if(earlier.type!=='FORECAST'||earlier.sequence>=event.sequence||
    earlier.payload?.marketId!==event.payload?.marketId)throw Error('Early semantic prior identity mismatch');
 verifyProspectiveForecast(earlier.payload);
 return verifyProspectiveOutcome(event.payload,{...earlier.payload,status:'PENDING'});
}
// auditJournalSnapshot runs this callback in its structurally verified repeatable-read snapshot.
// Memory bounded by page size plus one original forecast per settlement.
async function validateEarlySnapshot(head,client,stream,pageSize=256){
 let seq=0,last='GENESIS',forecasts=0,outcomes=0;
 while(seq<head.sequence){
  const {rows}=await client.query(
   'SELECT sequence,event_type,original_event FROM cash_research_events_v2 WHERE stream=$1 AND sequence>$2 ORDER BY sequence LIMIT $3',
   [stream,seq,pageSize]);
  if(!rows.length||rows.length>pageSize)throw Error('Early semantic page invalid');
  for(const row of rows){
   const event=parseOriginal(row);
   if(event.sequence!==seq+1||BigInt(row.sequence)!==BigInt(event.sequence)||
      event.previousHash!==last||event.sequence>head.sequence)throw Error('Early semantic snapshot head mismatch');
   let prior=[];
   if(event.type==='OUTCOME'){
    prior=(await client.query(
     "SELECT event_type,original_event FROM cash_research_events_v2 WHERE stream=$1 AND market_id=$2 AND event_type='FORECAST' AND sequence<$3 LIMIT 2",
     [stream,event.payload?.marketId,event.sequence])).rows;
   }
   validateEarlyEvent(event,prior);
   seq=event.sequence;last=event.hash;
   if(event.type==='FORECAST')forecasts++;else outcomes++;
  }
 }
 if(seq!==head.sequence||last!==head.headHash||forecasts!==head.forecastCount||outcomes!==head.outcomeCount)
  throw Error('Early semantic snapshot counters mismatch');
 return true;
}
async function createEarlyBoundedJournal({client,stream,pageSize=256}){
 if(typeof stream!=='string'||!/^btc15:early:[a-zA-Z0-9_-]+$/.test(stream))throw Error('Explicit early journal stream required');
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1024)throw Error('Invalid page size');
 return createBoundedJournalHead({client,stream,pageSize,
  validateEvent:validateEarlyEvent,
  validateSnapshot:(head,connection,id)=>validateEarlySnapshot(head,connection,id,pageSize)});
}
module.exports={createEarlyBoundedJournal,validateEarlyEvent,validateEarlySnapshot};
