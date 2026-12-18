// M0.1: exploratory retargeting from MediaPipe WORLD estimates, NOT metric mocap.
const finite=Number.isFinite;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const LINKS=[[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28]];
const ids=[0,11,12,13,14,15,16,23,24,25,26,27,28];
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const length=v=>Math.hypot(v.x,v.y,v.z);
const median=a=>{const s=[...a].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const usable=(p,w)=>p&&w&&finite(p.visibility)&&p.visibility>=.65&&[p.x,p.y,w.x,w.y,w.z].every(finite)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function observedWorld(image,world){
 const out={};for(const j of ids)if(usable(image?.[j],world?.[j]))out[j]={x:world[j].x,y:world[j].y,z:world[j].z};
 return [11,12,23,24].every(j=>out[j])?out:null;
}
export function rigCalibration(frames){
 const good=frames.filter(p=>p&&[11,12,23,24].every(j=>p[j]));
 if(good.length<8)return null;
 const scales=good.map(p=>length(sub(mid(p[11],p[12]),mid(p[23],p[24]))));
 const scale=median(scales),dx=median(good.map(p=>p[12].x-p[11].x));
 if(scale<.09||Math.abs(dx)<.06||good.some(p=>Math.sign(p[12].x-p[11].x)!==Math.sign(dx))||scales.some(x=>Math.abs(x-scale)>.25*scale))return null;
 const lengths={};for(const [a,b] of LINKS){const vals=good.filter(p=>p[a]&&p[b]).map(p=>length(sub(p[b],p[a]))/scale).filter(v=>v>.08&&v<2);if(vals.length>=8)lengths[b]=median(vals);}
 return {scale,sign:Math.sign(dx),lengths};
}
export function rigPose(world,cal){
 if(!world||!cal||![11,12,23,24].every(i=>world[i]))return null;
 const h=mid(world[23],world[24]),raw={};
 for(const j of ids)if(world[j]){const v=sub(world[j],h);raw[j]={x:v.x*cal.sign/cal.scale,y:-v.y/cal.scale,z:-v.z/cal.scale};}
 const joints={};for(const j of [0,11,12,23,24])if(raw[j])joints[j]=raw[j];
 // Shoulder and hip anchors remain observed; limb directions follow observations,
 // lengths stay at neutral calibration. Missing joints remove the chain, never hallucinate.
 for(const [a,b] of LINKS){if(!joints[a]||!raw[a]||!raw[b])continue;const d=sub(raw[b],raw[a]),n=length(d),l=cal.lengths[b];if(n<.025||!finite(l))continue;joints[b]={x:joints[a].x+d.x*l/n,y:joints[a].y+d.y*l/n,z:joints[a].z+d.z*l/n};}
 return joints;
}
export function elbow3d(p,hand='right'){
 const i=hand==='left'?13:14;if(!p?.[i-2]||!p[i]||!p[i+2])return null;
 const a=sub(p[i-2],p[i]),b=sub(p[i+2],p[i]),n=length(a)*length(b);
 return n>.001?Math.acos(clamp((a.x*b.x+a.y*b.y+a.z*b.z)/n,-1,1))*180/Math.PI:null;
}
export function projectRig(p,view='front'){return {x:view==='side'?p.z:view==='three-quarter'?p.x*.82+p.z*.57:p.x,y:p.y};}
export function drawRig(ctx,pose,{view='front',cx=1000,cy=302,scale=74,hand='right',trail=[]}={}){
 const proj=p=>{const v=projectRig(p,view);return {x:cx+v.x*scale,y:cy-v.y*scale};};
 const line=(a,b,color,width)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();};
 const dot=(p,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fill();};
 if(!pose)return;
 const q={};for(const j of ids)if(pose[j])q[j]=proj(pose[j]);
 // Muted trail is recent observed wrist path, not a predicted swing or racket.
 for(let k=1;k<trail.length;k++)if(trail[k-1]&&trail[k])line(proj(trail[k-1]),proj(trail[k]),'rgba(233,194,111,'+(.08+.45*k/trail.length)+')',2);
 for(const [a,b] of [[23,25],[25,27],[24,26],[26,28]])if(q[a]&&q[b]){line(q[a],q[b],'#25435b',12);line(q[a],q[b],'#a2c2d0',2);}
 if([11,12,23,24].every(j=>q[j])){ctx.fillStyle='#387d9b';ctx.beginPath();for(const [k,j] of [11,12,24,23].entries())k?ctx.lineTo(q[j].x,q[j].y):ctx.moveTo(q[j].x,q[j].y);ctx.closePath();ctx.fill();line(q[11],q[12],'#80c4d2',3);line(q[23],q[24],'#223b50',6);}
 for(const [a,b] of [[11,13],[13,15],[12,14],[14,16]])if(q[a]&&q[b]){line(q[a],q[b],b%2===(hand==='right'?0:1)?'#d8a878':'#a7a5a1',9);line(q[a],q[b],'#f4dfbb88',1.5);}
 if(q[0]&&q[11]&&q[12]){const s={x:(q[11].x+q[12].x)/2,y:(q[11].y+q[12].y)/2};line(s,q[0],'#c99c78',8);dot(q[0],11,'#c99c78');dot({x:q[0].x,y:q[0].y-5},8,'#2c3b4a');}
 for(const j of [11,12,13,14,15,16,23,24,25,26,27,28])if(q[j])dot(q[j],3,'#f1cb73');
}
