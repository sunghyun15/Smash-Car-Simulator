import * as THREE from 'three';
import type {DestructibleProp} from './types';

/** Fixed breakable fixtures share draw calls; only changed visibility updates an instance. */
export class FixtureBatcher {
  private entries:{prop:DestructibleProp;mesh:THREE.InstancedMesh;index:number;matrix:THREE.Matrix4;shown:boolean}[]=[];
  private zero=new THREE.Matrix4().makeScale(0,0,0);
  constructor(scene:THREE.Scene,props:DestructibleProp[]){
    scene.updateMatrixWorld(true);
    const groups=new Map<string,{geometry:THREE.BufferGeometry;material:THREE.Material;parts:{prop:DestructibleProp;source:THREE.Mesh;matrix:THREE.Matrix4}[]}>();
    for(const prop of props){
      if(!prop.mesh.userData.dynamicAsset||prop.isPhysicsToy)continue;
      prop.mesh.traverse(object=>{
        if(!(object instanceof THREE.Mesh)||object instanceof THREE.InstancedMesh||Array.isArray(object.material)||object.userData.cameraOccluder)return;
        const position=object.getWorldPosition(new THREE.Vector3()),key=[object.geometry.uuid,object.material.uuid,Math.floor(position.x/44),Math.floor(position.z/44),object.castShadow,object.receiveShadow].join('|');
        const group=groups.get(key)??{geometry:object.geometry,material:object.material,parts:[] as {prop:DestructibleProp;source:THREE.Mesh;matrix:THREE.Matrix4}[]};group.parts.push({prop,source:object,matrix:object.matrixWorld.clone()});groups.set(key,group);
      });
    }
    for(const group of groups.values()){
      if(group.parts.length<3)continue;
      const mesh=new THREE.InstancedMesh(group.geometry,group.material,group.parts.length);mesh.name='Batched breakable fixtures';mesh.castShadow=group.parts[0].source.castShadow;mesh.receiveShadow=group.parts[0].source.receiveShadow;mesh.userData.lodDistance=135;
      if(group.parts[0].source.userData.leafLod)mesh.userData.leafLod=group.parts[0].source.userData.leafLod;
      group.parts.forEach((part,index)=>{mesh.setMatrixAt(index,part.matrix);part.source.visible=false;this.entries.push({prop:part.prop,mesh,index,matrix:part.matrix,shown:true});});
      mesh.computeBoundingSphere();scene.add(mesh);
    }
  }
  update():void {
    for(const entry of this.entries){const shown=entry.prop.mesh.visible&&!entry.prop.smashed;if(shown===entry.shown)continue;entry.shown=shown;entry.mesh.setMatrixAt(entry.index,shown?entry.matrix:this.zero);entry.mesh.instanceMatrix.needsUpdate=true;}
  }
}
