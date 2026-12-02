'use strict';
// Disposable CI browser verification. No production service, keys, database,
// or volumes. Public feed unavailability is a distinct result, not hidden.
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const base='http://127.0.0.1:3000';
async function main(){
 if(process.env.CASH_DISPOSABLE_BROWSER_TEST!=='1')throw Error('Disposable browser test opt-in required');
 // Suppress inherited CASH and PG environment, so no live storage or keys
 // can be passed to this test process. Node serves only local browser tests.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^CASH_|^PG|^DATABASE_URL$|KALSHI|BRTI/i.test(k)));
 const server=spawn(process.execPath,['server.js'],{env,stdio:['ignore','pipe','pipe']});
 let logs='';const append=x=>{logs=(logs+x.toString()).slice(-16000)};
 server.stdout.on('data',append);server.stderr.on('data',append);
 let browser;
 try{
  let ready=false;
  for(let i=0;i<60;i++){
   if(server.exitCode!==null)throw Error('Disposable server exited');
   try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok){const h=await r.json();if(h.ok&&h.mode==='paper-only'&&h.qualifyingForecasts===0){ready=true;break}}}catch{}
   await delay(500);
  }
  if(!ready)throw Error('Disposable health endpoint unavailable');
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const context=await browser.newContext({viewport,isMobile:viewport.width<500,hasTouch:viewport.width<500});
   try{
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    const response=await page.goto(base+'/',{waitUntil:'domcontentloaded',timeout:20000});
    assert.equal(response.status(),200);
    for(const name of ['market','position','assist','lab','system']){
     await page.locator('[data-v3-nav="'+name+'"]').click({timeout:10000});
     const section=page.locator('#v3'+name[0].toUpperCase()+name.slice(1));
     assert.equal(await section.getAttribute('data-visible'),'true');
    }
    await page.locator('[data-v3-nav="lab"]').click();
    await page.locator('#v3StudioWorkbench select').first().selectOption('MOMENTUM_V1');
    await page.locator('#v3StudioWorkbench select').nth(1).selectOption('TREND');
    await page.locator('#v3StudioWorkbench button').click();
    await page.locator('#v3StudioWorkbench [role="status"]').filter({hasText:'ARENA_READ_DIRECTORY_NOT_CONFIGURED'}).waitFor({timeout:15000});
    await page.locator('[data-v3-nav="system"]').click();
    await page.locator('#v3LiveIntelligence').waitFor({state:'visible'});
    await page.locator('#v3ResearchBriefing select').selectOption('risk');
    const diag=await page.request.get(base+'/api/research-briefing');
    assert.ok([200,503].includes(diag.status()));
    const b=await diag.json();assert.equal(b.realOrdersEnabled,false);assert.equal(b.signal,'WAIT');
    const cost=await page.request.get(base+'/api/paper-cost-preview');
    assert.equal(cost.status(),400);assert.equal((await cost.json()).realOrdersEnabled,false);
    assert.deepEqual(errors,[]);
    const width=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,view:window.innerWidth}));
    assert.ok(width.doc<=width.view+2,'Unexpected horizontal page overflow');
    console.log('Browser smoke passed: '+viewport.width+'x'+viewport.height+', no real orders; upstream readiness not asserted');
   }finally{await context.close()}
  }
 }catch(e){console.error(logs);throw e}
 finally{if(browser)await browser.close();server.kill('SIGTERM')}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
