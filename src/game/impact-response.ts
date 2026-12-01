import type {PropKind,AiCarKind} from './types';

/** A real approaching contact can break a prop with a glancing hit, without turning a slow nudge into a launch. */
export function propContactSpeed(normalSpeed:number,relativeSpeed:number):number {
  if(!Number.isFinite(normalSpeed)||!Number.isFinite(relativeSpeed)||normalSpeed<=.05)return 0;
  const tangentSquared=Math.max(0,relativeSpeed*relativeSpeed-normalSpeed*normalSpeed);
  return Math.hypot(normalSpeed,.65*Math.sqrt(tangentSquared));
}

/** Playable weights in kg: enough separation to feel different without stopping the RC car dead. */
const PROP_MASS:Record<PropKind,number>={
  cone:3,crate:18,barrel:28,explosiveCrate:24,fuelPump:85,hydrant:40,lamp:55,
  bench:48,cafeTable:14,trashCan:9,mailbox:24,sign:12,fence:16,rack:22,cart:15,
  glassPanel:12,busStop:100,bollard:16,parkingBarrier:28,flowerBed:24,hoop:34,
  bowlingPin:5,bowlingBall:24,treePine:65,treeRound:75,treePalm:60,parkedCar:170,
  billboard:120,waterTower:150,brickWall:100,gasCanopy:180,containerStack:200,rock:45,
};

export function propImpactMass(kind:PropKind,halfExtents?:readonly number[]):number {
  if(kind==='rock'&&halfExtents){
    return Math.max(4,Math.min(135,halfExtents[0]*halfExtents[1]*halfExtents[2]*42));
  }
  return PROP_MASS[kind];
}

export function impactMotion(speed:number,mass:number,structure=false):{horizontal:number;upward:number;spin:number;bounce:number} {
  const closing=Math.max(0,speed),weight=Math.sqrt(Math.max(2,mass)/14);
  const horizontal=Math.min(structure?7:23,closing*(structure?.45:.86)/Math.max(.8,weight));
  // No minimum launch: a nudge can move a prop, but cannot throw it into the air.
  const lift=Math.max(0,closing-5);
  return {horizontal,upward:Math.min(structure?1.6:5,lift*.18/Math.max(.9,weight)),
    spin:Math.min(7,closing*.38/Math.max(.85,weight)),bounce:structure?.12:Math.max(.12,.29-weight*.025)};
}

export function impactVehicleRetention(speed:number,mass:number):number {
  const speedFactor=Math.max(.35,Math.min(1,speed/22));
  return 1-Math.min(.20,mass/(mass+650)*.32)*speedFactor;
}

export function buildingImpactMass(width:number,height:number,depth:number):number {
  return Math.max(180,Math.min(680,120+Math.sqrt(Math.max(1,width*depth))*9+height*2));
}

export const trafficImpactMass=(kind:AiCarKind):number=>({motorcycle:65,civilian:190,pickup:230,boxTruck:320,cargoTruck:430})[kind];
