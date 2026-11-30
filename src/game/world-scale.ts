import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { groundHeightAt, bridgeDeckHeightAt, getCityZoneName } from './rules';
import { CITY_SCALE, PLAYER_SCALE } from './scale-config';
import { footwaySurfaceHeightAt } from './city-streets';
import type { WorldBuildResult } from './world';
import type { SolidColliderBox, VehicleSpec } from './types';

export const worldGroundHeightAt=(x:number,z:number)=>groundHeightAt(x/CITY_SCALE,z/CITY_SCALE)*CITY_SCALE;
export const worldSurfaceHeightAt=(x:number,z:number)=>worldGroundHeightAt(x,z)+footwaySurfaceHeightAt(x/CITY_SCALE,z/CITY_SCALE)*CITY_SCALE;
export const worldBridgeHeightAt=(z:number)=>bridgeDeckHeightAt(z/CITY_SCALE)*CITY_SCALE;
export const worldZoneName=(x:number,z:number)=>getCityZoneName(x/CITY_SCALE,z/CITY_SCALE);
export function compactCar(spec:VehicleSpec):VehicleSpec {
  return {...spec,chassisSize:spec.chassisSize.map(v=>v*PLAYER_SCALE) as [number,number,number],
    wheelRadius:spec.wheelRadius*PLAYER_SCALE,wheelWidth:spec.wheelWidth*PLAYER_SCALE,
    suspensionRestLength:spec.suspensionRestLength*PLAYER_SCALE};
}

export function scalePhysicsBody(body:CANNON.Body,scale:number):void {
  for(const shape of body.shapes){
    if(shape instanceof CANNON.Box){shape.halfExtents.scale(scale,shape.halfExtents);shape.updateConvexPolyhedronRepresentation();}
    else if(shape instanceof CANNON.Heightfield){
      for(const row of shape.data)for(let i=0;i<row.length;i++)row[i]*=scale;
      shape.elementSize*=scale;shape.updateMinValue();shape.updateMaxValue();shape.update();
    }else if(shape instanceof CANNON.Sphere)shape.radius*=scale;
    else if(shape instanceof CANNON.ConvexPolyhedron){
      for(const vertex of shape.vertices)vertex.scale(scale,vertex);
      shape.computeNormals();shape.computeEdges();shape.worldVerticesNeedsUpdate=shape.worldFaceNormalsNeedsUpdate=true;
    }
    else throw new Error('Unsupported city collider scale: '+shape.type);
    shape.updateBoundingSphereRadius();
  }
  for(const offset of body.shapeOffsets)offset.scale(scale,offset);
  body.position.scale(scale,body.position);
  body.previousPosition.copy(body.position);body.interpolatedPosition.copy(body.position);body.initPosition.copy(body.position);
  body.updateMassProperties();body.updateBoundingRadius();body.aabbNeedsUpdate=true;body.updateAABB();
}

/** Scale once at construction, including every gameplay representation of the city. */
export function compactCity(scene:THREE.Scene,world:CANNON.World,data:WorldBuildResult,existing:Set<THREE.Object3D>):WorldBuildResult {
  for(const object of scene.children)if(!existing.has(object)){object.position.multiplyScalar(CITY_SCALE);object.scale.multiplyScalar(CITY_SCALE);}
  for(const body of world.bodies)scalePhysicsBody(body,CITY_SCALE);
  const seen=new Set<object>();
  const bounds=(box:SolidColliderBox)=>{if(seen.has(box))return;seen.add(box);for(const key of ['minX','maxX','minY','maxY','minZ','maxZ'] as const)box[key]*=CITY_SCALE;};
  data.solidColliders.forEach(bounds);data.ceilingBoxes.forEach(bounds);
  data.occluders.forEach(item=>{bounds(item.bounds);if(item.interiorBounds)bounds(item.interiorBounds);});
  data.occludableMeshes.forEach(item=>bounds(item.bounds));
  for(const building of data.demolitionBuildings??[]){bounds(building.bounds);building.blockers.forEach(bounds);}
  for(const rect of data.minimapRects){rect.x*=CITY_SCALE;rect.z*=CITY_SCALE;rect.w*=CITY_SCALE;rect.d*=CITY_SCALE;}
  for(const prop of data.props){
    prop.hitBoxes?.forEach(bounds);
    prop.spawnPos=prop.spawnPos.map(v=>v*CITY_SCALE) as [number,number,number];prop.halfExtents=prop.halfExtents.map(v=>v*CITY_SCALE) as [number,number,number];
    prop.parts=prop.parts.map(part=>({...part,localPos:part.localPos.map(v=>v*CITY_SCALE) as [number,number,number],localScale:part.localScale.map(v=>v*CITY_SCALE) as [number,number,number]}));
  }
  for(const actor of data.actors){for(const key of ['x','y','z','vx','vy','vz','homeX','homeZ','homeRadius'] as const)actor[key]*=CITY_SCALE;if(actor.patrolBounds)bounds(actor.patrolBounds);}
  for(const item of data.physicsDecorations)item.spawnPos=item.spawnPos.map(v=>v*CITY_SCALE) as [number,number,number];
  for(const pickup of data.pickups){pickup.x*=CITY_SCALE;pickup.y*=CITY_SCALE;pickup.z*=CITY_SCALE;}
  for(const source of data.fountainSources??[]){source.x*=CITY_SCALE;source.y*=CITY_SCALE;source.z*=CITY_SCALE;}
  for(const pad of data.boostPads){for(const key of ['x','y','z','halfW','halfD'] as const)pad[key]*=CITY_SCALE;}
  for(const loop of [data.trafficWaypoints,...data.trafficLoops])for(const point of loop)if(!seen.has(point)){seen.add(point);point[0]*=CITY_SCALE;point[1]*=CITY_SCALE;}
  for(const root of scene.children)if(!existing.has(root))root.traverse(object=>{if(typeof object.userData.lodDistance==='number')object.userData.lodDistance*=CITY_SCALE;});
  world.broadphase.dirty=true;scene.updateMatrixWorld(true);
  return data;
}
