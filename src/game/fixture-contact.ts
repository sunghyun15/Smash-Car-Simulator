import type {SolidColliderBox} from './types';

/** Resolve against a fixture's actual parts, including open space beneath canopies and signs. */
export function findFixtureContact(car:SolidColliderBox,parts:readonly SolidColliderBox[]):{dx:number;dz:number;nx:number;nz:number}|null {
  let result:{dx:number;dz:number;nx:number;nz:number}|null=null,distance=Infinity;
  for(const box of parts){
    if(car.minX>=box.maxX||car.maxX<=box.minX||car.minY>=box.maxY||car.maxY<=box.minY||car.minZ>=box.maxZ||car.maxZ<=box.minZ)continue;
    const penX=Math.min(car.maxX-box.minX,box.maxX-car.minX),penZ=Math.min(car.maxZ-box.minZ,box.maxZ-car.minZ);
    const penetration=Math.min(penX,penZ);if(penetration>=distance)continue;
    const nx=penX<penZ?(car.minX+car.maxX>box.minX+box.maxX?1:-1):0;
    const nz=penX<penZ?0:(car.minZ+car.maxZ>box.minZ+box.maxZ?1:-1);
    result={dx:nx*penetration,dz:nz*penetration,nx,nz};distance=penetration;
  }
  return result;
}
