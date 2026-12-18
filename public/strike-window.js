import {roomLine,HEIGHT_MIN,HEIGHT_MAX} from './room-rules.js';
// Shared geometry of the existing arcade strike window. No gameplay changes.
export const DEPTH_REACH=115,LATERAL_REACH=75;
export const playerLine=i=>i===0?100:860;
export function strikeWindow(state,i){
 const b=state?.ball,y=state?.paddles?.[i];
 if(![0,1].includes(i)||!b||![b.x,b.y,b.vx,y].every(Number.isFinite))return null;
 const direction=i===0?1:-1,depth=(b.x-roomLine(state,i))*direction,lateral=b.y-y;
 const incoming=b.vx*direction<0,active=state.phase==='playing'&&incoming;
 const inDepth=Math.abs(depth)<=DEPTH_REACH,inLateral=Math.abs(lateral)<=LATERAL_REACH,room=state.placement==='room',inHeight=!room||Number.isFinite(b.z)&&b.z>=HEIGHT_MIN&&b.z<=HEIGHT_MAX;
 return {depth,lateral,distance:Math.abs(depth),incoming,inDepth,inLateral,active,
  ...(room?{height:b.z,inHeight}:{}),status:!active?'inactive':depth>DEPTH_REACH?'early':depth< -DEPTH_REACH?'late':!inLateral?'lateral':!inHeight?'height':'in_window',
  etaMs:active&&depth>DEPTH_REACH?(depth-DEPTH_REACH)/Math.abs(b.vx)*1000:null};
}
export function windowBounds(i,y,state){
 const x=state?roomLine(state,i):playerLine(i);return {near:Math.max(0,x-DEPTH_REACH),far:Math.min(960,x+DEPTH_REACH),left:Math.max(0,y-LATERAL_REACH),right:Math.min(540,y+LATERAL_REACH)};
}
