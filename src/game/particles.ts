import * as THREE from 'three';
import { groundHeightAt } from './rules';
import type { FracturePieceTemplate } from './types';

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  rx: number;
  ry: number;
  rz: number;
  color: THREE.Color;
}

interface SkidSlot {
  active: boolean;
  life: number;
  maxLife: number;
}

interface FragmentSlot {
  active: boolean;
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  baseScale: [number, number, number];
  halfH: number;
}

const MAX_PARTICLES = 520;
const MAX_SKIDS = 260;
const MAX_FRAGMENTS = 160;

const _dummyObj = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _tmpVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();

export class ParticleSystem {
  public readonly mesh: THREE.InstancedMesh;
  public readonly skidMesh: THREE.InstancedMesh;
  public readonly fragmentGroup: THREE.Group;

  private readonly slots: ParticleSlot[] = [];
  private readonly skidSlots: SkidSlot[] = [];
  private readonly fragments: FragmentSlot[] = [];
  private cursor = 0;
  private skidCursor = 0;
  private fragCursor = 0;

  constructor() {
    const geo = new THREE.DodecahedronGeometry(0.24, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.08,
      flatShading: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        gravity: 9.8,
        rx: 0,
        ry: 0,
        rz: 0,
        color: new THREE.Color(0xffffff),
      });
      _dummyObj.position.set(0, -100, 0);
      _dummyObj.scale.setScalar(0.001);
      _dummyObj.updateMatrix();
      this.mesh.setMatrixAt(i, _dummyObj.matrix);
      this.mesh.setColorAt(i, _tmpColor.setHex(0xffffff));
    }

    // Road skid mark decals
    const skidGeo = new THREE.PlaneGeometry(0.38, 1.0);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x181a1f,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidMesh.frustumCulled = false;

    for (let i = 0; i < MAX_SKIDS; i++) {
      this.skidSlots.push({ active: false, life: 0, maxLife: 7 });
      _dummyObj.position.set(0, -100, 0);
      _dummyObj.scale.setScalar(0.001);
      _dummyObj.updateMatrix();
      this.skidMesh.setMatrixAt(i, _dummyObj.matrix);
    }

    // Pooled 3D multi-piece fracture debris meshes
    this.fragmentGroup = new THREE.Group();
    const fallbackGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const fallbackMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    for (let i = 0; i < MAX_FRAGMENTS; i++) {
      const m = new THREE.Mesh(fallbackGeo, fallbackMat);
      m.visible = false;
      m.castShadow = true;
      this.fragmentGroup.add(m);
      this.fragments.push({
        active: false,
        mesh: m,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 2.6,
        baseScale: [1, 1, 1],
        halfH: 0.2,
      });
    }
  }

  public spawnFracturePieces(
    originX: number,
    originY: number,
    originZ: number,
    originQuat: THREE.Quaternion,
    parts: FracturePieceTemplate[],
    dirX: number,
    dirZ: number,
    impactSpeed: number,
  ): void {
    const pushBase = Math.min(26, Math.max(8, impactSpeed * 1.15));

    for (let i = 0; i < parts.length; i++) {
      const tpl = parts[i];
      const slot = this.fragments[this.fragCursor];
      this.fragCursor = (this.fragCursor + 1) % MAX_FRAGMENTS;

      slot.mesh.geometry = tpl.geometry;
      slot.mesh.material = tpl.material;

      // Transform local piece offset into world coordinates
      _tmpVec.set(tpl.localPos[0], tpl.localPos[1], tpl.localPos[2]).applyQuaternion(originQuat);
      slot.mesh.position.set(originX + _tmpVec.x, originY + _tmpVec.y, originZ + _tmpVec.z);

      _tmpEuler.set(tpl.localRot[0], tpl.localRot[1], tpl.localRot[2]);
      _tmpQuat.setFromEuler(_tmpEuler).premultiply(originQuat);
      slot.mesh.quaternion.copy(_tmpQuat);

      slot.baseScale = [tpl.localScale[0], tpl.localScale[1], tpl.localScale[2]];
      slot.mesh.scale.set(tpl.localScale[0], tpl.localScale[1], tpl.localScale[2]);
      slot.mesh.visible = true;

      // Scatter outward with individual velocity & spin
      const spreadAngle = (Math.random() - 0.5) * 1.8;
      const cosA = Math.cos(spreadAngle);
      const sinA = Math.sin(spreadAngle);
      const sdx = dirX * cosA - dirZ * sinA;
      const sdz = dirX * sinA + dirZ * cosA;
      const spdScale = 0.65 + Math.random() * 0.75;

      slot.active = true;
      slot.vx = sdx * pushBase * spdScale + (Math.random() - 0.5) * 5;
      slot.vy = 5.0 + Math.random() * 7.5 + (tpl.localPos[1] > 1.5 ? 2.5 : 0);
      slot.vz = sdz * pushBase * spdScale + (Math.random() - 0.5) * 5;
      slot.rx = (Math.random() - 0.5) * 11;
      slot.ry = (Math.random() - 0.5) * 11;
      slot.rz = (Math.random() - 0.5) * 11;
      slot.maxLife = 2.6 + Math.random() * 0.9;
      slot.life = slot.maxLife;
      slot.halfH = 0.25;
    }
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    options?: { speed?: number; upward?: number; scale?: number; life?: number; gravity?: number },
  ): void {
    const speed = options?.speed ?? 7;
    const upward = options?.upward ?? 5;
    const scale = options?.scale ?? 1.0;
    const life = options?.life ?? 0.65;
    const gravity = options?.gravity ?? 12;

    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      const slot = this.slots[idx];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      slot.active = true;
      slot.x = x + (Math.random() - 0.5) * 0.6;
      slot.y = y + Math.random() * 0.45;
      slot.z = z + (Math.random() - 0.5) * 0.6;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = upward * (0.5 + Math.random() * 0.85);
      slot.vz = Math.sin(angle) * spd;
      slot.life = life * (0.75 + Math.random() * 0.45);
      slot.maxLife = slot.life;
      slot.scale = scale * (0.65 + Math.random() * 0.7);
      slot.gravity = gravity;
      slot.rx = Math.random() * 6;
      slot.ry = Math.random() * 6;
      slot.rz = Math.random() * 6;
      slot.color.setHex(hexColor);
      this.mesh.setColorAt(idx, slot.color);
    }
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  public spawnSkid(x: number, y: number, z: number, yaw: number): void {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % MAX_SKIDS;
    const slot = this.skidSlots[idx];
    slot.active = true;
    slot.life = 7.5;
    slot.maxLife = 7.5;

    _dummyObj.position.set(x, y + 0.04, z);
    _dummyObj.rotation.set(0, yaw, 0);
    _dummyObj.scale.set(1, 1, 1);
    _dummyObj.updateMatrix();
    this.skidMesh.setMatrixAt(idx, _dummyObj.matrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number): void {
    let anyUpdated = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      anyUpdated = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        _dummyObj.position.set(0, -100, 0);
        _dummyObj.scale.setScalar(0.001);
        _dummyObj.updateMatrix();
        this.mesh.setMatrixAt(i, _dummyObj.matrix);
        continue;
      }
      s.vy -= s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const floorY = groundHeightAt(s.x, s.z) + 0.1;
      if (s.y < floorY) {
        s.y = floorY;
        s.vy *= -0.35;
        s.vx *= 0.72;
        s.vz *= 0.72;
      }
      s.rx += dt * 5;
      s.ry += dt * 4;
      const t = s.life / s.maxLife;
      _dummyObj.position.set(s.x, s.y, s.z);
      _dummyObj.rotation.set(s.rx, s.ry, s.rz);
      _dummyObj.scale.setScalar(Math.max(0.01, s.scale * t));
      _dummyObj.updateMatrix();
      this.mesh.setMatrixAt(i, _dummyObj.matrix);
    }
    if (anyUpdated) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    // Update tumbling 3D multi-piece debris fragments
    for (let i = 0; i < MAX_FRAGMENTS; i++) {
      const f = this.fragments[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }

      f.vy -= 20 * dt;
      const nx = f.mesh.position.x + f.vx * dt;
      let ny = f.mesh.position.y + f.vy * dt;
      const nz = f.mesh.position.z + f.vz * dt;
      const gY = groundHeightAt(nx, nz) + f.halfH;
      if (ny < gY) {
        ny = gY;
        if (Math.abs(f.vy) > 1.8) {
          f.vy = -f.vy * 0.42;
        } else {
          f.vy = 0;
        }
        f.vx *= 0.78;
        f.vz *= 0.78;
        f.rx *= 0.75;
        f.ry *= 0.75;
        f.rz *= 0.75;
      }

      f.mesh.position.set(nx, ny, nz);
      f.mesh.rotation.x += f.rx * dt;
      f.mesh.rotation.y += f.ry * dt;
      f.mesh.rotation.z += f.rz * dt;

      // Shrink smoothly during final 0.5s
      if (f.life < 0.5) {
        const s = Math.max(0.02, f.life / 0.5);
        f.mesh.scale.set(f.baseScale[0] * s, f.baseScale[1] * s, f.baseScale[2] * s);
      }
    }
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
  }
}
