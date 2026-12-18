// G1: W3C intrinsic Z-X'-Y'' orientation, relative quaternion and projected racket normal.
// Pure module shared by live controller and offline replay. No sensor acquisition here.
const DEG=Math.PI/180,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const mul=([w,x,y,z],[a,b,c,d])=>[w*a-x*b-y*c-z*d,w*b+x*a+y*d-z*c,w*c-x*d+y*a+z*b,w*d+x*c-y*b+z*a];
const conjugate=([w,x,y,z])=>[w,-x,-y,-z];
const unit=q=>{const n=Math.hypot(...q);return q.map(x=>x/n);};
export function orientationQuaternion(e){
 if(!e||![e.alpha,e.beta,e.gamma].every(Number.isFinite))return null;
 const a=e.alpha*DEG/2,b=e.beta*DEG/2,c=e.gamma*DEG/2;
 return unit(mul(mul([Math.cos(a),0,0,Math.sin(a)],[Math.cos(b),Math.sin(b),0,0]),[Math.cos(c),0,Math.sin(c),0]));
}
export function projectRelative(neutral,q){
 const r=unit(mul(conjugate(neutral),q));
 const [,x,y,z]=mul(mul(r,[0,0,0,1]),conjugate(r));
 // Signed elevation of the projected normal: continuous at Euler representation changes.
 // A 2D racket cannot represent all 3D orientations; both channels intentionally fold at ±90°.
 return {angle:Math.atan2(x,Math.hypot(y,z))/DEG,tilt:Math.atan2(-y,Math.hypot(x,z))/DEG};
}
export const rotateVector=(q,v)=>mul(mul(q,[0,...v]),conjugate(q)).slice(1);
// P1.4a racket frame N: x = player's right, y = forward (toward the TV at centring), z = up.
export function headingInverse(neutral){
 const f=rotateVector(neutral,[0,1,0]);if(Math.hypot(f[0],f[1])<.2)return null;
 const psi=Math.atan2(-f[0],f[1]);return [Math.cos(-psi/2),0,0,Math.sin(-psi/2)];
}
// Grip calibration: whatever the hold at centring, that pose IS the neutral racket
// (shaft toward the TV, face vertical). Afterwards every phone rotation, expressed in N,
// turns the racket: yaw, raised head and face opening (roll) are all kept, signed.
export const racketDelta=(inverse,neutral,q)=>inverse&&neutral&&q?unit(mul(mul(inverse,q),conjugate(mul(inverse,neutral)))):null;
export function racketAxes(q,side=1){
 if(!Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||Math.hypot(...q)<.5)return null;
 const n=unit(q),court=v=>[side*v[0],v[2],-side*v[1]];
 return {shaft:court(rotateVector(n,[0,1,0])),normal:court(rotateVector(n,[1,0,0]))};
}
const alpha=(hz,dt)=>1/(1+1/(2*Math.PI*hz*dt));
function filter(minCutoff,beta,dCutoff){
 let raw=null,value=0,deriv=0;
 return (x,dt)=>{
  if(raw===null){raw=x;value=x;return x;}
  const a=alpha(dCutoff,dt);deriv+=a*((x-raw)/dt-deriv);raw=x;
  value+=alpha(minCutoff+beta*Math.abs(deriv),dt)*(x-value);return value;
 };
}
export const DEFAULTS=Object.freeze({minCutoff:2.5,beta:.035,dCutoff:1,maxAngleSpeed:380,maxPositionSpeed:9,tiltRange:38,maxGapMs:250});
export function createPoseTracker(options={}){
 const o={...DEFAULTS,...options};
 for(const k of Object.keys(DEFAULTS))if(!Number.isFinite(o[k])||o[k]<=0)throw Error('G1 option invalide : '+k);
 let neutral=null,lastT=null,last=null,fa,ft;
 const reset=()=>{neutral=null;lastT=null;last=null;fa=filter(o.minCutoff,o.beta,o.dCutoff);ft=filter(o.minCutoff,o.beta,o.dCutoff);};
 reset();
 return {reset,orientation(e){
  const q=orientationQuaternion(e);
  if(!q||!Number.isFinite(e.t)||e.t<0)return null;
  if(lastT!==null&&e.t<=lastT)return null;
  if(!neutral){if(Math.abs(e.beta)>65)return null;neutral=q;lastT=e.t;last={position:0,angle:0};fa(0,.016);ft(0,.016);return {...last};}
  const elapsed=e.t-lastT;lastT=e.t;
  // After suspension, hold one sample rather than jump; preserve reference.
  if(elapsed>o.maxGapMs){fa=filter(o.minCutoff,o.beta,o.dCutoff);ft=filter(o.minCutoff,o.beta,o.dCutoff);return {...last};}
  const dt=elapsed/1000,p=projectRelative(neutral,q);
  const a=clamp(fa(p.angle,dt),-90,90),v=clamp(ft(p.tilt,dt)/o.tiltRange,-1,1);
  // Visual speed envelope (not a classifier): avoids unstable large pose steps.
  // Limits are deliberately measurable and may be tuned after real replay/latency tests.
  last={angle:last.angle+clamp(a-last.angle,-o.maxAngleSpeed*dt,o.maxAngleSpeed*dt),position:last.position+clamp(v-last.position,-o.maxPositionSpeed*dt,o.maxPositionSpeed*dt)};
  return {...last};
 }};
}
