'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {requestStudio}=require('../cash-studio-api');
const now=Date.parse('2026-12-01T12:00:00Z');
const url='/api/studio-report?model=MOMENTUM_V1&regime=TREND&start=2026-12-01T00%3A00%3A00Z&end=2026-12-01T11%3A00%3A00Z';
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cash-studio-api-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}
test('unconfigured and invalid requests fail before opening a journal',t=>{
 const directory=fixture(t);let calls=0;
 const open=()=>{calls++;throw Error('unexpected')};
 assert.equal(requestStudio({url,open}).body.reason,'ARENA_READ_DIRECTORY_NOT_CONFIGURED');
 for(const bad of [url+'&extra=1',url+'&model=MOMENTUM_V1',url.replace('TREND','EXECUTE'),url.replace('2026-12-01T11','2026-12-02T11')])
  assert.equal(requestStudio({url:bad,directory,clock:()=>now,open}).status,400);
 assert.equal(calls,0);
});
test('empty dedicated ledger returns no fabricated evaluation or automatic promotion',t=>{
 const directory=fixture(t);
 const res=requestStudio({url,directory,clock:()=>now});
 assert.equal(res.status,200);assert.equal(res.body.report.base.commonCohort,0);
 assert.equal(res.body.report.critique.status,'INCONCLUSIVE');
 assert.equal(res.body.realOrdersEnabled,false);assert.equal(res.body.report.automaticPromotion,false);
 assert.deepEqual(fs.readdirSync(directory),[]);
});
test('rejects a Studio read directory nested in a legacy research volume',t=>{
 const legacy=fixture(t),directory=path.join(legacy,'new');fs.mkdirSync(directory);
 let opened=0;
 const res=requestStudio({url,directory,legacyDirectories:[legacy],clock:()=>now,open:()=>{opened++}});
 assert.equal(res.body.reason,'ARENA_DIRECTORY_NOT_ISOLATED');assert.equal(opened,0);
});
