// M1: guided collection only. Never calls or changes the game engine.
import {randomBytes} from 'node:crypto';
import {DRILL_PHASES} from './public/drill.js';
export const TRIAL_LABELS=['forehand','backhand','serve','smash','rest','noise'];
export const validId=x=>typeof x==='string'&&/^[0-9a-f]{16}$/.test(x);
export const TRIAL_PHASES=[['countdown',5000],['neutral',1000],['prepare',1500],['hit',800],['recover',1200]];
const keys=['motion','orientation','body','game'],gaps={motion:100,orientation:150,body:150,game:100};
const bad=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const span=(ts,gap,lo,hi)=>{
 const a=[...new Set(ts)].filter(x=>x>=lo&&x<=hi).sort((a,b)=>a-b),out=[];
 for(let i=1;i<a.length;i++)if(a[i]-a[i-1]<=gap){const p=out.at(-1);if(p&&p[1]>=a[i-1])p[1]=a[i];else out.push([a[i-1],a[i]]);}return out;
};
const intersect=(a,b)=>{const out=[];let i=0,j=0;while(i<a.length&&j<b.length){const s=Math.max(a[i][0],b[j][0]),e=Math.min(a[i][1],b[j][1]);if(e>s)out.push([s,e]);if(a[i][1]<b[j][1])i++;else j++;}return out;};
const coverage=(t,lo,hi)=>{
 const ranges=keys.map(k=>span(t.timestamps[k],gaps[k],lo,hi));
 return ranges.reduce(intersect).reduce((sum,[a,b])=>sum+b-a,0);
};
const counts=t=>Object.fromEntries(keys.map(k=>[k,t.timestamps[k].length]));
const ready=(t,now)=>t.phase==='preflight'&&coverage(t,Math.max(t.created,now-6000),now)>=300&&keys.every(k=>t.timestamps[k].at(-1)>=now-4000);
const acceptedClock=c=>c&&Number.isFinite(c.origin+c.offset)&&c.rtt>=0&&c.rtt<=200;
const measured=(e,k)=>k==='orientation'?[e.alpha,e.beta,e.gamma].every(Number.isFinite):
 [e.rotation?.alpha,e.rotation?.beta,e.rotation?.gamma].every(Number.isFinite)&&[e.acceleration,e.gravity].some(v=>[v?.x,v?.y,v?.z].every(Number.isFinite));
