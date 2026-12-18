import {joinLink} from './join.js';
import {BONES,calibrate,normalize,jointAngle} from './mocap-core.js';
import {observedWorld,rigCalibration,rigPose} from './human-rig.js';
import {alignedPose} from './rig-alignment.js';
import {createDisplayPose} from './display-motion.js';
import {floorPoint,stableFloor,calibrateFloor,createRoomTracker,compactPoint,compactNeutral,calibrateCompact,createCompactTracker,compactPose} from './room-tracking.js';
import {createPosePipeline} from './pose-pipeline.js';
import {createCourtRenderer} from './court3d.js';
import {strikeWindow} from './strike-window.js';
import {placeRoom} from './room-rules.js';
import {createBodyRecorder} from './body-rec.js';
import {createClockSync,fetchServerTime} from './clock.js';
const $=id=>document.getElementById(id),video=$('video'),ctx=$('preview').getContext('2d'),overlay=$('joints'),overlayCtx=overlay.getContext('2d'),captureCanvas=document.createElement('canvas'),tracker=createRoomTracker(),compactTracker=createCompactTracker(),display=createDisplayPose({hold:150}),clock=createClockSync({fetchTime:fetchServerTime});
let host=null,state=null,connected=false,gen=0,stream=null,pipeline=null,active=false,starting=false,cal=null,rigCal=null,neutral=null,calibration=null,points=null,rawWorld=null,tracked=null,pose=null,lastSeen=-Infinity,lastSent=-Infinity,sending=false,serverLost=true,recording=false,recordBusy=false,beat=0,renderer=null,previousInference=0,fps=0,lastSync=0,compactObserved=null;
captureCanvas.width=320;captureCanvas.height=180;const captureCtx=captureCanvas.getContext('2d');
const text=(id,t)=>{if($(id).textContent!==t)$(id).textContent=t;},notice=t=>text('notice',t),camera=t=>text('cameraStatus',t);
const post=async(path,data={})=>{if(!host)throw Error('Serveur hôte indisponible');const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({admin:host.admin,...data})});const d=await r.json();if(!r.ok)throw Error(d.error??'Erreur HTTP '+r.status);return d;};
try{renderer=createCourtRenderer($('court'));}catch(e){notice(e.message+' — utilise la version classique.');}
$('court').addEventListener('webglcontextlost',e=>{e.preventDefault();notice('Rendu 3D interrompu. Recharge la page.');stop();renderer=null;});
const compact=()=>$('trackingMode').value==='compact';
const human=()=>state?.aiSlot===0?1:0,room=()=>state?.placement==='room'&&state.aiSlot!==null,localLive=t=>active&&!!cal&&!!tracked&&!!pose&&t-lastSeen<250,live=t=>connected&&room()&&state.bodyTracking&&localLive(t);
function controls(){const ready=!!host&&connected&&!!renderer;$('solo').disabled=!ready||recording||!!calibration;$('start').disabled=!ready||active||starting;$('stop').disabled=!active&&!starting;$('calibrate').disabled=!active||!!calibration||recording;$('cancel').hidden=!calibration;$('feed').disabled=!live(performance.now())||state?.phase!=='ready'||!!calibration;$('record').disabled=recordBusy||(!recording&&(!active||!room()||!cal||!connected));$('hand').disabled=!!calibration||recording;$('trackingMode').disabled=!!calibration||recording;$('poseMode').disabled=compact();}
fetch('/api/host').then(r=>{if(!r.ok)throw Error('Ouvre la page sur le PC hôte');return r.json();}).then(h=>{host=h;text('join','Code : '+h.pin);if(h.addresses[0]){drawQr(joinLink(h.addresses[0],h.pin));$('qr').title=h.addresses[0];}else text('join','Code : '+h.pin+' · aucune adresse Wi-Fi trouvée');controls();}).catch(e=>notice(e.message));
const events=new EventSource('/api/events');events.onmessage=e=>{state=JSON.parse(e.data);connected=true;text('status','Serveur connecté');text('p0',state.players[0]??'Joueur 1');text('p1',state.players[1]??'Joueur 2');text('score',state.score.join(' : '));const name=room()?state.players[human()]:state.players.find((p,i)=>p&&i!==state.aiSlot);text('phone',name?'Connecté : '+name:'En attente du téléphone');$('qr').hidden=!!name;controls();};events.onerror=()=>{connected=false;text('status','Serveur déconnecté');controls();};
function drawQr(value){if(typeof qrcode!=='function')return;const q=qrcode(0,'M');q.addData(value);q.make();const n=q.getModuleCount(),k=$('qr'),cell=5,c=k.getContext('2d');k.width=k.height=(n+8)*cell;c.fillStyle='#fff';c.fillRect(0,0,k.width,k.height);c.fillStyle='#000';for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(q.isDark(i,j))c.fillRect((j+4)*cell,(i+4)*cell,cell,cell);}
$('solo').onclick=async()=>{try{await post('/api/reset',{mode:'solo',immersive:true});serverLost=true;notice('Solo 3D sélectionné. Connecte le téléphone, active la caméra et calibre ta zone de jeu.');}catch(e){notice(e.message);}};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(e=>notice(e.message));
$('feed').onclick=()=>post('/api/room-feed').catch(e=>notice(e.message));
function lose(){if(!serverLost&&host){serverLost=true;post('/api/body',{lost:true}).catch(()=>{});}}
function clearTrack(){cal=null;rigCal=null;neutral=null;tracked=null;pose=null;tracker.clear();compactTracker.clear();compactObserved=null;display.reset();lastSeen=-Infinity;lose();}
async function stop(){gen++;active=false;starting=false;calibration=null;clearTrack();stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;pipeline?.stop();pipeline=null;points=null;rawWorld=null;ctx.clearRect(0,0,320,180);text('inferenceStatus','Suivi arrêté');camera('Caméra arrêtée.');if(recording)await stopRecording();controls();}
$('stop').onclick=stop;
$('start').onclick=async()=>{if(active||starting)return;starting=true;controls();const id=++gen;camera('Chargement du suivi local…');try{
 const s=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:30}},audio:false});
 if(id!==gen){s.getTracks().forEach(t=>t.stop());return;}stream=s;video.srcObject=s;await video.play();if(id!==gen)return;
 const p=createPosePipeline({onFrame:frame=>{captureCtx.save();captureCtx.translate(320,0);captureCtx.scale(-1,1);captureCtx.drawImage(frame,0,0,320,180);captureCtx.restore();},onResult:r=>{if(id===gen&&active){try{acceptPose(r);}catch(e){notice('Suivi interrompu : '+e.message);stop();}}},onStatus:message=>{if(id===gen)text('inferenceStatus',message);},fallbackFactory:async()=>{
  const vision=await import('/vision/vision_bundle.mjs'),wasm=await vision.FilesetResolver.forVisionTasks('/vision/wasm');
  return vision.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'/vision/pose_landmarker_lite.task',delegate:'CPU'},runningMode:'VIDEO',numPoses:1});
 }});
 pipeline=p;await p.start();if(id!==gen){p.stop();return;}
 active=true;starting=false;previousInference=0;camera(compact()?'Caméra active. Cadre tes épaules et bras, puis calibre ta zone.':'Caméra active. Cadre ton corps entier, puis calibre la pièce.');controls();for(const t of stream.getVideoTracks())t.addEventListener('ended',()=>{if(id===gen)stop();});
 }catch(e){if(id===gen){await stop();camera('Caméra indisponible : '+e.message);}}};
