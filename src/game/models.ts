import * as THREE from 'three';
import type { ActorKind, AiCarKind, FracturePieceTemplate, PropKind, VehicleSpec } from './types';

export interface BuiltCarVisual {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  bodyMeshes: THREE.Mesh[];
}

const wheelGeoCache = new Map<string, { tire: THREE.BufferGeometry; hub: THREE.BufferGeometry; lug: THREE.BufferGeometry }>();

function getWheelGeos(radius: number, width: number) {
  const key = `${radius.toFixed(2)}_${width.toFixed(2)}`;
  if (!wheelGeoCache.has(key)) {
    const tire = new THREE.CylinderGeometry(radius, radius, width, 20);
    tire.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.03, 16);
    hub.rotateZ(Math.PI / 2);
    const lug = new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.055, 8);
    lug.rotateZ(Math.PI / 2);
    wheelGeoCache.set(key, { tire, hub, lug });
  }
  return wheelGeoCache.get(key)!;
}

const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.85, metalness: 0.08 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.88 });
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1e3a5f, roughness: 0.06, metalness: 0.25, clearcoat: 1.0 });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.16, metalness: 0.92 });
const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.28 });
const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 1.5, roughness: 0.12 });
const taillightMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.25, roughness: 0.18 });

export function createWheelVisual(radius: number, width: number): THREE.Group {
  const { tire, hub, lug } = getWheelGeos(radius, width);
  const g = new THREE.Group();
  const tMesh = new THREE.Mesh(tire, tireMat);
  tMesh.castShadow = true;
  const hMesh = new THREE.Mesh(hub, rimMat);
  const lMesh = new THREE.Mesh(lug, darkTrimMat);
  const spokeGeo = new THREE.BoxGeometry(width + 0.04, radius * 0.96, radius * 0.16);
  const spoke1 = new THREE.Mesh(spokeGeo, darkTrimMat);
  const spoke2 = new THREE.Mesh(spokeGeo, darkTrimMat);
  spoke2.rotation.x = Math.PI / 3;
  const spoke3 = new THREE.Mesh(spokeGeo, darkTrimMat);
  spoke3.rotation.x = -Math.PI / 3;
  g.add(tMesh, hMesh, lMesh, spoke1, spoke2, spoke3);
  return g;
}

/**
 * Builds a sleek, beveled 3D vehicle body shell along +Z using ExtrudeGeometry
 * so vehicles have Bruno-Simon-inspired sculpted silhouettes instead of hard boxes.
 */
