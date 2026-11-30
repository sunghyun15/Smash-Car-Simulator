import * as THREE from 'three';
import {LAKE,LAKE_WATER_Y,lakeEdge} from './park-layout';

/** Interior rings keep animated water from becoming a few large triangular planes. */
export function createLakeSurface():THREE.Mesh {
  const segments=160,rings=20,positions:number[]=[LAKE.x,0,LAKE.z],radii:number[]=[0],indices:number[]=[];
  for(let ring=1;ring<=rings;ring++)for(let i=0;i<segments;i++){
    const radius=ring/rings,[x,z]=lakeEdge(i/segments*Math.PI*2);positions.push(LAKE.x+(x-LAKE.x)*radius,0,LAKE.z+(z-LAKE.z)*radius);radii.push(radius);
  }
  for(let i=0;i<segments;i++)indices.push(0,1+(i+1)%segments,1+i);
  for(let ring=1;ring<rings;ring++)for(let i=0;i<segments;i++){
    const a=1+(ring-1)*segments+i,b=1+(ring-1)*segments+(i+1)%segments,c=a+segments,d=b+segments;indices.push(a,b,c,b,d,c);
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('aLakeRadius',new THREE.Float32BufferAttribute(radii,1));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();
  const time={value:0},material=new THREE.MeshPhysicalMaterial({color:0x619f9e,roughness:.28,metalness:0,clearcoat:.3,clearcoatRoughness:.3,transparent:true,opacity:.65,depthWrite:false});material.userData.keepColor=true;
  material.onBeforeCompile=shader=>{
    shader.uniforms.uLakeTime=time;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uLakeTime;attribute float aLakeRadius;varying vec2 vLakePosition;varying float vLakeRadius;').replace('#include <begin_vertex>',`#include <begin_vertex>
      vLakePosition=position.xz;vLakeRadius=aLakeRadius;
      float lakeWave=sin(position.x*.21+uLakeTime*.7)*cos(position.z*.32+uLakeTime*.45)*.035+sin((position.x+position.z)*.37-uLakeTime*.4)*.012;
      transformed.y+=lakeWave*(1.0-smoothstep(.86,1.0,aLakeRadius));`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uLakeTime;varying vec2 vLakePosition;varying float vLakeRadius;').replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      float diagonal=.00444*cos((vLakePosition.x+vLakePosition.y)*.37-uLakeTime*.4);
      float sx=.00735*cos(vLakePosition.x*.21+uLakeTime*.7)*cos(vLakePosition.y*.32+uLakeTime*.45)+diagonal;
      float sz=-.0112*sin(vLakePosition.x*.21+uLakeTime*.7)*sin(vLakePosition.y*.32+uLakeTime*.45)+diagonal;
      normal=normalize(mat3(viewMatrix)*vec3(-sx,1.0,-sz));`).replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=1.0-smoothstep(.985,1.0,vLakeRadius);');
  };
  material.customProgramCacheKey=()=> 'natural-lake-ripples-v2';
  const mesh=new THREE.Mesh(geometry,material);mesh.name='Natural lake water';mesh.position.y=LAKE_WATER_Y;mesh.receiveShadow=true;mesh.renderOrder=3;mesh.userData.natural=true;mesh.onBeforeRender=()=>{time.value=performance.now()/1000;};return mesh;
}
