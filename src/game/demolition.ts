import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {segmentBoxHitFraction} from './rules';
import type {DemolitionBuilding,FracturePieceTemplate} from './types';
import {fractureSurfaces} from './surface-fracture';

/** Intact structures stay fixed; only a bounded set of visual sections becomes debris. */
export class BuildingDemolition {
  enabled=false;
  revision=0;
  constructor(private world:CANNON.World,readonly buildings:DemolitionBuilding[],private onCollapse:(building:DemolitionBuilding,speed:number)=>void){}
  impact(body:CANNON.Body,radius:number,dt:number,halfLength=radius):boolean {
    if(!this.enabled)return false;
    const speed=Math.hypot(body.velocity.x,body.velocity.z);if(speed<5)return false;
    const p=body.position,q=body.quaternion,fx=2*(q.x*q.z+q.w*q.y),fz=1-2*(q.x*q.x+q.y*q.y),nose=Math.max(0,halfLength-radius);
    const contact=(box:DemolitionBuilding['bounds'])=>{
      for(const end of [-1,0,1]){
        const x=p.x+fx*nose*end,z=p.z+fz*nose*end;
        if(segmentBoxHitFraction(x,p.y,z,x+body.velocity.x*dt,p.y,z+body.velocity.z*dt,box,radius)!==null)return true;
      }
      return false;
    };
    for(const building of this.buildings){
      if(building.destroyed||!contact(building.bounds))continue;
      if(!building.walls.some(contact))continue;
      const height=building.bounds.maxY-building.bounds.minY;
      if(speed<6+Math.min(3,height*.025))continue;
      building.destroyed=true;building.root.visible=false;
      for(const box of building.blockers)box.disabled=true;
      for(const fixed of building.bodies)if(fixed.world===this.world)this.world.removeBody(fixed);
      if(building.mapRect)building.mapRect.disabled=true;
      this.revision++;this.onCollapse(building,speed);return true;
    }
    return false;
  }
  reset():void {
    this.enabled=false;
    for(const building of this.buildings){
      if(!building.destroyed)continue;
      building.destroyed=false;building.root.visible=true;
      for(const box of building.blockers)box.disabled=false;
      for(const fixed of building.bodies)if(fixed.world!==this.world)this.world.addBody(fixed);
      if(building.mapRect)building.mapRect.disabled=false;
    }
    this.revision++;
  }
}

const cachedFragments=new WeakMap<DemolitionBuilding,FracturePieceTemplate[]>();
/** Fragments are cached per building, so repeated restarts never allocate another set. */
export function buildingFragments(building:DemolitionBuilding):FracturePieceTemplate[] {
  const cached=cachedFragments.get(building);if(cached)return cached;
  building.root.updateWorldMatrix(true,true);const meshes:THREE.Mesh[]=[];
  building.root.traverse(object=>{if(object instanceof THREE.Mesh&&!(object instanceof THREE.InstancedMesh)&&!object.geometry.getAttribute('aWindWeight'))meshes.push(object);});
  const structural=meshes.filter(mesh=>mesh.userData.cameraOccluder),b=building.bounds;
  const parts=fractureSurfaces(structural.length?structural:meshes,new THREE.Vector3((b.minX+b.maxX)/2,(b.minY+b.maxY)/2,(b.minZ+b.maxZ)/2));cachedFragments.set(building,parts);return parts;
}

export function disposeBuildingFragments(buildings:DemolitionBuilding[]):void {
  const materials=new Set<THREE.Material>();
  for(const building of buildings){for(const part of cachedFragments.get(building)??[]){part.geometry.dispose();materials.add(part.material);}cachedFragments.delete(building);}
  for(const material of materials)material.dispose();
}
