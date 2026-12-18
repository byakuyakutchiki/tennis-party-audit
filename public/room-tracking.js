// Floor-plane calibration for a fixed, monocular webcam. Units are normalized to
// the player's explicitly sampled safe rectangle; not absolute metric 3D mocap.
const fin=Number.isFinite,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const CORNERS=[{x:-1,z:-1},{x:1,z:-1},{x:1,z:1},{x:-1,z:1}];
const valid=p=>p&&[p.x,p.y,p.visibility].every(fin)&&p.visibility>=.5&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function floorPoint(points){
 const feet=[29,30,31,32].map(i=>points?.[i]);
 if(!feet.every(valid)||![23,24,27,28].every(i=>valid(points?.[i])))return null;
 return {x:feet.reduce((a,p)=>a+p.x,0)/4,y:feet.reduce((a,p)=>a+p.y,0)/4};
}
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
export function stableFloor(samples,now,{windowMs=900,minCount=10,maxSpread=.025}={}){
 const a=samples.filter(p=>fin(p.x)&&fin(p.y)&&now-p.t>=0&&now-p.t<=windowMs);
 if(a.length<minCount)return null;
 const xs=a.map(p=>p.x),ys=a.map(p=>p.y);
 if(Math.max(...xs)-Math.min(...xs)>maxSpread||Math.max(...ys)-Math.min(...ys)>maxSpread)return null;
 return {x:median(xs),y:median(ys)};
}
const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
function solve(rows){
 const a=rows.map(r=>[...r]),n=a.length;
 for(let i=0;i<n;i++){
  let pivot=i;for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j;
  if(Math.abs(a[pivot][i])<1e-8)throw Error('Zone de jeu trop étroite ou repères alignés');
  [a[i],a[pivot]]=[a[pivot],a[i]];
  const d=a[i][i];for(let k=i;k<=n;k++)a[i][k]/=d;
  for(let j=0;j<n;j++)if(i!==j){const q=a[j][i];for(let k=i;k<=n;k++)a[j][k]-=q*a[i][k];}
 }
 return a.map(r=>r[n]);
}
export function calibrateFloor(points,center){
 if(!Array.isArray(points)||points.length!==4||!points.every(p=>p&&[p.x,p.y].every(fin)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))throw Error('Quatre repères visibles nécessaires');
 const signs=points.map((a,i)=>cross(a,points[(i+1)%4],points[(i+2)%4]));
 if(signs.some(x=>Math.abs(x)<.0015||Math.sign(x)!==Math.sign(signs[0])))throw Error('Les quatre coins doivent former un rectangle vu par la caméra');
 const rows=[];
 points.forEach(({x,y},i)=>{const a=CORNERS[i].x,b=CORNERS[i].z;rows.push([x,y,1,0,0,0,-a*x,-a*y,a],[0,0,0,x,y,1,-b*x,-b*y,b]);});
 const matrix=solve(rows),cal={matrix};
 if(!center)throw Error('Le repère central est nécessaire');
 const c=mapFloor(center,cal,{limit:Infinity});
 if(!c||Math.abs(c.x)>.4||Math.abs(c.z)>.4)throw Error('Le centre ne correspond pas aux quatre coins : recommence');
 return cal;
}
export function mapFloor(point,cal,{limit=1.18}={}){
 if(!point||!cal||![point.x,point.y].every(fin)||!Array.isArray(cal.matrix)||cal.matrix.length!==8)return null;
 const [a,b,c,d,e,f,g,h]=cal.matrix,div=g*point.x+h*point.y+1;
 if(Math.abs(div)<1e-6)return null;
 const x=(a*point.x+b*point.y+c)/div,z=(d*point.x+e*point.y+f)/div;
 if(![x,z].every(fin)||Math.abs(x)>limit||Math.abs(z)>limit)return null;
 return {x,z};
}
export function createRoomTracker({tau=45,maxGap=250}={}){
 let cal=null,last=null,at=null;
 return {set(c){cal=c;last=null;at=null;},clear(){cal=null;last=null;at=null;},update(points,t){
  const raw=mapFloor(floorPoint(points),cal);if(!raw||!fin(t)||at!==null&&t<=at)return null;
  const p={x:clamp(raw.x,-1,1),z:clamp(raw.z,-1,1)},a=at===null||t-at>maxGap?1:1-Math.exp(-(t-at)/tau);
  last=last?{x:last.x+(p.x-last.x)*a,z:last.z+(p.z-last.z)*a}:p;at=t;return {...last};
 }};
}

