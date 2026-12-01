'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evaluateCandidates}=require('../cash-arena-candidates');
const now=Date.parse('2026-12-01T12:00:00Z'),iso=t=>new Date(t).toISOString(),source='Kraken BTC/USD';
function input(path=i=>100000+i*10){
 const history=Array.from({length:20},(_,i)=>({time:iso(now-(19-i)*15000),price:path(i),source}));
 return {now,spot:{status:'live',source,history,price:history.at(-1).price,fetchedAt:iso(now)},
 quote:{venue:'Kalshi',marketId:'KXBTC15M-TEST-000001',status:'live',openTime:iso(now-600000),endTime:iso(now+300000),fetchedAt:iso(now-1000),targetPrice:99800,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46}};
}
test('trend candidates share an immutable deterministic checkpoint identity',()=>{
 const x=input(),before=JSON.stringify(x),out=evaluateCandidates(x);
 assert.equal(out.status,'EXPERIMENTAL_CHECKPOINT');assert.equal(out.regime,'TREND');
 assert.equal(out.calls.MOMENTUM_V1.side,'YES');assert.equal(out.calls.REVERSION_V1.side,'WAIT');
 assert.equal(out.calls.ENSEMBLE_V1.side,'YES');assert.deepEqual(out,evaluateCandidates(x));
 assert.equal(JSON.stringify(x),before);
 for(const c of Object.values(out.calls)){assert.equal(c.frozenAt,out.at);assert.match(c.forecastSha256,/^[a-f0-9]{64}$/)}
 assert.equal(out.calibratedProbability,null);assert.equal(out.automaticPromotion,false);
 assert.deepEqual(out.missingModels,['MICROSTRUCTURE_V1']);
});
test('alternating low-volatility samples classify as range rather than momentum',()=>{
 const out=evaluateCandidates(input(i=>100000+(i%2)*5));
 assert.equal(out.regime,'RANGE');assert.equal(out.calls.MOMENTUM_V1.side,'WAIT');
});
test('high volatility takes priority over directional regime',()=>{
 const out=evaluateCandidates(input(i=>100000+(i%2)*1000));
 assert.equal(out.regime,'HIGH_VOLATILITY');
 assert.equal(out.calls.MOMENTUM_V1.side,'WAIT');assert.equal(out.calls.REVERSION_V1.side,'WAIT');
});
test('future timestamps, mixed source windows, stale quotes and unsupported source fail closed',()=>{
 for(const change of [x=>x.spot.history[0].time=iso(now+1),x=>x.spot.history[10].source='Coinbase Exchange BTC-USD',x=>x.quote.fetchedAt=iso(now-13000),x=>x.spot.source='CF Benchmarks BRTI via Kalshi read-only',x=>x.spot.history[10].price=NaN]){
  const x=input();change(x);const out=evaluateCandidates(x);
  assert.equal(out.status,'UNAVAILABLE');assert.deepEqual(out.calls,{});assert.equal(out.realOrdersEnabled,false);
 }
});
test('candidate directions do not use asks or later outcome fields',()=>{
 const a=input(),b=input();b.quote.yesAsk=.1;b.quote.noAsk=.9;b.quote.winner='NO';
 assert.deepEqual(evaluateCandidates(a).calls,evaluateCandidates(b).calls);
});
test('missing latest sample alignment does not manufacture a forecast',()=>{
 const x=input();x.spot.fetchedAt=iso(now-1);
 assert.equal(evaluateCandidates(x).reason,'LATEST_SAMPLE_TIME_MISMATCH');
});
