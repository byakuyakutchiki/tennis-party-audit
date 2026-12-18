// Offline only: compare timing candidates against per-episode gyro peaks.
// A gyro peak is a proxy, NOT a measured racket/ball impact or gesture label.
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {swingStrength} from '../../public/motion.js';

export function episodes(events,{maxGap=120}={}){
 let active=null,previous=-Infinity;const result=[];
 const end=partial=>{if(active){result.push({...active,partial});active=null;}};
 for(const e of events){
  if(e.kind!=='motion'||!Number.isFinite(e.t)||e.t<=previous)continue;
  if(e.t-previous>maxGap)end(true);
  previous=e.t;const s=swingStrength({acceleration:e.acceleration,rotationRate:e.rotation});
  const sample={t:e.t,...s};
  if(active){active.samples.push(sample);if(s.quiet)end(false);}
  else if(s.active)active={start:e.t,samples:[sample]};
 }
 end(true);return result;
}
export function candidate(ep,{windowMs=250,fall=.7,minRotation=240,confirm=2}={}){
 let peak=null,below=0;
 for(const s of ep.samples){
  if(s.t-ep.start>windowMs)return peak&&peak.rotation>=minRotation?{at:peak.t,emit:s.t,reason:'deadline'}:null;
  if(!peak||s.rotation>peak.rotation){peak=s;below=0;}
  else if(peak.rotation>=minRotation&&s.rotation<=peak.rotation*fall)below++;else below=0;
  if(peak.rotation>=minRotation&&(below>=confirm||s.quiet))return {at:peak.t,emit:s.t,reason:'fall'};
  if(s.quiet)return null;
 }
 return null; // truncated file: never claim a candidate not actually emitted
}
const quant=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s.length?Math.round(s[Math.floor((s.length-1)*p)]):null;};
const dist=a=>({p50:quant(a,.5),p90:quant(a,.9)});
export function evaluate(rows,options={}){
 const complete=rows.filter(e=>!e.partial),peakErrors=[],emissionDelay=[],g1Lead=[];let covered=0,deadlines=0;
 for(const e of complete){const peak=e.samples.reduce((a,b)=>a.rotation>=b.rotation?a:b);
  g1Lead.push(peak.t-e.start);const r=candidate(e,options);if(!r)continue;covered++;if(r.reason==='deadline')deadlines++;
  peakErrors.push(Math.abs(r.at-peak.t));emissionDelay.push(r.emit-peak.t);
 }
 return {episodes:rows.length,complete:complete.length,truncated:rows.length-complete.length,covered,deadlines,g1LeadMs:dist(g1Lead),absolutePeakErrorMs:dist(peakErrors),emissionRelativeToPeakMs:dist(emissionDelay)};
}
function scan(root){const files=[];for(const e of readdirSync(root,{withFileTypes:true})){const p=join(root,e.name);if(e.isDirectory())files.push(...scan(p));else if(e.isFile()&&/^play-.*\.json$/i.test(e.name))files.push(p);}return files;}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];if(!root)throw Error('Usage: node scripts/audit/compact-strike-replay.mjs <captures>');
 const files=scan(resolve(root));const rows=[];for(const f of files){const d=JSON.parse(readFileSync(f,'utf8'));rows.push(...episodes(d.events??[]));}
 console.log(JSON.stringify({files:files.length,note:'Pic rotation par épisode = proxy, pas impact. Candidats non actifs. Ne pas comparer directement aux pics sur 900 ms du rapport 0066.',variants:[180,250,400].flatMap(windowMs=>[.6,.7,.8].map(fall=>({windowMs,fall,...evaluate(rows,{windowMs,fall})})))},null,2));
}
