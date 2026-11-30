import { buildConnectedPlaza, buildCompactFuelStation } from './playable-districts';
import type { RegisterFixture } from './urban-dressing';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { softBox, naturalMaterial } from './environment-art';
import { createShrub } from './vegetation';
import { createSignTexture } from './textures';
import { buildLakePark } from './lake-park';
import type { BuildingRect, DestructibleProp, OccludableBuilding, PropKind, SolidColliderBox } from './types';

export interface LandmarkContext {
  registerBuilding?:(id:string,root:THREE.Group)=>void;
  scene:THREE.Scene;
  fixture:RegisterFixture;
  addToy:(mesh:THREE.Group,body:CANNON.Body)=>void;
  minimapRects:BuildingRect[];
  occluders:OccludableBuilding[];
  ceilingBoxes:SolidColliderBox[];
  anisotropy:number;
  paving:THREE.MeshStandardMaterial;
  asphalt:THREE.MeshStandardMaterial;
  collider:(x:number,y:number,z:number,hw:number,hh:number,hd:number,rotY?:number,registerSolid?:boolean)=>CANNON.Body;
  register:(mesh:THREE.Mesh,mat:THREE.MeshStandardMaterial,isDeck?:boolean)=>void;
  prop:(kind:PropKind,x:number,z:number,rotY?:number,yOffset?:number)=>DestructibleProp;
  ramp:(opts:{cx:number;z0:number;y0:number;z1:number;y1:number;width:number;mat:THREE.Material;thickness?:number;linear?:boolean;withGuardrails?:boolean;railMat?:THREE.Material;hideSurface?:boolean})=>void;
}
export interface FountainSource {id:string;x:number;y:number;z:number}

