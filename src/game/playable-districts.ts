import * as THREE from 'three';
import {softBox} from './environment-art';
import {createSignTexture} from './textures';
import type {LandmarkContext} from './district-landmarks';

function kit(ctx:LandmarkContext){
  const stone=new THREE.MeshStandardMaterial({color:0xcfc3a8,roughness:1}),concrete=new THREE.MeshStandardMaterial({color:0xb8c1b8,roughness:1}),steel=new THREE.MeshStandardMaterial({color:0x526963,roughness:1}),paint=new THREE.MeshStandardMaterial({color:0x7e9e91,roughness:1}),cream=new THREE.MeshStandardMaterial({color:0xe2d6bb,roughness:1});
  const glass=new THREE.MeshStandardMaterial({color:0x6d8b8b,roughness:.32});glass.userData.reflective=true;
  function box(group:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.MeshStandardMaterial,collision:'none'|'solid'|'deck'='none'){
    const material=collision==='none'?mat:mat.clone(),mesh=new THREE.Mesh(softBox(w,h,d,.045),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
    if(collision!=='none'){
      ctx.collider(x,y,z,w/2,h/2,d/2,0,collision==='solid');ctx.register(mesh,material,collision==='deck');
      if(collision==='deck'&&y>.8)ctx.ceilingBoxes.push({minX:x-w/2,maxX:x+w/2,minY:y-h/2,maxY:y+h/2,minZ:z-d/2,maxZ:z+d/2});
    }
    return mesh;
  }
  const slab=(g:THREE.Group,x:number,y:number,z:number,w:number,d:number,mat=concrete)=>box(g,x,y-.17,z,w,.34,d,mat,'deck');
  function sign(group:THREE.Group,text:string,x:number,y:number,z:number,w:number,h:number,rotation=0){
    const map=createSignTexture(text,'#4d7168','#f2e6c9','#c3b08c',ctx.anisotropy),material=new THREE.MeshStandardMaterial({map,roughness:1});
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,.12),material);mesh.position.set(x,y,z);mesh.rotation.y=rotation;group.add(mesh);return mesh;
  }
  function rail(g:THREE.Group,x:number,y:number,z:number,w:number,alongX=true){
    box(g,x,y+.3,z,alongX?w:.2,.6,alongX?.2:w,stone,'solid');box(g,x,y+1,z,alongX?w:.12,.12,alongX?.12:w,steel);
    for(let p=-w/2+.25;p<w/2;p+=3)box(g,x+(alongX?p:0),y+.7,z+(alongX?0:p),.09,.6,.09,steel);
  }
  function building(group:THREE.Group,id:string,name:string,x:number,z:number,w:number,d:number,h:number){
    ctx.scene.add(group);group.name=name;const materials=new Set<THREE.MeshStandardMaterial>();group.traverse(o=>{if(o instanceof THREE.Mesh&&o.material instanceof THREE.MeshStandardMaterial)materials.add(o.material);});
    ctx.minimapRects.push({id,x,z,w,d,label:name,kind:'mall'});ctx.occluders.push({id,name,bounds:{minX:x-w/2,maxX:x+w/2,minY:0,maxY:h,minZ:z-d/2,maxZ:z+d/2},fadeMaterials:[...materials],currentOpacity:1,targetOpacity:1});
    ctx.registerBuilding?.(id,group);
  }
  return {box,slab,sign,rail,building,stone,concrete,steel,paint,cream,glass};
}

