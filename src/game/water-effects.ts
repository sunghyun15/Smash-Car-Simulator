import * as THREE from 'three';

interface WaterSource { x: number; y: number; z: number; life: number; carry: number; fountain: boolean; phase: number; dx:number; dz:number; speed:number }
interface Droplet { life: number; duration: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; floor: number }
const CAPACITY = 1400, MAX_JETS = 20, SEGMENTS = 15;

/** Narrow flowing jets and ballistic water droplets; no solid water polyhedra. */
export class WaterEffects {
  readonly group = new THREE.Group();
  private readonly sources = new Map<string, WaterSource>();
  private readonly drops: Droplet[] = [];
  private readonly positions = new Float32Array(CAPACITY * 3);
  private readonly sizes = new Float32Array(CAPACITY);
  private readonly opacity = new Float32Array(CAPACITY);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly streamGeometry = new THREE.BufferGeometry();
  private readonly streamPositions = new Float32Array(MAX_JETS * (SEGMENTS + 1) * 2 * 3);
  private readonly streamOpacity = new Float32Array(MAX_JETS * (SEGMENTS + 1) * 2);
  private readonly pointMaterial: THREE.ShaderMaterial;
  private readonly streamMaterial: THREE.ShaderMaterial;
  private cursor = 0;
  private time = 0;
  private readonly right = new THREE.Vector3();
  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aOpacity', new THREE.BufferAttribute(this.opacity, 1).setUsage(THREE.DynamicDrawUsage));
    this.pointMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      uniforms: { focal: { value: 600 } },
      vertexShader: `attribute float aSize; attribute float aOpacity;
        uniform float focal; varying float vOpacity;
        void main(){ vec4 p=modelViewMatrix*vec4(position,1.0); vOpacity=aOpacity;
          gl_PointSize=clamp(aSize*focal/max(0.5,-p.z),1.0,64.0); gl_Position=projectionMatrix*p; }`,
      fragmentShader: `varying float vOpacity;
        void main(){vec2 p=(gl_PointCoord-.5)*vec2(1.55,1.0);float r=length(p)*2.0;if(r>1.0)discard;
          float edge=1.0-smoothstep(.55,1.0,r);float highlight=pow(max(0.0,1.0-length(p-vec2(-.12,.14))*3.0),5.0);
          vec3 tint=mix(vec3(.49,.76,.84),vec3(1.4),highlight);
          gl_FragColor=vec4(tint,edge*(.4+highlight*.35)*vOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(this.geometry, this.pointMaterial);
    points.frustumCulled = false; points.renderOrder = 4; this.group.add(points);
    const uv: number[] = [], indices: number[] = [];
    for (let jet = 0; jet < MAX_JETS; jet++) for (let i = 0; i <= SEGMENTS; i++) {
      uv.push(0, i / SEGMENTS, 1, i / SEGMENTS);
      if (i < SEGMENTS) { const b = jet * (SEGMENTS + 1) * 2 + i * 2; indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    this.streamGeometry.setAttribute('position', new THREE.BufferAttribute(this.streamPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.streamGeometry.setAttribute('aOpacity', new THREE.BufferAttribute(this.streamOpacity, 1).setUsage(THREE.DynamicDrawUsage));
    this.streamGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); this.streamGeometry.setIndex(indices);
    this.streamMaterial = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { uTime: { value: 0 } },
      vertexShader: `attribute float aOpacity; varying vec2 vUv; varying float vOpacity;
        void main(){ vUv=uv;vOpacity=aOpacity; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vOpacity;
        void main(){ float edge=pow(max(0.0,1.0-abs(vUv.x-0.5)*2.0),1.7);
          float streak=0.55+0.45*sin(vUv.y*90.0-uTime*24.0+sin(vUv.y*35.0)*1.8);
          float breakup=1.0-smoothstep(.88,1.0,vUv.y);
          gl_FragColor=vec4(0.81,0.94,1.04,edge*streak*breakup*vOpacity*.6);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const stream = new THREE.Mesh(this.streamGeometry, this.streamMaterial);
    stream.frustumCulled = false; stream.renderOrder = 3; this.group.add(stream);
    for (let i = 0; i < CAPACITY; i++) this.drops.push({ life: 0, duration: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, floor: 0 });
  }
  emit(id: string, x: number, y: number, z: number, duration = 0.2, fountain = false): void {
    const existing = this.sources.get(id);
    if (existing) { existing.life = duration; existing.x = x; existing.y = y; existing.z = z; return; }
    const center=fountain?this.sources.get(id.replace(/-\d+$/,'-center')):undefined;
    const radius=center?Math.hypot(x-center.x,z-center.z):0;
    this.sources.set(id,{x,y,z,life:duration,carry:0,fountain,phase:Math.random()*6.28,dx:radius>.1?(x-center!.x)/radius*.85:0,dz:radius>.1?(z-center!.z)/radius*.85:0,speed:fountain?(radius>.1?3.9:6.1):10.2});
  }
  clearTransient(): void {
    for (const [key, source] of this.sources) if (!source.fountain) this.sources.delete(key);
    this.drops.forEach(drop => { drop.life = 0; }); this.opacity.fill(0);
  }
  update(dt: number, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    this.time += dt; this.streamMaterial.uniforms.uTime.value = this.time;
    this.pointMaterial.uniforms.focal.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.streamOpacity.fill(0);
    let jet = 0;
    for (const [key, source] of this.sources) {
      source.life -= dt;
      if (source.life <= 0) { this.sources.delete(key); continue; }
      source.carry += dt * (source.fountain ? 48 : 170);
      while (source.carry >= 1) {
        source.carry--;
        const drop = this.drops[this.cursor]; this.cursor = (this.cursor + 1) % CAPACITY;
        const angle=Math.random()*Math.PI*2,spread=source.fountain?.14:1.1;
        drop.x=source.x+(Math.random()-.5)*.035;drop.y=source.y;drop.z=source.z;
        drop.vx=source.dx+Math.cos(angle)*Math.random()*spread;drop.vz=source.dz+Math.sin(angle)*Math.random()*spread;
        drop.vy=source.speed+(Math.random()-.5)*(source.fountain?.45:3);
        drop.size=source.fountain?.028+Math.random()*.035:.04+Math.random()*.055;
        drop.duration=source.fountain?1.3:2;drop.life=drop.duration;drop.floor=source.y-(source.fountain?.08:.6);
      }
      if (jet >= MAX_JETS) continue;
      const flight=source.speed/6;
      for (let i = 0; i <= SEGMENTS; i++) {
        const t=i/SEGMENTS,travel=t*flight,width=(source.fountain?.035:.065)*(1-t*.55);
        const x=source.x+source.dx*travel+Math.sin(t*9+this.time*3+source.phase)*t*t*.016;
        const z=source.z+source.dz*travel+Math.cos(t*8+this.time*2+source.phase)*t*t*.016;
        for (let side = 0; side < 2; side++) {
          const v = jet * (SEGMENTS + 1) * 2 + i * 2 + side, sign = side ? 1 : -1;
          this.streamPositions[v * 3] = x + this.right.x * width * sign;
          this.streamPositions[v * 3 + 1] = source.y+source.speed*travel-6*travel*travel;
          this.streamPositions[v * 3 + 2] = z + this.right.z * width * sign;
          this.streamOpacity[v] = 1;
        }
      }
      jet++;
    }
    for (let i = 0; i < CAPACITY; i++) {
      const d = this.drops[i];
      if (d.life <= 0) { this.opacity[i] = 0; continue; }
      d.life -= dt; d.vy -= 12 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.y < d.floor) { d.life = 0; this.opacity[i] = 0; continue; }
      this.positions[i * 3] = d.x; this.positions[i * 3 + 1] = d.y; this.positions[i * 3 + 2] = d.z;
      this.sizes[i] = d.size;
      this.opacity[i] = Math.min(1, d.life / 0.25) * Math.min(1, (d.duration - d.life) / 0.07);
    }
    for (const attribute of Object.values(this.geometry.attributes)) attribute.needsUpdate = true;
    this.streamGeometry.attributes.position.needsUpdate = this.streamGeometry.attributes.aOpacity.needsUpdate = true;
  }
  dispose(): void { this.geometry.dispose(); this.streamGeometry.dispose(); this.pointMaterial.dispose(); this.streamMaterial.dispose(); this.sources.clear(); }
}