/** Each landmark is built from its actual floor plan, not a scaled generic hull. */
export function buildDistrictLandmarks(ctx:LandmarkContext):FountainSource[] {
  const {scene}=ctx, fountains:FountainSource[]=[];
  const material=(color:number,roughness=.76,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const stone=material(0xd2d1c6,.86),concrete=material(0xc1c9c7,.86),dark=material(0x465966,.55,.35);
  const glass=new THREE.MeshPhysicalMaterial({color:0x8baeb6,roughness:.16,metalness:.08,clearcoat:1,clearcoatRoughness:.12});
  const wood=naturalMaterial('wood');
  const led=new THREE.MeshStandardMaterial({color:0xffefcb,emissive:0xffdab2,emissiveIntensity:1.8,roughness:.3});
  led.userData.nightLight=true;

  function box(group:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.MeshStandardMaterial,collision:'solid'|'deck'|'none'='none',occlude=false):THREE.Mesh {
    const m=occlude?mat.clone():mat;
    const geometry=softBox(w,h,d,Math.min(.07,h*.12));
    const mesh=new THREE.Mesh(geometry,m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
    if(collision!=='none')ctx.collider(x,y,z,w/2,h/2,d/2,0,collision==='solid');
    if(occlude){ctx.register(mesh,m,collision==='deck');if(collision==='deck'&&y>.8)ctx.ceilingBoxes.push({minX:x-w/2,maxX:x+w/2,minY:y-h/2,maxY:y+h/2,minZ:z-d/2,maxZ:z+d/2});}
    return mesh;
  }
  function sign(group:THREE.Group,text:string,x:number,y:number,z:number,w:number,h:number,background='#46636b'):THREE.Mesh {
    const map=createSignTexture(text,background,'#f2efdd','#a9c0b8',ctx.anisotropy);
    const m=new THREE.MeshStandardMaterial({map,roughness:.48});
    return box(group,x,y,z,w,h,.12,m);
  }
  function registerBuilding(group:THREE.Group,id:string,name:string,x:number,z:number,w:number,d:number,h:number,kind:'mall'|'parking') {
    scene.add(group);group.name=name;
    const mats=new Set<THREE.MeshStandardMaterial>();group.traverse(o=>{if(o instanceof THREE.Mesh&&o.material instanceof THREE.MeshStandardMaterial&&!o.material.userData.nightLight)mats.add(o.material);});
    ctx.minimapRects.push({id,x,z,w,d,label:name,kind});
    ctx.occluders.push({id,name,bounds:{minX:x-w/2,maxX:x+w/2,minY:-.5,maxY:h,minZ:z-d/2,maxZ:z+d/2},
      interiorBounds:{minX:x-w/2+1,maxX:x+w/2-1,minY:0,maxY:h-1,minZ:z-d/2+1,maxZ:z+d/2-1},fadeMaterials:[...mats],currentOpacity:1,targetOpacity:1});
    ctx.registerBuilding?.(id,group);
  }
  function slab(group:THREE.Group,x:number,y:number,z:number,w:number,d:number,mat=concrete) {
    return box(group,x,y-.18,z,w,.36,d,mat,'deck',true);
  }
  function railing(group:THREE.Group,x:number,y:number,z:number,length:number,alongX:boolean,opening=0) {
    const parts=opening>0?[-1,1]:[0];
    for(const part of parts){const span=opening>0?(length-opening)/2:length,offset=part*(opening/2+span/2);
      box(group,x+(alongX?offset:0),y+.28,z+(alongX?0:offset),alongX?span:.3,.55,alongX?.3:span,concrete,'solid');
      box(group,x+(alongX?offset:0),y+1,z+(alongX?0:offset),alongX?span:.1,.09,alongX?.1:span,dark);
      for(let a=-span/2+.3;a<span/2;a+=3.4)box(group,x+(alongX?offset+a:0),y+.7,z+(alongX?0:offset+a),.08,.6,.08,dark);
    }
  }
  // Supermarket: one spacious sales floor, an obvious entrance, checkout lanes,
  // a separate loading area and real roof construction.
  {
    const group=new THREE.Group(),cx=64,cz=-65,w=76,d=56,h=7.6;
    const wall=material(0xd9d5c8,.88),accent=material(0xad625e,.5),roof=material(0xc4cecf,.72);
    slab(group,cx,.08,cz,w,d,ctx.paving);
    box(group,cx,3.6,cz-d/2,w,7.2,.5,wall,'solid',true);
    box(group,cx-w/2,3.6,cz,.5,7.2,d,wall,'solid',true);
    box(group,cx+w/2,3.6,cz,.5,7.2,d,wall,'solid',true);
    for(const side of [-1,1]){
      box(group,cx+side*21,1.15,cz+d/2,34,2.3,.45,wall,'solid',true);
      box(group,cx+side*21,3.75,cz+d/2,33,2.6,.14,glass);
      for(let i=0;i<6;i++)box(group,cx+side*6+side*i*5.5,3.75,cz+d/2+.13,.12,2.7,.2,dark);
    }
    box(group,cx,6.1,cz+d/2,w,2,.6,wall,'solid',true);
    for(const x of [-4.8,4.8])box(group,cx+x,2.4,cz+d/2,.3,4.8,.5,dark,'solid');
    sign(group,'SMASH MART',cx,6.2,cz+d/2+.38,33,1.65,'#8e5654');
    box(group,cx,4.9,cz+d/2+2.3,24,.28,5.2,accent,'deck',true);
    for(const x of [-10.5,10.5])box(group,cx+x,2.4,cz+d/2+3.8,.2,4.8,.2,dark,'solid');
    slab(group,cx,h,cz,w+1,d+1,roof);
    for(const x of [-23,0,23]){
      box(group,cx+x,h+.16,cz-1,13,.28,12,dark);
      box(group,cx+x,h+.33,cz-1,12,.14,11,glass);
    }
    for(const x of [-28,28])box(group,cx+x,h+.7,cz-18,7,1.2,5,concrete);
    for(const x of [-24,-11,2])for(const z of [-15,-4,7])ctx.prop('rack',cx+x,cz+z,Math.PI/2,.08);
    for(const x of [15,22,29]){
      box(group,cx+x,.65,cz+17,2.7,1.3,6.2,dark,'solid');
      box(group,cx+x,1.38,cz+16.4,2.8,.15,3.5,concrete);
      box(group,cx+x,1.72,cz+18,.5,.55,.4,dark);
      sign(group,'CHECKOUT',cx+x,3.1,cz+19,4,.65,'#53766d');
    }
    for(const x of [-15,-12.8,13,15.2])ctx.prop('cart',cx+x,cz+d/2+4,0,.12);
    // Cart corrals and a pedestrian approach, separated from the drive-through apron.
    box(group,cx-15,.9,cz+d/2+7,8,.09,.08,dark);
    box(group,cx-19,.5,cz+d/2+5,.08,1,4,dark);
    box(group,cx,0,cz+d/2+9,30,.15,17,ctx.paving,'deck');
    for(const x of [-29,29])for(const z of [-8,7])box(group,cx+x,5.8,cz+z,.1,.08,8,led);
    sign(group,'DELIVERIES',cx+26,3.8,cz-d/2-.36,15,1.15);
    box(group,cx+26,1.5,cz-d/2-.45,13,3,.15,dark);
    registerBuilding(group,'smash-mart','SMASH MART',cx,cz,w+2,d+2,h+2,'mall');
  }

  // One garage, with separate ramp lanes and open turning landings.
  {
    const group=new THREE.Group(),cx=-64,cz=-64,width=84,depth=76,floorH=5.4;
    const accent=material(0x7293a7,.58),deck=ctx.asphalt.clone();deck.color.setHex(0xb9c5cc);
    slab(group,cx,.1,cz,width,depth,deck);
    for(let level=0;level<3;level++){
      const y=level*floorH;
      if(level>0){
        slab(group,cx-15,y,cz,54,depth,deck);
        for(const side of [-1,1])slab(group,cx+27,y,cz+side*32,30,12,deck);
      }
      if(level<2){
        for(const x of [-39,-14,10])for(const z of [-32,0,32])box(group,cx+x,y+floorH/2,cz+z,.65,floorH,.65,concrete,'solid');
        const reverse=level===1;
        ctx.ramp({cx:cx+(reverse?33:20),z0:cz+(reverse?26:-26),y0:y+.1,z1:cz+(reverse?-26:26),y1:y+floorH,width:9.2,mat:deck,thickness:.45,withGuardrails:true,railMat:accent});
      }
      railing(group,cx-42,y,cz,depth,false);
      railing(group,cx,y,cz-38,width,true,level===0?14:0);
      railing(group,cx,y,cz+38,width,true,level===0?16:0);
      railing(group,cx+42,y,cz,depth,false);
      for(const row of [-1,1])for(let bay=0;bay<9;bay++)box(group,cx-38+bay*5.3,y+.035,cz+row*30,.08,.025,5.7,stone);
      if(level<2)for(const z of [-14,14])box(group,cx-15,y+4.9,cz+z,28,.08,.12,led);
      box(group,cx-41.3,y+1.3,cz,1.3,2.6,7,accent,'solid');
      sign(group,String(level+1)+'F',cx-40.6,y+2.1,cz+3.6,2.6,1.2);
    }
    slab(group,cx,4.4,cz+39,24,4,accent);
    sign(group,'PARK P1 · 3F',cx,3.5,cz+41.1,23,1.4);
    for(const x of [-11,11])box(group,cx+x,2.2,cz+40,.2,4.4,.2,dark,'solid');
    ctx.prop('parkingBarrier',cx-3,cz+40,0,.1);
    registerBuilding(group,'park-p1','PARK P1',cx,cz,86,84,13,'parking');
  }

  // The former second garage becomes a civic building with a forecourt.
  {
    const group=new THREE.Group(),cx=220,cz=-63,wall=material(0xcacfc9,.88),accent=material(0x799a99,.62);
    slab(group,cx,.1,cz+10,94,70,ctx.paving);
    box(group,cx,7,cz-12,78,14,32,wall,'solid',true);
    box(group,cx-35,4,cz+12,8,8,22,wall,'solid',true);
    box(group,cx+35,4,cz+12,8,8,22,wall,'solid',true);
    box(group,cx,4.1,cz+4.2,62,7.5,.15,glass);
    for(const x of [-29,-14,0,14,29])box(group,cx+x,4,cz+5,.18,8,.3,dark);
    slab(group,cx,8.2,cz+12,81,23,accent);
    for(const x of [-35,35])box(group,cx+x,4,cz+22,.35,8,.35,dark,'solid');
    sign(group,'CITY CULTURE CENTER',cx,11.5,cz+4.2,56,2.1,'#587879');
    for(const x of [-25,25]){
      box(group,cx+x,.5,cz+31,12,1,4,stone,'solid');
      for(const dx of [-4,0,4]){const shrub=createShrub(1.1);shrub.position.set(cx+x+dx,1,cz+31);group.add(shrub);}
    }
    registerBuilding(group,'culture-center','CULTURE CENTER',cx,cz,96,76,16,'mall');
  }

  buildConnectedPlaza(ctx);
  buildCompactFuelStation(ctx);

  function fountain(group:THREE.Group,x:number,z:number,id:string) {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d')!;
    c.fillStyle='#c9c9b8';c.fillRect(0,0,256,256);
    for(let row=0;row<8;row++)for(let column=0;column<8;column++){
      c.fillStyle=['#a0b8ae','#b1c3b6','#bdc9b9','#90aaa3'][(column*3+row*5)%4];c.fillRect(column*32+1,row*32+1,30,30);
    }
    const tile=new THREE.CanvasTexture(canvas);tile.colorSpace=THREE.SRGBColorSpace;tile.wrapS=tile.wrapT=THREE.RepeatWrapping;tile.repeat.set(3,3);tile.anisotropy=ctx.anisotropy;
    const tileMaterial=new THREE.MeshStandardMaterial({map:tile,roughness:.75});tileMaterial.userData.keepColor=true;
    const paleStone=material(0xd0c6ae,.88),rimStone=material(0xe0d4ba,.83);
    const cylinder=(radius:number,height:number,y:number,mat:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,height,64),mat);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);return mesh;};
    cylinder(5.45,.24,.12,paleStone);cylinder(4.66,.12,.3,tileMaterial);
    // A closed cross-section gives the basin an inside, an outside, and a real rim.
    const profile=[[4.65,.26],[4.65,.72],[4.75,.88],[5.12,.88],[5.28,.72],[5.28,.24],[4.65,.26]].map(([r,y])=>new THREE.Vector2(r,y));
    const basin=new THREE.Mesh(new THREE.LatheGeometry(profile,64),paleStone);basin.position.set(x,0,z);basin.castShadow=basin.receiveShadow=true;group.add(basin);
    const rim=new THREE.Mesh(new THREE.TorusGeometry(4.96,.17,8,64),rimStone);rim.rotation.x=Math.PI/2;rim.position.set(x,.86,z);rim.castShadow=true;group.add(rim);
    const waterMaterial=new THREE.MeshPhysicalMaterial({color:0x85b9b0,roughness:.19,metalness:.02,clearcoat:1,transparent:true,opacity:.57,depthWrite:false});waterMaterial.userData.keepColor=true;
    const water=new THREE.Mesh(new THREE.CircleGeometry(4.64,64),waterMaterial);water.rotation.x=-Math.PI/2;water.position.set(x,.63,z);water.renderOrder=3;group.add(water);
    cylinder(.72,.22,.48,paleStone);
    const column=new THREE.Mesh(new THREE.CylinderGeometry(.28,.42,1.05,16),rimStone);column.position.set(x,1.06,z);column.castShadow=true;group.add(column);
    const dishProfile=[[0,1.48],[1.08,1.48],[1.39,1.7],[1.48,1.83],[1.63,1.78],[1.5,1.58],[1.08,1.3],[0,1.3],[0,1.48]].map(([r,y])=>new THREE.Vector2(r,y));
    const dish=new THREE.Mesh(new THREE.LatheGeometry(dishProfile,48),rimStone);dish.position.set(x,0,z);dish.castShadow= dish.receiveShadow=true;group.add(dish);
    const upperWater=new THREE.Mesh(new THREE.CircleGeometry(1.27,48),waterMaterial);upperWater.rotation.x=-Math.PI/2;upperWater.position.set(x,1.66,z);upperWater.renderOrder=3;group.add(upperWater);
    ctx.collider(x,1.05,z,.5,1.05,.5);
    for(let i=0;i<32;i++){const angle=i/32*Math.PI*2;ctx.collider(x+Math.cos(angle)*4.98,.52,z+Math.sin(angle)*4.98,.51,.42,.3,-angle-Math.PI/2,false);}
    const underwater=new THREE.PointLight(0x7ed6de,3.8,7,2);underwater.position.set(x,.95,z);underwater.userData.fountainLight=true;group.add(underwater);
    const poolLight=new THREE.MeshStandardMaterial({color:0xb7dcce,emissive:0x6fc8bd,emissiveIntensity:.8,roughness:.45});
    poolLight.userData.nightLight=true;poolLight.userData.noPointLight=true;poolLight.userData.waterLight=true;
    for(let lamp=0;lamp<6;lamp++){
      const a=lamp/6*Math.PI*2,px=x+Math.cos(a)*4.28,pz=z+Math.sin(a)*4.28;
      const mount=new THREE.Mesh(new THREE.CylinderGeometry(.23,.25,.06,12),dark);mount.position.set(px,.39,pz);group.add(mount);
      const bulb=new THREE.Mesh(new THREE.CylinderGeometry(.17,.17,.035,12),poolLight);bulb.position.set(px,.435,pz);group.add(bulb);
    }
    fountains.push({id:id+'-center',x,y:1.72,z});
    const bronze=material(0x887957,.42,.5);
    for(let i=0;i<4;i++){
      const angle=i/4*Math.PI*2,px=x+Math.cos(angle)*3.3,pz=z+Math.sin(angle)*3.3;
      const nozzle=new THREE.Mesh(new THREE.CylinderGeometry(.07,.1,.18,8),bronze);nozzle.position.set(px,.65,pz);group.add(nozzle);
      fountains.push({id:id+'-'+i,x:px,y:.7,z:pz});
    }
  }
  const fountainCourt=new THREE.Group();fountainCourt.name='Park entrance fountain';
  fountain(fountainCourt,57,54,'lake-park-fountain');scene.add(fountainCourt);
  fountains.push(...buildLakePark(ctx));
  return fountains;
}
