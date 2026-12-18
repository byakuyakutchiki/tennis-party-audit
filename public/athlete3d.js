// Original procedural athlete geometry. Arms and legs are continuous tapered meshes
// through the real elbow/knee/ankle positions, not stick-figure line segments.
export const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n);
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const len=v=>Math.hypot(...v),unit=(v,f=[0,1,0])=>len(v)>1e-6?mul(v,1/len(v)):f;
export const lerp=(a,b,t)=>add(a,mul(sub(b,a),t)),mid=(a,b)=>lerp(a,b,.5);
const valid=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
// Dynamic mesh: parallel-transported cross-section normals avoid twists at the elbow.
export function tubeGeometry(points,radii,sides=12,reference=[1,0,0]){
 if(points.length<2||points.length!==radii.length)throw Error('Tube invalide');
 const positions=[],normals=[],indices=[];let previous=reference;
 for(let i=0;i<points.length;i++){
  const t=unit(sub(points[Math.min(i+1,points.length-1)],points[Math.max(0,i-1)]));
  let u=sub(previous,mul(t,dot(previous,t)));
  if(len(u)<.01){const axis=Math.abs(t[0])<.8?[1,0,0]:[0,0,1];u=sub(axis,mul(t,dot(axis,t)));}
  u=unit(u);const v=unit(cross(t,u));previous=u;
  const [rx,rz]=Array.isArray(radii[i])?radii[i]:[radii[i],radii[i]];
  for(let j=0;j<sides;j++){
   const a=j*2*Math.PI/sides,c=Math.cos(a),s=Math.sin(a);
   positions.push(...add(points[i],add(mul(u,c*rx),mul(v,s*rz))));
   normals.push(...unit(add(mul(u,c/Math.max(.0001,rx)),mul(v,s/Math.max(.0001,rz)))));
  }
  if(i)for(let j=0;j<sides;j++){const a=(i-1)*sides+j,b=(i-1)*sides+(j+1)%sides,c=i*sides+j,d=i*sides+(j+1)%sides;indices.push(a,b,c,b,d,c);}
 }
 // End caps with their own rings are unnecessary: all anatomical ends join a hand, head, shoe, or torso.
 return {positions,normals,indices};
}
export function athleteWorld(pose,anchor,side=1,scale=.48){
 if(!pose||![11,12,23,24].every(i=>valid(pose[i])))return null;
 const feet=[27,28].filter(i=>valid(pose[i])).map(i=>pose[i]);
 const footX=feet.length?feet.reduce((a,p)=>a+p.x,0)/feet.length:0;
 const footZ=feet.length?feet.reduce((a,p)=>a+p.z,0)/feet.length:0;
 const hipHeight=feet.length?Math.max(.52,Math.min(1.25,-Math.min(...feet.map(p=>p.y))*scale+.09)):.87;
 const out={};for(const [i,p] of Object.entries(pose))if(valid(p))out[i]=[anchor[0]+(p.x-footX)*scale*side,hipHeight+p.y*scale,anchor[2]-(p.z-footZ)*scale*side];
 return out;
}
// Shoulder-relative compact pose: virtual shoulder height is fixed, not measured.
export function compactAthleteWorld(pose,anchor,side=1,scale=.48){
 if(!pose||![11,12].every(i=>valid(pose[i])))return null;
 const out={};for(const [i,p] of Object.entries(pose))if(valid(p))out[i]=[anchor[0]+p.x*scale*side,1.35+p.y*scale,anchor[2]-p.z*scale*side];
 return out;
}
export function idlePose(age=Infinity,walk=0,hand='right'){
 const p={0:{x:0,y:1.55,z:.12},11:{x:-.43,y:1,z:0},12:{x:.43,y:1,z:0},23:{x:-.29,y:0,z:0},24:{x:.29,y:0,z:0},
 13:{x:-.61,y:.43,z:.14},14:{x:.64,y:.43,z:.14},15:{x:-.51,y:.03,z:.38},16:{x:.52,y:.55,z:.48},
 25:{x:-.39,y:-.88,z:.08},26:{x:.39,y:-.88,z:.08},27:{x:-.43,y:-1.72,z:.01+walk},28:{x:.43,y:-1.72,z:-.01-walk}};
 if(age<500){const i=hand==='left'?13:14,j=i+2,sign=hand==='left'?-1:1,a=Math.sin(Math.PI*Math.min(1,age/500));p[i]={x:sign*(.65+.6*a),y:.65+.25*a,z:.3*a};p[j]={x:sign*(.6+.95*a),y:.8+.4*a,z:.9*a};}
 return p;
}
const DARK='#202a36',WHITE='#eaf2f4',SHOE='#d7e3e5';
// Shared by the display and the contact diagnostic, so both use the same racket.
// orient = {shaft, normal} from the phone (court axes); without it the forearm and
// the G1 angle give an approximate racket (full hand twist is then not inferred).
export function racketGeometry(wrist,elbow,side,angle,orient=null){
 const direction=unit(sub(wrist,elbow),[.3,.7,-side*.4]),forward=[0,0,-side],hand=add(wrist,mul(direction,.052));
 let axis,u;
 if(orient){axis=unit(orient.shaft,[.3,.8,-side*.3]);u=unit(cross(axis,orient.normal),[side,0,0]);}
 else{const a=(Number.isFinite(angle)?angle:0)*Math.PI/180;axis=unit(add(mul(direction,.8),[Math.sin(a)*.5*side,.36*Math.cos(a),-.25*side]),[.3,.8,-side*.3]);u=unit(cross(axis,forward),[side,0,0]);}
 return {hand,axis,u,v:unit(cross(axis,u)),head:add(hand,mul(axis,.43))};
}
export function drawRacket(r,wrist,elbow,side,angle,skin,drawHand=true,orient=null){
 const {hand,axis,u,v}=racketGeometry(wrist,elbow,side,angle,orient);
 if(drawHand){r.ellipsoid(hand,[.043,.074,.036],skin,[u,axis,v]);r.ellipsoid(add(hand,mul(u,.033)),[.022,.035,.023],skin,[u,axis,v]);}
 const grip=add(hand,mul(axis,.08)),throat=add(hand,mul(axis,.28)),head=add(hand,mul(axis,.43));
 r.segment(grip,throat,.022,.018,'#d7e4ea');r.segment(grip,add(hand,mul(axis,-.04)),.023,.024,'#283039');
 for(const s of [-1,1])r.segment(throat,add(head,mul(u,s*.101)),.014,.014,'#b3e355');
 // A genuine oval frame, not a painted icon. Strings lie on the racket face.
 const ring=Array.from({length:29},(_,i)=>{const a=i/28*2*Math.PI;return add(head,add(mul(u,.126*Math.cos(a)),mul(axis,.181*Math.sin(a))));});
 r.tube(ring,ring.map(()=>.014),'#b3e355',8,u);
 for(let i=-3;i<=3;i++){const x=i*.028,dy=.166*Math.sqrt(Math.max(0,1-(x/.116)**2));r.segment(add(head,add(mul(u,x),mul(axis,-dy))),add(head,add(mul(u,x),mul(axis,dy))),.0019,.0019,'#e1e9de');}
 for(let i=-4;i<=4;i++){const y=i*.033,dx=.116*Math.sqrt(Math.max(0,1-(y/.166)**2));r.segment(add(head,add(mul(axis,y),mul(u,-dx))),add(head,add(mul(axis,y),mul(u,dx))),.0019,.0019,'#e1e9de');}
}
export function drawAthlete(r,p,{side=1,shirt='#226c9f',skin='#a8714f',hair='#27252b',hand='right',angle=0}={}){
 if(!p||![11,12,23,24].every(i=>p[i]))return false;
 const shoulders=mid(p[11],p[12]),hips=mid(p[23],p[24]),sAxis=unit(sub(p[12],p[11]),[side,0,0]),up=unit(sub(shoulders,hips)),forward=unit(cross(up,sAxis),[0,0,-side]);
 const sw=Math.min(.29,Math.max(.165,len(sub(p[12],p[11]))*.5)),hw=Math.min(.21,Math.max(.125,len(sub(p[24],p[23]))*.5));
 // Connected athletic jersey: wider chest, shaped waist, hips and collar.
 const torso=[add(hips,mul(up,-.055)),hips,lerp(hips,shoulders,.34),lerp(hips,shoulders,.68),lerp(hips,shoulders,.91),add(shoulders,mul(up,.035))];
 r.tube(torso,[[hw*.95,.115],[hw*1.03,.12],[hw*.91,.105],[sw*.91,.13],[sw*.96,.116],[sw*.72,.085]],shirt,20,sAxis);
 r.tube([add(hips,mul(up,-.08)),add(hips,mul(up,.025))],[[hw*1.07,.121],[hw*1.07,.12]],DARK,18,sAxis);
 // Neck and a head anchored to the shoulder center, even if the nose disappears.
 const nose=p[0],headUp=nose?unit(add(mul(up,.7),mul(unit(sub(nose,shoulders),up),.3)),up):up;
 const neck=add(shoulders,mul(headUp,.09)),head=add(shoulders,mul(headUp,.205));
 r.segment(shoulders,neck,.063,.052,skin);
 const headX=unit(sub(sAxis,mul(headUp,dot(sAxis,headUp))),sAxis),headZ=unit(cross(headX,headUp),[0,0,side]);
 r.ellipsoid(head,[.104,.137,.102],skin,[headX,headUp,headZ]);
 r.ellipsoid(add(head,mul(headUp,.082)),[.108,.066,.104],hair,[headX,headUp,headZ]);
 for(const s of [-1,1]){r.ellipsoid(add(head,mul(headX,s*.102)),[.021,.038,.023],skin,[headX,headUp,headZ]);r.ellipsoid(add(add(head,mul(forward,.092)),add(mul(headX,s*.034),mul(headUp,.012))),[.013,.008,.006],'#30292a',[headX,headUp,headZ]);}
 r.ellipsoid(add(add(head,mul(forward,.104)),mul(headUp,-.013)),[.021,.028,.018],skin,[headX,headUp,headZ]);
 // Each arm has one continuous mesh through its measured elbow and wrist.
 for(const [a,b,c,dominant] of [[11,13,15,hand==='left'],[12,14,16,hand==='right']]){
  if(!p[a]||!p[b])continue;const sh=p[a],el=p[b],wr=p[c],upper=lerp(sh,el,.22);
  r.ellipsoid(sh,[.105,.10,.10],shirt);
  r.tube([sh,lerp(sh,el,.14),upper], [.103,.103,.086],shirt,14,sAxis);
  if(wr){
   r.tube([lerp(sh,el,.18),lerp(sh,el,.43),lerp(sh,el,.76),el,lerp(el,wr,.22),lerp(el,wr,.55),wr],[.077,.079,.061,.052,.061,.054,.037],skin,16,sAxis);
   r.ellipsoid(el,[.052,.052,.052],skin);
   if(dominant){r.tube([lerp(el,wr,.88),wr],[.042,.042],WHITE,12,sAxis);drawRacket(r,wr,el,side,angle,skin);}
   else{const axis=unit(sub(wr,el)),u=unit(cross(axis,forward),sAxis);r.ellipsoid(add(wr,mul(axis,.035)),[.041,.066,.034],skin,[u,axis,unit(cross(u,axis))]);}
  }else r.tube([upper,lerp(upper,el,.6),el],[.078,.065,.052],skin,14,sAxis);
 }
 for(const [a,b,c] of [[23,25,27],[24,26,28]]){
  if(!p[a]||!p[b])continue;const hip=p[a],knee=p[b],ankle=p[c],hem=lerp(hip,knee,.66);
  r.tube([add(hip,mul(up,.026)),lerp(hip,knee,.32),hem],[[.13,.122],[.118,.105],[.098,.091]],DARK,16,sAxis);
  if(!ankle){r.tube([hem,knee],[.083,.065],skin,12,sAxis);continue;}
  r.tube([hem,lerp(hip,knee,.85),knee,lerp(knee,ankle,.24),lerp(knee,ankle,.53),ankle],[.081,.075,.064,.073,.06,.04],skin,16,sAxis);
  r.ellipsoid(knee,[.063,.062,.063],skin);
  r.tube([lerp(knee,ankle,.77),ankle],[.054,.048],WHITE,14,sAxis);
  const shoe=[ankle[0]+forward[0]*.073,Math.max(.055,ankle[1]-.047),ankle[2]+forward[2]*.073];
  r.ellipsoid(shoe,[.069,.055,.142],SHOE,[sAxis,[0,1,0],forward]);
  r.ellipsoid(add(shoe,[0,-.037,0]),[.073,.022,.149],'#373f45',[sAxis,[0,1,0],forward]);
 }
 return true;
}
