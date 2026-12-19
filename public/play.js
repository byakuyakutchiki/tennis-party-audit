import {joinLink} from './join.js';
import {BONES,calibrate,normalize,jointAngle} from './mocap-core.js';
import {observedWorld,rigCalibration,rigPose} from './human-rig.js';
import {alignedPose} from './rig-alignment.js';
import {createDisplayPose} from './display-motion.js';
import {floorPoint,stableFloor,calibrateFloor,createRoomTracker,compactPoint,compactNeutral,calibrateCompact,createCompactTracker,compactPose} from './room-tracking.js';
import {createPosePipeline} from './pose-pipeline.js';
import {createCourtRenderer,courtPoint} from './court3d.js';
import {strikeWindow} from './strike-window.js';
import {placeRoom,roomLine} from './room-rules.js';
import {compactAthleteWorld,athleteWorld,racketGeometry} from './athlete3d.js';
import {racketAxes} from './pose.js';
import {createHistory,toServer,contactEstimate,contactText,trackRacket,racketFrame} from './sync-diag.js';
import {classifyStroke,STROKE_NAMES} from './stroke-classifier.js';
import {PILOT,DRILL_CUES,FED,STROKE_LABELS,drillWindow,drillPhase,feedAt,trialOutcome,summarizeDrill} from './drill.js';
import {createBodyRecorder} from './body-rec.js';
import {createClockSync,fetchServerTime} from './clock.js';
import {createTraining,trainingChecks,diagnoseNone,TRAINING_NAMES} from './training.js';
const $=id=>document.getElementById(id),video=$('video'),ctx=$('preview').getContext('2d'),overlay=$('joints'),overlayCtx=overlay.getContext('2d'),captureCanvas=document.createElement('canvas'),tracker=createRoomTracker(),compactTracker=createCompactTracker(),display=createDisplayPose({hold:150}),clock=createClockSync({fetchTime:fetchServerTime});
let host=null,state=null,connected=false,gen=0,stream=null,pipeline=null,active=false,starting=false,cal=null,rigCal=null,neutral=null,calibration=null,points=null,rawWorld=null,tracked=null,pose=null,lastSeen=-Infinity,lastSent=-Infinity,sending=false,serverLost=true,recording=false,recordBusy=false,beat=0,renderer=null,previousInference=0,fps=0,lastSync=0,compactObserved=null;
// P1.4: bounded histories on the SERVER clock. Diagnostic and display only: never an engine input.
const hands=createHistory({span:4000}),anatomy=createHistory({span:4000}),balls=createHistory({span:4000}),rackets=createHistory({span:4000}),phases=createHistory({span:8000});
const seenSwings=new Set(),seenGestures=new Set(),pendingGestures=[],latency={camera:[],swing:[],gesture:[]};
let classRef=null,frameMeta=null,strokeShown=-Infinity,primed=false,drill=null,lastCut=0,drillFlash=null;
// P1.5 solo training (no recording needed). lastActivity: server time of the last gesture or swing (rest detection).
let training=null,trainKind='forehand',lastActivity=-Infinity,audio=null;
const keep=(a,v)=>{a.push(v);if(a.length>300)a.shift();},quant=(a,p)=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return Math.round(s[Math.floor((s.length-1)*p)]);};
const serverNow=()=>toServer(performance.now(),clock.get())?.t??null,side=()=>human()===0?1:-1;
captureCanvas.width=320;captureCanvas.height=180;const captureCtx=captureCanvas.getContext('2d');
const text=(id,t)=>{if($(id).textContent!==t)$(id).textContent=t;},notice=t=>text('notice',t),camera=t=>text('cameraStatus',t);
const post=async(path,data={})=>{if(!host)throw Error('Serveur hôte indisponible');const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({admin:host.admin,...data})});const d=await r.json();if(!r.ok)throw Error(d.error??'Erreur HTTP '+r.status);return d;};
try{renderer=createCourtRenderer($('court'));}catch(e){notice(e.message+' — utilise la version classique.');}
$('court').addEventListener('webglcontextlost',e=>{e.preventDefault();notice('Rendu 3D interrompu. Recharge la page.');stop();renderer=null;});
const compact=()=>$('trackingMode').value==='compact';
const human=()=>state?.aiSlot===0?1:0,room=()=>state?.placement==='room'&&state.aiSlot!==null,localLive=t=>active&&!!cal&&!!tracked&&!!pose&&t-lastSeen<250,live=t=>connected&&room()&&state.bodyTracking&&localLive(t);
// A blocked button stays clickable and explains itself (title + message), instead of greying out silently.
function blocked(id,why){$(id).classList.toggle('blocked',!!why);$(id).title=why??'';$(id).disabled=false;}
function feedBlock(){const t=performance.now();return calibration?'Calibration en cours':drill&&!drill.finished?'Séance guidée en cours':training?'Entraînement en cours : la balle arrive toute seule (case « Avec balle »)':!room()?'Clique d’abord sur « Nouveau solo 3D »':!live(t)?'Corps non suivi : active la caméra, calibre, replace-toi dans le cadre':state?.phase!=='ready'?'Échange en cours : attends la fin du point — pour des balles à la demande, utilise « Entraînement »':null;}
function drillBlock(){const t=performance.now();return drill&&!drill.finished?'Séance déjà en cours':training?'Quitte l’entraînement (Retour) avant la séance de mesure':!state?.players?.[human()]?'Connecte le téléphone':!live(t)?'Corps non suivi : active la caméra, calibre, replace-toi dans le cadre':!recording?'La séance de mesure exige l’enregistrement : clique « Enregistrer articulations + jeu » (l’entraînement, lui, n’enregistre rien)':null;}
function controls(){const ready=!!host&&connected&&!!renderer;$('solo').disabled=!ready||recording||!!calibration||!!(drill&&!drill.finished);$('start').disabled=!ready||active||starting;$('stop').disabled=!active&&!starting;$('calibrate').disabled=!active||!!calibration||recording;$('cancel').hidden=!calibration;blocked('feed',feedBlock());blocked('drill',drillBlock());$('trainAgain').disabled=!training;$('trainBack').disabled=!training&&!state?.training;for(const id of ['trainAgain','trainBack'])$(id).title=$(id).disabled?'Aucun entraînement en cours : choisis un geste puis « Démarrer »':'';$('drillStop').disabled=!drill||drill.finished;$('drillCancel').disabled=!drill?.current;$('record').disabled=recordBusy||(!recording&&(!active||!room()||!cal||!connected||!!state?.training));$('record').title=!recording&&state?.training?'Entraînement libre en cours : il n’enregistre rien (« Retour » d’abord)':'';$('hand').disabled=!!calibration||recording;$('trackingMode').disabled=!!calibration||recording;$('poseMode').disabled=compact();}
fetch('/api/host').then(r=>{if(!r.ok)throw Error('Ouvre la page sur le PC hôte');return r.json();}).then(h=>{host=h;text('join','Code : '+h.pin);if(h.addresses[0]){drawQr(joinLink(h.addresses[0],h.pin));$('qr').title=h.addresses[0];}else text('join','Code : '+h.pin+' · aucune adresse Wi-Fi trouvée');controls();}).catch(e=>notice(e.message));
const events=new EventSource('/api/events');events.onmessage=e=>{state=JSON.parse(e.data);connected=true;onState(state);text('status','Serveur connecté');text('p0',state.players[0]??'Joueur 1');text('p1',state.players[1]??'Joueur 2');text('score',state.score.join(' : '));const name=room()?state.players[human()]:state.players.find((p,i)=>p&&i!==state.aiSlot);text('phone',name?'Connecté : '+name:'En attente du téléphone');$('qr').hidden=!!name;controls();};events.onerror=()=>{connected=false;text('status','Serveur déconnecté');controls();};
function drawQr(value){if(typeof qrcode!=='function')return;const q=qrcode(0,'M');q.addData(value);q.make();const n=q.getModuleCount(),k=$('qr'),cell=5,c=k.getContext('2d');k.width=k.height=(n+8)*cell;c.fillStyle='#fff';c.fillRect(0,0,k.width,k.height);c.fillStyle='#000';for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(q.isDark(i,j))c.fillRect((j+4)*cell,(i+4)*cell,cell,cell);}
$('solo').onclick=async()=>{try{await post('/api/reset',{mode:'solo',immersive:true});serverLost=true;notice('Solo 3D sélectionné. Connecte le téléphone, active la caméra et calibre ta zone de jeu.');}catch(e){notice(e.message);}};
// Game view: only the court goes full screen (score, cue, stroke, tracking bar); settings stay outside. Échap pour revenir.
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.querySelector('.arena').requestFullscreen().catch(e=>notice(e.message));
$('feed').onclick=()=>{const why=feedBlock();if(why){notice('Présenter une balle : '+why);return;}post('/api/room-feed').catch(e=>notice(e.message));};
// P1.4: server-clock samples of ball, racket frame and game context; new timed swings and gestures.
const racketGrip={grip:null};
function onState(s){
 if(!Number.isFinite(s.t))return;
 if(training&&!s.training){training=null;$('trainHelp').hidden=true;text('trainOpen','Entraînement');trainStatus('Entraînement arrêté (nouvelle partie).',true);}const h=s.aiSlot===0?1:0;
 phases.push(s.t,[s.phase==='ready'&&s.serve===h?1:0]);
 if(s.placement==='room'&&s.phase==='playing'&&Number.isFinite(s.ballAt))balls.push(s.ballAt,courtPoint(s.ball.x,s.ball.y,Math.max(4,s.ball.z??8)));
 // A new centring (grip epoch) invalidates every older racket orientation.
 trackRacket(rackets,s.diag?.racket?.[h]??null,s.t,racketGrip);
 for(const w of s.diag?.swings??[]){const k=w.requestId??'a'+w.arrival;if(seenSwings.has(k))continue;seenSwings.add(k);if(primed&&w.slot===h)onSwing(w);}
 for(const g of s.diag?.gestures??[]){const k=g.id??'g'+g.arrival;if(seenGestures.has(k))continue;seenGestures.add(k);if(primed&&g.slot===h){pendingGestures.push(g);training?.received(g,s.t);}}
 primed=true;
}
const reasonText={serve:'service',return:'frappe acceptée',too_far:'hors zone',out_of_reach:'trop loin',height:'hauteur',tracking_lost:'suivi absent',cooldown:'trop rapprochée',other_turn:'pas ton tour',other_serve:'service adverse',practice_no_ball:'entraînement sans balle'};
function onSwing(w){
 if(Number.isFinite(w.detect)){const l=w.arrival-w.detect;keep(latency.swing,l);text('timing','Frappe ('+(reasonText[w.reason]??w.reason)+') : détection téléphone → serveur '+Math.round(l)+' ms ±'+Math.round(w.uncertainty)+' · médiane '+quant(latency.swing,.5)+' ms');}
 else text('timing','Frappe ('+(reasonText[w.reason]??w.reason)+') : heure de détection non transmise (horloge du téléphone absente)');
 drillAttach('swings',{t:w.detect??w.arrival,reason:w.reason,requestId:w.requestId,knownAt:w.arrival});
 lastActivity=Math.max(lastActivity,w.arrival);training?.swing({requestId:w.requestId,reason:w.reason});
}
// Racket head on the court at server time t, from the camera wrist/elbow and the phone frame at that time.
const heads={at(t,o){const w=hands.at(t,o);if(!w)return null;const q=racketFrame(rackets,t),axes=q?racketAxes(q.q,side()):null;return {value:racketGeometry(w.value.slice(0,3),w.value.slice(3,6),side(),state?.poses?.[human()]?.angle??0,axes).head,gap:w.gap,source:axes?'phone':'forearm',...(q?{racketAgeMs:q.ageMs,racketTimed:q.timed,racketUncertainty:q.uncertainty}:{})};}};
function processGestures(){
 const now=serverNow();
 while(pendingGestures.length){const e=pendingGestures[0];if(e.peak!==null&&now!==null&&now<e.peak+300)return;pendingGestures.shift();showStroke(e);}
}
const SOURCES={fusion:'téléphone + caméra',phone:'téléphone seul',camera:'caméra seule','camera+context':'bras levé + contexte de jeu',context:'contexte de jeu seul',none:'aucune mesure'};
function showStroke(e){
 // Camera evidence is used only when both clocks are known and precise enough to align it.
 const features={...e.features,start:e.start,peak:e.peak,end:e.end},timed=e.peak!==null,pc=clock.get(),unc=Math.max(e.uncertainty??0,pc?pc.rtt/2:Infinity),aligned=timed&&unc<=40;
 // The requested label of a drill trial is NEVER given to the classifier.
 const c=classifyStroke({features,samples:aligned?anatomy.window(e.start-400,e.end+300).map(s=>({t:s.t,pose:s.value})):[],context:{serve:timed&&phases.window(e.start-600,e.start-1).at(-1)?.value[0]===1,hand:$('hand').value}});
 if(!timed)c.reasons.push('horloge du téléphone absente : caméra non alignée');else if(!aligned)c.reasons.push('horloges imprécises (±'+Math.round(unc)+' ms) : caméra non utilisée');
 // Always shown: 'non observable' with its reason rather than hidden when a clock or the ball is missing.
 const contact=aligned?contactEstimate({t:e.peak,uncertainty:unc,hand:heads,ball:balls,compact:compact()}):{t:e.peak,status:'unobservable',uncertainty:Number.isFinite(unc)?unc:null,reasons:[timed?'horloges imprécises : caméra non alignée':'horloge du téléphone absente']};
 const shownAt=serverNow();if(timed&&shownAt!==null)keep(latency.gesture,shownAt-e.peak);
 strokeShown=performance.now();$('stroke').hidden=false;$('stroke').className='stroke '+c.label;
 text('stroke',c.label==='unknown'||c.label==='no_stroke'?STROKE_NAMES[c.label]+'\n'+(c.label==='unknown'?c.reasons.at(-1):'rotation faible'):STROKE_NAMES[c.label]+' détecté\n'+SOURCES[c.sources]+' · indice '+c.confidence.toFixed(2));
 $('contact').hidden=!contact;if(contact)text('contact',contactText(contact,side(),compact()));
 text('strokeWhy','Geste candidat (expérimental, sans effet sur le jeu) : '+STROKE_NAMES[c.label]+(c.candidate?' (candidat '+STROKE_NAMES[c.candidate]+')':'')+' · '+SOURCES[c.sources]+' · indice heuristique '+c.confidence.toFixed(2)+' (pas une probabilité validée) · '+c.reasons.join(' · '));
 lastActivity=Math.max(lastActivity,e.arrival??-Infinity);
 // Training: the classifier result (never the requested gesture) is judged against the exercise.
 // Start/peak/end on the server clock (null if the phone clock is missing: then never credited), and what decided.
 training?.stroke({start:timed?e.start:null,peak:timed?e.peak:null,end:timed?e.end:null,arrival:e.arrival,uncertainty:e.uncertainty??null,label:c.label,reasons:c.reasons,sources:c.sources,requestId:e.requestId,at:shownAt??e.arrival});
 const trialId=timed?drillAttach('gestures',{peak:e.peak,predicted:c.label,confidence:c.confidence,sources:c.sources,rotation:features.peakRotation,requestId:e.requestId,shadow:e.shadow,knownAt:shownAt}):drillUnattributed(e.arrival);
 const ev=c.evidence,ph=ev?.phone,cam=ev?.camera;
 if(host&&recording)post('/api/diag-label',{series:'0000000000000000',index:0,requested:'none',predicted:c.label,confidence:c.confidence,sources:c.sources,...(timed?{gestureAt:e.peak}:{}),...(e.requestId?{requestId:e.requestId}:{}),...(e.id?{gestureId:e.id}:{}),...(trialId?{gestureTrialId:trialId}:{}),...(contact?.status==='estimated'?{contact:{lateral:contact.lateral,height:contact.height}}:{}),
  evidence:{upRate:ph?.side===null?null:features.upRate,verticality:ph?.verticality??null,maxY:cam?.observed?cam.maxY:null,cameraSide:cam?.observed?cam.side:null,uncertainty:Number.isFinite(unc)?unc:null}}).catch(()=>{});
}
// P1.4.1 guided drill. Ids, windows and the requested label come from the SERVER trial (M1 protocol);
// detections only fill a trial; a trial without any event is still counted. Nothing starts without
// the PC recording that the player switched on himself (consent), and the phone REC is checked by the preflight.
// Returns the id of the trial the event belongs to (traced with the classification), or null.
function drillAttach(kind,item){
 if(!drill)return null;const t=kind==='swings'?item.t:item.peak;
 const target=[drill.current,...drill.results].find(r=>r?.window&&Number.isFinite(t)&&t>=r.window.gesture[0]&&t<=r.window.gesture[1]);
 if(!target){drill.outside++;return null;}
 if(target.done)target.late++; // arrived after its trial was closed: kept apart, never rewrites the outcome
 else{target[kind].push(item);drillView();}
 return target.id;
}
function drillUnattributed(arrival){const c=drill?.current;if(c?.window&&arrival>=c.window.gesture[0]&&arrival<=c.window.end+1500){c.unattributed++;return c.id;}if(drill)drill.outside++;return null;}
// closedAt = server time of the trial result: events known after it are late (same rule as pilot-report.mjs).
function closeTrial(c,status,reason,closedAt=null){
 c.status=status;c.reason=reason??null;c.done=true;c.outcome=trialOutcome({...c,closedAt});drill.results.push(c);drill.current=null;drill.index++;rec.cut();
 drillFlash={at:performance.now(),ok:status==='complete'&&(c.label==='noise'?c.outcome.noTrigger:c.outcome.correct),text:drillVerdict(c,status)};
 if(reason==='Pré-vol expiré'){drill.stop=true;drill.status='Pré-vol expiré : vérifie que l’enregistrement du téléphone est actif.';}
 else if(status!=='complete'&&drill.retries<10&&!drill.stop){drill.program.push(c.label);drill.retries++;}
}
// TV verdict: the recognised gesture AND, separately, what the game did with it (0079-G).
function drillVerdict(c,status){
 const o=c.outcome;if(status!=='complete')return 'ESSAI '+(status==='cancelled'?'ANNULÉ':'INCOMPLET');if(o.validable===false)return '? NON VÉRIFIABLE (HORLOGE DU TÉLÉPHONE)';
 const read=o.predicted==='none'?'AUCUN GESTE MESURÉ':'LU : '+(STROKE_NAMES[o.predicted]??o.predicted).toUpperCase();
 if(c.label==='noise')return (o.noTrigger?'✓ AUCUNE FRAPPE':'✗ FRAPPE DÉCLENCHÉE')+(o.classification==='unknown'||STROKE_LABELS.includes(o.classification)?' · '+read:'');
 return (o.correct?'✓ '+DRILL_CUES[c.label]:'✗ '+read)+' · '+(o.jointCorrect?'balle frappée':o.ownReason?'frappe refusée ('+(reasonText[o.ownReason]??o.ownReason)+')':o.swings?'frappe sans lien avec ce geste':'aucune frappe');
}
// ---------- P1.5 solo training ----------
function trainChecks(ball){const now=serverNow(),q=rackets.last(),h=human();
 return trainingChecks({room:room(),phone:!!state?.players?.[h],sensorsAgeMs:now!==null&&q?.value?now-q.t:Infinity,centred:racketGrip.grip!==null,body:live(performance.now()),ball});}
