// One video frame at a time; no queued stale gestures. Worker is preferred to
// keep MediaPipe's synchronous WASM inference off the rendering thread.
export function createPosePipeline({onResult,onFrame=()=>{},onStatus=()=>{},workerFactory=()=>new Worker('/pose-worker.js'),bitmapFactory=video=>createImageBitmap(video),clock=()=>performance.now(),fallbackFactory,timeout=20000}={}){
 let worker=null,model=null,closed=false,busy=false,lastVideo=-1,lastCapture=-Infinity,timer=null,job=0,mode='initialisation',fallbackPromise=null,readyReject=null;
 function terminate(){clearTimeout(timer);timer=null;worker?.terminate();worker=null;}
 async function fallback(error){
  if(closed)return;if(fallbackPromise)return fallbackPromise;terminate();busy=false;job++;mode='initialisation';
  fallbackPromise=(async()=>{onStatus('Suivi local sur le fil principal (secours) : '+error);const m=await fallbackFactory();if(closed){m.close?.();return;}model=m;mode='secours';onStatus('Suivi sur le fil principal — cadence à vérifier');})();
  return fallbackPromise;
 }
 return {
  async start(){
   try{
    await new Promise((resolve,reject)=>{
     readyReject=reject;
     worker=workerFactory();
     timer=setTimeout(()=>reject(Error('Délai de démarrage Worker dépassé')),timeout);
     worker.onmessage=e=>{
      if(closed||!worker)return;const d=e.data;
      if(d.type==='ready'){clearTimeout(timer);timer=null;readyReject=null;mode='worker';onStatus('Suivi séparé du rendu (Worker)');resolve();}
      else if(d.type==='error'){if(mode==='initialisation')reject(Error(d.error));else fallback(d.error).catch(err=>onStatus('Suivi indisponible : '+err.message));}
      else if(d.type==='pose'&&d.job===job){busy=false;clearTimeout(timer);timer=null;onResult(d);}
     };
     worker.onerror=e=>{if(closed)return;if(mode==='initialisation')reject(Error(e.message||'Worker indisponible'));else fallback(e.message||'Worker interrompu').catch(err=>onStatus('Suivi indisponible : '+err.message));};
     worker.postMessage({type:'init'});
    });
   }catch(e){if(!closed)await fallback(e.message);}
  },
  request(video,t=clock()){
   if(closed||busy||!['worker','secours'].includes(mode)||video.readyState<2||video.currentTime===lastVideo||t-lastCapture<30)return false;
   lastVideo=video.currentTime;lastCapture=t;busy=true;const id=++job;
   if(mode==='worker'){
    bitmapFactory(video).then(bitmap=>{
     if(closed||id!==job||!worker){bitmap.close?.();return;}
     try{onFrame(bitmap,t);worker.postMessage({type:'frame',job:id,t,bitmap},[bitmap]);timer=setTimeout(()=>fallback('Inférence Worker sans réponse').catch(err=>onStatus('Suivi indisponible : '+err.message)),2000);}
     catch(e){bitmap.close?.();fallback(e.message).catch(err=>onStatus('Suivi indisponible : '+err.message));}
    }).catch(e=>{if(id===job){busy=false;onStatus('Image vidéo indisponible : '+e.message);}});
   }else{
    // Bounded fallback. It is not claimed to be independent of rendering.
    try{onFrame(video,t);const r=model.detectForVideo(video,t);busy=false;onResult({type:'pose',job:id,t,landmarks:r.landmarks,worldLandmarks:r.worldLandmarks});}
    catch(e){busy=false;onStatus('Inférence interrompue : '+e.message);}
   }
   return true;
  },
  mode:()=>mode,
  stop(){closed=true;job++;readyReject?.(Error('Suivi annulé'));readyReject=null;terminate();model?.close?.();model=null;busy=false;}
 };
}
