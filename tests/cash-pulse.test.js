'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cashPulseTrend}=require('../cash-v3');
const point=(t,v)=>({t,v});
test('PULSE rising and falling trends use only observed values',()=>{
 const up=cashPulseTrend([point(0,100),point(60000,102),point(120000,104)]);
 const down=cashPulseTrend([point(0,100),point(60000,98),point(120000,96)]);
 assert.equal(up.at(-1).tone,'up');
 assert.equal(down.at(-1).tone,'down');
 assert.equal(up[0].tone,'neutral');
 assert.ok(up.at(-1).fast<=104);
 assert.ok(down.at(-1).slow>=96);
});
test('PULSE is causal for an unchanged observation prefix',()=>{
 const p=[point(0,100),point(60000,103),point(120000,100)];
 assert.deepEqual(cashPulseTrend([...p,point(180000,200)]).slice(0,p.length),cashPulseTrend(p));
});
test('PULSE resets at missing intervals instead of bridging them',()=>{
 const r=cashPulseTrend([point(0,100),point(60000,103),point(300000,80)]);
 assert.deepEqual(r.at(-1),{t:300000,fast:80,slow:80,tone:'neutral',breakBefore:true});
});
test('PULSE skips invalid and non-increasing observations',()=>{
 const p=[point(0,100),point(60000,100),point(120000,100)];
 assert.deepEqual(cashPulseTrend([p[0],point(10,NaN),point(0,101),point(5,-1),p[1],p[2]]),cashPulseTrend(p));
 assert.equal(cashPulseTrend(p).at(-1).tone,'neutral');
 assert.deepEqual(cashPulseTrend([]),[]);
});