// Compact salon: shoulders are the observed root. Depth is FIXED, not measured.
// Coordinates are mirrored as on TV; no lower-body landmarks are required.
const seen=p=>valid(p)&&p.visibility>=.65;
const shoulders=[11,12],compactJoints=[0,11,12,13,14,15,16,23,24,25,26,27,28];
export function compactPoint(points){
 if(!shoulders.every(i=>seen(points?.[i])))return null;
 return {x:1-(points[11].x+points[12].x)/2,y:(points[11].y+points[12].y)/2};
}
export function compactNeutral(points,world,aspect){
 const center=compactPoint(points);
 if(!center||!fin(aspect)||aspect<=0)return null;
 const a=points[11],b=points[12],dx=(b.x-a.x)*aspect,span=Math.hypot(dx,b.y-a.y);
 // Neutral facing TV; fixed image scale derived from measured shoulder width.
 if(span<.06||Math.abs(dx)<.06)return null;
 const wa=world?.[11],wb=world?.[12];
 const ws=wa&&wb&&[wa.x,wa.y,wa.z,wb.x,wb.y,wb.z].every(fin)?Math.hypot(wa.x-wb.x,wa.y-wb.y,wa.z-wb.z):0;
 return {aspect,scale:span/.86,sign:Math.sign(dx),worldScale:ws>.06?ws/.86:null};
}
export function calibrateCompact(left,right,center,ref){
 if(![left,right,center].every(p=>p&&fin(p.x)&&fin(p.y))||!ref||!fin(ref.scale)||ref.scale<=0)throw Error('Épaules visibles au centre nécessaires');
 if(right.x-left.x<.08||center.x-left.x<.025||right.x-center.x<.025)throw Error('Écarte légèrement les repères gauche et droite, puis reviens au centre');
 return {left:left.x,right:right.x,center:center.x,ref:{...ref}};
}
export function mapCompact(points,cal){
 const p=compactPoint(points);
 if(!p||!cal)return null;
 const dx=p.x-cal.center,span=dx<0?cal.center-cal.left:cal.right-cal.center;
 if(!fin(span)||span<=0)return null;
 return {x:clamp(dx/span,-1,1),z:0};
}
export function createCompactTracker({tau=85,maxGap=250}={}){
 let cal=null,last=null,at=null;
 return {set(c){cal=c;last=null;at=null;},clear(){cal=null;last=null;at=null;},update(points,t){
  const next=mapCompact(points,cal);if(!next||!fin(t)||at!==null&&t<=at)return null;
  const a=at===null||t-at>maxGap?1:1-Math.exp(-(t-at)/tau);
  last={x:last?last.x+(next.x-last.x)*a:next.x,z:0};at=t;return {...last};
 }};
}
export function compactPose(points,world,ref){
 const c=compactPoint(points);
 if(!c||!ref||!fin(ref.scale)||ref.scale<=0)return null;
 const a=world?.[11],b=world?.[12],hasZ=fin(ref.worldScale)&&ref.worldScale>0&&[a?.z,b?.z].every(fin);
 const rootZ=hasZ?(a.z+b.z)/2:0,out={};
 for(const j of compactJoints){
  const p=points?.[j];if(!seen(p))continue;
  const z=hasZ&&fin(world?.[j]?.z)?-(world[j].z-rootZ)/ref.worldScale:0;
  out[j]={x:(p.x-(1-c.x))*ref.aspect*ref.sign/ref.scale,y:(c.y-p.y)/ref.scale,z};
 }
 return out;
}
