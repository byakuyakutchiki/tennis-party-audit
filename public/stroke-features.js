// P1.4b phone side: per-gesture features for the TV diagnostic. Display only.
// Never triggers, delays or changes a hit; G1 remains the game trigger.
// Rotation about the true vertical uses gravity measured just before the gesture,
// so it does not depend on the orientation sensor lag nor on screen up/down.
const fin=Number.isFinite,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const vec=(o,k)=>o&&k.every(n=>fin(o[n]))?k.map(n=>o[n]):null;
export const ACTIVE={acceleration:12,rotation:240},QUIET={acceleration:5,rotation:100};
// Shadow causal candidate (measured only, never a hit): first sample of the gesture at or above
// 450 °/s. On the 90 real captures it fired on every gesture ≥ 500 °/s (0/182 missed), p50 46 ms
// before the peak, and stayed silent on 135 small movements on which G1 fires.
export const SHADOW_ROTATION=450;
export function createStrokeFeatures({maxGap=120,maxMs=1200,gravityTau=150}={}){
 let gravity=null,gravityAt=null,episode=null,last=null;
 const finish=(e,cut)=>{
  const peak=e.peak,w=peak.w,u=e.gravity;
  const up=u?u[0]*w[0]+u[1]*w[1]+u[2]*w[2]:null,norm=Math.hypot(...w);
  return {start:e.start,peak:peak.t,end:e.samples.at(-1),requestId:e.requestId,peakRotation:Math.round(norm),peakAccel:Math.round(e.maxAccel*10)/10,
   shadowAt:e.shadowAt,upRate:up===null?null:Math.round(up),horizRate:up===null?null:Math.round(Math.sqrt(Math.max(0,norm*norm-up*up))),
   gravityAge:e.gravityAt===null?null:Math.round(e.start-e.gravityAt),cut,partial:false};
 };
 return {reset(){gravity=null;gravityAt=null;episode=null;last=null;},
  // A G1 hit fired during the current gesture: link both by the same request id.
  tag(requestId){if(episode&&!episode.requestId)episode.requestId=requestId;},
  update(s){
   const t=s?.t,a=vec(s?.acceleration,['x','y','z']),g=vec(s?.accelerationIncludingGravity,['x','y','z']),r=vec(s?.rotationRate,['alpha','beta','gamma']);
   if(!fin(t)||!r||last!==null&&t<=last)return null;
   let out=null;
   if(last!==null&&t-last>maxGap){if(episode)out={start:episode.start,peak:null,end:last,requestId:episode.requestId,partial:true};episode=null;gravity=null;gravityAt=null;}
   last=t;
   const w=[r[1],r[2],r[0]],rotation=Math.hypot(...w),acceleration=a?Math.hypot(...a):0;
   const active=acceleration>ACTIVE.acceleration||rotation>ACTIVE.rotation,quiet=acceleration<QUIET.acceleration&&rotation<QUIET.rotation;
   if(!episode){
    // Gravity follows the phone between gestures only (linear part removed).
    if(g&&a&&!active){const v=[g[0]-a[0],g[1]-a[1],g[2]-a[2]],n=Math.hypot(...v);if(n>6&&n<14){const u=v.map(x=>x/n),k=gravity?1-Math.exp(-Math.max(1,t-gravityAt)/gravityTau):1;gravity=gravity?gravity.map((x,i)=>x+(u[i]-x)*k):u;const m=Math.hypot(...gravity);gravity=gravity.map(x=>x/m);gravityAt=t;}}
    if(active)episode={start:t,samples:[t],peak:{t,w,rotation},maxAccel:acceleration,gravity:gravity?[...gravity]:null,gravityAt,requestId:null,shadowAt:rotation>=SHADOW_ROTATION?t:null};
    return out;
   }
   episode.samples.push(t);episode.maxAccel=Math.max(episode.maxAccel,acceleration);
   if(rotation>episode.peak.rotation)episode.peak={t,w,rotation};
   if(episode.shadowAt===null&&rotation>=SHADOW_ROTATION)episode.shadowAt=t;
   if(quiet||t-episode.start>=maxMs){out=finish(episode,!quiet);episode=null;}
   return out;
  }};
}
// Server-side validation of what a phone may send. Bounded numbers only.
const RANGES={start:[0,1e9],peak:[0,1e9],end:[0,1e9],shadowAt:[0,1e9],peakRotation:[0,5000],peakAccel:[0,300],upRate:[-5000,5000],horizRate:[0,5000],gravityAge:[0,1e7]};
export function validFeatures(f){
 if(!f||typeof f!=='object'||typeof f.partial!=='boolean')return null;
 const out={partial:f.partial,cut:f.cut===true};
 for(const [k,[lo,hi]] of Object.entries(RANGES)){const v=f[k];if(v===null||v===undefined){if(['start','end'].includes(k))return null;out[k]=null;continue;}if(!fin(v)||v<lo||v>hi)return null;out[k]=Math.round(v*10)/10;}
 if(out.end<out.start||out.peak!==null&&(out.peak<out.start||out.peak>out.end)||out.shadowAt!==null&&(out.shadowAt<out.start||out.shadowAt>out.end))return null;
 if(!out.partial&&out.peak===null)return null;
 return out;
}
export const verticality=f=>fin(f?.upRate)&&fin(f?.horizRate)&&Math.hypot(f.upRate,f.horizRate)>0?clamp(Math.abs(f.upRate)/Math.hypot(f.upRate,f.horizRate),0,1):null;
