import test from 'node:test';
import assert from 'node:assert/strict';
import {findFixtureContact,findPropContact,type ContactBox} from './fixture-contact';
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

const car:ContactBox={x:0,z:0,halfWidth:.6,halfLength:1.4,yaw:0,minY:0,maxY:1};
const prop:ContactBox={x:0,z:0,halfWidth:.3,halfLength:.3,yaw:0,minY:0,maxY:2};

test('the front and rear bumpers register corner contacts at every car heading',()=>{
  for(let i=0;i<24;i++){
    const yaw=i*Math.PI/12,s=Math.sin(yaw),c=Math.cos(yaw);
    for(const side of [-1,1]){
      const target={...prop,x:s*side*1.5,z:c*side*1.5};
      assert.ok(findPropContact({...car,yaw},target),`missed bumper at ${i*15} degrees, end ${side}`);
    }
  }
});

test('rotated long fences use their surface normal rather than their distant centre',()=>{
  const yaw=Math.PI/4,c=Math.cos(yaw),s=Math.sin(yaw),fence={...prop,halfWidth:.12,halfLength:5,yaw};
  const end={x:s*4,z:c*4},normal={x:c,z:-s};
  const hit=findPropContact({...car,x:end.x-normal.x*.4,z:end.z-normal.z*.4,halfWidth:.35,halfLength:.7,yaw},fence);
  assert.ok(hit);assert.ok(hit.nx*normal.x+hit.nz*normal.z<-.99);
});

test('sweeping catches a thin post crossed completely between rendered frames',()=>{
  const hit=findPropContact({...car,x:2.5,z:1,halfWidth:.4,halfLength:.65}, {...prop,halfWidth:.07,halfLength:.15}, {x:-2.5,y:.5,z:-1});
  assert.ok(hit);assert.ok(hit.fraction>0&&hit.fraction<1);assert.equal(hit.nx,-1);
  assert.equal(findPropContact({...car,x:2.5,z:1,halfWidth:.4,halfLength:.65},prop),null,'this regression must miss an end-position-only query');
});

test('swept contact preserves empty openings and does not hit props beneath a jump',()=>{
  assert.equal(findFixtureContact({...car,x:0,z:3},gantry,{x:0,y:.5,z:-3}),null);
  assert.ok(findFixtureContact({...car,x:8,z:3},gantry,{x:8,y:.5,z:-3}));
  assert.equal(findPropContact({...car,x:3,minY:3,maxY:4},prop,{x:-3,y:3.5,z:0}),null);
});

test('rotated footprint tests reject the empty corners of a car bounding rectangle',()=>{
  const rotated={...car,yaw:Math.PI/4};
  assert.equal(findPropContact(rotated,{...prop,x:1.1,z:-1.1,halfWidth:.08,halfLength:.08}),null);
  assert.ok(findPropContact(rotated,{...prop,x:.9,z:.9,halfWidth:.08,halfLength:.08}));
});
