import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareGeometricAsset,assetFractureParts,installGeometricCollider } from './geometric-assets';

for(const kind of ['car','shop'] as const)test('generated '+kind+' uses flat colors and separates into closed, correctly placed components',async()=>{
  const buffer=await readFile(new URL('../assets/models/geometric-'+kind+'.glb',import.meta.url));
  const gltf=await new GLTFLoader().parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'');
  const asset=prepareGeometricAsset(gltf.scene,kind);assert.ok(asset.parts.length>=6);assert.ok(asset.geometry.getAttribute('color'));assert.equal(asset.geometry.getAttribute('uv'),undefined);
  const size=kind==='car'?new THREE.Vector3(1.86,1.48,3.92):new THREE.Vector3(7,6.4,6),parts=assetFractureParts(asset,size,size.y/2,.7);
  const centers=new Set(parts.map(part=>part.localPos.map(v=>v.toFixed(3)).join(':')));assert.ok(centers.size>=6,'fragments all originate at the center');
  for(const part of parts){assert.ok(part.geometry.getAttribute('position').count>=12);for(const value of part.geometry.getAttribute('position').array)assert.ok(Number.isFinite(value));}
  if(kind==='car')assert.equal(asset.parts.filter(part=>part.name.startsWith('wheel-')).length,4);
  const body=new CANNON.Body({mass:0});installGeometricCollider(body,asset,size,size.y/2,.7);assert.ok(body.shapes.length>=6);assert.ok(body.aabb.lowerBound.y<0&&body.aabb.upperBound.y>0);
});
