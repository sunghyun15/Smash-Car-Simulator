import { addPlayerCollisionShapes } from './vehicle-body';
import { compactCar } from './world-scale';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { VehicleHandling } from './vehicle-handling';
import { VEHICLE_SPECS } from './rules';

function makeCar(heightfield = false, compact=false) {
  const spec = compact?compactCar(VEHICLE_SPECS.hatch):VEHICLE_SPECS.hatch;
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -19, 0) });
  (world.solver as CANNON.GSSolver).iterations = 18;
  world.defaultContactMaterial.friction = 0.02;
  world.defaultContactMaterial.restitution = 0;
  world.defaultContactMaterial.contactEquationStiffness = 1e8;
  world.defaultContactMaterial.contactEquationRelaxation = 2;
  const ground = new CANNON.Body({ mass: 0 });
  if (heightfield) {
    ground.addShape(new CANNON.Heightfield(Array.from({length:81},()=>Array(81).fill(0)), {elementSize:2}));
    ground.position.set(-80,0,80);
    ground.quaternion.setFromEuler(-Math.PI/2,0,0);
  } else {
    ground.addShape(new CANNON.Box(new CANNON.Vec3(200,0.5,200)));
    ground.position.y = -0.5;
  }
  world.addBody(ground);
  const [cw,ch,cl] = spec.chassisSize;
  const body = new CANNON.Body({ mass:spec.mass, linearDamping:0.05, angularDamping:0.48 });
  addPlayerCollisionShapes(body,spec);
  body.position.y = 0.95;
  const vehicle = new CANNON.RaycastVehicle({chassisBody:body,indexRightAxis:0,indexUpAxis:1,indexForwardAxis:2});
  for(const [x,z] of [[-cw*.52,cl*.34],[cw*.52,cl*.34],[-cw*.52,-cl*.34],[cw*.52,-cl*.34]]) {
    vehicle.addWheel({radius:spec.wheelRadius,directionLocal:new CANNON.Vec3(0,-1,0),
      suspensionStiffness:spec.suspensionStiffness,suspensionRestLength:spec.suspensionRestLength+.04,
      dampingRelaxation:4.8,dampingCompression:6,maxSuspensionForce:120000,rollInfluence:.005,
      axleLocal:new CANNON.Vec3(-1,0,0),chassisConnectionPointLocal:new CANNON.Vec3(x,0,z),maxSuspensionTravel:.28});
  }
  const controller = new VehicleHandling(world,vehicle,spec);
  for(let i=0;i<240;i++) world.step(1/120);
  return {world,body,vehicle,controller,spec};
}
function corner(fps:number,direction:number,heightfield=false) {
  const {world,body,vehicle,controller,spec}=makeCar(heightfield);
  body.velocity.set(0,0,22);
  let maximumSlip=0;
  let outside=false;
  for(let frame=0;frame<fps*1.6;frame++) {
    const t=frame/fps;
    controller.setControls({steering:t<0.7?direction:0,handbrake:t<0.7,engineForce:spec.maxEngineForce,brakeForce:0});
    world.step(1/120,1/fps,8);
    const forward=body.quaternion.vmult(new CANNON.Vec3(0,0,1));
    const v=body.velocity;
    const slip=Math.atan2(v.x*forward.z-v.z*forward.x,v.x*forward.x+v.z*forward.z);
    if(t<0.7) maximumSlip=Math.max(maximumSlip,Math.abs(slip)*180/Math.PI);
    const x=body.position.x*direction,z=body.position.z;
    if(!(Math.abs(x)<11&&z<16)&&!(x>=0&&z>1&&z<25)) outside=true;
    for(let i=0;i<4;i++) vehicle.updateWheelTransform(i);
  }
  const heading=Math.atan2(body.velocity.x*direction,body.velocity.z)*180/Math.PI;
  const result={heading,speed:Math.hypot(body.velocity.x,body.velocity.z)*3.6,maximumSlip,x:body.position.x*direction,z:body.position.z,outside};
  controller.dispose();
  return result;
}

function slipDegrees(body: CANNON.Body): number {
  const forward=body.quaternion.vmult(new CANNON.Vec3(0,0,1)),v=body.velocity;
  return Math.abs(Math.atan2(v.x*forward.z-v.z*forward.x,v.x*forward.x+v.z*forward.z))*180/Math.PI;
}