export function buildConnectedPlaza(ctx:LandmarkContext):void {
  const k=kit(ctx),g=new THREE.Group(),cx=-220,cz=-60,h=5.4;
  k.slab(g,cx,.08,cz,112,80,ctx.paving);
  function shop(label:string,dx:number,dz:number,w:number,d:number,angle=0){
    const c=Math.cos(angle),s=Math.sin(angle),ac=Math.abs(c),as=Math.abs(s);
    const part=(x:number,y:number,z:number,bw:number,bh:number,bd:number,mat:THREE.MeshStandardMaterial,solid=true)=>k.box(g,cx+dx+x*c+z*s,y,cz+dz-x*s+z*c,ac*bw+as*bd,bh,as*bw+ac*bd,mat,solid?'solid':'none');
    for(let level=0;level<2;level++){
      const base=level*h;
      part(0,base+2.5,-d/2,w,5,.3,k.cream);
      for(const side of [-1,1]){
        part(side*w/2,base+2.5,0,.3,5,d,k.cream);
        part(side*(w/4+1.5),base+.7,d/2,w/2-3,1.4,.25,k.cream);
        part(side*(w/4+1.5),base+2.75,d/2,w/2-3,2.6,.1,k.glass,false);
      }
      part(0,base+4.6,d/2,w,.55,.35,k.paint);
      const px=cx+dx+(d/2+.18)*s,pz=cz+dz+(d/2+.18)*c;
      k.sign(g,label,px,base+4.3,pz,w*.8,.7,angle);
      k.slab(g,cx+dx,base+h,cz+dz,ac*w+as*d,as*w+ac*d,k.concrete);
    }
  }
  for(const [name,x] of [['BOOKS',-36],['CAFE',-12],['MARKET',12],['STUDIO',36]] as const)shop(name,x,-27,23.5,18);
  for(const side of [-1,1])for(const [name,z] of [[side<0?'BAKERY':'GALLERY',-7],[side<0?'FLOWERS':'WORKSHOP',11]] as const)shop(name,side*44,z,17.5,18,-side*Math.PI/2);
  // The gallery's back edge meets the shop doors with no gap. Only the ground-to-second-floor stair remains.
  k.slab(g,cx,h,cz-12,101,12,k.stone);
  for(const side of [-1,1]){k.slab(g,cx+side*30,h,cz+5,10,46,k.stone);k.rail(g,cx+side*24.9,h,cz+5,46,false);}
  for(const [from,to] of [[-50.5,10.7],[17.3,50.5]])k.rail(g,cx+(from+to)/2,h,cz-6,to-from);
  for(const x of [-48,-24,0,24,48])k.box(g,cx+x,h/2,cz-6.3,.4,h,.4,k.steel,'solid');
  for(const side of [-1,1])for(const z of [4,21])k.box(g,cx+side*25.2,h/2,cz+z,.4,h,.4,k.steel,'solid');
  const stairX=cx+14,z0=cz+10,z1=cz-6.4,rise=h-.08,count=32;
  for(let i=0;i<count;i++){const height=(i+1)*rise/count;k.box(g,stairX,.08+height/2,z0-(i+.5)*(z0-z1)/count,6.2,height,(z0-z1)/count+.01,k.stone);}
  ctx.ramp({cx:stairX,z0,y0:.08,z1,y1:h,width:6.2,mat:k.stone,linear:true,thickness:.28,hideSurface:true});
  for(const side of [-1,1]){
    const start=new THREE.Vector3(stairX+side*3.2,1.08,z0),end=new THREE.Vector3(stairX+side*3.2,h+1,z1),delta=end.clone().sub(start);
    const handrail=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,delta.length()),k.steel);handrail.position.copy(start).add(end).multiplyScalar(.5);handrail.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),delta.normalize());g.add(handrail);
    for(let i=0;i<=8;i++)k.box(g,stairX+side*3.2,.58+i*rise/8,z0+i*(z1-z0)/8,.08,1,.08,k.steel);
  }
  for(const x of [-24,4,30])ctx.prop('cafeTable',cx+x,cz+22,0,.08);
  for(const x of [-31,31])ctx.prop('bench',cx+x,cz+30,Math.PI,.08);
  k.sign(g,'MEGA PLAZA',cx,4.6,cz+35,32,1.45);for(const x of [-17,17])k.box(g,cx+x,2.2,cz+35,.3,4.4,.3,k.steel,'solid');
  k.building(g,'mega-plaza','MEGA PLAZA',cx,cz,112,80,11);
}

