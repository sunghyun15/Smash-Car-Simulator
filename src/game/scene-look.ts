import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import {DistantLights} from './distant-lights';

export const SCENE_LOOK = {
  sun: 0xffefd9,
  sky: 0xc2d8eb,
  ground: 0xbca491,
  haze: 0xd1e6ee,
  shadow: 0x8c9fbc,
  bounce: 0xd5b698,
  sunDirection: new THREE.Vector3(-58, 92, 35).normalize(),
};
export const ATMOSPHERE_UNIFORMS = {
  color: { value: new THREE.Color(SCENE_LOOK.haze) },
  sun: { value: new THREE.Color(0xf0deca) },
  direction: { value: SCENE_LOOK.sunDirection },
};

const styledShaders = new WeakSet<THREE.Material>();
const palette = [0xd77c6a, 0xc79468, 0xd5b878, 0x8da180, 0x759d91, 0x7396ad, 0x998eae, 0xb18093];

function harmonizeColor(color: THREE.Color): void {
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  if (hsl.s < 0.12) {
    color.setHSL(hsl.l > 0.75 ? 0.115 : 0.59, hsl.l > 0.75 ? 0.09 : 0.07,
      THREE.MathUtils.clamp(hsl.l * 0.91 + 0.025, 0.07, 0.91), THREE.SRGBColorSpace);
    return;
  }
  const index = hsl.h < 0.045 || hsl.h >= 0.97 ? 0 : hsl.h < 0.105 ? 1 :
    hsl.h < 0.19 ? 2 : hsl.h < 0.39 ? 3 : hsl.h < 0.51 ? 4 : hsl.h < 0.69 ? 5 : hsl.h < 0.82 ? 6 : 7;
  const target = new THREE.Color(palette[index]);
  const targetHsl = { h: 0, s: 0, l: 0 };
  target.getHSL(targetHsl, THREE.SRGBColorSpace);
  target.setHSL(targetHsl.h, Math.min(0.58, hsl.s * 0.68),
    THREE.MathUtils.clamp(hsl.l * 0.87 + 0.045, 0.1, 0.85), THREE.SRGBColorSpace);
  color.lerp(target, 0.78);
}

/** One palette and one atmosphere for scenery, vehicles, actors and broken pieces. */
export function styleSceneObject(root: THREE.Object3D): void {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if(material.userData.styledDebris)continue;
      if (!(material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshBasicMaterial)) continue;
      const matte=material instanceof THREE.MeshStandardMaterial&&!material.userData.reflective&&!material.transparent&&!(material.metalness>.55&&material.roughness<.55);
      if(matte){material.metalness=0;material.roughness=1;material.envMapIntensity=0;if(material instanceof THREE.MeshPhysicalMaterial){material.clearcoat=0;material.specularIntensity=0;}}
      if (!material.userData.scenePaletteApplied) {
        // Keep the albedo in botanical and architectural textures intact.
        if (!material.map && !material.userData.keepColor) harmonizeColor(material.color);
        if (material instanceof THREE.MeshStandardMaterial) {
          if (material.metalness > 0.5) material.roughness = THREE.MathUtils.clamp(material.roughness, 0.22, 0.55);
          material.envMapIntensity = matte ? 0 : material.metalness > 0.4 ? 0.9 : 0.45;
        }
        material.userData.scenePaletteApplied = true;
      }
      if (styledShaders.has(material) || !material.fog) continue;
      styledShaders.add(material);
      const previous = material.onBeforeCompile;
      const previousKey = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        previous.call(material, shader, renderer);
        if(matte)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.directSpecular=vec3(0.0);reflectedLight.indirectSpecular=vec3(0.0);');
        shader.uniforms.uAtmosphereColor = ATMOSPHERE_UNIFORMS.color;
        shader.uniforms.uAtmosphereSun = ATMOSPHERE_UNIFORMS.sun;
        shader.uniforms.uAtmosphereSunDir = ATMOSPHERE_UNIFORMS.direction;
        shader.vertexShader = shader.vertexShader.replace('#include <common>',
          '#include <common>\nvarying vec3 vAtmosphereWorld;');
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
          #include <project_vertex>
          vec4 atmospherePosition = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            atmospherePosition = batchingMatrix * atmospherePosition;
          #endif
          #ifdef USE_INSTANCING
            atmospherePosition = instanceMatrix * atmospherePosition;
          #endif
          vAtmosphereWorld = (modelMatrix * atmospherePosition).xyz;
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
          #include <common>
          varying vec3 vAtmosphereWorld;
          uniform vec3 uAtmosphereColor;
          uniform vec3 uAtmosphereSun;
          uniform vec3 uAtmosphereSunDir;
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 atmosphereRay = vAtmosphereWorld - cameraPosition;
          float atmosphereDistance = length(atmosphereRay);
          float lowHaze = exp(-max(0.0, vAtmosphereWorld.y) * 0.038);
          float hazeAmount = (1.0 - exp(-max(0.0, atmosphereDistance - 24.0) * 0.0008)) * lowHaze * 0.28;
          float sunScatter = pow(max(0.0, dot(normalize(atmosphereRay), uAtmosphereSunDir)), 6.0);
          vec3 hazeColor = mix(uAtmosphereColor, uAtmosphereSun, sunScatter * 0.48);
          outgoingLight = mix(outgoingLight, hazeColor, hazeAmount);
          #include <opaque_fragment>
        `);
        if(material.userData.stableLightDiameter&&material instanceof THREE.MeshStandardMaterial){
          shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
            float lightPixelMetres=max(length(dFdx(vAtmosphereWorld)),length(dFdy(vAtmosphereWorld)));
            totalEmissiveRadiance*=smoothstep(1.5,3.5,${Number(material.userData.stableLightDiameter).toFixed(5)}/max(.0001,lightPixelMetres));`);
        }
      };
      material.customProgramCacheKey = () => `${previousKey}-outdoor-atmosphere-v3-${matte?'matte':'reflective'}-${material.userData.stableLightDiameter??0}`;
      material.needsUpdate = true;
    }
  });
}

