import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {registerOverheadOccluders,updateOccluderOpacity,isObjectVisible} from './camera-occlusion';
import {computeCeilingCameraClearance} from './rules';
import type {OccluderMeshEntry,SolidColliderBox,DestructibleProp} from './types';

test('freestanding roofs register for camera clearance, fade separately, and stop blocking after destruction',()=>{
  const scene=new THREE.Scene(),group=new THREE.Group(),material=new THREE.MeshStandardMaterial(),roof=new THREE.Mesh(new THREE.BoxGeometry(12,.4,8),material);roof.position.y=3;group.add(roof);scene.add(group);
  const entries:OccluderMeshEntry[]=[],ceilings:SolidColliderBox[]=[],prop={mesh:group} as DestructibleProp;
  registerOverheadOccluders(scene,entries,ceilings,[prop],()=>0);assert.equal(entries.length,1);assert.notEqual(roof.material,material);
  assert.equal(prop.occlusionBoxes?.length,1);assert.equal(computeCeilingCameraClearance(0,.6,0,ceilings,4,9).underCeiling,true);
  for(let i=0;i<45;i++)updateOccluderOpacity(entries[0],true,.6,1/60);assert.ok(entries[0].currentOpacity<.07);
  group.visible=false;assert.equal(isObjectVisible(roof),false);prop.occlusionBoxes![0].disabled=true;
  assert.equal(computeCeilingCameraClearance(0,.6,0,ceilings,4,9).underCeiling,false);
});
test('the surface under the wheels stays opaque and blocking roofs restore cleanly',()=>{
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(6,.3,6),new THREE.MeshStandardMaterial()),entry:OccluderMeshEntry={mesh,material:mesh.material,bounds:{minX:-3,maxX:3,minY:0,maxY:.3,minZ:-3,maxZ:3},isDeck:true,currentOpacity:1,targetOpacity:1};
  for(let i=0;i<45;i++)updateOccluderOpacity(entry,true,.8,1/60);assert.equal(entry.currentOpacity,1);
  entry.bounds.minY=3;entry.bounds.maxY=3.3;for(let i=0;i<45;i++)updateOccluderOpacity(entry,true,.8,1/60);assert.ok(entry.currentOpacity<.07);
  for(let i=0;i<45;i++)updateOccluderOpacity(entry,false,.8,1/60);assert.equal(entry.currentOpacity,1);assert.equal(entry.material.transparent,false);assert.equal(entry.material.depthWrite,true);
});
