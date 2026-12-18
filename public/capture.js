export const LABELS=['forehand','backhand','serve','smash','noise','rest','play'];// C9 : play = jeu libre enregistré, non étiqueté (hors corpus supervisé)
export const MAX_EVENTS=60000,MAX_MS=65000;
const finite=x=>Number.isFinite(x)?x:null;
const vector=(o,keys)=>Object.fromEntries(keys.map(k=>[k,finite(o?.[k])]));
export function sample(kind,event,t){
 if(kind==='orientation')return {kind,t,...vector(event,['alpha','beta','gamma']),absolute:typeof event.absolute==='boolean'?event.absolute:null};
 if(kind==='motion')return {kind,t,acceleration:vector(event.acceleration,['x','y','z']),gravity:vector(event.accelerationIncludingGravity,['x','y','z']),rotation:vector(event.rotationRate,['alpha','beta','gamma']),interval:finite(event.interval)};
 if(kind==='marker')return {kind,t,marker:event.marker,screenAngle:finite(event.screenAngle),info:typeof event.info==='string'?event.info.slice(0,40):null,...(event.requestId?{requestId:event.requestId}:{})};
 throw Error('Type de mesure inconnu');
}
export function createCapture({label,hand='right',durationMs=5000,screenAngle=null}){
 if(!LABELS.includes(label)||!['right','left'].includes(hand)||!Number.isInteger(durationMs)||durationMs<1000||durationMs>60000)throw Error('Paramètres invalides');
 return {schema:1,label,hand,durationMs,screenAngle:finite(screenAngle),events:[]};
}
export function append(c,kind,event,t){
 if(!Number.isFinite(t)||t<0||t>Math.min(MAX_MS,c.durationMs+500)||c.events.length>=MAX_EVENTS)return false;
 const last=c.events.at(-1);if(last&&t<last.t)return false;
 c.events.push(sample(kind,event,t));return true;
}
export function validate(c){
 if(!c||c.schema!==1||!LABELS.includes(c.label)||!['right','left'].includes(c.hand)||!Number.isInteger(c.durationMs)||c.durationMs<1000||c.durationMs>60000||!(c.screenAngle===null||Number.isFinite(c.screenAngle))||!Array.isArray(c.events)||!c.events.length||c.events.length>MAX_EVENTS)throw Error('Capture invalide');
 if(c.trialId!==undefined&&(!/^[0-9a-f]{16}$/.test(c.trialId)||typeof c.trialId!=='string'))throw Error('Identifiant essai invalide');
 // S1 (facultatif) : heure serveur d'un événement = clock.origin + t + clock.offset.
 if(c.clock!==undefined&&!(c.clock&&['origin','offset','rtt'].every(k=>Number.isFinite(c.clock[k]))&&c.clock.rtt>=0))throw Error('Horloge invalide');
 let last=-1;const num=x=>x===null||Number.isFinite(x);const vec=(v,ks)=>v&&ks.every(k=>Object.hasOwn(v,k)&&num(v[k]));
 for(const e of c.events){
  if(!e||!Number.isFinite(e.t)||e.t<0||e.t<last||e.t>c.durationMs+500)throw Error('Horodatage invalide');last=e.t;
  if(e.kind==='orientation'){if(!vec(e,['alpha','beta','gamma'])||!(e.absolute===null||typeof e.absolute==='boolean'))throw Error('Orientation invalide');}
  else if(e.kind==='motion'){if(!vec(e.acceleration,['x','y','z'])||!vec(e.gravity,['x','y','z'])||!vec(e.rotation,['alpha','beta','gamma'])||!num(e.interval))throw Error('Mouvement invalide');}
  else if(e.kind==='marker'){if(e.requestId!==undefined&&(typeof e.requestId!=='string'||! /^[0-9a-f]{16}$/.test(e.requestId)))throw Error('Identifiant frappe invalide');if(!['start','stop','screen-change','neutral','swing'].includes(e.marker)||!num(e.screenAngle)||!(e.info===undefined||e.info===null||(typeof e.info==='string'&&e.info.length<=40)))throw Error('Marqueur invalide');}
  else throw Error('Type inconnu');
 }
 return c;
}
export function summarize(c){validate(c);const out={};for(const kind of ['motion','orientation']){const events=c.events.filter(e=>e.kind===kind);const span=events.length>1?events.at(-1).t-events[0].t:0;out[kind]={count:events.length,hz:span>0?(events.length-1)*1000/span:null};}return out;}
export function replay(c,consume){validate(c);for(const e of c.events)consume(e,e.t);}