function createSculptedHullGeometry(cw: number, ch: number, cl: number): THREE.BufferGeometry {
  const halfL = cl * 0.46;
  const bevel = 0.07;
  const shape = new THREE.Shape();

  const bottomY = -ch * 0.26;
  const beltY = ch * 0.28;
  const noseY = ch * 0.12;
  const hoodZ = cl * 0.14;

  shape.moveTo(-halfL, bottomY + 0.08);
  shape.lineTo(halfL - 0.1, bottomY);
  shape.quadraticCurveTo(halfL + 0.06, bottomY + 0.06, halfL, noseY);
  shape.lineTo(hoodZ, beltY);
  shape.lineTo(-halfL + 0.08, beltY + 0.06);
  shape.quadraticCurveTo(-halfL - 0.04, beltY, -halfL, bottomY + 0.08);

  const depth = Math.max(0.6, cw - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedCabinGeometry(cabinW: number, cabinH: number, cabinL: number, fastback: boolean): THREE.BufferGeometry {
  const halfL = cabinL * 0.45;
  const bevel = 0.06;
  const shape = new THREE.Shape();

  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL, 0);
  shape.lineTo(halfL * 0.62, cabinH);
  shape.lineTo(fastback ? -halfL * 0.52 : -halfL * 0.72, cabinH);
  shape.closePath();

  const depth = Math.max(0.4, cabinW - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

let cachedParkedCarGeos: {
  hull: THREE.BufferGeometry;
  cabin: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  bumper: THREE.BufferGeometry;
  light: THREE.BufferGeometry;
} | null = null;

function getParkedCarGeos() {
  if (!cachedParkedCarGeos) {
    const cw = 1.86;
    const ch = 0.72;
    const cl = 3.92;
    cachedParkedCarGeos = {
      hull: createSculptedHullGeometry(cw, ch, cl),
      cabin: createSculptedCabinGeometry(cw * 0.84, ch * 0.64, cl * 0.48, false),
      glass: createSculptedCabinGeometry(cw * 0.87, ch * 0.42, cl * 0.4, false),
      bumper: new THREE.BoxGeometry(cw + 0.08, 0.16, 0.18),
      light: new THREE.BoxGeometry(0.3, 0.13, 0.08),
    };
  }
  return cachedParkedCarGeos;
}

export function createPlayerCarVisual(spec: VehicleSpec, shadowTex: THREE.Texture): BuiltCarVisual {
  const group = new THREE.Group();
  const bodyMeshes: THREE.Mesh[] = [];

  const [cw, ch, cl] = spec.chassisSize;
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.color,
    roughness: 0.2,
    metalness: 0.42,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.3,
    metalness: 0.25,
  });

  // 1. Sculpted Beveled Lower Hull + Side Skirts + Curved Fender Arches
  const lowerHull = new THREE.Mesh(createSculptedHullGeometry(cw, ch, cl), paintMat);
  lowerHull.position.y = 0.04;
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  group.add(lowerHull);
  bodyMeshes.push(lowerHull);

  const skirt = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.08, ch * 0.16, cl * 0.52), darkTrimMat);
  skirt.position.set(0, -ch * 0.22, 0);
  group.add(skirt);

  const archGeo = new THREE.TorusGeometry(spec.wheelRadius * 1.0, 0.06, 8, 14, Math.PI);
  archGeo.rotateY(Math.PI / 2);
  for (const ax of [-cw * 0.47, cw * 0.47]) {
    for (const az of [cl * 0.34, -cl * 0.34]) {
      const arch = new THREE.Mesh(archGeo, darkTrimMat);
      arch.position.set(ax, -0.17, az);
      group.add(arch);
    }
  }

  // 2. Sculpted Sloped Cabin / Greenhouse with Glass Band & B-Pillars
  const cabinW = cw * 0.82;
  const cabinH = ch * 0.64;
  const cabinL = cl * 0.56;
  const cabinZ = -0.18;

  const cabin = new THREE.Mesh(
    createSculptedCabinGeometry(cabinW, cabinH, cabinL, false),
    paintMat,
  );
  cabin.position.set(0, ch * 0.28, cabinZ);
  cabin.castShadow = true;
  group.add(cabin);
  bodyMeshes.push(cabin);

  const windShield = new THREE.Mesh(
    createSculptedCabinGeometry(cabinW + 0.05, cabinH * 0.58, cabinL * 0.88, false),
    glassMat,
  );
  windShield.position.set(0, ch * 0.31, cabinZ);
  group.add(windShield);

  const bPillar = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.06, cabinH * 0.68, 0.14), darkTrimMat);
  bPillar.position.set(0, ch * 0.28 + cabinH * 0.45, cabinZ);
  group.add(bPillar);

  // Side Mirrors
  const mirGeo = new THREE.BoxGeometry(0.18, 0.12, 0.16);
  const mirL = new THREE.Mesh(mirGeo, paintMat);
  mirL.position.set(-cw * 0.54, ch * 0.36, cabinZ + cabinL * 0.28);
  const mirR = new THREE.Mesh(mirGeo, paintMat);
  mirR.position.set(cw * 0.54, ch * 0.36, cabinZ + cabinL * 0.28);
  group.add(mirL, mirR);

  // 3. Rally Hatch Roof Cap & Rear Wing Spoiler
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.72, 0.08, cabinL * 0.58), accentMat);
  roofCap.position.set(0, ch * 0.28 + cabinH + 0.06, cabinZ - 0.04);
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.94, 0.09, 0.26), paintMat);
  spoiler.position.set(0, ch * 0.28 + cabinH + 0.02, cabinZ - cabinL * 0.48);
  group.add(roofCap, spoiler);

  // 4. Front Grille, Bumpers, License Plate & Dual Exhaust Pipes
  const grille = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.44, 0.2, 0.1), darkTrimMat);
  grille.position.set(0, -0.02, cl * 0.49);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.06, 0.17, 0.18), chromeMat);
  frontBumper.position.set(0, -ch * 0.22, cl * 0.49);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.06, 0.17, 0.18), chromeMat);
  rearBumper.position.set(0, -ch * 0.22, -cl * 0.49);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.05), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
  plate.position.set(0, 0.02, -cl * 0.495);

  const exGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.28, 10);
  exGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exGeo, chromeMat);
  exL.position.set(-cw * 0.28, -ch * 0.26, -cl * 0.52);
  const exR = new THREE.Mesh(exGeo, chromeMat);
  exR.position.set(cw * 0.28, -ch * 0.26, -cl * 0.52);
  group.add(grille, frontBumper, rearBumper, plate, exL, exR);

  // 5. Headlights, Taillights & Rear Center Light Bar
  const hlGeo = new THREE.BoxGeometry(0.34, 0.14, 0.09);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-cw * 0.33, 0.05, cl * 0.49);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(cw * 0.33, 0.05, cl * 0.49);
  const tlL = new THREE.Mesh(hlGeo, taillightMat);
  tlL.position.set(-cw * 0.33, 0.09, -cl * 0.495);
  const tlR = new THREE.Mesh(hlGeo, taillightMat);
  tlR.position.set(cw * 0.33, 0.09, -cl * 0.495);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.8, 0.06, 0.06), taillightMat);
  tailBar.position.set(0, 0.12, -cl * 0.495);
  group.add(hlL, hlR, tlL, tlR, tailBar);

  // 6. Contact Shadow Disc
  const shadowGeo = new THREE.PlaneGeometry(cw * 1.5, cl * 1.35);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.54, depthWrite: false }),
  );
  shadow.position.y = -spec.wheelRadius - 0.18;
  group.add(shadow);

  const wheels: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    wheels.push(createWheelVisual(spec.wheelRadius, spec.wheelWidth));
  }

  return { group, wheels, bodyMeshes };
}

