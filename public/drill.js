// P1.4.1 guided drill on the court. Trial windows, ids and requested labels come from the
// server trial (M1 protocol); detections only FILL a trial, they never open, advance or close it.
// Pure module shared by /play (live tally) and scripts/audit/pilot-report.mjs (files).
export const DRILL_PHASES=[['countdown',2000],['neutral',800],['prepare',1500],['hit',1000],['recover',1500]];
// Pilot of 0070-G/0072-G: 10 forehands, 10 backhands, 5 serves, 5 smashes in rally, 10 non-strokes.
export const PILOT=[...Array(5).fill('forehand'),...Array(5).fill('backhand'),...Array(5).fill('serve'),...Array(5).fill('forehand'),...Array(5).fill('backhand'),...Array(5).fill('smash'),...Array(10).fill('noise')];
export const DRILL_CUES={forehand:'COUP DROIT',backhand:'REVERS',serve:'SERVICE',smash:'SMASH',noise:'BOUGE SANS FRAPPER'};
export const FED=['forehand','backhand','smash'],STROKE_LABELS=['forehand','backhand','serve','smash'];
const fin=Number.isFinite;
// Phase boundaries on the server clock from the trial start; the gesture window spans prepare → recover.
export function drillWindow(started,phases=DRILL_PHASES){
 if(!fin(started))return null;let t=started;const w={};
 for(const [p,ms] of phases){w[p]=[t,t+ms];t+=ms;}
 return {...w,gesture:[w.prepare[0],w.recover[1]],end:t};
}
export function drillPhase(window,now){if(!window||!fin(now))return null;for(const p of DRILL_PHASES.map(x=>x[0]))if(now<window[p][1])return now<window[p][0]?null:p;return 'done';}
// Fed ball launched so that it reaches the player's line in the middle of the hit phase.
export const FLIGHT_MS=1600;
export const feedAt=window=>window?(window.hit[0]+window.hit[1])/2-FLIGHT_MS:null;
const inside=(t,[a,b])=>fin(t)&&t>=a&&t<=b;
// One trial outcome. gestures: [{peak, predicted, confidence, rotation, requestId}] (server clock);
// swings: [{t, reason, requestId}]; unattributed: gestures whose peak is unknown (phone clock absent).
export function trialOutcome({label,status,window,gestures=[],swings=[],unattributed=0}){
 const out={label,status,predicted:'none',correct:false,gestures:0,swings:0,duplicate:false,falseTriggers:0,missedSwing:false,missedServe:false,clockMissing:unattributed>0};
 if(!window)return out;
 const g=gestures.filter(x=>inside(x.peak,window.gesture)),s=swings.filter(x=>inside(x.t,window.gesture));
 out.gestures=g.length;out.swings=s.length;
 const strokes=g.filter(x=>STROKE_LABELS.includes(x.predicted));
 if(label==='noise'){
  out.falseTriggers=s.length;out.predicted=strokes.length?strokes[0].predicted:g.length?'no_stroke':'none';out.correct=s.length===0&&strokes.length===0;
  return out;
 }
 // Main gesture: the one that carried a G1 hit, else the largest rotation in the window.
 const linked=g.find(x=>x.requestId&&s.some(y=>y.requestId===x.requestId)),main=linked??[...g].sort((a,b)=>(b.rotation??0)-(a.rotation??0))[0];
 out.predicted=main?main.predicted:'none';out.duplicate=strokes.length>1;out.correct=out.predicted===label;
 out.missedSwing=s.length===0;if(label==='serve')out.missedServe=!s.some(x=>x.reason==='serve');
 return out;
}
// Wilson 95 % interval for k successes out of n.
export function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=p+z*z/(2*n),m=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n));return [Math.max(0,(c-m)/d),Math.min(1,(c+m)/d)];}
export function summarizeDrill(results){
 const complete=results.filter(r=>r.status==='complete'),labels=[...new Set(results.map(r=>r.label))],matrix={},per={};
 for(const r of complete){matrix[r.label]??={};matrix[r.label][r.predicted]=(matrix[r.label][r.predicted]??0)+1;}
 for(const l of labels){const rs=complete.filter(r=>r.label===l),k=rs.filter(r=>r.correct).length;per[l]={n:rs.length,correct:k,rate:rs.length?k/rs.length:null,ci:wilson(k,rs.length),notComplete:results.filter(r=>r.label===l&&r.status!=='complete').length};}
 const predictedAs=l=>complete.filter(r=>r.predicted===l&&STROKE_LABELS.includes(l)),precision={};
 for(const l of STROKE_LABELS){const p=predictedAs(l);if(p.length)precision[l]={n:p.length,correct:p.filter(r=>r.label===l).length};}
 return {trials:results.length,complete:complete.length,matrix,per,precision,
  swaps:complete.filter(r=>r.label==='forehand'&&r.predicted==='backhand'||r.label==='backhand'&&r.predicted==='forehand').length,
  falseTriggers:complete.filter(r=>r.label==='noise').reduce((s,r)=>s+r.falseTriggers,0),
  missedServes:complete.filter(r=>r.label==='serve'&&r.missedServe).length,duplicates:complete.filter(r=>r.duplicate).length,clockMissing:results.filter(r=>r.clockMissing).length};
}
