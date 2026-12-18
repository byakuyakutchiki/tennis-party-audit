// M0.5 presentation only. Nothing here is an input to trial.update or rigPose.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=Number.isFinite;
const alpha=(hz,dt)=>1/(1+1/(2*Math.PI*hz*dt));
const valid=p=>p&&[p.x,p.y,p.z].every(finite);
export function createDisplayPose({hold=100,fadeIn=150,minCutoff=1,beta=2,stale=100}={}){
 const states=new Map();let lastFrame=null;
 return {reset(){states.clear();lastFrame=null;},update(pose,t,{smooth=false,lockXY=false}={}){
  if(!finite(t)||lastFrame!==null&&t<=lastFrame)return;
  lastFrame=t;
  for(const [id,s] of states)s.missing=!valid(pose?.[id]);
  for(const [id,p] of Object.entries(pose??{})){
   if(!valid(p))continue;
   const old=states.get(id);
   if(!old||t-old.seen>hold){states.set(id,{raw:{...p},p:{...p},deriv:{x:0,y:0,z:0},seen:t,born:t});continue;}
   const dt=Math.max(.001,(t-old.seen)/1000);
   for(const axis of ['x','y','z']){
    const d=(p[axis]-old.raw[axis])/dt;
    old.deriv[axis]+=alpha(1,dt)*(d-old.deriv[axis]);
    old.p[axis]=smooth&&!(lockXY&&axis!=='z')?old.p[axis]+alpha(minCutoff+beta*Math.abs(old.deriv[axis]),dt)*(p[axis]-old.p[axis]):p[axis];
   }
   old.raw={...p};old.seen=t;
  }
 },sample(t){
  const pose={},opacity={};
  for(const [id,s] of states){
   const age=t-s.seen;
   // No prediction. Last observed coordinates fade only in the presentation.
   if(age>(s.missing?0:stale)+hold){states.delete(id);continue;}
   const a=clamp((t-s.born)/fadeIn,0,1)*clamp(1-Math.max(0,age-(s.missing?0:stale))/hold,0,1);
   if(a>0){pose[id]={...s.p};opacity[id]=a;}
  }
  return {pose:Object.keys(pose).length?pose:null,opacity};
 }};
}
// Stable pair ordering; require two distinct input frames beyond the deadband.
// Adjacent swaps avoid an inconsistent comparator when multiple limbs overlap.
export function createDepthOrder({margin=.1,frames=2}={}){
 let order=[],votes=new Map(),lastFrame=null,swaps=0;
 return {reset(){order=[];votes.clear();lastFrame=null;swaps=0;},count(){return swaps;},sort(parts,frame){
  const map=new Map(parts.map(p=>[p.id,p]));
  order=order.filter(id=>map.has(id));
  for(const p of [...parts].sort((a,b)=>a.d-b.d))if(!order.includes(p.id))order.push(p.id);
  if(frame!==lastFrame){
   lastFrame=frame;
   const next=new Map();
   for(let i=0;i<order.length;i++)for(let j=i+1;j<order.length;j++){
    const a=order[i],b=order[j],key=a+':'+b;
    if(map.get(a).d-map.get(b).d>margin)next.set(key,(votes.get(key)??0)+1);
   }
   votes=next;
   for(let pass=0;pass<order.length;pass++)for(let i=0;i<order.length-1;i++){
    const a=order[i],b=order[i+1];if((votes.get(a+':'+b)??0)>=frames){order[i]=b;order[i+1]=a;swaps++;}
   }
  }
  return order.map(id=>map.get(id));
 }};
}
export function createMotionStats(){
 let prev=null,rows=[];
 const jump=(a,b)=>valid(a)&&valid(b)?Math.hypot(a.x-b.x,a.y-b.y):null;
 const quant=(a,q)=>{const s=a.filter(finite).sort((a,b)=>a-b);return s.length?s[Math.floor((s.length-1)*q)]:null;};
 return {reset(){prev=null;rows=[];},update(t,raw,rig,visual){
  if(prev&&t>prev.t&&t-prev.t<=150)rows.push({t,a:jump(raw,prev.raw),b:jump(rig,prev.rig),c:jump(visual,prev.visual)});
  prev={t,raw,rig,visual};rows=rows.filter(r=>t-r.t<=2000).slice(-180);
 },read(){return ['a','b','c'].map(k=>({p50:quant(rows.map(r=>r[k]),.5),p95:quant(rows.map(r=>r[k]),.95)}));}};
}
