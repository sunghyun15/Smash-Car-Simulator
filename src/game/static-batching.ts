import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge fixed opaque scenery by material and neighborhood; movable/fading objects stay separate. */
export function batchStaticScenery(scene:THREE.Scene,excludedRoots:Set<THREE.Object3D>,fading:Set<THREE.Object3D>):void {
  scene.updateMatrixWorld(true);
  const batches=new Map<string,{material:THREE.MeshStandardMaterial;meshes:THREE.Mesh[];owner?:THREE.Object3D}>();
  function visit(object:THREE.Object3D,owner?:THREE.Object3D){
    if(!object.visible||excludedRoots.has(object)||object.userData.dynamicAsset)return;
    if(object.userData.demolitionRoot)owner=object;
    if(object instanceof THREE.Mesh&&!(object instanceof THREE.InstancedMesh)&&!fading.has(object)&&object.material instanceof THREE.MeshStandardMaterial){
      const material=object.material,geometry=object.geometry;
      if(!material.transparent&&!material.userData.nightLight&&!geometry.getAttribute('aWindWeight')&&geometry.getAttribute('position').count<6000){
        const center=new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
        const signature=[owner?.uuid,Math.floor(center.x/56),Math.floor(center.z/56),material.color.getHex(),material.emissive.getHex(),material.roughness,material.metalness,material.map?.uuid,material.bumpMap?.uuid,material.normalMap?.uuid,material.side,material.userData.keepColor,material.customProgramCacheKey(),object.castShadow,object.receiveShadow,Object.keys(geometry.attributes).join(',')].join('|');
        const batch=batches.get(signature)??{material,meshes:[],owner};batch.meshes.push(object);batches.set(signature,batch);
      }
    }
    for(const child of object.children)visit(child,owner);
  }
  for(const object of scene.children)visit(object);
  for(const {material,meshes,owner} of batches.values()){
    if(meshes.length<3)continue;
    const inverse=owner?owner.matrixWorld.clone().invert():new THREE.Matrix4();
    const pieces=meshes.map(mesh=>{const geometry=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld));return geometry;});
    const geometry=mergeGeometries(pieces,false);pieces.forEach(piece=>piece.dispose());if(!geometry)continue;
    const merged=new THREE.Mesh(geometry,material);merged.castShadow=meshes[0].castShadow;merged.receiveShadow=meshes[0].receiveShadow;merged.name='Batched fixed scenery';
    merged.userData.lodDistance=135;(owner??scene).add(merged);for(const mesh of meshes)mesh.removeFromParent();
  }
}
