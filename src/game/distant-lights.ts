import * as THREE from 'three';

interface GlowSource {object:THREE.Mesh;material:THREE.MeshStandardMaterial;center:THREE.Vector3;radius:number;clearance:number;instance?:number}
const CAPACITY=1536;

/** Analytic, depth-tested light footprints keep subpixel bulbs from blinking between raster samples. */
export class DistantLights {
  readonly points:THREE.Points;
  private sources:GlowSource[]=[];
  private seen=new WeakSet<THREE.Object3D>();
  private elapsed=0;
  private position=new THREE.Vector3();
  private matrix=new THREE.Matrix4();
  private scale=new THREE.Vector3();
  private uniforms={viewportHeight:{value:1}};
  constructor(private scene:THREE.Scene,private camera:THREE.PerspectiveCamera){
    const geometry=new THREE.BufferGeometry();
    for(const [name,size] of [['position',3],['aColor',3],['aRadius',1],['aStrength',1]] as const)geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(CAPACITY*size),size).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0,0);
    const material=new THREE.ShaderMaterial({uniforms:this.uniforms,transparent:true,blending:THREE.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:true,
      vertexShader:`uniform float viewportHeight;attribute vec3 aColor;attribute float aRadius;attribute float aStrength;varying vec3 glowColor;varying float strength;
        void main(){vec4 view=modelViewMatrix*vec4(position,1.0);float pixels=aRadius*viewportHeight*projectionMatrix[1][1]/max(.1,-view.z);
          float footprint=clamp(max(6.0,pixels*4.0),6.0,80.0);gl_PointSize=footprint;gl_Position=projectionMatrix*view;
          float distant=1.0-smoothstep(1.5,3.5,pixels);
          strength=aStrength*distant*max(.08,7.0*pixels*pixels/(footprint*footprint));glowColor=aColor;}`,
      fragmentShader:`varying vec3 glowColor;varying float strength;void main(){float r=length(gl_PointCoord-.5)*2.0;if(r>1.0)discard;
        float falloff=exp(-r*r*5.5)*(1.0-smoothstep(.65,1.0,r));gl_FragColor=vec4(glowColor*strength*falloff,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.points=new THREE.Points(geometry,material);this.points.name='Stable distant lamp glows';this.points.frustumCulled=false;this.points.renderOrder=4;scene.add(this.points);this.register();
  }
  register():void {
    this.scene.updateMatrixWorld(true);
    this.scene.traverse(object=>{
      if(!(object instanceof THREE.Mesh)||this.seen.has(object)||Array.isArray(object.material))return;
      const material=object.material;if(!(material instanceof THREE.MeshStandardMaterial)||material.emissive.getHex()===0||material.userData.noDistantGlow||material.userData.windowLight||material.userData.displayLight||material.userData.waterLight||material.transparent||material.userData.styledDebris)return;
      this.seen.add(object);object.geometry.computeBoundingBox();const box=object.geometry.boundingBox!,size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
      const count=object instanceof THREE.InstancedMesh?object.count:1;
      for(let i=0;i<count&&this.sources.length<CAPACITY;i++){
        if(object instanceof THREE.InstancedMesh){object.getMatrixAt(i,this.matrix);this.matrix.premultiply(object.matrixWorld);}else this.matrix.copy(object.matrixWorld);
        this.scale.setFromMatrixScale(this.matrix);const diameter=Math.max(.035,Math.min(size.x*this.scale.x,size.y*this.scale.y,size.z*this.scale.z));
        if(Math.max(size.x*this.scale.x,size.y*this.scale.y,size.z*this.scale.z)>1.6)continue;
        this.sources.push({object,material,center:center.clone(),radius:diameter*.5,clearance:Math.max(size.x*this.scale.x,size.y*this.scale.y,size.z*this.scale.z)*.55+.025,instance:object instanceof THREE.InstancedMesh?i:undefined});
        if(!material.userData.stableLightDiameter){material.userData.stableLightDiameter=diameter;material.needsUpdate=true;}
      }
    });
  }
  update(dt:number,height:number):void {
    this.elapsed-=dt;if(this.elapsed<=0){this.elapsed=2;this.register();}
    this.uniforms.viewportHeight.value=height;
    const geometry=this.points.geometry,p=geometry.getAttribute('position'),colors=geometry.getAttribute('aColor'),radii=geometry.getAttribute('aRadius'),strengths=geometry.getAttribute('aStrength');
    for(let i=0;i<this.sources.length;i++){
      const source=this.sources[i];let visible=true,inScene=false;
      for(let parent:THREE.Object3D|null=source.object;parent;parent=parent.parent){if(parent===this.scene)inScene=true;if(!parent.visible)visible=false;}
      visible=visible&&inScene;
      if(source.instance!==undefined){(source.object as THREE.InstancedMesh).getMatrixAt(source.instance,this.matrix);this.matrix.premultiply(source.object.matrixWorld);if(this.matrix.determinant()===0)visible=false;}else this.matrix.copy(source.object.matrixWorld);
      this.position.copy(source.center).applyMatrix4(this.matrix);
      // Move the glow just in front of its own bulb, while retaining scene depth occlusion.
      const distance=this.position.distanceTo(this.camera.position);this.position.lerp(this.camera.position,source.clearance/Math.max(1,distance));
      p.setXYZ(i,this.position.x,this.position.y,this.position.z);const color=source.material.emissive;
      colors.setXYZ(i,color.r,color.g,color.b);radii.setX(i,source.radius);
      strengths.setX(i,visible?source.material.emissiveIntensity*2.2*(1-THREE.MathUtils.smoothstep(distance,180,250)):0);
    }
    for(const attribute of [p,colors,radii,strengths])attribute.needsUpdate=true;
    geometry.setDrawRange(0,this.sources.length);
  }
  dispose():void {this.points.removeFromParent();this.points.geometry.dispose();(this.points.material as THREE.Material).dispose();}
}