function showChecks(list){const ul=$('trainChecks');ul.replaceChildren(...list.map(c=>{const li=document.createElement('li');li.className=c.ok?'ok':'ko';li.textContent=c.ok?c.label:c.label+' — '+c.action;return li;}));}
function trainStatus(msg,err=false){text('trainStatus',msg);$('trainStatus').classList.toggle('err',err);}
function beep(ok){if(!$('trainSound').checked)return;try{audio??=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=ok?880:220;g.gain.value=.08;o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+(ok?.15:.3));}catch{}}
function trainingView(){const s=training.state,name=TRAINING_NAMES[s.kind];
 if(s.phase==='paused')return {cue:'PAUSE — '+s.pause.fail.toUpperCase(),hit:false};
 if(s.phase==='cue'&&s.received)return {cue:'GESTE REÇU — ANALYSE…',hit:false};
 if(s.phase==='rest')return {cue:'REPOS — BRAS AU NEUTRE',hit:false};
 if(s.phase==='cue')return {cue:s.ball?(s.kind==='serve'?'SERS ! (geste de service)':'BALLE ! '+name):'FAIS UN '+name,hit:true};
 if(s.phase==='feedback')return {cue:s.verdict.title+(s.verdict.ballLine?' · '+s.verdict.ballLine:''),hit:s.verdict.success};
 return {cue:'BRAVO — '+name+' '+s.successes+'/'+s.reps,hit:true};}
