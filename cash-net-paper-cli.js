'use strict';
// Explicit local paper simulator commands. All quotes and resolutions use
// public feeds. Nothing accesses a broker balance, credentials or orders.
const {openNetPaperWallet}=require('./cash-durable-paper-wallet');
const {createVenueFeeds}=require('./venue-feeds');
const {createKalshiFeeFeed}=require('./kalshi-fees');
const {createResolver}=require('./resolution-feed');
const ID=/^KXBTC15M-[A-Za-z0-9-]{6,70}$/;
async function main(){
 const [mode,directory,marketId,side,stake]=process.argv.slice(2);
 if(process.env.CASH_NET_PAPER_OPT_IN!=='1'||!['snapshot','reserve','settle'].includes(mode))
  throw Error('Explicit isolated paper simulator opt-in required');
 const wallet=openNetPaperWallet(directory);
 if(mode==='snapshot')return wallet.snapshot();
 if(!ID.test(marketId||''))throw Error('Exact Kalshi BTC15 market ID required');
 if(mode==='reserve'){
  if(!['YES','NO'].includes(side)||!['2','5','10'].includes(stake))throw Error('Explicit side and existing stake budget required');
  const [quote,fees]=await Promise.all([createVenueFeeds().query('Kalshi'),createKalshiFeeFeed().query()]);
  if(quote.marketId!==marketId)throw Error('Contract changed; no simulated position recorded');
  return wallet.reserve({quote,fees,side,stake:Number(stake)});
 }
 const pending=wallet.snapshot().records.find(x=>x.marketId===marketId&&x.status==='PENDING');
 if(!pending||Date.parse(pending.endTime)>Date.now())throw Error('No expired pending paper position');
 const resolver=createResolver(),request={venue:'Kalshi',marketId,slug:null};
 const first=await resolver.lookup(request);
 if(!first.tentativeWinner&&first.status!=='verified')throw Error('Official final result not yet available');
 // Confirm the same official result using the resolver's minimum spacing.
 await new Promise(resolve=>setTimeout(resolve,21000));
 const outcome=await resolver.lookup(request);
 if(outcome.status!=='verified')throw Error('Two-check settlement not established');
 return wallet.settle(outcome);
}
if(require.main===module)main().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error('Paper simulation blocked: '+e.message);process.exitCode=1});
