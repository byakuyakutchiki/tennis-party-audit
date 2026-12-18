import test from 'node:test';
import assert from 'node:assert/strict';
import {episodes,candidate,evaluate} from '../scripts/audit/compact-strike-replay.mjs';
const m=(t,r,a=0)=>({kind:'motion',t,rotation:{alpha:r,beta:0,gamma:0},acceleration:{x:a,y:0,z:0}});
test('offline candidate reports past peak AND later emission; never claims the time of a physical impact',()=>{
 const rows=episodes([m(0,0),m(16,250),m(32,400),m(48,620),m(64,390),m(80,240),m(96,0)]);
 assert.equal(rows.length,1);const e=rows[0];assert.deepEqual(candidate(e),{at:48,emit:80,reason:'fall'});
 const stats=evaluate(rows);assert.equal(stats.covered,1);assert.equal(stats.g1LeadMs.p50,32);assert.equal(stats.absolutePeakErrorMs.p50,0);assert.equal(stats.emissionRelativeToPeakMs.p50,32);
});
test('offline candidate counts incomplete episodes and acceleration-only service risk rather than silently dropping them',()=>{
 const rows=episodes([m(0,0),m(16,20,15),m(32,30),m(48,0),m(300,250),m(316,500)]);
 assert.equal(rows.length,2);const stats=evaluate(rows);assert.equal(stats.complete,1);assert.equal(stats.truncated,1);assert.equal(stats.covered,0);assert.equal(stats.absolutePeakErrorMs.p50,null);
});
