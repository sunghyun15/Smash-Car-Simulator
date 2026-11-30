import test from 'node:test';
import assert from 'node:assert/strict';
import {planCityLots,distanceToStreets,localStreetClearance} from './city-plan';
import {streetFacade} from './urban-dressing';
import {residentialTrees,residentialGrass} from './neighborhood-ground';

test('both housing districts have trees clear of doors, walls and traffic',()=>{
  const lots=planCityLots(),trees=residentialTrees(lots);
  assert.ok(trees.filter(tree=>tree.z<286).length>=300);
  assert.ok(trees.filter(tree=>tree.z>286).length>=60);
  for(const lot of lots.filter(lot=>lot.style==='residential'))assert.ok(trees.filter(tree=>tree.lotId===lot.id).length>=2,'house has a bare yard: '+lot.id);
  for(const tree of trees){
    const lot=lots.find(lot=>lot.id===tree.lotId)!,face=streetFacade(lot),c=Math.cos(face.rotation),s=Math.sin(face.rotation),dx=tree.x-lot.x,dz=tree.z-lot.z,x=dx*c-dz*s,z=dx*s+dz*c;
    const w=Math.min(face.width*.76,17),d=Math.min(face.half*1.36,14);
    assert.ok(Math.abs(x)<face.width/2-.9&&Math.abs(z)<face.half-.9,'tree lies in a fence');
    assert.ok(z<0,'tree obstructs the front entrance');
    assert.ok(Math.hypot(Math.max(0,Math.abs(x)-w/2),Math.max(0,Math.abs(z)-d/2))>=1.2-.00001,'tree trunk intersects a house');
    assert.ok(distanceToStreets(tree.x,tree.z)>5,'yard tree blocks the footway');
  }
});

test('dense yard grass covers both housing districts while preserving walls and entrance paths',()=>{
  const lots=planCityLots(),grass=residentialGrass(lots),byId=new Map(lots.map(lot=>[lot.id,{lot,face:streetFacade(lot)}]));
  assert.ok(grass.length>45000,'residential lawns are still sparse');
  assert.ok(grass.filter(point=>point.z>286).length>8000,'island lawns are still sparse');
  for(const point of grass){
    const {lot,face}=byId.get(point.lotId)!,c=Math.cos(face.rotation),s=Math.sin(face.rotation),dx=point.x-lot.x,dz=point.z-lot.z,x=dx*c-dz*s,z=dx*s+dz*c,w=Math.min(face.width*.76,17),d=Math.min(face.half*1.36,14);
    assert.ok(Math.abs(x)>=w/2+.3999||Math.abs(z)>=d/2+.4999,'grass grows through a house wall');
    assert.ok(z<=d/2-.2001||Math.abs(x)>=2.9999,'grass blocks a porch or entrance path');
    assert.ok(localStreetClearance(point.x,point.z,'',6)>=4.2999,'grass covers a public footway');
  }
});
