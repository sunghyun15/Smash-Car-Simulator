import * as CANNON from 'cannon-es';
import type {AiVehicle,DestructibleProp} from './types';
import {COLLISION_GROUPS} from './rules';
import {markVehicleLaunch} from './vehicle-launch';
import {trafficImpactMass} from './impact-response';

export interface BlastOrigin {x:number;y:number;z:number}
export const BLAST_RADIUS=8.5;

export function blastVelocity(origin:BlastOrigin,target:BlastOrigin,radius=BLAST_RADIUS):CANNON.Vec3|null {
  const dx=target.x-origin.x,dy=target.y-origin.y,dz=target.z-origin.z,distance=Math.hypot(dx,dy,dz);
  if(distance>=radius)return null;
  const falloff=(1-distance/radius)**1.15,flat=Math.hypot(dx,dz),nx=flat>.05?dx/flat:0,nz=flat>.05?dz/flat:1;
  return new CANNON.Vec3(nx*18*falloff,(7+8*falloff)*falloff,nz*18*falloff);
}

/** A bounded, mass-independent arcade impulse; clustered pumps cannot stack unlimited lift. */
export function applyBlastImpulse(body:CANNON.Body,origin:BlastOrigin,radius=BLAST_RADIUS,response=1):boolean {
  if(body.type!==CANNON.Body.DYNAMIC||body.mass<=0)return false;
  const velocity=blastVelocity(origin,body.position,radius);if(!velocity)return false;velocity.scale(response,velocity);
  velocity.y=Math.max(0,Math.min(velocity.y,14-body.velocity.y));
  body.wakeUp();body.applyImpulse(velocity.scale(body.mass));
  markVehicleLaunch(body);
  body.angularVelocity.x+=velocity.z*.16;body.angularVelocity.z-=velocity.x*.16;
  return true;
}

/** Shared by the game and the full-world driving review; chains have a fixed frame budget. */
export class ExplosionSystem {
  private pending:DestructibleProp[]=[];
  constructor(private player:()=>CANNON.Body,private props:DestructibleProp[],private traffic:AiVehicle[],private smash:(prop:DestructibleProp,speed:number)=>void,private onDetonate?:(origin:BlastOrigin)=>void){}
  emit(source:DestructibleProp):void {this.pending.push(source);}
  clear():void {this.pending.length=0;}
  get pendingCount():number{return this.pending.length;}
  update(limit=4):void {
    for(let count=0;this.pending.length&&count<limit;count++){
      const source=this.pending.shift()!,origin=source.body.position,player=this.player();applyBlastImpulse(player,origin);
      this.onDetonate?.(origin);
      for(const prop of this.props){
        if(prop.smashed||prop.indestructible)continue;
        const distance=prop.body.position.distanceTo(origin);if(distance>=BLAST_RADIUS)continue;
        if(prop.isPhysicsToy)applyBlastImpulse(prop.body,origin,BLAST_RADIUS,Math.max(.4,Math.min(1.4,Math.sqrt(20/Math.max(2,prop.body.mass)))));
        else if(distance<BLAST_RADIUS*.75)this.smash(prop,12);
      }
      for(const ai of this.traffic)if(ai.body.position.distanceTo(origin)<BLAST_RADIUS){
        if(ai.launchedTimer<=0){ai.launchedTimer=3.2;ai.body.type=CANNON.Body.DYNAMIC;ai.body.mass=trafficImpactMass(ai.kind);ai.body.updateMassProperties();ai.body.collisionResponse=true;ai.body.collisionFilterMask=COLLISION_GROUPS.GROUND|COLLISION_GROUPS.CAR|COLLISION_GROUPS.TOY|COLLISION_GROUPS.AI;}
        applyBlastImpulse(ai.body,origin,BLAST_RADIUS,Math.max(.5,Math.min(1.25,Math.sqrt(190/Math.max(2,ai.body.mass)))));
      }
      if(import.meta.env?.DEV)document.body.dataset.lastBlast=JSON.stringify({kind:source.kind,origin:origin.toArray(),playerVelocity:player.velocity.toArray()});
    }
  }
}
