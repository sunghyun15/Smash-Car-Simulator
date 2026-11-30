import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {buildStreetNetwork,SIDEWALK_HEIGHT} from './city-streets';
import {createSidewalkCollider,type SidewalkCollisionPatch} from './sidewalk-physics';
import {scalePhysicsBody,compactCar} from './world-scale';
import {CITY_SCALE} from './scale-config';
import {VEHICLE_SPECS} from './rules';
import {addPlayerCollisionShapes} from './vehicle-body';
import {VehicleHandling} from './vehicle-handling';
import {VehicleJump} from './vehicle-jump';

const patches:SidewalkCollisionPatch[]=[];
buildStreetNetwork(new THREE.Scene(),new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial(),()=>0,patch=>patches.push(patch));
const patch=patches.reduce((best,p)=>Math.hypot(p.strips[0][0][0]-30,p.strips[0][0][2]-7.7)<Math.hypot(best.strips[0][0][0]-30,best.strips[0][0][2]-7.7)?p:best);

test('kerb physics has a continuous sloping top after city scaling',()=>{
  const body=createSidewalkCollider(patch),world=new CANNON.World();scalePhysicsBody(body,CITY_SCALE);world.addBody(body);
  assert.ok(body.aabb.upperBound.x-body.aabb.lowerBound.x<12,'kerb heightfields must stay in the local broadphase index');
  const x=(patch.strips[0][0][0]+patch.strips[0][1][0])/2*CITY_SCALE;
  let previous=0,maximum=0;
  for(let z=7*CITY_SCALE+.001;z<13.2*CITY_SCALE-.01;z+=.025){
    const hit=new CANNON.RaycastResult();world.raycastClosest(new CANNON.Vec3(x,3,z),new CANNON.Vec3(x,-2,z),{},hit);
    assert.ok(hit.hasHit,'a gap remains in the kerb collider');
    assert.ok(Math.abs(hit.hitPointWorld.y-previous)<.03,'the surface still has a vertical step');previous=hit.hitPointWorld.y;maximum=Math.max(maximum,previous);
  }
  assert.ok(Math.abs(maximum-SIDEWALK_HEIGHT*CITY_SCALE)<.001);
});

test('the RC player crosses the raised sidewalk in both directions without snagging',()=>{
  for(const startX of [30,40])for(const throttle of [0,.22])for(const dt of [1/60,1/120])for(const speed of [4,16,32,48])for(const angle of [0,.55])for(const direction of [-1,1]){
    const world=new CANNON.World({gravity:new CANNON.Vec3(0,-19,0)});world.defaultContactMaterial.friction=.02;(world.solver as CANNON.GSSolver).iterations=14;
    const floor=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(100,.5,100))});floor.position.y=-.5;world.addBody(floor);
    for(const p of patches){const mid=p.strips[0][0];if(mid[0]>12&&mid[0]<55&&mid[2]>6&&mid[2]<12){const kerb=createSidewalkCollider(p);scalePhysicsBody(kerb,CITY_SCALE);world.addBody(kerb);}}
    const spec=compactCar(VEHICLE_SPECS.hatch),[w,h,l]=spec.chassisSize,body=new CANNON.Body({mass:spec.mass,linearDamping:.05,angularDamping:.48});addPlayerCollisionShapes(body,spec);
    const yaw=angle+(direction>0?0:Math.PI);body.position.set(startX*CITY_SCALE,.8,(direction>0?4:16)*CITY_SCALE);body.quaternion.setFromEuler(0,yaw,0);
    const vehicle=new CANNON.RaycastVehicle({chassisBody:body,indexRightAxis:0,indexUpAxis:1,indexForwardAxis:2});
    for(const [x,z] of [[-w*.52,l*.34],[w*.52,l*.34],[-w*.52,-l*.34],[w*.52,-l*.34]])vehicle.addWheel({radius:spec.wheelRadius,directionLocal:new CANNON.Vec3(0,-1,0),suspensionStiffness:spec.suspensionStiffness,suspensionRestLength:spec.suspensionRestLength+.04,dampingRelaxation:4.8,dampingCompression:6,maxSuspensionForce:120000,rollInfluence:.005,axleLocal:new CANNON.Vec3(-1,0,0),chassisConnectionPointLocal:new CANNON.Vec3(x,0,z),maxSuspensionTravel:.28});
    const control=new VehicleHandling(world,vehicle,spec);control.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:0});for(let i=0;i<120;i++)world.step(1/120);
    body.velocity.set(Math.sin(yaw)*speed,0,Math.cos(yaw)*speed);control.setControls({steering:0,handbrake:false,engineForce:spec.maxEngineForce*throttle,brakeForce:0});let crossed=false,maxVy=0,minUp=1;
    let crossedAt=-1;for(let i=0;i<240;i++){world.step(dt);maxVy=Math.max(maxVy,Math.abs(body.velocity.y));minUp=Math.min(minUp,body.quaternion.vmult(new CANNON.Vec3(0,1,0)).y);if(crossedAt<0&&(direction>0?body.position.z>14*CITY_SCALE:body.position.z<6*CITY_SCALE)){crossed=true;crossedAt=i;}if(crossedAt>=0&&(i-crossedAt)*dt>.6)break;}
    const info=JSON.stringify({startX,throttle,dt,speed,angle,direction,maxVy,minUp});
    // Very low coasting speed can stop from ordinary drag before crossing;
    // medium/high speed must carry through even after releasing the throttle.
    if(throttle>0||speed>=16)assert.ok(crossed,'car was stopped by the kerb: '+info);assert.ok(maxVy<3,'crossing the kerb launched the car: '+info);assert.ok(minUp>.7,'crossing the kerb overturned the car: '+info);
    if(speed===16&&angle===0&&direction===1){
      body.position.set(30*CITY_SCALE,.8,10.4*CITY_SCALE);body.quaternion.set(0,0,0,1);body.velocity.setZero();body.angularVelocity.setZero();control.reset();control.setControls({steering:0,handbrake:false,engineForce:0,brakeForce:0});for(let i=0;i<120;i++)world.step(1/120);
      body.velocity.z=16;const jump=new VehicleJump(body);jump.request();assert.ok(jump.update(dt,true,1));for(let i=0;i<3;i++)world.step(dt);assert.ok(body.velocity.y>4.5,'kerb smoothing suppressed an intentional jump');
    }
    control.dispose();
  }
});
