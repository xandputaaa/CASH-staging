'use strict';
// PAPER ONLY. Reads the existing live-paper ledger; does not alter cash,
// sizing, payout arithmetic, orders or settlement. Local records are not
// independently authenticated. Money values are the simulator's gross values.
(function(){
 const DEFAULT_POLICY=Object.freeze({dailyDrawdownPct:2,maxDrawdownPct:8,maxExposurePct:5});
 const near=(a,b)=>Math.abs(a-b)<=1e-6;
 const finite=n=>typeof n==='number'&&Number.isFinite(n);
 const money=n=>finite(n)&&n>=0;
 function assessPaperEntry({balance,entries,stake,marketId,venue,now=Date.now(),policy=DEFAULT_POLICY}={}){
  const reasons=[];
  const blocked=reason=>({allowed:false,reasons:[reason],mode:'PAPER_ONLY',realOrdersEnabled:false,metrics:null});
  if(!finite(now)||!Number.isFinite(new Date(now).getTime())||!policy||
   !['dailyDrawdownPct','maxDrawdownPct','maxExposurePct'].every(k=>finite(policy[k])&&policy[k]>0&&policy[k]<=100))return blocked('INVALID_RISK_POLICY_OR_CLOCK');
  if(!money(balance)||!finite(stake)||stake<=0||!Array.isArray(entries)||entries.length>150||
   !['Kalshi','Polymarket'].includes(venue)||typeof marketId!=='string'||!marketId)return blocked('INVALID_PAPER_STATE');
  const ids=new Set(),events=new Map();let pending=0,realized=100;
  const day=new Date(now).toISOString().slice(0,10);
  for(const e of entries){
   const placed=Date.parse(e?.placedAt),end=Date.parse(e?.endTime);
   if(!e||!Number.isSafeInteger(e.id)||e.id<1||ids.has(e.id)||!['Kalshi','Polymarket'].includes(e.venue)||
    typeof e.marketId!=='string'||!e.marketId||!finite(e.stake)||e.stake<=0||
    !finite(e.price)||e.price<=0||e.price>=1||!finite(e.units)||!near(e.units,e.stake/e.price)||
    !finite(placed)||placed>now||!finite(end)||end<=placed)return blocked('PAPER_LEDGER_INVALID');
   ids.add(e.id);
   if(e.status==='PENDING'){
    if(e.payout!=null||e.net!=null||e.settledAt!=null)return blocked('PAPER_LEDGER_INVALID');
    pending+=e.stake;
    if(e.venue===venue&&e.marketId===marketId)reasons.push('SAME_CONTRACT_ALREADY_PENDING');
    continue;
   }
   const at=Date.parse(e.settledAt);
   if(!['WON','LOST','VOID'].includes(e.status)||!finite(at)||at<end||at>now||
    !money(e.payout)||!finite(e.net)||!near(e.net,e.payout-e.stake)||
    !near(e.payout,e.status==='WON'?e.units:e.status==='VOID'?e.stake:0))return blocked('PAPER_LEDGER_INVALID');
   events.set(at,(events.get(at)||0)+e.net);realized+=e.net;
  }
  if(!near(balance+pending,realized))return blocked('PAPER_BALANCE_RECONCILIATION_FAILED');
  let equity=100,peak=100,dayPeak=null,maxDrawdown=0,dailyDrawdown=0;
  for(const [at,net] of [...events].sort((a,b)=>a[0]-b[0])){
   const date=new Date(at).toISOString().slice(0,10);
   if(date===day&&dayPeak===null)dayPeak=equity;
   equity+=net;
   if(equity< -1e-6)return blocked('PAPER_LEDGER_NEGATIVE_EQUITY');
   peak=Math.max(peak,equity);
   maxDrawdown=Math.max(maxDrawdown,100*(peak-equity)/peak);
   if(date===day){
    dayPeak=Math.max(dayPeak,equity);
    dailyDrawdown=Math.max(dailyDrawdown,dayPeak>0?100*(dayPeak-equity)/dayPeak:100);
   }
  }
  if(dailyDrawdown+1e-9>=policy.dailyDrawdownPct)reasons.push('DAILY_DRAWDOWN_HALT');
  if(maxDrawdown+1e-9>=policy.maxDrawdownPct)reasons.push('HISTORICAL_DRAWDOWN_HALT');
  if(stake>balance+1e-9)reasons.push('INSUFFICIENT_PAPER_CASH');
  const exposure=realized>0?100*(pending+stake)/realized:null;
  if(exposure===null||exposure>policy.maxExposurePct+1e-9)reasons.push('PAPER_EXPOSURE_LIMIT');
  return {allowed:reasons.length===0,reasons:[...new Set(reasons)],mode:'PAPER_ONLY',realOrdersEnabled:false,
   metrics:{realizedEquity:realized,pendingStake:pending,projectedExposurePct:exposure,dailyDrawdownPct:dailyDrawdown,maxDrawdownPct:maxDrawdown,dayUtc:day}};
 }
 const api={assessPaperEntry,DEFAULT_POLICY};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else if(typeof window!=='undefined')window.CASHPaperGuardian=Object.freeze(api);
})();
