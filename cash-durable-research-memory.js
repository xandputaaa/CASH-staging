'use strict';
// Durable development-only workflow. Keep each full report with its registered
// hypothesis and result. No holdout access, new orders or automatic revisions.
const {openIsolatedStore}=require('./cash-isolated-event-store');
const {createHypothesisLedger,fingerprint}=require('./cash-hypothesis-ledger');
const {evaluateStudio,validateStudioRule}=require('./cash-research-studio');
const time=x=>typeof x==='string'?Date.parse(x):NaN;
function applyBundle(ledger,bundle,at,priorReports){
 if(bundle?.type!=='DEVELOPMENT_REPORT'||bundle.report?.version!=='CASH_STUDIO_DEV_V1'||
  bundle.report.stage!=='DEVELOPMENT'||bundle.report.realOrdersEnabled!==false||
  bundle.report.automaticPromotion!==false||bundle.report.critique?.automaticRevision!==false||
  bundle.report.critique?.holdoutConsumed!==false)throw Error('Invalid development report');
 const r=bundle.report;
 if(!Array.isArray(r.memoryEvents)||r.memoryEvents.length!==2||
  r.memoryEvents[0]?.type!=='REGISTER'||r.memoryEvents[1]?.type!=='RESULT')throw Error('Invalid report Memory bundle');
 // Verify the original standalone registration and evidence before adding
 // them to the persistent ledger with its own sequence and prior hash.
 const standalone=createHypothesisLedger({events:r.memoryEvents});
 const id=r.memoryEvents[0].payload.id,original=standalone.get(id),plan=original?.plan;
 const status=r.critique.status,reason=r.critique.reason;
 if(!plan||plan.stage!=='DEVELOPMENT'||original.status!==status||original.result.reason!==reason||
  original.result.evidenceSha256!==fingerprint({base:r.base,stressed:r.stressed,status,reason})||
  fingerprint(plan.strategy)!==fingerprint({version:'CASH_STUDIO_V1',...validateStudioRule(r.rule)})||
  time(r.base.asOf)>at||!Number.isFinite(time(r.base.asOf))||
  plan.partitionSha256!==fingerprint({windowStart:r.base.windowStart,windowEnd:r.base.windowEnd}))
  throw Error('Report evidence does not match registered hypothesis');
 if(bundle.parentId!==null){
  const parent=priorReports.get(bundle.parentId),prior=ledger.get(bundle.parentId);
  if(!parent||prior?.status!=='REJECTED'||!parent.critique.proposedRule||
    fingerprint(parent.critique.proposedRule)!==fingerprint(r.rule)||
    time(r.base.windowStart)<time(parent.base.windowEnd))
   throw Error('Revision requires one prior review suggestion and a fresh subsequent development window');
 }
 const registration=ledger.register({...plan,parentId:bundle.parentId});
 ledger.result({id:registration.payload.id,status,evidenceSha256:original.result.evidenceSha256,reason});
 priorReports.set(registration.payload.id,structuredClone(r));
}
function replayMemory(events){
 let at=0;
 const ledger=createHypothesisLedger({clock:()=>at}),reports=new Map();
 for(const e of events){at=time(e.recordedAt);applyBundle(ledger,e.payload,at,reports)}
 return {ledger,reports};
}
function openResearchMemory(directory,{clock=()=>Date.now()}={}){
 const store=openIsolatedStore({directory,filename:'cash-memory-v1.jsonl',validate:replayMemory,clock});
 return {
  evaluate(options,{parentId=null}={}){
   const report=evaluateStudio(options);
   const next=store.append(()=>({type:'DEVELOPMENT_REPORT',parentId,report}));
   const id=report.memoryEvents[0].payload.id;
   return {id,report,record:next.ledger.get(id),memory:next.ledger.snapshot(),durable:true,realOrdersEnabled:false};
  },
  snapshot(){
   const s=store.read();return {...s.ledger.snapshot(),durable:true,reports:s.reports.size};
  },
  get(id){const s=store.read();return {record:s.ledger.get(id),report:s.reports.get(id)||null}},
  export(){const s=store.read();return {events:s.ledger.export(),reports:[...s.reports.entries()].map(([id,report])=>({id,report})),realOrdersEnabled:false}}
 };
}
module.exports={openResearchMemory,replayMemory};
