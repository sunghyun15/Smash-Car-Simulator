import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {impactMotion,propContactSpeed,propImpactMass,impactVehicleRetention,buildingImpactMass,trafficImpactMass} from './impact-response';
import {ParticleSystem} from './particles';
import {getPropSmashMinSpeedKmh} from './rules';

test('fast glancing contacts can break furniture while nudges and separating contacts cannot',()=>{
  const glancing=propContactSpeed(2,14);
  assert.ok(2*3.6<getPropSmashMinSpeedKmh('bench'));
  assert.ok(glancing*3.6>getPropSmashMinSpeedKmh('bench'));
  assert.ok(glancing<14,'glancing impacts should have less force than a direct hit');
  assert.equal(propContactSpeed(14,14),14);
  assert.ok(propContactSpeed(1,2)*3.6<getPropSmashMinSpeedKmh('crate'));
  assert.equal(propContactSpeed(0,40),0);assert.equal(propContactSpeed(-2,40),0);
  assert.equal(propContactSpeed(NaN,40),0);assert.equal(propContactSpeed(2,Infinity),0);
});

test('a real shallow-angle Cannon contact qualifies even when its normal speed is below the smash threshold',()=>{
  const world=new CANNON.World(),car=new CANNON.Body({mass:200,shape:new CANNON.Box(new CANNON.Vec3(.6,.3,1))}),bench=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(.6,.5,5))});
  car.position.set(-1.3,0,-2);car.velocity.set(2,0,14);car.linearDamping=0;world.addBody(car);world.addBody(bench);
  const contacts:{normal:number;impact:number}[]=[];
  car.addEventListener('collide',(event:{contact:CANNON.ContactEquation})=>{const normal=event.contact.getImpactVelocityAlongNormal();contacts.push({normal,impact:propContactSpeed(normal,Math.hypot(car.velocity.x,car.velocity.z))});});
  for(let i=0;i<12&&!contacts.length;i++)world.step(1/120);
  assert.ok(contacts.length);assert.ok(contacts.some(c=>c.normal>0&&c.normal*3.6<getPropSmashMinSpeedKmh('bench')&&c.impact*3.6>=getPropSmashMinSpeedKmh('bench')));
});

test('a nudge stays on the ground and stronger impacts move light props farther than heavy props',()=>{
  const cone=propImpactMass('cone'),bench=propImpactMass('bench');
  assert.ok(cone<bench&&bench<propImpactMass('billboard'));
  assert.equal(impactMotion(0,cone).horizontal,0);assert.equal(impactMotion(2,cone).upward,0);
  const slow=impactMotion(4,cone),fast=impactMotion(22,cone),heavy=impactMotion(22,bench);
  assert.ok(slow.horizontal<fast.horizontal);assert.ok(heavy.horizontal<fast.horizontal*.6);assert.ok(heavy.upward<fast.upward);
  assert.ok(impactVehicleRetention(22,bench)>.9,'street furniture stops the player too abruptly');
  assert.ok(impactVehicleRetention(22,bench)<impactVehicleRetention(22,cone));
  assert.ok(trafficImpactMass('motorcycle')<trafficImpactMass('cargoTruck'));
});

test('large rocks and building sections have bounded playable weights rather than weightless launches',()=>{
  assert.ok(propImpactMass('rock',[.2,.2,.2])<propImpactMass('rock',[2,1.5,2]));
  const house=buildingImpactMass(9,7,8),tower=buildingImpactMass(20,80,18);
  assert.ok(house<tower&&tower<=680);
  const collapse=impactMotion(35,90,true);assert.ok(collapse.horizontal<7&&collapse.upward<1.7);
  assert.ok(impactVehicleRetention(25,tower)>.8,'a building impact should retain driving momentum');
});

test('the rendered debris pool uses collision speed and individual piece mass without an artificial launch floor',()=>{
  const particles=new ParticleSystem(),geometry=new THREE.BoxGeometry(.4,.4,.4),material=new THREE.MeshStandardMaterial(),random=Math.random;
  Math.random=()=>.5;
  try{
    const part={geometry,material,localPos:[0,0,0] as [number,number,number],localRot:[0,0,0] as [number,number,number],localScale:[1,1,1] as [number,number,number]};
    particles.spawnFracturePieces(0,5,0,new THREE.Quaternion(),[{...part,mass:3}],1,0,2);
    particles.spawnFracturePieces(0,5,0,new THREE.Quaternion(),[{...part,mass:3}],1,0,22);
    particles.spawnFracturePieces(0,5,0,new THREE.Quaternion(),[{...part,mass:85}],1,0,22,{structure:true});
    particles.update(.1);
    const [nudge,fast,wall]=particles.fragmentGroup.children;
    assert.ok(nudge.position.y<5,'a slow touch launched the debris upward');
    assert.ok(nudge.position.x<.3&&fast.position.x>1.5);
    assert.ok(wall.position.x<fast.position.x*.4&&wall.position.y<fast.position.y);
  }finally{Math.random=random;particles.dispose();geometry.dispose();material.dispose();}
});