function trainingTick(){
 if(!training)return;const now=serverNow();if(now===null)return;const s=training.state,ball=s.ball;
 // A source lost AFTER the start (body, phone, sensors, centring) pauses the exercise: the open attempt is void.
 const checks=trainChecks(ball),bad=checks.find(c=>!c.ok);
 const r=training.tick(now,{quietSince:lastActivity,ready:state?.phase==='ready'&&live(performance.now()),diag:diagnoseNone({checks,swings:s.swings.length}),blocked:bad?{fail:bad.fail,action:bad.action}:null});
 if(r==='cue'&&ball&&s.kind!=='serve'){
  // The coach presents the ball on the requested side (right-handed forehand = player's right), a lob for the smash.
  const h=human(),dom=$('hand').value==='left'?-1:1,off=s.kind==='forehand'?45:s.kind==='backhand'?-45:0,y=(state?.paddles?.[h]??270)+off*dom*(h===0?1:-1);
  post('/api/practice',{action:'feed',aim:Math.max(-1,Math.min(1,(y-270)/172))}).catch(e=>trainStatus('Balle non présentée : '+e.message,true));}
 if(r==='verdict')beep(s.verdict.success);
 const help=s.phase==='paused'?s.pause.action+' — l’exercice reprend tout seul':s.phase==='feedback'?s.verdict.help:s.phase==='cue'&&!ball?'geste naturel, sans le ralentir':'';
 $('trainHelp').hidden=!help;text('trainHelp',help);
 text('trainOpen','Entraînement · '+TRAINING_NAMES[s.kind]+' '+s.successes+'/'+s.reps);
 if(r)trainStatus(TRAINING_NAMES[s.kind]+(ball?' avec balle':' sans balle')+' · réussis '+s.successes+'/'+s.reps+' · essais '+s.attempts+(s.unverified?' · non vérifiés '+s.unverified:'')+(s.voided?' · annulés (pause) '+s.voided:'')+(s.ignored?' · gestes hors consigne ignorés '+s.ignored:'')+' · rien n’est enregistré');}
