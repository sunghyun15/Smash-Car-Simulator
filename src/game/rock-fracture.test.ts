import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {rockFragments} from './rock-fracture';
import {voxelizeObject} from './voxel-art';

test('natural stones separate into eight reusable closed chunks in their original rotated positions',()=>{
  const geometry=new THREE.DodecahedronGeometry(1,0),material=new THREE.MeshStandardMaterial(),wrapper=new THREE.Group(),rock=new THREE.Mesh(geometry,material);
  wrapper.userData.natural=true;wrapper.position.set(5,2,7);rock.rotation.set(.3,1,.2);rock.scale.set(2,.8,1.3);wrapper.add(rock);wrapper.updateMatrixWorld(true);const before=new THREE.Box3().setFromObject(wrapper);
  voxelizeObject(wrapper);assert.equal(rock.geometry,geometry);
  const parts=rockFragments(rock,wrapper);assert.equal(parts.length,8);const reconstructed=new THREE.Group();reconstructed.position.copy(wrapper.position);
  for(const part of parts){const mesh=new THREE.Mesh(part.geometry,material);mesh.position.fromArray(part.localPos);mesh.rotation.fromArray([...part.localRot,'XYZ']);mesh.scale.fromArray(part.localScale);reconstructed.add(mesh);assert.ok(part.geometry.getAttribute('position').count>=12);}
  reconstructed.updateMatrixWorld(true);const after=new THREE.Box3().setFromObject(reconstructed);assert.ok(before.min.distanceTo(after.min)<1e-6&&before.max.distanceTo(after.max)<1e-6,'stone pieces start outside the stone');
  assert.deepEqual(rockFragments(rock,wrapper).map(part=>part.geometry),parts.map(part=>part.geometry));
});
