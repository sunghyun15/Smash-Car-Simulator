import * as CANNON from 'cannon-es';
import { computeNaturalSlideAmount } from './rules';
import {sidewalkGroundNormal} from './sidewalk-physics';
import {hasRecentVehicleLaunch} from './vehicle-launch';
import type { VehicleSpec } from './types';

export interface DrivingControls {
  steering: number;
  handbrake: boolean;
  engineForce: number;
  brakeForce: number;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const damp = (value: number, target: number, rate: number, dt: number) => value + (target - value) * (1 - Math.exp(-rate * dt));
const angleDifference = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The game and driving tests use this same controller at Cannon's fixed timestep. */
export class VehicleHandling {
  enabled = false;
  slideAmount = 0;
  grounded = false;
  lateralSpeed = 0;
  driveTraction = 1;
  private controls: DrivingControls = { steering: 0, handbrake: false, engineForce: 0, brakeForce: 0 };
  private steering = 0;
  private controlledYaw = 0;
  private beforeVx = 0;
  private beforeVz = 0;
  private airVx = 0;
  private airVz = 0;
  private airAngularX=0;
  private airAngularZ=0;
  private lastVx=0;
  private lastVz=0;
  private landingRecovered=false;
  private readonly landingNormal=new CANNON.Vec3();
  private readonly landingUp=new CANNON.Vec3();
  private readonly landingCorrection=new CANNON.Vec3();
  private readonly localUp=new CANNON.Vec3(0,1,0);
  private airTime = 0;
  private wasGrounded = false;
  private landingGrace = 0;
  private brakeDemand = 0;
  private brakeLoad = 0;
  private gripRecoveryTime = 0;

  constructor(private readonly world: CANNON.World, private readonly vehicle: CANNON.RaycastVehicle, private readonly spec: VehicleSpec) {
    world.addEventListener('preStep', this.prepare);
    vehicle.addToWorld(world);
    world.addEventListener('preStep', this.drive);
    world.addEventListener('postStep', this.rememberAirborneMomentum);
  }

  setControls(controls: DrivingControls): void {
    this.controls = controls;
    this.enabled = true;
  }

  reset(): void {
    this.slideAmount = this.controlledYaw = this.airTime = this.landingGrace = 0;
    this.grounded = false;
    this.lateralSpeed = this.steering = 0;
    this.wasGrounded = false;
    this.airVx = this.airVz = 0;
    this.airAngularX=this.airAngularZ=this.lastVx=this.lastVz=0;this.landingRecovered=false;
    this.brakeDemand = this.brakeLoad = 0;
    this.gripRecoveryTime = 0;
    this.driveTraction = 1;
  }

  dispose(): void {
    this.world.removeEventListener('preStep', this.prepare);
    this.world.removeEventListener('preStep', this.drive);
    this.world.removeEventListener('postStep', this.rememberAirborneMomentum);
    this.vehicle.removeFromWorld(this.world);
  }

  private contactCount(): number {
    let count=0;for(const wheel of this.vehicle.wheelInfos)if(wheel.raycastResult.body&&wheel.suspensionForce>0)count++;return count;
  }

  private surfaceContacts():{support:boolean;wall:boolean;ceiling:boolean} {
    const body=this.vehicle.chassisBody;let support=false,wall=false,ceiling=false;
    for(const contact of this.world.contacts){
      if(contact.bi!==body&&contact.bj!==body)continue;
      const other=contact.bi===body?contact.bj:contact.bi,y=contact.ni.y*(contact.bi===body?-1:1);
      if(y>.55)support=true;else if(y<-.55)ceiling=true;
      else {if(other.aabbNeedsUpdate)other.updateAABB();if(other.aabb.upperBound.y>body.position.y+this.spec.chassisSize[1]*.2)wall=true;}
    }
    return {support,wall,ceiling};
  }

  private settlePitchRoll(normal:CANNON.Vec3,maxRate:number,dt:number):void {
    const body=this.vehicle.chassisBody;body.quaternion.vmult(this.localUp,this.landingUp);this.landingUp.cross(normal,this.landingCorrection);
    body.angularVelocity.x=damp(clamp(body.angularVelocity.x,-maxRate,maxRate),this.landingCorrection.x*6,24,dt);
    body.angularVelocity.z=damp(clamp(body.angularVelocity.z,-maxRate,maxRate),this.landingCorrection.z*6,24,dt);
  }

