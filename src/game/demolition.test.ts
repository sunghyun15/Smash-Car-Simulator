import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {BuildingDemolition,buildingFragments} from './demolition';
import {computeCeilingCameraClearance,resolveSolidBuildingOverlap} from './rules';
import {batchStaticScenery} from './static-batching';
import {isObjectVisible} from './camera-occlusion';
import type {DemolitionBuilding} from './types';
import {voxelizeObject} from './voxel-art';

test('normal play protects buildings; demolition removes every collision layer and restarting restores them',()=>{
  const world=new CANNON.World(),root=new THREE.Group();root.add(new THREE.Mesh(new THREE.BoxGeometry(6,40,10),new THREE.MeshStandardMaterial()));
  const wall={minX:-3,maxX:3,minY:0,maxY:40,minZ:-5,maxZ:5},roof={minX:-3,maxX:3,minY:4,maxY:4.3,minZ:-5,maxZ:5};
  const solid=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(3,20,5))}),floor=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(3,.2,5))}),bridge=new CANNON.Body({mass:0});world.addBody(solid);world.addBody(floor);world.addBody(bridge);
  const building:DemolitionBuilding={id:'tower',root,bounds:{...wall},walls:[wall],blockers:[wall,roof],bodies:[solid,floor],mapRect:{x:0,z:0,w:6,d:10,kind:'building'},destroyed:false};
  const player=new CANNON.Body({mass:800});player.position.set(0,.7,-6);player.velocity.z=20;let collapses=0;
  const mode=new BuildingDemolition(world,[building],()=>collapses++);
  assert.equal(mode.impact(player,.7,.1),false);assert.equal(root.visible,true);assert.ok(world.bodies.includes(solid));
  mode.enabled=true;player.velocity.z=4;assert.equal(mode.impact(player,.7,.1),false);
  player.velocity.z=20;assert.equal(mode.impact(player,.7,.1),true);assert.equal(root.visible,false);assert.equal(building.mapRect!.disabled,true);
  assert.ok(!world.bodies.includes(solid)&&!world.bodies.includes(floor)&&world.bodies.includes(bridge));
  assert.equal(resolveSolidBuildingOverlap(0,.7,0,.7,.3,[wall]),null,'an invisible wall remains');
  assert.equal(computeCeilingCameraClearance(0,.7,0,[roof],4,9).underCeiling,false,'an invisible ceiling remains');
  assert.equal(mode.impact(player,.7,.1),false);assert.equal(collapses,1);assert.ok(buildingFragments(building).length<=54);
  mode.reset();assert.equal(mode.enabled,false);assert.equal(root.visible,true);assert.equal(building.mapRect!.disabled,false);assert.equal(world.bodies.length,3);assert.ok(resolveSolidBuildingOverlap(0,.7,0,.7,.3,[wall]));
  assert.equal(mode.impact(player,.7,.1),false,'restart kept demolition enabled');mode.reset();assert.equal(world.bodies.length,3,'reset duplicated static colliders');
});

test('driving through an open parking entrance does not destroy the structure',()=>{
  const world=new CANNON.World(),bounds={minX:-10,maxX:10,minY:0,maxY:15,minZ:-10,maxZ:10},left={...bounds,maxX:-9},right={...bounds,minX:9};
  const building:DemolitionBuilding={id:'parking',root:new THREE.Group(),bounds,walls:[left,right],blockers:[left,right],bodies:[],destroyed:false};
  const mode=new BuildingDemolition(world,[building],()=>{});mode.enabled=true;
  const car=new CANNON.Body({mass:800});car.position.set(0,.7,-12);car.velocity.z=20;
  assert.equal(mode.impact(car,.7,.3),false);car.position.set(8,.7,0);car.velocity.set(20,0,0);assert.equal(mode.impact(car,.7,.1),true);
});

