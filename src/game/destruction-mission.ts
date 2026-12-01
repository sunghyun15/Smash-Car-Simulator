import {CITY_SCALE} from './scale-config';
import {worldSurfaceHeightAt} from './world-scale';
import {balancedPropPoints} from './rules';
import {normalizeRaceName,RACE_FADE_OUT,RACE_FADE_HOLD,RACE_FADE_IN,RACE_TRANSITION_SECONDS,type RacePhase} from './time-attack';
import type {PropKind} from './types';

export const DESTRUCTION_DURATION=60;
export const DESTRUCTION_STORAGE_KEY='smash-destruction:prop-rush-v1';
const x=20*CITY_SCALE,z=-24*CITY_SCALE;
// Keep the board against the mart's south facade, west of the entrance and carts.
export const DESTRUCTION_SITE={start:{x,z,y:worldSurfaceHeightAt(x,z)+.035},yaw:0,board:{x:36*CITY_SCALE,z:-35.8*CITY_SCALE}};
export interface DestructionRecord {id:string;name:string;score:number;destroyed:number;date:string}
export interface DestructionSnapshot {
  phase:RacePhase;ready:boolean;countdown:number;go:boolean;remaining:number;score:number;destroyed:number;combo:number;best:number;fadeOpacity:number;suggestedName:string;
  result:{score:number;destroyed:number;rank:number;newBest:boolean}|null;
}
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
function browserStorage():StorageLike|null {try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}}
const order=(a:DestructionRecord,b:DestructionRecord)=>b.score-a.score||b.destroyed-a.destroyed||a.date.localeCompare(b.date);
function readRecords(storage:StorageLike|null):DestructionRecord[]{
  try{const rows=JSON.parse(storage?.getItem(DESTRUCTION_STORAGE_KEY)??'[]');return Array.isArray(rows)?rows.filter(r=>r&&typeof r.id==='string'&&r.id.length<100&&typeof r.name==='string'&&normalizeRaceName(r.name)&&Number.isInteger(r.score)&&r.score>=0&&r.score<=100_000_000&&Number.isInteger(r.destroyed)&&r.destroyed>=0&&typeof r.date==='string'&&Number.isFinite(Date.parse(r.date))).map(r=>({...r,name:normalizeRaceName(r.name)})).sort(order).slice(0,10):[];}catch{return [];}
}

export class DestructionMission {
  phase:RacePhase='idle';ready=false;remaining=DESTRUCTION_DURATION;score=0;destroyed=0;combo=0;comboTimer=0;
  records:DestructionRecord[];result:DestructionSnapshot['result']=null;
  private transition=0;private count=3;private goTime=0;private lastName='';private pending:DestructionRecord|null=null;
  private readonly scored=new Set<number>();
  constructor(private storage:StorageLike|null=browserStorage(),private now=()=>Date.now()) {this.records=readRecords(storage);this.lastName=this.records[0]?.name??'';}
  get active():boolean{return this.phase!=='idle';}
  get controlsLocked():boolean{return this.active&&this.phase!=='running';}
  get fadeOpacity():number {if(this.phase!=='staging'&&this.phase!=='returning')return 0;const t=this.transition,a=Math.max(0,Math.min(1,t<RACE_FADE_OUT?t/RACE_FADE_OUT:t<RACE_FADE_OUT+RACE_FADE_HOLD?1:1-(t-RACE_FADE_OUT-RACE_FADE_HOLD)/RACE_FADE_IN));return a*a*(3-2*a);}
  canEnter(p:{x:number;y:number;z:number}):boolean {const s=DESTRUCTION_SITE.start;return !this.active&&Math.hypot(p.x-s.x,p.z-s.z)<10&&Math.abs(p.y-s.y)<4;}
  cancel():void {this.phase='idle';this.ready=false;this.remaining=DESTRUCTION_DURATION;this.score=this.destroyed=this.combo=this.comboTimer=this.transition=this.goTime=0;this.count=3;this.result=this.pending=null;this.scored.clear();}
  start():void {this.cancel();this.phase='staging';}
  recordSmash(id:number,kind:PropKind,basePoints:number,multiplier:number){
    let awarded=0;
    if(this.phase==='running'&&this.remaining>0&&!this.scored.has(id)){
      this.scored.add(id);this.destroyed++;
      const natural=kind==='rock'||kind.startsWith('tree');
      if(!natural){this.combo=Math.min(10,this.combo+1);this.comboTimer=3.8;}
      awarded=Math.round(balancedPropPoints(kind,basePoints)*Math.max(0,multiplier)*(natural?1:this.combo));this.score+=awarded;
    }
    return {nextScore:this.score,nextCombo:this.combo,comboTimer:this.comboTimer,awarded};
  }
  update(seconds:number,p:{x:number;y:number;z:number},paused=false){
    const events={align:false,prepared:false,go:false,finished:false,resultReady:false};this.ready=this.canEnter(p);if(paused)return events;
    const dt=Math.max(0,Number.isFinite(seconds)?seconds:0);this.goTime=Math.max(0,this.goTime-dt);
    if(this.phase==='staging'||this.phase==='returning'){
      const before=this.transition;this.transition+=dt;events.align=before<RACE_FADE_OUT&&this.transition>=RACE_FADE_OUT;
      if(this.transition>=RACE_TRANSITION_SECONDS-1e-8){if(this.phase==='staging'){this.phase='countdown';this.count=3;events.prepared=true;}else{this.phase='finished';events.resultReady=true;}}
    }else if(this.phase==='countdown'){
      this.count=Math.max(0,this.count-dt);if(this.count<=1e-8){this.phase='running';this.remaining=DESTRUCTION_DURATION;this.goTime=.8;events.go=true;}
    }else if(this.phase==='running'){
      this.comboTimer=Math.max(0,this.comboTimer-dt);if(!this.comboTimer)this.combo=0;
      this.remaining=Math.max(0,this.remaining-dt);if(this.remaining<1e-8)this.remaining=0;
      if(!this.remaining){
        this.phase='returning';this.transition=0;this.goTime=0;events.finished=true;
        const record={id:`${this.now()}-${Math.random().toString(36).slice(2,8)}`,name:'',score:this.score,destroyed:this.destroyed,date:new Date(this.now()).toISOString()};
        const rank=[...this.records,record].sort(order).findIndex(r=>r.id===record.id)+1;this.pending=record;this.result={score:this.score,destroyed:this.destroyed,rank,newBest:this.score>(this.records[0]?.score??-1)};
      }
    }
    return events;
  }
  saveResult(value:string):boolean {
    const name=normalizeRaceName(value);if(this.phase!=='finished'||!this.pending||!name)return false;
    this.records=[...this.records,{...this.pending,name}].sort(order).slice(0,10);this.lastName=name;
    try{this.storage?.setItem(DESTRUCTION_STORAGE_KEY,JSON.stringify(this.records));}catch{/* Keep the local session usable when storage is unavailable. */}
    this.cancel();return true;
  }
  snapshot():DestructionSnapshot {return {phase:this.phase,ready:this.ready,countdown:Math.max(1,Math.ceil(this.count)),go:this.goTime>0,remaining:this.remaining,score:this.score,destroyed:this.destroyed,combo:this.combo,best:this.records[0]?.score??0,fadeOpacity:this.fadeOpacity,suggestedName:this.lastName,result:this.result};}
}