  private readonly prepare = () => {
    const body = this.vehicle.chassisBody;
    this.beforeVx = body.velocity.x;
    this.beforeVz = body.velocity.z;
    if (!this.enabled) return;
    const dt = this.world.dt;
    const speed = Math.hypot(this.beforeVx, this.beforeVz);
    const input = clamp(this.controls.steering, -1, 1);
    this.brakeDemand = this.controls.handbrake ? 1 : clamp(this.controls.brakeForce / this.spec.maxBrakeForce, 0, 1);
    // Braking transfers load away from the rear tires. That load settles after
    // releasing the brake; the key itself does not switch a drift mode on or off.
    const requestedLoad = this.brakeDemand * clamp((speed - 5) / 12, 0, 1);
    this.brakeLoad = damp(this.brakeLoad, requestedLoad, requestedLoad > this.brakeLoad ? 12 : 8, dt);
    const lock = this.spec.maxSteerVal / (1 + speed / 65);
    this.steering = damp(this.steering, input * lock, 32, dt);
    for (let i = 0; i < 4; i++) {
      if (i < 2) this.vehicle.setSteeringValue(this.steering, i);
      this.vehicle.wheelInfos[i].frictionSlip = i < 2 ? 6.2 - this.slideAmount :
        5.8 - Math.max(this.brakeLoad, this.slideAmount) * 4;
      // Cannon's wheel brake is an impulse per substep, not a deceleration.
      const braking = this.brakeDemand * this.spec.mass * 8.5 * dt / 4;
      this.vehicle.setBrake(braking, i);
      this.vehicle.applyEngineForce(this.brakeDemand > 0.1 ? 0 : -this.controls.engineForce * (i < 2 ? 0.6 : 0.94), i);
    }
  };

