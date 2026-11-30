import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { SimulationClock } from './simulation-clock';

test('physics keeps real-time speed at 10, 20, 30 and 60 rendered frames per second',()=>{
  for(const fps of [10,20,30,60]){
    const world=new CANNON.World(),body=new CANNON.Body({mass:1,linearDamping:0,shape:new CANNON.Sphere(.2)});world.addBody(body);body.velocity.set(10,0,0);
    const clock=new SimulationClock(world);
    for(let i=0;i<fps*3;i++)clock.advance(1/fps);
    assert.ok(Math.abs(world.time-3)<1/90,'physics time was dropped at '+fps+' fps');
    assert.ok(Math.abs(body.position.x-30)<.12,'vehicle moves in slow motion at '+fps+' fps');
    assert.ok(Number.isFinite(body.interpolatedPosition.x));
  }
});
