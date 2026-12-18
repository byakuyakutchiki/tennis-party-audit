const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export const deltaAngle=(a,b)=>((a-b+540)%360)-180;
export function relativePose(neutral,current){if(!neutral||!current||![neutral.beta,neutral.gamma,current.beta,current.gamma].every(Number.isFinite))return null;const angle=deltaAngle(current.gamma,neutral.gamma);const tilt=deltaAngle(current.beta,neutral.beta);return {position:clamp(tilt/38,-1,1),angle:clamp(angle,-90,90),aim:clamp(angle/40,-1,1)};}
export function swingStrength(event){const a=event.acceleration,r=event.rotationRate;const norm=(o,keys)=>o&&keys.every(k=>Number.isFinite(o[k]))?Math.hypot(...keys.map(k=>o[k])):0;const acceleration=norm(a,['x','y','z']),rotation=norm(r,['alpha','beta','gamma']);return {acceleration,rotation,power:clamp(Math.max(acceleration/28,rotation/650),0,1),active:acceleration>12||rotation>240,quiet:acceleration<5&&rotation<100};}
// C4 : beta/gamma (angles d'Euler) deviennent instables quand le téléphone est tenu vertical (|beta| proche de 90°).
// Le centrage n'est accepté que téléphone pointé vers la TV, écran vers le haut ou incliné.
export const postureOk=o=>!!o&&Number.isFinite(o.beta)&&Math.abs(o.beta)<=65;