/** A real outdoor environment for grazing reflections, without bright studio walls. */
export function createOutdoorEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { sunDir: { value: SCENE_LOOK.sunDirection },
      topColor: { value: new THREE.Color(0x86aecb) }, horizonColor: { value: new THREE.Color(0xdce2df) },
      groundColor: { value: new THREE.Color(0x8d998f) } },
    vertexShader: 'varying vec3 direction; void main(){ direction=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 direction; uniform vec3 sunDir; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 groundColor;
      void main(){ vec3 d=normalize(direction); vec3 c=mix(horizonColor,topColor,smoothstep(0.0,0.9,d.y));
        c=mix(c,groundColor,1.0-smoothstep(-0.4,0.03,d.y));
        float sun=max(0.0,dot(d,sunDir)); c+=vec3(1.0,0.88,0.68)*pow(sun,64.0)*0.65;
        c+=vec3(1.0,0.92,0.8)*smoothstep(0.9985,0.9998,sun)*3.0; gl_FragColor=vec4(c,1.0); }`,
  });
  const geometry = new THREE.SphereGeometry(20, 24, 16);
  scene.add(new THREE.Mesh(geometry, material));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(scene, 0.035, 0.1, 60);
  pmrem.dispose(); geometry.dispose(); material.dispose();
  return environment;
}

const finishingShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, resolution: { value: new THREE.Vector2() },
    inverseProjection: { value: new THREE.Matrix4() }, aoStrength: { value: 0.24 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 resolution;
    uniform mat4 inverseProjection; uniform float aoStrength; varying vec2 vUv;
    vec3 viewPosition(vec2 uv){ float depth=texture2D(tDepth,uv).x;
      vec4 p=inverseProjection*vec4(uv*2.0-1.0,depth*2.0-1.0,1.0); return p.xyz/p.w; }
    void main(){
      vec3 color=texture2D(tDiffuse,vUv).rgb;
      float depth=texture2D(tDepth,vUv).x; float viewDistance=0.0;
      if(depth<0.9998){
        vec3 p=viewPosition(vUv); viewDistance=-p.z; vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float radius=clamp(90.0/max(1.0,-p.z),1.5,10.0); float occlusion=0.0;
        for(int i=0;i<4;i++){
          float angle=float(i)*2.399963; vec2 offset=vec2(cos(angle),sin(angle))*radius*(0.45+float(i%3)*0.25)/resolution;
          vec3 q=viewPosition(clamp(vUv+offset,vec2(0.001),vec2(0.999))); vec3 delta=q-p;
          float distanceToSample=length(delta);
          float horizon=max(0.0,dot(n,delta)/max(0.001,distanceToSample)-0.12);
          occlusion+=horizon*(1.0-smoothstep(0.05,0.85,distanceToSample));
        }
        color*=1.0-clamp(occlusion/4.0,0.0,0.65)*aoStrength;
      }
      float luma=dot(color,vec3(0.2126,0.7152,0.0722));
      float shadows=1.0-smoothstep(0.03,0.55,luma); float highlights=smoothstep(0.65,2.0,luma);
      color*=mix(vec3(1.0),vec3(0.94,0.975,1.065),shadows*0.48);
      color*=mix(vec3(1.0),vec3(1.025,1.005,0.975),highlights);
      color=mix(vec3(luma),color,0.97);
      float vignette=dot(vUv-0.5,vUv-0.5); color*=1.0-vignette*0.10;
      gl_FragColor=vec4(color,1.0);
    }
  `,
};

