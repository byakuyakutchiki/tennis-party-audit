// C9 : enregistrement pendant le jeu (opt-in, bouton REC visible). Les deux flux capteurs + marqueurs de frappe sont
// découpés en segments de 10 s, envoyés au PC un par un. Un segment n'est retiré de la file qu'après confirmation
// « écrit et relu » du serveur ; en cas d'échec il est renvoyé avec le même id (pas de doublon).
import {createCapture,append} from './capture.js';
export const SEGMENT_MS=10000,MAX_QUEUE=30;
const newId=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');
export const counts=c=>({motion:c.events.filter(e=>e.kind==='motion').length,orientation:c.events.filter(e=>e.kind==='orientation').length});

// send(body) → Promise<réponse JSON du serveur> ; render(state) affiche l'état. Testable sans navigateur.
// timebase() → {offset,rtt} (S1, horloge serveur) ou null : copié dans chaque segment pour le synchroniser avec la caméra et le jeu.
export function createRecorder({send,render,label=()=>'play',clock=()=>performance.now(),later=(f,ms)=>setTimeout(f,ms),timebase=()=>null,trial=()=>null}){
  const st={on:false,seg:null,t0:0,queue:[],sent:0,complete:0,incomplete:0,error:null,last:null,busy:false};
  const show=()=>render({on:st.on,current:st.seg?counts(st.seg.capture):null,queue:st.queue.length,sent:st.sent,complete:st.complete,incomplete:st.incomplete,error:st.error,last:st.last});
  const open=()=>{const tr=trial();st.seg={id:newId(),capture:createCapture({label:tr?.label??label(),hand:tr?.hand??'right',durationMs:SEGMENT_MS})};if(tr)st.seg.capture.trialId=tr.id;st.t0=clock();const tb=timebase();if(tb)st.seg.capture.clock={origin:st.t0,offset:tb.offset,rtt:tb.rtt};append(st.seg.capture,'marker',{marker:'start'},0);};
  const now=()=>clock()-st.t0;
  function rotate(){if(!st.seg)return;append(st.seg.capture,'marker',{marker:'stop'},Math.min(now(),SEGMENT_MS));const c=counts(st.seg.capture);
    if(c.motion+c.orientation>0){if(st.queue.length>=MAX_QUEUE)st.error='File pleine : le PC ne répond plus';else st.queue.push(st.seg);}
    st.seg=null;if(st.on)open();flush();}
  async function flush(){if(st.busy||!st.queue.length)return show();st.busy=true;const seg=st.queue[0];
    try{const d=await send({id:seg.id,capture:seg.capture});st.queue.shift();st.sent++;d.complete?st.complete++:st.incomplete++;st.error=null;st.last={file:d.file,motion:d.motion,orientation:d.orientation,complete:d.complete,duplicate:!!d.duplicate};}
    catch(e){st.error=e.message;if(!st.retry){st.retry=true;later(()=>{st.retry=false;flush();},3000);}}
    finally{st.busy=false;show();if(!st.error&&st.queue.length)flush();}}
  const feed=(kind,e)=>{if(!st.on||!st.seg)return;if(now()>=SEGMENT_MS)rotate();if(st.seg)append(st.seg.capture,kind,e,now());};
  return {
    start(){if(st.on)return;st.on=true;st.error=null;open();show();},
    stop(){if(!st.on)return;st.on=false;rotate();show();},
    cut(){if(st.on)rotate();},
    motion:e=>feed('motion',e),orientation:e=>feed('orientation',e),
    mark(info,requestId){if(st.on&&st.seg)append(st.seg.capture,'marker',{marker:'swing',info,requestId},now());},
    tick(){if(st.on&&st.seg&&now()>=SEGMENT_MS)rotate();show();},
    state:()=>st};
}
