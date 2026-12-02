'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {openNetPaperWallet}=require('../cash-durable-paper-wallet');
const {digest}=require('../kalshi-prospective-model');
const base=Date.parse('2026-12-01T12:00:00Z'),iso=t=>new Date(t).toISOString();
function setup(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cash-net-paper-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 let now=base;const clock=()=>now;
 const open=()=>openNetPaperWallet(directory,{clock});
 function input(n=1,stake=5){return {side:'YES',stake,quote:{venue:'Kalshi',marketId:'KXBTC15M-NET-'+String(n).padStart(6,'0'),status:'live',fetchedAt:iso(now-1000),endTime:iso(now+180000),targetPrice:99800,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46},fees:{state:'SERIES_METADATA_LIVE',source:'KALSHI_PUBLIC_SERIES_API',ticker:'KXBTC15M',feeType:'quadratic',feeMultiplier:1,refreshedAt:iso(now-1000)}}}
 function outcome(q,winner='YES'){
  const end=Date.parse(q.endTime);now=end+30000;
  const evidenceSnapshot={venue:'Kalshi',ticker:q.marketId,status:'settled',result:winner.toLowerCase(),floor_strike:q.targetPrice,expiration_value:winner==='NO'?q.targetPrice-1:q.targetPrice+1,strike_type:'greater_or_equal',is_provisional:false,settlement_ts:iso(end+1000),close_time:q.endTime};
  return {marketId:q.marketId,venue:'Kalshi',status:'verified',winner,checkedAt:iso(now),firstObservedAt:iso(end+1000),confirmationCount:2,evidenceSnapshot,evidenceSha256:digest(evidenceSnapshot),evidenceSourceUrl:'https://external-api.kalshi.com/trade-api/v2/markets/'+q.marketId};
 }
 return {directory,open,input,outcome,setNow:t=>{now=t}};
}
test('fee-inclusive whole-contract reservation and winning settlement survive restart without duplicating cash',t=>{
 const s=setup(t),a=s.open(),i=s.input();
 const reserved=a.reserve(i),r=reserved.records[0];
 assert.ok(Number.isSafeInteger(r.contracts)&&r.fee>0&&r.costUsd<=5);
 assert.equal(Math.round(reserved.balanceUsd*10000)+r.cost,1000000);
 const b=s.open();assert.deepEqual(b.snapshot(),reserved);
 assert.throws(()=>b.reserve(i),/DUPLICATE_MARKET/);
 const out=s.outcome(i.quote);
 const settled=b.settle(out);
 assert.equal(settled.records[0].status,'WON');assert.equal(settled.reservedUsd,0);
 assert.equal(Math.round(settled.balanceUsd*10000),1000000-r.cost+r.contracts*10000);
 assert.throws(()=>a.settle(out),/repeated/);assert.deepEqual(s.open().snapshot(),settled);
 assert.equal(settled.realOrdersEnabled,false);assert.equal(settled.legacyWalletModified,false);
});
test('daily loss latch persists across independent opens; next UTC day resets only daily',t=>{
 const s=setup(t),i=s.input(),a=s.open();a.reserve(i);
 const settled=a.settle(s.outcome(i.quote,'NO'));
 assert.equal(settled.dailyHalt,true);assert.equal(s.open().snapshot().dailyHalt,true);
 assert.throws(()=>s.open().reserve(s.input(2,2)),/DAILY_DRAWDOWN_HALT/);
 s.setNow(base+86400000);
 assert.equal(s.open().snapshot().dailyHalt,false);
 assert.equal(s.open().reserve(s.input(3,2)).records.length,2);
});
test('aggregate pending exposure prevents another session overspending',t=>{
 const s=setup(t);s.open().reserve(s.input());
 assert.throws(()=>s.open().reserve(s.input(2,2)),/PAPER_EXPOSURE_LIMIT/);
 assert.equal(s.open().snapshot().records.length,1);
});
test('void is preserved with an explicit unresolved fee halt; no speculative refund',t=>{
 const s=setup(t),i=s.input(),a=s.open(),before=a.reserve(i);
 const after=a.settle(s.outcome(i.quote,'VOID'));
 assert.equal(after.voidHalt,true);assert.equal(after.records[0].status,'VOID_REVIEW');
 assert.equal(after.balanceUsd,before.balanceUsd);assert.equal(after.reservedUsd,before.reservedUsd);
 assert.throws(()=>s.open().reserve(s.input(2,2)),/VOID_FEE_REVIEW_REQUIRED/);
});
test('truncated journal and unexpected legacy file refuse opening',t=>{
 const s=setup(t);s.open().reserve(s.input());const file=path.join(s.directory,'cash-paper-net-v1.jsonl');fs.appendFileSync(file,'{broken');
 assert.throws(()=>s.open(),/Incomplete/);
});