export function createAiCarVisual(_kind: AiCarKind, shadowTex: THREE.Texture, colorOverride?: number): BuiltCarVisual {
  const group = new THREE.Group();
  const cw = 1.86;
  const ch = 0.72;
  const cl = 3.92;

  const baseColor = colorOverride ?? 0xfbbf24;
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: 0.25,
    metalness: 0.35,
    clearcoat: 0.72,
  });

  const hull = new THREE.Mesh(createSculptedHullGeometry(cw, ch, cl), bodyMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const cabin = new THREE.Mesh(createSculptedCabinGeometry(cw * 0.84, ch * 0.64, cl * 0.48, false), bodyMat);
  cabin.position.set(0, ch * 0.28, -0.14);
  cabin.castShadow = true;
  group.add(cabin);

  const win = new THREE.Mesh(createSculptedCabinGeometry(cw * 0.87, ch * 0.42, cl * 0.4, false), glassMat);
  win.position.set(0, ch * 0.31, -0.14);
  group.add(win);

  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.08, 0.18, 0.2), chromeMat);
  bumperF.position.set(0, -ch * 0.2, cl * 0.49);
  group.add(bumperF);

  const hlGeo = new THREE.BoxGeometry(0.32, 0.14, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-cw * 0.32, 0.05, cl * 0.49);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(cw * 0.32, 0.05, cl * 0.49);
  group.add(hlL, hlR);

  const wheels: THREE.Object3D[] = [];
  const wR = 0.4;
  const wW = 0.28;
  const wheelY = -0.12;
  const wheelCoords: [number, number, number][] = [
    [-cw * 0.48, wheelY, cl * 0.32],
    [cw * 0.48, wheelY, cl * 0.32],
    [-cw * 0.48, wheelY, -cl * 0.32],
    [cw * 0.48, wheelY, -cl * 0.32],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const w = createWheelVisual(wR, wW);
    w.position.set(wx, wy, wz);
    group.add(w);
    wheels.push(w);
  }

  const shadowGeo = new THREE.PlaneGeometry(cw * 1.45, cl * 1.3);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  shadow.position.y = wheelY - wR + 0.02;
  group.add(shadow);

  return { group, wheels, bodyMeshes: [hull, cabin] };
}

// ============================================================
// DESTRUCTIBLE PROP & LARGE STRUCTURE BUILDERS
// (Every mesh part becomes an independent 3D fracture piece on smash!)
// ============================================================

const propMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getMat(hex: number, roughness = 0.68, metalness = 0.1, emissiveHex = 0): THREE.MeshStandardMaterial {
  const key = `${hex}_${roughness.toFixed(2)}_${metalness.toFixed(2)}_${emissiveHex}`;
  if (!propMatCache.has(key)) {
    propMatCache.set(
      key,
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness,
        metalness,
        emissive: emissiveHex,
        emissiveIntensity: emissiveHex ? 1.1 : 0,
        flatShading: true,
      }),
    );
  }
  return propMatCache.get(key)!;
}

const lampPoolMat = new THREE.MeshBasicMaterial({
  color: 0xfef08a,
  transparent: true,
  opacity: 0.14,
  depthWrite: false,
});

function extractFractureParts(group: THREE.Group, halfH: number): FracturePieceTemplate[] {
  const parts: FracturePieceTemplate[] = [];
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.noFracture) {
      parts.push({
        geometry: obj.geometry,
        material: obj.material as THREE.Material,
        localPos: [obj.position.x, obj.position.y - halfH, obj.position.z],
        localRot: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
        localScale: [obj.scale.x, obj.scale.y, obj.scale.z],
      });
    }
  });
  return parts;
}

export interface BuiltPropResult {
  group: THREE.Group;
  halfExtents: [number, number, number];
  mass: number;
  points: number;
  parts: FracturePieceTemplate[];
  isLargeStructure?: boolean;
  isTree?: boolean;
}

