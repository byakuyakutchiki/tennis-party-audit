// G2 candidate: debounce sustained motion before emitting one stroke.
 // This is NOT a forehand/backhand classifier or prediction of the ball window.
export function createSwingGate({activeMs=18,quietMs=65,gapMs=120}={}){
 let last=null,start=null,quietStart=null,armed=true,peak=0,n=0;
 function reset(){last=null;start=null;quietStart=null;armed=true;peak=0;n=0;}
 return {reset,update(s,t){
  if(!s||!Number.isFinite(t)||!Number.isFinite(s.power)||typeof s.active!=='boolean'||typeof s.quiet!=='boolean')return null;
  if(last!==null&&t<=last)return null;
  if(last!==null&&t-last>gapMs){start=null;quietStart=null;armed=false;peak=0;n=0;}
  last=t;
  if(s.quiet){if(quietStart===null)quietStart=t;if(t-quietStart>=quietMs)armed=true;}else quietStart=null;
  if(!s.active||!armed){start=null;peak=0;n=0;return null;}
  if(start===null)start=t;
  peak=Math.max(peak,s.power);n++;
  if(n<2||t-start<activeMs)return null;
  const power=Math.max(0,Math.min(1,peak));armed=false;start=null;peak=0;n=0;
  return {power};
 },state:()=>armed?(start===null?'neutre':'impulsion'):'recuperation'};
}
