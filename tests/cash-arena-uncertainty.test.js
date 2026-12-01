'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pairedUncertainty}=require('../cash-arena-uncertainty');
const expiries=Array.from({length:64},(_,i)=>Date.UTC(2026,11,1)+i*900000);
test('constant paired differences yield exact identical percentiles',()=>{
 const x=pairedUncertainty({expiries,deltas:expiries.map(()=>1250)});
 assert.equal(x.status,'EXPLORATORY_RESAMPLE');assert.equal(x.meanDeltaUsd,.125);
 for(const s of x.scenarios){
  assert.equal(s.p05MeanDeltaUsd,.125);assert.equal(s.p95MeanDeltaUsd,.125);
  assert.equal(s.nonPositiveResampleFraction,0);
 }
 assert.equal(x.independentEvidenceVerified,false);
});
test('mixed results give repeatable paired block resamples without mutating inputs',()=>{
 const deltas=expiries.map((_,i)=>i%8<4?4000:-6000),before=JSON.stringify({expiries,deltas});
 const a=pairedUncertainty({expiries,deltas});
 assert.deepEqual(a,pairedUncertainty({expiries,deltas}));
 assert.equal(JSON.stringify({expiries,deltas}),before);
 assert.equal(a.meanDeltaUsd,-.1);
 for(const s of a.scenarios){
  assert.ok(s.p05MeanDeltaUsd<=s.medianMeanDeltaUsd&&s.medianMeanDeltaUsd<=s.p95MeanDeltaUsd);
  assert.ok(s.nonPositiveResampleFraction>=0&&s.nonPositiveResampleFraction<=1);
 }
});
test('zero delta versus itself never suggests improvement',()=>{
 const a=pairedUncertainty({expiries,deltas:expiries.map(()=>0)});
 for(const s of a.scenarios){assert.equal(s.p05MeanDeltaUsd,0);assert.equal(s.nonPositiveResampleFraction,1)}
});
test('small samples and gaps do not generate misleading resampling ranges',()=>{
 assert.equal(pairedUncertainty({expiries:expiries.slice(0,63),deltas:Array(63).fill(100)}).reason,'INSUFFICIENT_CHECKPOINTS_FOR_BLOCK_STRESS');
 const gap=expiries.map((x,i)=>x+(i>=32?900000:0));
 assert.equal(pairedUncertainty({expiries:gap,deltas:Array(64).fill(100)}).reason,'NONCONTIGUOUS_CHECKPOINTS');
 assert.equal(pairedUncertainty({expiries,deltas:[NaN]}).reason,'INVALID_PAIRED_SERIES');
});
