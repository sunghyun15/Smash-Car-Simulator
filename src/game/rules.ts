import { lakeTerrainHeight } from './park-layout';
import type { CameraPreset, PropKind, SolidColliderBox, VehicleId, VehicleSpec } from './types';

export const WORLD_PLAYABLE_RADIUS = 680;

export const COLLISION_GROUPS = {
  GROUND: 1,
  CAR: 2,
  PROP: 4,
  TOY: 8,
  AI: 16,
} as const;

export const VEHICLE_SPECS: Record<VehicleId, VehicleSpec> = {
  hatch: {
    id: 'hatch',
    name: 'RC Monster Rover',
    koreanName: 'RC 몬스터 로버',
    tagline: '큰 타이어로 도시를 누비는 작은 몬스터 픽업',
    color: 0xff5a36,
    accentColor: 0xffe066,
    mass: 820,
    maxEngineForce: 3260,
    maxBrakeForce: 92,
    maxSpeedKmh: 144,
    maxSteerVal: 0.64,
    suspensionStiffness: 48,
    suspensionRestLength: 0.39,
    wheelRadius: 0.59,
    wheelWidth: 0.42,
    chassisSize: [1.88, 0.74, 3.72],
    nitroCapacity: 110,
    smashMultiplier: 1.2,
    speedRating: 5,
    powerRating: 4,
    driftRating: 5,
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

/** Dense foliage and rock clusters should not outscore deliberate hits on city props. */
export function balancedPropPoints(kind:PropKind,points:number):number {
  return Math.max(0,Math.min(points,kind==='rock'?8:kind.startsWith('tree')?18:Infinity));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuous terrain elevation across the expanded 1,360m x 1,360m open-world city
 * (1,600m x 1,600m visual & physical heightfield with natural outer mountain rim).
 * Central & Inner Metro (-275..275, -240..125) is flat y=0 for multi-story enterable
 * buildings, wide 4-lane streets, sidewalks, and Central Park.
 */
export function groundHeightAt(x: number, z: number): number {
  let h = lakeTerrainHeight(x,z);

  // 1. North Uptown Foothills & Scenic Ridge (z: -240..-620): rises smoothly up to y = 16m
  if (z < -240) {
    const t = smoothstep(-240, -560, z);
    h += t * 15.5;
    h += t * Math.sin(x * 0.018) * 1.8;
  }

  // 2. West Stunt Highlands (x < -275, z < 122): rolling slopes up to y = 13m
  if (x < -275 && z < 122) {
    const tx = smoothstep(-275, -580, x);
    const fadeSouth = 1 - smoothstep(82, 122, z);
    const hillWave = 0.72 + 0.28 * Math.sin(z * 0.022 + 0.5);
    h = Math.max(h, tx * fadeSouth * 13.0 * hillWave);
  }

  // 3. East Botanical Hills (x > 275, z < 122): gentle rolling hills up to y = 11.5m
  if (x > 275 && z < 122) {
    const tx = smoothstep(275, 580, x);
    const fadeSouth = 1 - smoothstep(82, 122, z);
    const wave = 0.7 + 0.3 * Math.cos(z * 0.022);
    h = Math.max(h, tx * fadeSouth * 11.5 * wave);
  }

  // 4. South Ocean Channel (z: 130..262) and Harbor Island across the Grand Bridge (z >= 262)
  if (z > 130 && z < 262) {
    const dipIn = smoothstep(130, 158, z);
    const dipOut = 1 - smoothstep(234, 262, z);
    h = -6.5 * Math.min(dipIn, dipOut);
  } else if (z >= 262) {
    const rise = smoothstep(262, 276, z);
    const ridge = smoothstep(510, 635, z) * 6.5;
    h = rise * 0.45 + ridge;
  }

  // 5. Sculpted Natural Perimeter Mountain Ranges (NO primitive cones - sculpted continuous peaks & ridges)
  const rimDistX = Math.max(0, Math.abs(x) - 630);
  const rimDistN = z < -630 ? -630 - z : 0;
  const rimDistS = z > 630 ? z - 630 : 0;
  const maxRim = Math.max(rimDistX, rimDistN, rimDistS);
  if (maxRim > 0) {
    const rimT = smoothstep(0, 175, maxRim);
    const ridge1 = 0.5 + 0.5 * Math.sin(x * 0.017 + z * 0.013);
    const ridge2 = 0.5 + 0.5 * Math.cos(x * 0.036 - z * 0.029);
    const ridge3 = 0.5 + 0.5 * Math.sin(x * 0.068 + z * 0.055);
    const alpineProfile = 0.55 + 0.35 * ridge1 + 0.22 * ridge2 + 0.1 * ridge3;
    h += rimT * 68.0 * alpineProfile;
  }

  return h;
}

/**
 * Exact elevation profile of the Grand Harbor Bridge deck (z: 122..275).
 * Starts flush with Coastal Blvd (z=122, y=0.03), crests cleanly at y=8.4m across
 * the central span (z: 172..218), and descends flush onto Harbor Island Port Blvd (z=275).
 */
export function bridgeDeckHeightAt(z: number): number {
  const deckH = 8.4;
  const endY = groundHeightAt(0, 275) + 0.03;
  if (z <= 122) return 0.03;
  if (z < 172) {
    const t = (z - 122) / 50;
    const s = 0.5 * (1 - Math.cos(Math.PI * t));
    return 0.03 + s * (deckH - 0.03);
  }
  if (z <= 218) return deckH;
  if (z < 275) {
    const t = (z - 218) / 57;
    const s = 0.5 * (1 - Math.cos(Math.PI * t));
    return deckH + s * (endY - deckH);
  }
  return endY;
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
  if(box.disabled)return false;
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
    if(b.disabled)continue;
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
  if(box.disabled)return null;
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
    if(b.disabled)continue;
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

  const maxAllowedOffset = Math.max(.38, lowestCeilingY - py - 0.35);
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
 * Computes player-heading boost direction so boost zones always propel the player
 * in the direction they are travelling (never locked to a fixed pad direction).
 */
export function computeBoostDirection(
  vx: number,
  vz: number,
  fwdX: number,
  fwdZ: number,
): { dirX: number; dirZ: number } {
  const fwdLen = Math.hypot(fwdX, fwdZ) || 1;
  const nfx = fwdX / fwdLen;
  const nfz = fwdZ / fwdLen;
  const spd = Math.hypot(vx, vz);

  if (spd > 2.2) {
    const nvx = vx / spd;
    const nvz = vz / spd;
    const dot = nvx * nfx + nvz * nfz;
    // If reversing cleanly, boost along current reverse travel direction; otherwise blend heading + velocity
    if (dot < -0.35) {
      return { dirX: nvx, dirZ: nvz };
    }
    const bx = nfx * 0.65 + nvx * 0.35;
    const bz = nfz * 0.65 + nvz * 0.35;
    const bLen = Math.hypot(bx, bz) || 1;
    return { dirX: bx / bLen, dirZ: bz / bLen };
  }

  return { dirX: nfx, dirZ: nfz };
}

/**
 * Computes roll-axis stabilization scale based on lateral tilt (rightVec.y) and upVec.y
 * so vehicles resist flipping during high-speed cornering & ramp landings while leaving
 * forward ramp pitch completely unrestricted.
 */
export function computeAntiRollCorrection(
  rightY: number,
  upY: number,
  forwardSpeed: number,
): { rollTorque: number; rollDamp: number; needsRescue: boolean } {
  const speedFactor = 1.0 + Math.min(1.5, Math.abs(forwardSpeed) / 28);
  // rightY > 0 means left side rolled down / right side rolled up -> restore around local +Z
  const rollTorque = rightY * 14.5 * speedFactor;
  const rollDamp = upY < 0.85 ? 0.82 : 0.9;
  const needsRescue = upY < 0.35 && Math.abs(forwardSpeed) < 5.5;
  return { rollTorque, rollDamp, needsRescue };
}

/**
 * Waits briefly when overturned or stuck on its side, then computes a natural in-place
 * vertical hop + roll-axis spin impulse so the car flips itself cleanly onto its wheels.
 */
export function computeSelfRightingHopImpulse(
  upY: number,
  rightY: number,
  speedKmh: number,
  stuckTimer: number,
  dt: number,
): { nextTimer: number; trigger: boolean; hopVy: number; rollSpin: number } {
  if (upY < 0.55 && speedKmh < 12.0) {
    const next = stuckTimer + dt;
    if (next >= 0.95) {
      return {
        nextTimer: 0,
        trigger: true,
        hopVy: 10.4,
        rollSpin: rightY >= 0 ? -9.0 : 9.0,
      };
    }
    return { nextTimer: next, trigger: false, hopVy: 0, rollSpin: 0 };
  }
  return { nextTimer: 0, trigger: false, hopVy: 0, rollSpin: 0 };
}

/**
 * Computes the desired world-space angular velocity (wx, wz) during a mid-air flip recovery hop
 * so any overturned, sideways, or nose-down orientation rotates smoothly toward upright (0, 1, 0)
 * around the shortest roll/pitch arc (or longitudinal forward axis when fully 180° inverted).
 */
export function computeMidAirUprightAngularVelocity(
  upX: number,
  upY: number,
  upZ: number,
  fwdX: number,
  fwdY: number,
  fwdZ: number,
  rightY: number,
): { wx: number; wz: number; upright: boolean } {
  if (upY > 0.94) {
    return { wx: 0, wz: 0, upright: true };
  }
  // Cross product (curUp × worldUp) = (-upZ, 0, upX)
  let ax = -upZ;
  let az = upX;
  const aLen = Math.hypot(ax, az);
  if (aLen < 0.14) {
    // Fully 180° inverted: roll smoothly around the vehicle's horizontal forward axis
    const fLen = Math.hypot(fwdX, fwdZ) || 1;
    const sign = rightY >= 0 ? -1 : 1;
    ax = (fwdX / fLen) * sign;
    az = (fwdZ / fLen) * sign;
  } else {
    ax /= aLen;
    az /= aLen;
  }
  const errAngle = Math.acos(Math.max(-1, Math.min(1, upY)));
  const spinRate = Math.min(8.4, Math.max(2.6, errAngle * 4.4));
  return { wx: ax * spinRate, wz: az * spinRate, upright: false };
}

/**
 * Minimum impact speed (km/h) required to scatter or smash a prop based on physical mass/size.
 * Light props scatter easily at low speed; heavy structures require high-speed ramming.
 */
export function getPropSmashMinSpeedKmh(kind: PropKind): number {
  switch (kind) {
    case 'billboard':return 32;
    case 'rock':return 20;
    case 'cone':
    case 'crate':
    case 'cart':
    case 'trashCan':
    case 'bollard':
    case 'bowlingPin':
    case 'bowlingBall':
    case 'glassPanel':
    case 'sign':
    case 'fence':
    case 'flowerBed':
      return 10;
    case 'lamp':
    case 'hydrant':
    case 'barrel':
    case 'explosiveCrate':
    case 'fuelPump':
    case 'bench':
    case 'cafeTable':
    case 'mailbox':
    case 'rack':
    case 'busStop':
    case 'parkingBarrier':
    case 'hoop':
      return 24;
    case 'treePine':
    case 'treeRound':
    case 'treePalm':
      return 36;
    case 'parkedCar':
    case 'brickWall':
    case 'waterTower':
    case 'gasCanopy':
    case 'containerStack':
      return 52;
  }
}

export function shouldSmashPropAtSpeed(kind: PropKind, speedKmh: number): boolean {
  return speedKmh >= getPropSmashMinSpeedKmh(kind);
}

/**
 * Prevents abrupt dead stops after smashing destructible objects/toys/traffic by
 * preserving a high minimum fraction of pre-impact horizontal velocity.
 */
export function preserveCollisionMomentum(
  preVx: number,
  preVz: number,
  postVx: number,
  postVz: number,
  minKeepRatio = 0.92,
): { vx: number; vz: number; preserved: boolean } {
  const preSpd = Math.hypot(preVx, preVz);
  const postSpd = Math.hypot(postVx, postVz);
  if (preSpd > 3.0 && postSpd < preSpd * minKeepRatio) {
    const scale = (preSpd * minKeepRatio) / Math.max(0.001, postSpd);
    if (postSpd < 0.5) {
      return { vx: preVx * minKeepRatio, vz: preVz * minKeepRatio, preserved: true };
    }
    return { vx: postVx * scale, vz: postVz * scale, preserved: true };
  }
  return { vx: postVx, vz: postVz, preserved: false };
}

/** Fast sideways landings lose traction naturally, even without the handbrake. */
export function computeNaturalSlideAmount(forwardSpeed: number, lateralSpeed: number): number {
  const speedKmh = Math.hypot(forwardSpeed, lateralSpeed) * 3.6;
  const slipAngle = Math.atan2(Math.abs(lateralSpeed), Math.abs(forwardSpeed));
  return smoothstep(22, 80, speedKmh) * smoothstep(0.12, 0.65, slipAngle) * 0.72;
}

/**
 * Determines which named city zone the player is currently in across the expanded 1.4km city.
 */
export function getCityZoneName(x: number, z: number): string {
  if (Math.abs(x) <= 16 && z >= 122 && z <= 275) return '그랜드 하버 대교 (Grand Bridge)';
  if (z > 274) return '하버 아일랜드 항만 (Harbor Island)';
  if (x >= 24 && x <= 102 && z >= -98 && z <= -24) return '스매시 마트 (Smash Mart)';
  if (x >= -106 && x <= -22 && z >= -102 && z <= -24) return '3층 타워 주차장 (Park P1)';
  if (x >= -276 && x <= -164 && z >= -104 && z <= -16) return '메가 스카이 플라자 3F (Mega Sky Plaza)';
  if (x >= 166 && x <= 274 && z >= -102 && z <= -18) return '시민 문화센터 (Culture Center)';
  if (x >= 20 && x <= 290 && z >= 18 && z <= 102) return '인제 레이크 파크 (INJE Lake Park)';
  if (x >= -270 && x <= -170 && z >= 22 && z <= 92) return '스매시 주유소 (Smash Fuel)';
  if (x >= -104 && x <= -20 && z >= 20 && z <= 102) return '공사장 스턴트 존 (Stunt Yard)';
  if (Math.abs(x) > 610 || z < -610 || z > 610) return '외곽 마운틴 패스 (Mountain Ridge)';
  if (z < -235) return '업타운 힐즈 전망대 (Uptown Hills)';
  if (x < -270 && z < 120) return '웨스트 하이랜드 (West Highlands)';
  if (x > 270 && z < 120) return '이스트 힐 파크 (East Hill Park)';
  if (z >= 100 && z <= 130) return '해변 해안 산책로 (Harbor Promenade)';
  if (Math.abs(x) <= 22 || Math.abs(z) <= 22) return '다운타운 중앙대로 (Downtown Blvd)';
  return '메트로 시티 (Metro City)';
}
