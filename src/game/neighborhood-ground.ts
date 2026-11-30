import * as THREE from 'three';
import {addGrassPatches} from './vegetation';
import {streetFacade,type SpawnStreetProp} from './urban-dressing';
import {localStreetClearance,type CityLot} from './city-plan';

export interface YardTree {x:number;z:number;kind:'treeRound'|'treePine';lotId:string;rotation:number}
/** Back and side yards stay clear of house walls, fences and the entrance path. */
export function residentialTrees(lots:CityLot[]):YardTree[] {
  const trees:YardTree[]=[];
  for(const [index,lot] of lots.entries()){
    if(lot.style!=='residential')continue;
    const face=streetFacade(lot),c=Math.cos(face.rotation),s=Math.sin(face.rotation),w=Math.min(face.width*.76,17),d=Math.min(face.half*1.36,14);
    const candidates=[[-face.width/2+1.2,-face.half+1.2],[face.width/2-1.2,-face.half+1.2],[0,-face.half+1.3]];
    for(const [plant,[x,z]] of candidates.entries()){
      if(Math.hypot(Math.max(0,Math.abs(x)-w/2),Math.max(0,Math.abs(z)-d/2))<1.2)continue;
      trees.push({x:lot.x+x*c+z*s,z:lot.z-x*s+z*c,kind:(index+plant)%4===0?'treePine':'treeRound',lotId:lot.id,rotation:index*1.73+plant*2.4});
    }
  }
  return trees;
}

export interface YardGrass {x:number;z:number;scale:number;angle:number;lotId:string}
/** Continuous yard planting reaches the alleys while keeping porches and footways clear. */
export function residentialGrass(lots:CityLot[]):YardGrass[] {
  let seed=1284;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const points:YardGrass[]=[];
  for(const lot of lots){
    if(lot.style!=='residential')continue;
    const face=streetFacade(lot),c=Math.cos(face.rotation),s=Math.sin(face.rotation);
    const w=Math.min(face.width*.76,17),d=Math.min(face.half*1.36,14);
    for(let i=0;i<740;i++){
      const x=(random()-.5)*(face.width+2.4),z=-face.half-1.2+random()*(face.half*2+.55);
      if(Math.abs(x)<w/2+.4&&Math.abs(z)<d/2+.5)continue;
      if(z>d/2-.2&&Math.abs(x)<3)continue;
      const px=lot.x+x*c+z*s,pz=lot.z-x*s+z*c;
      if(localStreetClearance(px,pz,'',6)<4.3)continue;
      points.push({x:px,z:pz,scale:1+random()*.65,angle:random()*Math.PI*2,lotId:lot.id});
    }
  }
  return points;
}

/** Grass is batched; trees reuse the interactive nature models on both banks. */
export function addResidentialLandscape(scene:THREE.Scene,lots:CityLot[],heightAt:(x:number,z:number)=>number,spawn:SpawnStreetProp):void {
  const points=residentialGrass(lots);
  addGrassPatches(scene,points,heightAt);
  for(const tree of residentialTrees(lots))spawn(tree.kind,tree.x,tree.z,tree.rotation,heightAt(tree.x,tree.z));
}
