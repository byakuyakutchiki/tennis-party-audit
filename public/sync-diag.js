// P1.4a: bounded histories on the SERVER clock, interpolation and estimated contact.
// Display/diagnostic only: nothing here is an input of the engine, score or hit rule.
const fin=Number.isFinite;
const lerpValue=(a,b,k)=>Array.isArray(a)?a.map((v,i)=>v+(b[i]-v)*k):a;
// Samples are kept in time order; older than `span` ms or beyond `max` are dropped.
export function createHistory({span=3000,max=600}={}){
 let items=[];
 return {clear(){items=[];},size:()=>items.length,
  push(t,value){if(!fin(t)||items.length&&t<=items.at(-1).t)return false;items.push({t,value});const old=t-span;while(items.length>max||items.length&&items[0].t<old)items.shift();return true;},
  window(a,b){return items.filter(s=>s.t>=a&&s.t<=b);},
  last:()=>items.at(-1)??null,
  // Linear interpolation between the two samples around t. `gap` = distance to the nearest real sample.
  at(t,{maxGap=80,interpolate=true}={}){
   if(!fin(t)||!items.length)return null;
   let i=items.findIndex(s=>s.t>=t);
   if(i===-1){const s=items.at(-1),gap=t-s.t;return gap<=maxGap?{value:s.value,gap,extrapolated:false}:null;}
   if(i===0){const s=items[0],gap=s.t-t;return gap<=maxGap?{value:s.value,gap,extrapolated:false}:null;}
   const a=items[i-1],b=items[i],gap=Math.min(t-a.t,b.t-t);
   if(gap>maxGap)return null;
   if(!interpolate||b.t-a.t>2*maxGap)return {value:(t-a.t<=b.t-t?a:b).value,gap,extrapolated:false};
   return {value:lerpValue(a.value,b.value,(t-a.t)/(b.t-a.t)),gap,extrapolated:false};
  }};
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
 Object.assign(out,{status:'estimated',lateral:d[0],height:d[1],depth:d[2],distance:Math.hypot(...d),gapMs:Math.max(h.gap,b.gap),depthMeasured:!compact});
 if(compact)out.reasons.push('profondeur du joueur fixe : avant/arrière relatif à ta position virtuelle');
 if(fin(uncertainty)&&uncertainty>25)out.reasons.push('horloge incertaine ±'+Math.round(uncertainty)+' ms');
 return out;
}
// Short human-readable contact text for the TV (never a score decision).
export function contactText(c,side=1,compact=true){
 if(!c||c.status!=='estimated')return 'Contact non observable'+(c?.reasons?.[0]?' — '+c.reasons[0]:'');
 const cm=v=>Math.round(Math.abs(v)*100),lat=c.lateral*side,ahead=-c.depth*side;
 // Far ball: the gesture was not at contact time; report that rather than a meaningless offset.
 if(Math.abs(c.depth)>1.5)return 'Geste hors contact : balle encore à '+(Math.abs(c.depth)).toFixed(1)+' m '+(ahead>0?'devant':'derrière')+(compact?' (profondeur fixe)':'');
 const parts=[cm(c.lateral)<8?'dans l’axe':'balle '+cm(c.lateral)+' cm à '+(lat>0?'droite':'gauche'),cm(c.height)<8?'à hauteur':cm(c.height)+' cm plus '+(c.height>0?'haut':'bas'),cm(c.depth)<15?'au niveau de la raquette':cm(c.depth)+' cm '+(ahead>0?'devant':'derrière')];
 return 'Contact estimé : '+parts.join(', ')+(compact?' · profondeur du joueur fixe':'');
}
