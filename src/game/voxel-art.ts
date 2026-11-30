import * as THREE from 'three';

const geometryCache=new WeakMap<THREE.BufferGeometry,Map<string,THREE.BufferGeometry>>();
const materialCache=new WeakMap<THREE.Material,THREE.Material>();
const fractureSources=new WeakMap<THREE.Mesh,THREE.BufferGeometry>();
export const fractureSourceGeometry=(mesh:THREE.Mesh)=>fractureSources.get(mesh)??mesh.geometry;
export const voxelStats={geometries:0,cells:0};

/** Bake solid cells, then greedily join their exposed faces. No block physics is created. */
export function voxelGeometry(source:THREE.BufferGeometry,cell=.28,maxAxis=40):THREE.BufferGeometry {
  if(source.userData.voxel||source.getAttribute('aWindWeight')||!source.getAttribute('position'))return source;
  const cached=geometryCache.get(source)??new Map<string,THREE.BufferGeometry>();geometryCache.set(source,cached);
  const key=cell+':'+maxAxis;if(cached.has(key))return cached.get(key)!;
  source.computeBoundingBox();const bounds=source.boundingBox!,size=bounds.getSize(new THREE.Vector3());
  const smallest=Math.min(size.x,size.y,size.z),largest=Math.max(size.x,size.y,size.z);
  if(smallest<.008||largest>260||source.getAttribute('position').count>18000)return source;
  const step=Math.max(largest/maxAxis,Math.min(cell,smallest/1.5));
  const dims=[size.x,size.y,size.z].map(v=>{
    const count=Math.max(1,Math.ceil(v/step));
    // Keep a sample on the centre of thin tapered poles; an even grid can miss their entire upper half.
    const tapered=['CylinderGeometry','ConeGeometry','TubeGeometry','LatheGeometry'].includes(source.type);
    return tapered&&largest>smallest*6&&v<largest/4&&count%2===0?count+1:count;
  }),[nx,ny,nz]=dims;
  const center=bounds.getCenter(new THREE.Vector3()),origin=[center.x-nx*step/2,center.y-ny*step/2,center.z-nz*step/2];
  const p=source.getAttribute('position'),index=source.index,hits:Array<number[]|undefined>=new Array(nx*ny);
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let triangle=0;triangle<(index?.count??p.count);triangle+=3){
    a.fromBufferAttribute(p,index?index.getX(triangle):triangle);b.fromBufferAttribute(p,index?index.getX(triangle+1):triangle+1);c.fromBufferAttribute(p,index?index.getX(triangle+2):triangle+2);
    const denominator=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);if(Math.abs(denominator)<1e-9)continue;
    const x0=Math.max(0,Math.ceil((Math.min(a.x,b.x,c.x)-origin[0])/step-.5)),x1=Math.min(nx-1,Math.floor((Math.max(a.x,b.x,c.x)-origin[0])/step-.5));
    const y0=Math.max(0,Math.ceil((Math.min(a.y,b.y,c.y)-origin[1])/step-.5)),y1=Math.min(ny-1,Math.floor((Math.max(a.y,b.y,c.y)-origin[1])/step-.5));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const px=origin[0]+(x+.5)*step,py=origin[1]+(y+.5)*step;
      const u=((b.y-c.y)*(px-c.x)+(c.x-b.x)*(py-c.y))/denominator,v=((c.y-a.y)*(px-c.x)+(a.x-c.x)*(py-c.y))/denominator;
      if(u<-.00001||v<-.00001||u+v>1.00001)continue;
      const column=x+nx*y;const list=hits[column]??[];list.push(u*a.z+v*b.z+(1-u-v)*c.z);hits[column]=list;
    }
  }
  const cells=new Uint8Array(nx*ny*nz);let filled=0;
  const at=(x:number,y:number,z:number)=>x+nx*(y+ny*z);
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const column=hits[x+nx*y];if(!column)continue;column.sort((a,b)=>a-b);
    const edges=column.filter((z,i)=>i===0||Math.abs(z-column[i-1])>step*.0001);
    for(let e=0;e+1<edges.length;e+=2){
      const z0=Math.max(0,Math.ceil((edges[e]-origin[2])/step-.5-.0001)),z1=Math.min(nz-1,Math.floor((edges[e+1]-origin[2])/step-.5+.0001));
      for(let z=z0;z<=z1;z++){cells[at(x,y,z)]=1;filled++;}
    }
  }
  if(!filled)return source;
  const position:number[]=[],normal:number[]=[],uv:number[]=[],coordinates:number[]=[],colors:number[]=[];
  const sourceColor=source.getAttribute('color');
  const occupied=(v:number[])=>v.every((n,i)=>n>=0&&n<dims[i])&&cells[at(v[0],v[1],v[2])]!==0;
  for(let d=0;d<3;d++){
    const u=(d+1)%3,v=(d+2)%3,width=dims[u],height=dims[v],mask=new Int8Array(width*height);
    for(let slice=-1;slice<dims[d];slice++){
      for(let j=0;j<height;j++)for(let i=0;i<width;i++){
        const a=[0,0,0],b=[0,0,0];a[d]=slice;b[d]=slice+1;a[u]=b[u]=i;a[v]=b[v]=j;
        const front=occupied(a),back=occupied(b);mask[i+j*width]=front===back?0:front?1:-1;
      }
      for(let j=0;j<height;j++)for(let i=0;i<width;){
        const sign=mask[i+j*width];if(!sign){i++;continue;}
        let w=1,h=1;while(i+w<width&&mask[i+w+j*width]===sign)w++;
        outer:while(j+h<height){for(let k=0;k<w;k++)if(mask[i+k+(j+h)*width]!==sign)break outer;h++;}
        const start=[0,0,0];start[d]=slice+1;start[u]=i;start[v]=j;
        const corners=Array.from({length:4},()=>start.slice());corners[1][u]+=w;corners[2][u]+=w;corners[2][v]+=h;corners[3][v]+=h;
        const order=sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2];
        for(const corner of order){
          // Keep outer cells inside the source bounds so layered windows and fascia never coincide.
          const q=corners[corner],xyz=q.map((n,axis)=>Math.max(bounds.min.getComponent(axis),Math.min(bounds.max.getComponent(axis),origin[axis]+n*step)));position.push(...xyz);
          const n=[0,0,0];n[d]=sign;normal.push(...n);coordinates.push(...q);
          uv.push((xyz[d===0?2:0]-bounds.min.getComponent(d===0?2:0))/size.getComponent(d===0?2:0),(xyz[d===1?2:1]-bounds.min.getComponent(d===1?2:1))/size.getComponent(d===1?2:1));
          if(sourceColor){
            let closest=0,distance=Infinity;for(let k=0;k<p.count;k++){const value=(p.getX(k)-xyz[0])**2+(p.getY(k)-xyz[1])**2+(p.getZ(k)-xyz[2])**2;if(value<distance){distance=value;closest=k;}}
            colors.push(sourceColor.getX(closest),sourceColor.getY(closest),sourceColor.getZ(closest));
          }
        }
        for(let y=0;y<h;y++)for(let x=0;x<w;x++)mask[i+x+(j+y)*width]=0;i+=w;
      }
    }
  }
  const result=new THREE.BufferGeometry();result.setAttribute('position',new THREE.Float32BufferAttribute(position,3));result.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  result.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));result.setAttribute('aVoxelCoord',new THREE.Float32BufferAttribute(coordinates,3));
  if(colors.length)result.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  result.userData.voxel=true;result.computeBoundingSphere();cached.set(key,result);voxelStats.geometries++;voxelStats.cells+=filled;return result;
}