const visible=(f,hand,bust)=>[1,2,...(bust?[]:[13,14]),hand==='left'?5:6].every(j=>f.c[4*j+3]>=.5); // shoulders, hips unless bust (compact room), dominant wrist (JOINTS order)
// P1.4.1: 'drill' = guided trial on the court (short countdown, fed ball in the hit phase). M1 timing unchanged.
const phasesOf=t=>t.profile==='drill'?DRILL_PHASES:TRIAL_PHASES;
export function createTrials({write,clock=()=>performance.now(),id=()=>randomBytes(8).toString('hex')}){
 let t=null;const collectionIds=new Map();
 const quality=()=>{if(t.started==null)return {coverageMs:0,ratio:0,phaseCoverage:{}};let lo=t.started,common=0,duration=0;const phaseCoverage={};
  for(const [phase,ms] of phasesOf(t)){const hi=lo+ms;if(phase!=='countdown'){const n=coverage(t,lo,Math.min(hi,t.ended??clock()));phaseCoverage[phase]=Math.round(100*n/ms);common+=n;duration+=ms;}lo=hi;}
  return {coverageMs:Math.round(common),ratio:common/duration,phaseCoverage};};
 const manifest=(status,now)=>({schema:1,kind:'trial',trialId:t.id,label:t.label,hand:t.hand,mode:t.mode,slot:t.slot,profile:t.profile,bust:t.bust,phaseMs:Object.fromEntries(phasesOf(t)),status,created:t.created,started:t.started??null,ended:t.ended??null,phases:t.phases,recordedAt:now,counts:counts(t),files:[...t.files],swings:t.swings,...quality()});
 const mark=(phase,now)=>{t.phase=phase;t.phases.push({phase,t:now});};
 const terminal=()=>!t||['complete','incomplete','cancelled','error'].includes(t.phase);
 const finish=(status,now,reason=null)=>{
  if(t.ended==null)t.ended=now;
  const data={...manifest(status,now),reason};
  try{write('trial',id(),data);t.result=data;mark(status,now);}
  catch(e){t.result={...data,status:'error',reason:'Écriture du bilan impossible : '+e.message};mark('error',now);}
 };
 const progress=()=>{
  const now=clock();if(terminal())return;
  if(t.phase==='preflight'){if(now-t.created>60000)finish('cancelled',now,'Pré-vol expiré');return;}
  if(t.phase==='settling'){if(now>=t.ended+(t.profile==='drill'?5000:8000)){
   const q=quality(),ok=q.ratio>=.8&&Object.values(q.phaseCoverage).every(p=>p>=60);
   finish(ok?'complete':'incomplete',now,ok?null:'Couverture commune insuffisante (80 % global, 60 % par phase)');
  }return;}
  let end=t.started;
  for(const [phase,ms] of phasesOf(t)){end+=ms;if(now<end){if(t.phase!==phase)mark(phase,now);return;}}
  t.ended=end;mark('settling',now);
 };
 const view=()=>{progress();if(!t)return null;return {id:t.id,label:t.label,hand:t.hand,mode:t.mode,slot:t.slot,phase:t.phase,ready:ready(t,clock()),counts:counts(t),started:t.started??null,ended:t.ended??null,profile:t.profile,remainingMs:t.phase==='countdown'?Math.max(0,t.started+phasesOf(t)[0][1]-clock()):null,result:t.result??null};};
 const usable=()=>{progress();return !terminal();};
 const add=(k,times,now)=>{
  for(const x of times)if(Number.isFinite(x)&&x>=t.created&&x<=now+100&&x<=(t.ended??now+100))t.timestamps[k].push(x);
  t.timestamps[k].sort((a,b)=>a-b);
 };
 return {
  view,progress,active:usable,
  context(){return usable()?{trialId:t.id,label:t.label,hand:t.hand,trialMode:t.mode,phase:t.phase}:null;},
  player(serial){return usable()&&t.serial===serial?view():null;},
  owns(serial){return usable()&&t.serial===serial;},
  prepare({label,hand,slot,serial,mode='play',profile='m1',bust=false}){if(usable())bad('Termine ou annule la tentative précédente');if(!TRIAL_LABELS.includes(label)||!['left','right'].includes(hand)||!Number.isInteger(slot)||!Number.isInteger(serial)||!['collect','play'].includes(mode)||!['m1','drill'].includes(profile)||typeof bust!=='boolean')bad('Paramètres d’essai invalides',400);
   const now=clock(),next={id:id(),label,hand,mode,profile,bust,slot,serial,created:now,phase:'preflight',phases:[{phase:'preflight',t:now}],timestamps:Object.fromEntries(keys.map(k=>[k,[]])),files:new Set(),swings:0};const prior=t;t=next;
   try{write('trial',id(),manifest('preflight',now));}catch(e){t=prior;throw e;}if(mode==='collect')collectionIds.set(t.id,serial);return view();
  },
  start(trialId){if(!usable()||t.id!==trialId||!ready(t,clock()))bad('Pré-vol incomplet : attendre les trois flux du même essai');t.started=clock();mark('countdown',t.started);return view();},
  cancel(trialId,reason='Annulé'){if(usable()&&t.id===trialId)finish('cancelled',clock(),reason);return view();},
  cancelActive(reason){if(usable())finish('cancelled',clock(),reason);},
  phone(c,file,serial){if(!usable()||t.serial!==serial||c.trialId!==t.id||c.label!==t.label||c.hand!==t.hand||!acceptedClock(c.clock)||t.files.has(file))return;
   const o=c.clock.origin+c.clock.offset,now=clock();for(const k of ['motion','orientation'])add(k,c.events.filter(e=>e.kind===k&&measured(e,k)).map(e=>o+e.t),now);t.files.add(file);},
  body(c,file){if(!usable()||c.trialId!==t.id||c.hand!==t.hand||!acceptedClock(c.clock)||t.files.has(file))return;
   add('body',c.frames.filter(f=>visible(f,t.hand,t.bust)).map(f=>c.clock.origin+c.clock.offset+f.t),clock());t.files.add(file);},
  game(samples,file){if(!usable()||t.files.has(file))return;const ts=samples.filter(s=>s.trialId===t.id).map(s=>s.t);if(ts.length){add('game',ts,clock());t.files.add(file);}},
  collectOnly(serial,clientTrialId){return (usable()&&t.serial===serial&&t.mode==='collect')||(validId(clientTrialId)&&collectionIds.get(clientTrialId)===serial);},
  // A drill may present a ball only to its own running trial, before the hit phase.
  feedable(trialId){progress();return usable()&&t.id===trialId&&t.mode==='play'&&t.profile==='drill'&&['countdown','neutral','prepare'].includes(t.phase);},
  swing(serial){if(usable()&&t.serial===serial&&t.started!=null&&clock()>=t.started+phasesOf(t)[0][1]&&clock()<= (t.ended??Infinity))t.swings++;},
 };
}
