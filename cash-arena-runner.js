'use strict';
// Explicit local runner. Uses only public market/result feeds and a new
// dedicated directory; never loads production server or account state.
const {createMarketFeed}=require('./market-feed');
const {createVenueFeeds}=require('./venue-feeds');
const {createKalshiFeeFeed}=require('./kalshi-fees');
const {createResolver}=require('./resolution-feed');
const {evaluateCandidates}=require('./cash-arena-candidates');
const {openArenaJournal,validOutcome,MODELS}=require('./cash-arena-journal');
const {compareFrozen}=require('./cash-arena-evaluation');
const time=x=>typeof x==='string'?Date.parse(x):NaN;
function createArenaRunner({journal,quoteFeed,spotFeed,feeFeed,resultFeed,clock=()=>Date.now()}){
 let running=false,cursor=0,blocked=false;
 async function tick(){
  if(blocked)throw Error('Arena runner blocked; review journal before restart');
  if(running)return {status:'BUSY'};
  running=true;
  try{
   let state=journal.read(),captured=false,settled=0;
   const [quote,spot,fees]=await Promise.all([quoteFeed(),spotFeed(),feeFeed()]);
   const now=clock(),lead=time(quote?.endTime)-now,ft=time(fees?.refreshedAt);
   if(lead>=150000&&lead<=210000&&!state.records.has(quote.marketId)&&state.records.size<160&&
    fees?.state==='SERIES_METADATA_LIVE'&&fees.ticker==='KXBTC15M'&&fees.source==='KALSHI_PUBLIC_SERIES_API'&&
    ['quadratic','quadratic_with_maker_fees'].includes(fees.feeType)&&Number.isFinite(ft)&&ft<=now&&now-ft<=300000&&
    Number.isFinite(fees.feeMultiplier)&&fees.feeMultiplier>=0&&fees.feeMultiplier<=5){
    const c=evaluateCandidates({quote,spot,now});
    if(c.status==='EXPERIMENTAL_CHECKPOINT'){
     journal.append('FORECAST',{marketId:c.marketId,at:c.at,endTime:c.endTime,quoteAt:c.quoteAt,
      inputSha256:c.inputSha256,configSha256:c.configSha256,source:c.source,regime:c.regime,calls:c.calls,
      targetPrice:quote.targetPrice,yesAsk:quote.yesAsk,noAsk:quote.noAsk,feeAt:fees.refreshedAt,feeMultiplier:fees.feeMultiplier});
     captured=true;state=journal.read();
    }
   }
   const expired=[...state.records.values()].filter(x=>!x.outcome&&time(x.forecast.endTime)<=clock());
   const count=Math.min(3,expired.length);
   for(let i=0;i<count;i++){
    const r=expired[(cursor+i)%expired.length],out=await resultFeed(r.forecast.marketId);
    if(validOutcome(r.forecast,out,clock())){
     journal.append('OUTCOME',out);settled++;
    }
   }
   cursor=expired.length?(cursor+count)%expired.length:0;
   return {status:'OK',captured,settled,records:journal.read().records.size,realOrdersEnabled:false};
  }catch(error){blocked=true;throw error}
  finally{running=false}
 }
 return {tick};
}
function report(journal,{windowStart,windowEnd,asOf}){
 const rows=[...journal.read().records.values()].filter(({forecast:f})=>time(f.at)>=time(windowStart)&&time(f.endTime)<time(windowEnd))
  .map(({forecast:f,outcome:o})=>({...f,winner:o&&time(o.checkedAt)<=time(asOf)?o.winner:null,
   settledAt:o?.checkedAt||null,outcomeSha256:o?.evidenceSha256||null}));
 return compareFrozen({rows,models:MODELS,windowStart,windowEnd,asOf});
}
if(require.main===module){
 const [mode,directory,start,end]=process.argv.slice(2);
 (async()=>{
  if(!['collect','report'].includes(mode)||!directory)throw Error('Usage: node cash-arena-runner.js collect /absolute/dedicated-dir OR report /absolute/dedicated-dir START_ISO END_ISO');
  const journal=openArenaJournal(directory);
  if(mode==='report'){console.log(JSON.stringify(report(journal,{windowStart:start,windowEnd:end,asOf:new Date().toISOString()}),null,2));return}
  const spot=createMarketFeed(),quotes=createVenueFeeds(),fees=createKalshiFeeFeed(),resolver=createResolver();
  const runner=createArenaRunner({journal,quoteFeed:()=>quotes.query('Kalshi'),spotFeed:()=>spot.update(),feeFeed:()=>fees.query(),resultFeed:marketId=>resolver.lookup({venue:'Kalshi',marketId,slug:null})});
  let stopping=false;process.once('SIGINT',()=>{stopping=true});process.once('SIGTERM',()=>{stopping=true});
  while(!stopping){
   console.log(JSON.stringify({at:new Date().toISOString(),...await runner.tick()}));
   if(!stopping)await new Promise(resolve=>setTimeout(resolve,5000));
  }
 })().catch(error=>{console.error(JSON.stringify({at:new Date().toISOString(),status:'BLOCKED',reason:error.message,realOrdersEnabled:false}));process.exitCode=1});
}
module.exports={createArenaRunner,report};
