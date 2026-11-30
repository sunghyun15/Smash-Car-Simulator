import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CameraFollow,cameraImpactOffset} from './camera-follow';

test('high speed camera travel remains smooth at uneven render rates without accumulating follow lag',()=>{
  for(const frames of [[1/30],[1/60],[1/144],[.012,.026,.017,.037]]){
    const rig=new CameraFollow();rig.reset({x:0,y:.6,z:0},0);let time=0,maxLag=0,maxY=0,maxYaw=0;
    for(let frame=0;time<4;frame++){
      const dt=frames[frame%frames.length];time+=dt;
      rig.update(dt,{x:time*60+.025*Math.sin(time*110),y:.6+.06*Math.sin(time*107),z:0},.007*Math.sin(time*95),{x:60,z:0},216,false,true);
      if(time>.5){maxLag=Math.max(maxLag,Math.abs(rig.anchor.x-time*60));maxY=Math.max(maxY,Math.abs(rig.anchor.y-.6));maxYaw=Math.max(maxYaw,Math.abs(rig.yaw));}
    }
    assert.ok(maxLag<.02,'horizontal camera chatter or lag: '+maxLag);
    assert.ok(maxY<.015,'suspension shakes the camera: '+maxY);
    assert.ok(maxYaw<.004,'small steering chatter shakes the camera: '+maxYaw);
  }
});

test('boost, jumps, pauses and respawns keep continuous camera framing',()=>{
  const rig=new CameraFollow();rig.reset({x:0,y:.6,z:0},Math.PI-.02);
  rig.update(1/60,{x:0,y:.6,z:0},-Math.PI+.02,{x:0,z:0},100,true,true);
  assert.ok(rig.boost>0&&rig.boost<.1,'nitro snaps the camera distance');assert.ok(Math.abs(rig.yaw-Math.PI)<.03,'heading crossed the long way around');
  for(let i=0;i<60;i++)rig.update(1/60,{x:0,y:2.6,z:0},Math.PI,{x:0,z:0},0,false,false);
  assert.ok(rig.anchor.y>2.55,'jump framing never catches up');
  const before=rig.anchor.clone();rig.update(0,{x:0,y:2.6,z:0},0,{x:100,z:0},100,true,false);assert.deepEqual(rig.anchor,before);
  rig.update(1/60,{x:200,y:.6,z:100},0,{x:0,z:0},0,false,true);assert.equal(rig.anchor.x,200);assert.equal(rig.anchor.z,100);
  const shake=new THREE.Vector3();for(let t=0;t<1;t+=.01)assert.ok(cameraImpactOffset(t,1,shake).length()<.15,'impact shake exceeds the stable framing budget');
});
