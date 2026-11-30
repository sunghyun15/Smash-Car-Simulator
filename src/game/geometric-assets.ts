import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { styleSceneObject } from './scene-look';
import { CITY_SCALE } from './scale-config';
import type { DestructibleProp, FracturePieceTemplate, VehicleSpec } from './types';

type Kind='car'|'shop';
export interface GeometricPart {name:string;geometry:THREE.BufferGeometry;center:THREE.Vector3;color:number}
export interface GeometricAsset {geometry:THREE.BufferGeometry;bodyGeometry:THREE.BufferGeometry;parts:GeometricPart[]}
const paths={car:new URL('../assets/models/geometric-car.glb',import.meta.url).href,shop:new URL('../assets/models/geometric-shop.glb',import.meta.url).href};
const cache=new Map<Kind,Promise<GeometricAsset>>();
export const GEOMETRIC_WINDOW_GLOW={value:0};
const palette={body:0xd48665,glass:0x658b90,tire:0x394b4b,cream:0xe2d6ad,roof:0xb77c5d,wall:0xd3c4a4,foundation:0xabb6ad};

/** Flat color geometry and capped fragments are derived from the same generated mesh. */
export function prepareGeometricAsset(root:THREE.Object3D,kind:Kind):GeometricAsset {
  root.updateMatrixWorld(true);const sources:THREE.BufferGeometry[]=[];
  root.traverse(object=>{if(object instanceof THREE.Mesh){const g=object.geometry.index?object.geometry.toNonIndexed():object.geometry.clone();g.applyMatrix4(object.matrixWorld);for(const key of Object.keys(g.attributes))if(key!=='position')g.deleteAttribute(key);sources.push(g);}});
  const merged=mergeGeometries(sources,false)!;sources.forEach(g=>g.dispose());merged.computeBoundingBox();
  if(kind==='car'&&merged.boundingBox!.getSize(new THREE.Vector3()).x>merged.boundingBox!.getSize(new THREE.Vector3()).z)merged.rotateY(Math.PI/2);
  merged.computeBoundingBox();const box=merged.boundingBox!,size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),p=merged.getAttribute('position');
  for(let i=0;i<p.count;i++)p.setXYZ(i,(p.getX(i)-center.x)/size.x,(p.getY(i)-box.min.y)/size.y,(p.getZ(i)-center.z)/size.z);
  merged.computeVertexNormals();
  const colors:number[]=[],glows:number[]=[],bodyPositions:number[]=[],bodyColors:number[]=[],groups=new Map<string,{positions:number[];color:number}>(),normal=new THREE.Vector3(),point=new THREE.Vector3();
  for(let i=0;i<p.count;i+=3){
    const x=(p.getX(i)+p.getX(i+1)+p.getX(i+2))/3,y=(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3,z=(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3;
    normal.fromBufferAttribute(merged.getAttribute('normal'),i);let name='body',color=palette.body,glow=0;
    if(kind==='car'){
      if(y<.4&&Math.abs(x)>.31&&Math.abs(z)>.17){name='wheel-'+(x>0?'right':'left')+'-'+(z>0?'front':'rear');color=palette.tire;}
      else if(y>.72){name='roof';color=normal.y>.55?palette.cream:palette.body;}
      else if(y>.47){name='cabin-'+(x>0?'right':'left');color=Math.abs(normal.y)<.65?palette.glass:palette.body;}
      else if(z>.3){name='front';color=y>.22&&y<.45&&z>.44?palette.cream:palette.body;}
      else if(z<-.3){name='rear';color=palette.body;}
      else if(y<.17){name='chassis';color=palette.tire;}
      else name=x>0?'right-door':'left-door';
    }else{
      name=y>.63?'roof':Math.abs(x)>Math.abs(z)?(x>0?'right-wall':'left-wall'):(z>0?'front-wall':'rear-wall');color=y>.63?palette.roof:palette.wall;
      if(y<.09){name='foundation';color=palette.foundation;}
      const window=y>.23&&y<.56&&Math.abs(normal.y)<.45&&((Math.abs(z)>.27&&Math.abs(x)>.12&&Math.abs(x)<.4)||(Math.abs(x)>.32&&Math.abs(z)<.3));
      if(window){color=palette.glass;glow=1;}
      if(z>.3&&Math.abs(x)<.12&&y<.43)color=palette.glass;
      if(z>.32&&y>.48&&y<.66){name='awning';color=Math.floor((x+.5)*7)%2?palette.roof:palette.cream;}
    }
    const tint=new THREE.Color(color),group=groups.get(name)??{positions:[],color};
    for(let j=0;j<3;j++){
      point.fromBufferAttribute(p,i+j);group.positions.push(point.x,point.y,point.z);colors.push(tint.r,tint.g,tint.b);glows.push(glow);
      if(!name.startsWith('wheel-')){bodyPositions.push(point.x,point.y,point.z);bodyColors.push(tint.r,tint.g,tint.b);}
    }
    groups.set(name,group);
  }
  merged.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));merged.setAttribute('aWindowGlow',new THREE.Float32BufferAttribute(glows,1));merged.computeBoundingSphere();
  const bodyGeometry=new THREE.BufferGeometry();bodyGeometry.setAttribute('position',new THREE.Float32BufferAttribute(bodyPositions,3));bodyGeometry.setAttribute('color',new THREE.Float32BufferAttribute(bodyColors,3));bodyGeometry.computeVertexNormals();
  const parts:GeometricPart[]=[];
  for(const [name,group] of groups){
    if(group.positions.length<18)continue;
    const unique=new Map<string,THREE.Vector3>();for(let i=0;i<group.positions.length;i+=3){const point=new THREE.Vector3().fromArray(group.positions,i);unique.set(point.toArray().map(v=>Math.round(v*1e4)).join(':'),point);}
    const points=[...unique.values()],bounds=new THREE.Box3().setFromPoints(points),extent=bounds.getSize(new THREE.Vector3());
    const capNormal=new THREE.Vector3().subVectors(points[1]??new THREE.Vector3(1,0,0),points[0]).cross(new THREE.Vector3().subVectors(points[2]??new THREE.Vector3(0,1,0),points[0])).normalize();if(capNormal.lengthSq()<.01)capNormal.set(0,1,0);for(const point of [...points])points.push(point.clone().addScaledVector(capNormal,.008));
    if(points.length<4)continue;const geometry=new ConvexGeometry(points),partCenter=bounds.getCenter(new THREE.Vector3());geometry.translate(-partCenter.x,-partCenter.y,-partCenter.z);geometry.computeBoundingSphere();parts.push({name,geometry,center:partCenter,color:group.color});
  }
  return {geometry:merged,bodyGeometry,parts};
}