export const convertedVoxelMaterial=(material:THREE.Material):THREE.Material=>materialCache.get(material)??material;

function voxelMaterial(source:THREE.Material):THREE.Material {
  if(source.userData.voxelMaterial)return source;
  if(!(source instanceof THREE.MeshStandardMaterial))return source;
  const existing=materialCache.get(source);if(existing)return existing;
  const material=source.clone(),previous=source.onBeforeCompile,key=source.customProgramCacheKey();
  material.userData.voxelMaterial=true;material.flatShading=true;
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 aVoxelCoord;varying vec2 vVoxelFace;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvVoxelFace=abs(objectNormal.y)>.5?aVoxelCoord.xz:abs(objectNormal.x)>.5?aVoxelCoord.zy:aVoxelCoord.xy;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vVoxelFace;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 voxelCell=floor(vVoxelFace+.0001),edgeDistance=min(fract(vVoxelFace+.0001),1.0-fract(vVoxelFace+.0001));
        float voxelTint=fract(sin(dot(voxelCell,vec2(12.9898,78.233)))*43758.5453);
        float voxelEdge=1.0-smoothstep(0.0,max(.012,max(fwidth(vVoxelFace.x),fwidth(vVoxelFace.y))*.65),min(edgeDistance.x,edgeDistance.y));
        diffuseColor.rgb*=.96+voxelTint*.065-voxelEdge*.025;`);
  };
  material.customProgramCacheKey=()=>key+'-greedy-voxel-v1';materialCache.set(source,material);return material;
}

/** Natural meshes, water, readable decals and the continuous road surface are kept intact. */
export function voxelizeObject(root:THREE.Object3D,cell=.28):void {
  function visit(object:THREE.Object3D){
    if(object.userData.natural||object.userData.noVoxel)return;
    if(object instanceof THREE.Mesh&&object.material instanceof THREE.MeshStandardMaterial&&!object.material.transparent&&!object.material.userData.natural){
      if(!object.geometry.getAttribute('aWindWeight')&&!['IcosahedronGeometry','DodecahedronGeometry'].includes(object.geometry.type)){
        const geometry=voxelGeometry(object.geometry,cell);
        if(geometry.userData.voxel){if(object.userData.cameraOccluder&&!fractureSources.has(object))fractureSources.set(object,object.geometry);object.geometry=geometry;object.material=voxelMaterial(object.material);}
      }
    }
    for(const child of object.children)visit(child);
  }
  visit(root);
}
