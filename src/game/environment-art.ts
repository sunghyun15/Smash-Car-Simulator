import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createBarkTexture, createWoodTexture, createFoliageTexture, createHeightTexture } from './textures';

const boxes = new Map<string, THREE.BufferGeometry>();

/** Small bevels catch the sun without turning the whole city into glossy cubes. */
export function softBox(w: number, h: number, d: number, radius = 0.08): THREE.BufferGeometry {
  const r = Math.min(radius, w * 0.22, h * 0.22, d * 0.22);
  const key = `${w},${h},${d},${r}`;
  if (!boxes.has(key)) boxes.set(key, new RoundedBoxGeometry(w, h, d, 2, r));
  return boxes.get(key)!;
}

/** Metres, rather than a mesh's aspect ratio, determine the size of surface detail. */
export function surfaceUVs(geometry: THREE.BufferGeometry, metresPerTile: number): void {
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    uv[i * 2] = (nx > ny && nx > nz ? p.getZ(i) : p.getX(i)) / metresPerTile;
    uv[i * 2 + 1] = (ny >= nx && ny >= nz ? p.getZ(i) : p.getY(i)) / metresPerTile;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const naturalMaterials = new Map<string, THREE.MeshStandardMaterial>();
export function naturalMaterial(kind: 'bark' | 'wood' | 'leaves', color = 0xffffff): THREE.MeshStandardMaterial {
  const key = `${kind}-${color}`;
  if (!naturalMaterials.has(key)) {
    const map = kind === 'bark' ? createBarkTexture(4) : kind === 'wood' ? createWoodTexture(4) : createFoliageTexture(4);
    const mat = new THREE.MeshStandardMaterial({
      color, map, roughness: kind === 'leaves' ? 0.98 : 0.9, metalness: 0,
      bumpMap: kind === 'leaves' ? null : createHeightTexture(map),
      bumpScale: kind === 'bark' ? 0.045 : 0.018,
    });
    if(kind!=='wood')mat.userData.natural=true;
    naturalMaterials.set(key, mat);
  }
  return naturalMaterials.get(key)!;
}

const crowns = new Map<number, THREE.BufferGeometry>();
export function leafyCrown(seed: number): THREE.BufferGeometry {
  if (!crowns.has(seed)) {
    const geometry = new THREE.IcosahedronGeometry(1, 2);
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // Continuous deformation keeps adjoining triangles joined, unlike per-vertex randomness.
      const bulge = 1 + Math.sin(x * 5 + seed) * Math.sin(z * 4 - seed) * 0.075 + Math.cos(y * 7 + x * 2) * 0.045;
      p.setXYZ(i, x * bulge, y * bulge, z * bulge);
    }
    geometry.computeVertexNormals();
    crowns.set(seed, geometry);
  }
  return crowns.get(seed)!;
}

const branches=new Map<string,THREE.CylinderGeometry>();
export function branchBetween(from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Mesh {
  const direction = to.clone().sub(from);
  const length=direction.length(),key=radius+':'+length;
  if(!branches.has(key))branches.set(key,new THREE.CylinderGeometry(radius*.57,radius,length,7));
  const mesh = new THREE.Mesh(branches.get(key)!, naturalMaterial('bark'));
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  return mesh;
}

/** A restrained architectural palette keeps the different districts in the same world. */
export function masonryColor(color: number): THREE.Color {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s * 0.48, hsl.l).lerp(new THREE.Color(0xe3ccb0), 0.22);
}

const planks = new Map<string, THREE.BufferGeometry>();
export function woodBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `${w},${h},${d}`;
  if (!planks.has(key)) {
    const geometry = softBox(w, h, d, 0.025).clone();
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    const sizes = [w, h, d];
    const longAxis = sizes.indexOf(Math.max(...sizes));
    for (let i = 0; i < p.count; i++) {
      const xyz = [p.getX(i), p.getY(i), p.getZ(i)];
      const normals = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
      const face = normals.indexOf(Math.max(...normals));
      const transverse = [0, 1, 2].find(axis => axis !== longAxis && axis !== face) ?? (longAxis + 1) % 3;
      uv.setXY(i, xyz[longAxis] / sizes[longAxis] + 0.5, xyz[transverse] / sizes[transverse] + 0.5);
    }
    planks.set(key, geometry);
  }
  return planks.get(key)!;
}

/** Sparse grass at the park edges adds silhouette without another physics object. */
export function addMeadowDetails(scene: THREE.Scene, heightAt: (x: number, z: number) => number): void {
  const vertices: number[] = [];
  for (let blade = 0; blade < 5; blade++) {
    const angle = blade * 2.4, x = Math.cos(angle) * 0.09, z = Math.sin(angle) * 0.09;
    const h = 0.16 + (blade % 3) * 0.075;
    vertices.push(x - 0.035, 0, z, x + 0.035, 0, z, x + 0.07, h, z + 0.04);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x87945e, roughness: 1, side: THREE.DoubleSide,
  }), 520);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let seed = 9331;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 520; i++) {
    const east = i >= 260;
    const x0 = east ? 182 : 24, x1 = east ? 258 : 100;
    const z0 = east ? 30 : 24, z1 = east ? 84 : 94;
    let x = x0 + random() * (x1 - x0), z = z0 + random() * (z1 - z0);
    // Keep the meadow around the edge, away from paths, play areas and water.
    if (i % 2) x = i % 4 === 1 ? x0 + random() * 4 : x1 - random() * 4;
    else z = i % 4 === 0 ? z0 + random() * 4 : z1 - random() * 4;
    dummy.position.set(x, heightAt(x, z) + 0.025, z);
    dummy.rotation.y = random() * Math.PI * 2;
    dummy.scale.setScalar(0.7 + random() * 0.8);
    dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    color.setHex(i % 3 ? 0xa7af78 : 0x7f915b); mesh.setColorAt(i, color);
  }
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  scene.add(mesh);
}