export function loadGeometricAsset(kind:Kind):Promise<GeometricAsset>{
  if(!cache.has(kind))cache.set(kind,new GLTFLoader().loadAsync(paths[kind]).then(gltf=>prepareGeometricAsset(gltf.scene,kind)));
  return cache.get(kind)!;
}
export function flatModelMaterial(windows=false):THREE.MeshStandardMaterial{
  const material=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.84,metalness:.02,flatShading:true});material.userData.keepColor=true;
  if(windows){
    material.emissive.setHex(0xffcf93);material.emissiveIntensity=1;
    material.onBeforeCompile=shader=>{shader.uniforms.uGeometryNight=GEOMETRIC_WINDOW_GLOW;shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float aWindowGlow;varying float vWindowGlow;').replace('#include <begin_vertex>','#include <begin_vertex>\nvWindowGlow=aWindowGlow;');shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vWindowGlow;uniform float uGeometryNight;').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=vWindowGlow*uGeometryNight;');};
    material.customProgramCacheKey=()=>'geometric-window-glow-v1';
  }
  return material;
}
function disposed(object:THREE.Object3D):boolean{let current:THREE.Object3D|null=object;while(current){if(current.userData.disposed)return true;current=current.parent;}return false;}
const fragmentMaterials=new Map<number,THREE.MeshStandardMaterial>();
function fragmentMaterial(color:number){if(!fragmentMaterials.has(color))fragmentMaterials.set(color,new THREE.MeshStandardMaterial({color,roughness:.86,flatShading:true}));return fragmentMaterials.get(color)!;}
export function assetFractureParts(asset:GeometricAsset,size:THREE.Vector3,halfH:number,scale=1):FracturePieceTemplate[]{
  return asset.parts.map(part=>({geometry:part.geometry.clone().scale(size.x,size.y,size.z),material:fragmentMaterial(part.color),localPos:[part.center.x*size.x*scale,(part.center.y*size.y-halfH)*scale,part.center.z*size.z*scale],localRot:[0,0,0],localScale:[scale,scale,scale]}));
}
const collisionTemplates=new WeakMap<THREE.BufferGeometry,{vertices:THREE.Vector3[];faces:number[][]}>();
export function installGeometricCollider(body:CANNON.Body,asset:GeometricAsset,size:THREE.Vector3,halfH:number,scale=1):void {
  const world=body.world;world?.removeBody(body);
  for(const shape of [...body.shapes])body.removeShape(shape);
  for(const part of asset.parts){
    if(!collisionTemplates.has(part.geometry)){
      const positions=part.geometry.getAttribute('position'),support=new Map<string,THREE.Vector3>();
      for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
        if(x===0&&y===0&&z===0)continue;let best=-Infinity,point=new THREE.Vector3();
        for(let i=0;i<positions.count;i++){const dot=positions.getX(i)*x+positions.getY(i)*y+positions.getZ(i)*z;if(dot>best){best=dot;point.fromBufferAttribute(positions,i);}}
        support.set(point.toArray().map(v=>Math.round(v*1e6)).join(':'),point.clone());
      }
      const hull=new ConvexGeometry([...support.values()]),p=hull.getAttribute('position'),vertices:THREE.Vector3[]=[],faces:number[][]=[],indices=new Map<string,number>();
      for(let i=0;i<p.count;i+=3){const face:number[]=[];for(let j=0;j<3;j++){const v=new THREE.Vector3().fromBufferAttribute(p,i+j),key=v.toArray().map(n=>Math.round(n*1e6)).join(':');if(!indices.has(key)){indices.set(key,vertices.length);vertices.push(v);}face.push(indices.get(key)!);}faces.push(face);}
      collisionTemplates.set(part.geometry,{vertices,faces});hull.dispose();
    }
    const template=collisionTemplates.get(part.geometry)!;
    if(template.vertices.length<4)continue;
    const shape=new CANNON.ConvexPolyhedron({vertices:template.vertices.map(v=>new CANNON.Vec3(v.x*size.x*scale,v.y*size.y*scale,v.z*size.z*scale)),faces:template.faces});
    body.addShape(shape,new CANNON.Vec3(part.center.x*size.x*scale,(part.center.y*size.y-halfH)*scale,part.center.z*size.z*scale));
  }
  body.updateMassProperties();body.updateBoundingRadius();body.aabbNeedsUpdate=true;body.updateAABB();world?.addBody(body);
}
export function applyGeometricProp(prop:DestructibleProp,kind:Kind):void {
  if(typeof document==='undefined')return;
  const size=kind==='car'?new THREE.Vector3(1.86,1.48,3.92):new THREE.Vector3(7,6.4,6);
  loadGeometricAsset(kind).then(asset=>{
    if(disposed(prop.mesh))return;const content=prop.mesh.children[0] as THREE.Group,mesh=new THREE.Mesh(asset.geometry.clone().scale(size.x,size.y,size.z),flatModelMaterial(kind==='shop'));
    mesh.castShadow=mesh.receiveShadow=true;content.clear();content.add(mesh);styleSceneObject(mesh);
    prop.parts=assetFractureParts(asset,size,kind==='car'?.74:3.2,CITY_SCALE);
    if(kind==='shop')installGeometricCollider(prop.body,asset,size,3.2,CITY_SCALE);
    if(import.meta.env.DEV)document.body.dataset['geometric'+(kind==='car'?'Cars':'Shops')]='ready';
  }).catch(()=>{});
}

