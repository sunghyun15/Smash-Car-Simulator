import test from 'node:test';
import assert from 'node:assert/strict';
import {STREETS,LANDMARK_SITES,planCityLots,curbSites,cityTrafficLoops,distanceToStreets,sampleStreet,lotStreetClearance} from './city-plan';

test('city plots leave clearance for the roads, public landmarks and each other',()=>{
  const lots=planCityLots();
  assert.ok(lots.length>=200,'city is missing developed neighborhoods: '+lots.length);
  for(const lot of lots){
    assert.ok(lotStreetClearance(lot.x,lot.z,lot.w,lot.d)>5,lot.id+' overlaps a street or sidewalk');
    for(const site of LANDMARK_SITES)assert.ok(Math.abs(lot.x-site.x)>lot.w/2+site.w/2+3||Math.abs(lot.z-site.z)>lot.d/2+site.d/2+3,lot.id+' overlaps '+site.id);
    for(const other of lots)if(other!==lot)assert.ok(Math.abs(lot.x-other.x)>(lot.w+other.w)/2+3.9||Math.abs(lot.z-other.z)>(lot.d+other.d)/2+3.9,lot.id+' overlaps '+other.id);
  }
});

test('parked cars occupy curb bays and leave landmark entrances open',()=>{
  const sites=curbSites(),buildings=planCityLots();assert.ok(sites.length>40);
  for(const site of sites){
    const street=STREETS.find(road=>road.id===site.street)!;
    const centerline=sampleStreet(street).reduce((best,p)=>Math.min(best,Math.hypot(site.x-p.x,site.z-p.z)),Infinity);
    assert.ok(centerline>street.width/2+.9,'parked car intrudes into moving traffic');
    assert.ok(centerline<street.width/2+2,'parked car is on the sidewalk');
    assert.ok(Math.abs(Math.hypot(site.outX,site.outZ)-1)<.01);
    for(const building of buildings)assert.ok(Math.abs(site.x-building.x)>building.w/2+2.4||Math.abs(site.z-building.z)>building.d/2+2.4,'parked car overlaps '+building.id);
  }
});

test('civilian routes follow real streets or the harbor bridge rather than the removed grid',()=>{
  for(const [index,loop] of cityTrafficLoops().entries())for(const [x,z] of loop){
    const onBridge=Math.abs(x)<12&&z>=108&&z<=283;
    assert.ok(onBridge||distanceToStreets(x,z)<0,'traffic route '+index+' leaves the road at '+[x,z]);
  }
});


test('houses form neighborhoods and both city centers have a varied high-rise skyline',()=>{
  const lots=planCityLots(),houses=lots.filter(lot=>lot.style==='residential');
  assert.ok(houses.filter(lot=>lot.district==='residential').length>=60,'mainland has no established housing district');
  assert.ok(houses.filter(lot=>lot.district==='harbor-residential').length>=15,'the island is missing housing');
  assert.ok(houses.every(lot=>lot.h<=13),'detached houses became office towers');
  for(const island of [false,true]){
    const district=lots.filter(lot=>(lot.z>286)===island),towers=district.filter(lot=>lot.skyline);
    assert.equal(towers.length,3,'both centers need three skyline landmarks');
    assert.equal(new Set(towers.map(lot=>lot.skyline)).size,3,'tower silhouettes are all identical');
    assert.ok(towers.every(lot=>lot.h>=80),'landmark towers are too low');
    assert.ok(district.some(lot=>!lot.skyline&&lot.h>=26&&lot.h<=34),'the skyline has no intermediate height');
    for(const tower of towers)for(const other of towers)if(tower!==other)assert.ok(Math.hypot(tower.x-other.x,tower.z-other.z)>75,'tall buildings crowd into one location');
  }
});
