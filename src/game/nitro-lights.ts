import * as THREE from 'three';
import type { VehicleSpec } from './types';

const CAPACITY=88,LIFETIME=.24;
interface TrailPoint {position:THREE.Vector3;born:number}
/** Two short, soft emissive streaks anchored to the actual rear light positions. */
export class NitroLights {
  readonly group=new THREE.Group();
  private readonly tracks:[TrailPoint[],TrailPoint[]]=[[],[]];
  private readonly lights=[new THREE.PointLight(0xff6646,0,3.8,2)];
  private readonly geometry=new THREE.BufferGeometry();
  private readonly vertices=new Float32Array(CAPACITY*2*2*3);
  private readonly births=new Float32Array(CAPACITY*2*2);
  private readonly uv=new Float32Array(CAPACITY*2*2*2);
  private readonly material:THREE.ShaderMaterial;
  private readonly side=new THREE.Vector3();
  private readonly tangent=new THREE.Vector3();
  private readonly view=new THREE.Vector3();
  private readonly anchor=new THREE.Vector3();
  private time=0;
  private activeLastFrame=false;
  constructor(){
    const indices:number[]=[];
    for(let track=0;track<2;track++)for(let i=0;i<CAPACITY;i++){
      const b=track*CAPACITY*2+i*2;
      this.uv[b*2]=0;this.uv[b*2+1]=i;this.uv[(b+1)*2]=1;this.uv[(b+1)*2+1]=i;
      if(i<CAPACITY-1)indices.push(b,b+1,b+2,b+1,b+3,b+2);
    }
    this.births.fill(-100);
    this.geometry.setAttribute('position',new THREE.BufferAttribute(this.vertices,3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aBorn',new THREE.BufferAttribute(this.births,1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv',new THREE.BufferAttribute(this.uv,2));this.geometry.setIndex(indices);
    this.material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
      uniforms:{uTime:{value:0}},vertexShader:`attribute float aBorn; varying vec2 vUv; varying float vBorn;
        void main(){vUv=uv;vBorn=aBorn;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader:`uniform float uTime; varying vec2 vUv; varying float vBorn;
        void main(){float age=max(0.0,uTime-vBorn);float fade=pow(max(0.0,1.0-age/0.24),2.0);
          float edge=abs(vUv.x-0.5)*2.0;float core=exp(-edge*edge*34.0);float halo=pow(max(0.0,1.0-edge),2.0);
          gl_FragColor=vec4(mix(vec3(1.8,0.12,0.04),vec3(4.5,0.72,0.24),core),(core*.48+halo*.12)*fade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`});
    const ribbon=new THREE.Mesh(this.geometry,this.material);ribbon.frustumCulled=false;ribbon.renderOrder=5;this.group.add(ribbon,...this.lights);
  }
  update(dt:number,camera:THREE.Camera,car:THREE.Group,spec:VehicleSpec,active:boolean):void {
    this.time+=dt;this.material.uniforms.uTime.value=this.time;
    if(active&&!this.activeLastFrame)this.tracks.forEach(track=>{track.length=0;});
    const [width,,length]=spec.chassisSize;
    for(let track=0;track<2;track++){
      this.anchor.set((track?1:-1)*width*.32,.08,-length*.51).applyQuaternion(car.quaternion).add(car.position);
      if(track===0){const light=this.lights[0];light.position.copy(this.anchor);this.side.set(width*.32,0,0).applyQuaternion(car.quaternion);light.position.add(this.side);light.intensity=THREE.MathUtils.damp(light.intensity,active?4.5:0,16,dt);}
      const points=this.tracks[track];
      if(active&&(!points.length||points[points.length-1].position.distanceToSquared(this.anchor)>.014))points.push({position:this.anchor.clone(),born:this.time});
      while(points.length>CAPACITY||points.length&&this.time-points[0].born>LIFETIME)points.shift();
      for(let i=0;i<CAPACITY;i++){
        const b=track*CAPACITY*2+i*2,p=points[Math.min(i,points.length-1)];
        if(!p){this.births[b]=this.births[b+1]=-100;continue;}
        const current=Math.min(i,points.length-1);
        this.tangent.copy(points[Math.min(current+1,points.length-1)].position).sub(points[Math.max(0,current-1)].position).normalize();
        this.view.copy(camera.position).sub(p.position).normalize();this.side.crossVectors(this.tangent,this.view);
        if(this.side.lengthSq()<.001)this.side.setFromMatrixColumn(camera.matrixWorld,0);else this.side.normalize();
        const w=.08;
        for(let side=0;side<2;side++){
          const index=b+side,sign=side?1:-1;
          this.vertices[index*3]=p.position.x+this.side.x*w*sign;
          this.vertices[index*3+1]=p.position.y+this.side.y*w*sign;
          this.vertices[index*3+2]=p.position.z+this.side.z*w*sign;
          this.births[index]=p.born;
        }
      }
    }
    this.activeLastFrame=active;this.geometry.attributes.position.needsUpdate=this.geometry.attributes.aBorn.needsUpdate=true;
  }
  clear():void{this.tracks.forEach(track=>{track.length=0;});this.births.fill(-100);this.lights.forEach(light=>light.intensity=0);}
  dispose():void{this.geometry.dispose();this.material.dispose();this.lights.forEach(light=>light.dispose());}
}