export function applyGeometricPlayer(group:THREE.Group,spec:VehicleSpec):void {
  if(typeof document==='undefined')return;
  loadGeometricAsset('car').then(asset=>{
    if(disposed(group))return;for(const child of [...group.children]){
      if(child instanceof THREE.Mesh&&(child.material instanceof THREE.MeshBasicMaterial||(child.material instanceof THREE.MeshStandardMaterial&&child.material.emissiveIntensity>1)))continue;
      child.removeFromParent();
    }
    const [w,h,l]=spec.chassisSize,mesh=new THREE.Mesh(asset.bodyGeometry.clone().scale(w,h*1.95,l),flatModelMaterial());mesh.position.y=-spec.wheelRadius-spec.suspensionRestLength*.9;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);styleSceneObject(mesh);
    if(import.meta.env.DEV)document.body.dataset.geometricPlayer='ready';
  }).catch(()=>{});
}
export function applyGeometricTraffic(group:THREE.Group,wheels:THREE.Object3D[]):void {
  if(typeof document==='undefined')return;
  loadGeometricAsset('car').then(asset=>{
    if(disposed(group))return;const shadow=group.children.find(child=>child instanceof THREE.Mesh&&child.material instanceof THREE.MeshBasicMaterial);group.clear();if(shadow)group.add(shadow);
    const mesh=new THREE.Mesh(asset.geometry.clone().scale(1.86,1.48,3.92),flatModelMaterial());mesh.position.y=-.52;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);wheels.length=0;styleSceneObject(mesh);
  }).catch(()=>{});
}

export function createGeometricHouse(x:number,y:number,z:number,w:number,h:number,d:number,onReady?:(asset:GeometricAsset)=>void):THREE.Mesh {
  const geometry=new THREE.BoxGeometry(w,h,d).toNonIndexed(),colors:number[]=[],normal=geometry.getAttribute('normal');
  for(let i=0;i<normal.count;i++){const color=new THREE.Color(normal.getY(i)>.5?palette.roof:palette.wall);colors.push(color.r,color.g,color.b);}
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.setAttribute('aWindowGlow',new THREE.Float32BufferAttribute(new Float32Array(normal.count),1));
  const mesh=new THREE.Mesh(geometry,flatModelMaterial(true));mesh.position.set(x,y+h/2,z);mesh.castShadow=mesh.receiveShadow=true;
  if(typeof document!=='undefined')loadGeometricAsset('shop').then(asset=>{if(disposed(mesh))return;mesh.geometry=asset.geometry.clone().scale(w,h,d).translate(0,-h/2,0);onReady?.(asset);if(import.meta.env.DEV)document.body.dataset.geometricHouses='ready';}).catch(()=>{});
  return mesh;
}
