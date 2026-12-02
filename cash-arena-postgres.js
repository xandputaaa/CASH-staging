'use strict';
// Opt-in Arena lane using the existing Journal V2 schema. Each UTC capture
// day is a bounded hash chain. SQL uniqueness spans all days of this lane.
// No DDL, imports, migration or production startup side effects.
const {appendResearchEvent}=require('./research-journal-v2-adapter');
const {replay,validOutcome}=require('./cash-arena-journal');
const {digest}=require('./kalshi-prospective-model');
const PREFIX='arena:v1:',LIMIT=320;
const ID=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
const DAY=/^arena:v1:[0-9]{8}$/;
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
function streamFor(at){
 const t=ts(at);
 if(!Number.isFinite(t))throw Error('Invalid Arena capture time');
 return PREFIX+new Date(t).toISOString().slice(0,10).replaceAll('-','');
}
function verifyRows(rows,stream){
 if(!DAY.test(stream)||!Array.isArray(rows)||rows.length>LIMIT)throw Error('Arena day capacity exceeded');
 const events=rows.map(r=>{
  const e=JSON.parse(r.original_event);
  if(BigInt(r.sequence)!==BigInt(e.sequence)||r.market_id!==e.payload?.marketId||
    r.event_type!==e.type||r.event_hash!==e.hash||r.previous_hash!==e.previousHash)
   throw Error('Arena SQL event identity mismatch');
  if(e.type==='FORECAST'&&streamFor(e.payload.at)!==stream)throw Error('Arena capture day mismatch');
  return e;
 });
 return {events,...replay(events)};
}
function createArenaPostgres({client,clock=()=>Date.now()}={}){
 if(!client||typeof client.query!=='function'||typeof clock!=='function')throw Error('Dedicated SQL client required');
 let busy=false,blocked=false;
 async function exclusive(work){
  if(busy||blocked)throw Error('Arena SQL lane unavailable; reconcile before retry');
  busy=true;try{return await work()}catch(e){blocked=true;throw e}finally{busy=false}
 }
 async function readDay(stream){
  const {rows}=await client.query('SELECT sequence,market_id,event_type,event_hash,previous_hash,original_event FROM cash_research_events_v2 WHERE stream=$1 ORDER BY sequence LIMIT 321',[stream]);
  return verifyRows(rows,stream);
 }
 async function findMarket(id){
  if(!ID.test(id||''))throw Error('Invalid Arena market');
  const {rows}=await client.query("SELECT stream FROM cash_research_events_v2 WHERE lane_model='arena:v1' AND market_id=$1 AND event_type='FORECAST' LIMIT 2",[id]);
  if(rows.length>1||rows.some(r=>!DAY.test(r.stream)))throw Error('Arena market identity inconsistent');
  return rows[0]?.stream||null;
 }
 async function record(type,payload){
  return exclusive(async()=>{
   const p=structuredClone(payload);
   if(!ID.test(p?.marketId||'')||!['FORECAST','OUTCOME'].includes(type))throw Error('Invalid Arena event');
   const priorStream=await findMarket(p.marketId);
   if(type==='FORECAST'&&priorStream)throw Error('Arena market already frozen');
   if(type==='OUTCOME'&&!priorStream)throw Error('Arena outcome without forecast');
   const stream=type==='FORECAST'?streamFor(p.at):priorStream;
   const state=await readDay(stream),now=clock();
   if(!Number.isFinite(now)||now<state.last)throw Error('Arena append clock regressed');
   const body={sequence:state.events.length+1,recordedAt:new Date(now).toISOString(),type,payload:p,previousHash:state.head};
   const event={...body,hash:digest(body)};
   replay([...state.events,event]);
   await appendResearchEvent(client,stream,JSON.stringify(event),(candidate,prior)=>{
    // Adapter locks the day and compares its actual head before this check.
    // The full proposed chain was validated above; stale writers fail closed.
    if(candidate.hash!==event.hash)return false;
    if(type==='FORECAST'){const current=clock();return prior.length===0&&Number.isFinite(current)&&current>=now&&current-ts(p.at)<=5000&&current<ts(p.endTime)}
    const previous=prior.find(x=>x.event_type==='FORECAST');
    const f=state.records.get(p.marketId)?.forecast;
    return Boolean(previous&&f&&JSON.stringify(JSON.parse(previous.original_event).payload)===JSON.stringify(f)&&validOutcome(f,p,now));
   });
   return {stream,hash:event.hash,sequence:event.sequence};
  });
 }
 return {
  get blocked(){return blocked},
  hasForecast(id){return exclusive(async()=>Boolean(await findMarket(id)))},
  record,
  pending({limit=3,after='',now=clock()}={}){
   return exclusive(async()=>{
    if(!Number.isInteger(limit)||limit<1||limit>8||typeof after!=='string'||after.length>100||!Number.isFinite(now))throw Error('Invalid pending request');
    // Use market-id keyset, not a growing offset. Validate each selected
    // day in full before returning any forecast. No future captures selected.
    const page=cursor=>client.query("SELECT f.stream,f.market_id FROM cash_research_events_v2 f WHERE f.lane_model='arena:v1' AND f.event_type='FORECAST' AND f.market_id>$1 AND NOT EXISTS (SELECT 1 FROM cash_research_events_v2 o WHERE o.lane_model=f.lane_model AND o.market_id=f.market_id AND o.event_type='OUTCOME') ORDER BY f.market_id LIMIT $2",[cursor,limit]);
    let {rows}=await page(after);
    if(!rows.length&&after)({rows}=await page(''));
    const cache=new Map(),forecasts=[];
    for(const r of rows){
     if(!cache.has(r.stream))cache.set(r.stream,await readDay(r.stream));
     const record=cache.get(r.stream).records.get(r.market_id);
     if(!record)throw Error('Pending forecast missing from verified day');
     if(!record.outcome&&ts(record.forecast.endTime)<=now)forecasts.push(structuredClone(record.forecast));
    }
    return {forecasts,next:rows.length?rows.at(-1).market_id:''};
   });
  },
  readWindow({windowStart,windowEnd,asOf=new Date(clock()).toISOString()}={}){
   return exclusive(async()=>{
    const a=ts(windowStart),b=ts(windowEnd),cut=ts(asOf);
    if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b||b-a>7*86400000||!Number.isFinite(cut)||b>cut||cut>clock())throw Error('Invalid Arena report window');
    const records=new Map();
    for(let day=Math.floor(a/86400000)*86400000;day<b;day+=86400000){
     const state=await readDay(streamFor(new Date(day).toISOString()));
     const captured=new Map(),settled=new Map();
     for(const e of state.events)(e.type==='FORECAST'?captured:settled).set(e.payload.marketId,ts(e.recordedAt));
     for(const [id,r] of state.records){
      if(ts(r.forecast.at)>=a&&ts(r.forecast.endTime)<b&&captured.get(id)<=cut){
       if(records.has(id))throw Error('Cross-day duplicate Arena market');
       records.set(id,structuredClone({forecast:r.forecast,outcome:settled.get(id)<=cut?r.outcome:null}));
      }
     }
    }
    return {records};
   });
  }
 };
}
module.exports={createArenaPostgres,streamFor,verifyRows};
