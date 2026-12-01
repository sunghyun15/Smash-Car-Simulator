import type {SolidColliderBox} from './types';

export interface ContactBox {x:number;z:number;halfWidth:number;halfLength:number;yaw:number;minY:number;maxY:number}
export interface PropContact {dx:number;dz:number;nx:number;nz:number;fraction:number}
type Position={x:number;y:number;z:number};
const asContactBox=(box:SolidColliderBox):ContactBox=>({x:(box.minX+box.maxX)/2,z:(box.minZ+box.maxZ)/2,halfWidth:(box.maxX-box.minX)/2,halfLength:(box.maxZ-box.minZ)/2,yaw:0,minY:box.minY,maxY:box.maxY});

/** Oriented footprint contact, swept from the previous physics position to catch thin props. */
export function findPropContact(car:ContactBox,prop:ContactBox,previous?:Position):PropContact|null {
  const ac=Math.cos(car.yaw),as=Math.sin(car.yaw),bc=Math.cos(prop.yaw),bs=Math.sin(prop.yaw);
  const vx=previous?car.x-previous.x:0,vz=previous?car.z-previous.z:0;
  const y=(car.minY+car.maxY)/2,halfY=(car.maxY-car.minY)/2,vy=previous?y-previous.y:0;
  const targetY=(prop.minY+prop.maxY)/2,targetHalfY=(prop.maxY-prop.minY)/2;
  // Cheap rejection before testing the two boxes' four horizontal separating axes.
  const ax=Math.abs(ac)*car.halfWidth+Math.abs(as)*car.halfLength,az=Math.abs(as)*car.halfWidth+Math.abs(ac)*car.halfLength;
  const bx=Math.abs(bc)*prop.halfWidth+Math.abs(bs)*prop.halfLength,bz=Math.abs(bs)*prop.halfWidth+Math.abs(bc)*prop.halfLength;
  if(Math.max(car.x,car.x-vx)+ax<prop.x-bx||Math.min(car.x,car.x-vx)-ax>prop.x+bx||Math.max(car.z,car.z-vz)+az<prop.z-bz||Math.min(car.z,car.z-vz)-az>prop.z+bz||Math.max(car.maxY,car.maxY-vy)<=prop.minY||Math.min(car.minY,car.minY-vy)>=prop.maxY)return null;
  let enter=-Infinity,leave=Infinity,entryNx=0,entryNz=0,penetration=Infinity,nx=0,nz=0,endOverlaps=true,startOverlaps=true;
  const axes:[[number,number,number],...Array<[number,number,number]>]=[[ac,-as,0],[as,ac,0],[bc,-bs,0],[bs,bc,0],[0,0,1]];
  for(const [x,z,vertical] of axes){
    const radius=vertical?halfY+targetHalfY:car.halfWidth*Math.abs(x*ac-z*as)+car.halfLength*Math.abs(x*as+z*ac)+prop.halfWidth*Math.abs(x*bc-z*bs)+prop.halfLength*Math.abs(x*bs+z*bc);
    const end=vertical?y-targetY:(car.x-prop.x)*x+(car.z-prop.z)*z,travel=vertical?vy:vx*x+vz*z,start=end-travel;
    const overlap=radius-Math.abs(end);if(overlap<=0)endOverlaps=false;if(Math.abs(start)>=radius)startOverlaps=false;
    if(!vertical&&overlap<penetration){penetration=overlap;const sign=end>=0?1:-1;nx=x*sign||0;nz=z*sign||0;}
    if(Math.abs(travel)<1e-9){if(Math.abs(start)>=radius)return null;continue;}
    let first=(-radius-start)/travel,last=(radius-start)/travel;if(first>last)[first,last]=[last,first];
    if(first>enter){enter=first;const sign=travel>0?-1:1;entryNx=x*sign;entryNz=z*sign;}
    leave=Math.min(leave,last);if(enter>leave)return null;
  }
  if(previous&&!startOverlaps&&enter>=0&&enter<=1&&leave>=0){
    if(entryNx||entryNz)return {dx:-vx*(1-enter)+entryNx*.001,dz:-vz*(1-enter)+entryNz*.001,nx:entryNx||0,nz:entryNz||0,fraction:enter};
  }
  return endOverlaps?{dx:nx*penetration,dz:nz*penetration,nx,nz,fraction:0}:null;
}

/** Resolve against a fixture's actual parts, including open space beneath canopies and signs. */
export function findFixtureContact(car:SolidColliderBox|ContactBox,parts:readonly SolidColliderBox[],previous?:Position):PropContact|null {
  const footprint='halfWidth' in car?car:asContactBox(car);
  let result:PropContact|null=null,distance=Infinity;
  for(const box of parts){
    if(box.disabled)continue;
    const hit=findPropContact(footprint,asContactBox(box),previous);if(!hit)continue;
    const depth=Math.hypot(hit.dx,hit.dz);
    if(result&&(hit.fraction>result.fraction||hit.fraction===result.fraction&&depth>=distance))continue;
    result=hit;distance=depth;
  }
  return result;
}
