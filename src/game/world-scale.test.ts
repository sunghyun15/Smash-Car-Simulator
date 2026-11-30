import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { scalePhysicsBody,worldBridgeHeightAt,worldGroundHeightAt,worldZoneName } from './world-scale';
import { CITY_SCALE } from './scale-config';
import { bridgeDeckHeightAt,groundHeightAt } from './rules';

test('scaled bridge and lake queries match the physical world coordinates',()=>{
  for(const z of [122,148,172,195,218,249,275])assert.ok(Math.abs(worldBridgeHeightAt(z*CITY_SCALE)-bridgeDeckHeightAt(z)*CITY_SCALE)<1e-8);
  for(const [x,z] of [[184,60],[220,-60],[-450,0]])assert.ok(Math.abs(worldGroundHeightAt(x*CITY_SCALE,z*CITY_SCALE)-groundHeightAt(x,z)*CITY_SCALE)<1e-8);
  assert.match(worldZoneName(220*CITY_SCALE,-60*CITY_SCALE),/문화센터/);
});
test('scaling box and heightfield colliders updates their raycast surfaces',()=>{
  const world=new CANNON.World(),box=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(2,1,3))});box.position.set(10,1,0);scalePhysicsBody(box,CITY_SCALE);world.addBody(box);
  const field=new CANNON.Heightfield([[0,1,2],[0,1,2],[0,1,2]],{elementSize:2}),body=new CANNON.Body({mass:0,shape:field});body.position.set(-2,0,4);body.quaternion.setFromEuler(-Math.PI/2,0,0);scalePhysicsBody(body,CITY_SCALE);world.addBody(body);
  const hit=new CANNON.RaycastResult();world.raycastClosest(new CANNON.Vec3(10*CITY_SCALE,10,0),new CANNON.Vec3(10*CITY_SCALE,-5,0),{},hit);assert.ok(hit.hasHit);assert.ok(Math.abs(hit.hitPointWorld.y-2*CITY_SCALE)<1e-6);
  assert.equal(field.elementSize,2*CITY_SCALE);assert.equal(field.data[0][2],2*CITY_SCALE);
  assert.ok(Math.abs(body.position.z-4*CITY_SCALE)<1e-6);
});
