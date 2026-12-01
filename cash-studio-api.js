'use strict';
// Read-only Studio report endpoint, disabled unless an operator explicitly
// configures a dedicated Arena directory. No path accepted from HTTP clients.
const {evaluateStudio,validateStudioRule}=require('./cash-research-studio');
const {openArenaJournal}=require('./cash-arena-journal');
const path=require('node:path'),fs=require('node:fs');
const utc=x=>typeof x==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
function requestStudio({url,directory,legacyDirectories=[],clock=()=>Date.now(),open=openArenaJournal}={}){
 const failure=(status,reason)=>({status,body:{status:'UNAVAILABLE',reason,realOrdersEnabled:false,report:null}});
 if(!directory)return failure(503,'ARENA_READ_DIRECTORY_NOT_CONFIGURED');
 if(!path.isAbsolute(directory)||legacyDirectories.filter(Boolean).some(d=>path.resolve(d)===path.resolve(directory)))
  return failure(503,'ARENA_DIRECTORY_NOT_ISOLATED');
 let p,rule,windowStart,windowEnd,now;
 try{
  if(typeof url!=='string'||url.length>512)throw Error('Invalid URL');
  const u=new URL(url,'http://localhost');
  if(u.pathname!=='/api/studio-report')throw Error('Invalid endpoint');
  p=u.searchParams;const keys=['model','regime','start','end'];
  if([...p.keys()].length!==keys.length||!keys.every(k=>p.getAll(k).length===1))throw Error('Invalid fields');
  rule=validateStudioRule({model:p.get('model'),regime:p.get('regime')});
  windowStart=p.get('start');windowEnd=p.get('end');now=clock();
  if(!utc(windowStart)||!utc(windowEnd)||!Number.isFinite(now)||
    Date.parse(windowStart)>=Date.parse(windowEnd)||Date.parse(windowEnd)>now||
    Date.parse(windowEnd)-Date.parse(windowStart)>7*86400000)throw Error('Invalid window');
 }catch{return failure(400,'INVALID_STUDIO_REQUEST')}
 try{
  const resolved=fs.realpathSync(directory);
  // Reject aliases and nested directories on legacy research volumes.
  for(const legacy of legacyDirectories.filter(Boolean)){
   const prior=fs.realpathSync(legacy);
   const relation=path.relative(prior,resolved);
   if(relation===''||(!relation.startsWith('..'+path.sep)&&relation!=='..'&&!path.isAbsolute(relation)))
    return failure(503,'ARENA_DIRECTORY_NOT_ISOLATED');
  }
  const rows=[...open(directory).read().records.values()]
   .filter(({forecast:f})=>Date.parse(f.at)>=Date.parse(windowStart)&&Date.parse(f.endTime)<Date.parse(windowEnd))
   .map(({forecast:f,outcome:o})=>({...f,winner:o&&Date.parse(o.checkedAt)<=now?o.winner:null,settledAt:o?.checkedAt||null,outcomeSha256:o?.evidenceSha256||null}));
  const report=evaluateStudio({rows,rule,windowStart,windowEnd,asOf:new Date(now).toISOString()});
  return {status:200,body:{status:'DEVELOPMENT_REPORT',realOrdersEnabled:false,report}};
 }catch{return failure(503,'ARENA_LEDGER_OR_EVALUATION_UNAVAILABLE')}
}
module.exports={requestStudio};
