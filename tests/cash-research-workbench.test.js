'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evaluateStudio,validateStudioRule}=require('../cash-research-studio');
const {createHypothesisLedger}=require('../cash-hypothesis-ledger');
const {buildBriefing,answerTopic}=require('../cash-briefing');
const t=Date.parse('2026-12-01T00:00:00Z'),iso=x=>new Date(t+x).toISOString(),hash='a'.repeat(64);
function rows(n=64){return Array.from({length:n},(_,i)=>{
 const at=i*900000+600000,end=(i+1)*900000;
 return {marketId:'KXBTC15M-STUDIO-'+String(i).padStart(6,'0'),at:iso(at),endTime:iso(end),quoteAt:iso(at-1000),feeAt:iso(at-1000),inputSha256:hash,yesAsk:.55,noAsk:.46,feeMultiplier:1,regime:i%2?'TREND':'RANGE',
 calls:{MOMENTUM_V1:{side:'NO',frozenAt:iso(at),forecastSha256:hash}},
 winner:'YES',settledAt:iso(end+1000),outcomeSha256:hash};
})}
const options=(extra={})=>({rows:rows(),rule:{model:'MOMENTUM_V1',regime:'ANY'},windowStart:iso(0),windowEnd:iso(65*900000),asOf:iso(66*900000),...extra});
test('typed Studio rejects arbitrary executable fields and holdout access',()=>{
 assert.throws(()=>validateStudioRule({model:'MOMENTUM_V1',regime:'ANY',code:'arbitrary'}));
 assert.throws(()=>evaluateStudio(options({stage:'HOLDOUT'})),/cannot consume a holdout/);
});
test('Critic records rejected development result without executing its proposed revision',()=>{
 const x=options(),before=JSON.stringify(x),out=evaluateStudio(x);
 assert.equal(out.critique.status,'REJECTED');
 assert.deepEqual(out.critique.proposedRule,{model:'MOMENTUM_V1',regime:'TREND'});
 assert.equal(out.critique.automaticRevision,false);
 assert.equal(out.realOrdersEnabled,false);
 assert.equal(JSON.stringify(x),before);
 const ledger=createHypothesisLedger({events:out.memoryEvents});
 assert.equal(ledger.get(out.memoryEvents[0].payload.id).status,'REJECTED');
});
test('regime rule preserves common denominator and counts abstentions explicitly',()=>{
 const out=evaluateStudio(options({rule:{model:'MOMENTUM_V1',regime:'TREND'}}));
 assert.equal(out.base.commonCohort,64);assert.equal(out.base.results[0].wait,32);
});
test('insufficient or malformed original evidence is not a qualified result',()=>{
 const out=evaluateStudio(options({rows:rows(1)}));
 assert.equal(out.critique.status,'INCONCLUSIVE');assert.equal(out.critique.proposedRule,null);
 const invalid=rows(1);invalid[0].calls.MOMENTUM_V1.forecastSha256='bad';
 assert.throws(()=>evaluateStudio(options({rows:invalid})),/Malformed original/);
});
const now=t+1000;
function cognition(){return {name:'CASH_COGNITIVE_CORE_V1',generatedAt:iso(1000),tradingAllowed:false,automaticOrdersEnabled:false,
 attention:[],inputs:{feeds:{Spot:'LIVE',Kalshi:'STALE'},evaluationRecords:8,overdueOutcomes:2,storage:'VOLATILE_SERVER_SESSION',auditCapacity:'AVAILABLE',collection:'DEGRADED'}}}
test('briefing answers from cached diagnostics with source timestamp and no execution',()=>{
 const b=buildBriefing(cognition(),now);
 assert.equal(b.status,'CACHED_DIAGNOSTICS');assert.match(answerTopic(b,'research').answer,/8 internally scored/);
 assert.match(answerTopic(b,'feeds').answer,/Kalshi STALE/);
 assert.equal(answerTopic(b,'risk').source.observedAt,iso(1000));assert.equal(b.signal,'WAIT');
 assert.throws(()=>answerTopic(b,'buy'));
});
test('briefing does not invent evidence for stale, future, missing or forged cognition',()=>{
 for(const x of [null,{...cognition(),generatedAt:iso(-40000)},{...cognition(),generatedAt:iso(1001)},{...cognition(),tradingAllowed:true}]){
  const b=buildBriefing(x,now);assert.equal(b.status,'UNAVAILABLE');assert.equal(b.source.observedAt,null);
  assert.equal(b.facts.research,'Experimental evaluation unavailable.');assert.equal(b.realOrdersEnabled,false);
 }
});

test('unavailable evaluation is not displayed as zero scored records',()=>{
 const b=buildBriefing({...cognition(),attention:[{id:'EVALUATION_UNKNOWN'}]},now);
 assert.equal(b.facts.research,'Experimental evaluation unavailable.');
});
