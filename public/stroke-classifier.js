// P1.4b candidate classifier. Explainable rules, EXPERIMENTAL and display only:
// its output never reaches the engine, the score or the ball trajectory.
// It receives no requested label and no server result: those are ground truth
// for comparison only (see series in play.js).
// Inputs:
//  features: phone gesture features (stroke-features.js) with start/peak/end on the SERVER clock;
//  samples: [{t (server clock), pose}] anatomical poses (x = player's right, y = up,
//           origin between shoulders, half shoulder width ≈ .43), same as compactPose;
//  context: {serve: the human is about to serve, hand: 'right'|'left'}.
import {verticality} from './stroke-features.js';
export const STROKES=['forehand','backhand','serve','smash','no_stroke','unknown'];
export const STROKE_NAMES={forehand:'Coup droit',backhand:'Revers',serve:'Service',smash:'Smash',no_stroke:'Pas de frappe',unknown:'Geste indéterminé'};
// Provisional thresholds: set from 30 large forehand-declared peaks and code geometry,
// NOT from a labelled validation series. To be re-measured on the pilot series.
export const THRESHOLDS=Object.freeze({minConfidence:.6,phoneUp:150,phoneFull:500,overheadY:.95,groundY:.55,highExit:.7,backswing:.25,crossing:.15,noStroke:350,still:.3,peakGap:90});
const fin=Number.isFinite,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const round=c=>Math.round(clamp(c,0,1)*100)/100;
// Below the confidence threshold the candidate is shown as undetermined, never forced.
// confidence is a heuristic index, not a validated probability. sources names what decided.
const sourcesOf=e=>{const p=e?.phone&&e.phone.side!==null,c=!!e?.camera?.observed;return p&&c?'fusion':p?'phone':c?'camera':'none';};
const result=(label,confidence,reasons,evidence,T=THRESHOLDS,sources=sourcesOf(evidence))=>label!=='unknown'&&confidence<T.minConfidence?{label:'unknown',candidate:label,confidence:round(confidence),sources,reasons:[...reasons,'indice insuffisant pour : '+STROKE_NAMES[label]],evidence}:{label,confidence:round(confidence),sources,reasons,evidence};
export function phoneEvidence(features,hand='right',T=THRESHOLDS){
 if(!features||features.partial)return null;
 const dom=hand==='left'?-1:1,v=verticality(features),up=features.upRate;
 const side=!fin(up)?null:Math.abs(up)<T.phoneUp?0:Math.sign(up)*dom;
 return {side,strength:fin(up)?clamp((Math.abs(up)-T.phoneUp)/(T.phoneFull-T.phoneUp),0,1):0,verticality:v,rotation:features.peakRotation};
}
export function cameraEvidence(samples,features,hand='right',T=THRESHOLDS){
 if(!features||!fin(features.peak)||!Array.isArray(samples))return null;
 const dom=hand==='left'?-1:1,j=hand==='left'?15:16,peak=features.peak;
 const seen=samples.filter(s=>s.pose?.[j]&&fin(s.pose[j].x)&&fin(s.pose[j].y)).map(s=>({t:s.t,x:s.pose[j].x*dom,y:s.pose[j].y}));
 const near=seen.filter(s=>Math.abs(s.t-peak)<=T.peakGap);
 const before=seen.filter(s=>s.t<peak),last=before.at(-1);
 // A wrist that leaves through the top of the frame just before the peak is an overhead cue.
 const exitHigh=!near.length&&last&&peak-last.t<=250&&last.y>=T.highExit;
 if(!near.length)return {observed:false,exitHigh:!!exitHigh,frames:seen.length};
 const around=seen.filter(s=>s.t>=peak-200&&s.t<=peak+150),maxY=Math.max(...around.map(s=>s.y));
 const pre=seen.filter(s=>s.t>=features.start-250&&s.t<=peak-30),a=seen.filter(s=>s.t>=peak-150&&s.t<=peak-30),b=seen.filter(s=>s.t>=peak+30&&s.t<=peak+220);
 const position=pre.length?mean(pre.map(s=>s.x)):null,delta=a.length&&b.length?mean(b.map(s=>s.x))-mean(a.map(s=>s.x)):null;
 const xs=seen.map(s=>s.x),ys=seen.map(s=>s.y),range=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
 const posSide=position===null?0:position>T.backswing?1:position< -T.backswing*.4?-1:0;
 const moveSide=delta===null?0:delta< -T.crossing?1:delta>T.crossing?-1:0;
 const side=posSide&&moveSide&&posSide!==moveSide?0:posSide||moveSide,both=!!(posSide&&moveSide&&posSide===moveSide);
 return {observed:true,maxY,position,delta,range,side,both,conflict:!!(posSide&&moveSide&&posSide!==moveSide),frames:seen.length};
}
export function classifyStroke({features,samples=[],context={}},T=THRESHOLDS){
 const hand=context.hand==='left'?'left':'right',reasons=[];
 if(!features||features.partial)return result('unknown',0,['geste interrompu : données du téléphone incomplètes'],{phone:null,camera:null});
 const phone=phoneEvidence(features,hand,T),camera=cameraEvidence(samples,features,hand,T),evidence={phone,camera};
 if(!camera?.observed)reasons.push(camera?.exitHigh?'poignet sorti du cadre par le haut':'poignet non observé au moment du geste');
 // No stroke: small rotation and a wrist that barely moved (or was not seen).
 if(phone.rotation<T.noStroke&&(!camera?.observed||camera.range<T.still))return result('no_stroke',.65,['rotation faible ('+phone.rotation+' °/s)'],evidence,T);
 const overhead=camera?.observed?camera.maxY>=T.overheadY:camera?.exitHigh;
 if(overhead){
  // Serve vs smash is decided by the GAME CONTEXT only (not by the gesture); said so in reasons.
  const label=context.serve?'serve':'smash';
  reasons.push(camera?.observed?'poignet au-dessus de la tête':'poignet sorti par le haut',context.serve?'service déduit du contexte (à toi de servir)':'smash déduit du contexte (échange en cours)');
  let c=camera?.observed?.8:.6;if(fin(phone.verticality)&&phone.verticality<.5){c+=.1;reasons.push('rotation surtout horizontale');}
  return result(label,c,reasons,evidence,T,camera?.observed?'camera+context':'context');
 }
 if(context.serve&&camera?.observed&&camera.maxY>T.groundY){reasons.push('à toi de servir mais bras pas assez haut');return result('unknown',.4,reasons,evidence,T);}
 // Groundstroke side: phone rotation about the vertical and/or wrist path relative to the shoulders.
 const p=phone.side,c=camera?.observed?camera.side:0;
 if(p===null)reasons.push('gravité du téléphone non estimée');
 if(p&&c&&p!==c)return result('unknown',.3,[...reasons,'téléphone et caméra en désaccord sur le côté'],evidence,T);
 if(camera?.conflict)reasons.push('trajectoire du poignet ambiguë');
 const side=p||c;
 if(!side)return result('unknown',.35,[...reasons,'côté du coup non déterminé'],evidence,T);
 const label=side>0?'forehand':'backhand';
 if(p&&c){reasons.push('téléphone et caméra concordants');return result(label,.75+.15*Math.max(phone.strength,camera.both?1:.5),reasons,evidence,T,'fusion');}
 if(p){reasons.push('téléphone seul (rotation '+(side>0?'côté coup droit':'côté revers')+')');return result(label,.55+.15*phone.strength,reasons,evidence,T,'phone');}
 reasons.push('caméra seule');return result(label,camera.both?.65:.5,reasons,evidence,T,'camera');
}
