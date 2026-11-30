import * as THREE from 'three';

export interface TrafficPose {x:number;z:number;yaw:number;curvature:number}
export interface TrafficMotion {distance:number;speed:number;steering:number}
const angleDelta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export const createTrafficPose=():TrafficPose=>({x:0,z:0,yaw:0,curvature:0});

/** One arc-length table per route, shared by every vehicle on that street loop. */
export class TrafficRoute {
  readonly length:number;
  readonly waypointCount:number;
  private readonly samples:TrafficPose[]=[];
  private readonly waypointDistances:number[];
  constructor(points:readonly (readonly [number,number])[]){
    const cleaned:THREE.Vector3[]=[];for(const [x,z] of points){const p=new THREE.Vector3(x,0,z);if(!cleaned.length||p.distanceTo(cleaned[cleaned.length-1])>.05)cleaned.push(p);}
    if(cleaned.length>2&&cleaned[0].distanceTo(cleaned[cleaned.length-1])<.05)cleaned.pop();
    const curve=new THREE.CatmullRomCurve3(cleaned,true,'centripetal');curve.arcLengthDivisions=cleaned.length*16;
    const lengths=curve.getLengths();this.length=lengths[lengths.length-1];this.waypointCount=cleaned.length;this.waypointDistances=cleaned.map((_,i)=>lengths[i*16]);
    const count=Math.max(64,Math.ceil(this.length/.5)),p=new THREE.Vector3(),t=new THREE.Vector3();
    for(let i=0;i<=count;i++){curve.getPointAt(i/count,p);curve.getTangentAt(i/count,t);this.samples.push({x:p.x,z:p.z,yaw:Math.atan2(t.x,t.z),curvature:0});}
    for(let i=0;i<count;i++){const before=this.samples[(i-1+count)%count],after=this.samples[(i+1)%count];this.samples[i].curvature=angleDelta(after.yaw,before.yaw)/(2*this.length/count);}
    this.samples[count]={...this.samples[0]};
  }
  distanceAtWaypoint(index:number):number {return this.waypointDistances[(index%this.waypointCount+this.waypointCount)%this.waypointCount];}
  sample(distance:number,result:TrafficPose):TrafficPose {
    const along=((distance%this.length)+this.length)%this.length/this.length*(this.samples.length-1),i=Math.floor(along),t=along-i,a=this.samples[i],b=this.samples[i+1];
    result.x=a.x+(b.x-a.x)*t;result.z=a.z+(b.z-a.z)*t;result.yaw=a.yaw+angleDelta(b.yaw,a.yaw)*t;result.curvature=a.curvature+(b.curvature-a.curvature)*t;return result;
  }
  speedLimit(distance:number,cruise:number,result:TrafficPose):number {
    let allowed=cruise;
    for(const ahead of [0,2,4,6,9,13,18]){
      this.sample(distance+ahead,result);const curvature=Math.abs(result.curvature),corner=Math.min(cruise,Math.sqrt(2.8/Math.max(.005,curvature)),.95/Math.max(.005,curvature));
      allowed=Math.min(allowed,Math.sqrt(corner*corner+2*3.2*ahead));
    }
    return allowed;
  }
}

/** Positions and headings advance together; Cannon never supplies a second cruise movement. */
export function advanceTraffic(route:TrafficRoute,motion:TrafficMotion,dt:number,cruise:number,wheelbase:number,result:TrafficPose):void {
  const target=route.speedLimit(motion.distance,cruise,result),rate=target<motion.speed?3.2:1.8;
  motion.speed+=THREE.MathUtils.clamp(target-motion.speed,-rate*dt,rate*dt);
  motion.distance=(motion.distance+motion.speed*dt)%route.length;route.sample(motion.distance,result);
  const steer=THREE.MathUtils.clamp(Math.atan(wheelbase*result.curvature),-.5,.5);motion.steering=THREE.MathUtils.damp(motion.steering,steer,9,dt);
}