  private readonly drive = () => {
    const body = this.vehicle.chassisBody;
    const q = body.quaternion;
    const count=this.contactCount(),surface=this.surfaceContacts(),upright=1-2*(q.x*q.x+q.z*q.z);
    this.grounded = count >= 2;
    if(!this.enabled)return;
    const landed=!this.wasGrounded&&this.airTime>.06&&!this.landingRecovered&&(count>0||surface.support);
    if(landed&&!surface.wall&&!surface.ceiling&&upright>.45){
      // Recover on the very first supporting wheel/contact. Waiting for two wheels
      // lets an intervening chassis solve erase the airborne snapshot and pitch the car over.
      this.beforeVx=body.velocity.x=this.airVx*.98;this.beforeVz=body.velocity.z=this.airVz*.98;
      body.angularVelocity.x=clamp(this.airAngularX*.5+body.angularVelocity.x*.12,-2.5,2.5);
      body.angularVelocity.z=clamp(this.airAngularZ*.5+body.angularVelocity.z*.12,-2.5,2.5);
      this.landingGrace=.4;this.gripRecoveryTime=0;this.landingRecovered=true;
    }
    if(this.landingGrace>0&&!surface.wall&&!surface.ceiling&&upright>.45&&(count>0||surface.support)){
      const previousSpeed=Math.hypot(this.lastVx,this.lastVz),minimumSpeed=Math.max(0,previousSpeed-this.world.dt*2);
      if(!landed&&previousSpeed>3&&Math.hypot(this.beforeVx,this.beforeVz)<minimumSpeed){
        this.beforeVx=body.velocity.x=this.lastVx*minimumSpeed/previousSpeed;this.beforeVz=body.velocity.z=this.lastVz*minimumSpeed/previousSpeed;
      }
      const normal=this.landingNormal;normal.setZero();for(const wheel of this.vehicle.wheelInfos)if(wheel.raycastResult.body&&wheel.suspensionForce>0)normal.vadd(wheel.raycastResult.hitNormalWorld,normal);
      if(normal.lengthSquared()<.01)normal.set(0,1,0);else normal.normalize();
      this.settlePitchRoll(normal,1.3,this.world.dt);
      if(!this.grounded){
        const speed=Math.hypot(this.beforeVx,this.beforeVz),loss=this.world.dt*(2.6+speed*.08+this.brakeDemand*8.5),keep=Math.max(0,1-loss/Math.max(speed,.001));
        body.velocity.x=this.beforeVx*keep;body.velocity.z=this.beforeVz*keep;
      }
    }
    if(Math.hypot(this.beforeVx,this.beforeVz)>8&&upright>.6&&!surface.wall&&!surface.ceiling&&!hasRecentVehicleLaunch(body)){
      const normal=this.landingNormal;normal.setZero();let kerbWheels=0;
      for(const wheel of this.vehicle.wheelInfos){const ground=sidewalkGroundNormal(wheel.raycastResult.body);if(ground&&wheel.suspensionForce>0){normal.vadd(ground,normal);kerbWheels++;}}
      if(kerbWheels){
        normal.normalize();const terrainRise=-(normal.x*body.velocity.x+normal.z*body.velocity.z)/Math.max(.2,normal.y);
        body.velocity.y=Math.min(body.velocity.y,Math.max(.9,terrainRise+.9));this.settlePitchRoll(normal,.9,this.world.dt);
      }
    }
    if (!this.grounded || upright < 0.65) return;
    const dt = this.world.dt;
    const fx = 2 * (q.x * q.z + q.w * q.y);
    const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const carHeading = Math.atan2(fx, fz);
    const wallImpact = surface.wall;
    let vx = this.beforeVx;
    let vz = this.beforeVz;
    if (landed && !wallImpact&&!surface.ceiling) {
      // The chassis/terrain collision solver runs before preStep. Preserve the last
      // airborne velocity rather than the already-braked velocity after that solve.
      vx = this.beforeVx;
      vz = this.beforeVz;
      this.gripRecoveryTime = 0;
    }
    const speed = Math.hypot(vx, vz);
    const forwardSpeed = vx * fx + vz * fz;
    this.lateralSpeed = vx * fz - vz * fx;
    const input = clamp(this.controls.steering, -1, 1);
    const slipAngle = Math.atan2(this.lateralSpeed, forwardSpeed);
    const absoluteSlip = Math.atan2(Math.abs(this.lateralSpeed), Math.abs(forwardSpeed));
    const counterSteering = input * this.lateralSpeed > 0.8;
    if (this.brakeDemand > 0.1 || this.landingGrace > 0) this.gripRecoveryTime = 0;
    else this.gripRecoveryTime = Math.min(0.7, this.gripRecoveryTime + dt);
    const recovery = clamp(this.gripRecoveryTime / 0.55, 0, 1);
    const naturalSlide = computeNaturalSlideAmount(forwardSpeed, this.lateralSpeed);
    // Slip is an observed difference between the body's heading and its momentum.
    // Ordinary cornering and straight braking do not request an artificial slide.
    this.slideAmount = landed ? Math.max(this.slideAmount, naturalSlide) :
      damp(this.slideAmount, naturalSlide, naturalSlide > this.slideAmount ? 18 : 8, dt);

    const wheelbase = this.spec.chassisSize[2] * 0.68;
    // Sideways motion must not make the steering disappear as the forward
    // component shrinks. Keep useful steering authority through the slide.
    const steeringSpeed = Math.sign(forwardSpeed || this.controls.engineForce || 1) *
      Math.max(Math.abs(forwardSpeed), speed * 0.75);
    const bicycleYaw = Math.tan(this.steering) * steeringSpeed / wheelbase;
    const normalLimit = clamp(1.95 - speed * 0.009, 1.25, 1.95);
    const lateralAcceleration = this.landingGrace > 0 ? 4.5 :
      Math.max(32, speed * normalLimit) * (1 - this.brakeLoad * 0.45) *
      (1 + recovery * 1.4 + (counterSteering ? 0.9 : 0));
    const maximumTravelYaw = lateralAcceleration / Math.max(3, speed);
    let yawLimit = Math.min(2.6, normalLimit * (1 + this.brakeLoad * 0.65));
    if (input * slipAngle < 0 && absoluteSlip > 0.65) {
      // Stop the nose running away from the actual path into a spin. Opposite
      // steering remains free to unwind it immediately.
      yawLimit = Math.min(yawLimit, maximumTravelYaw + Math.max(0, 0.9 - absoluteSlip) * 5);
    }
    const targetYaw = clamp(bicycleYaw * (1 + this.brakeLoad * 0.65), -yawLimit, yawLimit);
    this.controlledYaw = damp(this.controlledYaw, targetYaw, counterSteering ? 32 : 24, dt);
    // Apply after the tire impulses: the physics solver cannot cancel the input.
    body.angularVelocity.y = this.controlledYaw;

    if (!wallImpact) {
      const reversing = forwardSpeed < -0.3 || (speed < 0.3 && this.controls.engineForce < 0);
      const axisHeading = carHeading + (reversing ? Math.PI : 0);
      const desiredTravel = axisHeading + this.controlledYaw * dt;
      const currentTravel = speed > 0.1 ? Math.atan2(vx, vz) : axisHeading;
      const recovering = this.brakeLoad > 0.05 || this.slideAmount > 0.08 || this.landingGrace > 0;
      const followRate = recovering ? 8 + recovery * 18 + (counterSteering ? 8 : 0) : 96;
      let headingChange = angleDifference(desiredTravel, currentTravel) * (1 - Math.exp(-followRate * dt));
      if (recovering) {
        // Momentum can change direction only as quickly as the remaining tire grip
        // allows. Releasing the brake restores grip without erasing sideways speed.
        const maximumTurn = maximumTravelYaw * dt;
        headingChange = clamp(headingChange, -maximumTurn, maximumTurn);
      }
      const heading = currentTravel + headingChange;
      const slipFriction = clamp((absoluteSlip - 0.08) / 0.24, 0, 1);
      const traction = (1 - slipFriction) ** 3;
      this.driveTraction = traction;
      const thrust = this.brakeDemand > 0.1 ? 0 : this.controls.engineForce * 3.08 / this.spec.mass *
        (reversing ? -1 : 1) * traction;
      const coasting = Math.abs(this.controls.engineForce) < 0.1;
      const drag = speed > 0.05 ? (coasting ? 2.6 + speed * 0.08 : 0.3 + speed * 0.055) : 0;
      // Sliding rubber dissipates energy. Applying throttle cannot cancel this
      // loss while the tires are travelling sideways with little forward grip.
      const scrub = Math.max(0, Math.abs(this.lateralSpeed) - 0.4) * 1.6 * slipFriction;
      // Integrate longitudinal acceleration separately: lateral tire impulses must
      // not delete the car's speed every time the steering wheel is turned.
      const nextSpeed = Math.max(0, speed + (thrust - this.brakeDemand * 8.5 - drag - scrub) * dt);
      body.velocity.x = Math.sin(heading) * nextSpeed;
      body.velocity.z = Math.cos(heading) * nextSpeed;
    }
  };

  private readonly rememberAirborneMomentum = () => {
    const body = this.vehicle.chassisBody;
    const contacts=this.contactCount(),grounded=contacts>=2;
    if (!grounded) {
      if(contacts===0&&!this.surfaceContacts().support){
        this.airVx = body.velocity.x;
        this.airVz = body.velocity.z;
        this.airAngularX=body.angularVelocity.x;this.airAngularZ=body.angularVelocity.z;
        if(this.landingGrace<=0)this.landingRecovered=false;
        this.airTime += this.world.dt;
      }else if(this.airTime<=.06){
        // A single supporting wheel on a kerb is still ground contact. Counting
        // this as flight can later restore a stale airborne speed (even zero).
        this.airTime=0;
      }
      this.controlledYaw = body.angularVelocity.y;
    } else {
      this.airTime = 0;
      this.landingRecovered=false;
    }
    this.wasGrounded = grounded;
    this.lastVx=body.velocity.x;this.lastVz=body.velocity.z;
    this.landingGrace = Math.max(0, this.landingGrace - this.world.dt);
  };
}