const steps=['RECULE À GAUCHE','RECULE À DROITE','AVANCE À DROITE','AVANCE À GAUCHE','REVIENS AU CENTRE'];
const compactSteps=['PLACE-TOI À GAUCHE','PLACE-TOI À DROITE','REVIENS AU CENTRE'];
$('trackingMode').onchange=()=>{clearTrack();if(compact())$('poseMode').value='skeleton';camera('Mode modifié : calibre ta zone.');controls();};
$('calibrate').onclick=()=>{if(!active)return;clearTrack();calibration={step:0,start:performance.now(),samples:[],corners:[],rig:[],neutral:[],compact:compact(),reason:'Place-toi'};notice(compact()?'Trois repères, petits pas dans un espace dégagé. Reste de face, épaules et bras visibles. Les pieds ne sont pas nécessaires.':'Reste face à la TV. Choisis quatre coins d’une petite zone dégagée où tes pieds restent visibles. Marche seulement, sans te précipiter.');controls();};
$('cancel').onclick=()=>{calibration=null;clearTrack();camera('Calibration annulée. Recommence lorsque tu es prêt.');controls();};
function updateCalibration(t,image,world){
 const c=calibration;if(!c)return;
 if(c.compact){
  const f=compactPoint(image),ref=compactNeutral(image,rawWorld,video.videoWidth/video.videoHeight);
  if(!f){c.samples=[];c.neutral=[];c.reason='ÉPAULES NON VISIBLES';return;}
  if(t-c.start<3000){c.reason='PLACE-TOI';return;}
  // Don't accept the previous marker again if the player hasn't moved.
  if((c.step===1&&f.x-c.corners[0].x<.08)||(c.step===2&&(f.x-c.corners[0].x<.025||c.corners[1].x-f.x<.025))){c.samples=[];c.neutral=[];c.reason='DÉPLACE-TOI VERS LE REPÈRE';return;}
  if(c.step===2&&!ref){c.samples=[];c.neutral=[];c.reason='RESTE DE FACE';return;}
  c.samples.push({...f,t});c.samples=c.samples.filter(p=>t-p.t<=900);
  if(c.step===2){c.neutral.push({ref,t});c.neutral=c.neutral.filter(p=>t-p.t<=900);}
  const stable=stableFloor(c.samples,t);c.reason='IMMOBILE';
  if(!stable||c.step===2&&c.neutral.length<10)return;
  if(c.step<2){c.corners.push(stable);c.step++;c.start=t;c.samples=[];c.neutral=[];return;}
  try{
   const refs=c.neutral.map(p=>p.ref),n={...refs.at(-1)},median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
   if(refs.some(r=>r.sign!==n.sign))throw Error('Reste face à la caméra');
   n.scale=median(refs.map(r=>r.scale));const z=refs.map(r=>r.worldScale).filter(Number.isFinite);n.worldScale=z.length>=10?median(z):null;
   const next=calibrateCompact(c.corners[0],c.corners[1],stable,n);cal=next;neutral=n;compactTracker.set(cal);
   camera('Zone compacte calibrée. Déplacements latéraux réels, profondeur fixe.');notice('Squelette réel et raquette sur le court. Les pieds hors cadre ne bloquent pas le jeu.');
  }catch(e){camera('Calibration refusée : '+e.message);}
  calibration=null;controls();return;
 }
 const f=floorPoint(image);
 if(t-c.start>=5000){if(f)c.samples.push({...f,t});c.samples=c.samples.filter(p=>t-p.t<=900);
  if(c.step===4){const a=calibrate(image,video.videoWidth/video.videoHeight);if(a&&world){c.rig.push(world);c.neutral.push(a);if(c.rig.length>30){c.rig.shift();c.neutral.shift();}}}
  const stable=stableFloor(c.samples,t);c.reason=f?'IMMOBILE':'PIEDS NON VISIBLES';if(stable&&(c.step<4||c.rig.length>=10)){
   if(c.step<4){c.corners.push(stable);c.step++;c.start=t;c.samples=[];}
   else{try{const next=calibrateFloor(c.corners,stable),r=rigCalibration(c.rig),n=c.neutral.at(-1);if(!r||!n)throw Error('Posture neutre instable, recommence de face');cal=next;rigCal=r;neutral=n;tracker.set(cal);display.reset();camera('Zone calibrée. Déplace-toi librement dans ce rectangle.');notice('Le joueur suit le corps et la position. La balle et la zone de frappe suivent le terrain.');}catch(e){camera('Calibration refusée : '+e.message);}calibration=null;controls();}
  }
 }
}
function imageCalibration(p){if(!neutral||![11,12,23,24].every(i=>p?.[i]&&p[i].visibility>=.65))return null;const sx=(p[11].x+p[12].x-p[23].x-p[24].x)/2,sy=(p[11].y+p[12].y-p[23].y-p[24].y)/2,scale=Math.hypot(sx*neutral.aspect,sy);return scale>.06?{...neutral,scale}:null;}
function acceptPose(r){
 const t=r.t;if(!active||!Number.isFinite(t)||performance.now()-t>250)return;
 points=r.landmarks?.[0]??null;rawWorld=r.worldLandmarks?.[0]??null;const world=observedWorld(points,rawWorld);if(calibration)updateCalibration(t,points,world);
 if(previousInference)fps=fps*.85+.15*1000/Math.max(1,t-previousInference);else fps=30;previousInference=t;
 if(recording)rec.add(t,points,rawWorld);
 if(cal&&compact()){
  const observed=compactPose(points,rawWorld,neutral),position=compactTracker.update(points,t);
  if(observed&&position){compactObserved=observed;tracked=position;lastSeen=t;}
  else if(t-lastSeen>=200){tracked=null;compactObserved=null;}
 }else if(cal){const rig=rigPose(world,rigCal),ref=normalize(points,imageCalibration(points)),aligned=alignedPose(ref,rig),feet=tracker.update(points,t);
  if(feet&&aligned){tracked=feet;lastSeen=t;display.update(aligned,t,{smooth:true,lockXY:true});}
  else if(t-lastSeen>=200){tracked=null;display.update(null,t);}
 }
 preview();
}
function preview(){const w=320,h=180;ctx.clearRect(0,0,w,h);ctx.drawImage(captureCanvas,0,0,w,h);for(const [a,b] of BONES){const p=points?.[a],q=points?.[b];if(p?.visibility>=.65&&q?.visibility>=.65){ctx.strokeStyle='#d5f780';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo((1-p.x)*w,p.y*h);ctx.lineTo((1-q.x)*w,q.y*h);ctx.stroke();}}for(const i of [11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32]){const p=points?.[i];if(p?.visibility>=.65){ctx.beginPath();ctx.fillStyle='#fbdb7a';ctx.arc((1-p.x)*w,p.y*h,2.4,0,2*Math.PI);ctx.fill();}}}
function drawOverlay(joints){
 const w=$('court').width,h=$('court').height;if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;}
 overlayCtx.clearRect(0,0,w,h);if(!joints)return;
 overlayCtx.lineCap='round';overlayCtx.lineWidth=Math.max(2,h/420);overlayCtx.strokeStyle='#e7fa83';
 for(const [a,b] of BONES){const p=joints[a],q=joints[b];if(!p||!q)continue;overlayCtx.beginPath();overlayCtx.moveTo(p.x*w,p.y*h);overlayCtx.lineTo(q.x*w,q.y*h);overlayCtx.stroke();}
 overlayCtx.fillStyle='#ffcb66';for(const p of Object.values(joints)){if(!p)continue;overlayCtx.beginPath();overlayCtx.arc(p.x*w,p.y*h,Math.max(3,h/240),0,2*Math.PI);overlayCtx.fill();}
}
async function sendBody(t){if(!host||sending||!room()||!connected||t-lastSent<50)return;if(!localLive(t)){lose();return;}lastSent=t;sending=true;serverLost=false;try{await post('/api/body',{position:tracked.x,depth:tracked.z,hand:$('hand').value,at:t});}catch(e){serverLost=true;text('status',e.message);}finally{sending=false;if(!localLive(performance.now()))lose();}}
const rec=createBodyRecorder({send:d=>post('/api/body-capture',d),render:s=>{text('recStatus',(s.on?'● Capture active':'Capture arrêtée')+' · '+s.sent+' segments · '+s.queue+' en attente'+(s.error?' · '+s.error:''));},timebase:()=>clock.get(),meta:()=>({hand:$('hand').value,calibration:null})});
async function stopRecording(){if(!recording)return;recording=false;rec.stop();recordBusy=true;controls();try{await post('/api/trace',{on:false});}catch(e){notice(e.message);}finally{recordBusy=false;$('record').textContent='Enregistrer articulations + jeu';controls();}}
$('record').onclick=async()=>{if(recording){await stopRecording();return;}recordBusy=true;controls();try{const sync=await clock.sync();if(!sync||sync.rtt>150||!active||!room())throw Error('Synchronisation ou suivi indisponible');await post('/api/trace',{on:true});if(!active){await post('/api/trace',{on:false});return;}recording=true;rec.start();beat=performance.now();lastSync=beat;$('record').textContent='Arrêter l’enregistrement';notice('Articulations et jeu enregistrés sur le PC. Active aussi l’enregistrement du téléphone pour les trois sources.');}catch(e){notice(e.message);}finally{recordBusy=false;controls();}};
let lastUi=0,lastVisual=0,visualFps=0;
function updateUi(t){const actual=live(t),c=calibration;let cue='',hit=false;
 if(c){const n=Math.ceil(Math.max(0,(c.compact?3000:5000)-(t-c.start))/1000),list=c.compact?compactSteps:steps;cue=list[c.step]+' · '+(n||c.reason);camera('Repère '+(c.step+1)+'/'+list.length+' — '+list[c.step].toLowerCase()+' · '+(n?'attente':c.reason.toLowerCase()));}
 else if(state?.placement==='room'&&state.aiSlot===null&&localLive(t))cue='APERÇU DU JOUEUR · connecte le téléphone';
 else if(state?.placement==='room'&&state.aiSlot===null)cue=!active?'Active la caméra':!cal?'Calibre la pièce':'Replace-toi dans le cadre';
 else if(!room())cue='Sélectionne Nouveau solo 3D et connecte le téléphone';
 else if(!active)cue='Active la caméra';
 else if(!cal)cue='Calibre la pièce';
 else if(!actual)cue='PAUSE — replace-toi dans le cadre';
 else if(state.phase==='ready'&&state.serve===human())cue='À TOI DE SERVIR';
 else if(state.phase==='finished')cue=state.winner===human()?'MATCH GAGNÉ':'MATCH TERMINÉ';
 else if($('guide').checked){const w=strikeWindow(state,human());if(w?.active){cue={early:'PRÉPARE TON GESTE',late:'BALLE DÉPASSÉE',lateral:'AJUSTE TON PLACEMENT',height:'ATTENDS LA BONNE HAUTEUR',in_window:'FRAPPE !'}[w.status]??'';hit=w.status==='in_window';}}
 text('instruction',cue);$('instruction').classList.toggle('hit',hit);text('tracking',actual?(compact()?'CORPS SUIVI · latéral réel / profondeur fixe':'CORPS SUIVI · placement réel'):state?.placement==='room'&&state.aiSlot===null&&localLive(t)?'CORPS SUIVI · aperçu local':active?(cal?'Suivi en attente / perdu':'Caméra active · zone non calibrée'):'Caméra éteinte');
 const i=$('hand').value==='left'?13:14,angle=jointAngle(pose?.[i-2],pose?.[i],pose?.[i+2]);
 const visible=id=>points?.[id]?.visibility>=.65&&points[id].x>=0&&points[id].x<=1&&points[id].y>=0&&points[id].y<=1;
 text('frameStatus',!active?'Caméra arrêtée':(!previousInference||t-previousInference>=250)?'En attente d’une image récente':!compactPoint(points)?'Épaules non visibles : replace ton buste dans le cadre.':!(visible(i)&&visible(i+2))?'Buste suivi · raquette non suivie':'Buste et bras suivis'+(compact()?' · pieds facultatifs':''));
 text('metrics',active?Math.round(fps)+' analyses/s · '+Math.round(visualFps)+' images/s · coude '+(angle===null?'—':Math.round(angle)+'°')+(tracked?' · X '+tracked.x.toFixed(2)+(compact()?' / profondeur fixe':' / profondeur '+tracked.z.toFixed(2)):''):'En attente du corps');controls();
}
function loop(t){try{if(lastVisual)visualFps=visualFps*.92+.08*1000/Math.max(1,t-lastVisual);else visualFps=60;lastVisual=t;if(active)pipeline?.request(video,t);pose=compact()?(t-lastSeen<250?compactObserved:null):display.sample(t).pose;if(!localLive(t))lose();sendBody(t);
 if(recording){rec.tick();if(t-beat>5000){beat=t;post('/api/trace',{on:true,beat:true}).catch(e=>{notice('Trace interrompue : '+e.message);stopRecording();});}if(t-lastSync>10000){lastSync=t;clock.sync();}}
 let renderState=state,renderTracking=live(t);
 if(state?.placement==='room'&&state.aiSlot===null&&localLive(t)){renderState={...state,aiSlot:1,players:['Aperçu de ton corps',null],paddles:[270,270],depths:[100,860]};placeRoom(renderState,0,tracked.x,tracked.z);renderTracking=true;}
 const mode=compact()?'skeleton':$('poseMode').value,joints=renderer?.render(renderState,{pose,tracking:renderTracking,hand:$('hand').value,guide:$('guide').checked,poseMode:mode,compact:compact(),now:t});drawOverlay(mode==='athlete'?null:joints);if(t-lastUi>80){lastUi=t;updateUi(t);}
 }catch(e){camera('Erreur de suivi : '+e.message);stop();notice('Suivi interrompu : '+e.message);}requestAnimationFrame(loop);}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(active||starting))stop();});window.addEventListener('pagehide',()=>{if(host){navigator.sendBeacon('/api/body',new Blob([JSON.stringify({admin:host.admin,lost:true})],{type:'application/json'}));if(recording)navigator.sendBeacon('/api/trace',new Blob([JSON.stringify({admin:host.admin,on:false})],{type:'application/json'}));}stop();});controls();requestAnimationFrame(loop);
