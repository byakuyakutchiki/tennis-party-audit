// Presentation alignment diagnostic. The 2D reference is an image observation, not metric ground truth.
const finite=Number.isFinite;
const valid2=p=>p&&finite(p.x)&&finite(p.y);
const valid3=p=>valid2(p)&&finite(p.z);
const core=[11,12,23,24];
const links=[[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28]];
const ids=[0,11,12,13,14,15,16,23,24,25,26,27,28];
// Exact front view x/y, optional estimated depth only. Never feed into physics or metric angle computation.
// Missing chain disappears; 2D-only joints use zero display depth, explicitly marked as such.
export function alignedPose(reference,rig){
 if(!core.every(i=>valid2(reference?.[i])))return null;
 const out={};
 const put=i=>{const p=reference[i];if(valid2(p))out[i]={x:p.x,y:p.y,z:valid3(rig?.[i])?rig[i].z:0};};
 for(const i of [0,...core])put(i);
 for(const [a,b] of links)if(out[a])put(b);
 return out;
}
function trunk(p){
 if(!core.every(i=>valid2(p?.[i])))return null;
 const h={x:(p[23].x+p[24].x)/2,y:(p[23].y+p[24].y)/2};
 const s=Math.hypot((p[11].x+p[12].x)/2-h.x,(p[11].y+p[12].y)/2-h.y);
 return s>.05?{h,s}:null;
}
export function alignmentReport(reference,rig,hand='right'){
 const a=trunk(reference),b=trunk(rig);
 const pairs=a&&b?ids.filter(i=>valid2(reference?.[i])&&valid3(rig?.[i])):[];
 const e=i=>Math.hypot((reference[i].x-a.h.x)/a.s-(rig[i].x-b.h.x)/b.s,(reference[i].y-a.h.y)/a.s-(rig[i].y-b.h.y)/b.s);
 const wrist=hand==='left'?15:16;
 return {matched:pairs.length,rms:pairs.length?Math.sqrt(pairs.reduce((s,i)=>s+e(i)**2,0)/pairs.length):null,wrist:pairs.includes(wrist)?e(wrist):null,depthKnown:pairs.length,imageScale:a?.s??null};
}
export function alignmentSegments(reference,rig){
 const a=trunk(reference),b=trunk(rig);if(!a||!b)return [];
 return ids.filter(i=>valid2(reference?.[i])&&valid3(rig?.[i])).map(i=>({id:i,from:{x:reference[i].x,y:reference[i].y},to:{x:a.h.x+(rig[i].x-b.h.x)*a.s/b.s,y:a.h.y+(rig[i].y-b.h.y)*a.s/b.s}}));
}
