import test from 'node:test';
import assert from 'node:assert/strict';
import {findFixtureContact} from './fixture-contact';
import type {SolidColliderBox} from './types';

const gantry:SolidColliderBox[]=[
  {minX:-8.2,maxX:-7.8,minY:0,maxY:7,minZ:-.2,maxZ:.2},
  {minX:7.8,maxX:8.2,minY:0,maxY:7,minZ:-.2,maxZ:.2},
  {minX:-8,maxX:8,minY:6.5,maxY:7,minZ:-.3,maxZ:.3},
];
test('cars pass through the empty space beneath overhead road signs',()=>{
  assert.equal(findFixtureContact({minX:-.6,maxX:.6,minY:0,maxY:1.5,minZ:-1.2,maxZ:1.2},gantry),null);
});
test('gently hitting a gantry post resolves locally without jumping across its span',()=>{
  const hit=findFixtureContact({minX:7.3,maxX:8.5,minY:0,maxY:1.5,minZ:-1.3,maxZ:.1},gantry);
  assert.ok(hit);assert.equal(hit.nx,0);assert.equal(hit.nz,-1);assert.ok(Math.abs(hit.dz+.3)<1e-6);
  assert.ok(Math.hypot(hit.dx,hit.dz)<.5);
});
