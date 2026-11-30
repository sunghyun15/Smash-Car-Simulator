import * as CANNON from 'cannon-es';

/** Render time may vary; physics time must not shrink with the frame rate. */
export class SimulationClock {
  private accumulator=0;
  constructor(private world:CANNON.World,readonly step=1/60){}
  advance(elapsed:number):number {
    this.accumulator+=Math.min(.15,Math.max(0,elapsed));
    let steps=0;
    while(this.accumulator+1e-9>=this.step&&steps<15){
      // Single fixed steps avoid Cannon's wall-clock budget silently dropping catch-up steps.
      this.world.step(this.step);this.accumulator-=this.step;steps++;
    }
    const alpha=Math.max(0,this.accumulator/this.step);
    for(const body of this.world.bodies)if(body.type!==CANNON.Body.STATIC){
      body.previousPosition.lerp(body.position,alpha,body.interpolatedPosition);
      body.previousQuaternion.slerp(body.quaternion,alpha,body.interpolatedQuaternion);
    }
    return steps;
  }
}
