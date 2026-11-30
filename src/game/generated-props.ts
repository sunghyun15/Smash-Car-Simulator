import * as THREE from 'three';
import {groundHeightAt} from './rules';
import {createShrub} from './vegetation';
import {softBox} from './environment-art';
import type {RegisterFixture} from './urban-dressing';

/** Procedural RC-scale flower carts use the same voxel and component-fracture path as city furniture. */
export function addGeneratedCarts(scene:THREE.Scene,register:RegisterFixture):void {
 const timber=new THREE.MeshStandardMaterial({color:0xb58d68,roughness:1}),paint=new THREE.MeshStandardMaterial({color:0x92a99a,roughness:1}),dark=new THREE.MeshStandardMaterial({color:0x43564c,roughness:1});
 for(const [x,z,rotation] of [[-241,-48,0],[38,71,-Math.PI/2],[-52,339,0]]){
  const root=new THREE.Group();root.position.set(x,groundHeightAt(x,z),z);root.rotation.y=rotation;
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material)=>{const mesh=new THREE.Mesh(softBox(w,h,d,.04),mat);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);};
  box(0,.8,0,2.5,.75,1.5,timber);box(0,2.35,0,3,.18,2,paint);
  for(const side of [-1,1]){box(side*1.15,1.55,0,.12,1.6,.12,dark);const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.37,.37,.2,12),dark);wheel.rotation.z=Math.PI/2;wheel.position.set(side*1.26,.38,0);root.add(wheel);}
  for(let i=0;i<5;i++){const shrub=createShrub(.28);shrub.position.set((i-2)*.44,1.2,0);root.add(shrub);const flower=new THREE.Mesh(new THREE.SphereGeometry(.18,7,5),new THREE.MeshStandardMaterial({color:[0xd58b87,0xd9bd74,0xb59bc3][i%3],roughness:1}));flower.position.set((i-2)*.44,1.55,0);flower.userData.natural=true;root.add(flower);}
  register('cart',root,160);
 }
 void scene;
}
