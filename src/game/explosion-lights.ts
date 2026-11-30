import * as THREE from 'three';
import type {BlastOrigin} from './explosions';

/** Two reusable, shadow-free flashes keep chained blasts from adding render lights. */
export class ExplosionLights {
  readonly group=new THREE.Group();
  private readonly flashes=Array.from({length:2},()=>({light:new THREE.PointLight(0xffdf9c,0,16,2),age:1}));
  constructor(){this.group.name='Explosion flashes';for(const flash of this.flashes)this.group.add(flash.light);}
  emit(origin:BlastOrigin):void {
    const flash=this.flashes.reduce((oldest,item)=>item.age>oldest.age?item:oldest);
    flash.age=0;flash.light.position.set(origin.x,origin.y+.65,origin.z);this.apply(flash);
  }
  private apply(flash:{light:THREE.PointLight;age:number}):void {
    const fade=Math.max(0,1-flash.age/.48);
    flash.light.intensity=125*fade*fade;
    flash.light.color.setRGB(1,.42+.36*fade,.12+.38*fade);
  }
  update(dt:number):void {for(const flash of this.flashes)if(flash.age<.48){flash.age+=dt;this.apply(flash);}}
  clear():void {for(const flash of this.flashes){flash.age=1;flash.light.intensity=0;}}
  dispose():void {this.clear();this.group.removeFromParent();for(const flash of this.flashes)flash.light.dispose();}
}
