import type {PropKind,DestructibleProp} from './types';
import * as THREE from 'three';
import { softBox } from './environment-art';
import { createShrub } from './vegetation';
import { groundHeightAt } from './rules';
import { distanceToStreets, type CityLot } from './city-plan';

export type FixtureCollider=(x:number,y:number,z:number,hw:number,hh:number,hd:number,rotation?:number,register?:boolean)=>unknown;
export function streetFacade(lot:CityLot){
  return [{nx:0,nz:1,rotation:0,half:lot.d/2,width:lot.w},{nx:0,nz:-1,rotation:Math.PI,half:lot.d/2,width:lot.w},{nx:1,nz:0,rotation:Math.PI/2,half:lot.w/2,width:lot.d},{nx:-1,nz:0,rotation:-Math.PI/2,half:lot.w/2,width:lot.d}]
    .sort((a,b)=>distanceToStreets(lot.x+a.nx*(a.half+2),lot.z+a.nz*(a.half+2))-distanceToStreets(lot.x+b.nx*(b.half+2),lot.z+b.nz*(b.half+2)))[0];
}

export type RegisterFixture=(kind:PropKind,mesh:THREE.Group,points?:number)=>DestructibleProp;
export type SpawnStreetProp=(kind:PropKind,x:number,z:number,rotation?:number,y?:number)=>DestructibleProp;

/** Freestanding furniture is registered for component fractures; wall fittings stay with buildings. */
export function addUrbanDressing(scene:THREE.Scene,lots:CityLot[],register:RegisterFixture,spawn:SpawnStreetProp):void {
  const steel=new THREE.MeshStandardMaterial({color:0x667d79,roughness:1}),stone=new THREE.MeshStandardMaterial({color:0xc2b7a0,roughness:1}),timber=new THREE.MeshStandardMaterial({color:0xa98360,roughness:1}),utility=new THREE.MeshStandardMaterial({color:0x9caaa4,roughness:1});
  function box(group:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,material:THREE.Material){const mesh=new THREE.Mesh(softBox(w,h,d,.025),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);}
  for(const [index,lot] of lots.entries()){
    const face=streetFacade(lot),c=Math.cos(face.rotation),s=Math.sin(face.rotation),base=groundHeightAt(lot.x,lot.z);
    const point=(x:number,z:number)=>({x:lot.x+x*c+z*s,z:lot.z-x*s+z*c});
    const fixture=(kind:PropKind,x:number,z:number,build:(group:THREE.Group)=>void)=>{const p=point(x,z),group=new THREE.Group();group.position.set(p.x,base,p.z);group.rotation.y=face.rotation;build(group);register(kind,group,90);};
    for(const side of [-1,1])fixture('flowerBed',side*(face.width/2-2.2),face.half+.8,group=>{
      box(group,0,.28,0,1.7,.56,1.3,stone);box(group,0,.58,0,1.48,.05,1.1,timber);
      const shrub=createShrub(.85+index%3*.1);shrub.position.y=.6;group.add(shrub);
    });
    if(index%4===0){const p=point(-face.width*.22,face.half+.9);spawn('bench',p.x,p.z,face.rotation,base);}
    if(index%3===0)fixture('mailbox',face.width*.26,face.half+.7,group=>{
      box(group,0,.65,0,.8,1.3,.65,utility);box(group,0,1.32,0,.88,.08,.72,steel);box(group,0,.96,.34,.55,.045,.04,steel);
    });
    if(lot.style==='residential')continue;
    if(index%5===0)fixture('fence',face.width*.18,face.half+.9,group=>{
      for(let bay=0;bay<3;bay++){
        for(const side of [-1,1])box(group,bay*.72,.39,side*.34,.065,.78,.065,steel);
        box(group,bay*.72,.8,0,.065,.08,.75,steel);
      }
    });
    if(index%6===0){const p=point(-face.width*.28,-face.half-.8);spawn('trashCan',p.x,p.z,face.rotation,base);}
    // A few fixed wall-mounted utilities are architectural details, beyond the driveable frontage.
    if(index%2===0){const p=point(face.width*.35,face.half+.24),group=new THREE.Group();group.position.set(p.x,base+3.2,p.z);group.rotation.y=face.rotation;group.userData.lodDistance=85;box(group,0,0,0,1.25,.8,.4,utility);for(let slat=0;slat<4;slat++)box(group,0,-.25+slat*.15,.22,1.05,.035,.04,steel);scene.add(group);}
  }
}
