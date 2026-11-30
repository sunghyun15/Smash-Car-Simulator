import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {NitroLights} from './nitro-lights';
import {VEHICLE_SPECS} from './rules';

test('nitro can start with a single trail sample and keep rendering through release',()=>{
  const effect=new NitroLights(),camera=new THREE.PerspectiveCamera(),car=new THREE.Group();
  camera.position.set(0,5,-12);camera.updateMatrixWorld(true);
  for(let i=0;i<100;i++){
    car.position.z+=.4;
    assert.doesNotThrow(()=>effect.update(1/60,camera,car,VEHICLE_SPECS.hatch,i<35));
    effect.group.traverse(object=>{if(object instanceof THREE.Mesh){
      const p=object.geometry.getAttribute('position');assert.ok(Array.from(p.array).every(Number.isFinite));
    }});
  }
  effect.dispose();
});

test('restarting and reactivating nitro do not access discarded trail points',()=>{
  const effect=new NitroLights(),camera=new THREE.PerspectiveCamera(),car=new THREE.Group();
  camera.position.set(0,5,-12);camera.updateMatrixWorld(true);
  for(let i=0;i<240;i++){car.position.z+=1;effect.update(1/120,camera,car,VEHICLE_SPECS.hatch,true);}
  effect.clear();car.position.set(100,0,100);
  assert.doesNotThrow(()=>effect.update(1/60,camera,car,VEHICLE_SPECS.hatch,false));
  assert.doesNotThrow(()=>effect.update(1/60,camera,car,VEHICLE_SPECS.hatch,true));
  effect.dispose();
});
