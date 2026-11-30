import type * as CANNON from 'cannon-es';

const launches=new WeakMap<CANNON.Body,number>();
export function markVehicleLaunch(body:CANNON.Body):void {launches.set(body,(body.world?.time??0)+.2);}
export function hasRecentVehicleLaunch(body:CANNON.Body):boolean {return (launches.get(body)??-1)>(body.world?.time??0);}
