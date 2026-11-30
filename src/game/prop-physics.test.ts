import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {createPropVisual} from './models';
import {createPropCollisionShape} from './prop-physics';
import {voxelizeObject} from './voxel-art';

test('the bowling ball stays round through the scene voxel pass',()=>{
  const visual=createPropVisual('bowlingBall'),ball=visual.group.children.find(o=>o instanceof THREE.Mesh&&o.geometry instanceof THREE.SphereGeometry) as THREE.Mesh;
  assert.ok(ball);const geometry=ball.geometry;voxelizeObject(visual.group);
  assert.equal(ball.geometry,geometry);assert.equal(ball.geometry.userData.voxel,undefined);
});

test('a bowling ball rolls across the ground without rocking on box corners',()=>{
  const world=new CANNON.World({gravity:new CANNON.Vec3(0,-19,0)}),radius=.85;
  const floor=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(30,.5,30))});floor.position.y=-.5;world.addBody(floor);
  const ball=new CANNON.Body({mass:12,shape:createPropCollisionShape('bowlingBall',[radius,radius,radius]),linearDamping:.055,angularDamping:.045});
  ball.position.set(0,radius,0);ball.velocity.z=7;ball.angularVelocity.x=7/radius;world.addBody(ball);
  let heightVariation=0;
  for(let i=0;i<240;i++){world.step(1/120);heightVariation=Math.max(heightVariation,Math.abs(ball.position.y-radius));}
  assert.ok(ball.shapes[0] instanceof CANNON.Sphere);assert.ok(ball.position.z>10);assert.ok(ball.angularVelocity.x>2);assert.ok(heightVariation<.025);
});
