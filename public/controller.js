import {swingStrength,postureOk} from './motion.js';
import {createPoseTracker} from './pose.js';
const tracker=createPoseTracker();
import {createSwingGate} from './swing-gate.js';
const gate=createSwingGate();let hitBusy=false;
const candidate=()=>$('detector').value==='candidate';
import {pinFromHash} from './join.js';
import {createRecorder} from './rec.js';
import {createClockSync,fetchServerTime} from './clock.js';
const sync=createClockSync({fetchTime:fetchServerTime});
let guided=null,trialPollBusy=false,lastCut=0;
const requestId=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');
const $=id=>document.getElementById(id);
let session=null,aim=0,last=-Infinity,motionOn=false,neutral=null,current=null,armed=true,poseBusy=false,pending=null,lastPose=0,orientationCount=0,motionCount=0,stats={acceleration:0,rotation:0},lastData=0;
const msg=t=>$('message').textContent=t;
const gestureNames={forehand:'coup droit',backhand:'revers',serve:'service',smash:'smash',rest:'repos immobile',noise:'déplacement sans frappe'};
const labels={tracking_lost:'Suivi du corps absent — replace-toi dans le champ de la caméra',height:'Attends que la balle soit à hauteur de frappe',recorded:'Geste enregistré — match inchangé par cette frappe',waiting_players:'Attente du deuxième joueur — ou active le mode solo sur la TV',other_serve:'Service adverse',cooldown:'Patiente entre deux frappes',other_turn:'La balle part vers l’adversaire',too_far:'Balle hors de la zone de frappe',out_of_reach:'Rapproche la raquette de la balle',finished:'Partie terminée',not_joined:'Joueur absent',serve:'Service réussi !',return:'Belle frappe !'};
async function post(path,data){const start=performance.now();const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(3000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Erreur '+r.status);$('link').textContent='PC : réponse '+Math.round(performance.now()-start)+' ms';return d;}
function joined(s){session=s;sessionStorage.setItem('tennis-token',s.token);$('join').hidden=true;$('controls').hidden=false;$('player').textContent='Joueur '+(s.slot+1);msg('Prêt !');}
const saved=sessionStorage.getItem('tennis-token');if(saved)post('/api/join',{token:saved}).then(joined).catch(()=>sessionStorage.removeItem('tennis-token'));
$('join').onsubmit=async e=>{e.preventDefault();try{joined(await post('/api/join',{name:$('name').value,pin:$('pin').value}));}catch(e){msg(e.message);}};
function queuePose(position,angle,source,at){pending={position,angle,source,...(Number.isFinite(at)?{at}:{})};}
setInterval(async()=>{if(!session||!pending||poseBusy||performance.now()-lastPose<45)return;const data=pending;pending=null;poseBusy=true;lastPose=performance.now();try{await post('/api/pose',{token:session.token,...data});}catch(e){$('link').textContent='Position non reçue : '+e.message;}finally{poseBusy=false;}},15);
for(const el of document.querySelectorAll('[data-aim]'))el.onclick=()=>{aim=Number(el.dataset.aim);queuePose(aim,aim*40,'touch');document.querySelectorAll('[data-aim]').forEach(x=>x.classList.toggle('selected',x===el));msg('Position demandée : '+el.textContent);};
async function hit(power=.65){if(!session||hitBusy)return;if(performance.now()-last<(candidate()?90:220)){msg('Patiente entre deux frappes');return;}last=performance.now();hitBusy=true;const rid=requestId(),trialId=candidate()?null:guided?.id;rec.mark('envoi',rid);try{const d=await post('/api/swing',{token:session.token,aim,power,requestId:rid,...(trialId?{trialId}:{})});rec.mark(d.reason,rid);msg(d.reason==='too_far'&&d.window?.status==='early'?'Trop tôt — attends la balle':d.reason==='too_far'&&d.window?.status==='late'?'Trop tard — balle dépassée':labels[d.reason]||'Commande reçue');}catch(e){msg(e.message+' — recharge la page si nécessaire');}finally{hitBusy=false;}}
$('hit').onclick=()=>hit();
$('detector').onchange=()=>{gate.reset();armed=true;if(guided&&rec.state().on)rec.cut();$('gateStatus').textContent=candidate()?'G2 expérimental : neutre':'Détecteur G1';};
function calibrate(){if(!current){$('motionStatus').textContent='Aucune orientation complète reçue : vérifie les capteurs.';return;}if(!postureOk(current)){neutral=null;tracker.reset();pending=null;$('motionStatus').textContent='Pointe le haut du téléphone vers la TV, écran vers le ciel, puis Recentrer.';return;}tracker.reset();gate.reset();armed=true;const p=tracker.orientation(current);if(!p){neutral=null;return;}neutral={...current};aim=0;queuePose(0,0,'motion');$('motionStatus').textContent='Raquette centrée — suivi G1. Petits gestes du poignet.';}
$('calibrate').onclick=calibrate;
function onOrientation(e){if(![e.alpha,e.beta,e.gamma].every(Number.isFinite)){if(!neutral)$('motionStatus').textContent='Orientation incomplète : alpha, beta et gamma nécessaires.';return;}orientationCount++;lastData=Date.now();current={alpha:e.alpha,beta:e.beta,gamma:e.gamma,t:performance.now(),absolute:e.absolute};if(!neutral){calibrate();return;}const p=tracker.orientation(current);if(p){aim=Math.max(-1,Math.min(1,p.angle/40));queuePose(p.position,p.angle,'motion',current.t);}}
function onMotion(e){motionCount++;lastData=Date.now();stats=swingStrength(e);if(candidate()){if(!neutral)return;const s=gate.update(stats,performance.now());if(s)hit(s.power);return;}if(stats.quiet)armed=true;if(stats.active&&armed&&neutral){armed=false;hit(stats.power);}}
function stopMotion(){recOff();window.removeEventListener('devicemotion',onMotion);window.removeEventListener('deviceorientation',onOrientation);motionOn=false;neutral=null;current=null;pending=null;tracker.reset();gate.reset();$('calibrate').disabled=true;$('motion').textContent='Activer ma raquette';$('motionStatus').textContent='Mode tactile.';}
$('motion').onclick=async()=>{if(motionOn){stopMotion();return;}try{if(!isSecureContext)throw Error('HTTPS reconnu nécessaire pour les gestes');if(!window.DeviceMotionEvent||!window.DeviceOrientationEvent)throw Error('Capteur indisponible');const requests=[DeviceMotionEvent,DeviceOrientationEvent].filter(x=>typeof x.requestPermission==='function').map(x=>x.requestPermission());if((await Promise.all(requests)).some(x=>x!=='granted'))throw Error('Autorisation refusée');orientationCount=motionCount=0;armed=true;gate.reset();lastData=Date.now();motionOn=true;window.addEventListener('deviceorientation',onOrientation);window.addEventListener('devicemotion',onMotion);$('motion').textContent='Désactiver les gestes';$('calibrate').disabled=false;$('motionStatus').textContent='Tiens le téléphone au neutre pour le centrage.';}catch(e){$('motionStatus').textContent=e.message+' — utilise FRAPPER.';}};
setInterval(()=>{if(!motionOn)return;$('gateStatus').textContent=candidate()?'G2 expérimental : '+gate.state():'Détecteur G1';$('sensor').textContent='Orientation '+orientationCount+' · mouvement '+motionCount+' · accél. '+stats.acceleration.toFixed(1)+' m/s² · rotation '+stats.rotation.toFixed(0)+' °/s';if(Date.now()-lastData>2500)$('motionStatus').textContent='Aucune donnée récente : vérifie les permissions.';else if(!neutral&&motionCount>0)$('motionStatus').textContent='Mouvement reçu, orientation en attente.';},500);
window.addEventListener('orientationchange',()=>{if(motionOn){neutral=null;current=null;pending=null;tracker.reset();gate.reset();armed=true;$('motionStatus').textContent='Rotation écran : nouveau centrage.';}});
$('leave').onclick=async()=>{try{await post('/api/leave',{token:session.token});}catch(e){msg(e.message);return;}stopMotion();sessionStorage.removeItem('tennis-token');location.reload();};
// Q1 : arrivée par le QR code de la TV : code prérempli, il ne reste que le prénom.
{const pin=pinFromHash(location.hash);if(pin){$('pin').value=pin;history.replaceState(null,'',location.pathname);if(!session)$('name').focus();}}
// C9 : enregistrement pendant le jeu, visible et volontaire. Rien n'est enregistré tant que REC n'est pas allumé.
const rec=createRecorder({label:()=>$('recLabel').value,timebase:()=>guided&&performance.now()-(sync.get()?.at??-Infinity)>20000?null:sync.get(),trial:()=>candidate()?null:guided,
 send:async body=>{const r=await fetch('/api/capture',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:session?.token,...body}),signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Erreur '+r.status);return d;},
 render:s=>{const el=$('recStatus');el.classList.toggle('on',s.on);el.classList.toggle('err',!!s.error);
  el.textContent=(s.on?'● REC — segment en cours : '+(s.current?s.current.motion+' mouv. / '+s.current.orientation+' orient.':'—'):'Enregistrement arrêté.')+' · Écrits sur le PC : '+s.sent+' (complets '+s.complete+(s.incomplete?', INCOMPLETS '+s.incomplete:'')+')'+(s.queue?' · en attente : '+s.queue:'')+(s.last?' · dernier : '+(s.last.complete?'✔ ':'⚠ flux manquant ')+s.last.motion+'/'+s.last.orientation:'')+(s.error?' · ⚠ '+s.error+' — nouvel essai dans 3 s':'')+(s.on?(sync.get()?' · horloge PC ±'+(sync.get().rtt/2).toFixed(0)+' ms':' · ⚠ horloge PC absente : segment non synchronisé'):'');}});
const onRecMotion=e=>rec.motion(e),onRecOrientation=e=>rec.orientation(e);
function recOff(){if(!rec.state().on)return;rec.stop();guided=null;$('trialPhone').hidden=true;$('recLabel').disabled=false;window.removeEventListener('devicemotion',onRecMotion);window.removeEventListener('deviceorientation',onRecOrientation);$('rec').textContent='● Enregistrer pendant le jeu';}
$('rec').onclick=()=>{if(rec.state().on){recOff();return;}if(!motionOn){$('recStatus').textContent='Active d’abord ta raquette (bouton du haut).';return;}$('rec').disabled=true;sync.sync().finally(()=>{$('rec').disabled=false;if(rec.state().on||!motionOn)return;window.addEventListener('devicemotion',onRecMotion);window.addEventListener('deviceorientation',onRecOrientation);rec.start();$('rec').textContent='■ Arrêter l’enregistrement';});};
// S1 : horloge commune avec le PC recalée pendant l'enregistrement (chaque segment emporte la dernière estimation).
setInterval(()=>{if(rec.state().on)sync.sync();},10000);
$('recLabel').onchange=()=>rec.cut();
setInterval(()=>rec.tick(),500);
// M1 is opt-in: the phone polls only while its own REC is active. Server labels cannot activate recording.
setInterval(async()=>{
 if(!rec.state().on||!session||trialPollBusy)return;trialPollBusy=true;
 try{
  const r=await fetch('/api/trial-phone',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:session.token}),signal:AbortSignal.timeout(2000)});
  if(!r.ok)throw Error('HTTP '+r.status);const {trial}=await r.json();if(!rec.state().on)return;
  const changed=guided?.id!==trial?.id;guided=trial;
  if(changed||guided&&performance.now()-lastCut>=2000){rec.cut();lastCut=performance.now();}
  $('recLabel').disabled=!!guided;$('trialPhone').hidden=!guided;
  if(guided)$('trialPhone').textContent=candidate()?'⚠ Sélectionne G1 (référence) dans les options pour enregistrer l’essai.':'Essai guidé : '+(gestureNames[guided.label]??'geste')+' · '+(guided.mode==='collect'?'collecte seule':'avec le match')+' · suis les consignes sur le PC';
 }catch(e){if(rec.state().on&&guided){$('trialPhone').hidden=false;$('trialPhone').textContent='⚠ Synchronisation de l’essai interrompue';}}
 finally{trialPollBusy=false;}
},400);

