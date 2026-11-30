import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const wind={value:0};
const tracks={value:Array.from({length:6},()=>new THREE.Vector4(0,-1000,0,0))};
const vehicleVelocity={value:new THREE.Vector2()};
let lastTime=0,lastTrailTime=-1;
export function updateVegetation(time:number,player?:{x:number;y:number;z:number},velocity?:{x:number;z:number}):void {
  const dt=Math.min(.12,Math.max(0,time-lastTime));lastTime=time;wind.value=time;
  for(let i=1;i<tracks.value.length;i++)tracks.value[i].w=Math.max(0,tracks.value[i].w-dt*1.65);
  if(!player){tracks.value[0].w=0;return;}
  if(tracks.value[0].w&&Math.hypot(player.x-tracks.value[0].x,player.z-tracks.value[0].z)>12)tracks.value.forEach(track=>track.w=0);
  if(time-lastTrailTime>.085){
    for(let i=tracks.value.length-1;i>1;i--)tracks.value[i].copy(tracks.value[i-1]);
    tracks.value[1].copy(tracks.value[0]);lastTrailTime=time;
  }
  tracks.value[0].set(player.x,player.y,player.z,1);
  vehicleVelocity.value.set(velocity?.x??0,velocity?.z??0).clampLength(0,12);
}
const leafMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.76,metalness:0,side:THREE.DoubleSide,vertexColors:true,emissive:0x294b35,emissiveIntensity:.035});
leafMaterial.userData.keepColor=true;
leafMaterial.shadowSide=THREE.DoubleSide;
leafMaterial.onBeforeCompile=shader=>{
  shader.uniforms.uVegetationTime=wind;
  shader.uniforms.uVegetationTracks=tracks;shader.uniforms.uVegetationVelocity=vehicleVelocity;
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uVegetationTime; uniform vec4 uVegetationTracks[6]; uniform vec2 uVegetationVelocity; attribute float aWindWeight;')
    .replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec4 windPosition=vec4(position,1.0);
      #ifdef USE_INSTANCING
        windPosition=instanceMatrix*windPosition;
      #endif
      vec3 vegetationWorld=(modelMatrix*windPosition).xyz;
      float phase=dot(vegetationWorld.xz,vec2(0.43,0.31));
      vec3 push=vec3(0.0);float strongest=0.0;
      if(distance(vegetationWorld.xz,uVegetationTracks[0].xz)<14.0){
        for(int contact=0;contact<6;contact++){
          vec3 delta=vegetationWorld-uVegetationTracks[contact].xyz;
          float strength=(1.0-smoothstep(.35,1.9,length(delta.xz)))*(1.0-smoothstep(1.1,1.8,abs(delta.y)))*uVegetationTracks[contact].w;
          if(strength>strongest){strongest=strength;vec2 away=delta.xz/max(.15,length(delta.xz));push=vec3(away.x*.9,-.52,away.y*.9)*strength;}
        }
      }
      push.xz+=uVegetationVelocity*.025*strongest;
      mat3 basis=mat3(modelMatrix);
      #ifdef USE_INSTANCING
        basis=basis*mat3(instanceMatrix);
      #endif
      transformed+=vec3(dot(push,basis[0])/dot(basis[0],basis[0]),dot(push,basis[1])/dot(basis[1],basis[1]),dot(push,basis[2])/dot(basis[2],basis[2]))*aWindWeight;
      transformed.x+=sin(uVegetationTime*1.25+phase+position.y)*aWindWeight*0.035;
      transformed.z+=cos(uVegetationTime*0.85+phase)*aWindWeight*0.025;
    `);
};
leafMaterial.customProgramCacheKey=()=>'interactive-geometric-leaves-v3';
function randomSequence(seed:number):()=>number{return()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);}
const colors=[0x638b75,0x7a9d7d,0x91ab7d,0x789a87,0xa4b689];

function leaf(width:number,length:number,position:THREE.Vector3,direction:THREE.Vector3,tint:number):THREE.BufferGeometry {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,-width/2,length*.48,.01,0,length,-length*.12,width/2,length*.48,.01,0,length*.48,length*.09],3));
  geo.setIndex([0,1,4,1,2,4,2,3,4,3,0,4]);
  geo.setAttribute('aWindWeight',new THREE.Float32BufferAttribute([0,.5,1,.5,.5],1));
  const color=new THREE.Color(tint),rgb:number[]=[];for(let i=0;i<5;i++)color.toArray(rgb,i*3);
  geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));geo.computeVertexNormals();
  geo.applyMatrix4(new THREE.Matrix4().compose(position,new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize()),new THREE.Vector3(1,1,1)));
  return geo;
}
function mergeLeaves(parts:THREE.BufferGeometry[]):THREE.BufferGeometry{const geometry=mergeGeometries(parts)!;parts.forEach(part=>part.dispose());return geometry;}
const coarseLeaves=new WeakMap<THREE.BufferGeometry,THREE.BufferGeometry>();
function vegetationMesh(geometry:THREE.BufferGeometry):THREE.Mesh{
  const mesh=new THREE.Mesh(geometry,leafMaterial);mesh.castShadow=mesh.receiveShadow=true;mesh.userData.noFracture=true;
  if(!coarseLeaves.has(geometry)){
    const low=new THREE.BufferGeometry();for(const [name,attribute] of Object.entries(geometry.attributes))low.setAttribute(name,attribute);
    const indices:number[]=[],source=geometry.index!;
    for(let base=0;base<source.count;base+=48)for(let i=0;i<12&&base+i<source.count;i++)indices.push(source.getX(base+i));
    low.setIndex(indices);low.boundingSphere=geometry.boundingSphere;coarseLeaves.set(geometry,low);
  }
  mesh.userData.leafLod={full:geometry,low:coarseLeaves.get(geometry)};return mesh;
}
const canopies=new Map<string,THREE.BufferGeometry>();
export function createTreeCanopy(kind:'round'|'pine'|'palm'):THREE.Mesh {
  if(!canopies.has(kind)){
    const random=randomSequence(403+kind.length),parts:THREE.BufferGeometry[]=[];
    if(kind==='round'){
      for(let i=0;i<1320;i++){
        const y=random()*2-1,angle=random()*Math.PI*2,r=Math.sqrt(1-y*y)*(.55+random()*1.05);
        const position=new THREE.Vector3(Math.cos(angle)*r*1.12,y*(.8+random()*.42),Math.sin(angle)*r);
        const direction=new THREE.Vector3(Math.cos(angle)*.6+(random()-.5),.2+random(),Math.sin(angle)*.6+(random()-.5));
        parts.push(leaf(.19+random()*.14,.33+random()*.22,position,direction,colors[i%colors.length]));
      }
    }else if(kind==='pine'){
      for(let tier=0;tier<7;tier++)for(let arm=0;arm<8;arm++)for(let needle=0;needle<34;needle++){
        const angle=arm/8*Math.PI*2+tier*.47,t=needle/34,r=(1.65-tier*.19)*t,side=needle%2?1:-1;
        parts.push(leaf(.035+random()*.025,.19+random()*.17,new THREE.Vector3(Math.sin(angle)*r,tier*.49-1.5-Math.sin(t*Math.PI)*.14,Math.cos(angle)*r),
          new THREE.Vector3(Math.sin(angle+side*.8),.35+random()*.6,Math.cos(angle+side*.8)),[0x487664,0x5c8970,0x789b77][needle%3]));
      }
    }else{
      for(let arm=0;arm<10;arm++)for(let i=0;i<36;i++)for(const side of [-1,1]){
        const angle=arm/10*Math.PI*2,t=i/36,r=.1+t*2.1;
        parts.push(leaf(.045,.14+Math.sin(t*Math.PI)*.5,new THREE.Vector3(Math.sin(angle)*r,Math.sin(t*Math.PI)*.48-t*t*.65,Math.cos(angle)*r),
          new THREE.Vector3(Math.sin(angle+side*1.05),-.1-t*.45,Math.cos(angle+side*1.05)),colors[(i+arm)%4]));
      }
    }
    canopies.set(kind,mergeLeaves(parts));
  }
  const canopy=vegetationMesh(canopies.get(kind)!);canopy.userData.noFracture=false;return canopy;
}
let shrubGeometry:THREE.BufferGeometry|undefined;
export function createShrub(scale=1):THREE.Mesh {
  if(!shrubGeometry){
    const random=randomSequence(901),parts:THREE.BufferGeometry[]=[];
    for(let i=0;i<720;i++){
      const angle=random()*Math.PI*2,y=random(),r=Math.sqrt(1-y*y)*(.3+random()*.65);
      parts.push(leaf(.1+random()*.08,.2+random()*.15,new THREE.Vector3(Math.cos(angle)*r,y*.95,Math.sin(angle)*r*.78),
        new THREE.Vector3(Math.cos(angle)*.65,.2+random(),Math.sin(angle)*.65),colors[i%4]));
    }
    shrubGeometry=mergeLeaves(parts);
  }
  const mesh=vegetationMesh(shrubGeometry);mesh.scale.setScalar(scale);return mesh;
}
export function grassTuftGeometry():THREE.BufferGeometry {
  const positions:number[]=[],rgb:number[]=[],weights:number[]=[],indices:number[]=[],random=randomSequence(241),color=new THREE.Color();
  for(let blade=0;blade<9;blade++){
    const angle=random()*Math.PI*2,dx=Math.sin(angle),dz=Math.cos(angle),height=.6+random()*.42,width=.15+random()*.08;
    const x=(random()-.5)*.72,z=(random()-.5)*.72,base=positions.length/3;color.setHex([0x658976,0x809c76,0x99ac80,0xaab88b][blade%4]);
    for(let segment=0;segment<=3;segment++){
      const t=segment/3,w=width*(1-t)*.5,bend=t*t*.38;
      for(const side of [-1,1]){positions.push(x+dx*bend+dz*w*side,height*t,z+dz*bend-dx*w*side);weights.push(t*t);const shade=.76+t*.24;rgb.push(color.r*shade,color.g*shade,color.b*shade);}
      if(segment<3){const b=base+segment*2;indices.push(b,b+2,b+1,b+1,b+2,b+3);}
    }
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  geometry.setAttribute('aWindWeight',new THREE.Float32BufferAttribute(weights,1));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}
export function addMeadowDetails(scene:THREE.Object3D,heightAt:(x:number,z:number)=>number,allowed:(x:number,z:number)=>boolean=()=>true,count=8700):void {
  const random=randomSequence(9331),chunks=new Map<string,{x:number;z:number;scale:number;angle:number}[]>();
  for(let placed=0,attempt=0;placed<count&&attempt<count*15;attempt++){
    const x=24+random()*258,z=20+random()*80;if(!allowed(x,z))continue;
    const key=Math.floor(x/28)+':'+Math.floor(z/28),list=chunks.get(key)??[];list.push({x,z,scale:.75+random()*.6,angle:random()*6.28});chunks.set(key,list);placed++;
  }
  addGrassChunks(scene,chunks,heightAt);
}
export function addGrassPatches(scene:THREE.Object3D,points:{x:number;z:number;scale:number;angle:number}[],heightAt:(x:number,z:number)=>number):void {
  const chunks=new Map<string,typeof points>();
  for(const point of points){const key=Math.floor(point.x/28)+':'+Math.floor(point.z/28),list=chunks.get(key)??[];list.push(point);chunks.set(key,list);}
  addGrassChunks(scene,chunks,heightAt);
}
function addGrassChunks(scene:THREE.Object3D,chunks:Map<string,{x:number;z:number;scale:number;angle:number}[]>,heightAt:(x:number,z:number)=>number):void {
  const geometry=grassTuftGeometry(),dummy=new THREE.Object3D();
  for(const points of chunks.values()){
    const mesh=new THREE.InstancedMesh(geometry,leafMaterial,points.length);
    points.forEach((p,i)=>{dummy.position.set(p.x,heightAt(p.x,p.z)+.025,p.z);dummy.rotation.y=p.angle;dummy.scale.setScalar(p.scale);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.userData.grassCount=points.length;mesh.receiveShadow=true;mesh.computeBoundingSphere();mesh.name='Geometric meadow patch';scene.add(mesh);
  }
}
export function addShrubInstances(scene:THREE.Object3D,positions:{x:number;y:number;z:number;scale:number}[]):void {
  if(!positions.length)return;
  const source=createShrub(),chunks=new Map<string,typeof positions>();
  for(const position of positions){const key=Math.floor(position.x/28)+':'+Math.floor(position.z/28),list=chunks.get(key)??[];list.push(position);chunks.set(key,list);}
  const dummy=new THREE.Object3D();
  for(const points of chunks.values()){
    const mesh=new THREE.InstancedMesh(source.geometry,source.material,points.length);mesh.userData.leafLod=source.userData.leafLod;
    points.forEach((p,i)=>{dummy.position.set(p.x,p.y,p.z);dummy.rotation.y=i*2.399;dummy.scale.set(p.scale*(1+(i%3)*.12),p.scale,p.scale*.85);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingSphere();mesh.name='Shrub planting patch';scene.add(mesh);
  }
}
