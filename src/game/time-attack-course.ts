import {STREETS,sampleStreet} from './city-plan';
import {CITY_SCALE} from './scale-config';
import {worldGroundHeightAt} from './world-scale';

export interface RacePoint {x:number;y:number;z:number}
export interface RaceGate extends RacePoint {index:number;distance:number;nx:number;nz:number;width:number;finish:boolean}
export interface RaceCell extends RacePoint {distance:number}
export interface RaceTurnBarrier extends RacePoint {distance:number;nx:number;nz:number;width:number}
type XY=readonly [number,number];
interface RoadSection {streetId:string;points:XY[]}
const roads=new Map(STREETS.map(street=>[street.id,{street,samples:sampleStreet(street,1.2)}]));

function section(id:string,from:XY,to:XY,direction=1):RoadSection {
  const {street,samples}=roads.get(id)!;
  const nearest=(p:XY)=>{let best=0,d=Infinity;for(let i=0;i<samples.length;i++){const n=(samples[i].x-p[0])**2+(samples[i].z-p[1])**2;if(n<d){best=i;d=n;}}return best;};
  const first=nearest(from),last=nearest(to),step=street.closed?direction:Math.sign(last-first)||1,result:XY[]=[];
  for(let i=first,count=0;count<=samples.length;count++,i=(i+step+samples.length)%samples.length){result.push([samples[i].x,samples[i].z]);if(i===last)break;}
  return {streetId:id,points:result};
}

