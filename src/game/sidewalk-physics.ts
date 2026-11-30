import * as CANNON from 'cannon-es';
import {COLLISION_GROUPS} from './rules';

type Point=[number,number,number];
export interface SidewalkCollisionPatch {strips:[Point,Point,Point,Point][]}
const groundNormals=new WeakMap<CANNON.Body,CANNON.Vec3>();
export const sidewalkGroundNormal=(body:CANNON.Body|null):CANNON.Vec3|undefined=>body?groundNormals.get(body):undefined;

/** Cannon's default heightfield AABB is infinite. Kerbs need a finite spatial index entry. */
class KerbHeightfield extends CANNON.Heightfield {
  override calculateWorldAABB(position:CANNON.Vec3,quaternion:CANNON.Quaternion,min:CANNON.Vec3,max:CANNON.Vec3):void {
    min.set(Infinity,Infinity,Infinity);max.set(-Infinity,-Infinity,-Infinity);const p=new CANNON.Vec3(),out=new CANNON.Vec3();
    for(const x of [0,(this.data.length-1)*this.elementSize])for(const y of [0,(this.data[0].length-1)*this.elementSize])for(const z of [(this.minValue??0)-.6,this.maxValue??0]){
      p.set(x,y,z);quaternion.vmult(p,out);out.vadd(position,out);min.x=Math.min(min.x,out.x);min.y=Math.min(min.y,out.y);min.z=Math.min(min.z,out.z);max.x=Math.max(max.x,out.x);max.y=Math.max(max.y,out.y);max.z=Math.max(max.z,out.z);
    }
  }
}

/** A continuous surface avoids internal vertical seams between adjacent convex prisms. */
export function createSidewalkCollider(patch:SidewalkCollisionPatch,material?:CANNON.Material):CANNON.Body {
  const points=patch.strips.flat(),first=patch.strips[0],last=patch.strips[patch.strips.length-1];
  const a=new CANNON.Vec3(...first[0]),b=new CANNON.Vec3(...first[1]),c=new CANNON.Vec3(...last[2]),normal=b.vsub(a).cross(c.vsub(a));if(normal.y<0)normal.negate(normal);normal.normalize();
  const ax=(first[0][0]+last[3][0])/2,az=(first[0][2]+last[3][2])/2,bx=(first[1][0]+last[2][0])/2,bz=(first[1][2]+last[2][2])/2,dx=bx-ax,dz=bz-az,lengthSq=dx*dx+dz*dz;
  const ground=(x:number,z:number)=>a.y-(normal.x*(x-a.x)+normal.z*(z-a.z))/Math.max(.1,normal.y);
  const height=(x:number,z:number)=>{
    const t=((x-ax)*dx+(z-az)*dz)/Math.max(.001,lengthSq);if(t<-.18||t>1.18)return ground(x,z);
    for(const strip of patch.strips){
      const x0=strip[0][0]+(strip[1][0]-strip[0][0])*t,z0=strip[0][2]+(strip[1][2]-strip[0][2])*t,x1=strip[3][0]+(strip[2][0]-strip[3][0])*t,z1=strip[3][2]+(strip[2][2]-strip[3][2])*t;
      const sx=x1-x0,sz=z1-z0,u=((x-x0)*sx+(z-z0)*sz)/(sx*sx+sz*sz);if(u<0||u>1)continue;
      const y0=strip[0][1]+(strip[1][1]-strip[0][1])*t,y1=strip[3][1]+(strip[2][1]-strip[3][1])*t;return y0+(y1-y0)*u;
    }
    return ground(x,z);
  };
  const minX=Math.min(...points.map(p=>p[0]))-.85,maxX=Math.max(...points.map(p=>p[0]))+.85,minZ=Math.min(...points.map(p=>p[2]))-.85,maxZ=Math.max(...points.map(p=>p[2]))+.85,size=Math.max(maxX-minX,maxZ-minZ),count=Math.ceil(size/.5),cell=size/count;
  const data=Array.from({length:count+1},(_,i)=>Array.from({length:count+1},(_,j)=>height(minX+i*cell,maxZ-j*cell)));
  const shape=new KerbHeightfield(data,{elementSize:cell}),body=new CANNON.Body({mass:0,material,collisionFilterGroup:COLLISION_GROUPS.GROUND,collisionFilterMask:-1});body.addShape(shape);body.position.set(minX,0,maxZ);body.quaternion.setFromEuler(-Math.PI/2,0,0);body.updateAABB();groundNormals.set(body,normal);return body;
}