$('trainOpen').onclick=()=>{$('trainPanel').hidden=!$('trainPanel').hidden;if(!$('trainPanel').hidden)showChecks(trainChecks($('trainBall').checked));};
for(const b of document.querySelectorAll('.train-kinds button'))b.onclick=()=>{if(training){trainStatus('Clique « Retour » pour changer d’exercice.',true);return;}trainKind=b.dataset.kind;for(const x of document.querySelectorAll('.train-kinds button')){x.classList.toggle('on',x===b);x.setAttribute('aria-checked',String(x===b));}};
$('trainBall').onchange=()=>showChecks(trainChecks($('trainBall').checked));
$('trainStart').onclick=async()=>{
 const ball=$('trainBall').checked,list=trainChecks(ball);showChecks(list);const bad=list.find(c=>!c.ok);
 if(training){trainStatus('Entraînement déjà en cours : « Rejouer » ou « Retour ».',true);return;}
 if(drill&&!drill.finished){trainStatus('Séance de mesure en cours : arrête-la d’abord.',true);return;}
 if(bad){trainStatus('Impossible de démarrer : '+bad.fail+' — '+bad.action+'.',true);return;}
 // Free training never runs during a recording (the recording is not stopped for the player: he decides).
 if(recording){trainStatus('Impossible de démarrer : enregistrement PC en cours — clique « Arrêter l’enregistrement » pour t’entraîner sans enregistrer.',true);return;}
 try{await clock.sync();await post('/api/practice',{action:'start',kind:trainKind,ball});training=createTraining({kind:trainKind,ball});lastActivity=serverNow()??-Infinity;
  // The panel folds away: only the progress button stays, so nothing covers the court or the cue.
  $('trainPanel').hidden=true;trainStatus(TRAINING_NAMES[trainKind]+(ball?' avec balle':' sans balle')+' : attends « '+(ball?(trainKind==='serve'?'SERS !':'BALLE !'):'FAIS UN '+TRAINING_NAMES[trainKind])+' » sur la TV.');controls();}
 catch(e){trainStatus('Impossible de démarrer : '+e.message,true);}};
$('trainAgain').onclick=()=>{if(!training)return;training.restart();lastActivity=serverNow()??-Infinity;trainStatus('On recommence : '+TRAINING_NAMES[training.state.kind]+' 0/'+training.state.reps+'.');};
// Retour ends the training on the server too; also after a page reload (state.training without a local exercise).
$('trainBack').onclick=async()=>{if(!training&&!state?.training)return;training=null;$('trainHelp').hidden=true;text('trainOpen','Entraînement');
 try{await post('/api/practice',{action:'stop'});trainStatus('Entraînement terminé. Le match reprend.');}catch(e){trainStatus('Arrêt non confirmé par le serveur : '+e.message+' — clique encore « Retour ».',true);}controls();};
