import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {applyBlastImpulse,blastVelocity,BLAST_RADIUS,ExplosionSystem} from './explosions';
import {getPropSmashMinSpeedKmh} from './rules';
import type {DestructibleProp} from './types';
import {ExplosionLights} from './explosion-lights';

test('explosions launch the player away and upward with distance falloff',()=>{
  const origin={x:0,y:0,z:0},near=new CANNON.Body({mass:800}),far=new CANNON.Body({mass:800});near.position.set(1,0,0);far.position.set(7,0,0);near.sleep();
  assert.ok(applyBlastImpulse(near,origin));assert.ok(applyBlastImpulse(far,origin));
  assert.ok(near.velocity.x>far.velocity.x&&far.velocity.x>0);assert.ok(near.velocity.y>5);assert.equal(near.sleepState,CANNON.Body.AWAKE);
  assert.equal(blastVelocity(origin,{x:BLAST_RADIUS,y:0,z:0}),null);
});
test('chain explosions cap lift; billboards break at a deliberate impact speed',()=>{
  const body=new CANNON.Body({mass:800});body.position.x=1;
  for(let i=0;i<12;i++)applyBlastImpulse(body,{x:0,y:0,z:0});assert.ok(body.velocity.y<=14);
  const display=new CANNON.Body({mass:0});assert.equal(applyBlastImpulse(display,{x:0,y:0,z:0}),false);
  assert.equal(getPropSmashMinSpeedKmh('billboard'),32);
});

test('pump chains are queued within a frame budget and cannot destroy protected displays',()=>{
  const player=new CANNON.Body({mass:800});player.position.set(1,1,0);
  const props=[{kind:'barrel',x:0,explosive:true},{kind:'fuelPump',x:4,explosive:true},{kind:'billboard',x:2,protected:true}].map(spec=>{const body=new CANNON.Body({mass:0});body.position.x=spec.x;return {kind:spec.kind,body,isExplosive:spec.explosive,indestructible:spec.protected,smashed:false} as DestructibleProp;});
  let system:ExplosionSystem;const destroyed:string[]=[];
  system=new ExplosionSystem(()=>player,props,[],prop=>{prop.smashed=true;destroyed.push(prop.kind);if(prop.isExplosive)system.emit(prop);});
  props[0].smashed=true;system.emit(props[0]);system.update(1);assert.equal(system.pendingCount,1);assert.deepEqual(destroyed,['fuelPump']);
  system.update(1);assert.equal(system.pendingCount,0);assert.equal(props[2].smashed,false);assert.ok(player.velocity.y>0&&player.velocity.y<=14);
});

test('queued detonations flash nearby scenery and fade without growing the light count',()=>{
  const lights=new ExplosionLights(),player=new CANNON.Body({mass:800}),body=new CANNON.Body({mass:0});body.position.set(3,1,4);
  const prop={body,smashed:true,kind:'barrel'} as DestructibleProp;
  const system=new ExplosionSystem(()=>player,[],[],()=>{},origin=>lights.emit(origin));
  system.emit(prop);assert.ok(lights.group.children.every(light=>(light as import('three').PointLight).intensity===0));
  system.update();const flash=lights.group.children.find(light=>(light as import('three').PointLight).intensity>0) as import('three').PointLight;
  assert.equal(flash.position.x,3);assert.equal(flash.position.z,4);assert.equal(flash.castShadow,false);
  const peak=flash.intensity;body.position.x=100;assert.equal(flash.position.x,3,'flash followed the shattered prop');
  lights.update(.15);assert.ok(flash.intensity>0&&flash.intensity<peak);
  lights.update(.4);assert.equal(flash.intensity,0);
  for(let i=0;i<12;i++)lights.emit({x:i,y:0,z:0});assert.equal(lights.group.children.length,2);
  lights.clear();assert.ok(lights.group.children.every(light=>(light as import('three').PointLight).intensity===0));lights.dispose();
});
