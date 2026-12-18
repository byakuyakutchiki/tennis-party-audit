// S1 : enregistrement local des articulations (jamais l'image). Segments de 10 s envoyés au PC hôte, renvoi sans doublon
// comme rec.js. Seuls le nez (orientation de la tête) et les articulations 11–32 sont gardés : pas les yeux, oreilles ni la bouche.
export const JOINTS=[0,...Array.from({length:22},(_,k)=>11+k)],SEGMENT_MS=10000,MAX_FRAMES=1200,MAX_QUEUE=30;
const newId=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');
const r4=x=>Math.round(x*1e4)/1e4,fin=x=>Number.isFinite(x);

// Une image MediaPipe → coordonnées image (x, y, z, visibilité) et monde en mètres centrées bassin (x, y, z), arrondies.
export function frame(t,landmarks,world){
 if(!fin(t)||!Array.isArray(landmarks))return null;
 const c=[],w=Array.isArray(world)?[]:null;
 for(const j of JOINTS){const p=landmarks[j];if(!p||![p.x,p.y,p.z].every(fin))return null;c.push(r4(p.x),r4(p.y),r4(p.z),r4(fin(p.visibility)?p.visibility:0));
  if(w){const q=world[j];if(!q||![q.x,q.y,q.z].every(fin))return null;w.push(r4(q.x),r4(q.y),r4(q.z));}}
 return {t:Math.round(t*10)/10,c,w};
}

export function validateBody(b){
 const n=JOINTS.length;
 if(!b||b.schema!==1||b.kind!=='body'||!['right','left'].includes(b.hand)||b.durationMs!==SEGMENT_MS||JSON.stringify(b.joints)!==JSON.stringify(JOINTS))throw Error('Capture corporelle invalide');
 if(b.trialId!==undefined&&(typeof b.trialId!=='string'||! /^[0-9a-f]{16}$/.test(b.trialId)))throw Error('Identifiant essai invalide');
 if(!(b.clock&&['origin','offset','rtt'].every(k=>fin(b.clock[k]))&&b.clock.rtt>=0))throw Error('Horloge invalide');
 if(!(b.calibration===null||b.calibration&&['center','left','right'].every(k=>fin(b.calibration[k]))))throw Error('Calibration invalide');
 if(!Array.isArray(b.frames)||!b.frames.length||b.frames.length>MAX_FRAMES||!Array.isArray(b.markers)||b.markers.length>200)throw Error('Images invalides');
 let last=-1;for(const f of b.frames){if(!f||!fin(f.t)||f.t<last||f.t<0||f.t>SEGMENT_MS+500||!Array.isArray(f.c)||f.c.length!==4*n||!f.c.every(fin)||!(f.w===null||Array.isArray(f.w)&&f.w.length===3*n&&f.w.every(fin)))throw Error('Image invalide');last=f.t;}
 for(const m of b.markers)if(!m||!fin(m.t)||typeof m.marker!=='string'||m.marker.length>40)throw Error('Marqueur invalide');
 return b;
}

// send(body) → Promise<réponse> ; timebase() → {offset,rtt} ; meta() → {hand, calibration}.
export function createBodyRecorder({send,render,timebase,meta,clock=()=>performance.now(),later=(f,ms)=>setTimeout(f,ms)}){
 const st={on:false,seg:null,t0:0,queue:[],sent:0,frames:0,error:null,last:null,busy:false,retry:false};
 const show=()=>render({on:st.on,current:st.seg?st.seg.capture.frames.length:0,queue:st.queue.length,sent:st.sent,frames:st.frames,error:st.error,last:st.last});
 const open=()=>{const tb=timebase(),m=meta();st.t0=clock();st.seg=tb?{id:newId(),capture:{schema:1,kind:'body',hand:m.hand,...(m.trialId?{trialId:m.trialId}:{}),calibration:m.calibration??null,joints:JOINTS,durationMs:SEGMENT_MS,clock:{origin:st.t0,offset:tb.offset,rtt:tb.rtt},frames:[],markers:[]}}:null;if(!tb)st.error='Horloge du PC indisponible';};
 const now=()=>clock()-st.t0;
 function rotate(){const s=st.seg;st.seg=null;if(s&&s.capture.frames.length){if(st.queue.length>=MAX_QUEUE)st.error='File pleine : le PC ne répond plus';else st.queue.push(s);}if(st.on)open();flush();}
 async function flush(){if(st.busy||!st.queue.length)return show();st.busy=true;const s=st.queue[0];
  try{const d=await send({id:s.id,capture:s.capture});st.queue.shift();st.sent++;st.frames+=s.capture.frames.length;st.error=null;st.last={file:d.file,frames:d.frames,duplicate:!!d.duplicate};}
  catch(e){st.error=e.message;if(!st.retry){st.retry=true;later(()=>{st.retry=false;flush();},3000);}}
  finally{st.busy=false;show();if(!st.error&&st.queue.length)flush();}}
 return {
  start(){if(st.on)return;st.on=true;st.error=null;open();show();},
  stop(){if(!st.on)return;st.on=false;rotate();show();},
  cut(){if(st.on)rotate();},
  // t = heure locale de l'image (même horloge que clock()).
  add(t,landmarks,world){if(!st.on)return;if(!st.seg||now()>=SEGMENT_MS||st.seg.capture.frames.length>=MAX_FRAMES)rotate();if(!st.seg)return;const f=frame(t-st.t0,landmarks,world);if(f&&f.t>=0&&f.t>=(st.seg.capture.frames.at(-1)?.t??-1))st.seg.capture.frames.push(f);},
  mark(marker){if(st.on&&st.seg)st.seg.capture.markers.push({t:Math.round(now()*10)/10,marker:String(marker).slice(0,40)});},
  tick(){if(st.on&&st.seg&&now()>=SEGMENT_MS)rotate();show();},
  state:()=>st};
}
