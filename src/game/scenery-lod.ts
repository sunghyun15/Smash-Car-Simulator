import * as THREE from 'three';

/** Static scenery is checked four times per second; dense detail stays around the car. */
export class SceneryLod {
  private elapsed=0;
  private entries:{object:THREE.Object3D;center:THREE.Vector3;radius:number}[]=[];
  constructor(scene:THREE.Scene){
    scene.updateMatrixWorld(true);
    scene.traverse(object=>{
      if(!object.userData.lodDistance&&!object.userData.leafLod&&!object.userData.grassCount)return;
      const box=new THREE.Box3().setFromObject(object),sphere=box.getBoundingSphere(new THREE.Sphere());
      this.entries.push({object,center:sphere.center,radius:sphere.radius});
    });
  }
  update(dt:number,camera:THREE.Camera):void {
    this.elapsed-=dt;if(this.elapsed>0)return;this.elapsed=.25;
    for(const entry of this.entries){
      const object=entry.object,distance=camera.position.distanceTo(entry.center);
      if(object.userData.lodDistance)object.visible=distance-entry.radius<object.userData.lodDistance;
      if(object instanceof THREE.Mesh&&object.userData.leafLod){const {full,low}=object.userData.leafLod;object.geometry=distance<35?full:low;object.castShadow=distance-entry.radius<50;}
      if(object instanceof THREE.InstancedMesh&&object.userData.grassCount){
        const edgeDistance=Math.max(0,distance-entry.radius);
        object.count=Math.floor(object.userData.grassCount*(edgeDistance<30?1:edgeDistance<58?.55:edgeDistance<85?.22:0));
        object.visible=object.count>0;
      }
    }
  }
}
