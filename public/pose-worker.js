// Classic worker: MediaPipe WASM's local loader may use importScripts.
let model=null,starting=false;
self.onmessage=async({data:d})=>{
 if(d.type==='init'&&!starting){
  starting=true;
  try{
   const vision=await import('/vision/vision_bundle.mjs');
   const wasm=await vision.FilesetResolver.forVisionTasks('/vision/wasm');
   model=await vision.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'/vision/pose_landmarker_lite.task',delegate:'CPU'},runningMode:'VIDEO',numPoses:1});
   self.postMessage({type:'ready'});
  }catch(e){self.postMessage({type:'error',error:e.message});}
 }
 if(d.type==='frame'){
  try{
   if(!model)throw Error('Modèle non chargé');
   const r=model.detectForVideo(d.bitmap,d.t);
   self.postMessage({type:'pose',job:d.job,t:d.t,landmarks:r.landmarks,worldLandmarks:r.worldLandmarks});
  }catch(e){self.postMessage({type:'error',error:e.message});}
  finally{d.bitmap.close();}
 }
};
