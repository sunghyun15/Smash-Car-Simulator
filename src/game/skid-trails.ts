import * as THREE from 'three';

interface TrailPoint {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  direction: THREE.Vector3 | null;
  width: number;
  slot: number;
  generation: number;
}

/** Two continuous tire ribbons, sampled at physics contacts and stored in a fixed pool. */
export class SkidTrails {
  readonly mesh: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private readonly opacity: THREE.BufferAttribute;
  private readonly slots: { birth: number; generation: number; start: number; end: number }[];
  private readonly last: (TrailPoint | undefined)[] = [undefined, undefined];
  private cursor = 0;
  private written = 0;
  private generation = 0;
  private time = 0;
  private readonly lifetime = 18;

  constructor(private readonly capacity = 4096) {
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.opacity = new THREE.BufferAttribute(new Float32Array(capacity * 4), 1).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(capacity * 8);
    const indices = new Uint16Array(capacity * 6);
    this.slots = Array.from({ length: capacity }, () => ({ birth: -Infinity, generation: 0, start: 1, end: 1 }));
    for (let i = 0; i < capacity; i++) {
      uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8);
      const v = i * 4;
      indices.set([v, v + 2, v + 1, v + 2, v + 3, v + 1], i * 6);
    }
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('aOpacity', this.opacity);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uColor: { value: new THREE.Color(0x25292d) } },
      ]),
      vertexShader: `
        attribute float aOpacity;
        varying vec2 vUv;
        varying float vOpacity;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vOpacity = aOpacity;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying float vOpacity;
        #include <fog_pars_fragment>
        void main() {
          float edge = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
          float rubber = 0.92 + 0.08 * cos(vUv.x * 25.1327);
          gl_FragColor = vec4(uColor, vOpacity * edge * rubber);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  addPoint(wheel: 0 | 1, point: THREE.Vector3Like, surfaceNormal: THREE.Vector3Like, width: number): void {
    const normal = new THREE.Vector3().copy(surfaceNormal).normalize();
    if (normal.y < 0.4) { this.end(wheel); return; }
    const center = new THREE.Vector3().copy(point).addScaledVector(normal, 0.045);
    const previous = this.last[wheel];
    const distance = previous ? center.distanceTo(previous.center) : 0;
    if (previous && distance < 0.12) return;
    const halfWidth = THREE.MathUtils.clamp(width, 0.14, 0.5) * 0.5;
    if (!previous || distance > 2.5 || normal.dot(previous.normal) < 0.7) {
      this.end(wheel);
      this.last[wheel] = { center, normal, direction: null, width: halfWidth, slot: -1, generation: 0 };
      return;
    }

    const direction = center.clone().sub(previous.center).normalize();
    const side = new THREE.Vector3().crossVectors(previous.normal, direction).normalize();
    const joint = previous.direction ? previous.direction.clone().add(direction).normalize() : direction;
    const miter = new THREE.Vector3().crossVectors(previous.normal, joint).normalize();
    const miterWidth = previous.width / Math.max(0.7, Math.abs(miter.dot(side)));
    const startLeft = previous.center.clone().addScaledVector(miter, -miterWidth);
    const startRight = previous.center.clone().addScaledVector(miter, miterWidth);
    const endSide = new THREE.Vector3().crossVectors(normal, direction).normalize();
    const endLeft = center.clone().addScaledVector(endSide, -halfWidth);
    const endRight = center.clone().addScaledVector(endSide, halfWidth);

    // Rewrite the shared edge, so adjacent triangles meet exactly around a bend.
    if (previous.slot >= 0 && this.slots[previous.slot].generation === previous.generation) {
      this.writeVertex(previous.slot * 4 + 2, startLeft);
      this.writeVertex(previous.slot * 4 + 3, startRight);
    }
    const slot = this.cursor;
    this.cursor = (slot + 1) % this.capacity;
    this.written = Math.min(this.written + 1, this.capacity);
    const generation = ++this.generation;
    this.slots[slot] = { birth: this.time, generation, start: previous.slot < 0 ? 0 : 1, end: 1 };
    for (const [i, vertex] of [startLeft, startRight, endLeft, endRight].entries()) {
      this.writeVertex(slot * 4 + i, vertex);
    }
    this.writeOpacity(slot, 0.48);
    this.mesh.geometry.setDrawRange(0, this.written * 6);
    this.last[wheel] = { center, normal, direction, width: halfWidth, slot, generation };
  }

  end(wheel?: 0 | 1): void {
    for (const index of wheel === undefined ? [0, 1] : [wheel]) {
      const last = this.last[index];
      if (last && last.slot >= 0 && this.slots[last.slot].generation === last.generation) {
        this.slots[last.slot].end = 0;
        const fade = THREE.MathUtils.clamp((this.lifetime - (this.time - this.slots[last.slot].birth)) / 5, 0, 1);
        this.writeOpacity(last.slot, 0.48 * fade);
      }
      this.last[index] = undefined;
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!Number.isFinite(slot.birth)) continue;
      const remaining = this.lifetime - (this.time - slot.birth);
      if (remaining < 5) this.writeOpacity(i, 0.48 * THREE.MathUtils.clamp(remaining / 5, 0, 1));
      if (remaining <= 0) slot.birth = -Infinity;
    }
  }

  clear(): void {
    this.last[0] = this.last[1] = undefined;
    this.cursor = this.written = 0;
    for (const slot of this.slots) slot.birth = -Infinity;
    (this.opacity.array as Float32Array).fill(0);
    this.opacity.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private writeVertex(index: number, point: THREE.Vector3): void {
    this.positions.setXYZ(index, point.x, point.y, point.z);
    this.positions.addUpdateRange(index * 3, 3);
    this.positions.needsUpdate = true;
  }

  private writeOpacity(index: number, alpha: number): void {
    const slot = this.slots[index];
    this.opacity.setX(index * 4, alpha * slot.start);
    this.opacity.setX(index * 4 + 1, alpha * slot.start);
    this.opacity.setX(index * 4 + 2, alpha * slot.end);
    this.opacity.setX(index * 4 + 3, alpha * slot.end);
    this.opacity.addUpdateRange(index * 4, 4);
    this.opacity.needsUpdate = true;
  }
}
