'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {compareFrozen}=require('../cash-arena-evaluation');
const base=Date.parse('2026-12-01T00:00:00Z'),iso=n=>new Date(base+n).toISOString(),hash='a'.repeat(64);
function row(i,side,winner,extra={}){
 const at=i*900000+600000,expiry=i*900000+900000;
 return {marketId:'KXBTC15M-TEST-'+String(i).padStart(6,'0'),at:iso(at),endTime:iso(expiry),quoteAt:iso(at-1000),feeAt:iso(at-2000),inputSha256:hash,yesAsk:.55,noAsk:.46,feeMultiplier:1,
 calls:{MOM:{side,frozenAt:iso(at),forecastSha256:hash}},winner,settledAt:iso(expiry+1000),outcomeSha256:hash,...extra};
}
const config=rows=>({rows,models:['MOM'],windowStart:iso(0),windowEnd:iso(10000000),asOf:iso(11000000)});
test('common cohort preserves abstentions, pending, void and missing evidence counts',()=>{
 const rows=[row(1,'YES','YES'),row(2,'YES','NO'),row(3,'WAIT','NO'),row(4,'YES',null),row(5,'NO','VOID'),row(6,'YES','YES',{feeAt:null}),row(7,'NO','NO',{calls:{}})];
 const report=compareFrozen(config(rows)),m=report.results[0];
 assert.equal(report.totalRows,7);assert.equal(report.commonCohort,3);
 assert.equal(report.pending,1);assert.equal(report.voids,1);assert.equal(report.missingCost,1);assert.equal(report.missingCalls,1);
 assert.equal(m.hits,1);assert.equal(m.misses,1);assert.equal(m.wait,1);assert.equal(m.accuracy,.5);assert.equal(m.coverage,2/3);
 assert.equal(report.independentEvidenceVerified,false);assert.equal(report.automaticPromotion,false);
 assert.equal(report.results.find(x=>x.model==='BASELINE_WAIT').returnOnCost,null);
});
test('double fees and increased slippage reduce hypothetical returns',()=>{
 const rows=[row(1,'YES','YES'),row(2,'YES','NO')],c=config(rows);
 const a=compareFrozen(c).results[0],b=compareFrozen({...c,feeStress:2,slippageCents:3}).results[0];
 assert.ok(b.estimatedNetUsd<a.estimatedNetUsd);assert.ok(b.estimatedCostUsd>a.estimatedCostUsd);
});
test('chronological cumulative drawdown is independent of input ordering',()=>{
 const rows=[row(1,'YES','YES'),row(2,'YES','NO'),row(3,'YES','NO')];
 assert.deepEqual(compareFrozen(config(rows)),compareFrozen(config([...rows].reverse())));
 assert.ok(compareFrozen(config(rows)).results[0].maxCumulativeDrawdownUsd>1);
});
test('rejects duplicate market, late inputs, future outcomes and noncontemporaneous calls',()=>{
 const r=row(1,'YES','YES');
 for(const rows of [[r,r],[{...r,quoteAt:iso(9999999)}],[{...r,settledAt:iso(12000000)}],[{...r,calls:{MOM:{...r.calls.MOM,frozenAt:iso(0)}}}],[{...r,endTime:iso(10000000)}]])
  assert.throws(()=>compareFrozen(config(rows)));
});
test('empty common cohort never claims accuracy or positive return',()=>{
 const out=compareFrozen(config([row(1,'WAIT',null)]));
 assert.equal(out.commonCohort,0);assert.ok(out.results.every(x=>x.accuracy===null&&x.coverage===null&&x.returnOnCost===null));
 assert.equal(out.realOrdersEnabled,false);
});

test('distinct contracts with overlapping fifteen-minute windows are rejected',()=>{
 const a=row(1,'YES','YES'),b=row(2,'NO','NO',{endTime:iso(2100000),settledAt:iso(2101000),at:iso(1800000),quoteAt:iso(1799000),feeAt:iso(1798000),calls:{MOM:{side:'NO',frozenAt:iso(1800000),forecastSha256:hash}}});
 assert.throws(()=>compareFrozen(config([a,b])),/Overlapping BTC15/);
});

test('Arena pairs candidate and price baseline on the same chronological checkpoints',()=>{
 const rows=Array.from({length:64},(_,i)=>row(i,'NO',i%2?'YES':'NO'));
 const result=compareFrozen({...config(rows),windowEnd:iso(65*900000),asOf:iso(66*900000)});
 assert.equal(result.commonCohort,64);
 const m=result.results[0],price=result.results.find(x=>x.model==='BASELINE_PRICE');
 assert.equal(m.uncertaintyVsPrice.status,'EXPLORATORY_RESAMPLE');
 assert.ok(Math.abs(m.uncertaintyVsPrice.meanDeltaUsd-(m.estimatedNetUsd-price.estimatedNetUsd)/64)<1e-12);
 assert.equal(price.uncertaintyVsPrice.meanDeltaUsd,0);
 assert.equal(compareFrozen(config([row(1,'YES','YES')])).results[0].uncertaintyVsPrice.status,'UNAVAILABLE');
});
