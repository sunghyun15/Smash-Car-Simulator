import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createLakeSurface} from './lake-water';
import {LAKE,lakeEdge} from './park-layout';
import {voxelizeObject} from './voxel-art';

test('the natural lake surface covers its interior with upward faces and stays outside voxel conversion',()=>{
  const water=createLakeSurface(),geometry=water.geometry,normal=geometry.getAttribute('normal');water.updateMatrixWorld(true);
  for(let i=0;i<normal.count;i++)assert.ok(normal.getY(i)>.99);
  const ray=new THREE.Raycaster(new THREE.Vector3(LAKE.x,5,LAKE.z),new THREE.Vector3(0,-1,0));assert.ok(ray.intersectObject(water).length>0);
  const [x,z]=lakeEdge(.7);ray.ray.origin.set(LAKE.x+(x-LAKE.x)*.6,5,LAKE.z+(z-LAKE.z)*.6);assert.ok(ray.intersectObject(water).length>0);
  ray.ray.origin.set(LAKE.x+(x-LAKE.x)*1.2,5,LAKE.z+(z-LAKE.z)*1.2);assert.equal(ray.intersectObject(water).length,0);
  voxelizeObject(water);assert.equal(water.geometry,geometry);assert.equal(water.geometry.userData.voxel,undefined);assert.ok((water.material as THREE.MeshPhysicalMaterial).transparent);
});