export function buildCompactFuelStation(ctx:LandmarkContext):void {
  const k=kit(ctx),g=new THREE.Group(),cx=-220,cz=57;
  k.slab(g,cx,.12,cz,94,66,ctx.asphalt);
  for(const x of [-25,25])k.slab(g,cx+x,.12,20,13,22,ctx.asphalt);
  const canopy=new THREE.Group();
  for(const x of [-20,20])for(const z of [-5,5])k.box(canopy,cx+x,2.55,cz-7+z,.42,5.1,.42,k.steel);
  k.box(canopy,cx,5.25,cz-7,48,.5,24,k.cream);k.box(canopy,cx,5.53,cz-7,48.5,.18,24.5,k.paint);
  k.sign(canopy,'SMASH FUEL',cx,5.25,cz-19.2,25,.62,Math.PI);
  const led=new THREE.MeshStandardMaterial({color:0xf8e8bd,emissive:0xffd7a1,emissiveIntensity:1,roughness:1});led.userData.nightLight=true;led.userData.noPointLight=true;
  for(const x of [-12,12])k.box(canopy,cx+x,4.97,cz-7,10,.06,.25,led);
  ctx.fixture('gasCanopy',canopy,380);
  for(const island of [-11,11]){
    k.box(g,cx+island,.15,cz-7,2.4,.3,11,k.stone,'solid');
    for(const offset of [-3.2,3.2]){
      const pump=new THREE.Group(),px=cx+island,pz=cz-7+offset;
      k.box(pump,px,.72,pz,1.05,1.38,.7,k.cream);k.box(pump,px,1.58,pz,1.2,.42,.78,k.paint);
      k.sign(pump,'95 / D',px,1.62,pz-.41,.85,.22,Math.PI);
      for(const side of [-1,1]){
        k.box(pump,px+side*.67,.82,pz,.07,1.2,.08,k.steel);k.box(pump,px+side*.56,.31,pz,.26,.07,.09,k.steel);
        const nozzle=k.box(pump,px+side*.6,1.2,pz-.15,.12,.32,.14,k.steel);nozzle.rotation.z=side*.2;
      }
      for(const child of pump.children)child.position.sub(new THREE.Vector3(px,0,pz));pump.position.set(px,.12,pz);pump.scale.setScalar(1.5);pump.name='Explosive fuel pump';
      ctx.fixture('fuelPump',pump,180);
    }
    for(const z of [-6,6])ctx.prop('bollard',cx+island,cz-7+z,0,.12);
  }
  // Compact glazed shop and a distinct service bay form the station's rear edge.
  const shopZ=cz+22;
  k.box(g,cx-8,2.4,shopZ+8,42,4.8,.4,k.cream,'solid');
  for(const x of [-29,13])k.box(g,cx+x,2.4,shopZ,.4,4.8,16,k.cream,'solid');
  for(const [x,w] of [[-21,15],[5,9]]){
    k.box(g,cx+x,.65,shopZ-8,w,1.3,.3,k.cream,'solid');k.box(g,cx+x,2.7,shopZ-8,w,2.6,.1,k.glass);
    for(let bar=-w/2+3;bar<w/2;bar+=3.5)k.box(g,cx+x+bar,2.7,shopZ-8.1,.1,2.65,.15,k.steel);
  }
  k.box(g,cx-8,4.6,shopZ-8,42,.55,.5,k.paint,'solid');k.slab(g,cx-8,5.0,shopZ,43,17,k.concrete);
  k.box(g,cx-8,5.2,shopZ,38,.35,13,k.cream);k.sign(g,'SHOP / COFFEE',cx-8,4.55,shopZ-8.3,25,.65,Math.PI);
  k.box(g,cx+28,2.4,shopZ+8,22,4.8,.4,k.paint,'solid');for(const x of [17,39])k.box(g,cx+x,2.4,shopZ,.4,4.8,16,k.paint,'solid');
  for(const x of [20,36])k.box(g,cx+x,1.65,shopZ-8,5,3.3,.4,k.cream,'solid');k.box(g,cx+28,4.2,shopZ-8,22,1.3,.4,k.paint,'solid');
  k.slab(g,cx+28,5.0,shopZ,23,17,k.concrete);k.sign(g,'SERVICE',cx+28,4.25,shopZ-8.3,14,.65,Math.PI);
  const price=new THREE.Group();k.box(price,cx-40,3,cz-24,3.7,6,.55,k.paint);for(const [text,y] of [['FUEL',5.3],['95  1.69',4.0],['D   1.59',3.0],['24H',1.8]] as const)k.sign(price,text,cx-40,y,cz-24.33,3.25,.65,Math.PI);ctx.fixture('sign',price,140);
  for(const x of [-28,12,39])ctx.prop('trashCan',cx+x,shopZ-10,0,.12);
  for(const [x,z] of [[-34,3],[-33,7],[33,-14]])ctx.prop('barrel',cx+x,cz+z,0,.12);
  for(const [x,z] of [[-34,12],[31,6]])ctx.prop('explosiveCrate',cx+x,cz+z,0,.12);
  k.building(g,'fuel-station','SMASH FUEL',cx,cz,96,66,6.5);
}

