'use strict';
// Explicit paper-research worker using the Journal V2 Arena lane. No schema
// creation, production migration, account calls, order API or auto-promotion.
const {createArenaPostgres}=require('./cash-arena-postgres');
const {evaluateCandidates}=require('./cash-arena-candidates');
const {validOutcome,MODELS}=require('./cash-arena-journal');
const {compareFrozen}=require('./cash-arena-evaluation');
const time=x=>typeof x==='string'?Date.parse(x):NaN;
function createSqlArenaRunner({journal,quoteFeed,spotFeed,feeFeed,resultFeed,clock=()=>Date.now()}){
 let busy=false,blocked=false,cursor='';
 async function tick(){
  if(blocked)throw Error('SQL Arena blocked; reconcile before restart');
  if(busy)return {status:'BUSY',realOrdersEnabled:false};
  busy=true;
  try{
   const [quote,spot,fees]=await Promise.all([quoteFeed(),spotFeed(),feeFeed()]);
   const now=clock(),lead=time(quote?.endTime)-now,ft=time(fees?.refreshedAt);
   let captured=false,settled=0;
   if(lead>=150000&&lead<=210000&&fees?.state==='SERIES_METADATA_LIVE'&&
    fees.ticker==='KXBTC15M'&&fees.source==='KALSHI_PUBLIC_SERIES_API'&&
    ['quadratic','quadratic_with_maker_fees'].includes(fees.feeType)&&Number.isFinite(ft)&&ft<=now&&now-ft<=300000&&
    Number.isFinite(fees.feeMultiplier)&&fees.feeMultiplier>=0&&fees.feeMultiplier<=5){
    const c=evaluateCandidates({quote,spot,now});
    if(c.status==='EXPERIMENTAL_CHECKPOINT'&&!await journal.hasForecast(c.marketId)){
     await journal.record('FORECAST',{marketId:c.marketId,at:c.at,endTime:c.endTime,quoteAt:c.quoteAt,
      inputSha256:c.inputSha256,configSha256:c.configSha256,source:c.source,regime:c.regime,calls:c.calls,
      targetPrice:quote.targetPrice,yesAsk:quote.yesAsk,noAsk:quote.noAsk,feeAt:fees.refreshedAt,feeMultiplier:fees.feeMultiplier});
     captured=true;
    }
   }
   const page=await journal.pending({limit:3,after:cursor,now:clock()});
   cursor=page.next;
   for(const f of page.forecasts){
    const o=await resultFeed(f.marketId);
    if(validOutcome(f,o,clock())){await journal.record('OUTCOME',o);settled++}
   }
   return {status:'OK',captured,settled,realOrdersEnabled:false};
  }catch(e){blocked=true;throw e}finally{busy=false}
 }
 return {tick};
}
async function sqlReport(journal,{windowStart,windowEnd,asOf}){
 const state=await journal.readWindow({windowStart,windowEnd,asOf});
 const rows=[...state.records.values()].map(({forecast:f,outcome:o})=>({...f,
  winner:o&&time(o.checkedAt)<=time(asOf)?o.winner:null,settledAt:o?.checkedAt||null,outcomeSha256:o?.evidenceSha256||null}));
 return compareFrozen({rows,models:MODELS,windowStart,windowEnd,asOf});
}
if(require.main===module){
 (async()=>{
  const [mode,start,end]=process.argv.slice(2);
  if(!['collect','report'].includes(mode)||process.env.CASH_ARENA_SQL_OPT_IN!=='1')throw Error('Explicit SQL Arena opt-in required');
  // Use an operator-provided dedicated role and pre-existing schema only.
  // pg reads its standard environment configuration; never log it.
  const {Client}=require('pg');
  const client=new Client({connectionTimeoutMillis:5000,statement_timeout:5000,lock_timeout:2000});
  await client.connect();
  try{
   const journal=createArenaPostgres({client});
   if(mode==='report'){console.log(JSON.stringify(await sqlReport(journal,{windowStart:start,windowEnd:end,asOf:new Date().toISOString()}),null,2));return}
   const {createMarketFeed}=require('./market-feed'),{createVenueFeeds}=require('./venue-feeds'),
    {createKalshiFeeFeed}=require('./kalshi-fees'),{createResolver}=require('./resolution-feed');
   const spot=createMarketFeed(),quotes=createVenueFeeds(),fees=createKalshiFeeFeed(),resolver=createResolver();
   const runner=createSqlArenaRunner({journal,quoteFeed:()=>quotes.query('Kalshi'),spotFeed:()=>spot.update(),
    feeFeed:()=>fees.query(),resultFeed:marketId=>resolver.lookup({venue:'Kalshi',marketId,slug:null})});
   let stopping=false;process.once('SIGINT',()=>{stopping=true});process.once('SIGTERM',()=>{stopping=true});
   while(!stopping){
    console.log(JSON.stringify({at:new Date().toISOString(),...await runner.tick()}));
    if(!stopping)await new Promise(resolve=>setTimeout(resolve,5000));
   }
  }finally{await client.end()}
 })().catch(()=>{console.error('Arena SQL worker blocked; review connection, schema and journal integrity without resetting records.');process.exitCode=1});
}
module.exports={createSqlArenaRunner,sqlReport};
