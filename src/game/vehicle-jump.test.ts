import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {VehicleJump} from './vehicle-jump';

test('jump adds an upward impulse without changing driving momentum or allowing air jumps',()=>{
  const body=new CANNON.Body({mass:820,shape:new CANNON.Box(new CANNON.Vec3(.6,.25,1.2))});
  body.velocity.set(4,0,12);const jump=new VehicleJump(body);
  jump.request();assert.equal(jump.update(1/60,true,1),true);
  assert.equal(body.velocity.y,7.6);assert.equal(body.velocity.x,4);assert.equal(body.velocity.z,12);
  jump.request();assert.equal(jump.update(.1,false,1),false);
  body.velocity.y=-3;
  assert.equal(jump.update(1,true,1),false,'an airborne request was buffered until landing');
  assert.equal(body.velocity.y,-3);
  jump.request();assert.equal(jump.update(1/60,true,1),true);assert.equal(body.velocity.y,7.6);
});

test('holding a jump never auto-repeats and upside-down or stale requests cannot launch the car',()=>{
  const body=new CANNON.Body({mass:820,shape:new CANNON.Box(new CANNON.Vec3(.6,.25,1.2))}),jump=new VehicleJump(body);
  jump.request();assert.equal(jump.update(1/60,true,-1),false);
  assert.equal(jump.update(1,true,1),false);
  jump.request();jump.reset();assert.equal(jump.update(1,true,1),false);
  jump.request();assert.equal(jump.update(1/60,true,1),true);
  for(let i=0;i<180;i++)assert.equal(jump.update(1/60,true,1),false);
});
