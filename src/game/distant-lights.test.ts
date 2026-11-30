import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {DistantLights} from './distant-lights';

test('small light footprints follow fixtures and disappear with collapsed or removed owners',()=>{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(52,2,.1,400),building=new THREE.Group();scene.add(building);camera.position.z=90;
  const material=new THREE.MeshStandardMaterial({emissive:0xffd68d,emissiveIntensity:2.8}),lamp=new THREE.Mesh(new THREE.SphereGeometry(.12),material);lamp.position.set(3,2,0);building.add(lamp);
  const glows=new DistantLights(scene,camera);glows.update(0,540);
  const strength=glows.points.geometry.getAttribute('aStrength');assert.equal(glows.points.geometry.drawRange.count,1);assert.ok(strength.getX(0)>0);assert.ok(material.userData.stableLightDiameter>0);
  building.visible=false;glows.update(1/60,540);assert.equal(strength.getX(0),0);
  building.visible=true;glows.update(1/60,540);assert.ok(strength.getX(0)>0);
  building.removeFromParent();glows.update(1/60,540);assert.equal(strength.getX(0),0,'a removed vehicle or building leaves a ghost light');glows.dispose();
});

test('readable displays and window textures do not become oversized point sources',()=>{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  for(const flag of ['displayLight','windowLight']){const material=new THREE.MeshStandardMaterial({emissive:0xffffff});material.userData[flag]=true;scene.add(new THREE.Mesh(new THREE.BoxGeometry(.3,.3,.1),material));}
  const glows=new DistantLights(scene,camera);glows.update(0,540);assert.equal(glows.points.geometry.drawRange.count,0);glows.dispose();
});