export class SceneFinishing {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly grading = new ShaderPass(finishingShader);
  private readonly bloom: UnrealBloomPass;
  private readonly output = new OutputPass();
  private readonly antialias = new ShaderPass(FXAAShader);
  private readonly distantLights:DistantLights;
  private readonly bloomPixel={value:new THREE.Vector2()};
  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, software: boolean) {
    this.distantLights=new DistantLights(scene,camera);
    this.composer = new EffectComposer(renderer);
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.samples = software ? 0 : Math.min(2, renderer.capabilities.maxSamples);
      target.depthTexture = new THREE.DepthTexture(target.width, target.height, THREE.UnsignedIntType);
    }
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(320, 240), software ? .32 : .46, .64, .92);
    this.bloom.materialHighPassFilter.uniforms.smoothWidth.value=.24;
    // Filter bright sources before the half-resolution bloom chain, rather than
    // sampling a tiny lamp once and alternately missing/hitting it as the camera moves.
    const highPass=this.bloom.materialHighPassFilter;
    highPass.uniforms.sourcePixel=this.bloomPixel;
    highPass.fragmentShader=highPass.fragmentShader.replace('varying vec2 vUv;','varying vec2 vUv; uniform vec2 sourcePixel;')
      .replace('vec4 texel = texture2D( tDiffuse, vUv );',`vec4 texel=texture2D(tDiffuse,vUv)*.25;
        texel+=(texture2D(tDiffuse,vUv+sourcePixel*vec2(1.0,0.0))+texture2D(tDiffuse,vUv+sourcePixel*vec2(-1.0,0.0))+texture2D(tDiffuse,vUv+sourcePixel*vec2(0.0,1.0))+texture2D(tDiffuse,vUv+sourcePixel*vec2(0.0,-1.0)))*.125;
        texel+=(texture2D(tDiffuse,vUv+sourcePixel)+texture2D(tDiffuse,vUv-sourcePixel)+texture2D(tDiffuse,vUv+sourcePixel*vec2(-1.0,1.0))+texture2D(tDiffuse,vUv+sourcePixel*vec2(1.0,-1.0)))*.0625;`);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.grading);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    // FXAA works on the tone-mapped image and steadies subpixel road lines and bulbs.
    this.composer.addPass(this.antialias);
    const size = renderer.getSize(new THREE.Vector2()); this.resize(size.x, size.y);
  }
  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.grading.uniforms.resolution.value.set(width * this.renderer.getPixelRatio(), height * this.renderer.getPixelRatio());
    this.antialias.uniforms.resolution.value.set(1/(width*this.renderer.getPixelRatio()),1/(height*this.renderer.getPixelRatio()));
    this.bloomPixel.value.set(1/(width*this.renderer.getPixelRatio()),1/(height*this.renderer.getPixelRatio()));
  }
  render(dt: number): void {
    this.distantLights.update(dt,this.composer.readBuffer.height);
    this.grading.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
    this.grading.uniforms.inverseProjection.value.copy(this.camera.projectionMatrixInverse);
    this.composer.render(dt);
  }
  dispose(): void {
    this.distantLights.dispose();
    this.bloom.dispose(); this.grading.dispose(); this.output.dispose(); this.antialias.dispose(); this.renderPass.dispose(); this.composer.dispose();
  }
}
