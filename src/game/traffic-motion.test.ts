import test from 'node:test';
import assert from 'node:assert/strict';
import {cityTrafficLoops,distanceToStreets} from './city-plan';
import {TrafficRoute,advanceTraffic,createTrafficPose} from './traffic-motion';
import {CITY_SCALE} from './scale-config';

const routes=cityTrafficLoops().map(loop=>new TrafficRoute(loop.map(([x,z])=>[x*CITY_SCALE,z*CITY_SCALE])));
test('every civilian route turns continuously, slows before corners and stays on the road',()=>{
  for(const [index,route] of routes.entries()){
    const pose=createTrafficPose(),motion={distance:0,speed:0,steering:0};let traveled=0,elapsed=0,slowCorner=false;
    route.sample(0,pose);
    while(traveled<route.length*1.01&&elapsed<1000){
      const yaw=pose.yaw,speed=motion.speed;
      advanceTraffic(route,motion,1/60,10,2,pose);traveled+=motion.speed/60;elapsed+=1/60;
      const turn=Math.abs(Math.atan2(Math.sin(pose.yaw-yaw),Math.cos(pose.yaw-yaw)))*60;
      assert.ok(turn<1.4,'traffic snapped on route '+index+' at '+[pose.x,pose.z]+': '+turn);
      assert.ok(Math.abs(motion.speed-speed)<=3.2/60+.00001,'traffic changed speed abruptly');
      if(elapsed>5&&motion.speed<8.5)slowCorner=true;
    }
    assert.ok(traveled>=route.length&&slowCorner,'traffic failed to complete route '+index);
    for(let d=0;d<route.length;d+=3){
      route.sample(d,pose);const x=pose.x/CITY_SCALE,z=pose.z/CITY_SCALE;
      if(Math.abs(x)<12&&z>=108&&z<=283)continue;
      assert.ok(distanceToStreets(x,z)<-1,'turn cut across a sidewalk: '+[index,x,z]);
    }
  }
});

test('traffic covers the same distance at different render frame rates',()=>{
  const route=routes[0],end:number[]=[];
  for(const dt of [1/30,1/60,1/120]){
    const motion={distance:route.length*.2,speed:9,steering:0},pose=createTrafficPose();
    for(let i=0;i<30/dt;i++)advanceTraffic(route,motion,dt,10,2,pose);
    end.push(motion.distance);
  }
  assert.ok(Math.max(...end)-Math.min(...end)<.35,'traffic depends on render frequency');
});
