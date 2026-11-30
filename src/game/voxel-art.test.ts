import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {voxelGeometry,voxelizeObject} from './voxel-art';
import {FixtureBatcher} from './fixture-batching';
import type {DestructibleProp} from './types';

test('voxel solids keep exterior faces only and reuse their baked geometry',()=>{
  const source=new THREE.BoxGeometry(2,1,3),before=Array.from(source.getAttribute('position').array),result=voxelGeometry(source,.25);
  assert.equal(result.getAttribute('position').count,36,'a rectangular solid should merge to six exterior quads');
  assert.equal(voxelGeometry(source,.25),result);assert.deepEqual(Array.from(source.getAttribute('position').array),before);
  result.computeBoundingBox();assert.ok(result.boundingBox!.min.distanceTo(new THREE.Vector3(-1,-.5,-1.5))<1e-6);
  assert.ok(result.boundingBox!.max.distanceTo(new THREE.Vector3(1,.5,1.5))<1e-6);
  assert.ok(Array.from(result.getAttribute('uv').array).every(Number.isFinite));
});

test('curved objects become axis-aligned cells while holes remain open',()=>{
  const result=voxelGeometry(new THREE.TorusGeometry(1,.28,12,24),.14),normal=result.getAttribute('normal');
  assert.ok(result.userData.voxel);
  for(let i=0;i<normal.count;i++)assert.equal(Math.abs(normal.getX(i))+Math.abs(normal.getY(i))+Math.abs(normal.getZ(i)),1);
  const mesh=new THREE.Mesh(result,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));mesh.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,0,3),new THREE.Vector3(0,0,-1));assert.equal(ray.intersectObject(mesh).length,0,'the ring hole was filled');
  ray.ray.origin.x=1;assert.ok(ray.intersectObject(mesh).length>0,'the ring itself disappeared');
});

test('outer cells preserve layered surfaces instead of expanding into their neighbours',()=>{
  const source=new THREE.BoxGeometry(1.91,.137,3.713),result=voxelGeometry(source,.28);
  source.computeBoundingBox();result.computeBoundingBox();
  assert.ok(result.boundingBox!.min.distanceTo(source.boundingBox!.min)<1e-6);
  assert.ok(result.boundingBox!.max.distanceTo(source.boundingBox!.max)<1e-6);
});

test('thin tapered lamp posts keep their upper section after voxel conversion',()=>{
  const geometry=voxelGeometry(new THREE.CylinderGeometry(.085,.14,3.65,10),.22);geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox!.max.y>1.75,'the narrow upper pole disappeared');
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));mesh.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(1,1.5,0),new THREE.Vector3(-1,0,0));assert.ok(ray.intersectObject(mesh).length>0);
});

test('natural foliage, water and readable flat signs stay outside the voxel bake',()=>{
  const root=new THREE.Group(),natural=new THREE.Mesh(new THREE.SphereGeometry(1),new THREE.MeshStandardMaterial());natural.userData.natural=true;
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(2,1),new THREE.MeshStandardMaterial()),water=new THREE.Mesh(new THREE.BoxGeometry(2,.1,2),new THREE.MeshStandardMaterial({transparent:true,opacity:.6}));root.add(natural,sign,water);
  const before=[natural.geometry,sign.geometry,water.geometry];voxelizeObject(root);
  assert.deepEqual([natural.geometry,sign.geometry,water.geometry],before);
});

test('instanced fixtures hide on destruction and restore their original positions on respawn',()=>{
  const scene=new THREE.Scene(),geometry=new THREE.BoxGeometry(1,1,1),material=new THREE.MeshStandardMaterial(),props:DestructibleProp[]=[];
  for(let i=0;i<4;i++){const group=new THREE.Group();group.userData.dynamicAsset=true;group.position.x=i*2;group.add(new THREE.Mesh(geometry,material));scene.add(group);props.push({mesh:group,smashed:false} as DestructibleProp);}
  const batcher=new FixtureBatcher(scene,props),batch=scene.children.find(object=>object instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  assert.ok(batch);assert.equal(batch.count,4);
  props[1].smashed=true;props[1].mesh.visible=false;batcher.update();const matrix=new THREE.Matrix4();batch.getMatrixAt(1,matrix);assert.equal(matrix.elements[0],0);
  props[1].smashed=false;props[1].mesh.visible=true;batcher.update();batch.getMatrixAt(1,matrix);assert.equal(matrix.elements[0],1);assert.equal(matrix.elements[12],2);
});
