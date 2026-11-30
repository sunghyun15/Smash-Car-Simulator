import * as CANNON from 'cannon-es';

/** Fixed city colliders are indexed once; each moving car queries only nearby blocks. */
export class CityBroadphase extends CANNON.Broadphase {
  queryTimeMs=0;queries=0;
  private cells=new Map<string,CANNON.Body[]>();
  private global:CANNON.Body[]=[];
  private moving:CANNON.Body[]=[];
  private indexedCount=-1;
  private rebuild=true;
  constructor(world:CANNON.World,private cellSize=18){
    super();this.world=world;this.useBoundingBoxes=true;
    world.addEventListener('addBody',()=>{this.rebuild=true;});
    world.addEventListener('removeBody',()=>{this.rebuild=true;});
  }
  private ensureIndex(world:CANNON.World):void {
    if(!this.rebuild&&this.indexedCount===world.bodies.length)return;
    this.cells.clear();this.global.length=0;this.moving.length=0;
    for(const body of world.bodies){if(body.type!==CANNON.Body.STATIC){this.moving.push(body);continue;}
      if(body.aabbNeedsUpdate)body.updateAABB();
      const [x0,x1,z0,z1]=this.range(body.aabb);
      if(!Number.isFinite(x0+x1+z0+z1)||(x1-x0+1)*(z1-z0+1)>64){this.global.push(body);continue;}
      for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){const key=x+':'+z,list=this.cells.get(key)??[];list.push(body);this.cells.set(key,list);}
    }
    this.rebuild=false;this.indexedCount=world.bodies.length;
  }
  private range(box:CANNON.AABB):[number,number,number,number]{return [Math.floor(box.lowerBound.x/this.cellSize),Math.floor(box.upperBound.x/this.cellSize),Math.floor(box.lowerBound.z/this.cellSize),Math.floor(box.upperBound.z/this.cellSize)];}
  private nearby(box:CANNON.AABB):Set<CANNON.Body>{
    const found=new Set(this.global),[x0,x1,z0,z1]=this.range(box);
    if((x1-x0+1)*(z1-z0+1)>4096){for(const list of this.cells.values())for(const body of list)found.add(body);return found;}
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)for(const body of this.cells.get(x+':'+z)??[])found.add(body);
    return found;
  }
  collisionPairs(world:CANNON.World,pairs1:CANNON.Body[],pairs2:CANNON.Body[]):void {
    this.ensureIndex(world);
    const dynamic=this.moving;
    for(const body of dynamic){
      if(body.sleepState===CANNON.Body.SLEEPING)continue;
      if(body.aabbNeedsUpdate)body.updateAABB();
      for(const fixed of this.nearby(body.aabb))if(this.needBroadphaseCollision(body,fixed))this.intersectionTest(body,fixed,pairs1,pairs2);
    }
    for(let i=0;i<dynamic.length;i++)for(let j=i+1;j<dynamic.length;j++){
      const a=dynamic[i],b=dynamic[j];if(this.needBroadphaseCollision(a,b))this.intersectionTest(a,b,pairs1,pairs2);
    }
  }
  aabbQuery(world:CANNON.World,box:CANNON.AABB,result:CANNON.Body[]=[]):CANNON.Body[]{
    const start=performance.now();this.queries++;
    this.ensureIndex(world);
    for(const body of this.nearby(box))if(body.aabb.overlaps(box))result.push(body);
    for(const body of this.moving){if(body.aabbNeedsUpdate)body.updateAABB();if(body.aabb.overlaps(box))result.push(body);}
    this.queryTimeMs+=performance.now()-start;return result;
  }
}