test('the front bumper triggers demolition before a solid wall can stop the chassis',()=>{
  const world=new CANNON.World(),wall={minX:-4,maxX:4,minY:0,maxY:20,minZ:-5,maxZ:5};
  const building:DemolitionBuilding={id:'bumper-test',root:new THREE.Group(),bounds:wall,walls:[wall],blockers:[wall],bodies:[],destroyed:false};
  const mode=new BuildingDemolition(world,[building],()=>{});mode.enabled=true;
  const car=new CANNON.Body({mass:800,shape:new CANNON.Box(new CANNON.Vec3(.65,.25,1.5))});car.position.set(0,.7,-6.5);car.velocity.z=15;
  assert.equal(mode.impact(car,.65,1/120,1.5),true,'checking only the chassis center misses a bumper impact');
});

test('static batches remain inside their own building so a collapse never leaves floating trim',()=>{
  const scene=new THREE.Scene(),material=new THREE.MeshStandardMaterial(),roots=[new THREE.Group(),new THREE.Group()];
  for(const [i,root] of roots.entries()){root.position.x=i*20+10;root.userData.demolitionRoot=true;for(let j=0;j<4;j++){const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),material);mesh.position.set(j,1,2);root.add(mesh);}scene.add(root);}
  scene.updateMatrixWorld(true);const before=roots.map(root=>new THREE.Box3().setFromObject(root));batchStaticScenery(scene,new Set(),new Set());scene.updateMatrixWorld(true);
  for(const [i,root] of roots.entries()){assert.equal(root.children.length,1);assert.ok(before[i].min.distanceTo(new THREE.Box3().setFromObject(root).min)<1e-6);}
  roots[0].visible=false;assert.equal(isObjectVisible(roots[0].children[0]),false);assert.equal(isObjectVisible(roots[1].children[0]),true);
});

test('demolition cuts exterior sheets with original UVs and sloped house roof fragments instead of filling the volume with cubes',()=>{
  const root=new THREE.Group();root.position.set(10,0,4);root.rotation.y=.65;root.scale.setScalar(.7);
  const wall=new THREE.MeshStandardMaterial({color:0xd8cbb2}),roof=new THREE.MeshStandardMaterial({color:0xa16c56});roof.userData.fractureRole='roof';
  const hull=new THREE.Mesh(new THREE.BoxGeometry(8,7,10),wall);hull.position.y=3.5;hull.userData.cameraOccluder=true;root.add(hull);
  for(const side of [-1,1]){const mesh=new THREE.Mesh(new THREE.BoxGeometry(4.9,.2,11),roof);mesh.position.set(side*2.1,8.1,0);mesh.rotation.z=-side*.43;mesh.userData.cameraOccluder=true;root.add(mesh);}
  root.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(root);voxelizeObject(root);
  root.traverse(object=>{if(object instanceof THREE.Mesh){(object.material as THREE.Material).opacity=.12;(object.material as THREE.Material).transparent=true;}});
  const building:DemolitionBuilding={id:'roof',root,bounds:{minX:bounds.min.x,maxX:bounds.max.x,minY:bounds.min.y,maxY:bounds.max.y,minZ:bounds.min.z,maxZ:bounds.max.z},walls:[],blockers:[],bodies:[],destroyed:false};
  const parts=buildingFragments(building);assert.ok(parts.length>10&&parts.length<=54);assert.equal(buildingFragments(building),parts);
  const roofParts=parts.filter(part=>part.geometry.userData.fractureRole==='roof');assert.ok(roofParts.length>=2);
  for(const part of parts){
    const p=part.geometry.getAttribute('position'),normal=new THREE.Vector3().fromBufferAttribute(part.geometry.getAttribute('normal'),0);
    let min=Infinity,max=-Infinity;for(let i=0;i<p.count;i++){const dot=new THREE.Vector3().fromBufferAttribute(p,i).dot(normal);min=Math.min(min,dot);max=Math.max(max,dot);}
    assert.ok(max-min<.04,'a fragment is a solid volume rather than a surface');assert.equal(part.material.side,THREE.DoubleSide);assert.equal(part.material.opacity,1,'debris inherited the intact roof camera fade');
    assert.ok(part.geometry.getAttribute('uv')&&part.geometry.getAttribute('aVoxelCoord'));assert.ok(part.mass!>=12);
  }
  assert.ok(roofParts.some(part=>{const normal=part.geometry.getAttribute('normal');return normal.getY(0)>.5&&normal.getY(0)<.99;}),'roof slopes were lost in the voxel conversion');
});