async function drillStep(){
 if(!drill||drill.busy||drill.finished)return;drill.busy=true;
 try{
  if(!drill.current){
   if(drill.stop||drill.index>=drill.program.length){drill.finished=true;drill.status=drill.status??'Séance terminée.';return;}
   if(!recording){drill.status='Enregistrement du PC arrêté : séance suspendue.';return;}
   const label=drill.program[drill.index];
   await post('/api/reset',{mode:'solo',immersive:true});
   const v=(await post('/api/trial',{action:'prepare',label,hand:$('hand').value,mode:'play',profile:'drill',bust:compact()})).trial;
   drill.current={id:v.id,label,status:'preflight',window:null,gestures:[],swings:[],unattributed:0,late:0,fed:false,feedError:null};drill.status=null;rec.cut();lastCut=performance.now();return;
  }
  const c=drill.current,v=(await post('/api/trial',{action:'status'})).trial;drill.view=v;
  if(!v||v.id!==c.id){closeTrial(c,'error','Essai introuvable sur le serveur');return;}
  if(v.result){closeTrial(c,v.result.status,v.result.reason,v.result.recordedAt);return;}
  if(v.phase==='preflight'){if(performance.now()-lastCut>=2000){rec.cut();lastCut=performance.now();}if(v.ready&&!drill.stop){const s=(await post('/api/trial',{action:'start',trialId:c.id})).trial;c.window=drillWindow(s.started);}return;}
  if(!c.window&&Number.isFinite(v.started))c.window=drillWindow(v.started);
  // One cut when the trial ends so its frames reach the server before it closes (see controller.js).
  if(v.phase==='settling'&&!c.settledCut){c.settledCut=true;rec.cut();lastCut=performance.now();}
  const now=serverNow();
  if(FED.includes(c.label)&&!c.fed&&now!==null&&c.window&&now>=feedAt(c.window)){
   // The coach feeds the ball to the requested side of the player (right-handed forehand = player's right).
   c.fed=true;const h=human(),dom=$('hand').value==='left'?-1:1,off=c.label==='forehand'?45:c.label==='backhand'?-45:0,y=(state?.paddles?.[h]??270)+off*dom*(h===0?1:-1);
   post('/api/room-feed',{trialId:c.id,aim:Math.max(-1,Math.min(1,(y-270)/172))}).catch(e=>{c.feedError=e.message;});
  }
 }catch(e){drill.status='⚠ '+e.message;}finally{drill.busy=false;drillView();}
}
const pct=r=>r===null?'—':Math.round(r*100)+' %';
function drillView(){
 if(!drill){text('drillStatus','Séance guidée : 40 essais sur le court (coups droits, revers, services, smashs, déplacements sans frappe). Démarre l’enregistrement du PC et celui du téléphone d’abord.');text('drillSummary','');return;}
 const c=drill.current,v=drill.view,s=summarizeDrill(drill.results.map(r=>r.outcome));
 text('drillStatus',(drill.finished?'Séance terminée':'Essai '+Math.min(drill.index+1,drill.program.length)+'/'+drill.program.length+(c?' · '+DRILL_CUES[c.label]+' · '+(c.window?drillPhase(c.window,serverNow())??'départ':'vérification des 3 sources')+(c.status==='preflight'&&v?.counts?' (téléphone '+v.counts.motion+'/'+v.counts.orientation+' · corps '+v.counts.body+' · jeu '+v.counts.game+')':''):''))+(c?.feedError?' · balle non présentée : '+c.feedError:'')+(drill.status?' · '+drill.status:''));
 // "lu" = gesture recognised; "joué" = recognised AND the game agreed (ball hit, or no hit for a non-stroke).
 text('drillSummary',Object.entries(s.per).map(([l,p])=>DRILL_CUES[l].toLowerCase()+' '+p.correct+'/'+p.n+' lus, '+p.joint+' joués'+(p.notComplete?' (+'+p.notComplete+' non complets)':'')+(p.unverifiable?' (+'+p.unverifiable+' sans horloge)':'')).join(' · ')+(s.complete?' · inversions CD↔RV '+s.swaps+' · frappes fantômes '+s.falseTriggers+(s.noTrigger.n?' (non-frappes sans frappe déclenchée '+s.noTrigger.ok+'/'+s.noTrigger.n+')':'')+' · frappes non déclenchées '+s.missedSwings+' · services manqués '+s.missedServes+' · doublons '+s.duplicates:'')+(drill.outside?' · hors essai '+drill.outside:'')+(late=>late?' · tardifs '+late:'')(drill.results.reduce((a,r)=>a+r.late+(r.outcome?.late??0),0)));
 $('drill').textContent=drill.finished?'Nouvelle séance guidée':'Séance en cours…';
}
$('drill').onclick=()=>{const why=drillBlock();if(why){notice('Séance guidée : '+why);text('drillStatus','Impossible de démarrer : '+why);return;}drill={program:[...PILOT],index:0,results:[],current:null,outside:0,retries:0,stop:false,finished:false,busy:false,status:null,view:null};drillView();};
$('drillStop').onclick=()=>{if(drill&&!drill.finished){drill.stop=true;drill.status='Arrêt après cet essai.';drillView();}};
$('drillCancel').onclick=()=>{const c=drill?.current;if(c)post('/api/trial',{action:'cancel',trialId:c.id}).catch(e=>{drill.status='⚠ '+e.message;});};
function lose(){if(!serverLost&&host){serverLost=true;post('/api/body',{lost:true}).catch(()=>{});}}
function clearTrack(){classRef=null;hands.clear();anatomy.clear();cal=null;rigCal=null;neutral=null;tracked=null;pose=null;tracker.clear();compactTracker.clear();compactObserved=null;display.reset();lastSeen=-Infinity;lose();}
async function stop(){gen++;active=false;starting=false;calibration=null;clearTrack();stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;pipeline?.stop();pipeline=null;points=null;rawWorld=null;ctx.clearRect(0,0,320,180);text('inferenceStatus','Suivi arrêté');camera('Caméra arrêtée.');if(recording)await stopRecording();controls();}
$('stop').onclick=stop;
$('start').onclick=async()=>{if(active||starting)return;starting=true;controls();const id=++gen;camera('Chargement du suivi local…');try{
 const s=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:30}},audio:false});
 if(id!==gen){s.getTracks().forEach(t=>t.stop());return;}stream=s;video.srcObject=s;await video.play();if(id!==gen)return;
 // P1.4: capture time of each webcam frame when the browser exposes it (else analysis time only).
 if(video.requestVideoFrameCallback){const meta=(now,m)=>{if(id!==gen)return;frameMeta=m;video.requestVideoFrameCallback(meta);};video.requestVideoFrameCallback(meta);}
 clock.sync();
 const p=createPosePipeline({onFrame:frame=>{captureCtx.save();captureCtx.translate(320,0);captureCtx.scale(-1,1);captureCtx.drawImage(frame,0,0,320,180);captureCtx.restore();},onResult:r=>{if(id===gen&&active){try{acceptPose(r);}catch(e){notice('Suivi interrompu : '+e.message);stop();}}},onStatus:message=>{if(id===gen)text('inferenceStatus',message);},fallbackFactory:async()=>{
  const vision=await import('/vision/vision_bundle.mjs'),wasm=await vision.FilesetResolver.forVisionTasks('/vision/wasm');
  return vision.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'/vision/pose_landmarker_lite.task',delegate:'CPU'},runningMode:'VIDEO',numPoses:1});
 }});
 pipeline=p;await p.start();if(id!==gen){p.stop();return;}
 active=true;starting=false;previousInference=0;camera(compact()?'Caméra active. Cadre tes épaules et bras, puis calibre ta zone.':'Caméra active. Cadre ton corps entier, puis calibre la pièce.');controls();for(const t of stream.getVideoTracks())t.addEventListener('ended',()=>{if(id===gen)stop();});
 }catch(e){if(id===gen){await stop();camera('Caméra indisponible : '+e.message);}}};