export function createPropVisual(kind: PropKind): BuiltPropResult {
  const g = new THREE.Group();

  const finish = (
    halfExtents: [number, number, number],
    mass: number,
    points: number,
    extra?: { isLargeStructure?: boolean; isTree?: boolean },
  ): BuiltPropResult => ({
    group: g,
    halfExtents,
    mass,
    points,
    parts: extractFractureParts(g, halfExtents[1]),
    ...extra,
  });

  switch (kind) {
    case 'cone': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.68), getMat(0xea580c, 0.6));
      base.position.y = 0.06;
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.74, 8), getMat(0xf97316, 0.55));
      body.position.y = 0.45;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.18, 8), getMat(0xf8fafc, 0.4));
      stripe.position.y = 0.46;
      base.castShadow = true;
      body.castShadow = true;
      g.add(base, body, stripe);
      return finish([0.36, 0.42, 0.36], 3, 25);
    }
    case 'crate': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18), getMat(0xc08446, 0.85));
      box.position.y = 0.59;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.18, 1.24), getMat(0x8c5928, 0.88));
      lid.position.y = 1.12;
      const plankA = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.18, 1.22), getMat(0x78350f, 0.88));
      plankA.position.y = 0.59;
      const plankB = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.22, 1.22), getMat(0x78350f, 0.88));
      plankB.position.y = 0.59;
      box.castShadow = true;
      g.add(box, lid, plankA, plankB);
      return finish([0.62, 0.6, 0.62], 7, 45);
    }
    case 'barrel': {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 1.18, 10), getMat(0xdc2626, 0.42, 0.35));
      cyl.position.y = 0.59;
      const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.51, 0.14, 10), getMat(0xfacc15, 0.38, 0.2));
      band1.position.y = 0.9;
      const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.51, 0.14, 10), getMat(0x1f2937, 0.5, 0.6));
      band2.position.y = 0.3;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 10), getMat(0x991b1b, 0.4, 0.4));
      cap.position.y = 1.18;
      cyl.castShadow = true;
      g.add(cyl, band1, band2, cap);
      return finish([0.5, 0.6, 0.5], 12, 85);
    }
    case 'hydrant': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.2, 8), getMat(0x991b1b, 0.4, 0.4));
      base.position.y = 0.1;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.74, 10), getMat(0xef4444, 0.34, 0.35));
      body.position.y = 0.54;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.24, 10), getMat(0xe5e7eb, 0.25, 0.78));
      cap.position.y = 0.98;
      const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.16), getMat(0xe5e7eb, 0.25, 0.78));
      nozzle.position.y = 0.68;
      body.castShadow = true;
      g.add(base, body, cap, nozzle);
      return finish([0.38, 0.56, 0.38], 14, 120);
    }
    case 'lamp': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.52, 12), getMat(0x334155, 0.38, 0.72));
      base.position.y = 0.26;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 3.9, 12), getMat(0x475569, 0.36, 0.75));
      pole.position.y = 2.2;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.16), getMat(0x475569, 0.36, 0.75));
      arm.position.set(0.45, 4.08, 0);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        getMat(0xfef08a, 0.18, 0.1, 0xfde047),
      );
      bulb.position.set(0.85, 3.94, 0);
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.46, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.22, depthWrite: false }),
      );
      halo.position.copy(bulb.position);
      halo.userData.noFracture = true;
      // Warm light pool on ground (excluded from flying debris)
      const lightPool = new THREE.Mesh(new THREE.CircleGeometry(2.8, 16), lampPoolMat);
      lightPool.rotation.x = -Math.PI / 2;
      lightPool.position.set(0.75, 0.05, 0);
      lightPool.userData.noFracture = true;
      pole.castShadow = true;
      g.add(base, pole, arm, bulb, halo, lightPool);
      return finish([0.36, 2.05, 0.36], 18, 95);
    }
    case 'bench': {
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.74), getMat(0x1f2937, 0.5, 0.65));
      legL.position.set(-0.92, 0.28, 0);
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.74), getMat(0x1f2937, 0.5, 0.65));
      legR.position.set(0.92, 0.28, 0);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.14, 0.7), getMat(0xb45309, 0.78));
      seat.position.y = 0.52;
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.52, 0.12), getMat(0x92400e, 0.78));
      back.position.set(0, 0.84, -0.28);
      seat.castShadow = true;
      g.add(legL, legR, seat, back);
      return finish([1.08, 0.55, 0.4], 14, 65);
    }
    case 'cafeTable': {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.38, 0.86, 8), getMat(0x334155, 0.4, 0.72));
      stand.position.y = 0.43;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 10), getMat(0xf8fafc, 0.5));
      top.position.y = 0.9;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.55, 8), getMat(0xd97706, 0.6));
      pole.position.y = 1.7;
      const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.42, 0.66, 8), getMat(0xe11d48, 0.72));
      umbrella.position.y = 2.52;
      umbrella.castShadow = true;
      g.add(stand, top, pole, umbrella);
      return finish([0.9, 1.32, 0.9], 14, 90);
    }
    case 'trashCan': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.94, 10), getMat(0x16a34a, 0.48, 0.35));
      body.position.y = 0.47;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 10), getMat(0x14532d, 0.45, 0.4));
      rim.position.y = 0.92;
      const lid = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.22, 10), getMat(0x94a3b8, 0.28, 0.75));
      lid.position.y = 1.08;
      body.castShadow = true;
      g.add(body, rim, lid);
      return finish([0.4, 0.58, 0.4], 5, 45);
    }
    case 'mailbox': {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.18), getMat(0x334155, 0.5, 0.55));
      post.position.y = 0.39;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.68, 0.48), getMat(0x2563eb, 0.36, 0.32));
      box.position.y = 1.0;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.52), getMat(0x1d4ed8, 0.35, 0.35));
      hood.position.y = 1.36;
      box.castShadow = true;
      g.add(post, box, hood);
      return finish([0.34, 0.72, 0.3], 12, 60);
    }
    case 'sign': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.3, 8), getMat(0x94a3b8, 0.28, 0.78));
      post.position.y = 1.15;
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.1), getMat(0xfacc15, 0.42));
      board.position.y = 2.32;
      board.rotation.z = Math.PI / 4;
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.66, 0.12), getMat(0x111827, 0.5));
      inner.position.y = 2.32;
      inner.rotation.z = Math.PI / 4;
      board.castShadow = true;
      g.add(post, board, inner);
      return finish([0.44, 1.35, 0.25], 9, 55);
    }
    case 'fence': {
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.98, 0.2), getMat(0x78350f, 0.85));
      p1.position.set(-1.15, 0.49, 0);
      const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.98, 0.2), getMat(0x78350f, 0.85));
      p2.position.set(1.15, 0.49, 0);
      const rail1 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.15, 0.1), getMat(0xd97706, 0.82));
      rail1.position.y = 0.76;
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.15, 0.1), getMat(0xd97706, 0.82));
      rail2.position.y = 0.38;
      rail1.castShadow = true;
      g.add(p1, p2, rail1, rail2);
      return finish([1.3, 0.52, 0.2], 9, 45);
    }
    case 'rack': {
      // Realistic double-sided supermarket gondola aisle shelving stocked with grocery goods
      const uprightMat = getMat(0xe2e8f0, 0.45, 0.25);
      const shelfMat = getMat(0xf8fafc, 0.52, 0.15);
      const backPanel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.85, 0.14), uprightMat);
      backPanel.position.y = 0.94;
      backPanel.castShadow = true;
      g.add(backPanel);

      const baseDeck = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.22, 1.15), getMat(0x334155, 0.55, 0.2));
      baseDeck.position.y = 0.11;
      g.add(baseDeck);

      const boxColors = [0xef4444, 0xfacc15, 0x38bdf8, 0x22c55e, 0xf97316, 0xa855f7];
      for (const sy of [0.68, 1.24, 1.78]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.08, 1.08), shelfMat);
        shelf.position.y = sy;
        shelf.castShadow = true;
        g.add(shelf);
        // Stocked product boxes along both aisles
        for (let bx = -1.0; bx <= 1.0; bx += 0.5) {
          for (const bz of [-0.3, 0.3]) {
            const col = boxColors[Math.abs(Math.round((bx + 2) * 3 + sy * 5 + bz)) % boxColors.length];
            const item = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.28), getMat(col, 0.48));
            item.position.set(bx, sy + 0.21, bz);
            g.add(item);
          }
        }
      }
      return finish([1.35, 0.98, 0.62], 18, 105);
    }
    case 'cart': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 1.02), getMat(0x94a3b8, 0.28, 0.8));
      frame.position.y = 0.25;
      const basket = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.92), getMat(0xcbd5e1, 0.25, 0.82));
      basket.position.y = 0.64;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.12, 0.14), getMat(0xef4444, 0.42));
      handle.position.set(0, 0.98, -0.48);
      basket.castShadow = true;
      g.add(frame, basket, handle);
      return finish([0.4, 0.52, 0.54], 5, 50);
    }
    case 'glassPanel': {
      // Breakable Department Store storefront glass frame!
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.25, 0.22), getMat(0x334155, 0.35, 0.7));
      frame.position.y = 2.9;
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.75, 0.12), getMat(0xbae6fd, 0.12, 0.25));
      p1.position.set(-0.92, 1.4, 0);
      const p2 = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.75, 0.12), getMat(0xbae6fd, 0.12, 0.25));
      p2.position.set(0.92, 1.4, 0);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 0.24), getMat(0xe11d48, 0.42));
      bar.position.y = 0.12;
      g.add(frame, p1, p2, bar);
      return finish([1.9, 1.5, 0.22], 12, 110);
    }
    case 'treePine': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 2.1, 12), getMat(0x78350f, 0.9));
      trunk.position.y = 1.05;
      trunk.castShadow = true;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.6, 12), getMat(0x15803d, 0.82));
      c1.position.y = 2.7;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.45, 2.2, 12), getMat(0x16a34a, 0.82));
      c2.position.y = 4.1;
      c2.castShadow = true;
      const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.7, 12), getMat(0x22c55e, 0.82));
      c3.position.y = 5.3;
      c3.castShadow = true;
      g.add(trunk, c1, c2, c3);
      return finish([0.7, 2.6, 0.7], 20, 90, { isTree: true });
    }
    case 'treeRound': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.44, 2.2, 12), getMat(0x78350f, 0.9));
      trunk.position.y = 1.1;
      trunk.castShadow = true;
      const cr1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 2), getMat(0x16a34a, 0.78));
      cr1.position.y = 3.0;
      cr1.castShadow = true;
      const cr2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 2), getMat(0x4ade80, 0.78));
      cr2.position.set(0.75, 3.5, 0.4);
      cr2.castShadow = true;
      const cr3 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 2), getMat(0x22c55e, 0.78));
      cr3.position.set(-0.7, 3.25, -0.35);
      cr3.castShadow = true;
      g.add(trunk, cr1, cr2, cr3);
      return finish([0.7, 2.2, 0.7], 20, 90, { isTree: true });
    }
    case 'treePalm': {
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 2.1, 8), getMat(0x92400e, 0.88));
      t1.position.y = 1.05;
      t1.castShadow = true;
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 2.2, 8), getMat(0xa16207, 0.88));
      t2.position.set(0.15, 3.0, 0);
      t2.rotation.z = -0.12;
      t2.castShadow = true;
      g.add(t1, t2);
      for (let i = 0; i < 4; i++) {
        const frond = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 2.1), getMat(i % 2 === 0 ? 0x22c55e : 0x16a34a, 0.78));
        const ang = (i * Math.PI) / 2;
        frond.position.set(0.28 + Math.sin(ang) * 0.85, 4.15, Math.cos(ang) * 0.85);
        frond.rotation.y = ang;
        frond.rotation.x = 0.25;
        frond.castShadow = true;
        g.add(frond);
      }
      return finish([0.65, 2.2, 0.65], 18, 95, { isTree: true });
    }
    case 'parkedCar': {
      const colors = [0x38bdf8, 0xfbbf24, 0x94a3b8, 0xf43f5e, 0x10b981, 0xe2e8f0, 0x3b82f6];
      const col = colors[Math.floor(Math.random() * colors.length)];
      const paintMat = getMat(col, 0.24, 0.38);
      const geos = getParkedCarGeos();
      const cw = 1.86;
      const ch = 0.72;
      const cl = 3.92;
      const wheelY = 0.40;

      const hull = new THREE.Mesh(geos.hull, paintMat);
      hull.position.y = 0.54;
      hull.castShadow = true;
      hull.receiveShadow = true;

      const cabin = new THREE.Mesh(geos.cabin, paintMat);
      cabin.position.set(0, 0.54 + ch * 0.28, -0.14);
      cabin.castShadow = true;

      const win = new THREE.Mesh(geos.glass, glassMat);
      win.position.set(0, 0.57 + ch * 0.28, -0.14);

      const bumpF = new THREE.Mesh(geos.bumper, chromeMat);
      bumpF.position.set(0, 0.40, cl * 0.49);
      const bumpR = new THREE.Mesh(geos.bumper, chromeMat);
      bumpR.position.set(0, 0.40, -cl * 0.49);

      const hlL = new THREE.Mesh(geos.light, headlightMat);
      hlL.position.set(-cw * 0.32, 0.59, cl * 0.49);
      const hlR = new THREE.Mesh(geos.light, headlightMat);
      hlR.position.set(cw * 0.32, 0.59, cl * 0.49);
      const tlL = new THREE.Mesh(geos.light, taillightMat);
      tlL.position.set(-cw * 0.32, 0.62, -cl * 0.495);
      const tlR = new THREE.Mesh(geos.light, taillightMat);
      tlR.position.set(cw * 0.32, 0.62, -cl * 0.495);

      g.add(hull, cabin, win, bumpF, bumpR, hlL, hlR, tlL, tlR);

      for (const [wx, wz] of [
        [-cw * 0.48, cl * 0.32],
        [cw * 0.48, cl * 0.32],
        [-cw * 0.48, -cl * 0.32],
        [cw * 0.48, -cl * 0.32],
      ]) {
        const wheel = createWheelVisual(0.4, 0.28);
        wheel.position.set(wx, wheelY, wz);
        g.add(wheel);
      }

      return finish([0.96, 0.74, 1.98], 75, 160);
    }

    // ============================================================
    // LARGE DESTRUCTIBLE STRUCTURES ("차가 무너뜨릴 수 있는 큰 오브젝트")
    // ============================================================
    case 'billboard': {
      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 4.5, 8), getMat(0x475569, 0.4, 0.75));
      legL.position.set(-2.4, 2.25, 0);
      legL.castShadow = true;
      const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 4.5, 8), getMat(0x475569, 0.4, 0.75));
      legR.position.set(2.4, 2.25, 0);
      legR.castShadow = true;
      const panelL = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.6, 0.35), getMat(0xfacc15, 0.42));
      panelL.position.set(-1.8, 5.2, 0);
      panelL.castShadow = true;
      const panelR = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.6, 0.35), getMat(0xf43f5e, 0.42));
      panelR.position.set(1.8, 5.2, 0);
      panelR.castShadow = true;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 0.45), getMat(0x1e293b, 0.45, 0.6));
      topBar.position.set(0, 6.6, 0);
      g.add(legL, legR, panelL, panelR, topBar);
      return finish([3.6, 3.3, 0.6], 45, 320, { isLargeStructure: true });
    }
    case 'waterTower': {
      const legs: [number, number][] = [
        [-1.1, -1.1],
        [1.1, -1.1],
        [-1.1, 1.1],
        [1.1, 1.1],
      ];
      for (const [lx, lz] of legs) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.8, 0.26), getMat(0x64748b, 0.45, 0.7));
        leg.position.set(lx, 1.9, lz);
        leg.castShadow = true;
        g.add(leg);
      }
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.5, 12), getMat(0x38bdf8, 0.42, 0.35));
      tank.position.y = 4.9;
      tank.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.9, 1.35, 12), getMat(0x0284c7, 0.45, 0.35));
      cap.position.y = 6.8;
      cap.castShadow = true;
      g.add(tank, cap);
      return finish([1.7, 3.7, 1.7], 50, 380, { isLargeStructure: true });
    }
    case 'brickWall': {
      // Multi-block Bruno-Simon colorful maquette masonry wall!
      const wallPalette = [0xfb7185, 0xfbbf24, 0x38bdf8, 0xfef3c7, 0xf97316];
      for (let row = 0; row < 3; row++) {
        for (let col = -1; col <= 1; col++) {
          const idx = (row * 3 + (col + 1)) % wallPalette.length;
          const blk = new THREE.Mesh(
            new THREE.BoxGeometry(1.65, 0.72, 0.68),
            getMat(wallPalette[idx], 0.62, 0.06),
          );
          blk.position.set(col * 1.72, 0.38 + row * 0.74, 0);
          blk.castShadow = true;
          g.add(blk);
        }
      }
      return finish([2.6, 1.15, 0.45], 28, 220, { isLargeStructure: true });
    }
    case 'gasCanopy': {
      const colL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.0, 0.65), getMat(0xf8fafc, 0.45));
      colL.position.set(-3.2, 2.0, 0);
      colL.castShadow = true;
      const colR = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.0, 0.65), getMat(0xf8fafc, 0.45));
      colR.position.set(3.2, 2.0, 0);
      colR.castShadow = true;
      const pump = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 0.8), getMat(0xef4444, 0.35, 0.3));
      pump.position.set(0, 0.8, 0);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.9, 4.4), getMat(0x0284c7, 0.4));
      roof.position.set(0, 4.45, 0);
      roof.castShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.35, 4.6), getMat(0xfacc15, 0.35));
      trim.position.set(0, 4.75, 0);
      g.add(colL, colR, pump, roof, trim);
      return finish([4.4, 2.5, 2.2], 55, 420, { isLargeStructure: true });
    }
    case 'containerStack': {
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.2, 5.6), getMat(0xe11d48, 0.55, 0.35));
      c1.position.set(0, 1.1, 0);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.2, 5.6), getMat(0x0ea5e9, 0.55, 0.35));
      c2.position.set(0.15, 3.3, 0);
      c2.castShadow = true;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 5.7), getMat(0x1e293b, 0.6, 0.5));
      rib.position.set(0, 2.2, 0);
      g.add(c1, c2, rib);
      return finish([1.35, 2.2, 2.85], 60, 360, { isLargeStructure: true });
    }
    case 'busStop': {
      const postL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), getMat(0x334155, 0.4, 0.7));
      postL.position.set(-1.6, 1.25, -0.5);
      postL.castShadow = true;
      const postR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), getMat(0x334155, 0.4, 0.7));
      postR.position.set(1.6, 1.25, -0.5);
      postR.castShadow = true;
      const backGlass = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.1, 0.08), getMat(0xbae6fd, 0.15, 0.2));
      backGlass.position.set(0, 1.25, -0.5);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 1.7), getMat(0x0284c7, 0.35, 0.3));
      canopy.position.set(0, 2.55, 0.1);
      canopy.castShadow = true;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 0.55), getMat(0xf59e0b, 0.75));
      bench.position.set(0, 0.5, 0);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.14), getMat(0x2563eb, 0.3, 0.1, 0x38bdf8));
      sign.position.set(2.0, 2.2, 0);
      g.add(postL, postR, backGlass, canopy, bench, sign);
      return finish([1.9, 1.35, 0.85], 24, 140);
    }
    case 'bollard': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 8), getMat(0x334155, 0.5, 0.6));
      base.position.y = 0.07;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.75, 8), getMat(0x475569, 0.38, 0.72));
      body.position.y = 0.48;
      body.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.16, 8), getMat(0xfacc15, 0.3, 0.1, 0xfde047));
      stripe.position.y = 0.72;
      g.add(base, body, stripe);
      return finish([0.22, 0.45, 0.22], 4, 30);
    }
    case 'parkingBarrier': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.05, 0.55), getMat(0xf59e0b, 0.4, 0.25));
      box.position.set(-1.5, 0.52, 0);
      box.castShadow = true;
      const armA = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.12), getMat(0xef4444, 0.4));
      armA.position.set(-0.35, 0.92, 0);
      const armB = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.12), getMat(0xf8fafc, 0.35));
      armB.position.set(1.35, 0.92, 0);
      g.add(box, armA, armB);
      return finish([1.8, 0.58, 0.35], 10, 85);
    }
    case 'flowerBed': {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.42, 1.4), getMat(0x94a3b8, 0.85));
      curb.position.y = 0.21;
      curb.castShadow = true;
      const soil = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.46, 1.1), getMat(0x78350f, 0.95));
      soil.position.y = 0.22;
      const b1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 0), getMat(0x16a34a, 0.85));
      b1.position.set(-0.75, 0.66, 0);
      const b2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 0), getMat(0x22c55e, 0.85));
      b2.position.set(0.75, 0.66, 0);
      const f1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), getMat(0xf43f5e, 0.7));
      f1.position.set(0, 0.68, 0.12);
      const f2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), getMat(0xfacc15, 0.7));
      f2.position.set(-0.3, 0.68, -0.15);
      g.add(curb, soil, b1, b2, f1, f2);
      return finish([1.5, 0.5, 0.72], 18, 70);
    }
    case 'hoop': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 3.2, 8), getMat(0x334155, 0.45, 0.7));
      pole.position.set(0, 1.6, -0.4);
      pole.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.85), getMat(0x334155, 0.45, 0.7));
      arm.position.set(0, 3.05, 0.05);
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.15, 0.1), getMat(0xf8fafc, 0.3, 0.1));
      board.position.set(0, 3.25, 0.45);
      board.castShadow = true;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 6, 12), getMat(0xf97316, 0.4, 0.4));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 2.95, 0.82);
      g.add(pole, arm, board, rim);
      return finish([0.9, 1.9, 0.7], 22, 130);
    }
    case 'bowlingPin': {
      const pinPoints = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.26, 0.0),
        new THREE.Vector2(0.38, 0.48),
        new THREE.Vector2(0.36, 0.92),
        new THREE.Vector2(0.18, 1.48),
        new THREE.Vector2(0.17, 1.72),
        new THREE.Vector2(0.24, 1.98),
        new THREE.Vector2(0.18, 2.22),
        new THREE.Vector2(0.0, 2.3),
      ];
      const pinWhiteMat = new THREE.MeshPhysicalMaterial({ color: 0xfefce8, roughness: 0.18, clearcoat: 0.9 });
      const pinRedMat = new THREE.MeshPhysicalMaterial({ color: 0xef4444, roughness: 0.22, clearcoat: 0.85 });
      const body = new THREE.Mesh(new THREE.LatheGeometry(pinPoints, 18), pinWhiteMat);
      body.castShadow = true;
      const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 18), pinRedMat);
      band1.position.y = 1.48;
      const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 18), pinRedMat);
      band2.position.y = 1.7;
      g.add(body, band1, band2);
      return finish([0.38, 1.15, 0.38], 4, 95);
    }
    case 'bowlingBall': {
      const ballMat = new THREE.MeshPhysicalMaterial({
        color: 0x1d4ed8,
        roughness: 0.12,
        metalness: 0.35,
        clearcoat: 1.0,
      });
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 16), ballMat);
      ball.position.y = 0.85;
      ball.castShadow = true;
      const holeMat = getMat(0x0f172a, 0.4, 0.2);
      for (const [hx, hy, hz] of [
        [0.14, 1.56, 0.32],
        [-0.14, 1.56, 0.32],
        [0.0, 1.66, 0.12],
      ]) {
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), holeMat);
        hole.position.set(hx, hy, hz);
        hole.rotation.x = 0.35;
        g.add(hole);
      }
      g.add(ball);
      return finish([0.85, 0.85, 0.85], 12, 180);
    }
  }
}

