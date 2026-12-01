'use strict';
// Monitor-facing journal operations. Dedicated client; no migration or live startup wiring.
const {createHash}=require('node:crypto');
const {createEarlyBoundedJournal,validateEarlyEvent}=require('./research-journal-v2-early-bounded');
const {createLateBoundedJournal,validateLateEvent}=require('./research-journal-v2-late-bounded');
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const MARKET=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
async function createJournalRuntime({client,stream,pageSize=256,clock=()=>Date.now()}={}){
 if(typeof stream!=='string'||!/^btc15:(early|late):[a-zA-Z0-9_-]+$/.test(stream)||
    typeof clock!=='function')throw Error('Explicit BTC15 lane and clock required');
 const lane=stream.split(':').slice(0,2).join(':'),early=lane==='btc15:early';
 const journal=await (early?createEarlyBoundedJournal:createLateBoundedJournal)({client,stream,pageSize});
 const validate=early?validateEarlyEvent:validateLateEvent;
 let busy=false,blocked=false;
 async function exclusive(fn){
  if(busy||blocked||journal.blocked)throw Error('Journal runtime unavailable; reconcile before retry');
  busy=true;
  try{return await fn()}catch(error){blocked=true;throw error}finally{busy=false}
 }
 // Read queries run against the same audited head, on the dedicated connection.
 async function readSnapshot(fn){
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
   const head=journal.head;
   const {rows}=await client.query('SELECT sequence,event_hash FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence DESC LIMIT 1',[stream]);
   if(rows.length>1||Number(rows[0]?.sequence||0)!==head.sequence||
      (rows[0]?.event_hash||'GENESIS')!==head.headHash)throw Error('Runtime journal head changed; reconcile');
   const result=await fn(head);
   await client.query('COMMIT');
   return result;
  }catch(error){
   try{await client.query('ROLLBACK')}catch{throw Error('Runtime read transaction uncertain; discard client')}
   throw error;
  }
 }
 // Earlier streams must have no unresolved settlements before this stream is used.
 // This does not prove that historical migration is complete; activation still requires reconciliation.
 await exclusive(()=>readSnapshot(async()=>{
  const {rows}=await client.query(
   "SELECT 1 FROM cash_research_events_v2 f WHERE f.lane_model=$1 AND f.stream<>$2 AND f.event_type='FORECAST' AND NOT EXISTS (SELECT 1 FROM cash_research_events_v2 o WHERE o.lane_model=f.lane_model AND o.market_id=f.market_id AND o.stream=f.stream AND o.event_type='OUTCOME') LIMIT 1",
   [lane,stream]);
  if(rows.length)throw Error('Previous stream has unsettled forecasts; reconcile before activation');
 }));
 async function hasForecast(marketId){
  if(typeof marketId!=='string'||!MARKET.test(marketId))throw Error('Invalid BTC15 market');
  return exclusive(()=>readSnapshot(async()=>{
   const {rows}=await client.query(
    "SELECT 1 FROM cash_research_events_v2 WHERE lane_model=$1 AND market_id=$2 AND event_type='FORECAST' LIMIT 1",[lane,marketId]);
   return rows.length===1;
  }));
 }
 async function pendingPage({after=0,limit=4}={}){
  if(!Number.isSafeInteger(after)||after<0||!Number.isInteger(limit)||limit<1||limit>8)
   throw Error('Invalid pending cursor or limit');
  return exclusive(()=>readSnapshot(async head=>{
   if(after>head.sequence)throw Error('Pending cursor exceeds audited journal');
   const {rows}=await client.query(
    "SELECT f.sequence,f.market_id,f.event_hash,f.original_event FROM cash_research_events_v2 f WHERE f.stream=$1 AND f.sequence>$2 AND f.event_type='FORECAST' AND NOT EXISTS (SELECT 1 FROM cash_research_events_v2 o WHERE o.lane_model=f.lane_model AND o.market_id=f.market_id AND o.stream=f.stream AND o.event_type='OUTCOME') ORDER BY f.sequence LIMIT $3",
    [stream,after,limit]);
   if(rows.length>limit)throw Error('Pending page exceeds bound');
   let cursor=after;
   const forecasts=rows.map(row=>{
    const e=JSON.parse(row.original_event),{hash,...body}=e;
    if(!Number.isSafeInteger(e.sequence)||e.sequence<=cursor||e.sequence>head.sequence||
       BigInt(row.sequence)!==BigInt(e.sequence)||e.type!=='FORECAST'||
       row.market_id!==e.payload?.marketId||row.event_hash!==hash||sha(body)!==hash)
     throw Error('Pending forecast identity invalid');
    validate(e,[]);cursor=e.sequence;return e;
   });
   // Wrap on exhaustion, even if no result settled; prevents one stuck market starving others.
   return {forecasts,nextCursor:rows.length<limit?0:cursor};
  }));
 }
 async function record(type,payload){
  if(!['FORECAST','OUTCOME'].includes(type)||typeof payload?.marketId!=='string'||!MARKET.test(payload.marketId))
   throw Error('Invalid journal record');
  // Freeze caller data immediately before entering the async append.
  const copy=JSON.parse(JSON.stringify(payload));
  return exclusive(async()=>{
   const head=journal.head;
   // Check the actual local append clock as well as the payload's freeze time.
   // This applies only to new runtime writes, not imported historical bytes.
   // It is not an independent timestamp witness or a DB commit-time guarantee.
   const recordedMs=clock();
   if(!Number.isFinite(recordedMs))throw Error('Invalid journal append clock');
   if(type==='FORECAST'){
    const frozenMs=Date.parse(copy.at),endMs=Date.parse(copy.endTime);
    if(!Number.isFinite(frozenMs)||!Number.isFinite(endMs)||recordedMs<frozenMs||recordedMs>=endMs)
     throw Error('Forecast append outside pre-expiry freeze window');
   }
   const body=early?{sequence:head.sequence+1,type,recordedAt:new Date(recordedMs).toISOString(),payload:copy,previousHash:head.headHash}:
    {sequence:head.sequence+1,recordedAt:new Date(recordedMs).toISOString(),type,payload:copy,previousHash:head.headHash};
   const event={...body,hash:sha(body)};
   await journal.append(event);
   return event;
  });
 }
 return {mode:'POSTGRES_JOURNAL_UNVERIFIED',lane,get head(){return journal.head},
  get blocked(){return blocked||journal.blocked},
  hasForecast,pendingPage,record};
}
module.exports={createJournalRuntime};
