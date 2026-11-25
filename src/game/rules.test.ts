import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySmashScore,
  CAMERA_OFFSETS,
  clampVehicleAboveGround,
  computeCeilingCameraClearance,
  getCityZoneName,
  groundHeightAt,
  isPointInsideBox,
  resolveSolidBuildingOverlap,
  segmentBoxHitFraction,
  segmentIntersectsBox,
  shouldSkipDeckOcclusion,
  snapToShadowTexel,
  VEHICLE_SPECS,
  WORLD_PLAYABLE_RADIUS,
} from './rules';

test('world is expanded and camera presets are 3rd-person chase angles', () => {
  assert.ok(WORLD_PLAYABLE_RADIUS >= 300);
  assert.ok(CAMERA_OFFSETS.chase.dist > 5 && CAMERA_OFFSETS.chase.lookAhead > 3);
  assert.ok(CAMERA_OFFSETS.close.dist < CAMERA_OFFSETS.chase.dist);
  assert.ok(CAMERA_OFFSETS.far.dist > CAMERA_OFFSETS.chase.dist);
  assert.ok(VEHICLE_SPECS.hatch.suspensionStiffness >= 44);
});

test('applySmashScore increments combo up to x10 and multiplies points', () => {
  const first = applySmashScore({
    basePoints: 100,
    currentScore: 0,
    currentCombo: 0,
    vehicleMultiplier: 1.5,
  });
  assert.equal(first.nextCombo, 1);
  assert.equal(first.awarded, 150);
  assert.equal(first.nextScore, 150);

  const capped = applySmashScore({
    basePoints: 50,
    currentScore: 1000,
    currentCombo: 10,
    vehicleMultiplier: 1.0,
  });
  assert.equal(capped.nextCombo, 10);
  assert.equal(capped.awarded, 500);
});

test('groundHeightAt is flat in downtown, rises on outer hills, and dips for harbor channel', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(52, -52), 0);
  assert.equal(groundHeightAt(-52, 52), 0);

  assert.ok(groundHeightAt(0, -180) > 6);
  assert.ok(groundHeightAt(-180, 0) > 5);
  assert.ok(groundHeightAt(180, 0) > 4);
  assert.ok(groundHeightAt(0, 175) < -3); // Deep harbor channel under Grand Bridge
  assert.ok(groundHeightAt(0, 270) > 0); // Harbor Island
});

test('resolveSolidBuildingOverlap prevents car from passing through any solid building wall', () => {
  const colliders = [{ minX: 20, maxX: 40, minY: 0, maxY: 14, minZ: -60, maxZ: -40 }];
  // Car inside wall at x=21.2, y=1.0, z=-50 should be pushed out left (x < 20 - radius)
  const hit = resolveSolidBuildingOverlap(21.2, 1.0, -50, 1.2, 0.7, colliders);
  assert.ok(hit !== null);
  assert.ok(hit.x <= 20 - 1.2 + 1e-6);
  assert.equal(hit.nx, -1);

  // Car outside or above roof should not collide
  assert.equal(resolveSolidBuildingOverlap(10, 1.0, -50, 1.2, 0.7, colliders), null);
  assert.equal(resolveSolidBuildingOverlap(30, 16.0, -50, 1.2, 0.7, colliders), null);
});

test('segmentIntersectsBox and segmentBoxHitFraction detect occlusion and camera pull-in', () => {
  const wall = { minX: -10, maxX: 10, minY: 0, maxY: 14, minZ: -10, maxZ: 10 };
  const t = segmentBoxHitFraction(0, 4, 25, 0, 2, -25, wall, 0);
  assert.ok(t !== null && t > 0.2 && t < 0.4);
  assert.equal(segmentIntersectsBox(0, 4, 25, 0, 2, -25, wall, 1.0), true);
  assert.equal(segmentIntersectsBox(30, 4, 30, 25, 2, 25, wall, 1.0), false);
});

test('computeCeilingCameraClearance lowers camera under low ceilings and preserves open air offset', () => {
  const ceilings = [
    { minX: -63, maxX: -27, minY: 3.85, maxY: 4.6, minZ: -72, maxZ: -32 },
    { minX: -77, maxX: -41, minY: 8.45, maxY: 9.2, minZ: -72, maxZ: -32 },
  ];

  const open = computeCeilingCameraClearance(0, 1.0, 0, ceilings, 3.9, 9.2);
  assert.equal(open.underCeiling, false);
  assert.equal(open.height, 3.9);
  assert.equal(open.dist, 9.2);

  // Driving on PARK P1 1F under 2F deck (ceiling bottom 3.85m)
  const garage1F = computeCeilingCameraClearance(-48, 1.0, -52, ceilings, 3.9, 9.2);
  assert.equal(garage1F.underCeiling, true);
  assert.ok(garage1F.height < 3.0 && garage1F.height + 1.0 <= 3.85);
  assert.ok(garage1F.dist < 9.2);

  // Driving on PARK P1 2F under 3F deck (ceiling bottom 8.45m)
  const garage2F = computeCeilingCameraClearance(-52, 5.5, -52, ceilings, 3.9, 9.2);
  assert.equal(garage2F.underCeiling, true);
  assert.ok(garage2F.height + 5.5 <= 8.45);
});

test('shouldSkipDeckOcclusion skips floor slabs at or below car height', () => {
  assert.equal(shouldSkipDeckOcclusion(4.6, true, 5.4), true);
  assert.equal(shouldSkipDeckOcclusion(4.6, true, 1.0), false);
  assert.equal(shouldSkipDeckOcclusion(4.6, false, 5.4), false);
});

test('clampVehicleAboveGround lifts vehicles that drop below terrain heightfield', () => {
  const safe = clampVehicleAboveGround(4.2, -2.0, 3.0);
  assert.equal(safe.clamped, false);
  assert.equal(safe.y, 4.2);

  const fell = clampVehicleAboveGround(2.1, -12.0, 3.0);
  assert.equal(fell.clamped, true);
  assert.ok(fell.y >= 3.5);
  assert.equal(fell.vy, 0);
});

test('snapToShadowTexel aligns shadow coordinates to texel increments', () => {
  const a = snapToShadowTexel(10.002, 72, 2048);
  const b = snapToShadowTexel(10.012, 72, 2048);
  assert.equal(a, b);
  const texel = (72 * 2) / 2048;
  assert.ok(Math.abs(a % texel) < 1e-9 || Math.abs((a % texel) - texel) < 1e-9);
});

test('isPointInsideBox detects entering department store or parking garage', () => {
  const mall = { minX: 28, maxX: 76, minY: 0, maxY: 14, minZ: -71, maxZ: -33 };
  assert.equal(isPointInsideBox(52, 1.0, -52, mall), true);
  assert.equal(isPointInsideBox(0, 1.0, 0, mall), false);
});

test('getCityZoneName maps expanded districts accurately', () => {
  assert.match(getCityZoneName(52, -52), /센트럴 백화점/);
  assert.match(getCityZoneName(-52, -52), /주차장/);
  assert.match(getCityZoneName(52, 52), /센트럴 파크/);
  assert.match(getCityZoneName(0, 180), /그랜드 하버 대교/);
  assert.match(getCityZoneName(0, 270), /하버 아일랜드/);
  assert.match(getCityZoneName(0, -180), /업타운 힐즈/);
});
