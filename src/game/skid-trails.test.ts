import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkidTrails } from './skid-trails';

const up = { x: 0, y: 1, z: 0 };
const vertex = (attribute: THREE.BufferAttribute, index: number) => [attribute.getX(index), attribute.getY(index), attribute.getZ(index)];

test('curved tire paths form joined ribbons with exactly shared edges', t => {
  const trails = new SkidTrails(16);
  t.after(() => trails.dispose());
  for (const [x, z] of [[0, 0], [0, 1], [0.3, 2], [0.9, 3]]) {
    trails.addPoint(0, { x, y: 0, z }, up, 0.26);
  }
  const geometry = trails.mesh.geometry;
  assert.equal(geometry.drawRange.count, 18);
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (const segment of [1, 2]) {
    assert.deepEqual(vertex(positions, (segment - 1) * 4 + 2), vertex(positions, segment * 4));
    assert.deepEqual(vertex(positions, (segment - 1) * 4 + 3), vertex(positions, segment * 4 + 1));
  }
  const endX = (positions.getX(10) + positions.getX(11)) * 0.5;
  assert.ok(Math.abs(endX - 0.9) < 1e-6);
});

test('each rear tire has a separate path on the actual upper-floor contact surface', t => {
  const trails = new SkidTrails(16);
  t.after(() => trails.dispose());
  for (const wheel of [0, 1] as const) {
    const x = wheel === 0 ? -1 : 1;
    trails.addPoint(wheel, { x, y: 9, z: 0 }, up, 0.26);
    trails.addPoint(wheel, { x, y: 9.2, z: 1 }, { x: 0, y: 0.98, z: -0.2 }, 0.26);
  }
  const positions = trails.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  assert.ok(positions.getX(0) < 0 && positions.getX(4) > 0);
  for (let i = 0; i < 8; i++) assert.ok(positions.getY(i) > 9);
});

test('airborne gaps, separate drifts and teleports never connect with a long stripe', t => {
  const trails = new SkidTrails(16);
  t.after(() => trails.dispose());
  const point = (z: number) => ({ x: 0, y: 0, z });
  trails.addPoint(0, point(0), up, 0.26);
  trails.addPoint(0, point(1), up, 0.26);
  trails.end(0);
  trails.addPoint(0, point(20), up, 0.26);
  assert.equal(trails.mesh.geometry.drawRange.count, 6);
  trails.addPoint(0, point(21), up, 0.26);
  trails.addPoint(0, point(200), up, 0.26);
  assert.equal(trails.mesh.geometry.drawRange.count, 12);
  trails.addPoint(0, point(201), up, 0.26);
  assert.equal(trails.mesh.geometry.drawRange.count, 18);
});

test('old marks fade, storage stays bounded, and restarting clears the trail connection', t => {
  const trails = new SkidTrails(8);
  t.after(() => trails.dispose());
  for (let z = 0; z < 30; z++) trails.addPoint(0, { x: Math.sin(z * 0.1), y: 0, z }, up, 0.26);
  const geometry = trails.mesh.geometry;
  assert.equal(geometry.drawRange.count, 48);
  assert.equal(geometry.getAttribute('position').count, 32);
  for (const value of geometry.getAttribute('position').array) assert.ok(Number.isFinite(value));
  const opacity = geometry.getAttribute('aOpacity') as THREE.BufferAttribute;
  trails.update(15);
  assert.ok(opacity.getX(2) > 0 && opacity.getX(2) < 0.48);
  trails.update(4);
  assert.ok(Array.from(opacity.array).every(value => value === 0));
  trails.clear();
  trails.addPoint(0, { x: 0, y: 0, z: 100 }, up, 0.26);
  assert.equal(geometry.drawRange.count, 0);
});
