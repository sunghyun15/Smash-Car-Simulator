import * as THREE from 'three';
import type {AiCarKind,VehicleSpec} from './types';
import type {BuiltCarVisual} from './models';
import {softBox} from './environment-art';
import {voxelizeObject} from './voxel-art';

export const TRAFFIC_TYPES:AiCarKind[]=['civilian','motorcycle','pickup','civilian','boxTruck','motorcycle','cargoTruck','civilian'];
export const TRAFFIC_SPECS={
  civilian:{w:1.86,l:3.8,height:1.6,radius:.46,ride:.58},
  motorcycle:{w:.86,l:2.45,height:1.8,radius:.42,ride:.48},
  pickup:{w:2.05,l:4.4,height:1.82,radius:.51,ride:.64},
  boxTruck:{w:2.12,l:5.0,height:2.6,radius:.52,ride:.65},
  cargoTruck:{w:2.18,l:6.2,height:2.65,radius:.54,ride:.67},
} as const;

function sculptedCab(w:number,h:number,l:number):THREE.BufferGeometry {
  const shape=new THREE.Shape();shape.moveTo(-l*.5,0);shape.lineTo(l*.5,0);
  shape.lineTo(l*.34,h*.36);shape.lineTo(l*.12,h*.93);shape.lineTo(-l*.18,h);shape.lineTo(-l*.4,h*.6);shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:w,bevelEnabled:false});geometry.translate(0,0,-w/2);geometry.rotateY(-Math.PI/2);return geometry;
}

function builder(group:THREE.Group,bodyMeshes:THREE.Mesh[]){
  return (x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material)=>{
    const mesh=new THREE.Mesh(softBox(w,h,d,.05),mat);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);bodyMeshes.push(mesh);return mesh;
  };
}
const mat=(color:number,roughness=.88)=>new THREE.MeshStandardMaterial({color,roughness,metalness:0});
function shadow(group:THREE.Group,texture:THREE.Texture,w:number,l:number,y:number){
  const geometry=new THREE.PlaneGeometry(w*1.5,l*1.22);geometry.rotateX(-Math.PI/2);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.35,depthWrite:false}));mesh.position.y=y;group.add(mesh);
}

export function createRoverVisual(spec:VehicleSpec,texture:THREE.Texture,wheel:(r:number,w:number)=>THREE.Group):BuiltCarVisual {
  const group=new THREE.Group(),bodyMeshes:THREE.Mesh[]=[],wheels:THREE.Object3D[]=[],[w,h,l]=spec.chassisSize;
  group.name='RC voxel monster rover';const box=builder(group,bodyMeshes);
  const paint=mat(spec.color),cream=mat(0xe4c986),black=mat(0x293a36),silver=mat(0xb9c4b6),glass=mat(0x405c61,.35);glass.userData.reflective=true;
  const head=mat(0xffe6a6);head.emissive.setHex(0xffd58d);head.emissiveIntensity=.9;
  const tail=mat(0xc8503f);tail.emissive.setHex(0xff4938);tail.emissiveIntensity=1;
  box(0,-h*.2,0,w*.72,h*.18,l*.82,black);
  const hull=new THREE.Mesh(sculptedCab(w,h*.68,l*.98),paint);hull.position.y=-h*.22;hull.castShadow=hull.receiveShadow=true;group.add(hull);bodyMeshes.push(hull);
  const cabin=new THREE.Mesh(sculptedCab(w*.83,h*.96,l*.57),glass);cabin.position.set(0,h*.2,-l*.055);cabin.castShadow=true;group.add(cabin);
  box(0,h*.23,-l*.055,w*.84,h*.2,l*.54,cream);
  // Low stepped roof and sloped front/rear replace the upright pickup box.
  box(0,h*1.19,-l*.08,w*.64,h*.11,l*.21,cream);
  for(const side of [-1,1]){
    box(side*w*.43,h*.62,-l*.06,w*.055,h*.63,l*.045,cream);
    box(side*w*.45,h*.15,-l*.05,w*.055,h*.07,l*.1,black);
    box(side*w*.51,h*.62,l*.11,w*.12,h*.14,l*.065,black);
    box(side*w*.47,-h*.08,0,w*.12,h*.11,l*.36,silver);
    for(const z of [-l*.34,l*.34])box(side*w*.47,h*.1,z,w*.2,h*.18,spec.wheelRadius*1.65,black);
    box(side*w*.34,h*.08,l*.47,w*.16,h*.25,l*.045,head);
    box(side*w*.32,.08,-l*.51,w*.16,h*.25,l*.04,tail);
  }
  box(0,-h*.16,l*.48,w*.94,h*.2,l*.07,silver);box(0,-h*.16,-l*.49,w*.94,h*.2,l*.07,silver);
  box(0,h*.05,l*.47,w*.4,h*.2,l*.035,black);
  // Flexible RC antenna and four oversized wheels remain separate animated assemblies.
  box(-w*.27,h*1.35,-l*.22,w*.018,h*.65,w*.018,black);
  for(let i=0;i<4;i++)wheels.push(wheel(spec.wheelRadius,spec.wheelWidth));
  shadow(group,texture,w,l,-spec.wheelRadius-spec.suspensionRestLength+.05);
  voxelizeObject(group,w*.075);return {group,wheels,bodyMeshes};
}

