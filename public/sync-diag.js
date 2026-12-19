// P1.4a: bounded histories on the SERVER clock, interpolation and estimated contact.
// Display/diagnostic only: nothing here is an input of the engine, score or hit rule.
const fin=Number.isFinite;
const lerpValue=(a,b,k)=>Array.isArray(a)?a.map((v,i)=>v+(b[i]-v)*k):a;
// Samples are kept in time order; older than `span` ms or beyond `max` are dropped.
// push(t, null) records a LOSS marker (frame without wrist, phone without orientation): nothing is
// interpolated across it, and a time closer to the marker than to a real sample is unobserved.
export function createHistory({span=3000,max=600}={}){
 let items=[];
 return {clear(){items=[];},size:()=>items.filter(s=>s.value!==null).length,
  push(t,value){if(!fin(t))return false;value??=null;const m=items.at(-1);
   if(!m)return value===null?false:(items.push({t,value}),true);
   // A real sample sensed inside the loss interval (snapshot time > sensing time) ends the interval there.
   if(value!==null&&m.value===null&&m.until!==undefined&&t>m.t&&t<=m.until)m.until=t-.1;
   if(t<=(m.until??m.t))return false;
   // Consecutive losses form one interval: the marker keeps its first time and extends its end.
   if(value===null&&m.value===null){m.until=t;return true;}
   items.push({t,value});const old=t-span;while(items.length>max||items.length&&items[0].t<old)items.shift();return true;},
  window(a,b){return items.filter(s=>s.t>=a&&s.t<=b&&s.value!==null);},
  // Last entry, a loss marker included (value null): callers must not reuse the sample before a loss.
  last:()=>items.at(-1)??null,
  // Linear interpolation between the two samples around t. `gap` = distance to the nearest real sample.
  at(t,{maxGap=80,interpolate=true}={}){
   if(!fin(t)||!items.length)return null;
   let i=items.findIndex(s=>s.t>=t);
   // Inside a loss interval: unobserved.
   if(i>0&&items[i-1].value===null&&t<=(items[i-1].until??items[i-1].t))return null;
   if(i===-1){const s=items.at(-1),gap=t-s.t;return s.value!==null&&gap<=maxGap?{value:s.value,gap,extrapolated:false}:null;}
   if(i===0){const s=items[0],gap=s.t-t;return s.value!==null&&gap<=maxGap?{value:s.value,gap,extrapolated:false}:null;}
   const a=items[i-1],b=items[i],gap=Math.min(t-a.t,b.t-t);
   if(a.value===null||b.value===null){const s=a.value===null?b:a,edge=s===a?b.t:a.until??a.t;if(s.value===null||Math.abs(t-s.t)>=Math.abs(t-edge)||Math.abs(t-s.t)>maxGap)return null;return {value:s.value,gap:Math.abs(t-s.t),extrapolated:false};}
   if(gap>maxGap)return null;
   if(!interpolate||b.t-a.t>2*maxGap)return {value:(t-a.t<=b.t-t?a:b).value,gap,extrapolated:false};
   return {value:lerpValue(a.value,b.value,(t-a.t)/(b.t-a.t)),gap,extrapolated:false};
  }};
}
// 0077-G: phone racket frame of one snapshot. The server sends racket=null when the pose has no valid
// orientation (touch, invalid quaternion, phone gone): that is an explicit LOSS at the snapshot time, so
// the last orientation is never reused across it. A new grip epoch (Recentrer) clears older frames.
// Each frame keeps its provenance: timed = dated by the phone sensor (else server arrival time) and
// the clock uncertainty of that date (0083-G: provenance must not be lost).
export function trackRacket(history,rk,t,state){
 if(rk&&Array.isArray(rk.q)){if(rk.grip!==state.grip){state.grip=rk.grip;history.clear();}const timed=Number.isFinite(rk.sensed);
  return history.push(timed?rk.sensed:rk.at,{q:rk.q,timed,uncertainty:timed&&Number.isFinite(rk.uncertainty)?rk.uncertainty:null});}
 return history.push(t,null);
}
// ONE freshness rule for the phone racket frame, used by the live render AND the contact diagnostic,
// so both never claim the phone orientation at different ages (0083-G). A parameter, not a calibrated value.
export const RACKET_FRESH_MS=150;
export function racketFrame(history,t){
 const r=history.at(t,{maxGap:RACKET_FRESH_MS,interpolate:false});
 return r?{q:r.value.q,ageMs:r.gap,timed:r.value.timed,uncertainty:r.value.uncertainty}:null;
}
// Local clock (performance.now of one device) → server clock, with its uncertainty.
export function toServer(t,sync){return fin(t)&&sync&&fin(sync.offset)&&fin(sync.rtt)?{t:t+sync.offset,uncertainty:sync.rtt/2}:null;}
// Racket head vs ball at one server instant. Positions are court metres from the
// renderer's own world (same functions as the display). Depth of the player is
// FIXED in compact mode, so only lateral and height differences are reported.
export function contactEstimate({t,uncertainty=null,hand,ball,compact=true,maxGap=80}){
 const out={t,uncertainty,status:'unobservable',reasons:[]};
 if(!fin(t)){out.reasons.push('instant du geste inconnu');return out;}
 const h=hand?.at(t,{maxGap}),b=ball?.at(t,{maxGap:Math.max(maxGap,60)});
 if(!h){out.reasons.push('raquette non observée à cet instant (poignet masqué ou image trop ancienne)');}
 if(!b){out.reasons.push('balle sans échantillon proche');}
 if(!h||!b)return out;
 const head=h.value,ball3=b.value,d=[ball3[0]-head[0],ball3[1]-head[1],ball3[2]-head[2]];
 // Depth is the ball vs the VIRTUAL racket; in compact mode the player's own depth is fixed, not measured.
 Object.assign(out,{status:'estimated',lateral:d[0],height:d[1],depth:d[2],distance:Math.hypot(...d),gapMs:Math.max(h.gap,b.gap),depthMeasured:!compact,racket:h.source??null,
  ...(h.racketAgeMs!=null?{racketAgeMs:h.racketAgeMs,racketTimed:h.racketTimed,racketUncertainty:fin(h.racketUncertainty)?h.racketUncertainty:null}:{})});
 if(h.racketTimed===false)out.reasons.push('orientation datée à son arrivée au serveur, pas à sa mesure');
 if(compact)out.reasons.push('profondeur du joueur fixe : avant/arrière relatif à ta position virtuelle');
 if(fin(uncertainty)&&uncertainty>25)out.reasons.push('horloge incertaine ±'+Math.round(uncertainty)+' ms');
 return out;
}
// Short human-readable contact text for the TV (never a score decision).
// The clock uncertainty and the racket source are always shown, never hidden behind a number.
const RACKET={phone:'raquette orientée par le téléphone',forearm:'raquette dans l’axe de l’avant-bras (orientation du téléphone absente ou trop ancienne)'};
export function contactText(c,side=1,compact=true){
 const tail=c=>(fin(c?.uncertainty)?' · horloge ±'+Math.round(c.uncertainty)+' ms':'')+(c?.racket&&RACKET[c.racket]?' · '+RACKET[c.racket]+(c.racket==='phone'&&fin(c.racketAgeMs)?' (mesure à '+Math.round(c.racketAgeMs)+' ms'+(c.racketTimed===false?', non datée':fin(c.racketUncertainty)?', horloge téléphone ±'+Math.round(c.racketUncertainty)+' ms':'')+')':''):'');
 if(!c||c.status!=='estimated')return 'Contact non observable'+(c?.reasons?.[0]?' — '+c.reasons[0]:'')+tail(c);
 const cm=v=>Math.round(Math.abs(v)*100),lat=c.lateral*side,ahead=-c.depth*side;
 // Far ball: the gesture was not at contact time; report that rather than a meaningless offset.
 if(Math.abs(c.depth)>1.5)return 'Geste hors contact : balle encore à '+(Math.abs(c.depth)).toFixed(1)+' m '+(ahead>0?'devant':'derrière')+(compact?' (profondeur fixe)':'')+tail(c);
 const parts=[cm(c.lateral)<8?'dans l’axe':'balle '+cm(c.lateral)+' cm à '+(lat>0?'droite':'gauche'),cm(c.height)<8?'à hauteur':cm(c.height)+' cm plus '+(c.height>0?'haut':'bas'),cm(c.depth)<15?'au niveau de la raquette':cm(c.depth)+' cm '+(ahead>0?'devant':'derrière')];
 return 'Contact estimé : '+parts.join(', ')+(compact?' · profondeur du joueur fixe':'')+tail(c);
}
