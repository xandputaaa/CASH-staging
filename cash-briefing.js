'use strict';
// Deterministic, source-linked briefing and bounded question answering.
// Reads only cached cognition; never uses a language model or fabricates data.
const TOPICS=Object.freeze(['overview','feeds','risk','research','storage']);
function buildBriefing(cognition,now=Date.now()){
 const t=Date.parse(cognition?.generatedAt);
 const valid=Number.isFinite(now)&&Number.isFinite(t)&&t<=now&&now-t<=30000&&
  cognition.name==='CASH_COGNITIVE_CORE_V1'&&cognition.tradingAllowed===false&&
  cognition.automaticOrdersEnabled===false&&cognition.inputs&&typeof cognition.inputs==='object';
 const input=valid?cognition.inputs:{},known=(x,allowed)=>allowed.includes(x)?x:'UNKNOWN';
 const count=x=>valid&&Number.isSafeInteger(x)&&x>=0?x:null;
 const feeds=['LIVE','PARTIAL','STALE','OFFLINE'];
 const states={spot:known(input.feeds?.Spot,feeds),kalshi:known(input.feeds?.Kalshi,feeds)};
 const storage=known(input.storage,['VOLATILE_SERVER_SESSION','FILESYSTEM_JOURNAL_UNVERIFIED']);
 const capacity=known(input.auditCapacity,['AVAILABLE','NEAR_LIMIT','CAPTURE_BLOCKED']);
 const evaluationKnown=valid&&Array.isArray(cognition.attention)&&!cognition.attention.some(x=>x?.id==='EVALUATION_UNKNOWN');
 const evidence=evaluationKnown?count(input.evaluationRecords):null,overdue=evaluationKnown?count(input.overdueOutcomes):null;
 const collection=known(input.collection,['COLLECTING','DEGRADED','NO_ELIGIBLE_QUOTES','STALLED','NOT_STARTED']);
 const source={endpoint:'/api/cognition',observedAt:valid?cognition.generatedAt:null};
 const facts={
  overview:'Spot: '+states.spot+'; Kalshi: '+states.kalshi+'; collection: '+collection+'.',
  feeds:'Cached feed states are spot '+states.spot+' and Kalshi '+states.kalshi+'. A live state alone does not establish an executable quote.',
  risk:'WAIT: independent qualification and executable net edge are not established. Automated orders are disabled.',
  research:evidence===null?'Experimental evaluation unavailable.':evidence+' internally scored experimental observations; '+(overdue===null?'unknown':overdue)+' overdue outcomes. Not independently qualified.',
  storage:'Existing shadow storage: '+storage+'; audit capacity: '+capacity+'. Arena and Journal V2 production activation are not established by this report.'
 };
 return {version:'CASH_BRIEFING_V1',status:valid?'CACHED_DIAGNOSTICS':'UNAVAILABLE',source,
  facts,independentQualificationVerified:false,realOrdersEnabled:false,signal:'WAIT'};
}
function answerTopic(briefing,topic){
 if(!TOPICS.includes(topic))throw Error('Unsupported question topic');
 return {topic,answer:briefing.facts[topic],source:briefing.source,status:briefing.status,
  realOrdersEnabled:false,automaticPromotion:false};
}
module.exports={buildBriefing,answerTopic,TOPICS};
