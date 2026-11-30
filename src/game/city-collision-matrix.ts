import * as CANNON from 'cannon-es';

/** Keep only touching pairs instead of clearing millions of empty city/body pairs each step. */
export class CityCollisionMatrix extends CANNON.ArrayCollisionMatrix {
  private readonly pairs=new Set<string>();
  private key(a:CANNON.Body,b:CANNON.Body):string {
    return a.id<b.id?a.id+':'+b.id:b.id+':'+a.id;
  }
  override get(a:CANNON.Body,b:CANNON.Body):number {return this.pairs.has(this.key(a,b))?1:0;}
  override set(a:CANNON.Body,b:CANNON.Body,value:boolean):void {
    const key=this.key(a,b);if(value)this.pairs.add(key);else this.pairs.delete(key);
  }
  override reset():void {this.pairs.clear();}
  override setNumObjects(_count:number):void {}
}

export function useCityCollisionMatrices(world:CANNON.World):void {
  world.collisionMatrix=new CityCollisionMatrix();
  world.collisionMatrixPrevious=new CityCollisionMatrix();
}