test('drifting scrubs speed under throttle and recovers grip while steering stays held',()=>{
  for(const fps of [30,60,120]) for(const speed of [22,44,72]) for(const throttle of [1,1.48]) {
    const {world,body,controller,spec}=makeCar();
    body.velocity.set(0,0,speed);
    let previousSpeed=speed,slidingFrames=0,acceleratingFrames=0,minimumSpeed=speed;
    for(let frame=0;frame<fps*1.5;frame++) {
      const t=frame/fps;
      controller.setControls({steering:1,handbrake:t<0.35,engineForce:spec.maxEngineForce*throttle,brakeForce:0});
      world.step(1/120,1/fps,8);
      const actualSpeed=Math.hypot(body.velocity.x,body.velocity.z);
      if(slipDegrees(body)>15) {
        slidingFrames++;
        if(actualSpeed>previousSpeed+0.03) acceleratingFrames++;
      }
      minimumSpeed=Math.min(minimumSpeed,actualSpeed);
      previousSpeed=actualSpeed;
      if(t>=1.15) assert.ok(slipDegrees(body)<5,'slide did not end after releasing brake: '+JSON.stringify({fps,speed,t,slip:slipDegrees(body)}));
    }
    assert.ok(slidingFrames>0,'braking failed to initiate a slide');
    assert.ok(acceleratingFrames<slidingFrames*0.1,'throttle accelerates through the drift: '+JSON.stringify({fps,speed,acceleratingFrames,slidingFrames}));
    assert.ok(minimumSpeed<speed*0.88,'drift does not slow the car enough: '+JSON.stringify({fps,speed,minimumSpeed}));
    controller.dispose();
  }
});

test('countersteering changes the actual travel path promptly after braking',()=>{
  for(const speed of [22,44,72]) for(const direction of [-1,1]) {
    const {world,body,controller,spec}=makeCar();
    body.velocity.set(0,0,speed);
    for(let i=0;i<48;i++) {
      controller.setControls({steering:direction,handbrake:true,engineForce:spec.maxEngineForce,brakeForce:0});
      world.step(1/120);
    }
    const before=Math.atan2(body.velocity.x*direction,body.velocity.z);
    for(let i=0;i<84;i++) {
      controller.setControls({steering:-direction,handbrake:false,engineForce:spec.maxEngineForce,brakeForce:0});
      world.step(1/120);
      if(i===23) assert.ok(body.angularVelocity.y*direction<-0.5,'countersteer yaw is too slow');
    }
    const after=Math.atan2(body.velocity.x*direction,body.velocity.z);
    assert.ok(after<before-0.26,'momentum ignores countersteering: '+JSON.stringify({speed,direction,before,after}));
    controller.dispose();
  }
});

test('releasing all inputs after a drift restores grip and stops on an empty road',()=>{
  const {world,body,controller}=makeCar();
  body.velocity.set(0,0,26);
  for(let i=0;i<42;i++) {
    controller.setControls({steering:1,handbrake:true,engineForce:0,brakeForce:0});
    world.step(1/120);
  }
  for(let i=0;i<720;i++) {
    controller.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:1.6});
    world.step(1/120);
    if(i===119) assert.ok(slipDegrees(body)<4,'sideways slide persists without input');
  }
  assert.ok(Math.hypot(body.velocity.x,body.velocity.z)<0.5,'car keeps coasting until a collision');
  controller.dispose();
});
test('a 90-degree drift turns the actual path, loses speed, and exits without stopping',()=>{
  for(const terrain of [false,true]) for(const fps of [30,60,120]) for(const direction of [-1,1]) {
    const r=corner(fps,direction,terrain);
    assert.ok(r.heading>75&&r.heading<105,'exit heading '+r.heading);
    assert.ok(r.speed>40&&r.speed<22*3.6*0.95,'corner must lose speed while remaining driveable: '+r.speed);
    assert.ok(r.maximumSlip>12&&r.maximumSlip<60,'drift angle '+r.maximumSlip);
    assert.ok(r.x>12&&!r.outside,'corner route '+JSON.stringify(r));
  }
});

