'use strict';
// Bounded isolated append-only records. Dedicated directory required; no
// migration, reset, truncation, or implicit recovery. Cooperating writers
// serialize via the existing exclusive lease. Checksums are not attestation.
const fs=require('node:fs'),path=require('node:path');
const {withExclusiveJournalLease}=require('./audit-journal-writer-lease');
const {digest}=require('./kalshi-prospective-model');
const LOCK='.shadow-journal-writer.lock',MAX_BYTES=16*1024*1024,MAX_RECORDS=4096;
function openIsolatedStore({directory,filename,validate,clock=()=>Date.now()}){
 if(!path.isAbsolute(directory||'')||!['cash-paper-net-v1.jsonl','cash-memory-v1.jsonl'].includes(filename)||typeof validate!=='function')
  throw Error('Explicit dedicated journal directory required');
 const stat=fs.lstatSync(directory);
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Unsafe isolated journal directory');
 const file=path.join(directory,filename);
 function load(){
  if(fs.readdirSync(directory).some(x=>x!==filename&&x!==LOCK))throw Error('Unexpected file in dedicated journal directory');
  let fd;
  try{fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))}
  catch(e){if(e.code==='ENOENT')return {events:[],state:validate([])};throw e}
  let raw;
  try{const s=fs.fstatSync(fd);if(!s.isFile()||s.size>MAX_BYTES)throw Error('Unsafe isolated journal file');raw=fs.readFileSync(fd,'utf8')}
  finally{fs.closeSync(fd)}
  if(Buffer.byteLength(raw)>MAX_BYTES||(raw&&!raw.endsWith('\n')))throw Error('Incomplete isolated journal');
  const events=raw?raw.slice(0,-1).split('\n').map(JSON.parse):[];
  if(events.length>MAX_RECORDS)throw Error('Isolated journal capacity reached');
  let head='GENESIS',last=-Infinity;
  for(const [i,e] of events.entries()){
   const {hash,...body}=e,at=Date.parse(e.recordedAt);
   if(e.sequence!==i+1||e.previousHash!==head||hash!==digest(body)||!Number.isFinite(at)||at<last)
    throw Error('Isolated journal integrity mismatch');
   head=hash;last=at;
  }
  return {events,state:validate(events)};
 }
 withExclusiveJournalLease({directory},load);
 return {
  read(){return withExclusiveJournalLease({directory},()=>load().state)},
  append(build){
   return withExclusiveJournalLease({directory},()=>{
    const {events,state}=load(),now=clock(),last=events.at(-1);
    if(events.length>=MAX_RECORDS||!Number.isFinite(now)||now<Date.parse(last?.recordedAt||'1970-01-01T00:00:00Z'))throw Error('Isolated journal clock or capacity blocked');
    const payload=structuredClone(build(state,now));
    const body={sequence:events.length+1,recordedAt:new Date(now).toISOString(),previousHash:last?.hash||'GENESIS',payload};
    const event={...body,hash:digest(body)},next=validate([...events,event]);
    const bytes=Buffer.from(JSON.stringify(event)+'\n');
    const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_APPEND|(fs.constants.O_NOFOLLOW||0),0o600);
    try{
     const s=fs.fstatSync(fd);if(!s.isFile()||s.size+bytes.length>MAX_BYTES)throw Error('Isolated journal capacity reached');
     let offset=0;while(offset<bytes.length){const n=fs.writeSync(fd,bytes,offset,bytes.length-offset);if(n<=0)throw Error('Incomplete isolated write');offset+=n}
     fs.fsyncSync(fd);
    }finally{fs.closeSync(fd)}
    const d=fs.openSync(directory,'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}
    return next;
   });
  }
 };
}
module.exports={openIsolatedStore};