/** The S → 1…15 → F course traced on the user's annotated city map. */
export class TimeAttackCourse {
  readonly id='downtown-loop-v1';
  readonly name='도심 순환 타임어택';
  readonly points:RacePoint[]=[];
  readonly distances:number[]=[];
  readonly gates:RaceGate[]=[];
  readonly cells:RaceCell[]=[];
  readonly turnBarriers:RaceTurnBarrier[]=[];
  readonly minimapPoints:{x:number;z:number}[]=[];
  readonly start:RacePoint;
  readonly startYaw:number;
  readonly length:number;
  constructor(){
    const boundaries:{distance:number;width:number;finish:boolean}[]=[];
    const joins:{distance:number;fromRoad:string}[]=[];let previousRoad='';
    const append=(parts:RoadSection[],width:number,finish=false)=>{
      for(const part of parts){
        if(previousRoad&&previousRoad!==part.streetId)joins.push({distance:this.distances.at(-1)!,fromRoad:previousRoad});
        previousRoad=part.streetId;
        for(const [dx,dz] of part.points){
          const x=dx*CITY_SCALE,z=dz*CITY_SCALE,last=this.points.at(-1);
          if(last&&Math.hypot(last.x-x,last.z-z)<.02)continue;
          this.distances.push(last?this.distances.at(-1)!+Math.hypot(last.x-x,last.z-z):0);
          this.points.push({x,y:worldGroundHeightAt(x,z)+.105*CITY_SCALE,z});
        }
      }
      boundaries.push({distance:this.distances.at(-1)!,width:width*CITY_SCALE,finish});
    };
    append([section('central',[-30,0],[120,0])],16);
    append([section('central',[120,0],[307,0])],16);
    append([section('central',[307,0],[442,-22])],16);
    append([section('central',[442,-22],[550,22])],16);
    append([section('east-garden',[550,22],[320,28],1)],14);
    append([section('east-garden',[320,28],[320,0],1),section('central',[320,0],[307,0]),section('downtown',[307,0],[267,-120],-1)],14);
    append([section('downtown',[267,-120],[120,-120],-1)],14);
    append([section('downtown',[120,-120],[0,-120],-1)],14);
    append([section('north-south',[0,-120],[0,-160]),section('uptown-west',[0,-160],[-58,-225])],14);
    append([section('uptown-west',[-58,-225],[-274,-225])],14);
    append([section('west-old-town',[-274,-225],[-346,-78],-1)],14);
    append([section('west-old-town',[-346,-78],[-320,0],-1)],14);
    append([section('central',[-320,0],[-120,0])],16);
    append([section('downtown',[-120,0],[-115,104],-1)],14);
    append([section('downtown',[-115,104],[0,112],-1),section('north-south',[0,112],[0,96])],16);
    append([section('north-south',[0,96],[0,28])],16,true);
    this.length=this.distances.at(-1)!;this.start={...this.points[0]};
    const initial=this.at(3);this.startYaw=Math.atan2(initial.x-this.start.x,initial.z-this.start.z);
    boundaries.forEach((boundary,index)=>{
      // Place gates just before junctions so turning early cannot miss the plane.
      const distance=boundary.distance-(boundary.finish?0:18),p=this.at(distance),before=this.at(distance-.7),after=this.at(distance+.7),length=Math.hypot(after.x-before.x,after.z-before.z)||1;
      this.gates.push({...p,index:index+1,distance,nx:(after.x-before.x)/length,nz:(after.z-before.z)/length,width:boundary.width,finish:boundary.finish});
    });
    for(const join of joins){
      const centre=this.at(join.distance),before=this.at(join.distance-12),after=this.at(join.distance+14),il=Math.hypot(centre.x-before.x,centre.z-before.z)||1,ol=Math.hypot(after.x-centre.x,after.z-centre.z)||1;
      const ix=(centre.x-before.x)/il,iz=(centre.z-before.z)/il,ox=(after.x-centre.x)/ol,oz=(after.z-centre.z)/ol;
      if(ix*ox+iz*oz>.85)continue;
      const road=roads.get(join.fromRoad)!,width=(road.street.width+(road.street.parking?5.6:0))*CITY_SCALE-.4;
      let best:typeof road.samples[number]|undefined,bestScore=-Infinity;
      for(const sample of road.samples){
        const dx=sample.x*CITY_SCALE-centre.x,dz=sample.z*CITY_SCALE-centre.z,distance=Math.hypot(dx,dz);if(distance<14||distance>26)continue;
        const forward=(dx*ix+dz*iz)/distance,outgoing=(dx*ox+dz*oz)/distance;
        if(forward<.6||outgoing>.65)continue;
        if(this.project({x:sample.x*CITY_SCALE,z:sample.z*CITY_SCALE},join.distance-20,join.distance+45).error<width/2+1.8)continue;
        const score=forward-Math.abs(distance-18)*.015;if(score>bestScore){best=sample;bestScore=score;}
      }
      if(best){const x=best.x*CITY_SCALE,z=best.z*CITY_SCALE,sign=best.tx*ix+best.tz*iz>=0?1:-1;this.turnBarriers.push({x,z,y:worldGroundHeightAt(x,z)+.105*CITY_SCALE,distance:join.distance,nx:best.tx*sign,nz:best.tz*sign,width});}
    }
    for(let distance=62;distance<this.length-35;distance+=88){
      if(this.gates.some(gate=>Math.abs(gate.distance-distance)<11))distance+=18;
      this.cells.push({...this.at(distance),distance});
    }
    for(let distance=0;distance<this.length;distance+=5)this.minimapPoints.push(this.at(distance));
    this.minimapPoints.push(this.at(this.length));
  }
  at(distance:number):RacePoint {
    const d=Math.max(0,Math.min(this.length??this.distances.at(-1)??0,distance));let low=0,high=this.distances.length-1;
    while(low<high){const mid=(low+high+1)>>1;if(this.distances[mid]<=d)low=mid;else high=mid-1;}
    const a=this.points[low],b=this.points[Math.min(low+1,this.points.length-1)],span=(this.distances[low+1]??d)-this.distances[low],t=span>0?(d-this.distances[low])/span:0;
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};
  }
  project(position:{x:number;z:number},min:number,max:number):{distance:number;error:number;nx:number;nz:number} {
    let best=Infinity,distance=min,nx=0,nz=1;
    for(let i=1;i<this.points.length;i++){
      if(this.distances[i]<min||this.distances[i-1]>max)continue;
      const a=this.points[i-1],b=this.points[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz)||1,t=Math.max(0,Math.min(1,((position.x-a.x)*dx+(position.z-a.z)*dz)/(length*length))),error=Math.hypot(position.x-a.x-dx*t,position.z-a.z-dz*t);
      if(error<best){best=error;distance=this.distances[i-1]+length*t;nx=dx/length;nz=dz/length;}
    }
    return {distance,error:best,nx,nz};
  }
}

export const TIME_ATTACK_COURSE=new TimeAttackCourse();
