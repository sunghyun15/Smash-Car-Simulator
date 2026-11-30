import * as THREE from 'three';

/** Side-wall textures and window lights must never appear on the roof. */
export function addSolidRoofColor(material:THREE.MeshStandardMaterial,color:number):void {
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer);shader.uniforms.uSolidRoof={value:new THREE.Color(color)};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying float vRoofFace;').replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nvRoofFace=abs(objectNormal.y);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vRoofFace;uniform vec3 uSolidRoof;')
      .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,uSolidRoof,smoothstep(.55,.85,vRoofFace));')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=1.0-smoothstep(.55,.85,vRoofFace);');
  };
  material.customProgramCacheKey=()=>key+'-solid-roof-v1';
}
