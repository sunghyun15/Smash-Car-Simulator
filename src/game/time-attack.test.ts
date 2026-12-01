import test from 'node:test';
import assert from 'node:assert/strict';
import {TIME_ATTACK_COURSE as course,type RacePoint} from './time-attack-course';
import {TimeAttack,gateCrossing,formatRaceTime,normalizeRaceName,RACE_TRANSITION_SECONDS} from './time-attack';
import {distanceToStreets} from './city-plan';
import {CITY_SCALE} from './scale-config';

const pose=(distance:number):RacePoint=>{const p=course.at(distance);return {...p,y:p.y+.65};};
const start=(race:TimeAttack)=>{race.start();race.update(RACE_TRANSITION_SECONDS,pose(0));race.update(3,pose(0));assert.equal(race.phase,'running');};
const complete=(race:TimeAttack,step=.06)=>{start(race);for(let d=2;d<course.length+2;d+=2)race.update(step,pose(d));assert.equal(race.phase,'returning');race.update(RACE_TRANSITION_SECONDS,pose(0));assert.equal(race.phase,'finished');};

test('the annotated S, fifteen gates and F follow real street curves with no shortcut through buildings',()=>{
  assert.equal(course.gates.length,16);assert.equal(course.gates.at(-1)!.finish,true);assert.ok(course.length>1400&&course.length<2300);
  assert.ok(Math.abs(course.start.x+30*CITY_SCALE)<1);assert.ok(Math.abs(course.at(course.length).z-28*CITY_SCALE)<1);
  for(let i=1;i<course.points.length;i++)assert.ok(Math.hypot(course.points[i].x-course.points[i-1].x,course.points[i].z-course.points[i-1].z)<3,'a route segment cuts across a block');
  for(let d=0;d<course.length;d+=9){const p=course.at(d);assert.ok(distanceToStreets(p.x/CITY_SCALE,p.z/CITY_SCALE)<.5,'the navigation leaves the actual road');}
  assert.ok(course.gates.every((gate,i)=>i===0||gate.distance>course.gates[i-1].distance));
});

test('countdown and pause do not consume race time or allow checkpoints and nitro pickups',()=>{
  const race=new TimeAttack(course,null);race.start();race.update(RACE_TRANSITION_SECONDS,pose(0));
  const first=race.update(2.9,pose(140));assert.equal(race.phase,'countdown');assert.equal(race.checkpoint,0);assert.equal(race.elapsedMs,0);assert.equal(first.refills,0);
  race.update(10,pose(0),true);assert.ok(race.remaining>.09);race.update(.1,pose(0));assert.equal(race.phase,'running');assert.equal(race.elapsedMs,0);
  race.update(.5,pose(2));const elapsed=race.elapsedMs;race.update(5,pose(5),true);assert.equal(race.elapsedMs,elapsed);
});

test('swept gates detect a fast forward crossing but reject reverse travel, wrong lanes and high flyovers',()=>{
  const g=course.gates[0],from={x:g.x-g.nx*12,y:g.y+.6,z:g.z-g.nz*12},to={x:g.x+g.nx*15,y:g.y+.6,z:g.z+g.nz*15};
  assert.ok(gateCrossing(from,to,g)!>0);assert.equal(gateCrossing(to,from,g),null);
  const offset=(p:RacePoint)=>({...p,x:p.x+g.nz*20,z:p.z-g.nx*20});assert.equal(gateCrossing(offset(from),offset(to),g),null);assert.equal(gateCrossing({...from,y:20},{...to,y:20},g),null);
});

test('visiting gate two via another street cannot skip the first gate',()=>{
  const race=new TimeAttack(course,null);start(race);const g=course.gates[1];
  race.update(1,{...pose(0),z:50});race.update(1,{x:g.x-g.nx*2,y:g.y+.6,z:50});race.update(1,{x:g.x-g.nx*2,y:g.y+.6,z:g.z-g.nz*2});race.update(1,{x:g.x+g.nx*2,y:g.y+.6,z:g.z+g.nz*2});
  assert.equal(race.checkpoint,0);assert.equal(race.phase,'running');
});

test('course nitro is race-only, collected once with swept contact, and resets on retry',()=>{
  const race=new TimeAttack(course,null),cell=course.cells[0];assert.equal(race.update(1,pose(cell.distance)).refills,0);
  start(race);assert.equal(race.update(1,pose(cell.distance+1)).refills,1);assert.equal(race.update(.1,pose(cell.distance-1)).refills,0);assert.equal(race.collected.size,1);
  race.cancel();assert.equal(race.active,false);assert.equal(race.collected.size,0);start(race);assert.equal(race.update(1,pose(cell.distance+1)).refills,1);
});

