'use strict';
// Exploratory paired moving-block bootstrap. Same resampled checkpoint indices
// for the candidate and baseline, preserving local dependence within blocks.
// Not an independent holdout test, predictive probability, or formal guarantee.
const STEP=900000,REPLICATES=512,BLOCKS=[4,8],SEED=0x43a5c001;
function rng(seed){
 let s=seed>>>0;
 return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
}
function quantile(sorted,q){return sorted[Math.floor(q*(sorted.length-1))]}
function pairedUncertainty({expiries,deltas}={}){
 const unavailable=reason=>({status:'UNAVAILABLE',reason,scenarios:[],independentEvidenceVerified:false});
 if(!Array.isArray(expiries)||!Array.isArray(deltas)||expiries.length!==deltas.length||
  expiries.length>10000||!expiries.every(Number.isSafeInteger)||
  !deltas.every(x=>Number.isSafeInteger(x)&&Math.abs(x)<=30000))return unavailable('INVALID_PAIRED_SERIES');
 const n=deltas.length;
 if(n<64)return unavailable('INSUFFICIENT_CHECKPOINTS_FOR_BLOCK_STRESS');
 for(let i=1;i<n;i++)if(expiries[i]-expiries[i-1]!==STEP)return unavailable('NONCONTIGUOUS_CHECKPOINTS');
 // Prefix sums allow O(n + replicates*n/blockSize) work rather than
 // materializing all resampled paths. Integer units are 0.0001 USD.
 const prefix=[0];for(const d of deltas)prefix.push(prefix.at(-1)+d);
 const meanUsd=prefix[n]/n/10000;
 const scenarios=BLOCKS.map(blockLength=>{
  const random=rng(SEED),values=[];
  for(let b=0;b<REPLICATES;b++){
   let remaining=n,total=0;
   while(remaining>0){
    const length=Math.min(blockLength,remaining);
    const start=Math.floor(random()*(n-length+1));
    total+=prefix[start+length]-prefix[start];remaining-=length;
   }
   values.push(total/n/10000);
  }
  values.sort((a,b)=>a-b);
  return {blockLength,replicates:REPLICATES,p05MeanDeltaUsd:quantile(values,.05),
   medianMeanDeltaUsd:quantile(values,.5),p95MeanDeltaUsd:quantile(values,.95),
   nonPositiveResampleFraction:values.filter(x=>x<=0).length/REPLICATES};
 });
 return {status:'EXPLORATORY_RESAMPLE',checkpoints:n,meanDeltaUsd:meanUsd,seed:SEED,scenarios,
  independentEvidenceVerified:false,
  caveat:'Empirical paired resample percentiles, not calibrated probabilities or a formal confidence interval. Assumes local stationarity and only contiguous eligible checkpoints; selection bias and longer dependence remain possible.'};
}
module.exports={pairedUncertainty};
