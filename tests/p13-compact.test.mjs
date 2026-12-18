import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compactPoint,compactNeutral,calibrateCompact,mapCompact,createCompactTracker,compactPose,floorPoint} from '../public/room-tracking.js';
import {compactAthleteWorld} from '../public/athlete3d.js';
import {createCourtRenderer,courtPoint,roomView,projectPoint} from '../public/court3d.js';
import {newGame,reset,setPlacement,bodyPosition,swingResult} from '../engine.mjs';
function frame(x=.5){
 const p=Array(33).fill(null),a=(i,dx,y)=>p[i]={x:x+dx,y,visibility:1};
 a(0,0,.20);a(11,.10,.38);a(12,-.10,.38);a(13,.16,.50);a(14,-.16,.5);a(15,.20,.55);a(16,-.20,.55);
 // Buste seulement : aucune hanche, cheville ou pointe de pied.
 return p;
}
const middle=frame(),ref=compactNeutral(middle,null,16/9),cal=calibrateCompact(compactPoint(frame(.65)),compactPoint(frame(.35)),compactPoint(middle),ref);
test('compact works with shoulders and arms only; no feet, no pelvis, depth fixed',()=>{
 assert.equal(floorPoint(middle),null);
 assert.ok(ref);assert.deepEqual(mapCompact(frame(.65),cal),{x:-1,z:0});assert.deepEqual(mapCompact(frame(.35),cal),{x:1,z:0});assert.deepEqual(mapCompact(middle,cal),{x:0,z:0});
 assert.deepEqual(mapCompact(frame(.25),cal),{x:1,z:0});assert.equal(mapCompact([],cal),null);
 assert.throws(()=>calibrateCompact({x:.5,y:.5},{x:.51,y:.5},{x:.505,y:.5},ref));
 const tracker=createCompactTracker();tracker.set(cal);assert.deepEqual(tracker.update(middle,1000),{x:0,z:0});assert.deepEqual(tracker.update(frame(.35),1400),{x:1,z:0});
 const shifted=frame(.35);shifted[16]=null;assert.ok(tracker.update(shifted,1433));
});
test('compact pose has no invented joints; missing wrist removes only observed wrist and hand racket',()=>{
 const p=compactPose(middle,null,ref);assert.ok(p[11]&&p[12]&&p[14]&&p[16]);assert.ok(p[16].x>0);assert.equal(p[27],undefined);assert.equal(p[23],undefined);
 const moved=frame(.45);moved[16]={x:.3,y:.1,visibility:1};
 const q=compactPose(moved,null,ref);assert.ok(q[16].y>p[16].y);assert.equal(q[12].y,p[12].y);
 moved[16].visibility=.1;const lost=compactPose(moved,null,ref);assert.ok(lost[11]&&lost[14]);assert.equal(lost[16],undefined);assert.ok(mapCompact(moved,cal));
 moved[11]=null;assert.equal(compactPose(moved,null,ref),null);
});
test('compact keeps segment scale when center moves, visible wrists and elbows map with same court displacement',()=>{
 const pose=compactPose(middle,null,ref),translated=compactPose(frame(.35),null,ref);
 for(const k of Object.keys(pose))for(const axis of ['x','y','z'])assert.ok(Math.abs(pose[k][axis]-translated[k][axis])<1e-8);
 const a=compactAthleteWorld(pose,[-2,0,8]),b=compactAthleteWorld(translated,[2,0,8]);
 assert.ok(a[14]&&a[16]&&b[16]);assert.equal(a[27],undefined);assert.ok(Math.abs(b[16][0]-a[16][0]-4)<1e-8);
 const q=compactAthleteWorld(pose,[0,0,8],-1);assert.ok(Math.abs(q[16][0]+compactAthleteWorld(pose,[0,0,8],1)[16][0])<1e-8);
 for(const x of [-1,0,1]){const anchor=courtPoint(140,270+x*215),{vp}=roomView(anchor,1,1.7),w=compactAthleteWorld(pose,anchor);for(const j of [11,12,14,16]){const point=projectPoint(w[j],vp);assert.ok(point&&point.x>0&&point.x<1&&point.y>0&&point.y<1);}}
});
test('compact player and ball draw together on court; loss of wrist does not remove torso (mock GL, not physical camera)',()=>{
 let draws=0;const gl=new Proxy({}, {get(o,k){if(k==='getShaderParameter'||k==='getProgramParameter')return ()=>true;if(k==='isContextLost')return ()=>false;if(k==='drawElements')return ()=>draws++;if(k==='uniformMatrix4fv'||k==='uniformMatrix3fv')return (l,t,a)=>assert.ok(a.every(Number.isFinite));if(k==='bufferData')return (l,a)=>assert.ok(a.every(Number.isFinite));return typeof k==='string'&&k===k.toUpperCase()?1:()=>({});}});
 globalThis.devicePixelRatio=1;try{
 const r=createCourtRenderer({getContext:()=>gl,clientWidth:960,clientHeight:540}),g=newGame();g.mode='solo';g.players=['Joueur A','IA'];g.aiSlot=1;setPlacement(g,'room');reset(g);
 const p=compactPose(middle,null,ref);bodyPosition(g,0,1000,{depth:0});assert.equal(swingResult(g,0,1000).reason,'serve');
 const j=r.render(g,{tracking:true,pose:p,compact:true,poseMode:'skeleton',now:1000});assert.ok(j[11]&&j[14]&&j[16]);assert.equal(j[27],undefined);const withRacket=draws;
 draws=0;const lost={...p};delete lost[16];const k=r.render(g,{tracking:true,pose:lost,compact:true,now:1033});assert.ok(k[11]&&k[14]);assert.equal(k[16],undefined);assert.ok(draws<withRacket,'racket disappears when its wrist is unavailable');
 assert.equal(r.render(g,{tracking:false,pose:p,compact:true,now:1066}),null);
 }finally{delete globalThis.devicePixelRatio;}
});
test('compact is the default and skeleton remains default',()=>{
 const page=readFileSync(new URL('../public/play.html',import.meta.url),'utf8');assert.match(page,/<option value="compact" selected>/);assert.match(page,/<option value="skeleton" selected>/);
});
