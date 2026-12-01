'use strict';
// Offline hypothesis ledger foundation. No disk/network access, order execution,
// model promotion or production migration. Callers must persist original events
// using a separately approved durable adapter.
const {createHash}=require('node:crypto');
const HEX=/^[a-f0-9]{64}$/;
const MAX_EVENTS=10000,MAX_REVISIONS=3;
const digest=s=>createHash('sha256').update(s).digest('hex');
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
function canonical(value,depth=0,budget={nodes:0}){
 if(++budget.nodes>4096||depth>12)throw Error('Configuration exceeds bounds');
 if(value===null||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(typeof value==='string'&&value.length<=4096)return JSON.stringify(value);
 if(Array.isArray(value)){
  if(value.length>256)throw Error('Array exceeds bounds');
  return '['+Array.from(value,x=>canonical(x,depth+1,budget)).join(',')+']';
 }
 if(!plain(value))throw Error('Only bounded plain JSON is supported');
 const keys=Object.keys(value).sort();
 if(keys.length>128||keys.some(k=>k.length>128||['__proto__','constructor','prototype'].includes(k)))throw Error('Invalid configuration keys');
 return '{'+keys.map(k=>JSON.stringify(k)+':'+canonical(value[k],depth+1,budget)).join(',')+'}';
}
function fingerprint(value){const text=canonical(value);if(Buffer.byteLength(text)>65536)throw Error('Configuration exceeds byte bound');return digest(text)}
function copy(value){return JSON.parse(canonical(value))}
function exactKeys(obj,keys){
 if(!plain(obj)||Object.keys(obj).length!==keys.length||!keys.every(k=>Object.hasOwn(obj,k)))throw Error('Unexpected ledger fields');
}
function validatePlan(p){
 exactKeys(p,['strategy','datasetSha256','protocolSha256','partitionSha256','stage','parentId']);
 if(!plain(p.strategy)||!Object.keys(p.strategy).length||
  ![p.datasetSha256,p.protocolSha256,p.partitionSha256].every(x=>typeof x==='string'&&HEX.test(x))||
  !['DEVELOPMENT','HOLDOUT'].includes(p.stage)||
  !(p.parentId===null||typeof p.parentId==='string'&&HEX.test(p.parentId)))throw Error('Invalid research plan');
 fingerprint(p.strategy);
 return fingerprint({strategy:p.strategy,datasetSha256:p.datasetSha256,protocolSha256:p.protocolSha256,partitionSha256:p.partitionSha256,stage:p.stage});
}
function createHypothesisLedger({events=[],clock=()=>Date.now()}={}){
 if(!Array.isArray(events)||events.length>MAX_EVENTS||typeof clock!=='function')throw Error('Invalid ledger inputs');
 const history=[],records=new Map(),seen=new Set(),holdouts=new Set();
 let head='GENESIS',lastAt=-Infinity;
 function apply(event){
  if(history.length>=MAX_EVENTS)throw Error('Ledger capacity reached');
  exactKeys(event,['sequence','recordedAt','type','payload','previousHash','hash']);
  const {hash,...body}=event,at=Date.parse(body.recordedAt);
  if(body.sequence!==history.length+1||body.previousHash!==head||!Number.isFinite(at)||at<lastAt||
     typeof hash!=='string'||hash!==fingerprint(body))throw Error('Hypothesis ledger integrity mismatch');
  const p=body.payload;
  if(body.type==='REGISTER'){
   exactKeys(p,['id','plan']);
   const id=validatePlan(p.plan);
   if(p.id!==id||seen.has(id))throw Error('Duplicate research identity');
   const plan=p.plan,parent=plan.parentId===null?null:records.get(plan.parentId);
   if(plan.parentId!==null&&!parent)throw Error('Unknown parent hypothesis');
   // A revealed holdout must not be used as revision feedback. New hypotheses
   // may use new partitions; disjointness is an external evidence requirement.
   if(parent&&(parent.status!=='REJECTED'||parent.plan.stage!=='DEVELOPMENT'||
       parent.revision>=MAX_REVISIONS||plan.stage!=='DEVELOPMENT'))throw Error('Revision not permitted');
   if(parent&&parent.childId!==null)throw Error('Parent already has a revision');
   const holdoutKey=plan.datasetSha256+':'+plan.partitionSha256;
   if(plan.stage==='HOLDOUT'&&holdouts.has(holdoutKey))throw Error('Holdout already reserved');
   if(plan.stage==='DEVELOPMENT'&&holdouts.has(holdoutKey))throw Error('Holdout cannot be reused for development');
   if(plan.stage==='HOLDOUT'&&[...records.values()].some(x=>x.plan.datasetSha256===plan.datasetSha256&&x.plan.partitionSha256===plan.partitionSha256))throw Error('Partition already used');
   const record={id,plan:copy(plan),revision:parent?parent.revision+1:0,childId:null,status:'REGISTERED',result:null};
   if(parent)parent.childId=id;
   records.set(id,record);seen.add(id);
   if(plan.stage==='HOLDOUT')holdouts.add(holdoutKey);
  }else if(body.type==='RESULT'){
   exactKeys(p,['id','status','evidenceSha256','reason']);
   const record=records.get(p.id);
   if(!record||record.status!=='REGISTERED'||!['REJECTED','COMPLETED','INCONCLUSIVE'].includes(p.status)||
    typeof p.evidenceSha256!=='string'||!HEX.test(p.evidenceSha256)||
    typeof p.reason!=='string'||!p.reason.trim()||p.reason.length>1024)throw Error('Invalid or duplicate research result');
   record.status=p.status;record.result=copy(p);
  }else throw Error('Unknown hypothesis event');
  history.push(copy(event));head=hash;lastAt=at;
 }
 for(const event of events)apply(copy(event));
 function append(type,payload){
  const at=clock();
  if(!Number.isFinite(at))throw Error('Invalid ledger clock');
  const body={sequence:history.length+1,recordedAt:new Date(at).toISOString(),type,payload:copy(payload),previousHash:head};
  const event={...body,hash:fingerprint(body)};
  apply(event);return copy(event);
 }
 return {
  register(plan){const id=validatePlan(plan);return append('REGISTER',{id,plan})},
  result(result){return append('RESULT',result)},
  get(id){const r=records.get(id);return r?copy(r):null},
  export(){return history.map(x=>copy(x))},
  snapshot(){return {version:'CASH_HYPOTHESIS_LEDGER_V1',headHash:head,events:history.length,hypotheses:records.size,holdoutsReserved:holdouts.size,maxRevisions:MAX_REVISIONS,durable:false,independentAttestation:false,automaticPromotion:false,realOrdersEnabled:false}}
 };
}
module.exports={createHypothesisLedger,fingerprint};