test('named runs save once after return, rank by time, and survive a new race instance',()=>{
  const values=new Map<string,string>(),storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};
  const race=new TimeAttack(course,storage);complete(race);assert.equal(race.checkpoint,0);assert.equal(race.records.length,0);assert.equal(race.result!.rank,1);assert.equal(values.size,0,'an unnamed result was saved');
  const previous=race.result!.timeMs;assert.equal(race.saveResult('  인제  드라이버  '),true);assert.equal(race.records[0].name,'인제 드라이버');assert.equal(race.phase,'idle');assert.equal(race.saveResult('duplicate'),false);
  race.update(5,pose(course.length));assert.equal(race.records.length,1,'finish saved every frame');
  complete(race,.04);assert.ok(race.result!.timeMs<previous);assert.equal(race.result!.newBest,true);assert.equal(race.result!.rank,1);const best=race.result!.timeMs;race.saveResult('FAST RC');
  const reloaded=new TimeAttack(course,storage);assert.equal(reloaded.records.length,2);assert.equal(reloaded.records[0].timeMs,best);assert.equal(reloaded.records[0].name,'FAST RC');
});

test('finish timing interpolates the crossing within the render frame',()=>{
  const race=new TimeAttack(course,null);start(race);race.checkpoint=15;const gate=course.gates[15];
  race.update(.1,{x:gate.x-gate.nx*7,y:gate.y+.6,z:gate.z-gate.nz*7});race.elapsedMs=10000;
  race.update(.5,{x:gate.x+gate.nx*3,y:gate.y+.6,z:gate.z+gate.nz*3});assert.equal(race.phase,'returning');assert.ok(Math.abs(race.result!.timeMs-10350)<=1);
});

test('corrupt or unavailable browser storage never prevents racing',()=>{
  const invalid=new TimeAttack(course,{getItem:()=>'{broken',setItem:()=>{throw Error('storage disabled');}});assert.equal(invalid.records.length,0);complete(invalid);assert.equal(invalid.phase,'finished');assert.equal(invalid.saveResult('RC'),true);assert.equal(invalid.records.length,1);assert.equal(invalid.phase,'idle');
  assert.equal(formatRaceTime(62345),'01:02.345');assert.equal(formatRaceTime(-4),'00:00.000');
});

test('fade reaches black before alignment, counts down after reveal, and freezes on pause',()=>{
  const race=new TimeAttack(course,null);race.start();assert.equal(race.phase,'staging');assert.equal(race.controlsLocked,true);
  assert.equal(race.update(.2,pose(80)).align,false);const faded=race.fadeOpacity;assert.ok(faded>0&&faded<1);assert.equal(race.elapsedMs,0);
  race.update(10,pose(80),true);assert.equal(race.fadeOpacity,faded);assert.equal(race.phase,'staging');
  assert.equal(race.update(.25,pose(80)).align,true);assert.equal(race.fadeOpacity,1);assert.equal(race.update(.2,pose(0)).align,false);
  assert.equal(race.update(.7,pose(0)).prepared,true);assert.equal(race.phase,'countdown');assert.equal(race.fadeOpacity,0);assert.equal(race.remaining,3);
  race.update(3,pose(0));assert.equal(race.phase,'running');assert.equal(race.controlsLocked,false);
});

test('finishing restores the free-drive UI and start prompt after a valid name is submitted',()=>{
  const race=new TimeAttack(course,null);complete(race);assert.equal(race.controlsLocked,true);assert.equal(race.guidanceVisible,false);assert.equal(race.elapsedMs,0);assert.equal(race.checkpoint,0);assert.equal(race.canEnter(pose(0)),false);
  assert.equal(race.saveResult(' \n '),false);assert.equal(race.phase,'finished');assert.equal(race.saveResult('테스트'),true);race.update(0,pose(0));
  assert.equal(race.phase,'idle');assert.equal(race.controlsLocked,false);assert.equal(race.ready,true);assert.equal(race.result,null);assert.equal(race.elapsedMs,0);assert.equal(race.checkpoint,0);assert.equal(race.goRemaining,0);assert.equal(race.fadeOpacity,0);assert.equal(race.collected.size,0);
  assert.equal(race.canEnter(pose(0)),true);assert.equal(race.canEnter(pose(300)),false);race.start();assert.equal(race.phase,'staging');
});

test('old unnamed local records remain readable and names are bounded plain text',()=>{
  const storage={getItem:()=>JSON.stringify([{id:'old',timeMs:60000,date:'2026-12-01T01:00:00Z'}]),setItem:()=>{}};
  assert.equal(new TimeAttack(course,storage).records[0].name,'RACER');assert.equal(normalizeRaceName('  RC\n\t  민수  '),'RC 민수');assert.equal(Array.from(normalizeRaceName('가'.repeat(30))).length,16);
});

test('turn prohibition walls cover wrong road branches without crossing the drivable racing line',()=>{
  assert.ok(course.turnBarriers.length>=5);
  for(const wall of course.turnBarriers){
    assert.ok(distanceToStreets(wall.x/CITY_SCALE,wall.z/CITY_SCALE)<.5);
    const gate={...wall,index:0,finish:false};
    for(let d=wall.distance-105;d<wall.distance+14;d+=.75){const a=pose(d),b=pose(d+.75);assert.equal(gateCrossing(a,b,gate),null,'a guidance wall crosses the route');assert.equal(gateCrossing(b,a,gate),null,'the reverse side of a guidance wall crosses the route');}
  }
});
