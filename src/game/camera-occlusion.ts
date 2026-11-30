import * as THREE from 'three';
import {shouldSkipDeckOcclusion} from './rules';
import type {OccluderMeshEntry,SolidColliderBox,DestructibleProp} from './types';

/** Include freestanding canopies as well as registered building decks in camera visibility. */
export function registerOverheadOccluders(scene:THREE.Scene,entries:OccluderMeshEntry[],ceilings:SolidColliderBox[],props:DestructibleProp[],heightAt:(x:number,z:number)=>number):void {
  scene.updateMatrixWorld(true);const known=new Set(entries.map(e=>e.mesh)),owners=new Map(props.map(prop=>[prop.mesh,prop]));
  scene.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||object instanceof THREE.InstancedMesh||known.has(object)||!(object.material instanceof THREE.MeshStandardMaterial)||object.material.transparent||object.material.userData.natural||object.geometry.getAttribute('aWindWeight'))return;
    let prop:DestructibleProp|undefined;for(let parent:THREE.Object3D|null=object;parent;parent=parent.parent){prop=owners.get(parent as THREE.Group);if(prop)break;}
    if(prop?.isTree)return;
    const box=new THREE.Box3().setFromObject(object),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
    if(size.y>.8||size.x*size.z<3||box.min.y<heightAt(center.x,center.z)+1.25)return;
    const source=object.material,material=source.clone();material.onBeforeCompile=source.onBeforeCompile;material.customProgramCacheKey=source.customProgramCacheKey;object.material=material;object.userData.cameraOccluder=true;
    const bounds={minX:box.min.x,maxX:box.max.x,minY:box.min.y,maxY:box.max.y,minZ:box.min.z,maxZ:box.max.z};
    entries.push({mesh:object,material,bounds,isDeck:true,currentOpacity:1,targetOpacity:1,owner:prop?.mesh});ceilings.push(bounds);
    if(prop)(prop.occlusionBoxes??=[]).push(bounds);
  });
}

export function isObjectVisible(object:THREE.Object3D):boolean {
  for(let parent:THREE.Object3D|null=object;parent;parent=parent.parent)if(!parent.visible)return false;
  return true;
}

/** Fade each blocking layer far enough that stacked construction decks still reveal the car. */
export function updateOccluderOpacity(entry:OccluderMeshEntry,blocked:boolean,carY:number,dt:number):void {
  const visible=isObjectVisible(entry.owner??entry.mesh),skip=shouldSkipDeckOcclusion(entry.bounds.maxY,entry.isDeck,carY);
  entry.targetOpacity=visible&&!skip&&blocked?(entry.isDeck?.06:.24):1;
  const next=THREE.MathUtils.damp(entry.currentOpacity,entry.targetOpacity,18,dt);
  entry.currentOpacity=Math.abs(next-entry.targetOpacity)<.002?entry.targetOpacity:next;
  const transparent=entry.currentOpacity<.98;
  if(entry.material.transparent!==transparent){entry.material.transparent=transparent;entry.material.needsUpdate=true;}
  entry.material.opacity=entry.currentOpacity;entry.material.depthWrite=!transparent;
}
