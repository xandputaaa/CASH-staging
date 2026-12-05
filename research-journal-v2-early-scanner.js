'use strict';
// Isolated early BTC15 scanner. No timers, orders, migration, or server startup.
const {evaluateProspective}=require('./kalshi-prospective-model');
const {verifyProspectiveOutcome}=require('./prospective-monitor');
const marketId=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
function createEarlyJournalScanner({journal,quotes,spot,results,clock=()=>Date.now(),settlementReadsPerScan=4}={}){
 if(journal?.lane!=='btc15:early'||journal.mode!=='POSTGRES_JOURNAL_UNVERIFIED'||
    !['hasForecast','pendingPage','record'].every(k=>typeof journal[k]==='function')||
    typeof quotes?.query!=='function'||typeof spot?.update!=='function'||typeof results?.lookup!=='function'||
    typeof clock!=='function'||!Number.isInteger(settlementReadsPerScan)||settlementReadsPerScan<1||settlementReadsPerScan>8)
  throw Error('Bounded early scanner requires explicit journal and read-only feeds');
 let cursor=0,inflight=null,scans=0,failures=0,lastReason='NOT_CHECKED',lastScanAt=null;
 function snapshot(){
  const head=journal.head;
  return {version:'CASH_EARLY_BOUNDED_SCANNER_V1',storage:journal.mode,
   headHash:head.headHash,sequence:head.sequence,forecasts:head.forecastCount,
   outcomes:head.outcomeCount,pending:head.forecastCount-head.outcomeCount,
   scans,failures,lastReason,lastScanAt,blocked:journal.blocked,
   independentQualification:0,calibrated:false,realMoneyAuthorized:false,canExecuteOrders:false};
 }
 function scan(){
  if(inflight)return inflight;
  inflight=(async()=>{
   scans++;let created=0,resolved=0,recordedWait=0;
   try{
    if(journal.blocked){lastReason='JOURNAL_BLOCKED';return {created,resolved,recordedWait}}
    // Duplicate check before fetching spot. Model evaluates fresh observations after DB lookup.
    const q=await quotes.query('Kalshi');
    if(typeof q?.marketId!=='string'||!marketId.test(q.marketId))lastReason='NO_KALSHI_MARKET';
    else if(await journal.hasForecast(q.marketId))lastReason='ALREADY_FROZEN';
    else{
     const source=await spot.update();
     // Only public proxy inputs in this first runtime slice; no licensed data persisted.
     if(!['Kraken BTC/USD','Coinbase Exchange BTC-USD'].includes(source?.source))lastReason='PUBLIC_PROXY_REQUIRED';
     else{
      const p=evaluateProspective({quote:q,spot:source,now:clock()});
      lastReason=p.reason;
      if(p.marketId===q.marketId&&(p.state==='PROVISIONAL_DIRECTION'||p.reason==='EDGE_UNCLEAR_VS_VOLATILITY')){
       await journal.record('FORECAST',p);created++;if(p.side===null)recordedWait++;
       lastReason=p.side===null?'FROZEN_WAIT':'FROZEN_DIRECTION';
      }
     }
    }
   }catch{failures++;lastReason='SOURCE_OR_JOURNAL_EXCEPTION'}
   if(!journal.blocked){
    try{
     const page=await journal.pendingPage({after:cursor,limit:settlementReadsPerScan});
     cursor=page.nextCursor;
     for(const event of page.forecasts){
      if(journal.blocked)break;
      const p=event.payload;
      if(!Number.isFinite(Date.parse(p.endTime))||Date.parse(p.endTime)>clock())continue;
      try{
       const result=await results.lookup({venue:'Kalshi',marketId:p.marketId,slug:null});
       if(result?.status!=='verified')continue;
       const outcome={marketId:p.marketId,winner:result.winner,evidence:result};
       verifyProspectiveOutcome(outcome,{...p,status:'PENDING'});
       await journal.record('OUTCOME',outcome);resolved++;
      }catch{failures++}
     }
    }catch{failures++}
   }
   if(journal.blocked)lastReason='JOURNAL_BLOCKED';
   return {created,resolved,recordedWait};
  })().finally(()=>{lastScanAt=new Date(clock()).toISOString();inflight=null});
  return inflight;
 }
 return {scan,snapshot};
}
module.exports={createEarlyJournalScanner};
