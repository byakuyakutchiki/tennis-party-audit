// P1.4.1 — SYNTHETIC tests of the guided drill protocol, its counting and the pilot report.
// No webcam, no phone: they check that ground truth is independent of detections.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DRILL_PHASES,PILOT,drillWindow,drillPhase,feedAt,FLIGHT_MS,trialOutcome,summarizeDrill,wilson} from '../public/drill.js';
import {createTrials,TRIAL_PHASES} from '../trial.mjs';
import {frame,JOINTS} from '../public/body-rec.js';
import {createCapture,append} from '../public/capture.js';
import {createHistory} from '../public/sync-diag.js';
import {classifyStroke} from '../public/stroke-classifier.js';
import {createStrokeFeatures,validFeatures} from '../public/stroke-features.js';
import {pilotReport} from '../scripts/audit/pilot-report.mjs';
import {createApp} from '../server.mjs';
const W=drillWindow(10000);
test('pilot programme and drill windows: 40 trials, hit phase reached by the fed ball',()=>{
 const n=l=>PILOT.filter(x=>x===l).length;assert.equal(PILOT.length,40);assert.deepEqual([n('forehand'),n('backhand'),n('serve'),n('smash'),n('noise')],[10,10,5,5,10]);
 assert.deepEqual(W.gesture,[12800,16800]);assert.equal(W.end,16800);assert.equal(drillPhase(W,13000),'prepare');assert.equal(drillPhase(W,14500),'hit');assert.equal(drillPhase(W,9000),null);
 assert.equal(feedAt(W)+FLIGHT_MS,(W.hit[0]+W.hit[1])/2);assert.ok(feedAt(W)>W.countdown[0]&&feedAt(W)<W.prepare[1]);
 assert.deepEqual(TRIAL_PHASES[0],['countdown',5000],'M1 timing unchanged');
});
const G=(peak,predicted,extra={})=>({peak,predicted,confidence:.9,rotation:600,...extra});
test('outcome: a trial without any event is counted as a miss, never dropped',()=>{
 const r=trialOutcome({label:'forehand',status:'complete',window:W});assert.equal(r.predicted,'none');assert.equal(r.correct,false);assert.equal(r.missedSwing,true);
 assert.equal(trialOutcome({label:'serve',status:'complete',window:W}).missedServe,true);
});
test('outcome: events outside the window, duplicates and the G1-linked gesture',()=>{
 const r=trialOutcome({label:'forehand',status:'complete',window:W,gestures:[G(11000,'backhand'),G(14600,'forehand',{requestId:'aa',rotation:500}),G(15200,'backhand',{rotation:900})],swings:[{t:14550,reason:'return',requestId:'aa'}]});
 assert.equal(r.gestures,2,'gesture before the window ignored');assert.equal(r.predicted,'forehand','the gesture that carried the hit decides');assert.equal(r.duplicate,true);
});
test('outcome: non-stroke trials count silent G1 hits as phantom hits',()=>{
 assert.equal(trialOutcome({label:'noise',status:'complete',window:W}).correct,true);
 const f=trialOutcome({label:'noise',status:'complete',window:W,swings:[{t:14000,reason:'serve'}],gestures:[G(14010,'no_stroke')]});assert.equal(f.correct,false);assert.equal(f.falseTriggers,1);
 assert.equal(trialOutcome({label:'noise',status:'complete',window:W,gestures:[G(14010,'forehand')]}).correct,false);
});
test('outcome: missing phone clock is flagged, not guessed',()=>{assert.equal(trialOutcome({label:'forehand',status:'complete',window:W,unattributed:1}).clockMissing,true);});
test('summary: matrix on complete trials only, swaps, Wilson interval, incomplete kept apart',()=>{
 const rs=[...Array(9)].map(()=>({label:'forehand',status:'complete',predicted:'forehand',correct:true})).concat([{label:'forehand',status:'complete',predicted:'backhand',correct:false},{label:'forehand',status:'incomplete',predicted:'forehand',correct:true},{label:'backhand',status:'complete',predicted:'unknown',correct:false}]);
 const s=summarizeDrill(rs);assert.equal(s.per.forehand.n,10);assert.equal(s.per.forehand.correct,9);assert.equal(s.per.forehand.notComplete,1);assert.equal(s.swaps,1);assert.equal(s.matrix.backhand.unknown,1);
 const [lo,hi]=wilson(9,10);assert.ok(lo>.55&&lo<.6&&hi>.98);assert.equal(wilson(0,0),null);
});
// Server trial with the drill profile: bust visibility (no hips), short countdown, feed window.
const landmarks=(hips=true)=>Array.from({length:33},(_,j)=>({x:.5,y:.5,z:0,visibility:!hips&&j>=23?.1:.99}));
function streams(t,id,from,to,{hips=true}={}){
 const c=createCapture({label:'forehand',hand:'right',durationMs:10000});c.trialId=id;c.clock={origin:from,offset:0,rtt:4};
 for(let ts=from;ts<=to;ts+=30){append(c,'motion',{rotationRate:{alpha:10,beta:0,gamma:0},acceleration:{x:1,y:0,z:0}},ts-from);append(c,'orientation',{alpha:0,beta:0,gamma:0},ts-from);}
 t.phone(c,'p'+from,9);
 t.body({schema:1,kind:'body',hand:'right',trialId:id,joints:JOINTS,durationMs:10000,clock:{origin:from,offset:0,rtt:1},calibration:null,markers:[],frames:Array.from({length:Math.floor((to-from)/30)+1},(_,i)=>frame(i*30,landmarks(hips),null))},'b'+from);
 t.game(Array.from({length:Math.floor((to-from)/30)+1},(_,i)=>({t:from+i*30,trialId:id})),'g'+from);
}
test('trials: drill profile accepts a bust without hips, keeps M1 strict, and allows feeding only its own trial before the hit',()=>{
 let now=1000;const written=[];const t=createTrials({clock:()=>now,write:(p,id,d)=>{written.push(d);return p+'-'+id;}});
 const m1=t.prepare({label:'forehand',hand:'right',slot:0,serial:9});now=2000;streams(t,m1.id,1100,1950,{hips:false});assert.equal(t.view().ready,false,'M1 still needs the hips');t.cancel(m1.id);
 now=3000;const d=t.prepare({label:'forehand',hand:'right',slot:0,serial:9,profile:'drill',bust:true});now=4000;streams(t,d.id,3100,3950,{hips:false});assert.equal(t.view().ready,true);
 assert.equal(t.feedable(d.id),false,'not before start');t.start(d.id);now=4500;assert.equal(t.view().remainingMs,1500);assert.equal(t.feedable(d.id),true);assert.equal(t.feedable('0000000000000001'),false);
 now=4000+2000+800+1500+10;assert.equal(t.view().phase,'hit');assert.equal(t.feedable(d.id),false,'no ball once the hit phase began');
 assert.equal(written.at(-1).profile,'drill');assert.equal(written.at(-1).phaseMs.countdown,2000);
 assert.throws(()=>createTrials({write:()=>'x'}).prepare({label:'forehand',hand:'right',slot:0,serial:1,profile:'free'}));
});
test('server: room-feed is refused during a trial unless it is the running drill trial',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'tp141-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const app=createApp({pin:'123456',captures:pathToFileURL(dir+sep)});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const base='http://127.0.0.1:'+app.server.address().port,post=async(p,b)=>{const r=await fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return {status:r.status,body:await r.json()};};
 const {admin}=await (await fetch(base+'/api/host')).json();await post('/api/reset',{admin,mode:'solo',immersive:true});await post('/api/join',{name:'JoueurTest',pin:'123456'});
 await post('/api/trace',{admin,on:true});await post('/api/body',{admin,position:0,depth:0,hand:'right'});
 const tr=(await post('/api/trial',{admin,action:'prepare',label:'forehand',hand:'right',mode:'play',profile:'drill',bust:true})).body.trial;
 assert.equal(tr.profile,'drill');assert.equal((await post('/api/room-feed',{admin})).status,409);
 assert.equal((await post('/api/room-feed',{admin,trialId:tr.id})).status,409,'preflight: not started, no ball');
 assert.equal((await post('/api/trial',{admin,action:'start',trialId:tr.id})).status,409,'preflight needs the three streams');
 await post('/api/trace',{admin,on:false});
});
test('pilot report from files only: matrix, phantom hits, missed serve, unclassified and shadow candidate',()=>{
 const phaseMs=Object.fromEntries(DRILL_PHASES),m=(id,label,started,status='complete')=>({kind:'trial',profile:'drill',trialId:id,label,status,started,created:started-500,phaseMs});
 const manifests=[m('1','forehand',0,'preflight'),m('1','forehand',0),m('2','backhand',10000),m('3','noise',20000),m('4','serve',30000),m('5','forehand',40000,'incomplete')];
 const w=s=>drillWindow(s).hit[0]+200,events=[
  {kind:'gesture',peak:w(0),start:w(0)-60,shadow:w(0)-40,arrival:w(0)+300,requestId:'a1',features:{peakRotation:700},uncertainty:4},{kind:'classified',t:w(0)+320,gestureAt:w(0),predicted:'forehand',sources:'fusion'},{kind:'swing',t:w(0)-30,detectAt:w(0)-60,uncertainty:4,reason:'return',requestId:'a1'},
  {kind:'gesture',peak:w(10000),start:w(10000)-60,shadow:null,arrival:w(10000)+300,features:{peakRotation:400},uncertainty:4},
  {kind:'swing',t:w(20000),detectAt:w(20000)-5,uncertainty:4,reason:'serve'},
  {kind:'gesture',peak:null,arrival:w(30000)},
 ];
 const r=pilotReport({manifests,events});
 assert.equal(r.trials.length,5);assert.equal(r.summary.per.forehand.correct,1);assert.equal(r.summary.per.forehand.notComplete,1);
 assert.equal(r.trials[1].predicted,'unknown');assert.equal(r.trials[1].unclassified,1,'gesture without classification is shown, not guessed');
 assert.equal(r.summary.falseTriggers,1);assert.equal(r.summary.missedServes,1);assert.equal(r.trials[3].clockMissing,true);
 assert.equal(r.shadow.strokeTrials,3);assert.equal(r.shadow.strokeFired,1);assert.equal(r.shadow.leadToPeakMs.p50,40);assert.equal(r.timing.undatedGestures,1);assert.equal(r.sources.fusion,1);
});
test('honesty: no interpolation across an occlusion; classifier names the sources that decided',()=>{
 const h=createHistory();h.push(0,[0,0,0]);h.push(500,[1,0,0]);assert.equal(h.at(250,{maxGap:80}),null);
 const F={start:900,peak:1000,end:1150,peakRotation:700,peakAccel:14,upRate:600,horizRate:100,gravityAge:16,cut:false,partial:false};
 const path=[700,800,940,1060,1150].map(t=>({t,pose:{16:{x:t<1000?.7:-.3,y:-.3,z:0}}}));
 assert.equal(classifyStroke({features:F,samples:path,context:{}}).sources,'fusion');assert.equal(classifyStroke({features:F,samples:[],context:{}}).sources,'phone');
 const up=classifyStroke({features:{...F,upRate:50,horizRate:700},samples:path.map(s=>({t:s.t,pose:{16:{x:.2,y:1.2,z:0}}})),context:{serve:true}});
 assert.equal(up.label,'serve');assert.equal(up.sources,'camera+context');assert.match(up.reasons.join(),/déduit du contexte/);
});
test('shadow candidate: first sample at 450 °/s, causal, bounded by the gesture',()=>{
 const f=createStrokeFeatures(),out=[];let t=0;const push=(a)=>{const r=f.update({t:t+=16,acceleration:{x:0,y:0,z:0},accelerationIncludingGravity:{x:0,y:0,z:9.81},rotationRate:{alpha:a,beta:0,gamma:0}});if(r)out.push(r);};
 for(let i=0;i<10;i++)push(0);for(const a of [300,420,500,700,300,50])push(a);
 assert.equal(out[0].shadowAt-out[0].start,32);assert.ok(validFeatures(out[0]));assert.equal(validFeatures({...out[0],shadowAt:out[0].end+5}),null);
 const g=createStrokeFeatures(),o2=[];t=0;for(let i=0;i<10;i++){const r=g.update({t:t+=16,acceleration:{x:0,y:0,z:0},accelerationIncludingGravity:{x:0,y:0,z:9.81},rotationRate:{alpha:0,beta:0,gamma:0}});}
 for(const a of [300,350,300,50]){const r=g.update({t:t+=16,acceleration:{x:0,y:0,z:0},accelerationIncludingGravity:{x:0,y:0,z:9.81},rotationRate:{alpha:a,beta:0,gamma:0}});if(r)o2.push(r);}
 assert.equal(o2[0].shadowAt,null,'small movement: the shadow stays silent');
});
test('play.js: the drill label never reaches the classifier; counting is driven by server trials',()=>{
 const src=readFileSync(new URL('../public/play.js',import.meta.url),'utf8').replace(/\r/g,''),from=src.indexOf('const c=classifyStroke('),call=src.slice(from,src.indexOf('\n',from));
 assert.doesNotMatch(call,/drill|label|requested/);assert.doesNotMatch(src,/series\.n\+\+/);
 assert.match(src,/action:'prepare',label,hand:\$\('hand'\)\.value,mode:'play',profile:'drill',bust:compact\(\)/);
 assert.match(src,/if\(!recording\)\{drill\.status='Enregistrement du PC arrêté/,'never records on its own');
});
