import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {courtPlayerDisplay} from '../public/court3d.js';
const livePose={11:{x:-.4,y:1,z:0},13:{x:-.6,y:.4,z:.1},15:{x:-.9,y:.8,z:.2}};
const room={placement:'room',players:['Joueur A','IA'],aiSlot:1};
test('P1.2 skeleton mode renders the EXACT live human pose with the racket and no skin',()=>{
 const player=courtPlayerDisplay(room,0,{pose:livePose,tracking:true,hand:'left'});
 assert.equal(player.source,livePose);assert.equal(player.skin,false);assert.equal(player.racket,true);assert.equal(player.hand,'left');assert.equal(player.diagnostic,true);
 for(const poseMode of ['both','athlete']){const p=courtPlayerDisplay(room,0,{pose:livePose,tracking:true,poseMode});assert.equal(p.source,livePose);assert.equal(p.skin,true);assert.equal(p.racket,true);}
});
test('P1.2 no human mannequin when tracking is lost, camera is unavailable, or the game is classic/assisted',()=>{
 for(const poseMode of ['skeleton','both','athlete']){
  assert.equal(courtPlayerDisplay(room,0,{pose:livePose,tracking:false,poseMode}),null);
  assert.equal(courtPlayerDisplay(room,0,{pose:null,tracking:true,poseMode}),null);
  for(const placement of ['assist','camera','tilt'])assert.equal(courtPlayerDisplay({...room,placement},0,{pose:livePose,tracking:true,poseMode}),null);
 }
 assert.equal(courtPlayerDisplay({...room,aiSlot:0,players:['IA','Joueur A']},1,{tracking:false}),null);
 assert.equal(courtPlayerDisplay({...room,aiSlot:null},1,{tracking:true,pose:livePose}),null);
 assert.ok(courtPlayerDisplay(room,1,{tracking:false}).source[16],'AI alone retains its idle pose');
});
test('P1.2 user interface opens in explicit live skeleton+racket mode',()=>{
 const html=readFileSync(new URL('../public/play.html',import.meta.url),'utf8');
 assert.match(html,/<option value="skeleton" selected>Squelette réel \+ raquette<\/option>/);
});