test('steering alone keeps grip instead of building a self-sustaining drift',()=>{
  for(const terrain of [false,true]) for(const fps of [30,60,120]) for(const speed of [10,22,40]) {
    const {world,body,vehicle,controller,spec}=makeCar(terrain);
    body.velocity.set(0,0,speed);
    let maximumSlip=0,maximumSlide=0,minimumSpeed=speed;
    for(let frame=0;frame<fps*2;frame++) {
      controller.setControls({steering:frame<fps?1:-1,handbrake:false,engineForce:spec.maxEngineForce,brakeForce:0});
      world.step(1/120,1/fps,8);
      const forward=body.quaternion.vmult(new CANNON.Vec3(0,0,1));
      const v=body.velocity;
      const slip=Math.abs(Math.atan2(v.x*forward.z-v.z*forward.x,v.x*forward.x+v.z*forward.z))*180/Math.PI;
      maximumSlip=Math.max(maximumSlip,slip);
      maximumSlide=Math.max(maximumSlide,controller.slideAmount);
      minimumSpeed=Math.min(minimumSpeed,Math.hypot(v.x,v.z));
      for(let i=0;i<4;i++) vehicle.updateWheelTransform(i);
    }
    const context=JSON.stringify({terrain,fps,speed,maximumSlip,maximumSlide,minimumSpeed});
    assert.ok(maximumSlip<4,'ordinary steering slides sideways: '+context);
    assert.ok(maximumSlide<0.05,'ordinary steering initiates drift: '+context);
    assert.ok(minimumSpeed>speed*0.85,'accelerating around a corner loses speed: '+context);
    controller.dispose();
  }
});

test('a short brake application creates momentum-driven slip that continues after release',()=>{
  for(const direction of [-1,1]) {
    const {world,body,controller,spec}=makeCar(true);
    body.velocity.set(0,0,22);
    let slipAfterRelease=0;
    for(let i=0;i<240;i++) {
      const t=i/120;
      controller.setControls({steering:t<0.7?direction:0,handbrake:t<0.35,engineForce:spec.maxEngineForce,brakeForce:0});
      world.step(1/120);
      const f=body.quaternion.vmult(new CANNON.Vec3(0,0,1)),v=body.velocity;
      const slip=Math.abs(Math.atan2(v.x*f.z-v.z*f.x,v.x*f.x+v.z*f.z))*180/Math.PI;
      if(t>0.43&&t<0.55) slipAfterRelease=Math.max(slipAfterRelease,slip);
      if(i===239) assert.ok(slip<4,'grip did not recover: '+slip);
    }
    assert.ok(slipAfterRelease>12,'slip disappeared as soon as the brake was released: '+slipAfterRelease);
    assert.ok(Math.hypot(body.velocity.x,body.velocity.z)*3.6>55,'short brake application killed the speed');
    controller.dispose();
  }
});

test('straight braking slows the car gradually without requesting a slide or a turn',()=>{
  const {world,body,controller}=makeCar(true);
  body.velocity.set(0,0,22);
  for(let i=0;i<24;i++) {
    controller.setControls({steering:0,handbrake:true,engineForce:0,brakeForce:0});
    world.step(1/120);
  }
  const speed=Math.hypot(body.velocity.x,body.velocity.z);
  assert.ok(speed>18&&speed<22,'braking speed '+speed);
  assert.ok(controller.slideAmount<0.05);
  assert.ok(Math.abs(body.angularVelocity.y)<0.05);
  controller.dispose();
});
test('landing with a rotated chassis keeps the airborne trajectory without Space',()=>{
  for(const terrain of [false,true]) {
    const {world,body,controller}=makeCar(terrain);
    body.position.y=2;
    body.quaternion.setFromEuler(0,Math.PI/3,0);
    body.velocity.set(0,-3,22);
    let first: {speed:number; heading:number; slip:number}|undefined;
    for(let i=0;i<120;i++) {
      controller.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:0});
      world.step(1/120);
      if(controller.grounded&&!first) {
        const f=body.quaternion.vmult(new CANNON.Vec3(0,0,1));
        first={speed:Math.hypot(body.velocity.x,body.velocity.z)*3.6,
          heading:Math.atan2(body.velocity.x,body.velocity.z)*180/Math.PI,
          slip:Math.abs(Math.atan2(body.velocity.x*f.z-body.velocity.z*f.x,body.velocity.x*f.x+body.velocity.z*f.z))*180/Math.PI};
      }
    }
    assert.ok(first&&first.speed>60&&Math.abs(first.heading)<12&&first.slip>35,JSON.stringify(first));
    controller.dispose();
  }
});
test('opposite steering reverses drift yaw promptly and braking still stops the car',()=>{
  const {world,body,controller,spec}=makeCar(true);
  body.velocity.set(0,0,22);
  for(let i=0;i<60;i++){controller.setControls({steering:1,handbrake:true,engineForce:spec.maxEngineForce,brakeForce:0});world.step(1/120);}
  for(let i=0;i<24;i++){controller.setControls({steering:-1,handbrake:true,engineForce:spec.maxEngineForce,brakeForce:0});world.step(1/120);}
  assert.ok(body.angularVelocity.y<-.5);
  for(let i=0;i<360;i++){controller.setControls({steering:0,handbrake:true,engineForce:0,brakeForce:0});world.step(1/120);}
  assert.ok(Math.hypot(body.velocity.x,body.velocity.z)<1);
  controller.dispose();
});