export function buildConstructionYard(ctx:LandmarkContext):void {
  const k=kit(ctx),g=new THREE.Group(),cx=-63,cz=58,rise=6,levels=4;
  k.slab(g,cx,.08,cz,80,76,k.concrete);
  const hazard=new THREE.MeshStandardMaterial({color:0xd8af57,roughness:1});
  for(let level=1;level<=levels;level++){
    const y=level*rise;k.slab(g,cx,y,cz,44,58,k.concrete);
    for(const z of [24,92])k.slab(g,cx,y,z,72,10,k.concrete);
    for(const x of [-84,-42])for(const z of [29,58,87])k.box(g,x,y-rise/2,z,.65,rise,.65,k.steel,'solid');
    for(const side of [-1,1])k.rail(g,cx+side*22,y,cz,56,false);
    const left=level%2===1,x=left?-92:-34,z0=left?29:87,z1=left?87:29;
    ctx.ramp({cx:x,z0,y0:(level-1)*rise+.08,z1,y1:y,width:8,mat:k.concrete,linear:true,thickness:.45,withGuardrails:true,railMat:hazard});
    // Wide end landings turn the alternating ramps into one continuous climbing route.
    for(const side of [-1,1])k.rail(g,cx+side*36,y,cz,58,false);
    for(const z of [19,97])k.rail(g,cx,y,z,72,true);
    if(level<levels){ctx.prop('crate',cx+12,cz-10,0,y);ctx.prop('cone',cx-12,cz+8,0,y);}
    if(level%2===0){ctx.prop('barrel',cx+14,cz+18,0,y);ctx.prop('explosiveCrate',cx-14,cz-18,0,y);}
  }
  // Tall, unmistakable tower crane; its base sits outside the route.
  const craneX=-101,craneZ=32;
  for(const x of [-.9,.9])for(const z of [-.9,.9])k.box(g,craneX+x,17,craneZ+z,.23,34,.23,hazard,'solid');
  for(let y=2;y<34;y+=3){k.box(g,craneX,y,craneZ,2.1,.15,2.1,hazard);const brace=k.box(g,craneX,y+1.4,craneZ-.91,2.2,.13,3.2,hazard);brace.rotation.x=.7;}
  k.box(g,craneX+20,34,craneZ,43,.8,1.2,hazard);k.box(g,craneX-4,33.5,craneZ,6,2.3,3,k.steel);
  k.box(g,craneX+34,29.5,craneZ,.07,8,.07,k.steel);k.box(g,craneX+34,25.5,craneZ,.7,.5,.4,hazard);
  for(const [x,z] of [[-99,20],[-28,20],[-99,97],[-28,97]])ctx.prop('cone',x,z,0,.08);
  for(const [x,z] of [[-79,74],[-78,78],[-48,40]])ctx.prop('barrel',x,z,0,.08);
  for(const [x,z] of [[-76,42],[-48,77]])ctx.prop('explosiveCrate',x,z,0,.08);
  k.sign(g,'CONSTRUCTION / DRIVE UP',cx,2.6,19,29,1.2,Math.PI);
  ctx.scene.add(g);g.name='Climbable four-level construction site';ctx.minimapRects.push({id:'construction',x:cx,z:cz,w:82,d:80,label:'CONSTRUCTION',kind:'building'});ctx.registerBuilding?.('construction',g);
}
