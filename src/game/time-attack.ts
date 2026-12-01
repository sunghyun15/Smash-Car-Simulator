import {TIME_ATTACK_COURSE,type TimeAttackCourse,type RacePoint,type RaceGate} from './time-attack-course';

export type RacePhase='idle'|'staging'|'countdown'|'running'|'returning'|'finished';
export interface RaceRecord {id:string;name:string;timeMs:number;date:string}
export const RACE_FADE_OUT=.45,RACE_FADE_HOLD=.3,RACE_FADE_IN=.6;
export const RACE_TRANSITION_SECONDS=RACE_FADE_OUT+RACE_FADE_HOLD+RACE_FADE_IN;
export const RACE_NAME_LENGTH=16;
export interface TimeAttackSnapshot {
  phase:RacePhase;ready:boolean;countdown:number;go:boolean;elapsedMs:number;checkpoint:number;total:number;fadeOpacity:number;suggestedName:string;
  bestMs:number|null;nextDistance:number;wrongWay:boolean;offCourse:boolean;
  result:{timeMs:number;rank:number;newBest:boolean}|null;
}
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
const key=(course:TimeAttackCourse)=>'smash-time-attack:'+course.id;
function browserStorage():StorageLike|null {try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}}
export function normalizeRaceName(value:string):string {return Array.from(value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/gu,' ').trim()).slice(0,RACE_NAME_LENGTH).join('');}
export function formatRaceTime(ms:number):string {
  const n=Math.max(0,Math.floor(ms));return `${String(Math.floor(n/60000)).padStart(2,'0')}:${String(Math.floor(n/1000)%60).padStart(2,'0')}.${String(n%1000).padStart(3,'0')}`;
}
function readRecords(storage:StorageLike|null,course:TimeAttackCourse):RaceRecord[]{
  try {const value=JSON.parse(storage?.getItem(key(course))??'[]');return Array.isArray(value)?value.filter(r=>r&&typeof r.id==='string'&&r.id.length<100&&Number.isFinite(r.timeMs)&&r.timeMs>1000&&r.timeMs<86400000&&typeof r.date==='string'&&Number.isFinite(Date.parse(r.date))).map(r=>({...r,name:typeof r.name==='string'?normalizeRaceName(r.name)||'RACER':'RACER'})).sort((a,b)=>a.timeMs-b.timeMs).slice(0,10):[];}catch{return [];}
}
export function gateCrossing(from:RacePoint,to:RacePoint,gate:RaceGate):number|null {
  const a=(from.x-gate.x)*gate.nx+(from.z-gate.z)*gate.nz,b=(to.x-gate.x)*gate.nx+(to.z-gate.z)*gate.nz;
  if(a>0||b<0||b-a<.00001)return null;
  const t=-a/(b-a),x=from.x+(to.x-from.x)*t-gate.x,z=from.z+(to.z-from.z)*t-gate.z,y=from.y+(to.y-from.y)*t;
  return Math.abs(x*gate.nz-z*gate.nx)<=gate.width/2&&y>gate.y-1&&y<gate.y+5.5?t:null;
}
function sweptDistance(from:RacePoint,to:RacePoint,p:RacePoint):number {
  const dx=to.x-from.x,dz=to.z-from.z,t=Math.max(0,Math.min(1,((p.x-from.x)*dx+(p.z-from.z)*dz)/Math.max(.00001,dx*dx+dz*dz)));
  return Math.hypot(from.x+dx*t-p.x,from.z+dz*t-p.z);
}

