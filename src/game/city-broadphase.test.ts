import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { CityBroadphase } from './city-broadphase';

test('city collision pairs match the reference broadphase, including sleeping toys and compounds',()=>{
  const world=new CANNON.World(),grid=new CityBroadphase(world,10),reference=new CANNON.NaiveBroadphase();reference.useBoundingBoxes=true;
  for(let i=0;i<180;i++){
    const body=new CANNON.Body({mass:i%7===0?1:0,shape:new CANNON.Box(new CANNON.Vec3(.5+i%4,.8,1.5))});body.position.set(Math.sin(i*3)*40,i%3,Math.cos(i*7)*40);world.addBody(body);if(i%14===0)body.sleep();
  }
  const terrain=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(90,.5,90))});terrain.position.y=-.5;world.addBody(terrain);
  const expected1:CANNON.Body[]=[],expected2:CANNON.Body[]=[],actual1:CANNON.Body[]=[],actual2:CANNON.Body[]=[];
  reference.collisionPairs(world,expected1,expected2);grid.collisionPairs(world,actual1,actual2);
  const keys=(a:CANNON.Body[],b:CANNON.Body[])=>a.map((body,i)=>[body.id,b[i].id].sort((x,y)=>x-y).join(':')).sort();
  assert.deepEqual(keys(actual1,actual2),keys(expected1,expected2));
  const box=new CANNON.AABB({lowerBound:new CANNON.Vec3(-12,-2,-12),upperBound:new CANNON.Vec3(12,5,12)});
  const actual=grid.aabbQuery(world,box).map(body=>body.id).sort((a,b)=>a-b),expected=world.bodies.filter(body=>{if(body.aabbNeedsUpdate)body.updateAABB();return body.aabb.overlaps(box);}).map(body=>body.id).sort((a,b)=>a-b);
  assert.deepEqual(actual,expected);
});
