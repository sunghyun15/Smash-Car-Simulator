import type { CameraPreset, SolidColliderBox, VehicleId, VehicleSpec } from './types';

export const WORLD_PLAYABLE_RADIUS = 310;

export const VEHICLE_SPECS: Record<VehicleId, VehicleSpec> = {
  hatch: {
    id: 'hatch',
    name: 'Turbo Hatch',
    koreanName: '터보 해치백',
    tagline: '민첩한 코너링과 경쾌한 드리프트',
    color: 0xff5a36,
    accentColor: 0xffe066,
    mass: 720,
    maxEngineForce: 3050,
    maxBrakeForce: 78,
    maxSpeedKmh: 135,
    maxSteerVal: 0.58,
    suspensionStiffness: 46,
    suspensionRestLength: 0.39,
    wheelRadius: 0.43,
    wheelWidth: 0.32,
    chassisSize: [1.84, 0.74, 3.65],
    nitroCapacity: 100,
    smashMultiplier: 1.0,
    speedRating: 4,
    powerRating: 3,
    driftRating: 5,
  },
  muscle: {
    id: 'muscle',
    name: 'V8 Muscle',
    koreanName: 'V8 머슬 쿠페',
    tagline: '압도적인 최고 속도와 폭주 파괴력',
    color: 0x2563eb,
    accentColor: 0xf8fafc,
    mass: 900,
    maxEngineForce: 3950,
    maxBrakeForce: 88,
    maxSpeedKmh: 160,
    maxSteerVal: 0.5,
    suspensionStiffness: 48,
    suspensionRestLength: 0.39,
    wheelRadius: 0.46,
    wheelWidth: 0.35,
    chassisSize: [2.0, 0.72, 4.2],
    nitroCapacity: 115,
    smashMultiplier: 1.25,
    speedRating: 5,
    powerRating: 4,
    driftRating: 4,
  },
  monster: {
    id: 'monster',
    name: 'Smash 4x4',
    koreanName: '스매시 4x4',
    tagline: '묵직한 차체로 대형 구조물과 차량을 튕겨냄',
    color: 0x16a34a,
    accentColor: 0xfacc15,
    mass: 1280,
    maxEngineForce: 4800,
    maxBrakeForce: 102,
    maxSpeedKmh: 124,
    maxSteerVal: 0.52,
    suspensionStiffness: 52,
    suspensionRestLength: 0.48,
    wheelRadius: 0.56,
    wheelWidth: 0.42,
    chassisSize: [2.2, 0.92, 4.35],
    nitroCapacity: 100,
    smashMultiplier: 1.5,
    speedRating: 3,
    powerRating: 5,
    driftRating: 3,
  },
};

export const CAMERA_OFFSETS: Record<
  CameraPreset,
  { dist: number; height: number; lookAhead: number; fov: number }
> = {
  chase: { dist: 9.2, height: 3.9, lookAhead: 7.0, fov: 60 },
  close: { dist: 6.4, height: 2.8, lookAhead: 5.5, fov: 65 },
  far: { dist: 14.5, height: 6.2, lookAhead: 9.0, fov: 56 },
};

export type BoxBounds = SolidColliderBox;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuous terrain elevation across the expanded 640m x 640m open-world city.
 * Central downtown grid (-110..110, -110..115) is flat y=0 for crisp streets, sidewalks,
 * 3-story parking tower, SMASH MART, and Central Park.
 * Outer districts feature smooth uphill/downhill roads, ocean harbor channel, and Harbor Island.
 */
export function groundHeightAt(x: number, z: number): number {
  let h = 0;

  // 1. North Uptown Hilltop & Scenic Ridge (z < -112): rises smoothly up to y = 14m
  if (z < -112) {
    const t = smoothstep(-112, -210, z);
    h += t * 14.0;
    h += t * Math.sin(x * 0.032) * 1.6;
  }

  // 2. West Stunt Highlands (x < -112, z < 110): rolling slopes up to y = 11.5m
  if (x < -112 && z < 112) {
    const tx = smoothstep(-112, -205, x);
    const fadeSouth = 1 - smoothstep(82, 112, z);
    const hillWave = 0.7 + 0.3 * Math.sin(z * 0.038 + 0.6);
    h = Math.max(h, tx * fadeSouth * 11.5 * hillWave);
  }

  // 3. East Botanical Hills (x > 112, z < 112): gentle rolling hills up to y = 9.5m
  if (x > 112 && z < 112) {
    const tx = smoothstep(112, 205, x);
    const fadeSouth = 1 - smoothstep(82, 112, z);
    const wave = 0.68 + 0.32 * Math.cos(z * 0.036);
    h = Math.max(h, tx * fadeSouth * 9.5 * wave);
  }

  // 4. South Ocean Channel (z: 118..236) and Harbor Island across the Grand Bridge (z >= 236)
  if (z > 118 && z < 236) {
    const dipIn = smoothstep(118, 145, z);
    const dipOut = 1 - smoothstep(208, 236, z);
    h = -5.8 * Math.min(dipIn, dipOut);
  } else if (z >= 236) {
    const rise = smoothstep(236, 255, z);
    const ridge = smoothstep(275, 315, z) * 3.2;
    h = rise * 0.6 + ridge;
  }

  return h;
}

