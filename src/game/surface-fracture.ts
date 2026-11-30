import * as THREE from 'three';
import {fractureSourceGeometry} from './voxel-art';
import type {FracturePieceTemplate} from './types';

type Vertex=number[]; // position, normal, UV, voxel coordinates, color
interface Panel {vertices:number[];area:number;material:THREE.Material;roof:boolean}
const debrisMaterials=new WeakMap<THREE.Material,THREE.Material>();

function debrisMaterial(source:THREE.Material):THREE.Material {
  let material=debrisMaterials.get(source);
  if(!material){
    material=source.clone();material.side=THREE.DoubleSide;
    // Camera fades apply to the intact structure, not to its detached debris.
    material.opacity=1;material.transparent=false;material.depthWrite=true;
    // Preserve voxel and atmosphere hooks; the particle pool must not wrap them twice.
    material.onBeforeCompile=source.onBeforeCompile;
    const key=source.customProgramCacheKey();material.customProgramCacheKey=()=>key+'-surface-debris';
    material.userData.styledDebris=true;debrisMaterials.set(source,material);
  }
  return material;
}

function clip(vertices:Vertex[],axis:number,edge:number,keepAbove:boolean):Vertex[] {
  const result:Vertex[]=[];
  for(let i=0;i<vertices.length;i++){
    const a=vertices[i],b=vertices[(i+1)%vertices.length],insideA=keepAbove?a[axis]>=edge:a[axis]<=edge,insideB=keepAbove?b[axis]>=edge:b[axis]<=edge;
    if(insideA)result.push(a);
    if(insideA!==insideB){const t=(edge-a[axis])/(b[axis]-a[axis]);result.push(a.map((value,j)=>value+(b[j]-value)*t));}
  }
  return result;
}