/** Pure ordered race/timing state; visual gates and physics remain separate. */
export class TimeAttack {
  phase:RacePhase='idle';remaining=3;elapsedMs=0;checkpoint=0;progress=0;revision=0;
  ready=false;wrongWay=false;offCourse=false;nextDistance=0;goRemaining=0;
  readonly collected=new Set<number>();
  records:RaceRecord[];
  result:TimeAttackSnapshot['result']=null;
  private previous:RacePoint;
  private transitionElapsed=0;
  private pendingRecord:RaceRecord|null=null;
  private lastName='';
  constructor(readonly course=TIME_ATTACK_COURSE,private storage=browserStorage(),private now=()=>Date.now()){
    this.previous={...course.start};this.records=readRecords(storage,course);this.lastName=this.records.find(r=>r.name!=='RACER')?.name??'';
  }
  get active():boolean{return this.phase!=='idle';}
  get guidanceVisible():boolean{return this.phase==='countdown'||this.phase==='running';}
  get controlsLocked():boolean{return this.active&&this.phase!=='running';}
  get fadeOpacity():number {
    if(this.phase!=='staging'&&this.phase!=='returning')return 0;
    const t=this.transitionElapsed,linear=t<RACE_FADE_OUT?t/RACE_FADE_OUT:t<RACE_FADE_OUT+RACE_FADE_HOLD?1:1-(t-RACE_FADE_OUT-RACE_FADE_HOLD)/RACE_FADE_IN;
    const a=Math.max(0,Math.min(1,linear));return a*a*(3-2*a);
  }
  canEnter(position:RacePoint):boolean{return this.phase==='idle'&&Math.hypot(position.x-this.course.start.x,position.z-this.course.start.z)<12&&Math.abs(position.y-this.course.start.y)<4;}
  start():void {this.phase='staging';this.transitionElapsed=0;this.ready=false;this.remaining=3;this.elapsedMs=this.checkpoint=this.progress=this.goRemaining=0;this.nextDistance=this.course.gates[0].distance;this.collected.clear();this.result=null;this.pendingRecord=null;this.wrongWay=this.offCourse=false;this.previous={...this.course.start};this.revision++;}
  cancel():void {this.phase='idle';this.ready=false;this.transitionElapsed=0;this.remaining=3;this.elapsedMs=this.checkpoint=this.progress=this.goRemaining=this.nextDistance=0;this.collected.clear();this.result=null;this.pendingRecord=null;this.wrongWay=this.offCourse=false;this.revision++;}
  saveResult(value:string):boolean {
    const name=normalizeRaceName(value);if(this.phase!=='finished'||!this.pendingRecord||!name)return false;
    const record={...this.pendingRecord,name};this.records=[...this.records,record].sort((a,b)=>a.timeMs-b.timeMs).slice(0,10);this.lastName=name;this.pendingRecord=null;
    try{this.storage?.setItem(key(this.course),JSON.stringify(this.records));}catch{/* Keep the named record in memory when browser storage is unavailable. */}
    this.cancel();return true;
  }
  update(seconds:number,position:RacePoint,paused=false):{align:boolean;prepared:boolean;resultReady:boolean;go:boolean;passed:number[];refills:number;finished:boolean} {
    const events={align:false,prepared:false,resultReady:false,go:false,passed:[] as number[],refills:0,finished:false};
    this.ready=this.canEnter(position);if(paused)return events;
    const dt=Math.max(0,Number.isFinite(seconds)?seconds:0);this.goRemaining=Math.max(0,this.goRemaining-dt);
    if(this.phase==='staging'||this.phase==='returning'){
      const before=this.transitionElapsed;this.transitionElapsed+=dt;events.align=before<RACE_FADE_OUT&&this.transitionElapsed>=RACE_FADE_OUT;
      if(this.transitionElapsed>=RACE_TRANSITION_SECONDS-1e-8){
        if(this.phase==='staging'){this.phase='countdown';this.remaining=3;events.prepared=true;}
        else{this.phase='finished';this.elapsedMs=this.checkpoint=this.progress=this.goRemaining=this.nextDistance=0;this.collected.clear();events.resultReady=true;}
        this.revision++;
      }
      return events;
    }
    if(this.phase==='countdown'){
      this.remaining=Math.max(0,this.remaining-dt);
      if(this.remaining<=.000001){this.phase='running';this.elapsedMs=0;this.goRemaining=.8;events.go=true;this.previous={...position};this.revision++;}
      return events;
    }
    if(this.phase!=='running'){this.previous={...position};return events;}
    const before=this.elapsedMs;this.elapsedMs+=dt*1000;
    const gate=this.course.gates[this.checkpoint],last=this.course.gates[this.checkpoint-1];
    const projection=this.course.project(position,Math.max(0,(last?.distance??0)-9),gate.distance+10);
    this.progress=projection.distance;this.offCourse=projection.error>16;this.nextDistance=Math.max(0,gate.distance-this.progress);
    this.wrongWay=dt>0&&((position.x-this.previous.x)*projection.nx+(position.z-this.previous.z)*projection.nz)/dt< -3;
    let previousFraction=-1;
    while(this.checkpoint<this.course.gates.length){
      const target=this.course.gates[this.checkpoint],fraction=gateCrossing(this.previous,position,target);
      if(fraction===null||fraction<previousFraction)break;previousFraction=fraction;
      if(target.finish){
        this.elapsedMs=before+dt*1000*fraction;this.phase='returning';this.transitionElapsed=0;this.goRemaining=0;events.finished=true;
        const oldBest=this.records[0]?.timeMs??Infinity,record={id:`${this.now()}-${Math.random().toString(36).slice(2,8)}`,name:'',timeMs:Math.round(this.elapsedMs),date:new Date(this.now()).toISOString()};
        const all=[...this.records,record].sort((a,b)=>a.timeMs-b.timeMs),rank=all.findIndex(r=>r.id===record.id)+1;
        this.pendingRecord=record;this.result={timeMs:record.timeMs,rank,newBest:record.timeMs<oldBest};
        this.revision++;break;
      }
      this.checkpoint++;events.passed.push(this.checkpoint);this.revision++;
    }
    if(this.phase==='running')this.course.cells.forEach((cell,index)=>{
      if(this.collected.has(index)||Math.abs(cell.distance-this.progress)>24||Math.abs(position.y-cell.y)>3)return;
      if(sweptDistance(this.previous,position,cell)<2.9){this.collected.add(index);events.refills++;this.revision++;}
    });
    this.previous={...position};return events;
  }
  snapshot():TimeAttackSnapshot {return {phase:this.phase,ready:this.ready,countdown:Math.max(1,Math.ceil(this.remaining)),go:this.goRemaining>0,elapsedMs:this.elapsedMs,checkpoint:this.checkpoint,total:this.course.gates.length-1,fadeOpacity:this.fadeOpacity,suggestedName:this.lastName,bestMs:this.records[0]?.timeMs??null,nextDistance:this.nextDistance,wrongWay:this.wrongWay,offCourse:this.offCourse,result:this.result};}
}
