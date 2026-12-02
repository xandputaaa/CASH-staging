'use strict';
// Manually invoked development-only workflow: verified Arena replay -> fixed
// Studio report -> Critic -> durable Memory. Never run on a sealed holdout.
const fs=require('node:fs'),path=require('node:path');
const {openResearchMemory}=require('./cash-durable-research-memory');
const {validateStudioRule}=require('./cash-research-studio');
const {openArenaJournal}=require('./cash-arena-journal');
const {createArenaPostgres}=require('./cash-arena-postgres');
const time=x=>typeof x==='string'?Date.parse(x):NaN;
async function runDevelopment({source,memory,rule,windowStart,windowEnd,asOf,parentId=null}){
 validateStudioRule(rule);
 const start=time(windowStart),end=time(windowEnd),cut=time(asOf);
 if(![start,end,cut].every(Number.isFinite)||start>=end||end>cut||end-start>86400000)
  throw Error('Explicit completed development window up to 24 hours required');
 const state=await source.readWindow({windowStart,windowEnd,asOf});
 const rows=[...state.records.values()].filter(({forecast:f})=>time(f.at)>=start&&time(f.endTime)<end)
  .map(({forecast:f,outcome:o})=>({...f,winner:o&&time(o.checkedAt)<=cut?o.winner:null,
   settledAt:o?.checkedAt||null,outcomeSha256:o?.evidenceSha256||null}));
 return memory.evaluate({rows,rule,windowStart,windowEnd,asOf,stage:'DEVELOPMENT'},{parentId});
}
if(require.main===module){
 (async()=>{
  const [mode,sourceDir,memoryDir,model,regime,windowStart,windowEnd,parentId]=process.argv.slice(2);
  if(!['file','sql'].includes(mode)||!path.isAbsolute(memoryDir||'')||
    (mode==='sql'&&sourceDir!=='-' )||(mode==='file'&&!path.isAbsolute(sourceDir||'')))
   throw Error('Usage: node cash-research-workflow.js file|sql ARENA_DIR_OR_- MEMORY_DIR MODEL REGIME START_ISO END_ISO [PARENT_ID]');
  const asOf=new Date().toISOString(),memory=openResearchMemory(memoryDir);
  if(mode==='file'){
   if(fs.realpathSync(memoryDir)===fs.realpathSync(sourceDir))throw Error('Source and Memory must be separate');
   const journal=openArenaJournal(sourceDir);
   console.log(JSON.stringify(await runDevelopment({source:{readWindow:()=>journal.read()},memory,rule:{model,regime},windowStart,windowEnd,asOf,parentId:parentId||null}),null,2));
   return;
  }
  if(process.env.CASH_ARENA_SQL_OPT_IN!=='1')throw Error('Explicit SQL opt-in required');
  const {Client}=require('pg'),client=new Client({connectionTimeoutMillis:5000,statement_timeout:5000,lock_timeout:2000});
  await client.connect();
  try{
   console.log(JSON.stringify(await runDevelopment({source:createArenaPostgres({client}),memory,rule:{model,regime},windowStart,windowEnd,asOf,parentId:parentId||null}),null,2));
  }finally{await client.end()}
 })().catch(()=>{console.error('Development report blocked; review inputs, source integrity, duplicate history and directory configuration.');process.exitCode=1});
}
module.exports={runDevelopment};