/**
 * Updates combo count and score upon smashing an object.
 */
export function applySmashScore(params: {
  basePoints: number;
  currentScore: number;
  currentCombo: number;
  vehicleMultiplier: number;
}): { nextScore: number; nextCombo: number; awarded: number; comboTimer: number } {
  const nextCombo = Math.min(10, params.currentCombo + 1);
  const awarded = Math.round(params.basePoints * nextCombo * params.vehicleMultiplier);
  return {
    nextScore: params.currentScore + awarded,
    nextCombo,
    awarded,
    comboTimer: 3.8,
  };
}

/**
 * Checks if a 3D point lies inside an axis-aligned bounding box.
 */
export function isPointInsideBox(x: number, y: number, z: number, box: BoxBounds): boolean {
  return (
    x >= box.minX &&
    x <= box.maxX &&
    y >= box.minY &&
    y <= box.maxY &&
    z >= box.minZ &&
    z <= box.maxZ
  );
}

/**
 * Deterministic AABB anti-tunneling resolver for solid buildings, walls, and bridge pylons.
 * Guarantees the player vehicle never passes through any solid structure at any speed.
 */
export function resolveSolidBuildingOverlap(
  px: number,
  py: number,
  pz: number,
  carRadius: number,
  carHalfHeight: number,
  colliders: readonly SolidColliderBox[],
): { x: number; z: number; nx: number; nz: number } | null {
  let outX = px;
  let outZ = pz;
  let hitNx = 0;
  let hitNz = 0;
  let collided = false;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (py + carHalfHeight <= b.minY + 0.08 || py - carHalfHeight >= b.maxY - 0.05) {
      continue;
    }

    const minX = b.minX - carRadius;
    const maxX = b.maxX + carRadius;
    const minZ = b.minZ - carRadius;
    const maxZ = b.maxZ + carRadius;

    if (outX > minX && outX < maxX && outZ > minZ && outZ < maxZ) {
      const penLeft = outX - minX;
      const penRight = maxX - outX;
      const penFront = outZ - minZ;
      const penBack = maxZ - outZ;
      const minPen = Math.min(penLeft, penRight, penFront, penBack);

      if (minPen === penLeft) {
        outX = minX;
        hitNx = -1;
      } else if (minPen === penRight) {
        outX = maxX;
        hitNx = 1;
      } else if (minPen === penFront) {
        outZ = minZ;
        hitNz = -1;
      } else {
        outZ = maxZ;
        hitNz = 1;
      }
      collided = true;
    }
  }

  return collided ? { x: outX, z: outZ, nx: hitNx, nz: hitNz } : null;
}

/**
 * Ray-AABB slab intersection returning hit fraction t in [0, 1] or null.
 * Used both for building occlusion transparency and 3rd-person camera wall pull-in.
 */
