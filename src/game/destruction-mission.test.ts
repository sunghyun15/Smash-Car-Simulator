import test from 'node:test';
import assert from 'node:assert/strict';
import {DestructionMission,DESTRUCTION_SITE,DESTRUCTION_STORAGE_KEY,DESTRUCTION_DURATION} from './destruction-mission';
import {balancedPropPoints} from './rules';
import {RACE_TRANSITION_SECONDS} from './time-attack';

const position={...DESTRUCTION_SITE.start,y:DESTRUCTION_SITE.start.y+.7};
function start(m:DestructionMission){m.start();m.update(RACE_TRANSITION_SECONDS,position);m.update(3,position);assert.equal(m.phase,'running');}
function finish(m:DestructionMission){m.update(DESTRUCTION_DURATION,position);assert.equal(m.phase,'returning');m.update(RACE_TRANSITION_SECONDS,position);assert.equal(m.phase,'finished');}

test('the marked mission starts at the mart corner and only nearby grounded cars can enter',()=>{
  const m=new DestructionMission(null);assert.ok(DESTRUCTION_SITE.start.x>0&&DESTRUCTION_SITE.start.z<0);assert.equal(m.canEnter(position),true);assert.equal(m.canEnter({...position,x:position.x+11}),false);assert.equal(m.canEnter({...position,y:position.y+8}),false);
  m.start();assert.equal(m.canEnter(position),false);assert.equal(m.controlsLocked,true);
});
test('staging fades before alignment and countdown cannot award points',()=>{
  const m=new DestructionMission(null);m.start();assert.equal(m.recordSmash(1,'crate',90,1).awarded,0);assert.equal(m.update(.45,position).align,true);assert.equal(m.fadeOpacity,1);
  m.update(.9,position);assert.equal(m.phase,'countdown');assert.equal(m.recordSmash(2,'crate',90,1).awarded,0);assert.equal(m.score,0);m.update(3,position);assert.equal(m.remaining,60);assert.equal(m.score,0);assert.equal(m.controlsLocked,false);
});
test('only unique props earn mission points and dense natural props cannot build or sustain combos',()=>{
  const m=new DestructionMission(null);start(m);for(let id=0;id<20;id++)m.recordSmash(id,'treeRound',180,1);
  assert.equal(m.score,20*18);assert.equal(m.combo,0);assert.equal(m.recordSmash(21,'crate',90,1).awarded,90);assert.equal(m.combo,1);
  assert.equal(m.recordSmash(21,'crate',90,1).awarded,0);assert.equal(m.destroyed,21);m.update(3,position);assert.equal(m.recordSmash(22,'rock',60,1).awarded,8);m.update(.9,position);assert.equal(m.combo,0,'a rock kept the combo alive');assert.equal(m.recordSmash(23,'bench',120,1).awarded,120);
  assert.equal(balancedPropPoints('rock',60),8);assert.equal(balancedPropPoints('treePine',100),18);assert.equal(balancedPropPoints('barrel',150),150);
});
test('the one minute deadline freezes the result and rejects late explosions or impacts',()=>{
  const m=new DestructionMission(null);start(m);m.update(30,position);assert.equal(m.phase,'running');assert.equal(m.remaining,30);m.update(29.999,position);m.recordSmash(1,'crate',90,1);assert.equal(m.update(.001,position).finished,true);const final=m.result!.score;
  assert.equal(m.phase,'returning');assert.equal(m.recordSmash(2,'barrel',150,1).awarded,0);assert.equal(m.score,final);assert.equal(m.update(.45,position).align,true);m.update(.9,position);assert.equal(m.phase,'finished');assert.equal(m.recordSmash(3,'crate',90,1).awarded,0);
});
test('pause freezes the mission timer and every retry starts with zero points and fresh props',()=>{
  const m=new DestructionMission(null);start(m);m.recordSmash(7,'crate',90,1);m.update(6,position);m.update(80,position,true);assert.equal(m.remaining,54);m.cancel();assert.equal(m.phase,'idle');assert.equal(m.score,0);start(m);assert.equal(m.recordSmash(7,'crate',90,1).awarded,90);assert.equal(m.remaining,60);
});
test('named scores rank high to low, save once and use separate storage from time attack',()=>{
  const values=new Map<string,string>(),storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)};const m=new DestructionMission(storage);
  start(m);m.recordSmash(1,'crate',90,1);finish(m);assert.equal(values.size,0);assert.equal(m.saveResult(' \n '),false);assert.equal(m.saveResult('  인제 RC  '),true);assert.equal(m.saveResult('duplicate'),false);
  start(m);m.recordSmash(1,'barrel',150,1);m.recordSmash(2,'crate',90,1);finish(m);assert.equal(m.result!.rank,1);m.saveResult('FAST');const reloaded=new DestructionMission(storage);assert.equal(reloaded.records.length,2);assert.equal(reloaded.records[0].score,330);assert.equal(reloaded.records[0].name,'FAST');assert.equal(reloaded.records[1].name,'인제 RC');assert.deepEqual([...values.keys()],[DESTRUCTION_STORAGE_KEY]);
});
test('zero scores, corrupt storage and disabled local storage do not trap the player in a mission',()=>{
  const m=new DestructionMission({getItem:()=>'{bad',setItem:()=>{throw Error('disabled');}});assert.equal(m.records.length,0);start(m);finish(m);assert.equal(m.saveResult('RC'),true);assert.equal(m.records[0].score,0);assert.equal(m.phase,'idle');m.update(0,position);assert.equal(m.ready,true);
});
