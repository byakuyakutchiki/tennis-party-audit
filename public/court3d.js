import {add,sub,mul,dot,cross,unit,tubeGeometry,athleteWorld,compactAthleteWorld,idlePose,drawRacket} from './athlete3d.js';
import {skinBuffers,skinMatrices,athletePalette,SKIN_BONES} from './athlete-model.js';
import {roomLine,heldBall} from './room-rules.js';
import {windowBounds,strikeWindow} from './strike-window.js';
const I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],X=[1,0,0],Y=[0,1,0],Z=[0,0,1];
const matMul=(a,b)=>Array.from({length:16},(_,i)=>{const c=i>>2,r=i%4;return [0,1,2,3].reduce((s,k)=>s+a[k*4+r]*b[c*4+k],0);});
export function perspective(fov,aspect,n,f){const s=1/Math.tan(fov/2);return [s/aspect,0,0,0,0,s,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0];}
export function lookAt(eye,target){const z=unit(sub(eye,target)),x=unit(cross(Y,z)),y=cross(z,x);return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];}
export const courtPoint=(x,y,z=0)=>[(y-270)/40,z/40,(480-x)/40];
// Follow depth with a consistent shoulder/back view; partial lateral follow
// keeps actual left/right motion apparent against the fixed court markings.
export function roomView(anchor,side,aspect){
 const cameraX=anchor[0]*.56,depthAnchor=side*8.5+(anchor[2]-side*8.5)*.68,eye=[cameraX,3.05,depthAnchor+side*6.35];
 const target=[cameraX,.10,depthAnchor-side*5];
 const fov=aspect<1.2?Math.min(1.05,.78*1.2/aspect):.78;
 return {eye,vp:matMul(perspective(fov,aspect,.1,65),lookAt(eye,target))};
}
export function projectPoint(p,vp){
 const q=[...p,1],v=[0,1,2,3].map(r=>q.reduce((n,x,c)=>n+x*vp[c*4+r],0));if(v[3]<=0)return null;
 return {x:.5+v[0]/v[3]*.5,y:.5-v[1]/v[3]*.5,depth:v[2]/v[3]};
}
function sphere(){const positions=[],normals=[],indices=[];const rows=12,cols=20;for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){const a=i/rows*Math.PI,b=j/cols*2*Math.PI,p=[Math.sin(a)*Math.cos(b),Math.cos(a),Math.sin(a)*Math.sin(b)];positions.push(...p);normals.push(...p);if(i&&j){const k=i*(cols+1)+j;indices.push(k,k-1,k-cols-1,k-1,k-cols-2,k-cols-1);}}return {positions,normals,indices};}
function cube(){const positions=[],normals=[],indices=[];for(const [n,u,v] of [[X,Y,Z],[mul(X,-1),Y,Z],[Y,X,Z],[mul(Y,-1),X,Z],[Z,X,Y],[mul(Z,-1),X,Y]]){const k=positions.length/3;for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){positions.push(...add(n,add(mul(u,a),mul(v,b))));normals.push(...n);}indices.push(k,k+1,k+2,k,k+2,k+3);}return {positions,normals,indices};}
const colors=new Map();function rgb(s){if(!colors.has(s))colors.set(s,[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255));return colors.get(s);}
// Only the opponent AI may use a prepared pose. The player on the 3D court
// never stands in for missing webcam data, including before room mode starts.
export function courtPlayerDisplay(state,i,{pose=null,tracking=false,hand='right',poseMode='skeleton',strokeAge=Infinity}={}){
 const human=state?.aiSlot===0?1:0,isHuman=i===human;
 if(state?.placement!=='room'||!state.players?.[i])return null;
 const source=isHuman?(tracking?pose:null):i===state.aiSlot?idlePose(strokeAge,0,'right'):null;
 if(!source)return null;
 return {source,hand:isHuman?hand:'right',skin:!isHuman||poseMode!=='skeleton',racket:true,diagnostic:isHuman&&tracking};
}
export function createCourtRenderer(canvas){
 const gl=canvas.getContext('webgl',{antialias:true,alpha:false});if(!gl)throw Error('WebGL indisponible sur ce navigateur');
 const shader=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
 const program=gl.createProgram();
 gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec3 p,n; uniform mat4 vp,model; uniform mat3 normal; varying vec3 vNormal,vPos; void main(){vec4 w=model*vec4(p,1.);vPos=w.xyz;vNormal=normalize(normal*n);gl_Position=vp*w;}'));
 const frag='precision mediump float; varying vec3 vNormal,vPos; uniform vec3 color,eye; void main(){vec3 n=normalize(vNormal);vec3 l=normalize(vec3(-.6,.9,.4)),l2=normalize(vec3(.6,.65,-.65));float d=max(0.,dot(n,l));float rim=max(0.,dot(n,l2));float spec=pow(max(0.,dot(n,normalize(l+normalize(eye-vPos)))),28.);vec3 c=color*(.47+.54*d+.20*rim)+vec3(.055)*spec;float fog=smoothstep(27.,55.,distance(vPos,eye));gl_FragColor=vec4(mix(c,vec3(.055,.105,.15),fog),1.);}';
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,frag));
 gl.bindAttribLocation(program,0,'p');gl.bindAttribLocation(program,1,'n');
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const loc={};for(const k of ['vp','model','normal','color','eye'])loc[k]=gl.getUniformLocation(program,k);const ap=gl.getAttribLocation(program,'p'),an=gl.getAttribLocation(program,'n');gl.enableVertexAttribArray(ap);gl.enableVertexAttribArray(an);gl.enable(gl.DEPTH_TEST);
 const make=()=>({p:gl.createBuffer(),n:gl.createBuffer(),i:gl.createBuffer(),count:0});
 function upload(m,data,dynamic=false){const usage=dynamic?gl.DYNAMIC_DRAW:gl.STATIC_DRAW;for(const [k,a] of [['p',data.positions],['n',data.normals]]){gl.bindBuffer(gl.ARRAY_BUFFER,m[k]);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(a),usage);}gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.i);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(data.indices),usage);m.count=data.indices.length;return m;}
 const ballMesh=upload(make(),sphere()),boxMesh=upload(make(),cube()),dyn=make();
 function draw(m,model,normal,color){gl.uniformMatrix4fv(loc.model,false,model);gl.uniformMatrix3fv(loc.normal,false,normal);gl.uniform3fv(loc.color,rgb(color));gl.bindBuffer(gl.ARRAY_BUFFER,m.p);gl.vertexAttribPointer(ap,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,m.n);gl.vertexAttribPointer(an,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.i);gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0);}
 // The original authored skin is uploaded ONCE. Vertex skinning runs on GPU;
 // the main thread sends only the measured bone transforms, never 11k vertices.
 const skinProgram=gl.createProgram(),num=SKIN_BONES.length;
 const skinVert='attribute vec3 p,n,center,weights; uniform mat4 vp,bones['+num+']; uniform mat3 rots['+num+']; varying vec3 vNormal,vPos; void main(){int a=int(weights.x+.5),b=int(weights.y+.5);float t=weights.z;vec3 c=mix((bones[a]*vec4(center,1.)).xyz,(bones[b]*vec4(center,1.)).xyz,t);vec3 delta=p-center;vec3 d=mix(rots[a]*delta,rots[b]*delta,t);if(t>0.&&t<1.&&length(d)>0.000001)d*=length(delta)/length(d);vPos=c+d;vNormal=normalize(mix(rots[a]*n,rots[b]*n,t));gl_Position=vp*vec4(vPos,1.);}';
 gl.attachShader(skinProgram,shader(gl.VERTEX_SHADER,skinVert));gl.attachShader(skinProgram,shader(gl.FRAGMENT_SHADER,frag));
 for(const [i,n] of ['p','n','center','weights'].entries())gl.bindAttribLocation(skinProgram,i,n);
 gl.linkProgram(skinProgram);if(!gl.getProgramParameter(skinProgram,gl.LINK_STATUS))throw Error('Skinning GPU : '+gl.getProgramInfoLog(skinProgram));
 const sl={};for(const k of ['vp','color','eye','bones[0]','rots[0]'])sl[k]=gl.getUniformLocation(skinProgram,k);
 const skinMeshes=skinBuffers().map(part=>{
  const m=upload(make(),part);for(const k of ['centers','weights']){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(part[k]),gl.STATIC_DRAW);m[k]=b;}
  return {...m,name:part.name,needed:part.needed};
 });
 function renderSkin(world,style,vp,eye){
  const skin=skinMatrices(world);if(!skin)return;const palette=athletePalette(style);
  gl.useProgram(skinProgram);gl.uniformMatrix4fv(sl.vp,false,vp);gl.uniform3fv(sl.eye,eye);
  gl.uniformMatrix4fv(sl['bones[0]'],false,new Float32Array(skin.matrices));gl.uniformMatrix3fv(sl['rots[0]'],false,new Float32Array(skin.rotations));
  gl.enableVertexAttribArray(2);gl.enableVertexAttribArray(3);
  for(const m of skinMeshes){if(!m.needed.every(k=>skin.available.has(k)))continue;
   gl.uniform3fv(sl.color,rgb(palette[m.name]));
   for(const [i,b] of [m.p,m.n,m.centers,m.weights].entries()){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.vertexAttribPointer(i,3,gl.FLOAT,false,0,0);}
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.i);gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0);
  }
  gl.disableVertexAttribArray(2);gl.disableVertexAttribArray(3);gl.useProgram(program);
 }
 const ident3=[1,0,0,0,1,0,0,0,1];
 function shape(mesh,p,s,color,axes=[X,Y,Z]){const a=axes.map(unitAxis=>unit(unitAxis));const columns=a.flatMap((v,i)=>[...mul(v,s[i]),0]);draw(mesh,[...columns,...p,1],a.flatMap((v,i)=>mul(v,1/Math.max(.0001,s[i]))),color);}
 const r={ellipsoid:(p,s,c,a)=>shape(ballMesh,p,s,c,a),tube:(p,s,c,n,ref)=>draw(upload(dyn,tubeGeometry(p,s,n,ref),true),I,ident3,c),segment:(a,b,ra,rb,c)=>{const axis=unit(sub(b,a)),u=unit(cross(axis,Math.abs(axis[1])>.9?X:Y)),v=cross(axis,u);shape(ballMesh,mul(add(a,b),.5),[ra,Math.hypot(...sub(b,a))*.5,rb],c,[u,axis,v]);}};
 const box=(p,s,c)=>shape(boxMesh,p,s,c);
 function line(x1,y1,x2,y2,c='#d9e8e4'){const a=courtPoint(x1,y1,.15),b=courtPoint(x2,y2,.15);box(mul(add(a,b),.5),[Math.abs(a[0]-b[0])/2+.024,.012,Math.abs(a[2]-b[2])/2+.024],c);}
 function court(side){box([0,-.31,0],[24,.15,26],'#263744');box([0,-.095,0],[7.25,.05,12.5],'#1b666b');box([0,-.012,0],[5.375,.012,10.05],'#297886');for(const y of [55,485])line(80,y,880,y);for(const x of [80,880,280,680,480])line(x,55,x,485);line(280,270,680,270);
  for(const s of [-1,1]){box([s*7.9,.45,0],[.22,.45,13],'#263b4a');for(let i=0;i<4;i++){box([s*(8.4+i*.88),.25+i*.27,0],[.43,.25+i*.27,13],'#344958');for(let j=-11;j<=11;j+=2)box([s*(8.3+i*.88),.58+i*.54,j],[.27,.14,.7],i%2?'#41596a':'#2e4657');}}
  for(const s of [-side]){box([0,2.1,s*14],[12,2.1,.16],'#233745');box([0,.52,s*13.78],[12,.52,.06],'#182e3c');box([0,1.08,s*13.7],[12,.035,.03],'#6c9c9b');for(let j=-9;j<=9;j+=3){box([j,2.7,s*13.65],[.97,.65,.035],'#2d4a59');box([j,3.57,s*13.72],[.95,.055,.09],'#c4e0e1');}}
  // Real mesh net and posts: depth-tested with players and ball.
  for(const s of [-1,1])box([s*5.7,.52,0],[.045,.52,.045],'#b5c3c6');box([0,.94,0],[5.7,.027,.027],'#e8eede');
  for(let i=0;i<=36;i++)box([-5.7+i*11.4/36,.45,0],[.009,.45,.009],'#92afb6');for(let i=1;i<=6;i++)box([0,i*.135,0],[5.7,.008,.009],'#92afb6');
 }
 const strokes=[null,null];let lastState=null,receivedAt=0;
 function render(state,{pose=null,tracking=false,hand='right',guide=true,poseMode='skeleton',compact=false,racket=null,now=performance.now()}={}){
  if(gl.isContextLost())return;const w=Math.max(1,Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,1.5))),h=Math.max(1,Math.round(canvas.clientHeight*Math.min(devicePixelRatio||1,1.5)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);gl.clearColor(.055,.105,.15,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const human=state?.aiSlot===0?1:0,side=human===0?1:-1,anchor=courtPoint(state?roomLine(state,human):100,state?.paddles?.[human]??270),{eye,vp}=roomView(anchor,side,w/h);gl.useProgram(program);gl.uniformMatrix4fv(loc.vp,false,vp);gl.uniform3fv(loc.eye,eye);court(side);if(!state)return null;
  let diagnostic=null;
  if(state!==lastState){lastState=state;receivedAt=now;}
  if(guide&&state.placement==='room'&&tracking){const a=windowBounds(human,state.paddles[human],state),cue=strikeWindow(state,human),c=cue?.status==='in_window'?'#d7f65d':'#62a6a4';line(a.near,a.left,a.near,a.right,c);line(a.far,a.left,a.far,a.right,c);line(a.near,a.left,a.far,a.left,c);line(a.near,a.right,a.far,a.right,c);}
  for(const i of [0,1]){
   if(!state.players[i])continue;const isHuman=i===human,s=i===0?1:-1,anchor=courtPoint(roomLine(state,i),state.paddles[i]);const e=state.strokes?.[i];if(e&&strokes[i]?.at!==e.at)strokes[i]={at:e.at,now};if(!e)strokes[i]=null;
   const player=courtPlayerDisplay(state,i,{pose,tracking,hand,poseMode,strokeAge:strokes[i]?now-strokes[i].now:Infinity});
   if(!player)continue;const world=(isHuman&&compact?compactAthleteWorld:athleteWorld)(player.source,anchor,s);if(world){
    r.ellipsoid([anchor[0],.022,anchor[2]],[.44,.009,.27],'#20535b');
    const style={shirt:isHuman?'#17647b':'#b75d3e',skin:isHuman?'#a77555':'#d9ad88'};
    if(player.skin&&!(isHuman&&compact))renderSkin(world,style,vp,eye);
    const j=player.hand==='left'?15:16;
    if(player.racket&&world[j]&&world[j-2])drawRacket(r,world[j],world[j-2],s,state.poses?.[i]?.angle??0,style.skin,false,isHuman?racket:null);
    if(player.diagnostic)diagnostic=Object.fromEntries(Object.entries(world).map(([k,p])=>[k,projectPoint(p,vp)]));
   }
  }
  if(state.phase==='ready'||state.phase==='playing'){let b=state.phase==='ready'?heldBall(state,state.serve):{...state.ball};if(state.phase==='playing'&&tracking&&state.placement==='room'){const dt=Math.min(.045,Math.max(0,(now-receivedAt)/1000));b.x+=b.vx*dt;b.y+=b.vy*dt;b.z=Math.max(0,(b.z??0)+(b.vz??0)*dt-197.5*dt*dt);}const p=courtPoint(b.x,b.y,Math.max(4,b.z??8));r.ellipsoid([p[0],.027,p[2]],[.12,.01,.12],'#294e49');r.ellipsoid(p,[.10,.10,.10],'#d2f53d');}
  return diagnostic;
 }
 return {render};
}