export function segmentBoxHitFraction(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: BoxBounds,
  padding = 0,
): number | null {
  const minX = box.minX - padding;
  const maxX = box.maxX + padding;
  const minY = box.minY - padding * 0.5;
  const maxY = box.maxY + padding * 0.5;
  const minZ = box.minZ - padding;
  const maxZ = box.maxZ + padding;

  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  let tMin = 0;
  let tMax = 1;

  const axes: [number, number, number, number][] = [
    [ax, dx, minX, maxX],
    [ay, dy, minY, maxY],
    [az, dz, minZ, maxZ],
  ];

  for (let i = 0; i < 3; i++) {
    const [origin, dir, bMin, bMax] = axes[i];
    if (Math.abs(dir) < 1e-6) {
      if (origin < bMin || origin > bMax) return null;
    } else {
      let t1 = (bMin - origin) / dir;
      let t2 = (bMax - origin) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }

  return tMin;
}

export function segmentIntersectsBox(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: BoxBounds,
  padding = 2.0,
): boolean {
  return segmentBoxHitFraction(ax, ay, az, bx, by, bz, box, padding) !== null;
}

/**
 * Computes safe 3rd-person camera height and distance when the player is driving
 * under a low ceiling (such as 1F/2F of the 3-story parking tower, inside Smash Mart,
 * or beneath the West Viaduct) so the camera ducks cleanly under the ceiling slab.
 */
export function computeCeilingCameraClearance(
  px: number,
  py: number,
  pz: number,
  ceilingBoxes: readonly SolidColliderBox[],
  baseHeight: number,
  baseDist: number,
): { height: number; dist: number; underCeiling: boolean } {
  let lowestCeilingY = Infinity;
  for (let i = 0; i < ceilingBoxes.length; i++) {
    const b = ceilingBoxes[i];
    if (b.minY <= py + 0.55 || b.minY > py + 11.0) continue;
    // Check generous 3m perimeter around car so camera transitions smoothly before entering
    if (px >= b.minX - 2.5 && px <= b.maxX + 2.5 && pz >= b.minZ - 2.5 && pz <= b.maxZ + 2.5) {
      if (b.minY < lowestCeilingY) {
        lowestCeilingY = b.minY;
      }
    }
  }

  if (lowestCeilingY === Infinity) {
    return { height: baseHeight, dist: baseDist, underCeiling: false };
  }

  const maxAllowedOffset = Math.max(1.45, lowestCeilingY - py - 0.6);
  const clampedHeight = Math.min(baseHeight, maxAllowedOffset);
  const distScale = clampedHeight < baseHeight ? 0.78 : 1.0;
  return {
    height: clampedHeight,
    dist: baseDist * distScale,
    underCeiling: true,
  };
}

/**
 * Prevents floor/ramp decks that are at or below the vehicle's current drive level
 * from ever turning semi-transparent when raycasting occlusion.
 */
export function shouldSkipDeckOcclusion(
  boxMaxY: number,
  isDeck: boolean | undefined,
  carY: number,
): boolean {
  return Boolean(isDeck && boxMaxY <= carY + 0.65);
}

/**
 * Hard safety backstop ensuring a vehicle never falls below the local terrain heightfield.
 */
export function clampVehicleAboveGround(
  posY: number,
  velY: number,
  groundY: number,
  minOffset = 0.32,
  liftOffset = 0.62,
): { y: number; vy: number; clamped: boolean } {
  if (posY < groundY + minOffset) {
    return {
      y: groundY + liftOffset,
      vy: Math.max(0, velY),
      clamped: true,
    };
  }
  return { y: posY, vy: velY, clamped: false };
}

/**
 * Snaps directional light shadow-camera world coordinates to shadow-map texel steps
 * so high-speed driving never exhibits shadow-edge shimmering.
 */
export function snapToShadowTexel(coord: number, shadowSpan: number, mapSize: number): number {
  const texel = (shadowSpan * 2) / Math.max(1, mapSize);
  return Math.round(coord / texel) * texel;
}

/**
 * Determines which named city zone the player is currently in across the expanded city.
 */
export function getCityZoneName(x: number, z: number): string {
  if (Math.abs(x) <= 14 && z >= 112 && z <= 242) return '그랜드 하버 대교 (Grand Bridge)';
  if (z > 240) return '하버 아일랜드 항만 (Harbor Island)';
  if (x >= 20 && x <= 84 && z >= -82 && z <= -20) return '센트럴 백화점 (Smash Mart)';
  if (x >= -84 && x <= -20 && z >= -82 && z <= -20) return '3층 타워 주차장 (Park P1)';
  if (x >= 18 && x <= 86 && z >= 18 && z <= 86) return '센트럴 파크 (Central Park)';
  if (x >= -86 && x <= -18 && z >= 18 && z <= 86) return '공사장 스턴트 존 (Stunt Yard)';
  if (z < -115) return '업타운 힐즈 전망대 (Uptown Hills)';
  if (x < -115 && z < 110) return '웨스트 하이랜드 (Stunt Highlands)';
  if (x > 115 && z < 110) return '이스트 힐 파크 (East Hill Park)';
  if (z >= 96 && z <= 125) return '해변 해안 산책로 (Harbor Promenade)';
  if (Math.abs(x) <= 18 || Math.abs(z) <= 18) return '다운타운 중앙대로 (Downtown Blvd)';
  return '메트로 시티 (Metro City)';
}
