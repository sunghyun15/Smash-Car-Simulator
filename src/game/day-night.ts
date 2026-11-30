import * as THREE from 'three';
import { ATMOSPHERE_UNIFORMS, SCENE_LOOK } from './scene-look';
import type { SharedShaderUniforms } from './shaders';
import type { DestructibleProp } from './types';

const smooth=THREE.MathUtils.smoothstep;
const blend=(a:number,b:number,t:number)=>new THREE.Color(a).lerp(new THREE.Color(b),t);

/** A seven-minute round trip from warm dusk to night; daytime is never entered. */
export const TWILIGHT_CYCLE_SECONDS=420;
export function twilightHourAt(elapsed:number):number {
  return 17.5+(22.25-17.5)*(1-Math.cos(elapsed/TWILIGHT_CYCLE_SECONDS*Math.PI*2))/2;
}

/** Warm sunset, blue hour and illuminated night blend continuously in both directions. */
export class DayNightCycle {
  private elapsed=0;
  private fountainLights:THREE.PointLight[]=[];
  private readonly lights:THREE.PointLight[]=[];
  private readonly fixtures:{object:THREE.Object3D;prop?:DestructibleProp}[]=[];
  private readonly lampMaterials=new Set<THREE.MeshStandardMaterial>();
  private readonly sourcePosition=new THREE.Vector3();
  private lightRight=new THREE.Vector3();
  private lightUp=new THREE.Vector3();
  private lightTarget=new THREE.Vector3();
  private selectionTimer=0;
  private assigned:({object:THREE.Object3D;prop?:DestructibleProp}|undefined)[]=[];
  private pending:{object:THREE.Object3D;prop?:DestructibleProp}[]=[];
  private readonly activeLightCount:number;
  constructor(private renderer:THREE.WebGLRenderer,private scene:THREE.Scene,
    private sun:THREE.DirectionalLight,private hemi:THREE.HemisphereLight,private moon:THREE.DirectionalLight,
    private sky:THREE.Mesh,private shared:SharedShaderUniforms,props:DestructibleProp[],software:boolean) {
    scene.updateMatrixWorld(true);
    const registered=new Set<THREE.Object3D>();
    // Detect bulbs by their emissive color, not the intensity changed by the last cycle.
    for(const prop of props)if(prop.kind==='lamp')prop.mesh.traverse(object=>{
      if(object instanceof THREE.Mesh&&object.material instanceof THREE.MeshStandardMaterial&&object.material.emissive.getHex()>0){
        this.fixtures.push({object,prop});registered.add(object);this.lampMaterials.add(object.material);
      }
    });
    scene.traverse(object=>{
      if(object instanceof THREE.PointLight&&object.userData.fountainLight)this.fountainLights.push(object);
      if(!(object instanceof THREE.Mesh))return;
      for(const material of Array.isArray(object.material)?object.material:[object.material])if(material instanceof THREE.MeshStandardMaterial&&material.userData.nightLight){
        if(!material.userData.noPointLight&&!registered.has(object)){this.fixtures.push({object});registered.add(object);}
        this.lampMaterials.add(material);
      }
    });
    this.activeLightCount=software?2:4;
    // Spare slots let an incoming lamp fade in while the outgoing lamp fades out.
    for(let i=0;i<Math.ceil(this.activeLightCount*1.5);i++){
      const light=new THREE.PointLight(0xffca94,0,18,2);scene.add(light);this.lights.push(light);
    }
    scene.add(moon.target);
  }
  advance():void {
    this.elapsed=twilightHourAt(this.elapsed)<19.875?TWILIGHT_CYCLE_SECONDS/2:0;
  }
  update(dt:number,player:{x:number;y:number;z:number}):void {
    this.elapsed+=dt;
    const hour=twilightHourAt(this.elapsed);
    const angle=(hour-6)/24*Math.PI*2,altitude=Math.sin(angle);
    const daylight=Math.min(.68,smooth(altitude,-.09,.24)),night=1-daylight,golden=1-smooth(hour,17.5,19.5);
    SCENE_LOOK.sunDirection.set(Math.cos(angle),altitude,.28).normalize();
    this.shared.uSunDir.value.copy(SCENE_LOOK.sunDirection);
    this.shared.uShadowColor.value.copy(blend(0x7189b1,0x9baec8,daylight));
    this.shared.uBounceColor.value.copy(blend(0x38445a,0xd5b698,daylight));
    this.sun.color.copy(blend(0xfff1de,0xffb77a,golden));
    this.sun.intensity=2.3*daylight;
    this.sun.shadow.autoUpdate=daylight>.025;
    const cell=144/this.sun.shadow.mapSize.width;
    this.lightRight.crossVectors(new THREE.Vector3(0,1,0),SCENE_LOOK.sunDirection).normalize();
    this.lightUp.crossVectors(SCENE_LOOK.sunDirection,this.lightRight).normalize();
    this.lightTarget.set(player.x,player.y,player.z);
    const x=Math.round(this.lightTarget.dot(this.lightRight)/cell)*cell,y=Math.round(this.lightTarget.dot(this.lightUp)/cell)*cell,z=this.lightTarget.dot(SCENE_LOOK.sunDirection);
    this.sun.target.position.copy(this.lightRight).multiplyScalar(x).addScaledVector(this.lightUp,y).addScaledVector(SCENE_LOOK.sunDirection,z);this.sun.position.copy(SCENE_LOOK.sunDirection).multiplyScalar(125).add(this.sun.target.position);
    this.hemi.color.copy(blend(0x7193c5,0xc2d8eb,daylight));
    this.hemi.groundColor.copy(blend(0x25364b,0xbca491,daylight));this.hemi.intensity=.42+daylight*.63;
    this.moon.color.setHex(0x87a8df);this.moon.intensity=.16+night*.76;
    this.moon.position.set(player.x+60,player.y+75,player.z-40);this.moon.target.position.set(player.x,player.y,player.z);
    const haze=blend(0x293d58,0xc6a7a4,golden);
    const fog=this.scene.fog as THREE.FogExp2;fog.color.copy(haze);fog.density=.00062+night*.0003;
    ATMOSPHERE_UNIFORMS.color.value.copy(haze);
    ATMOSPHERE_UNIFORMS.sun.value.copy(blend(0x526b96,0xf0deca,daylight).lerp(new THREE.Color(0xffc59a),golden*.5));
    const skyMaterial=this.sky.material as THREE.ShaderMaterial;
    skyMaterial.uniforms.uZenith.value.copy(blend(0x14243e,0x597b9e,golden));
    skyMaterial.uniforms.uMidSky.value.copy(blend(0x263b59,0xbc929b,golden));
    skyMaterial.uniforms.uHorizon.value.copy(blend(0x293d58,0xe9b895,golden));
    this.scene.environmentIntensity=.10+daylight*.27;
    this.renderer.toneMappingExposure=1.05+night*.10;
    for(const light of this.fountainLights)light.intensity=.6+night*4.6;
    for(const material of this.lampMaterials)material.emissiveIntensity=material.userData.displayLight?.035+night*.12:material.userData.waterLight?.12+night*.8:material.userData.windowLight ? .03+night*1.7 : .25+night*2.6;
    this.selectionTimer-=dt;
    if(this.selectionTimer<=0){
      this.selectionTimer=.25;
      this.pending=this.fixtures.filter(source=>{
        if(source.prop?.smashed)return false;
        for(let parent:THREE.Object3D|null=source.prop?.mesh??source.object;parent;parent=parent.parent)if(!parent.visible)return false;
        return true;
      }).map(source=>{
        source.object.getWorldPosition(this.sourcePosition);
        const flatDistance=(this.sourcePosition.x-player.x)**2+(this.sourcePosition.z-player.z)**2;
        const distance=flatDistance+Math.abs(this.sourcePosition.y-player.y)*8;
        // A new source must be substantially closer. Centimetres of motion near
        // an equal-distance boundary must never repeatedly switch a lamp off.
        return {source,distance:distance*(this.pending.includes(source) ? .72 : 1),inRange:flatDistance<26*26};
      }).filter(item=>item.inRange).sort((a,b)=>a.distance-b.distance).slice(0,this.activeLightCount).map(item=>item.source);
    }
    // Keep each lamp bound to its light slot. Fade out before reassigning a slot:
    // resorting nearest fixtures must never teleport a live point light.
    for(let i=0;i<this.lights.length;i++){
      const light=this.lights[i];let source=this.assigned[i];
      const wanted=!!source&&this.pending.includes(source)&&!source.prop?.smashed;
      if(!wanted&&light.intensity<.03){
        source=this.pending.find(candidate=>!candidate.prop?.smashed&&!this.assigned.includes(candidate));
        this.assigned[i]=source;light.intensity=0;
      }
      if(source){source.object.getWorldPosition(light.position);light.position.y-=.12;}
      const distance=source?Math.hypot(light.position.x-player.x,light.position.z-player.z):100;
      const target=source&&this.pending.includes(source)&&!source.prop?.smashed?18*night*(1-smooth(distance,12,26)):0;
      light.intensity=THREE.MathUtils.damp(light.intensity,target,target>light.intensity?7:6,Math.max(dt,0));
    }
    if(import.meta.env?.DEV)document.body.dataset.timeOfDay=JSON.stringify({hour:Number(hour.toFixed(2)),night:Number(night.toFixed(2))});
  }
  dispose():void{for(const light of this.lights){this.scene.remove(light);light.dispose();}}
}
