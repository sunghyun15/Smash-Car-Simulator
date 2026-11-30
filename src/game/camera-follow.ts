import * as THREE from 'three';

interface Position {x:number;y:number;z:number}
interface Velocity {x:number;z:number}

/** Follow forward motion without lag while filtering suspension and steering chatter. */
export class CameraFollow {
  readonly anchor=new THREE.Vector3();
  yaw=Math.PI;
  speedKmh=0;
  boost=0;
  private ready=false;
  reset(position:Position,yaw:number):void {
    this.anchor.set(position.x,position.y,position.z);this.yaw=yaw;
    this.speedKmh=this.boost=0;this.ready=true;
  }
  update(dt:number,position:Position,yaw:number,velocity:Velocity,speedKmh:number,boosting:boolean,grounded:boolean):void {
    if(!this.ready||(this.anchor.x-position.x)**2+(this.anchor.y-position.y)**2+(this.anchor.z-position.z)**2>100)this.reset(position,yaw);
    const step=THREE.MathUtils.clamp(dt,0,.12);
    const predictedX=this.anchor.x+velocity.x*step,predictedZ=this.anchor.z+velocity.z*step;
    this.anchor.x=THREE.MathUtils.damp(predictedX,position.x,11,step);
    this.anchor.z=THREE.MathUtils.damp(predictedZ,position.z,11,step);
    this.anchor.y=THREE.MathUtils.damp(this.anchor.y,position.y,grounded?4:8,step);
    const delta=Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw));
    this.yaw+=delta*(1-Math.exp(-5.5*step));
    this.speedKmh=THREE.MathUtils.damp(this.speedKmh,speedKmh,4.5,step);
    this.boost=THREE.MathUtils.damp(this.boost,boosting?1:0,5,step);
  }
}

/** Low-amplitude continuous impact motion replaces independent random frame offsets. */
export function cameraImpactOffset(time:number,trauma:number,result:THREE.Vector3):THREE.Vector3 {
  const strength=THREE.MathUtils.clamp(trauma,0,1)**2*.09;
  return result.set((Math.sin(time*27)+Math.sin(time*41)*.3)*strength,
    Math.sin(time*32+.8)*strength*.55,Math.sin(time*23+1.7)*strength*.65);
}
