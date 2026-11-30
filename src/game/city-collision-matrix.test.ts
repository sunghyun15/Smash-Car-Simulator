import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {CityCollisionMatrix,useCityCollisionMatrices} from './city-collision-matrix';

test('city contact storage stays sparse and uses stable body IDs across removal',()=>{
  const matrix=new CityCollisionMatrix(),a=new CANNON.Body(),b=new CANNON.Body(),other=new CANNON.Body();
  matrix.setNumObjects(8000);assert.equal(matrix.matrix.length,0);
  matrix.set(a,b,true);assert.equal(matrix.get(b,a),1);assert.equal(matrix.get(a,other),0);
  a.index=4;b.index=1;assert.equal(matrix.get(a,b),1);
  matrix.reset();assert.equal(matrix.get(a,b),0);
});

test('sparse city contacts preserve Cannon begin/end collision events',()=>{
  const world=new CANNON.World();useCityCollisionMatrices(world);
  const a=new CANNON.Body({mass:1,shape:new CANNON.Sphere(1)}),b=new CANNON.Body({mass:0,shape:new CANNON.Sphere(1)});
  b.position.x=1.9;world.addBody(a);world.addBody(b);
  let began=0,ended=0;world.addEventListener('beginContact',()=>began++);world.addEventListener('endContact',()=>ended++);
  world.step(1/60);world.step(1/60);assert.equal(began,1);
  a.position.set(-10,0,0);a.aabbNeedsUpdate=true;world.step(1/60);assert.equal(ended,1);
});