const steps=['RECULE À GAUCHE','RECULE À DROITE','AVANCE À DROITE','AVANCE À GAUCHE','REVIENS AU CENTRE'];
const compactSteps=['PLACE-TOI À GAUCHE','PLACE-TOI À DROITE','REVIENS AU CENTRE'];
$('trackingMode').onchange=()=>{clearTrack();if(compact())$('poseMode').value='skeleton';camera('Mode modifié : calibre ta zone.');controls();};
$('calibrate').onclick=()=>{if(!active)return;clearTrack();calibration={step:0,start:performance.now(),samples:[],corners:[],rig:[],neutral:[],compact:compact(),reason:'Place-toi'};notice(compact()?'Trois repères, petits pas dans un espace dégagé. Reste de face, épaules et bras visibles. Les pieds ne sont pas nécessaires.':'Reste face à la TV. Choisis quatre coins d’une petite zone dégagée où tes pieds restent visibles. Marche seulement, sans te précipiter.');controls();};
$('cancel').onclick=()=>{calibration=null;clearTrack();camera('Calibration annulée. Recommence lorsque tu es prêt.');controls();};
function updateCalibration(t,image,world){
 const c=calibration;if(!c)return;
 if(c.compact){
  const f=compactPoint(image),ref=compactNeutral(image,rawWorld,video.videoWidth/video.videoHeight);
  if(!f){c.samples=[];c.neutral=[];c.reason='ÉPAULES NON VISIBLES';return;}
  if(t-c.start<3000){c.reason='PLACE-TOI';return;}
  // Don't accept the previous marker again if the player hasn't moved.
  if((c.step===1&&f.x-c.corners[0].x<.08)||(c.step===2&&(f.x-c.corners[0].x<.025||c.corners[1].x-f.x<.025))){c.samples=[];c.neutral=[];c.reason='DÉPLACE-TOI VERS LE REPÈRE';return;}
  if(c.step===2&&!ref){c.samples=[];c.neutral=[];c.reason='RESTE DE FACE';return;}
  c.samples.push({...f,t});c.samples=c.samples.filter(p=>t-p.t<=900);
  if(c.step===2){c.neutral.push({ref,t});c.neutral=c.neutral.filter(p=>t-p.t<=900);}
  const stable=stableFloor(c.samples,t);c.reason='IMMOBILE';
  if(!stable||c.step===2&&c.neutral.length<10)return;
  if(c.step<2){c.corners.push(stable);c.step++;c.start=t;c.samples=[];c.neutral=[];return;}
  try{
   const refs=c.neutral.map(p=>p.ref),n={...refs.at(-1)},median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
   if(refs.some(r=>r.sign!==n.sign))throw Error('Reste face à la caméra');
   n.scale=median(refs.map(r=>r.scale));const z=refs.map(r=>r.worldScale).filter(Number.isFinite);n.worldScale=z.length>=10?median(z):null;
   const next=calibrateCompact(c.corners[0],c.corners[1],stable,n);cal=next;neutral=n;classRef=n;compactTracker.set(cal);
   camera('Zone compacte calibrée. Déplacements latéraux réels, profondeur fixe.');notice('Squelette réel et raquette sur le court. Les pieds hors cadre ne bloquent pas le jeu.');
  }catch(e){camera('Calibration refusée : '+e.message);}
  calibration=null;controls();return;
 }
 const f=floorPoint(image);
 if(t-c.start>=5000){if(f)c.samples.push({...f,t});c.samples=c.samples.filter(p=>t-p.t<=900);
  if(c.step===4){const a=calibrate(image,video.videoWidth/video.videoHeight);if(a&&world){c.rig.push(world);c.neutral.push(a);if(c.rig.length>30){c.rig.shift();c.neutral.shift();}}}
  const stable=stableFloor(c.samples,t);c.reason=f?'IMMOBILE':'PIEDS NON VISIBLES';if(stable&&(c.step<4||c.rig.length>=10)){
   if(c.step<4){c.corners.push(stable);c.step++;c.start=t;c.samples=[];}
   else{try{const next=calibrateFloor(c.corners,stable),r=rigCalibration(c.rig),n=c.neutral.at(-1);if(!r||!n)throw Error('Posture neutre instable, recommence de face');cal=next;rigCal=r;neutral=n;classRef=compactNeutral(image,rawWorld,video.videoWidth/video.videoHeight);tracker.set(cal);display.reset();camera('Zone calibrée. Déplace-toi librement dans ce rectangle.');notice('Le joueur suit le corps et la position. La balle et la zone de frappe suivent le terrain.');}catch(e){camera('Calibration refusée : '+e.message);}calibration=null;controls();}
  }
 }
}
function imageCalibration(p){if(!neutral||![11,12,23,24].every(i=>p?.[i]&&p[i].visibility>=.65))return null;const sx=(p[11].x+p[12].x-p[23].x-p[24].x)/2,sy=(p[11].y+p[12].y-p[23].y-p[24].y)/2,scale=Math.hypot(sx*neutral.aspect,sy);return scale>.06?{...neutral,scale}:null;}
function acceptPose(r){
 const t=r.t;if(!active||!Number.isFinite(t)||performance.now()-t>250)return;
 points=r.landmarks?.[0]??null;rawWorld=r.worldLandmarks?.[0]??null;const world=observedWorld(points,rawWorld);if(calibration)updateCalibration(t,points,world);
 if(previousInference)fps=fps*.85+.15*1000/Math.max(1,t-previousInference);else fps=30;previousInference=t;
 if(recording)rec.add(t,points,rawWorld);
 const capture=r.extra?.capture,frameT=Number.isFinite(capture)&&t-capture>=0&&t-capture<500?capture:t;
 if(frameT!==t)keep(latency.camera,performance.now()-capture);
 let measured=null;
 if(cal&&compact()){
  const observed=compactPose(points,rawWorld,neutral),position=compactTracker.update(points,t);
  if(observed&&position){compactObserved=observed;tracked=position;lastSeen=t;measured=observed;}
  else if(t-lastSeen>=200){tracked=null;compactObserved=null;}
 }else if(cal){const rig=rigPose(world,rigCal),ref=normalize(points,imageCalibration(points)),aligned=alignedPose(ref,rig),feet=tracker.update(points,t);
  if(feet&&aligned){tracked=feet;lastSeen=t;display.update(aligned,t,{smooth:true,lockXY:true});measured=aligned;}
  else if(t-lastSeen>=200){tracked=null;display.update(null,t);}
 }
 record(frameT,measured);
 preview();
}
// P1.4: same world as the court display (anchor = served position), stamped with the frame time.
// A frame without a measure (body lost, wrist hidden) pushes a LOSS marker: no interpolation across it.
function record(frameT,measured){
 const srv=toServer(frameT,clock.get());if(!srv||!cal)return;
 const anat=measured&&classRef?compactPose(points,rawWorld,classRef):null;anatomy.push(srv.t,anat??null);
 if(!room())return;const h=human(),s=side(),anchor=measured?courtPoint(roomLine(state,h),state.paddles[h]):null,w=measured?(compact()?compactAthleteWorld:athleteWorld)(measured,anchor,s):null,j=$('hand').value==='left'?15:16;
 hands.push(srv.t,w?.[j]&&w[j-2]?[...w[j],...w[j-2]]:null);
}
function preview(){const w=320,h=180;ctx.clearRect(0,0,w,h);ctx.drawImage(captureCanvas,0,0,w,h);for(const [a,b] of BONES){const p=points?.[a],q=points?.[b];if(p?.visibility>=.65&&q?.visibility>=.65){ctx.strokeStyle='#d5f780';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo((1-p.x)*w,p.y*h);ctx.lineTo((1-q.x)*w,q.y*h);ctx.stroke();}}for(const i of [11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32]){const p=points?.[i];if(p?.visibility>=.65){ctx.beginPath();ctx.fillStyle='#fbdb7a';ctx.arc((1-p.x)*w,p.y*h,2.4,0,2*Math.PI);ctx.fill();}}}
function drawOverlay(joints){
 const w=$('court').width,h=$('court').height;if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;}
 overlayCtx.clearRect(0,0,w,h);if(!joints)return;
 overlayCtx.lineCap='round';overlayCtx.lineWidth=Math.max(2,h/420);overlayCtx.strokeStyle='#e7fa83';
 for(const [a,b] of BONES){const p=joints[a],q=joints[b];if(!p||!q)continue;overlayCtx.beginPath();overlayCtx.moveTo(p.x*w,p.y*h);overlayCtx.lineTo(q.x*w,q.y*h);overlayCtx.stroke();}
 overlayCtx.fillStyle='#ffcb66';for(const p of Object.values(joints)){if(!p)continue;overlayCtx.beginPath();overlayCtx.arc(p.x*w,p.y*h,Math.max(3,h/240),0,2*Math.PI);overlayCtx.fill();}
}
async function sendBody(t){if(!host||sending||!room()||!connected||t-lastSent<50)return;if(!localLive(t)){lose();return;}lastSent=t;sending=true;serverLost=false;try{await post('/api/body',{position:tracked.x,depth:tracked.z,hand:$('hand').value,at:t});}catch(e){serverLost=true;text('status',e.message);}finally{sending=false;if(!localLive(performance.now()))lose();}}
const rec=createBodyRecorder({send:d=>post('/api/body-capture',d),render:s=>{text('recStatus',(s.on?'● Capture active':'Capture arrêtée')+' · '+s.sent+' segments · '+s.queue+' en attente'+(s.error?' · '+s.error:''));},timebase:()=>clock.get(),meta:()=>({hand:$('hand').value,calibration:null,...(drill?.current?{trialId:drill.current.id}:{})})});
async function stopRecording(){if(!recording)return;recording=false;rec.stop();recordBusy=true;controls();try{await post('/api/trace',{on:false});}catch(e){notice(e.message);}finally{recordBusy=false;$('record').textContent='Enregistrer articulations + jeu';controls();}}
$('record').onclick=async()=>{if(recording){await stopRecording();return;}recordBusy=true;controls();try{const sync=await clock.sync();if(!sync||sync.rtt>150||!active||!room())throw Error('Synchronisation ou suivi indisponible');await post('/api/trace',{on:true});if(!active){await post('/api/trace',{on:false});return;}recording=true;rec.start();beat=performance.now();lastSync=beat;$('record').textContent='Arrêter l’enregistrement';notice('Articulations et jeu enregistrés sur le PC. Active aussi l’enregistrement du téléphone pour les trois sources.');}catch(e){notice(e.message);}finally{recordBusy=false;controls();}};
let lastUi=0,lastVisual=0,visualFps=0;
// Phone racket frame if fresh (server clock), else null: the forearm racket is then drawn and named.
// Same freshness rule as the contact diagnostic (racketFrame): never an older orientation on screen.
function racketNow(){const now=serverNow(),q=now===null?null:racketFrame(rackets,now);return q?racketAxes(q.q,side()):null;}
function updateUi(t){const actual=live(t),c=calibration;let cue='',hit=false;
 if(c){const n=Math.ceil(Math.max(0,(c.compact?3000:5000)-(t-c.start))/1000),list=c.compact?compactSteps:steps;cue=list[c.step]+' · '+(n||c.reason);camera('Repère '+(c.step+1)+'/'+list.length+' — '+list[c.step].toLowerCase()+' · '+(n?'attente':c.reason.toLowerCase()));}
 else if(drill?.current){const d=drill.current,p=d.window?drillPhase(d.window,serverNow()):null,name=DRILL_CUES[d.label];
  cue=!d.window?'VÉRIFICATION DES 3 SOURCES':p==='countdown'?'PROCHAIN : '+name+' · '+Math.max(1,Math.ceil((d.window.countdown[1]-serverNow())/1000)):p==='neutral'?'PRÊT — IMMOBILE':p==='prepare'?(FED.includes(d.label)?'BALLE ! ':'')+name:p==='hit'?(d.label==='noise'?'BOUGE SANS FRAPPER':d.label==='serve'?'SERS !':'FRAPPE ! '+name):'…';hit=p==='hit'&&d.label!=='noise';}
 else if(training){const v=trainingView();cue=v.cue;hit=v.hit;}
 else if(state?.training)cue='ENTRAÎNEMENT INTERROMPU — ouvre « Entraînement » puis « Retour »';
 else if(drillFlash&&t-drillFlash.at<1800){cue=drillFlash.text;hit=drillFlash.ok;}
 else if(state?.placement==='room'&&state.aiSlot===null&&localLive(t))cue='APERÇU DU JOUEUR · connecte le téléphone';
 else if(state?.placement==='room'&&state.aiSlot===null)cue=!active?'Active la caméra':!cal?'Calibre la pièce':'Replace-toi dans le cadre';
 else if(!room())cue='Sélectionne Nouveau solo 3D et connecte le téléphone';
 else if(!active)cue='Active la caméra';
 else if(!cal)cue='Calibre la pièce';
 else if(!actual)cue='PAUSE — replace-toi dans le cadre';
 else if(state.phase==='ready'&&state.serve===human())cue='À TOI DE SERVIR';
 else if(state.phase==='finished')cue=state.winner===human()?'MATCH GAGNÉ':'MATCH TERMINÉ';
 else if($('guide').checked){const w=strikeWindow(state,human());if(w?.active){cue={early:'PRÉPARE TON GESTE',late:'BALLE DÉPASSÉE',lateral:'AJUSTE TON PLACEMENT',height:'ATTENDS LA BONNE HAUTEUR',in_window:'FRAPPE !'}[w.status]??'';hit=w.status==='in_window';}}
 text('instruction',cue);$('instruction').classList.toggle('hit',hit);text('tracking',actual?(compact()?'CORPS SUIVI · latéral réel / profondeur fixe':'CORPS SUIVI · placement réel'):state?.placement==='room'&&state.aiSlot===null&&localLive(t)?'CORPS SUIVI · aperçu local':active?(cal?'Suivi en attente / perdu':'Caméra active · zone non calibrée'):'Caméra éteinte');
 const i=$('hand').value==='left'?13:14,angle=jointAngle(pose?.[i-2],pose?.[i],pose?.[i+2]);
 const visible=id=>points?.[id]?.visibility>=.65&&points[id].x>=0&&points[id].x<=1&&points[id].y>=0&&points[id].y<=1;
 text('frameStatus',!active?'Caméra arrêtée':(!previousInference||t-previousInference>=250)?'En attente d’une image récente':!compactPoint(points)?'Épaules non visibles : replace ton buste dans le cadre.':!(visible(i)&&visible(i+2))?'Buste suivi · raquette non suivie':'Buste et bras suivis'+(compact()?' · pieds facultatifs':''));
 text('metrics',active?Math.round(fps)+' analyses/s · '+Math.round(visualFps)+' images/s · coude '+(angle===null?'—':Math.round(angle)+'°')+(tracked?' · X '+tracked.x.toFixed(2)+(compact()?' / profondeur fixe':' / profondeur '+tracked.z.toFixed(2)):''):'En attente du corps');
 const pc=clock.get(),cam=quant(latency.camera,.5);
 text('measures','Raquette : '+(racketNow()?'orientation du téléphone':'avant-bras (orientation du téléphone absente)')+' · horloge PC '+(pc?'±'+Math.round(pc.rtt/2)+' ms':'non synchronisée')+' · image caméra → analyse '+(cam===null?'non mesurée':cam+' ms (p95 '+quant(latency.camera,.95)+')')+(latency.gesture.length?' · geste affiché '+quant(latency.gesture,.5)+' ms après le pic':''));
 if(t-strokeShown>2500){$('stroke').hidden=true;$('contact').hidden=true;}
 controls();
}
function loop(t){try{trainingTick();if(lastVisual)visualFps=visualFps*.92+.08*1000/Math.max(1,t-lastVisual);else visualFps=60;lastVisual=t;if(active)pipeline?.request(video,t,{capture:frameMeta?.captureTime??null});processGestures();if(drill&&!drill.finished&&!drill.busy&&t-(drill.tick??0)>250){drill.tick=t;drillStep();}if(active&&!recording&&t-lastSync>10000){lastSync=t;clock.sync();}pose=compact()?(t-lastSeen<250?compactObserved:null):display.sample(t).pose;if(!localLive(t))lose();sendBody(t);
 if(recording){rec.tick();if(t-beat>5000){beat=t;post('/api/trace',{on:true,beat:true}).catch(e=>{notice('Trace interrompue : '+e.message);stopRecording();});}if(t-lastSync>10000){lastSync=t;clock.sync();}}
 let renderState=state,renderTracking=live(t);
 if(state?.placement==='room'&&state.aiSlot===null&&localLive(t)){renderState={...state,aiSlot:1,players:['Aperçu de ton corps',null],paddles:[270,270],depths:[100,860]};placeRoom(renderState,0,tracked.x,tracked.z);renderTracking=true;}
 const mode=compact()?'skeleton':$('poseMode').value,joints=renderer?.render(renderState,{pose,tracking:renderTracking,hand:$('hand').value,guide:$('guide').checked,poseMode:mode,compact:compact(),racket:racketNow(),now:t});drawOverlay(mode==='athlete'?null:joints);if(t-lastUi>80){lastUi=t;updateUi(t);}
 }catch(e){camera('Erreur de suivi : '+e.message);stop();notice('Suivi interrompu : '+e.message);}requestAnimationFrame(loop);}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(active||starting))stop();});window.addEventListener('pagehide',()=>{if(host){navigator.sendBeacon('/api/body',new Blob([JSON.stringify({admin:host.admin,lost:true})],{type:'application/json'}));if(recording)navigator.sendBeacon('/api/trace',new Blob([JSON.stringify({admin:host.admin,on:false})],{type:'application/json'}));}stop();});controls();requestAnimationFrame(loop);
