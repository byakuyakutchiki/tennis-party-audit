// M0: body-relative 2D reference plane. NOT a physical 3D racket collision.
export const JOINTS=[0,11,12,13,14,15,16,23,24,25,26,27,28];
export const BONES=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const valid=p=>p&&finite(p.x)&&finite(p.y)&&finite(p.visibility)&&p.visibility>=.65&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function calibrate(points,aspect=16/9){
 if(!finite(aspect)||aspect<=0||![11,12,23,24].every(i=>valid(points?.[i])))return null;
 const s=mid(points[11],points[12]),h=mid(points[23],points[24]);
 const scale=Math.hypot((s.x-h.x)*aspect,s.y-h.y);
 // Anatomical right: landmark 12. Require facing camera in neutral.
 const dx=(points[12].x-points[11].x)*aspect;
 if(scale<.09||Math.abs(dx)<.06)return null;
 return {scale,aspect,sign:Math.sign(dx)};
}
export function normalize(points,cal){
 if(!cal||![23,24].every(i=>valid(points?.[i])))return null;
 const h=mid(points[23],points[24]),out={};
 for(const i of JOINTS)if(valid(points[i]))out[i]={x:(points[i].x-h.x)*cal.aspect*cal.sign/cal.scale,y:(h.y-points[i].y)/cal.scale};
 return out;
}
export function jointAngle(a,b,c){if(!a||!b||!c)return null;const u={x:a.x-b.x,y:a.y-b.y},v={x:c.x-b.x,y:c.y-b.y},n=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y);return n>.001?Math.acos(clamp((u.x*v.x+u.y*v.y)/n,-1,1))*180/Math.PI:null;}
export function targetFor(label,hand='right'){
 const s=hand==='left'?-1:1;
 return label==='forehand'?{x:s*.95,y:.65}:label==='backhand'?{x:-s*.85,y:.85}:label==='serve'||label==='smash'?{x:s*.35,y:1.75}:null;
}
export const DURATION=2400,CONTACT_MS=1800,WINDOW_MS=260,RADIUS=.33,MIN_SPEED=.35;
export function virtualBall(target,elapsed){if(!target)return null;const t=clamp(elapsed/CONTACT_MS,0,1);return {x:target.x+(1-t)*(-target.x*.8),y:target.y+(1-t)*1.25};}
// A trial is prompted, not classified. Find a moving wrist close to the target in its time window.
export function createTrial(label,hand,start){
 const target=targetFor(label,hand);if(!target||!finite(start))throw Error('Exercice invalide');
 let last=null,best=null,frames=0,ended=false,peakSpeed=0,maxReach=0;
 return {target,update(p,t){
  if(ended||!finite(t)||t<start)return null;const age=t-start;if(age>DURATION){ended=true;return null;}
  if(!p||!finite(p.x)||!finite(p.y)){last=null;return null;}
  if(last&&t<=last.t)return null;
  let speed=null;if(last&&t-last.t<=150)speed=dist(p,last)/(t-last.t)*1000;
  last={...p,t};frames++;maxReach=Math.max(maxReach,Math.hypot(p.x,p.y));if(speed!==null)peakSpeed=Math.max(peakSpeed,speed);
  const error=dist(p,target),dt=age-CONTACT_MS;
  if(speed!==null&&speed>=MIN_SPEED&&Math.abs(dt)<=WINDOW_MS&&error<=RADIUS&&(!best||error<best.error))best={error,dt,speed};
  return {age,speed,error,candidate:best!==null};
 },finish(){ended=true;return {label,hand,frames,candidate:best,peakSpeed,maxReach};}};
}