test('reverse handbraking stops and landing recovery cannot restore velocity through a wall',()=>{
  const reverse=makeCar(true);
  reverse.body.velocity.set(0,0,-14);
  for(let i=0;i<360;i++) {
    reverse.controller.setControls({steering:1,handbrake:true,engineForce:0,brakeForce:0});
    reverse.world.step(1/120);
  }
  assert.ok(Math.hypot(reverse.body.velocity.x,reverse.body.velocity.z)<1);
  reverse.controller.dispose();

  const {world,body,controller}=makeCar(true);
  const wall=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(30,5,.5))});
  wall.position.set(0,4,10);
  world.addBody(wall);
  body.position.y=1.5;
  body.quaternion.setFromEuler(0,Math.PI/3,0);
  body.velocity.set(0,-2,22);
  for(let i=0;i<180;i++) {
    controller.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:0});
    world.step(1/120);
  }
  assert.ok(body.position.z<10,'vehicle passed the wall');
  assert.ok(body.velocity.z<1,'landing momentum pushed into the wall: '+body.velocity.z);
  controller.dispose();
});

test('the smaller RC-sized car steers with grip, brakes into a slide, and regains traction',()=>{
  const {world,body,controller,spec}=makeCar(true,true);body.velocity.set(0,0,22);
  let peakSlip=0;
  for(let i=0;i<180;i++){controller.setControls({steering:.65,handbrake:false,engineForce:spec.maxEngineForce,brakeForce:0});world.step(1/60);assert.ok(slipDegrees(body)<8);}
  for(let i=0;i<40;i++){controller.setControls({steering:1,handbrake:true,engineForce:0,brakeForce:0});world.step(1/90);peakSlip=Math.max(peakSlip,slipDegrees(body));}
  assert.ok(peakSlip>10,'smaller car cannot initiate a slide');
  for(let i=0;i<160;i++){controller.setControls({steering:.4,handbrake:false,engineForce:spec.maxEngineForce,brakeForce:0});world.step(1/90);}
  assert.ok(slipDegrees(body)<6);controller.dispose();
});

test('angled landings across a raised lip keep momentum without pitching into a full roll',()=>{
  for(const dt of [1/60,1/120])for(const speed of [20,32])for(const yaw of [0,.75,1.1])for(const pitch of [-.22,.18]){
    const {world,body,controller}=makeCar(false,true);
    const sidewalk=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(30,.11,3))});sidewalk.position.set(0,.11,3);world.addBody(sidewalk);
    body.position.set(0,2,-speed*.24-.2);body.quaternion.setFromEuler(pitch,yaw,.1);body.velocity.set(0,-3.5,speed);body.angularVelocity.setZero();
    let landingFrame=-1,minSpeed=Infinity,minUp=1;
    for(let i=0;i<1/dt;i++){
      controller.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:0});world.step(dt);
      if(landingFrame<0&&controller.grounded)landingFrame=i;
      if(landingFrame>=0&&(i-landingFrame)*dt<.16)minSpeed=Math.min(minSpeed,Math.hypot(body.velocity.x,body.velocity.z));
      if(landingFrame>=0&&(i-landingFrame)*dt<.5){const up=body.quaternion.vmult(new CANNON.Vec3(0,1,0));minUp=Math.min(minUp,up.y);}
    }
    assert.ok(landingFrame>=0,'car never landed');
    assert.ok(minSpeed>speed*.6,'landing deleted forward momentum: '+JSON.stringify({dt,speed,yaw,pitch,minSpeed}));
    assert.ok(minUp>.5,'landing pitched the chassis into a roll: '+JSON.stringify({dt,speed,yaw,pitch,minUp}));controller.dispose();
  }
});