// ============================================================
// LIVING ACTORS (Pedestrians & Animals)
// ============================================================

export function createLivingActorVisual(
  kind: ActorKind,
  shadowTex: THREE.Texture,
): { group: THREE.Group; leftLimb: THREE.Object3D; rightLimb: THREE.Object3D; tail?: THREE.Object3D } {
  const group = new THREE.Group();

  const shadowGeo = new THREE.PlaneGeometry(kind === 'duck' ? 0.8 : 1.05, kind === 'duck' ? 0.8 : 1.05);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.44, depthWrite: false }),
  );
  shadow.position.y = 0.025;
  group.add(shadow);

  if (kind === 'pedestrian') {
    const shirtColors = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6];
    const shirt = shirtColors[Math.floor(Math.random() * shirtColors.length)];
    const hairColors = [0x1f2937, 0x78350f, 0xd97706, 0xfde047];
    const hair = hairColors[Math.floor(Math.random() * hairColors.length)];

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.28), getMat(shirt, 0.72));
    torso.position.y = 0.88;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), getMat(0xfcd5b5, 0.65));
    head.position.y = 1.36;
    head.castShadow = true;

    const hairCap = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.35), getMat(hair, 0.85));
    hairCap.position.y = 1.52;

    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.2), getMat(0x1e293b, 0.8));
    leftLeg.position.set(-0.12, 0.3, 0);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.2), getMat(0x1e293b, 0.8));
    rightLeg.position.set(0.12, 0.3, 0);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.16), getMat(shirt, 0.72));
    armL.position.set(-0.32, 0.88, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.16), getMat(shirt, 0.72));
    armR.position.set(0.32, 0.88, 0);

    group.add(torso, head, hairCap, leftLeg, rightLeg, armL, armR);
    return { group, leftLimb: leftLeg, rightLimb: rightLeg };
  }

  if (kind === 'dog') {
    const furColors = [0xd97706, 0xfef3c7, 0x78350f, 0x334155];
    const fur = furColors[Math.floor(Math.random() * furColors.length)];

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.72), getMat(fur, 0.82));
    body.position.y = 0.42;
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 0.32), getMat(fur, 0.8));
    head.position.set(0, 0.62, 0.42);
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.18), getMat(0x1f2937, 0.6));
    snout.position.set(0, 0.58, 0.6);
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.12), getMat(0x451a03, 0.85));
    earL.position.set(-0.14, 0.72, 0.38);
    const earR = earL.clone();
    earR.position.x = 0.14;

    const legF = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.14), getMat(fur, 0.82));
    legF.position.set(0, 0.13, 0.24);
    const legB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.14), getMat(fur, 0.82));
    legB.position.set(0, 0.13, -0.24);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), getMat(fur, 0.8));
    tail.position.set(0, 0.58, -0.4);
    tail.rotation.x = -0.5;

    group.add(body, head, snout, earL, earR, legF, legB, tail);
    return { group, leftLimb: legF, rightLimb: legB, tail };
  }

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.5), getMat(0xf8fafc, 0.7));
  body.position.y = 0.26;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.24), getMat(0x15803d, 0.55));
  head.position.set(0, 0.48, 0.22);
  const beak = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.18), getMat(0xf59e0b, 0.45));
  beak.position.set(0, 0.45, 0.4);
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.34), getMat(0xe2e8f0, 0.72));
  wingL.position.set(-0.2, 0.28, -0.02);
  const wingR = wingL.clone();
  wingR.position.x = 0.2;
  group.add(body, head, beak, wingL, wingR);
  return { group, leftLimb: wingL, rightLimb: wingR };
}