/** Cut the actual exterior triangles into planar sections, retaining UVs and sloping roofs. */
export function fractureSurfaces(meshes:THREE.Mesh[],origin:THREE.Vector3,budget=54):FracturePieceTemplate[] {
  const sources=meshes.map(mesh=>({mesh,geometry:fractureSourceGeometry(mesh)}));
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),ab=new THREE.Vector3(),ac=new THREE.Vector3(),face=new THREE.Vector3();
  let totalArea=0;
  for(const {mesh,geometry} of sources){
    const p=geometry.getAttribute('position'),idx=geometry.index;
    for(let i=0;i<(idx?.count??p.count);i+=3){a.fromBufferAttribute(p,idx?idx.getX(i):i).applyMatrix4(mesh.matrixWorld);b.fromBufferAttribute(p,idx?idx.getX(i+1):i+1).applyMatrix4(mesh.matrixWorld);c.fromBufferAttribute(p,idx?idx.getX(i+2):i+2).applyMatrix4(mesh.matrixWorld);totalArea+=ab.subVectors(b,a).cross(ac.subVectors(c,a)).length()*.5;}
  }
  const cell=Math.max(.8,Math.sqrt(totalArea/Math.max(12,budget*.72))),panels=new Map<string,Panel>();
  for(const {mesh,geometry} of sources){
    const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv'),voxel=geometry.getAttribute('aVoxelCoord'),color=geometry.getAttribute('color'),idx=geometry.index;
    const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld),materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    for(let i=0;i<(idx?.count??p.count);i+=3){
      const materialIndex=Array.isArray(mesh.material)?geometry.groups.find(group=>i>=group.start&&i<group.start+group.count)?.materialIndex??0:0;
      const material=materials[materialIndex];if(!material)continue;
      const roof=material.userData.fractureRole==='roof';
      const vertices:Vertex[]=[];
      for(let k=0;k<3;k++){
        const index=idx?idx.getX(i+k):i+k;
        a.fromBufferAttribute(p,index).applyMatrix4(mesh.matrixWorld).sub(origin);
        b.set(n?.getX(index)??0,n?.getY(index)??1,n?.getZ(index)??0).applyMatrix3(normalMatrix).normalize();
        vertices.push([a.x,a.y,a.z,b.x,b.y,b.z,uv?.getX(index)??0,uv?.getY(index)??0,voxel?.getX(index)??p.getX(index)/.28,voxel?.getY(index)??p.getY(index)/.28,voxel?.getZ(index)??p.getZ(index)/.28,color?.getX(index)??1,color?.getY(index)??1,color?.getZ(index)??1]);
      }
      a.fromArray(vertices[0]);b.fromArray(vertices[1]);c.fromArray(vertices[2]);face.crossVectors(ab.subVectors(b,a),ac.subVectors(c,a));
      if(face.lengthSq()<1e-10)continue;face.normalize();
      // Ignore the narrow bevels; large facade and roof faces supply the readable debris.
      const dominant=[Math.abs(face.x),Math.abs(face.y),Math.abs(face.z)],axis=dominant.indexOf(Math.max(...dominant));
      if(roof&&face.y<.15)continue;
      const u=(axis+1)%3,v=(axis+2)%3,normalKey=face.toArray().map(value=>Math.round(value*20)).join(','),plane=Math.round(face.dot(a)/.035);
      const u0=Math.floor(Math.min(...vertices.map(value=>value[u]))/cell),u1=Math.floor(Math.max(...vertices.map(value=>value[u]))/cell);
      const v0=Math.floor(Math.min(...vertices.map(value=>value[v]))/cell),v1=Math.floor(Math.max(...vertices.map(value=>value[v]))/cell);
      for(let x=u0;x<=u1;x++)for(let y=v0;y<=v1;y++){
        let polygon=clip(vertices,u,x*cell,true);polygon=clip(polygon,u,(x+1)*cell,false);polygon=clip(polygon,v,y*cell,true);polygon=clip(polygon,v,(y+1)*cell,false);if(polygon.length<3)continue;
        const key=[material.uuid,normalKey,plane,x,y].join('|'),panel=panels.get(key)??{vertices:[],area:0,material,roof};
        for(let k=1;k<polygon.length-1;k++){
          a.fromArray(polygon[0]);b.fromArray(polygon[k]);c.fromArray(polygon[k+1]);const area=ab.subVectors(b,a).cross(ac.subVectors(c,a)).length()*.5;if(area<1e-6)continue;
          panel.area+=area;panel.vertices.push(...polygon[0],...polygon[k],...polygon[k+1]);
        }
        panels.set(key,panel);
      }
    }
  }
  const sorted=[...panels.values()].filter(panel=>panel.area>.035).sort((a,b)=>b.area-a.area);
  const roofs=sorted.filter(panel=>panel.roof).slice(0,12),chosen=[...roofs,...sorted.filter(panel=>!roofs.includes(panel)).slice(0,budget-roofs.length)];
  return chosen.map(panel=>{
    const geometry=new THREE.BufferGeometry(),position:number[]=[],normal:number[]=[],uv:number[]=[],voxel:number[]=[],color:number[]=[];
    for(let i=0;i<panel.vertices.length;i+=14){position.push(...panel.vertices.slice(i,i+3));normal.push(...panel.vertices.slice(i+3,i+6));uv.push(...panel.vertices.slice(i+6,i+8));voxel.push(...panel.vertices.slice(i+8,i+11));color.push(...panel.vertices.slice(i+11,i+14));}
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setAttribute('aVoxelCoord',new THREE.Float32BufferAttribute(voxel,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
    geometry.computeBoundingBox();const center=geometry.boundingBox!.getCenter(new THREE.Vector3());geometry.translate(-center.x,-center.y,-center.z);geometry.computeBoundingSphere();geometry.userData.fractureRole=panel.roof?'roof':'wall';
    return {geometry,material:debrisMaterial(panel.material),localPos:center.toArray() as [number,number,number],localRot:[0,0,0],localScale:[1,1,1],mass:Math.max(12,Math.min(110,panel.area*(panel.roof?6:11)))};
  });
}
