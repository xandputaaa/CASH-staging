'use strict';
// Isolated opt-in Arena ledger. Never opens or migrates a legacy CASH ledger.
// Bounded local durability only; a self-hash is not independent attestation.
const fs=require('node:fs'),path=require('node:path');
const {digest}=require('./kalshi-prospective-model');
const {withExclusiveJournalLease}=require('./audit-journal-writer-lease');
const {hasVerifiedEvidence}=require('./shadow-monitor');
const {checkKalshiSettlement}=require('./kalshi-settlement-check');
const FILE='arena-prospective-v1.jsonl',LOCK='.shadow-journal-writer.lock',MAX=320,BYTES=4*1024*1024;
const ID=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/,HEX=/^[a-f0-9]{64}$/;
const MODELS=Object.freeze(['SETTLEMENT_REFERENCE','MOMENTUM_V1','REVERSION_V1','VOLATILITY_V1','ENSEMBLE_V1']);
const time=x=>typeof x==='string'?Date.parse(x):NaN;
const finite=Number.isFinite,price=n=>finite(n)&&n>0&&n<1;
function validOutcome(f,p,now){
 if(!p||p.marketId!==f.marketId||p.status!=='verified'||!finite(time(p.checkedAt))||time(p.checkedAt)>now||
  !hasVerifiedEvidence(p,{venue:'Kalshi',marketId:f.marketId,endTime:f.endTime,targetPriceAtCapture:f.targetPrice}))return false;
 if(p.winner==='VOID')return true;
 const n=checkKalshiSettlement(p.evidenceSnapshot);
 return n.state==='NUMERIC_MATCH'&&n.strikeCents===Math.round(f.targetPrice*100);
}
function replay(events){
 if(!Array.isArray(events)||events.length>MAX)throw Error('Arena journal capacity exceeded');
 const records=new Map();let head='GENESIS',last=-Infinity;
 for(const e of events){
  const {hash,...body}=e||{},at=time(body.recordedAt),p=body.payload;
  if(body.sequence!==recordsEventCount()||body.previousHash!==head||!finite(at)||at<last||hash!==digest(body))throw Error('Arena journal chain invalid');
  if(body.type==='FORECAST'){
   const frozen=time(p?.at),end=time(p?.endTime),qt=time(p?.quoteAt),ft=time(p?.feeAt);
   if(!p||!ID.test(p.marketId||'')||records.has(p.marketId)||records.size>=MAX/2||
    !finite(frozen)||!finite(end)||end-frozen<150000||end-frozen>210000||at<frozen||at-frozen>5000||at>=end||
    !finite(qt)||qt>frozen||frozen-qt>12000||!finite(ft)||ft>frozen||frozen-ft>300000||
    !price(p.yesAsk)||!price(p.noAsk)||!finite(p.feeMultiplier)||p.feeMultiplier<0||p.feeMultiplier>5||
    !finite(p.targetPrice)||p.targetPrice<=1000||!HEX.test(p.inputSha256||'')||!HEX.test(p.configSha256||'')||
    !['Kraken BTC/USD','Coinbase Exchange BTC-USD'].includes(p.source)||
    !['TREND','RANGE','HIGH_VOLATILITY','MIXED'].includes(p.regime)||
    !p.calls||Object.keys(p.calls).length!==MODELS.length||!MODELS.every(m=>{
     const c=p.calls[m];return c&&['YES','NO','WAIT'].includes(c.side)&&c.frozenAt===p.at&&
      c.forecastSha256===digest({model:m,inputSha256:p.inputSha256,side:c.side});
    }))throw Error('Arena forecast invalid');
   records.set(p.marketId,{forecast:p,outcome:null});
  }else if(body.type==='OUTCOME'){
   const r=records.get(p?.marketId);
   if(!r||r.outcome||!validOutcome(r.forecast,p,at))throw Error('Arena outcome invalid');
   r.outcome=p;
  }else throw Error('Arena event type invalid');
  head=hash;last=at;
 }
 function recordsEventCount(){let n=1;for(const r of records.values())n+=r.outcome?2:1;return n}
 return {head,records,last};
}
function openArenaJournal(directory,{clock=()=>Date.now()}={}){
 if(!path.isAbsolute(directory||''))throw Error('Dedicated absolute Arena directory required');
 const st=fs.lstatSync(directory);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe Arena directory');
 const filename=path.join(directory,FILE);
 function read(){
  if(fs.readdirSync(directory).some(n=>n!==FILE&&n!==LOCK))throw Error('Arena directory must contain only its isolated ledger');
  let fd;
  try{fd=fs.openSync(filename,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))}
  catch(e){if(e.code==='ENOENT')return [];throw e}
  let raw;
  try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>BYTES)throw Error('Unsafe Arena file');raw=fs.readFileSync(fd,'utf8')}
  finally{fs.closeSync(fd)}
  if(Buffer.byteLength(raw)>BYTES||(raw&&!raw.endsWith('\n')))throw Error('Truncated or oversized Arena file');
  const events=raw?raw.trimEnd().split('\n').map(JSON.parse):[];
  replay(events);return events;
 }
 // Startup detects corruption and refuses a stale writer lease.
 withExclusiveJournalLease({directory},()=>read());
 function append(type,payload){
  return withExclusiveJournalLease({directory},()=>{
   const events=read(),state=replay(events),now=clock();
   if(!finite(now)||now<state.last)throw Error('Arena clock regressed');
   const body={sequence:events.length+1,recordedAt:new Date(now).toISOString(),type,payload:structuredClone(payload),previousHash:state.head};
   const event={...body,hash:digest(body)};
   const next=[...events,event];replay(next);
   const line=Buffer.from(JSON.stringify(event)+'\n');
   const fd=fs.openSync(filename,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_APPEND|(fs.constants.O_NOFOLLOW||0),0o600);
   try{
    const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size+line.length>BYTES)throw Error('Arena journal size limit');
    let offset=0;while(offset<line.length){const n=fs.writeSync(fd,line,offset,line.length-offset);if(n<=0)throw Error('Arena append incomplete');offset+=n}
    fs.fsyncSync(fd);
   }finally{fs.closeSync(fd)}
   const dirFd=fs.openSync(directory,'r');try{fs.fsyncSync(dirFd)}finally{fs.closeSync(dirFd)}
   return event.hash;
  });
 }
 return {append,read:()=>withExclusiveJournalLease({directory},()=>replay(read()))};
}
module.exports={openArenaJournal,replay,validOutcome,MODELS};
