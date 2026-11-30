import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {impactMotion,propImpactMass,impactVehicleRetention,buildingImpactMass,trafficImpactMass} from './impact-response';
import {ParticleSystem} from './particles';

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
