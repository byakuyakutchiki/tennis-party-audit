// S1 : horloge commune. Chaque appareil estime l'écart entre son horloge (performance.now) et celle du serveur :
// plusieurs allers-retours vers /api/time, on garde celui au plus court aller-retour (le moins perturbé par le réseau).
// heure serveur ≈ heure locale + offset, incertitude ≤ rtt/2.
export function estimate(samples){
 const ok=samples.filter(s=>[s.sent,s.server,s.received].every(Number.isFinite)&&s.received>=s.sent);
 if(!ok.length)return null;const best=ok.reduce((a,b)=>b.received-b.sent<a.received-a.sent?b:a);
 return {offset:best.server-(best.sent+best.received)/2,rtt:best.received-best.sent,samples:ok.length};
}
// fetchTime() → Promise<heure serveur en ms | {t, sent, received}> ; clock() → heure locale en ms.
// Si fetchTime fournit sent/received (horodatages réseau du navigateur), ils remplacent ceux pris par le script,
// que l'inférence caméra ou le rendu peuvent retarder de plusieurs dizaines de ms.
export function createClockSync({fetchTime,clock=()=>performance.now(),count=5}){
 let current=null;
 return {async sync(){const samples=[];for(let i=0;i<count;i++){const sent=clock();try{const r=await fetchTime(),received=clock();samples.push(typeof r==='number'?{sent,server:r,received}:{sent:r.sent??sent,server:r.t,received:r.received??received});}catch{}}
   const e=estimate(samples);if(e)current={...e,at:clock()};return current;},
  get:()=>current};
}
let n=0;
export async function fetchServerTime(){const url=new URL('/api/time?n='+(++n),location.href).href;const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();
 const e=performance.getEntriesByName(url).at(-1);performance.clearResourceTimings();
 return e&&e.requestStart>0&&e.responseStart>=e.requestStart?{t:d.t,sent:e.requestStart,received:e.responseStart}:d.t;}
