import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySmashScore,
  bridgeDeckHeightAt,
  CAMERA_OFFSETS,
  clampVehicleAboveGround,
  computeAntiRollCorrection,
  computeBoostDirection,
  computeCeilingCameraClearance,
  computeLateralGripVelocity,
  computeMidAirUprightAngularVelocity,
  computeSelfRightingHopImpulse,
  getCityZoneName,
  getPropSmashMinSpeedKmh,
  groundHeightAt,
  isPointInsideBox,
  preserveCollisionMomentum,
  resolveSolidBuildingOverlap,
  segmentBoxHitFraction,
  segmentIntersectsBox,
  shouldSkipDeckOcclusion,
  shouldSmashPropAtSpeed,
  snapToShadowTexel,
  VEHICLE_SPECS,
  WORLD_PLAYABLE_RADIUS,
} from './rules';

test('world is expanded 4-6x in area, single flagship vehicle exists, and camera presets are 3rd-person chase angles', () => {
  assert.ok(WORLD_PLAYABLE_RADIUS >= 650);
  assert.deepEqual(Object.keys(VEHICLE_SPECS), ['hatch']);
  assert.ok(CAMERA_OFFSETS.chase.dist > 5 && CAMERA_OFFSETS.chase.lookAhead > 3);
  assert.ok(CAMERA_OFFSETS.close.dist < CAMERA_OFFSETS.chase.dist);
  assert.ok(CAMERA_OFFSETS.far.dist > CAMERA_OFFSETS.chase.dist);
  assert.ok(VEHICLE_SPECS.hatch.suspensionStiffness >= 44);
  assert.ok(VEHICLE_SPECS.hatch.maxSteerVal >= 0.6);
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

test('groundHeightAt is flat in metro core, rises on outer hills/mountain rim, and dips for harbor channel', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(62, -62), 0);
  assert.equal(groundHeightAt(-220, -60), 0);
  assert.equal(groundHeightAt(220, -60), 0);

  assert.ok(groundHeightAt(0, -450) > 6);
  assert.ok(groundHeightAt(-450, 0) > 5);
  assert.ok(groundHeightAt(450, 0) > 4);
  assert.ok(groundHeightAt(0, 195) < -3); // Deep harbor channel under Grand Bridge
  assert.ok(groundHeightAt(0, 320) > 0); // Harbor Island
  // Outer natural mountain enclosure rim
  assert.ok(groundHeightAt(730, 0) > 15);
  assert.ok(groundHeightAt(0, -730) > 20);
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

test('computeBoostDirection boosts along player current heading or reverse travel direction', () => {
  const north = computeBoostDirection(0, -15, 0, -1);
  assert.ok(north.dirZ < -0.95);

  const south = computeBoostDirection(0, 15, 0, 1);
  assert.ok(south.dirZ > 0.95);

  const east = computeBoostDirection(12, 0, 1, 0);
  assert.ok(east.dirX > 0.95);

  // Reversing over a pad pushes along reverse motion
  const rev = computeBoostDirection(0, 12, 0, -1);
  assert.ok(rev.dirZ > 0.95);
});

test('computeAntiRollCorrection resists side roll while leaving ramp pitch free', () => {
  const levelPitch = computeAntiRollCorrection(0, 0.85, 25);
  assert.equal(levelPitch.rollTorque, 0);

  const tilting = computeAntiRollCorrection(0.45, 0.82, 30);
  assert.ok(tilting.rollTorque > 5);
  assert.ok(tilting.rollDamp < 0.9);
  assert.equal(tilting.needsRescue, false);

  const flipped = computeAntiRollCorrection(0.1, 0.1, 1.0);
  assert.equal(flipped.needsRescue, true);
});

test('preserveCollisionMomentum prevents abrupt dead stops on prop impact', () => {
  const stopped = preserveCollisionMomentum(25, 0, 1.0, 0, 0.92);
  assert.equal(stopped.preserved, true);
  assert.ok(Math.hypot(stopped.vx, stopped.vz) >= 22.9);

  const smooth = preserveCollisionMomentum(25, 0, 24, 0, 0.92);
  assert.equal(smooth.preserved, false);
  assert.equal(smooth.vx, 24);
});

test('isPointInsideBox detects entering department store or parking garage', () => {
  const mall = { minX: 28, maxX: 96, minY: 0, maxY: 16, minZ: -90, maxZ: -34 };
  assert.equal(isPointInsideBox(62, 1.0, -62, mall), true);
  assert.equal(isPointInsideBox(0, 1.0, 0, mall), false);
});

test('getCityZoneName maps expanded districts accurately', () => {
  assert.match(getCityZoneName(62, -62), /센트럴 백화점/);
  assert.match(getCityZoneName(-62, -62), /주차장/);
  assert.match(getCityZoneName(-220, -60), /메가 스카이 플라자/);
  assert.match(getCityZoneName(220, -60), /그랜드 4층 타워/);
  assert.match(getCityZoneName(62, 62), /센트럴 파크/);
  assert.match(getCityZoneName(0, 195), /그랜드 하버 대교/);
  assert.match(getCityZoneName(0, 320), /하버 아일랜드/);
  assert.match(getCityZoneName(0, -350), /업타운 힐즈/);
  assert.match(getCityZoneName(650, 0), /마운틴 패스/);
});

test('bridgeDeckHeightAt joins coastal road and harbor island smoothly', () => {
  assert.ok(Math.abs(bridgeDeckHeightAt(122) - 0.03) < 1e-4);
  assert.ok(bridgeDeckHeightAt(195) > 8.3);
  assert.ok(Math.abs(bridgeDeckHeightAt(275) - (groundHeightAt(0, 275) + 0.03)) < 0.05);
});

test('computeLateralGripVelocity damps sideways slip sharply when gripping and allows slide when drifting', () => {
  // Car facing North (right vector = (+1, 0)), sliding strongly East (vx=20, vz=-30)
  const gripped = computeLateralGripVelocity(20, -30, 1, 0, 0.05, false);
  const drifted = computeLateralGripVelocity(20, -30, 1, 0, 0.05, true);
  assert.ok(gripped.vx < drifted.vx);
  assert.ok(gripped.vx < 16);
  assert.equal(gripped.vz, -30);
});

test('velocity-gated prop smash scales threshold from light toys to heavy structures', () => {
  assert.ok(getPropSmashMinSpeedKmh('cone') < getPropSmashMinSpeedKmh('lamp'));
  assert.ok(getPropSmashMinSpeedKmh('lamp') < getPropSmashMinSpeedKmh('treePine'));
  assert.ok(getPropSmashMinSpeedKmh('treePine') < getPropSmashMinSpeedKmh('parkedCar'));

  assert.equal(shouldSmashPropAtSpeed('cone', 12), true);
  assert.equal(shouldSmashPropAtSpeed('lamp', 12), false);
  assert.equal(shouldSmashPropAtSpeed('lamp', 28), true);
  assert.equal(shouldSmashPropAtSpeed('treeRound', 28), false);
  assert.equal(shouldSmashPropAtSpeed('treeRound', 40), true);
  assert.equal(shouldSmashPropAtSpeed('parkedCar', 35), false);
  assert.equal(shouldSmashPropAtSpeed('parkedCar', 56), true);
});

test('computeSelfRightingHopImpulse waits before triggering an in-place hop and roll spin', () => {
  // Just overturned at 0.2s -> should not snap or jump immediately
  const early = computeSelfRightingHopImpulse(0.1, 0.3, 1.0, 0.2, 0.05);
  assert.equal(early.trigger, false);
  assert.ok(early.nextTimer > 0.2);

  // Stuck flipped past 0.95s -> triggers hop + roll spin
  const ready = computeSelfRightingHopImpulse(0.1, 0.3, 1.0, 0.92, 0.05);
  assert.equal(ready.trigger, true);
  assert.ok(ready.hopVy >= 9.0);
  assert.ok(Math.abs(ready.rollSpin) >= 8.0);
  assert.equal(ready.nextTimer, 0);

  // Upright driving resets timer cleanly
  const upright = computeSelfRightingHopImpulse(0.95, 0.02, 40, 0.8, 0.05);
  assert.equal(upright.trigger, false);
  assert.equal(upright.nextTimer, 0);
});

test('computeMidAirUprightAngularVelocity rotates sideways, inverted, and upright states correctly', () => {
  // Rolled onto right side (up = (-1, 0, 0)) -> rotates around -Z to lift back up
  const rightSide = computeMidAirUprightAngularVelocity(-1, 0, 0, 0, 0, 1, -1);
  assert.equal(rightSide.upright, false);
  assert.ok(rightSide.wz < -4);

  // Rolled onto left side (up = (+1, 0, 0)) -> rotates around +Z
  const leftSide = computeMidAirUprightAngularVelocity(1, 0, 0, 0, 0, 1, 1);
  assert.equal(leftSide.upright, false);
  assert.ok(leftSide.wz > 4);

  // Fully 180-degree inverted (up = (0, -1, 0), facing -Z) -> picks horizontal forward axis
  const inverted = computeMidAirUprightAngularVelocity(0, -1, 0, 0, 0, -1, 0);
  assert.equal(inverted.upright, false);
  assert.ok(Math.hypot(inverted.wx, inverted.wz) > 6);

  // Roof facing +Z (up = (0, 0, 1)) -> rotates around -X to lift back up
  const roofFwd = computeMidAirUprightAngularVelocity(0, 0, 1, 0, -1, 0, 0);
  assert.equal(roofFwd.upright, false);
  assert.ok(roofFwd.wx < -4);

  // Already upright -> zero target spin and upright=true
  const done = computeMidAirUprightAngularVelocity(0, 0.98, 0.1, 0, 0, -1, 0);
  assert.equal(done.upright, true);
  assert.equal(done.wx, 0);
  assert.equal(done.wz, 0);
});
