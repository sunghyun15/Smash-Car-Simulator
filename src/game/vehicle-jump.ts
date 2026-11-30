import * as CANNON from 'cannon-es';
import {markVehicleLaunch} from './vehicle-launch';

/** One impulse per key press. Airborne requests expire instead of firing on landing. */
export class VehicleJump {
  private pending=false;
  private cooldown=0;
  private impulse=new CANNON.Vec3();
  constructor(private body:CANNON.Body) {}
  request():void {this.pending=true;}
  reset():void {this.pending=false;this.cooldown=0;}
  update(dt:number,grounded:boolean,upright:number):boolean {
    this.cooldown=Math.max(0,this.cooldown-dt);
    const requested=this.pending;this.pending=false;
    if(!requested||!grounded||upright<.55||this.cooldown>0)return false;
    this.body.wakeUp();
    this.impulse.set(0,this.body.mass*Math.max(0,7.6-this.body.velocity.y),0);
    this.body.applyImpulse(this.impulse);
    markVehicleLaunch(this.body);
    this.cooldown=.48;
    return true;
  }
}
