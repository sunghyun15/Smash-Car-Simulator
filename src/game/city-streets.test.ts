import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildStreetNetwork,ROAD_HEIGHT,SIDEWALK_HEIGHT,footwayHeight,footwaySurfaceHeightAt} from './city-streets';
import {localStreetClearance} from './city-plan';

test('asphalt and sidewalk faces point upward and remain visible from the driving camera',()=>{
  const scene=new THREE.Scene(),asphalt=new THREE.MeshStandardMaterial(),paving=new THREE.MeshStandardMaterial();
  buildStreetNetwork(scene,asphalt,paving,()=>0);
  let roads=0,walkways=0;
  for(const object of scene.children){
    if(!(object instanceof THREE.Mesh)||(object.material!==asphalt&&object.material!==paving))continue;
    if(object.material===asphalt)roads++;else walkways++;
    const normals=object.geometry.getAttribute('normal'),indices=object.geometry.index;
    assert.ok(indices&&indices.count>0,'roadway has no visible surface');
    for(const index of new Set(Array.from(indices.array)))assert.ok(normals.getY(index)>(object.material===asphalt?.99:.9),'road or sidewalk is back-facing');
  }
  assert.ok(roads>=10&&walkways>=20);
});


test('sidewalks have a real raised edge while entrances stay low enough to drive across',()=>{
  assert.ok(SIDEWALK_HEIGHT-ROAD_HEIGHT>.3);
  assert.ok(footwayHeight(64,-10.5,'central')<ROAD_HEIGHT+.04,'mart driveway has a raised barrier');
  assert.ok(footwayHeight(-92,10.5,'central')<ROAD_HEIGHT+.04,'construction entry has a raised barrier');
  const scene=new THREE.Scene(),surfaces:number[][]=[];
  buildStreetNetwork(scene,new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial(),()=>0,patch=>surfaces.push(...patch.strips.flat()));
  assert.ok(surfaces.length>100);assert.ok(surfaces.some(point=>Math.abs(point[1]-SIDEWALK_HEIGHT)<.001),'raised sidewalks have no matching collision surface');
  assert.ok(surfaces.some(point=>point[1]===0),'kerb collision never slopes down to the road');
});

test('street furniture placement uses the raised footway while road and driveway surfaces stay low',()=>{
  assert.equal(footwaySurfaceHeightAt(30,10.5),SIDEWALK_HEIGHT);
  assert.equal(footwaySurfaceHeightAt(30,0),0);
  assert.ok(footwaySurfaceHeightAt(64,-10.5)<ROAD_HEIGHT+.04);
});

test('shared sidewalk vertices never accumulate lifts into spikes',()=>{
  const scene=new THREE.Scene();buildStreetNetwork(scene,new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial(),()=>0);
  for(const object of scene.children){
    if(!(object instanceof THREE.Mesh)||object.name!=='Footway')continue;
    const positions=object.geometry.getAttribute('position');
    for(let i=0;i<positions.count;i++)assert.ok(positions.getY(i)<=SIDEWALK_HEIGHT+.01401,'a sidewalk or bevel vertex rose above its profile');
  }
});

test('intersection paving is clipped to the neighbouring road instead of leaving triangle tips',()=>{
  const scene=new THREE.Scene();buildStreetNetwork(scene,new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial(),()=>0);
  for(const object of scene.children){
    if(!(object instanceof THREE.Mesh)||object.name!=='Footway')continue;
    const positions=object.geometry.getAttribute('position');
    for(const index of new Set(Array.from(object.geometry.index!.array)))assert.ok(localStreetClearance(positions.getX(index),positions.getZ(index),object.userData.streetId)>=.0999,'pavement projects into an adjoining road');
  }
});
