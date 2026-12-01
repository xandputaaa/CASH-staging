'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openArenaJournal}=require('../cash-arena-journal');
const {createArenaRunner,report}=require('../cash-arena-runner');
const {digest}=require('../kalshi-prospective-model');
const base=Date.parse('2026-12-01T12:00:00Z'),iso=t=>new Date(t).toISOString(),source='Kraken BTC/USD',id='KXBTC15M-TEST-000001',expiry=base+180000;
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cash-arena-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let now=base,outcome=null;
 const clock=()=>now;
 const quoteFeed=async()=>({venue:'Kalshi',marketId:id,status:'live',openTime:iso(expiry-900000),endTime:iso(expiry),fetchedAt:iso(now-1000),targetPrice:99800,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46});
 const spotFeed=async()=>{const history=Array.from({length:20},(_,i)=>({time:iso(now-(19-i)*15000),price:100000+i*10,source}));return {status:'live',source,history,price:history.at(-1).price,fetchedAt:iso(now)}};
 const feeFeed=async()=>({state:'SERIES_METADATA_LIVE',source:'KALSHI_PUBLIC_SERIES_API',ticker:'KXBTC15M',feeType:'quadratic',feeMultiplier:1,refreshedAt:iso(now-1000)});
 const resultFeed=async()=>outcome;
 const open=()=>openArenaJournal(dir,{clock});
 const runner=()=>createArenaRunner({journal:open(),quoteFeed,spotFeed,feeFeed,resultFeed,clock});
 function settle(){
  now=expiry+30000;
  const evidenceSnapshot={venue:'Kalshi',ticker:id,status:'settled',result:'yes',floor_strike:99800,expiration_value:99900,strike_type:'greater_or_equal',is_provisional:false,settlement_ts:iso(expiry+1000),close_time:iso(expiry)};
  outcome={marketId:id,venue:'Kalshi',status:'verified',winner:'YES',checkedAt:iso(now),firstObservedAt:iso(expiry+1000),confirmationCount:2,evidenceSnapshot,evidenceSha256:digest(evidenceSnapshot),evidenceSourceUrl:'https://external-api.kalshi.com/trade-api/v2/markets/'+id};
  return outcome;
 }
 return {dir,open,runner,settle,setNow:x=>{now=x}};
}
test('capture persists once, reopens, settles and evaluates a matched cohort',async t=>{
 const s=setup(t),a=s.runner();assert.equal((await a.tick()).captured,true);
 const frozen=s.open().read().records.get(id).forecast;
 const b=s.runner();assert.equal((await b.tick()).captured,false);
 s.settle();assert.equal((await b.tick()).settled,1);
 const state=s.open().read();assert.deepEqual(state.records.get(id).forecast,frozen);
 assert.equal(state.records.get(id).outcome.winner,'YES');
 const r=report(s.open(),{windowStart:iso(base-1),windowEnd:iso(expiry+1),asOf:iso(expiry+30000)});
 assert.equal(r.commonCohort,1);assert.equal(r.realOrdersEnabled,false);
 assert.equal((await s.runner().tick()).settled,0);
});
test('missed capture window does not backfill forecasts',async t=>{
 const s=setup(t);s.setNow(expiry+1);
 assert.equal((await s.runner().tick()).captured,false);assert.equal(s.open().read().records.size,0);
});
test('contradictory outcome cannot mutate the frozen record',async t=>{
 const s=setup(t);await s.runner().tick();const out=s.settle();out.evidenceSnapshot.expiration_value=99700;out.evidenceSha256=digest(out.evidenceSnapshot);
 assert.equal((await s.runner().tick()).settled,0);assert.equal(s.open().read().records.get(id).outcome,null);
});
test('existing non-Arena directory or truncated ledger refuses startup',async t=>{
 const s=setup(t);const other=path.join(s.dir,'shadow-events.jsonl');fs.writeFileSync(other,'untouched');
 assert.throws(()=>s.open(),/isolated ledger/);assert.equal(fs.readFileSync(other,'utf8'),'untouched');
 fs.unlinkSync(other);await s.runner().tick();const file=path.join(s.dir,'arena-prospective-v1.jsonl');fs.appendFileSync(file,'{broken');
 assert.throws(()=>s.open(),/Truncated/);
});
