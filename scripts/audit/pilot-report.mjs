// P1.4.1 pilot report, built ONLY from files written on the PC (trial manifests + game traces).
// Ground truth = the label of each server trial; predictions = 'classified' trace events joined
// by gesture time. Trials without any event are counted. Aggregates only: no image, no body data.
// Usage: node scripts/audit/pilot-report.mjs <captures>
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {drillWindow,trialOutcome,summarizeDrill,STROKE_LABELS} from '../../public/drill.js';
const quant=(a,p)=>{const s=a.filter(Number.isFinite).sort((x,y)=>x-y);return s.length?Math.round(s[Math.floor((s.length-1)*p)]):null;};
const dist=a=>({n:a.filter(Number.isFinite).length,p50:quant(a,.5),p95:quant(a,.95)});
const TERMINAL=['complete','incomplete','cancelled','error'];
export function pilotReport({manifests,events}){
 // Last written manifest per trial wins (preflight first, terminal later).
 const trials=new Map();for(const m of manifests)if(m?.kind==='trial'&&m.profile==='drill'){const old=trials.get(m.trialId);if(!old||TERMINAL.includes(m.status)||!TERMINAL.includes(old.status))trials.set(m.trialId,m);}
 const gestures=events.filter(e=>e.kind==='gesture'),classified=events.filter(e=>e.kind==='classified'),swings=events.filter(e=>e.kind==='swing');
 const predicted=g=>classified.find(c=>Number.isFinite(c.gestureAt)&&Number.isFinite(g.peak)&&Math.abs(c.gestureAt-g.peak)<.2)??(g.requestId?classified.find(c=>c.requestId===g.requestId):null);
 const results=[],shadow={strokeTrials:0,strokeFired:0,noiseTrials:0,noiseFired:0,leadToPeakMs:[],afterOnsetMs:[]};
 for(const m of [...trials.values()].sort((a,b)=>(a.started??a.created)-(b.started??b.created))){
  const phases=m.phaseMs?Object.entries(m.phaseMs):undefined,window=Number.isFinite(m.started)?drillWindow(m.started,phases):null;
  const g=gestures.filter(x=>x.peak!==null).map(x=>{const c=predicted(x);return {peak:x.peak,predicted:c?.predicted??'unknown',classified:!!c,confidence:c?.confidence??null,rotation:x.features?.peakRotation,requestId:x.requestId,shadow:x.shadow,start:x.start};});
  const unattributed=window?gestures.filter(x=>x.peak===null&&x.arrival>=window.gesture[0]&&x.arrival<=window.end+1500).length:0;
  const s=swings.map(x=>({t:x.detectAt??x.t,reason:x.reason,requestId:x.requestId}));
  const r=trialOutcome({label:m.label,status:TERMINAL.includes(m.status)?m.status:'pending',window,gestures:g,swings:s,unattributed});
  r.trialId=m.trialId;r.unclassified=window?g.filter(x=>x.peak>=window.gesture[0]&&x.peak<=window.gesture[1]&&!x.classified).length:0;results.push(r);
  // Shadow candidate (450 °/s): would it have fired in this trial? Measured, never applied.
  if(window&&r.status==='complete'){const inG=g.filter(x=>x.peak>=window.gesture[0]&&x.peak<=window.gesture[1]),fired=inG.filter(x=>Number.isFinite(x.shadow));
   if(STROKE_LABELS.includes(m.label)){shadow.strokeTrials++;if(fired.length)shadow.strokeFired++;}else if(m.label==='noise'){shadow.noiseTrials++;if(fired.length)shadow.noiseFired++;}
   for(const x of fired){shadow.leadToPeakMs.push(x.peak-x.shadow);shadow.afterOnsetMs.push(x.shadow-x.start);}}
 }
 const timing={swingDetectToServerMs:dist(swings.filter(x=>Number.isFinite(x.detectAt)).map(x=>x.t-x.detectAt)),swingClockUncertaintyMs:dist(swings.map(x=>x.uncertainty)),
  gestureClockUncertaintyMs:dist(gestures.map(x=>x.uncertainty)),classifiedAfterPeakMs:dist(classified.filter(x=>Number.isFinite(x.gestureAt)).map(x=>x.t-x.gestureAt)),
  undatedSwings:swings.filter(x=>!Number.isFinite(x.detectAt)).length,undatedGestures:gestures.filter(x=>x.peak===null).length};
 const sources={};for(const c of classified)sources[c.sources??'?']=(sources[c.sources??'?']??0)+1;
 return {summary:summarizeDrill(results),trials:results.map(({trialId,label,status,predicted,correct,gestures,swings,duplicate,falseTriggers,missedServe,clockMissing,unclassified})=>({trialId,label,status,predicted,correct,gestures,swings,duplicate,falseTriggers,missedServe,clockMissing,unclassified})),
  shadow:{...shadow,leadToPeakMs:dist(shadow.leadToPeakMs),afterOnsetMs:dist(shadow.afterOnsetMs)},timing,sources};
}
export function loadCaptures(root){
 const files=readdirSync(root).filter(f=>f.endsWith('.json')),read=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
 return {manifests:files.filter(f=>f.startsWith('trial-')).map(read),events:files.filter(f=>f.startsWith('game-')).flatMap(f=>read(f).events??[])};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];if(!root)throw Error('Usage: node scripts/audit/pilot-report.mjs <captures>');
 console.log(JSON.stringify({note:'Rapport agrégé : vérité terrain = étiquette de chaque essai serveur ; aucune image ni donnée corporelle.',...pilotReport(loadCaptures(resolve(root)))},null,1));
}
