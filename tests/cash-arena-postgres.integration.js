'use strict';
const {Client}=require('pg'),assert=require('node:assert/strict');
const {createArenaPostgres}=require('../cash-arena-postgres');
const {createSqlArenaRunner,sqlReport}=require('../cash-arena-postgres-runner');
const {digest}=require('../kalshi-prospective-model');
const base=Date.parse('2026-12-01T12:00:00Z'),iso=t=>new Date(t).toISOString(),source='Kraken BTC/USD';
async function main(){
 if(process.env.CASH_DISPOSABLE_DB_TEST!=='1'||process.env.PGDATABASE!=='journal_test'||process.env.PGHOST!=='localhost')throw Error('Disposable DB only');
 const a=new Client(),b=new Client();await a.connect();await b.connect();
 try{
  let now=base,day=0,outcome=null;
  const clock=()=>now,id=()=> 'KXBTC15M-SQLARENA-'+String(day).padStart(6,'0'),expiry=()=>base+day*86400000+180000;
  const quoteFeed=async()=>({venue:'Kalshi',marketId:id(),status:'live',openTime:iso(expiry()-900000),endTime:iso(expiry()),fetchedAt:iso(now-1000),targetPrice:99800,targetSource:'KALSHI_FLOOR_STRIKE',strikeType:'greater_or_equal',tieGoesToYes:true,contractRuleStatus:'BRTI_60S_RULE_TEXT_PRESENT',yesAsk:.55,noAsk:.46});
  const spotFeed=async()=>{const history=Array.from({length:20},(_,i)=>({time:iso(now-(19-i)*15000),price:100000+i*10,source}));return {status:'live',source,history,price:history.at(-1).price,fetchedAt:iso(now)}};
  const feeFeed=async()=>({state:'SERIES_METADATA_LIVE',source:'KALSHI_PUBLIC_SERIES_API',ticker:'KXBTC15M',feeType:'quadratic',feeMultiplier:1,refreshedAt:iso(now-1000)});
  const make=client=>{const journal=createArenaPostgres({client,clock});return {journal,runner:createSqlArenaRunner({journal,quoteFeed,spotFeed,feeFeed,resultFeed:async()=>outcome,clock})}};
  const first=make(a);assert.equal((await first.runner.tick()).captured,true);
  const original=(await a.query("SELECT original_event FROM cash_research_events_v2 WHERE lane_model='arena:v1' AND event_type='FORECAST' AND market_id=$1",[id()])).rows[0].original_event;
  const restored=make(b);assert.equal((await restored.runner.tick()).captured,false);
  now=expiry()+30000;
  const evidenceSnapshot={venue:'Kalshi',ticker:id(),status:'settled',result:'yes',floor_strike:99800,expiration_value:99900,strike_type:'greater_or_equal',is_provisional:false,settlement_ts:iso(expiry()+1000),close_time:iso(expiry())};
  outcome={marketId:id(),venue:'Kalshi',status:'verified',winner:'YES',checkedAt:iso(now),firstObservedAt:iso(expiry()+1000),confirmationCount:2,evidenceSnapshot,evidenceSha256:digest(evidenceSnapshot),evidenceSourceUrl:'https://external-api.kalshi.com/trade-api/v2/markets/'+id()};
  assert.equal((await restored.runner.tick()).settled,1);
  const historical=await sqlReport(restored.journal,{windowStart:iso(base-1),windowEnd:iso(expiry()+1),asOf:iso(expiry()+10)});
  assert.equal(historical.pending,1);assert.equal(historical.commonCohort,0);
  const report=await sqlReport(restored.journal,{windowStart:iso(base-1),windowEnd:iso(expiry()+1),asOf:iso(now)});
  assert.equal(report.commonCohort,1);assert.equal(report.realOrdersEnabled,false);
  assert.equal((await b.query("SELECT original_event FROM cash_research_events_v2 WHERE lane_model='arena:v1' AND event_type='FORECAST' AND market_id=$1",[id()])).rows[0].original_event,original);
  day=1;now=base+86400000;outcome=null;
  assert.equal((await make(a).runner.tick()).captured,true);
  const count=await a.query("SELECT COUNT(DISTINCT stream) AS n FROM cash_research_events_v2 WHERE lane_model='arena:v1' AND market_id LIKE 'KXBTC15M-SQLARENA-%'");
  assert.equal(Number(count.rows[0].n),2);
  const duplicate=createArenaPostgres({client:b,clock});const p=JSON.parse(original).payload;
  await assert.rejects(duplicate.record('FORECAST',p),/already frozen/);assert.equal(duplicate.blocked,true);
  console.log('Arena SQL capture, restart, settlement, historical cutoff, original bytes, UTC day rollover and duplicate protection passed');
 }finally{await a.end();await b.end()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
