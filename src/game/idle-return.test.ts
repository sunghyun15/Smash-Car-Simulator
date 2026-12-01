import test from 'node:test';
import assert from 'node:assert/strict';
import {IdleReturnTimer} from './idle-return';

test('inactivity shows ten seconds at 30 s, then returns to title once at 40 s',()=>{
  const timer=new IdleReturnTimer(5000);
  assert.deepEqual(timer.tick(34_999),{countdown:null,returnToTitle:false});
  assert.deepEqual(timer.tick(35_000),{countdown:10,returnToTitle:false});
  assert.equal(timer.tick(35_999).countdown,10);assert.equal(timer.tick(36_000).countdown,9);
  assert.equal(timer.tick(44_999).countdown,1);assert.equal(timer.tick(45_000).returnToTitle,true);
  assert.equal(timer.tick(60_000).returnToTitle,false);
});

test('activity cancels an existing warning and grants another full 30 + 10 seconds',()=>{
  const timer=new IdleReturnTimer(0);assert.equal(timer.tick(34_000).countdown,6);
  timer.activity(34_100);assert.equal(timer.tick(34_100).countdown,null);
  assert.equal(timer.tick(64_099).countdown,null);assert.equal(timer.tick(64_100).countdown,10);
  assert.equal(timer.tick(74_099).countdown,1);assert.equal(timer.tick(74_100).returnToTitle,true);
});

test('holding throttle or multiple controls never times out, including without key repeat',()=>{
  const timer=new IdleReturnTimer(0);timer.press('ArrowUp',100);timer.press('ControlLeft',200);
  assert.deepEqual(timer.tick(180_000),{countdown:null,returnToTitle:false});
  timer.release('ControlLeft',180_001);assert.equal(timer.tick(240_000).returnToTitle,false);
  timer.release('ArrowUp',240_001);assert.equal(timer.tick(270_000).countdown,null);
  assert.equal(timer.tick(270_001).countdown,10);assert.equal(timer.tick(280_001).returnToTitle,true);
});

test('focus loss releases held controls and background suspension still honours the deadline',()=>{
  const timer=new IdleReturnTimer(0);timer.press('ArrowUp',1);timer.releaseAll(90_000);
  assert.equal(timer.tick(119_999).countdown,null);assert.equal(timer.tick(120_000).countdown,10);
  timer.releaseAll(123_000);assert.equal(timer.tick(130_000).returnToTitle,true,'focus loss without input extended the deadline');
  const suspended=new IdleReturnTimer(0);assert.equal(suspended.tick(180_000).returnToTitle,true);
});

test('pointer holds and newly started sessions have independent inactivity clocks',()=>{
  const oldSession=new IdleReturnTimer(0);oldSession.press('pointer:1',50);assert.equal(oldSession.tick(60_000).countdown,null);
  oldSession.release('pointer:1',60_001);assert.equal(oldSession.tick(100_001).returnToTitle,true);
  const nextSession=new IdleReturnTimer(100_002);assert.equal(nextSession.tick(130_001).countdown,null);assert.equal(nextSession.tick(130_002).countdown,10);
});