export function createTrafficVisual(kind:AiCarKind,texture:THREE.Texture,wheel:(r:number,w:number)=>THREE.Group,color=0x88aaa2):BuiltCarVisual {
  const spec=TRAFFIC_SPECS[kind],group=new THREE.Group(),wheels:THREE.Object3D[]=[],bodyMeshes:THREE.Mesh[]=[],box=builder(group,bodyMeshes);
  const paint=mat(color),cream=mat(0xe4d7b5),dark=mat(0x354640),glass=mat(0x52737a,.35);glass.userData.reflective=true;
  const lamp=mat(0xffdc9a);lamp.emissive.setHex(0xffdc9a);lamp.emissiveIntensity=.7;
  const {w,l,radius}=spec;group.name='RC traffic '+kind;
  if(kind==='motorcycle'){
    box(0,0,0,.34,.24,l*.65,dark);box(0,.35,.05,.55,.48,.64,paint);box(0,.47,-.48,.48,.14,.7,dark);
    box(0,.76,.55,.8,.08,.09,dark);box(0,.6,.79,.3,.3,.2,lamp);
    // A tiny helmeted RC rider keeps the bike readable at the game's camera distance.
    box(0,.88,-.15,.38,.42,.3,cream);const helmet=new THREE.Mesh(new THREE.SphereGeometry(.2,8,6),paint);helmet.position.set(0,1.08,-.12);group.add(helmet);
    for(const z of [-l*.36,l*.36]){const tire=wheel(radius,.19);tire.position.set(0,-.06,z);group.add(tire);wheels.push(tire);}
  }else{
    box(0,-.08,0,w*.76,.23,l*.88,dark);
    if(kind==='civilian'){
      const hull=new THREE.Mesh(sculptedCab(w,.6,l),paint);hull.position.y=-.12;group.add(hull);bodyMeshes.push(hull);
      const cabin=new THREE.Mesh(sculptedCab(w*.82,.66,l*.58),glass);cabin.position.set(0,.23,-.12);group.add(cabin);
      box(0,.29,-.12,w*.84,.16,l*.56,cream);
      box(0,.91,-.2,w*.55,.09,l*.19,cream);
    }else{
      const cabZ=l*.26;
      const cabin=new THREE.Mesh(sculptedCab(w*.93,1.08,l*.38),paint);cabin.position.set(0,.06,cabZ);group.add(cabin);bodyMeshes.push(cabin);
      box(0,.77,cabZ+l*.13,w*.75,.45,.07,glass);
      for(const side of [-1,1])box(side*w*.47,.77,cabZ,.06,.43,l*.15,glass);
      if(kind==='pickup'){
        box(0,.15,-l*.23,w*.9,.2,l*.48,cream);
        for(const side of [-1,1])box(side*w*.43,.42,-l*.23,w*.08,.4,l*.49,paint);
        box(0,.42,-l*.47,w*.9,.4,.12,paint);
      }else{
        box(0,.83,-l*.18,w*.97,kind==='cargoTruck'?1.9:1.65,l*.56,cream);
        box(0,1.83,-l*.18,w*.94,.12,l*.57,paint);
        for(let rib=0;rib<6;rib++)for(const side of [-1,1])box(side*w*.495,.9,-l*.43+rib*l*.09,.055,1.55,.07,paint);
        box(0,.87,-l*.475,.06,1.45,.06,dark);
      }
    }
    const axles=kind==='cargoTruck'?[-l*.33,-l*.14,l*.32]:[-l*.32,l*.32];
    for(const z of axles)for(const side of [-1,1]){const tire=wheel(radius,.32);tire.position.set(side*w*.48,-(spec.ride-radius),z);group.add(tire);wheels.push(tire);}
    for(const side of [-1,1])box(side*w*.32,.16,l*.48,w*.19,.18,.09,lamp);
    box(0,-.08,l*.49,w*.96,.19,.13,dark);
    box(-w*.3,kind==='civilian'?1.06:1.2,-l*.1,.026,.5,.026,dark);
  }
  group.traverse(object=>{if(object instanceof THREE.Mesh)object.castShadow=object.receiveShadow=true;});
  shadow(group,texture,w,l,-spec.ride+.02);voxelizeObject(group,.17);return {group,wheels,bodyMeshes};
}
