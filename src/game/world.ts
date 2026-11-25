import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { groundHeightAt } from './rules';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createCourtTexture,
  createMallTileTexture,
  createParkingFloorTexture,
  createRampChevronTexture,
  createSidewalkTexture,
  createSignTexture,
} from './textures';
import { createLivingActorVisual, createPropVisual } from './models';
import {
  applyStylizedTerrainShader,
  applyStylizedWaterShader,
  createBoostPadMaterial,
  createLighthouseBeamMaterial,
  createSharedShaderUniforms,
  createSkyDomeMesh,
  createZoneRingMaterial,
  type SharedShaderUniforms,
} from './shaders';
import type {
  BoostPadZone,
  BuildingRect,
  DestructibleProp,
  LivingActor,
  OccludableBuilding,
  OccluderMeshEntry,
  PickupItem,
  PickupKind,
  PropKind,
  SolidColliderBox,
} from './types';

export interface WorldBuildResult {
  occluders: OccludableBuilding[];
  occludableMeshes: OccluderMeshEntry[];
  ceilingBoxes: SolidColliderBox[];
  boostPads: BoostPadZone[];
  solidColliders: SolidColliderBox[];
  props: DestructibleProp[];
  actors: LivingActor[];
  pickups: PickupItem[];
  minimapRects: BuildingRect[];
  trafficWaypoints: [number, number][];
  waterMesh: THREE.Mesh;
  skyDome: THREE.Mesh;
  shaderUniforms: SharedShaderUniforms;
  cargoShip?: THREE.Group;
  cloudsGroup?: THREE.Group;
  lighthouseBeam?: THREE.Group;
}

export function buildCityWorld(params: {
  scene: THREE.Scene;
  world: CANNON.World;
  groundMat: CANNON.Material;
  propMat: CANNON.Material;
  anisotropy: number;
  shadowTex: THREE.Texture;
}): WorldBuildResult {
  const { scene, world, groundMat, propMat, anisotropy, shadowTex } = params;

  const occluders: OccludableBuilding[] = [];
  const occludableMeshes: OccluderMeshEntry[] = [];
  const ceilingBoxes: SolidColliderBox[] = [];
  const boostPads: BoostPadZone[] = [];
  const solidColliders: SolidColliderBox[] = [];
  const props: DestructibleProp[] = [];
  const actors: LivingActor[] = [];
  const pickups: PickupItem[] = [];
  const minimapRects: BuildingRect[] = [];

  const shaderUniforms = createSharedShaderUniforms();
  const skyDome = createSkyDomeMesh(shaderUniforms);
  scene.add(skyDome);

  const registerOccluder = (mesh: THREE.Mesh, material: THREE.MeshStandardMaterial, isDeck = false) => {
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    occludableMeshes.push({
      mesh,
      material,
      bounds: {
        minX: box.min.x,
        maxX: box.max.x,
        minY: box.min.y,
        maxY: box.max.y,
        minZ: box.min.z,
        maxZ: box.max.z,
      },
      isDeck,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  };

  let nextPropId = 1;
  let nextActorId = 1;
  let nextPickupId = 1;

  // ============================================================
  // 1. CONTINUOUS SLOPED TERRAIN (780m x 780m CANNON.Heightfield + Visual Mesh)
  // ============================================================
  const terrainSize = 780;
  const gridStep = 4;
  const gridN = terrainSize / gridStep; // 195 -> 196x196 samples

  const hfMatrix: number[][] = [];
  for (let i = 0; i <= gridN; i++) {
    const row: number[] = [];
    for (let j = 0; j <= gridN; j++) {
      const wx = -terrainSize / 2 + i * gridStep;
      const wz = terrainSize / 2 - j * gridStep;
      row.push(groundHeightAt(wx, wz));
    }
    hfMatrix.push(row);
  }

  const hfShape = new CANNON.Heightfield(hfMatrix, { elementSize: gridStep });
  const groundBody = new CANNON.Body({ mass: 0, material: groundMat });
  groundBody.addShape(hfShape);
  groundBody.position.set(-terrainSize / 2, 0, terrainSize / 2);
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  groundBody.updateAABB();
  world.addBody(groundBody);

  // Exact physics heightfield surface interpolation so roads & tires sit flush with ZERO sinking!
  const terrainTriangleY = (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(gridN - 0.001, (x + terrainSize / 2) / gridStep));
    const gz = Math.max(0, Math.min(gridN - 0.001, (terrainSize / 2 - z) / gridStep));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const h00 = hfMatrix[ix][iz];
    const h10 = hfMatrix[ix + 1][iz];
    const h01 = hfMatrix[ix][iz + 1];
    const h11 = hfMatrix[ix + 1][iz + 1];
    return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
  };

  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, gridN, gridN);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const inCentralPark = x >= 16 && x <= 88 && z >= 16 && z <= 88;
    if (z > 106 && z < 245) {
      cTmp.setHex(0xf2d399); // Warm sunlit coastal sand & seabed
    } else if (z >= 245) {
      cTmp.setHex(y > 1.8 ? 0x66bd5a : 0xe5d3be); // Harbor Island port & green ridge
    } else if (inCentralPark) {
      cTmp.setHex(((Math.floor(x / 10) + Math.floor(z / 10)) & 1) === 0 ? 0x62be58 : 0x55af4c);
    } else if (y > 7.5) {
      // Bruno-Simon warm sunlit golden-terracotta hills
      cTmp.setHex(((Math.floor(x / 12) + Math.floor(z / 12)) & 1) === 0 ? 0xeb9e69 : 0xf2ad79);
    } else if (y > 1.0) {
      cTmp.setHex(0xeaa472);
    } else if (Math.abs(x) < 112 && Math.abs(z) < 112) {
      // Bruno-Simon sunlit peach-apricot plaza floor
      cTmp.setHex(((Math.floor(x / 10) + Math.floor(z / 10)) & 1) === 0 ? 0xf0aa78 : 0xe99f6d);
    } else {
      cTmp.setHex(0xeba370);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: false,
  });
  applyStylizedTerrainShader(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // ============================================================
  // 2. OCEAN CHANNEL, COASTAL BOARDWALK & HARBOR ISLAND
  // ============================================================
  const waterGeo = new THREE.PlaneGeometry(860, 260, 72, 24);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.14,
    metalness: 0.28,
    flatShading: false,
  });
  applyStylizedWaterShader(waterMat, shaderUniforms);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, -1.35, 220);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  minimapRects.push({ x: 0, z: 178, w: 660, d: 118, kind: 'water' });

  // Mainland Wooden Waterfront Boardwalk (z = 113, flush driveable collider top at y = 0.28)
  const pierMat = new THREE.MeshStandardMaterial({ color: 0xc26527, roughness: 0.82, flatShading: true });
  const boardwalkW = new THREE.Mesh(new THREE.BoxGeometry(190, 0.56, 11), pierMat);
  boardwalkW.position.set(-106, 0.0, 113);
  boardwalkW.receiveShadow = true;
  const boardwalkE = new THREE.Mesh(new THREE.BoxGeometry(190, 0.56, 11), pierMat);
  boardwalkE.position.set(106, 0.0, 113);
  boardwalkE.receiveShadow = true;
  scene.add(boardwalkW, boardwalkE);

  const bwBodyW = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Box(new CANNON.Vec3(95, 0.28, 5.5)) });
  bwBodyW.position.set(-106, 0.0, 113);
  bwBodyW.updateAABB();
  world.addBody(bwBodyW);
  const bwBodyE = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Box(new CANNON.Vec3(95, 0.28, 5.5)) });
  bwBodyE.position.set(106, 0.0, 113);
  bwBodyE.updateAABB();
  world.addBody(bwBodyE);

  // Harbor waterfront safety curb & timber rail so cars never roll off boardwalk into ocean
  for (const bx of [-106, 106]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(188, 0.55, 0.45), pierMat);
    rail.position.set(bx, 0.55, 118.2);
    rail.castShadow = true;
    scene.add(rail);
    const rb = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Box(new CANNON.Vec3(94, 0.45, 0.35)) });
    rb.position.set(bx, 0.55, 118.2);
    rb.updateAABB();
    world.addBody(rb);
    solidColliders.push({ minX: bx - 94, maxX: bx + 94, minY: 0, maxY: 1.1, minZ: 117.85, maxZ: 118.55 });
  }

  // ============================================================
  // 3. ZERO-FLICKER CONTINUOUS SLOPED ROAD RIBBONS & SIDEWALKS (인도)
  // ============================================================
  const asphaltTex = createAsphaltTexture(anisotropy);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const sidewalkTex = createSidewalkTexture(anisotropy);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.02,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.86,
    flatShading: true,
  });
  const lineMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const whiteMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });

  // Builds a SINGLE continuous 3-column quad-strip mesh hugging the exact physics Heightfield (+0.025m)
  // across both length AND width so tires NEVER sink on hills or cross-slopes!
  const addContinuousRoadX = (zCenter: number, xStart: number, xEnd: number, width: number, stepLen = 2) => {
    const segs = Math.max(4, Math.ceil((xEnd - xStart) / stepLen));
    const dx = (xEnd - xStart) / segs;
    const hw = width * 0.5;
    const roadOffset = 0.025;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const x = xStart + i * dx;
      const yL = terrainTriangleY(x, zCenter - hw) + roadOffset;
      const yC = terrainTriangleY(x, zCenter) + roadOffset;
      const yR = terrainTriangleY(x, zCenter + hw) + roadOffset;
      positions.push(x, yL, zCenter - hw);
      positions.push(x, yC, zCenter);
      positions.push(x, yR, zCenter + hw);
      const u = (x - xStart) / 14;
      uvs.push(u, 0, u, (width * 0.5) / 14, u, width / 14);
      if (i < segs) {
        const b = i * 3;
        const nb = (i + 1) * 3;
        indices.push(b, b + 1, nb, b + 1, nb + 1, nb);
        indices.push(b + 1, b + 2, nb + 1, b + 2, nb + 2, nb + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, roadMat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    scene.add(mesh);

    // Center dashed yellow line hugging exact road centerline (+0.045m)
    for (let i = 0; i < segs; i += 3) {
      const x0 = xStart + i * dx + 0.35;
      const x1 = Math.min(xEnd - 0.35, x0 + dx * 1.6);
      if (x1 <= x0 || Math.abs((x0 + x1) * 0.5) < 12) continue;
      if (Math.abs(Math.abs((x0 + x1) * 0.5) - 95) < 10 || Math.abs(Math.abs((x0 + x1) * 0.5) - 195) < 10) continue;
      const xm = (x0 + x1) * 0.5;
      const ym = terrainTriangleY(xm, zCenter) + 0.045;
      const yNext = terrainTriangleY(x1, zCenter) + 0.045;
      const yPrev = terrainTriangleY(x0, zCenter) + 0.045;
      const pitch = Math.atan2(yNext - yPrev, x1 - x0);
      const dash = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.02, 0.36), lineMat);
      dash.position.set(xm, ym, zCenter);
      dash.rotation.z = pitch;
      dash.renderOrder = 2;
      scene.add(dash);
    }
  };

  // Builds continuous N-S road ribbon between exact gaps so it NEVER overlaps E-W road polygons!
  const addContinuousRoadZ = (xCenter: number, zStart: number, zEnd: number, width: number, stepLen = 2) => {
    const segs = Math.max(4, Math.ceil((zEnd - zStart) / stepLen));
    const dz = (zEnd - zStart) / segs;
    const hw = width * 0.5;
    const roadOffset = 0.025;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const z = zStart + i * dz;
      const yL = terrainTriangleY(xCenter - hw, z) + roadOffset;
      const yC = terrainTriangleY(xCenter, z) + roadOffset;
      const yR = terrainTriangleY(xCenter + hw, z) + roadOffset;
      positions.push(xCenter - hw, yL, z);
      positions.push(xCenter, yC, z);
      positions.push(xCenter + hw, yR, z);
      const v = (z - zStart) / 14;
      uvs.push(0, v, (width * 0.5) / 14, v, width / 14, v);
      if (i < segs) {
        const b = i * 3;
        const nb = (i + 1) * 3;
        indices.push(b, nb, b + 1, b + 1, nb, nb + 1);
        indices.push(b + 1, nb + 1, b + 2, b + 2, nb + 1, nb + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, roadMat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    scene.add(mesh);

    for (let i = 0; i < segs; i += 3) {
      const z0 = zStart + i * dz + 0.35;
      const z1 = Math.min(zEnd - 0.35, z0 + dz * 1.6);
      if (z1 <= z0) continue;
      const zm = (z0 + z1) * 0.5;
      const ym = terrainTriangleY(xCenter, zm) + 0.045;
      const yNext = terrainTriangleY(xCenter, z1) + 0.045;
      const yPrev = terrainTriangleY(xCenter, z0) + 0.045;
      const pitch = Math.atan2(yNext - yPrev, z1 - z0);
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, z1 - z0), lineMat);
      dash.position.set(xCenter, ym, zm);
      dash.rotation.x = -pitch;
      dash.renderOrder = 2;
      scene.add(dash);
    }
  };

  // E-W Continuous Roads (spanning full expanded city)
  addContinuousRoadX(0, -275, 275, 18); // Central E-W 4-Lane Boulevard
  addContinuousRoadX(-95, -205, 205, 16); // North Inner Metro Loop
  addContinuousRoadX(95, -205, 205, 16); // South Coastal Promenade Blvd
  addContinuousRoadX(-195, -205, 205, 15); // Uptown Hilltop Scenic Blvd
  addContinuousRoadX(252, -95, 95, 15); // Harbor Island Port Blvd

  // N-S Continuous Roads (split cleanly between E-W roads -> ZERO intersection Z-fighting!)
  const splitRoadZ = (xCenter: number, zRanges: [number, number][], width: number) => {
    for (const [zs, ze] of zRanges) {
      if (ze > zs + 1) addContinuousRoadZ(xCenter, zs, ze, width);
    }
  };
  splitRoadZ(0, [[-265, -202.5], [-187.5, -103], [-87, -9], [9, 87], [103, 114]], 18);
  splitRoadZ(-95, [[-187.5, -103], [-87, -9], [9, 87]], 16);
  splitRoadZ(95, [[-187.5, -103], [-87, -9], [9, 87]], 16);
  splitRoadZ(-195, [[-187.5, -103], [-87, -9], [9, 87]], 15);
  splitRoadZ(195, [[-187.5, -103], [-87, -9], [9, 87]], 15);

  // Pedestrian Crosswalks around Central & Inner Intersections
  const addCrosswalk = (cx: number, cz: number, horizontal: boolean) => {
    for (let i = -6; i <= 6; i += 2.4) {
      const bar = new THREE.Mesh(
        horizontal ? new THREE.BoxGeometry(0.95, 0.02, 3.2) : new THREE.BoxGeometry(3.2, 0.02, 0.95),
        whiteMat,
      );
      bar.position.set(horizontal ? cx + i : cx, 0.045, horizontal ? cz : cz + i);
      bar.renderOrder = 2;
      scene.add(bar);
    }
  };
  addCrosswalk(0, -11.5, true);
  addCrosswalk(0, 11.5, true);
  addCrosswalk(-11.5, 0, false);
  addCrosswalk(11.5, 0, false);
  addCrosswalk(-95, -11, true);
  addCrosswalk(95, -11, true);
  addCrosswalk(0, -84, true);
  addCrosswalk(0, 84, true);

  // ============================================================
  // RAISED SIDEWALKS (인도) WITH CURBS & FLUSH DRIVEABLE COLLIDERS!
  // ============================================================
  const addSidewalkBlock = (cx: number, cz: number, w: number, d: number) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), sidewalkMat);
    pad.position.set(cx, 0.04, cz);
    pad.receiveShadow = true;
    scene.add(pad);

    // Driveable sidewalk collider flush with visual top (y = 0.16) so tires NEVER sink into curbs!
    const swBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      shape: new CANNON.Box(new CANNON.Vec3(w / 2, 0.16, d / 2)),
    });
    swBody.position.set(cx, 0.0, cz);
    swBody.updateAABB();
    world.addBody(swBody);

    // Distinct granite curb rim around the sidewalk edge
    const curbH = 0.25;
    const curbT = 0.35;
    const cN = new THREE.Mesh(new THREE.BoxGeometry(w + curbT, curbH, curbT), curbMat);
    cN.position.set(cx, 0.04, cz - d / 2);
    const cS = cN.clone();
    cS.position.z = cz + d / 2;
    const cW = new THREE.Mesh(new THREE.BoxGeometry(curbT, curbH, d + curbT), curbMat);
    cW.position.set(cx - w / 2, 0.04, cz);
    const cE = cW.clone();
    cE.position.x = cx + w / 2;
    scene.add(cN, cS, cW, cE);
  };

  // Perimeter sidewalk aprons along the 4 central downtown quadrants (leaving inner grounds open!)
  for (const [qx, qz] of [
    [-48, -48], // NW Parking Tower Quadrant
    [48, -48],  // NE Department Store Quadrant
    [-48, 48],  // SW Stunt Yard Quadrant
    [48, 48],   // SE Central Park Quadrant
  ] as [number, number][]) {
    const sx = Math.sign(qx);
    const sz = Math.sign(qz);
    // Sidewalk strip facing Central E-W Blvd (z = ±11.5)
    addSidewalkBlock(qx, sz * 11.5, 76, 4.8);
    // Sidewalk strip facing Central N-S Blvd (x = ±11.5)
    addSidewalkBlock(sx * 11.5, qz, 4.8, 68);
    // Sidewalk strip facing Inner Loop (±84.5)
    addSidewalkBlock(qx, sz * 84.5, 76, 4.8);
    addSidewalkBlock(sx * 84.5, qz, 4.8, 68);
  }

  // ============================================================
  // HELPER: SOLID STATIC COLLIDER (CANNON + DETERMINISTIC ANTI-TUNNEL AABB)
  // ============================================================
  const addStaticBoxCollider = (
    x: number,
    y: number,
    z: number,
    hw: number,
    hh: number,
    hd: number,
    rotY = 0,
    registerSolid = true,
  ) => {
    const body = new CANNON.Body({
      mass: 0,
      material: groundMat,
      shape: new CANNON.Box(new CANNON.Vec3(hw, hh, hd)),
    });
    body.position.set(x, y, z);
    if (rotY !== 0) body.quaternion.setFromEuler(0, rotY, 0);
    body.updateAABB();
    world.addBody(body);

    if (registerSolid && rotY === 0) {
      solidColliders.push({
        minX: x - hw,
        maxX: x + hw,
        minY: y - hh,
        maxY: y + hh,
        minZ: z - hd,
        maxZ: z + hd,
      });
    }
    return body;
  };

  const spawnProp = (kind: PropKind, x: number, z: number, rotY = 0, yOffset?: number) => {
    const { group, halfExtents, mass, points, parts, isLargeStructure, isTree } = createPropVisual(kind);
    const groundY = yOffset !== undefined ? yOffset : groundHeightAt(x, z);
    const y = groundY + halfExtents[1];

    const wrapper = new THREE.Group();
    wrapper.position.set(x, y, z);
    wrapper.rotation.y = rotY;
    group.position.set(0, -halfExtents[1], 0);
    wrapper.add(group);
    scene.add(wrapper);

    const body = new CANNON.Body({
      mass,
      material: propMat,
      linearDamping: 0.25,
      angularDamping: 0.35,
      shape: new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2])),
    });
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, rotY, 0);
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.4;
    body.sleepTimeLimit = 0.5;
    body.updateAABB();
    world.addBody(body);

    const isPhysicsToy =
      kind === 'cone' ||
      kind === 'crate' ||
      kind === 'bowlingPin' ||
      kind === 'bowlingBall' ||
      kind === 'trashCan' ||
      kind === 'cart' ||
      kind === 'bollard';

    const prop: DestructibleProp = {
      id: nextPropId++,
      kind,
      mesh: wrapper,
      body,
      spawnPos: [x, y, z],
      spawnQuat: [body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w],
      halfExtents,
      points,
      smashed: false,
      smashCooldown: 0,
      respawnTimer: 0,
      isLargeStructure,
      isExplosive: kind === 'barrel' || kind === 'gasCanopy',
      isHydrant: kind === 'hydrant',
      isTree,
      isPhysicsToy,
      scatterTimer: 0,
      hydrantSprayTimer: 0,
      parts,
    };
    props.push(prop);
    return prop;
  };

  // ============================================================
  // HELPER: SOLID GROUNDED EASED RAMP (IMPOSSIBLE TO SLIP UNDER OR SNAG!)
  // Builds a smooth continuous BufferGeometry visual deck + thick overlapping
  // solid CANNON.Box physics segments extending 2.2m below the surface so
  // RaycastVehicle climbs effortlessly from 0° flush start to 0° flush crest.
  // ============================================================
  const addSolidEasedRampZ = (opts: {
    cx: number;
    z0: number;
    y0: number;
    z1: number;
    y1: number;
    width: number;
    segs?: number;
    mat: THREE.Material;
    sideDeckMat?: THREE.Material;
    withSidewalks?: boolean;
    withGuardrails?: boolean;
    railMat?: THREE.Material;
    thickness?: number;
  }) => {
    const {
      cx,
      z0,
      y0,
      z1,
      y1,
      width,
      segs = 10,
      mat,
      sideDeckMat,
      withSidewalks = false,
      withGuardrails = false,
      railMat,
      thickness = 2.2,
    } = opts;

    const minZ = Math.min(z0, z1);
    const maxZ = Math.max(z0, z1);
    const startY = z0 < z1 ? y0 : y1;
    const endY = z0 < z1 ? y1 : y0;
    const spanZ = maxZ - minZ;
    const dz = spanZ / segs;

    const evalY = (z: number) => {
      const t = Math.max(0, Math.min(1, (z - minZ) / spanZ));
      // Smooth cubic S-curve: 0° tangent at both start and end!
      const s = t * t * (3 - 2 * t);
      return startY + (endY - startY) * s;
    };

    // 1. Continuous single-ribbon visual top roadway (zero Z-fighting!)
    const hw = width * 0.5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const z = minZ + i * dz;
      const y = evalY(z);
      positions.push(cx - hw, y, z, cx + hw, y, z);
      uvs.push(0, (i / segs) * 2, 1, (i / segs) * 2);
      if (i < segs) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    topGeo.setIndex(indices);
    topGeo.computeVertexNormals();
    const topMesh = new THREE.Mesh(topGeo, mat);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    scene.add(topMesh);

    // Underside structural girder box visuals + Sidewalks + Guardrails
    const hh = thickness * 0.5;
    for (let i = 0; i < segs; i++) {
      const za = minZ + i * dz;
      const zb = za + dz;
      const ya = evalY(za);
      const yb = evalY(zb);
      const zm = (za + zb) * 0.5;
      const ym = (ya + yb) * 0.5;
      const dy = yb - ya;
      const segLen = Math.hypot(dz, dy) + 0.14;
      const rx = -Math.atan2(dy, dz);

      // Thick physics slab positioned so TOP FACE sits exactly at ym along surface normal
      const body = new CANNON.Body({
        mass: 0,
        material: groundMat,
        shape: new CANNON.Box(new CANNON.Vec3(hw, hh, segLen * 0.5)),
      });
      body.position.set(cx, ym - hh * Math.cos(rx), zm - hh * Math.sin(rx));
      body.quaternion.setFromEuler(rx, 0, 0);
      body.updateAABB();
      world.addBody(body);

      // Structural concrete soffit under the roadway
      if (sideDeckMat) {
        const soffit = new THREE.Mesh(new THREE.BoxGeometry(width + (withSidewalks ? 4.8 : 0.4), 0.75, segLen), sideDeckMat);
        soffit.position.set(cx, ym - 0.42 * Math.cos(rx), zm - 0.42 * Math.sin(rx));
        soffit.rotation.x = rx;
        soffit.castShadow = true;
        soffit.receiveShadow = true;
        scene.add(soffit);
      }

      if (withSidewalks) {
        for (const sx of [-hw - 1.35, hw + 1.35]) {
          const sw = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.28, segLen), sidewalkMat);
          sw.position.set(cx + sx, ym + 0.08, zm);
          sw.rotation.x = rx;
          sw.receiveShadow = true;
          scene.add(sw);
        }
      }

      if (withGuardrails && railMat) {
        for (const gx of [-hw - (withSidewalks ? 2.6 : 0.3), hw + (withSidewalks ? 2.6 : 0.3)]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.2, segLen), railMat);
          rail.position.set(cx + gx, ym + 0.65, zm);
          rail.rotation.x = rx;
          rail.castShadow = true;
          scene.add(rail);

          const gBody = new CANNON.Body({
            mass: 0,
            material: groundMat,
            shape: new CANNON.Box(new CANNON.Vec3(0.35, 0.9, segLen * 0.5)),
          });
          gBody.position.set(cx + gx, ym + 0.65, zm);
          gBody.quaternion.setFromEuler(rx, 0, 0);
          gBody.updateAABB();
          world.addBody(gBody);
        }
      }
    }
  };

  // ============================================================
  // 4. REAL-WORLD GRAND HARBOR CABLE-STAYED BRIDGE (그랜드 하버 대교)
  //    Spans z: 98..250 seamlessly connecting Downtown to Harbor Island!
  //    Max slope ~12.5° with 0° flush transitions & zero center snags.
  // ============================================================
  const cargoShip = new THREE.Group();
  {
    const bx = 0;
    const deckH = 7.4;
    const bridgeRoadMat = new THREE.MeshStandardMaterial({ map: asphaltTex, color: 0xffffff, roughness: 0.78 });
    const bridgeConcreteMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.72, flatShading: true });
    const bridgePylonMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58, flatShading: true });
    const pylonTrimMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45, flatShading: true });
    const steelRailMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.6, flatShading: true });
    const cableMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.8 });

    minimapRects.push({ x: bx, z: 174, w: 22, d: 150, label: 'GRAND BRIDGE', kind: 'bridge' });

    // North Approach: z = 98 (y = 0.03) -> z = 148.4 (y = 7.4) with 16 smooth overlapping segments
    addSolidEasedRampZ({
      cx: bx,
      z0: 98,
      y0: 0.03,
      z1: 148.4,
      y1: deckH,
      width: 17,
      segs: 16,
      mat: bridgeRoadMat,
      sideDeckMat: bridgeConcreteMat,
      withSidewalks: true,
      withGuardrails: true,
      railMat: steelRailMat,
      thickness: 2.8,
    });

    // South Approach: z = 199.6 (y = 7.4) -> z = 250 (y = 0.52)
    addSolidEasedRampZ({
      cx: bx,
      z0: 199.6,
      y0: deckH,
      z1: 250,
      y1: 0.52,
      width: 17,
      segs: 16,
      mat: bridgeRoadMat,
      sideDeckMat: bridgeConcreteMat,
      withSidewalks: true,
      withGuardrails: true,
      railMat: steelRailMat,
      thickness: 2.8,
    });

    // Flat 52m Main Span (z: 148..200)
    const spanLen = 52;
    const spanZ = 174;
    const spanDeck = new THREE.Mesh(new THREE.BoxGeometry(22.2, 1.3, spanLen), bridgeConcreteMat);
    spanDeck.position.set(bx, deckH - 0.65, spanZ);
    spanDeck.castShadow = true;
    spanDeck.receiveShadow = true;
    const spanAsph = new THREE.Mesh(new THREE.BoxGeometry(17, 0.12, spanLen), bridgeRoadMat);
    spanAsph.position.set(bx, deckH - 0.04, spanZ);
    spanAsph.receiveShadow = true;
    scene.add(spanDeck, spanAsph);
    // Thick 2.6m physics slab for main span (top flush at y = deckH)
    addStaticBoxCollider(bx, deckH - 1.3, spanZ, 11.1, 1.3, spanLen / 2, 0, false);
    ceilingBoxes.push({
      minX: bx - 11.1,
      maxX: bx + 11.1,
      minY: deckH - 1.3,
      maxY: deckH,
      minZ: spanZ - spanLen / 2,
      maxZ: spanZ + spanLen / 2,
    });

    // Double yellow painted center divider (NO solid obstacle at x=0 so full bridge width is smoothly driveable!)
    for (const lx of [-0.28, 0.28]) {
      const cLine = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, spanLen), lineMat);
      cLine.position.set(bx + lx, deckH + 0.03, spanZ);
      scene.add(cLine);
    }

    // Bridge Sidewalks & Outer Guardrails on Main Span
    for (const sx of [-9.85, 9.85]) {
      const bSw = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.3, spanLen), sidewalkMat);
      bSw.position.set(bx + sx, deckH + 0.12, spanZ);
      bSw.receiveShadow = true;
      scene.add(bSw);
    }
    for (const gx of [-11.1, 11.1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, spanLen), steelRailMat);
      rail.position.set(bx + gx, deckH + 0.68, spanZ);
      rail.castShadow = true;
      scene.add(rail);
      addStaticBoxCollider(bx + gx, deckH + 0.68, spanZ, 0.4, 0.85, spanLen / 2);
    }

    // Concrete Pier Bents + Water Splash Caissons underneath bridge deck
    for (const pz of [148, 174, 200]) {
      for (const px of [-8.5, 8.5]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 14, 2.8), bridgeConcreteMat);
        pier.position.set(px, 0.2, pz);
        const caisson = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 2.2, 8), steelRailMat);
        caisson.position.set(px, -1.6, pz);
        scene.add(pier, caisson);
      }
    }

    // Twin Sculpted Cable-Stayed Pylons (주탑) + Fan Steel Cables + Overhead Gantry Sign!
    for (const pz of [154, 194]) {
      const pylonH = 34;
      for (const px of [-10.8, 10.8]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.3, pylonH, 2.8), bridgePylonMat);
        leg.position.set(px, 11.5, pz);
        leg.castShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.6, 4), pylonTrimMat);
        spire.position.set(px, 29.8, pz);
        spire.rotation.y = Math.PI / 4;
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.2 }),
        );
        beacon.position.set(px, 31.8, pz);
        scene.add(leg, spire, beacon);
        addStaticBoxCollider(px, 11.5, pz, 1.2, pylonH / 2, 1.45);

        // Fan of 6 taut steel stay cables per pylon tower
        for (const dz of [-24, -15, -7, 7, 15, 24]) {
          const anchorTop = new THREE.Vector3(px, 24.5 + (Math.abs(dz) < 16 ? 2.5 : 0), pz);
          const anchorDeck = new THREE.Vector3(px * 0.94, deckH + 0.3, pz + dz);
          const dist = anchorTop.distanceTo(anchorDeck);
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, dist, 6), cableMat);
          cable.position.copy(anchorTop).lerp(anchorDeck, 0.5);
          cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), anchorDeck.clone().sub(anchorTop).normalize());
          scene.add(cable);
        }
      }
      const beam1 = new THREE.Mesh(new THREE.BoxGeometry(24, 1.8, 2.2), bridgePylonMat);
      beam1.position.set(0, 26.5, pz);
      const beam2 = new THREE.Mesh(new THREE.BoxGeometry(24, 1.4, 1.8), pylonTrimMat);
      beam2.position.set(0, 19.2, pz);
      scene.add(beam1, beam2);
    }

    // Overhead Highway Gantry Sign at Bridge Entrance (z = 104)
    const gantryPostL = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 8.2, 8), steelRailMat);
    gantryPostL.position.set(-11.2, 4.1, 104);
    const gantryPostR = gantryPostL.clone();
    gantryPostR.position.x = 11.2;
    const gantryBar = new THREE.Mesh(new THREE.BoxGeometry(23, 0.5, 0.5), steelRailMat);
    gantryBar.position.set(0, 8.1, 104);
    const hwySignTex = createSignTexture('HARBOR BRIDGE ➔', '#15803d', '#ffffff', '#fde047', anisotropy);
    const hwySign = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 2.2, 0.35),
      new THREE.MeshStandardMaterial({ map: hwySignTex, roughness: 0.35 }),
    );
    hwySign.position.set(0, 7.6, 104);
    scene.add(gantryPostL, gantryPostR, gantryBar, hwySign);

    // Bridge Streetlamps along pedestrian sidewalks
    for (const lz of [150, 166, 182, 198]) {
      spawnProp('lamp', -9.85, lz, 0, deckH + 0.28);
      spawnProp('lamp', 9.85, lz, Math.PI, deckH + 0.28);
    }

    // Animated Harbor Cargo Ship sailing under/near the bridge!
    const hull = new THREE.Mesh(new THREE.BoxGeometry(22, 4.2, 7.5), new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65, flatShading: true }));
    hull.position.y = 0.6;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(20, 0.8, 6.8), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, flatShading: true }));
    deck.position.y = 2.9;
    const bridgeHouse = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4.4, 5.4), bridgePylonMat);
    bridgeHouse.position.set(-6.5, 5.2, 0);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 2.4, 8), new THREE.MeshStandardMaterial({ color: 0xf97316, flatShading: true }));
    funnel.position.set(-7.2, 8.2, 0);
    cargoShip.add(hull, deck, bridgeHouse, funnel);
    const cColors = [0x0284c7, 0x16a34a, 0xf59e0b, 0xe11d48];
    for (let ci = 0; ci < 4; ci++) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.2, 2.4),
        new THREE.MeshStandardMaterial({ color: cColors[ci], roughness: 0.55, flatShading: true }),
      );
      box.position.set(-1 + ci * 3.5, 4.3, (ci % 2 === 0 ? -1.4 : 1.4));
      cargoShip.add(box);
    }
    cargoShip.position.set(54, -1.2, 174);
    scene.add(cargoShip);
  }

  // ============================================================
  // 5. ENTERABLE BUILDING #1: GRAND DEPARTMENT STORE ("SMASH MART")
  //    Center: (52, -52), Size: 46m x 36m
  // ============================================================
  {
    const cx = 52;
    const cz = -52;
    const w = 46;
    const d = 36;
    const h = 13.5;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'SMASH MART', kind: 'mall' });

    const mallGroup = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkFadeMat = (hex: number, roughness = 0.55, metalness = 0.1) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, flatShading: true });
      fadeMaterials.push(m);
      return m;
    };

    const mallFloorTex = createMallTileTexture(anisotropy);
    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.28, d),
      new THREE.MeshStandardMaterial({ map: mallFloorTex, color: 0xffffff, roughness: 0.32, metalness: 0.08 }),
    );
    floorMesh.position.set(cx, 0.08, cz);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    addStaticBoxCollider(cx, 0.0, cz, w / 2, 0.22, d / 2, 0, false);

    const wallMat = mkFadeMat(0xfef3c7, 0.62);
    const trimMat = mkFadeMat(0xe11d48, 0.42);
    const roofMat = mkFadeMat(0xf8fafc, 0.52);
    const glassRoofMat = mkFadeMat(0xbae6fd, 0.14, 0.25);

    // Thick 2.2m solid walls so cars NEVER clip through walls!
    // Each mesh gets its own cloned material so ONLY walls blocking sight fade!
    const addSolidMallWall = (wx: number, wy: number, wz: number, ww: number, wh: number, wd: number, mat: THREE.MeshStandardMaterial) => {
      const mMat = mat.clone();
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), mMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      m.receiveShadow = true;
      mallGroup.add(m);
      addStaticBoxCollider(wx, wy, wz, ww / 2, wh / 2, wd / 2);
      registerOccluder(m, mMat, false);
    };

    addSolidMallWall(cx - 14.5, h / 2, cz - d / 2, 17, h, 2.2, wallMat);
    addSolidMallWall(cx + 14.5, h / 2, cz - d / 2, 17, h, 2.2, wallMat);
    addSolidMallWall(cx + w / 2, h / 2, cz - 11.5, 2.2, h, 13, wallMat);
    addSolidMallWall(cx + w / 2, h / 2, cz + 11.5, 2.2, h, 13, wallMat);
    addSolidMallWall(cx - w / 2, h / 2, cz - 12.5, 2.2, h, 11, wallMat);
    addSolidMallWall(cx - w / 2, h / 2, cz + 12.5, 2.2, h, 11, wallMat);
    addSolidMallWall(cx - 14.5, h / 2, cz + d / 2, 17, h, 2.2, wallMat);
    addSolidMallWall(cx + 14.5, h / 2, cz + d / 2, 17, h, 2.2, wallMat);

    // Solid Interior Escalator / Service Core
    addSolidMallWall(cx + 14, 4.0, cz - 9, 5.5, 8.0, 5.5, trimMat);

    const frontLintelMat = trimMat.clone();
    const frontLintel = new THREE.Mesh(new THREE.BoxGeometry(16, 4.8, 2.4), frontLintelMat);
    frontLintel.position.set(cx, h - 2.4, cz + d / 2);
    const sideLintelMat = trimMat.clone();
    const sideLintel = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.8, 16), sideLintelMat);
    sideLintel.position.set(cx - w / 2, h - 2.4, cz);
    mallGroup.add(frontLintel, sideLintel);
    registerOccluder(frontLintel, frontLintelMat, false);
    registerOccluder(sideLintel, sideLintelMat, false);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 1.0, d + 2.2), roofMat);
    roof.position.set(cx, h + 0.5, cz);
    roof.castShadow = true;
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(22, 1.3, 16), glassRoofMat);
    skylight.position.set(cx, h + 0.85, cz);
    mallGroup.add(roof, skylight);
    registerOccluder(roof, roofMat, true);
    registerOccluder(skylight, glassRoofMat, true);

    ceilingBoxes.push({
      minX: cx - w / 2 - 1,
      maxX: cx + w / 2 + 1,
      minY: h,
      maxY: h + 1.2,
      minZ: cz - d / 2 - 1,
      maxZ: cz + d / 2 + 1,
    });

    const signTex = createSignTexture('SMASH MART', '#be123c', '#ffffff', '#fde047', anisotropy);
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.32 });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(15, 3.2, 0.7), signMat);
    signBoard.position.set(cx, h + 2.6, cz + d / 2 + 0.45);
    mallGroup.add(signBoard);
    registerOccluder(signBoard, signMat, false);

    scene.add(mallGroup);

    // Breakable Glass Doors
    spawnProp('glassPanel', cx - 2.2, cz + d / 2, 0, 0.22);
    spawnProp('glassPanel', cx + 2.2, cz + d / 2, 0, 0.22);
    spawnProp('glassPanel', cx - w / 2, cz - 2.2, Math.PI / 2, 0.22);
    spawnProp('glassPanel', cx - w / 2, cz + 2.2, Math.PI / 2, 0.22);

    // Central Indoor Monument Statue + Display Racks + Carts + Indoor Palms
    spawnProp('statue', cx, cz, 0, 0.22);
    for (const [rx, rz] of [
      [cx - 11, cz - 9],
      [cx + 5, cz - 10],
      [cx - 11, cz + 9],
      [cx + 11, cz + 9],
      [cx - 2, cz - 10],
      [cx + 12, cz + 2],
    ]) {
      spawnProp('rack', rx, rz, Math.PI * 0.5 * Math.floor(Math.random() * 2), 0.22);
    }
    for (const [kx, kz] of [
      [cx - 6, cz + 12],
      [cx + 6, cz + 12],
      [cx - 14, cz + 3],
      [cx - 14, cz - 3],
    ]) {
      spawnProp('cart', kx, kz, Math.random() * Math.PI, 0.22);
    }
    spawnProp('treePalm', cx - 14, cz - 12, 0, 0.22);
    spawnProp('treePalm', cx + 8, cz - 12, 0, 0.22);

    occluders.push({
      id: 'department_store',
      name: '센트럴 백화점',
      bounds: { minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: 0, maxY: h + 4.5, minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1 },
      interiorBounds: { minX: cx - w / 2, maxX: cx + w / 2, minY: -0.5, maxY: h + 0.5, minZ: cz - d / 2, maxZ: cz + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  }

  // ============================================================
  // 6. REAL-WORLD 3-STORY SPIRAL PARKING TOWER ("PARK P1")
  //    Center: (-52, -52), Size: 50m x 40m, floorH = 4.6m
  //    Uses solid eased ramps (1F->2F West bay, 2F->3F East bay) with
  //    0° flush starts, chevron arrow textures, and wide 11m open aisles!
  // ============================================================
  {
    const cx = -52;
    const cz = -52;
    const w = 50;
    const d = 40;
    const floorH = 4.6;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'PARK P1 (3F)', kind: 'parking' });

    const parkFloorTex = createParkingFloorTexture(anisotropy);
    const rampChevronTex = createRampChevronTexture(anisotropy);
    const groundDeck = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.24, d),
      new THREE.MeshStandardMaterial({ map: parkFloorTex, color: 0xffffff, roughness: 0.85 }),
    );
    groundDeck.position.set(cx, 0.1, cz);
    groundDeck.receiveShadow = true;
    scene.add(groundDeck);
    addStaticBoxCollider(cx, 0.0, cz, w / 2, 0.22, d / 2, 0, false);

    const garageGroup = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkGarageMat = (hex: number, roughness = 0.72) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness, flatShading: true });
      fadeMaterials.push(m);
      return m;
    };

    const concreteMat = mkGarageMat(0x94a3b8, 0.82);
    const stripeMat = mkGarageMat(0xfacc15, 0.45);
    const deckMat = new THREE.MeshStandardMaterial({ map: parkFloorTex, color: 0xdbeafe, roughness: 0.8 });
    fadeMaterials.push(deckMat);
    const rampMat = new THREE.MeshStandardMaterial({ map: rampChevronTex, color: 0xffffff, roughness: 0.74 });
    const coreMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, flatShading: true });
    const glassCoreMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.18, metalness: 0.35 });

    // Solid Central Elevator & Stairwell Core (runs 1F through 3F!)
    const coreW = 6.0;
    const coreD = 6.0;
    const coreMesh = new THREE.Mesh(new THREE.BoxGeometry(coreW, floorH * 2 + 4.2, coreD), coreMat);
    coreMesh.position.set(cx, floorH + 2.1, cz);
    coreMesh.castShadow = true;
    const coreGlass = new THREE.Mesh(new THREE.BoxGeometry(coreW + 0.18, floorH * 2 + 2.2, 2.6), glassCoreMat);
    coreGlass.position.set(cx, floorH + 1.4, cz);
    scene.add(coreMesh, coreGlass);
    addStaticBoxCollider(cx, floorH + 2.1, cz, coreW / 2, floorH + 2.1, coreD / 2);
    registerOccluder(coreMesh, coreMat, false);
    registerOccluder(coreGlass, glassCoreMat, false);

    // Structural Reinforced H-Columns (1F + 2F) placed cleanly outside ramp corridors & turning aisles!
    const pillarBaseMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.84, flatShading: true });
    const hazardMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5, flatShading: true });
    for (const [px, pz] of [
      [cx - 24.2, cz - 18], [cx - 24.2, cz], [cx - 24.2, cz + 18],
      [cx + 24.2, cz - 18], [cx + 24.2, cz], [cx + 24.2, cz + 18],
      [cx - 10.5, cz], [cx + 10.5, cz],
    ]) {
      const pMat = pillarBaseMat.clone();
      const pMesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, floorH * 2, 1.4), pMat);
      pMesh.position.set(px, floorH, pz);
      pMesh.castShadow = true;
      const bMat = hazardMat.clone();
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.7, 1.48), bMat);
      band.position.set(px, 1.1, pz);
      scene.add(pMesh, band);
      addStaticBoxCollider(px, floorH, pz, 0.75, floorH, 0.75);
      registerOccluder(pMesh, pMat, false);
      registerOccluder(band, bMat, false);
    }

    // Perimeter Concrete Retaining Walls on 1F (each wall gets an independent cloned material!)
    const addGarageWall = (wx: number, wy: number, wz: number, ww: number, wh: number, wd: number) => {
      const wMat = concreteMat.clone();
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), wMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      garageGroup.add(m);
      addStaticBoxCollider(wx, wy, wz, ww / 2, wh / 2, wd / 2);
      registerOccluder(m, wMat, false);
    };
    // North wall (closed), West wall (closed)
    addGarageWall(cx, 1.5, cz - d / 2, w, 3.0, 1.2);
    addGarageWall(cx - w / 2, 1.5, cz, 1.2, 3.0, d);
    // South wall segments leaving West Ramp Portal ([-74.6..-62.4]) & Main Portal ([-58..-44]) open!
    addGarageWall(cx - 23.8, 1.5, cz + d / 2, 2.4, 3.0, 1.2); // [-77..-74.6]
    addGarageWall(cx - 8.2, 1.5, cz + d / 2, 4.4, 3.0, 1.2);  // [-62.4..-58]
    addGarageWall(cx + 16.5, 1.5, cz + d / 2, 17.0, 3.0, 1.2); // [-44..-27]
    // East wall split around 14m wide exit gate
    addGarageWall(cx + w / 2, 1.5, cz - 13.5, 1.2, 3.0, 13);
    addGarageWall(cx + w / 2, 1.5, cz + 13.5, 1.2, 3.0, 13);

    // 2nd Floor Deck (spans x: cx-11..cx+25, z: -72..-32, plus NW Landing behind 1F->2F Ramp!)
    const deck2W = 36;
    const deck2X = cx + 7;
    const deck2Mat = deckMat.clone();
    const deck2 = new THREE.Mesh(new THREE.BoxGeometry(deck2W, 0.7, d), deck2Mat);
    deck2.position.set(deck2X, floorH - 0.35, cz);
    deck2.castShadow = true;
    deck2.receiveShadow = true;
    garageGroup.add(deck2);
    addStaticBoxCollider(deck2X, floorH - 0.85, cz, deck2W / 2, 0.85, d / 2, 0, false);
    registerOccluder(deck2, deck2Mat, true);
    ceilingBoxes.push({
      minX: deck2X - deck2W / 2,
      maxX: deck2X + deck2W / 2,
      minY: floorH - 0.85,
      maxY: floorH,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });

    // NW 2F Landing connecting West Ramp top (z = -62) cleanly to 2F North aisle
    const land2Mat = deckMat.clone();
    const land2 = new THREE.Mesh(new THREE.BoxGeometry(15, 0.7, 11), land2Mat);
    land2.position.set(cx - 17.5, floorH - 0.35, cz - 14.5);
    land2.receiveShadow = true;
    garageGroup.add(land2);
    addStaticBoxCollider(cx - 17.5, floorH - 0.85, cz - 14.5, 7.5, 0.85, 5.5, 0, false);
    registerOccluder(land2, land2Mat, true);
    ceilingBoxes.push({
      minX: cx - 25,
      maxX: cx - 10,
      minY: floorH - 0.85,
      maxY: floorH,
      minZ: cz - 20,
      maxZ: cz - 9,
    });

    // 3rd Floor Rooftop Deck (spans x: cx-25..cx+11, z: -72..-32, plus SE Landing behind 2F->3F Ramp!)
    const deck3W = 36;
    const deck3X = cx - 7;
    const deck3Mat = deckMat.clone();
    const deck3 = new THREE.Mesh(new THREE.BoxGeometry(deck3W, 0.7, d), deck3Mat);
    deck3.position.set(deck3X, floorH * 2 - 0.35, cz);
    deck3.castShadow = true;
    deck3.receiveShadow = true;
    garageGroup.add(deck3);
    addStaticBoxCollider(deck3X, floorH * 2 - 0.85, cz, deck3W / 2, 0.85, d / 2, 0, false);
    registerOccluder(deck3, deck3Mat, true);
    ceilingBoxes.push({
      minX: deck3X - deck3W / 2,
      maxX: deck3X + deck3W / 2,
      minY: floorH * 2 - 0.85,
      maxY: floorH * 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });

    // SE 3F Landing connecting East Ramp top (z = -42) cleanly to 3F Rooftop Deck
    const land3Mat = deckMat.clone();
    const land3 = new THREE.Mesh(new THREE.BoxGeometry(15, 0.7, 11), land3Mat);
    land3.position.set(cx + 17.5, floorH * 2 - 0.35, cz + 14.5);
    land3.receiveShadow = true;
    garageGroup.add(land3);
    addStaticBoxCollider(cx + 17.5, floorH * 2 - 0.85, cz + 14.5, 7.5, 0.85, 5.5, 0, false);
    registerOccluder(land3, land3Mat, true);
    ceilingBoxes.push({
      minX: cx + 10,
      maxX: cx + 25,
      minY: floorH * 2 - 0.85,
      maxY: floorH * 2,
      minZ: cz + 9,
      maxZ: cz + 20,
    });

    // Safety Parapets + Pit Edge Curbs on 2F & 3F so cars NEVER slip into ramp holes!
    addGarageWall(deck2X, floorH + 0.65, cz - d / 2 + 0.4, deck2W, 1.1, 0.8);
    addGarageWall(deck2X + deck2W / 2 - 0.4, floorH + 0.65, cz, 0.8, 1.1, d);
    addGarageWall(cx - 17.5, floorH + 0.65, cz - d / 2 + 0.4, 15, 1.1, 0.8);
    addGarageWall(cx - w / 2 + 0.4, floorH + 0.65, cz - 14.5, 0.8, 1.1, 11);
    // West Ramp pit sealing curbs on 2F (west side strip & inner east edge beside deck2)
    addGarageWall(cx - 23.8, floorH + 0.65, cz + 5.0, 2.4, 1.1, d - 10);
    addGarageWall(cx - 10.6, floorH + 0.65, cz + 5.0, 0.8, 1.1, d - 11);

    addGarageWall(deck3X, floorH * 2 + 0.65, cz - d / 2 + 0.4, deck3W, 1.1, 0.8);
    addGarageWall(deck3X - deck3W / 2 + 0.4, floorH * 2 + 0.65, cz, 0.8, 1.1, d);
    addGarageWall(deck3X, floorH * 2 + 0.65, cz + d / 2 - 0.4, deck3W, 1.1, 0.8);
    addGarageWall(cx + 17.5, floorH * 2 + 0.65, cz + d / 2 - 0.4, 15, 1.1, 0.8);
    addGarageWall(cx + w / 2 - 0.4, floorH * 2 + 0.65, cz + 14.5, 0.8, 1.1, 11);
    // East Ramp pit sealing curbs on 3F (east side strip, inner west edge beside deck3, and north pit edge)
    addGarageWall(cx + 23.8, floorH * 2 + 0.65, cz - 5.0, 2.4, 1.1, d - 10);
    addGarageWall(cx + 10.6, floorH * 2 + 0.65, cz - 5.0, 0.8, 1.1, d - 11);
    addGarageWall(cx + 16.5, floorH * 2 + 0.65, cz - 12.6, 13.0, 1.1, 0.8);

    // Yellow Facade Bands + PARK P1 Signboard + Overhead Clearance Bar
    const band2Mat = stripeMat.clone();
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, 0.4), band2Mat);
    band2.position.set(cx, floorH - 0.25, cz + d / 2 + 0.25);
    const band3Mat = stripeMat.clone();
    const band3 = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, 0.4), band3Mat);
    band3.position.set(cx, floorH * 2 - 0.25, cz + d / 2 + 0.25);
    garageGroup.add(band2, band3);
    registerOccluder(band2, band2Mat, false);
    registerOccluder(band3, band3Mat, false);

    const pSignTex = createSignTexture('PARK P1 · 3F', '#1e3a8a', '#ffffff', '#facc15', anisotropy);
    const pSignMat = new THREE.MeshStandardMaterial({ map: pSignTex, roughness: 0.38 });
    const pSign = new THREE.Mesh(new THREE.BoxGeometry(13, 2.6, 0.6), pSignMat);
    pSign.position.set(cx, floorH + 2.2, cz + d / 2 + 0.35);
    garageGroup.add(pSign);
    registerOccluder(pSign, pSignMat, false);

    const clearTex = createSignTexture('2F ▲ UP  MAX 3.0M', '#facc15', '#0f172a', '#0f172a', anisotropy);
    const clearSignMat = new THREE.MeshStandardMaterial({ map: clearTex, roughness: 0.45 });
    const clearSign = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.1, 0.35), clearSignMat);
    clearSign.position.set(cx - 16.5, 3.5, cz + d / 2 + 0.2);
    garageGroup.add(clearSign);
    registerOccluder(clearSign, clearSignMat, false);

    // Toll Booth Island neatly between the two South entries (x = cx - 8.2 = -60.2)
    const booth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 3.2), new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.5 }));
    booth.position.set(cx - 8.2, 1.4, cz + d / 2 + 1.8);
    scene.add(booth);
    addStaticBoxCollider(cx - 8.2, 1.4, cz + d / 2 + 1.8, 1.1, 1.3, 1.6);

    scene.add(garageGroup);

    // SOLID GROUNDED EASED RAMPS (widened to 12.2m & 14 smooth segments so edges seal cleanly!):
    // 1) West Ramp (1F -> 2F): x = cx - 16.5 (-68.5), drives North z: -34 (y=0.18) -> z: -62.5 (y=4.6)
    addSolidEasedRampZ({
      cx: cx - 16.5,
      z0: cz + 18,
      y0: 0.18,
      z1: cz - 10.5,
      y1: floorH,
      width: 12.2,
      segs: 14,
      mat: rampMat,
      sideDeckMat: concreteMat,
      thickness: 2.5,
    });

    // 2F South safety parapet (above 1F portal)
    addGarageWall(deck2X, floorH + 0.65, cz + d / 2 - 0.4, deck2W, 1.1, 0.8);

    // 2) East Ramp (2F -> 3F): x = cx + 16.5 (-35.5), drives South z: -64 (y=4.6) -> z: -41.5 (y=9.2) flush onto land3!
    addSolidEasedRampZ({
      cx: cx + 16.5,
      z0: cz - 12,
      y0: floorH,
      z1: cz + 10.5,
      y1: floorH * 2,
      width: 12.2,
      segs: 14,
      mat: rampMat,
      sideDeckMat: concreteMat,
      thickness: 2.5,
    });

    // Smashable Entry Barrier Arms + Parked Cars across 1F, 2F & 3F Rooftop!
    spawnProp('parkingBarrier', cx - 16.5, cz + d / 2 + 1.6, 0, 0.22);
    spawnProp('parkingBarrier', cx + 1.0, cz + d / 2 + 1.6, Math.PI, 0.22);

    spawnProp('parkedCar', cx + 8, cz - 12, 0, 0.22);
    spawnProp('parkedCar', cx + 15, cz - 12, 0, 0.22);
    spawnProp('parkedCar', cx + 2, cz - 12, Math.PI, floorH + 0.04);
    spawnProp('parkedCar', cx + 8, cz + 10, 0, floorH + 0.04);
    spawnProp('parkedCar', cx - 14, cz + 10, 0, floorH * 2 + 0.04);
    spawnProp('parkedCar', cx - 2, cz - 10, Math.PI, floorH * 2 + 0.04);
    spawnProp('barrel', cx - 18, cz - 10, 0, floorH * 2 + 0.04);

    occluders.push({
      id: 'parking_garage',
      name: '3층 타워 주차장',
      bounds: { minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: 0, maxY: floorH * 2 + 3.5, minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1 },
      interiorBounds: { minX: cx - w / 2, maxX: cx + w / 2, minY: -0.5, maxY: floorH * 2 - 0.8, minZ: cz - d / 2, maxZ: cz + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  }

  // ============================================================
  // 7. REAL-WORLD URBAN CENTRAL PARK ("센트럴 파크", SE (52, 52))
  //    Features: Stone Fence & Gates, Jogging Loop, Scenic Lake + Arch Bridge,
  //              Octagonal Pavilion (팔각정), Full Basketball Court + Hoops!
  // ============================================================
  {
    const cx = 52;
    const cz = 52;
    minimapRects.push({ x: cx, z: cz, w: 66, d: 64, label: 'CENTRAL PARK', kind: 'park' });

    const pathMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85, flatShading: true });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.86, flatShading: true });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.78, flatShading: true });

    // Paved Jogging & Walking Track Loop inside Park
    const addParkPath = (x: number, z: number, pw: number, pd: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.14, pd), pathMat);
      m.position.set(x, 0.08, z);
      m.receiveShadow = true;
      scene.add(m);
    };
    addParkPath(cx, cz - 24, 52, 4.2);
    addParkPath(cx, cz + 24, 52, 4.2);
    addParkPath(cx - 24, cz, 4.2, 52);
    addParkPath(cx + 24, cz, 4.2, 52);
    addParkPath(cx, cz, 56, 3.6);
    addParkPath(cx, cz, 3.6, 56);

    // Central Scenic Pond (West-Center of Park) + Stone Rim + Arched Wooden Footbridge
    const pondX = cx - 9;
    const pondZ = cz - 2;
    const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 11.0, 0.36, 18), stoneMat);
    pondRim.position.set(pondX, 0.14, pondZ);
    const pondWater = new THREE.Mesh(
      new THREE.CylinderGeometry(9.6, 9.6, 0.38, 18),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.14, metalness: 0.25 }),
    );
    pondWater.position.set(pondX, 0.08, pondZ);
    scene.add(pondRim, pondWater);
    // Driveable shallow basin floor collider under pond so wheels never sink into pond bed
    addStaticBoxCollider(pondX, 0.0, pondZ, 10.2, 0.18, 10.2, 0, false);

    // Arched Wooden Footbridge over the Pond!
    const bridgeWalk = new THREE.Mesh(new THREE.BoxGeometry(19, 0.45, 3.6), woodMat);
    bridgeWalk.position.set(pondX, 0.82, pondZ);
    bridgeWalk.castShadow = true;
    const bridgeRailN = new THREE.Mesh(new THREE.BoxGeometry(19, 0.75, 0.2), woodMat);
    bridgeRailN.position.set(pondX, 1.35, pondZ - 1.7);
    const bridgeRailS = bridgeRailN.clone();
    bridgeRailS.position.z = pondZ + 1.7;
    scene.add(bridgeWalk, bridgeRailN, bridgeRailS);
    addStaticBoxCollider(pondX, 0.54, pondZ, 9.5, 0.5, 1.8, 0, false);

    // Octagonal Pavilion Gazebo (팔각정) at NE Park Plaza
    const pavX = cx + 12;
    const pavZ = cz - 12;
    const pavBase = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.9, 0.55, 8), stoneMat);
    pavBase.position.set(pavX, 0.28, pavZ);
    scene.add(pavBase);
    for (let a = 0; a < 4; a++) {
      const ang = (a * Math.PI) / 2 + Math.PI / 4;
      const px = pavX + Math.cos(ang) * 3.4;
      const pz = pavZ + Math.sin(ang) * 3.4;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 3.8, 8), woodMat);
      col.position.set(px, 2.2, pz);
      col.castShadow = true;
      scene.add(col);
      addStaticBoxCollider(px, 2.2, pz, 0.32, 1.9, 0.32);
    }
    const pavRoof = new THREE.Mesh(
      new THREE.ConeGeometry(5.5, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.7, flatShading: true }),
    );
    pavRoof.position.set(pavX, 5.1, pavZ);
    pavRoof.castShadow = true;
    scene.add(pavRoof);

    // Full Outdoor Basketball Court (SE Corner of Park) + Smashable Hoops!
    const courtX = cx + 11;
    const courtZ = cz + 12;
    const courtTex = createCourtTexture(anisotropy);
    const court = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.16, 12),
      new THREE.MeshStandardMaterial({ map: courtTex, color: 0xffffff, roughness: 0.78 }),
    );
    court.position.set(courtX, 0.08, courtZ);
    court.receiveShadow = true;
    scene.add(court);
    addStaticBoxCollider(courtX, 0.0, courtZ, 10, 0.16, 6, 0, false);
    spawnProp('hoop', courtX - 9.2, courtZ, Math.PI / 2, 0.16);
    spawnProp('hoop', courtX + 9.2, courtZ, -Math.PI / 2, 0.16);

    // Park Entrance Stone Pillars & Monument Statue
    spawnProp('statue', cx + 12, cz - 12, 0, 0.55);
    for (const [fx, fz, rot] of [
      [cx - 24, cz - 28, 0], [cx - 12, cz - 28, 0], [cx + 12, cz - 28, 0], [cx + 24, cz - 28, 0],
      [cx - 24, cz + 28, 0], [cx - 12, cz + 28, 0], [cx + 12, cz + 28, 0], [cx + 24, cz + 28, 0],
      [cx - 28, cz - 20, Math.PI / 2], [cx - 28, cz + 20, Math.PI / 2],
      [cx + 28, cz - 20, Math.PI / 2], [cx + 28, cz + 20, Math.PI / 2],
    ] as [number, number, number][]) {
      spawnProp('fence', fx, fz, rot);
    }

    // Flowerbeds, Park Benches, Trash Bins & Destructible Park Trees
    for (const [fx, fz, rot] of [
      [cx - 16, cz - 21, 0], [cx + 16, cz - 21, 0],
      [cx - 16, cz + 21, 0], [cx + 16, cz + 21, 0],
    ] as [number, number, number][]) {
      spawnProp('flowerBed', fx, fz, rot);
      spawnProp('bench', fx, fz + (fz < cz ? 2.5 : -2.5), fz < cz ? 0 : Math.PI);
    }

    const parkTrees: [number, number, 'treePine' | 'treeRound'][] = [
      [cx - 22, cz - 18, 'treeRound'], [cx - 22, cz + 18, 'treePine'],
      [cx + 22, cz - 22, 'treePine'], [cx + 24, cz + 2, 'treeRound'],
      [cx - 14, cz + 16, 'treeRound'], [cx + 4, cz - 22, 'treeRound'],
      [cx - 4, cz + 22, 'treePine'], [cx + 22, cz + 22, 'treeRound'],
    ];
    for (const [tx, tz, k] of parkTrees) {
      spawnProp(k, tx, tz, Math.random() * Math.PI * 2);
    }
  }

  // ============================================================
  // 8. WEST HIGHWAY OVERPASS VIADUCT (x = -142, z: -50..50)
  //    Upgraded with smooth solid eased ramps!
  // ============================================================
  {
    const bx = -142;
    const baseG = groundHeightAt(bx, 0);
    const bh = baseG + 6.4;
    const deckMat = new THREE.MeshStandardMaterial({ map: asphaltTex, color: 0xe2e8f0, roughness: 0.78 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82, flatShading: true });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, flatShading: true });

    addSolidEasedRampZ({
      cx: bx,
      z0: -48,
      y0: terrainTriangleY(bx, -48) + 0.03,
      z1: -13.6,
      y1: bh,
      width: 12,
      segs: 12,
      mat: deckMat,
      sideDeckMat: concreteMat,
      thickness: 2.5,
    });
    addSolidEasedRampZ({
      cx: bx,
      z0: 13.6,
      y0: bh,
      z1: 48,
      y1: terrainTriangleY(bx, 48) + 0.03,
      width: 12,
      segs: 12,
      mat: deckMat,
      sideDeckMat: concreteMat,
      thickness: 2.5,
    });

    const span = new THREE.Mesh(new THREE.BoxGeometry(12, 1.0, 28), deckMat);
    span.position.set(bx, bh - 0.5, 0);
    span.castShadow = true;
    span.receiveShadow = true;
    scene.add(span);
    addStaticBoxCollider(bx, bh - 1.2, 0, 6, 1.2, 14, 0, false);
    ceilingBoxes.push({
      minX: bx - 6,
      maxX: bx + 6,
      minY: bh - 1.0,
      maxY: bh,
      minZ: -14,
      maxZ: 14,
    });

    for (const gx of [-5.7, 5.7]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 28), railMat);
      rail.position.set(bx + gx, bh + 0.5, 0);
      scene.add(rail);
      addStaticBoxCollider(bx + gx, bh + 0.5, 0, 0.35, 0.6, 14);
    }
  }

  // ============================================================
  // 9. HIGH-DENSITY ARCHITECTURAL CITY BUILDINGS (Window Facades + Solid Colliders!)
  // ============================================================
  const addCityBuilding = (opts: {
    id: string;
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    bodyColor: number;
    accentColor: number;
    hasAwning?: boolean;
    hasHelipad?: boolean;
    hasSpire?: boolean;
  }) => {
    const { id, x, z, w, d, h, bodyColor, accentColor, hasAwning, hasHelipad, hasSpire } = opts;
    const baseY = groundHeightAt(x, z);
    minimapRects.push({ x, z, w, d, kind: 'building' });

    const group = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkMat = (col: number, r = 0.65, m = 0.1) => {
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: r, metalness: m, flatShading: true });
      fadeMaterials.push(mat);
      return mat;
    };

    const hexStr = `#${bodyColor.toString(16).padStart(6, '0')}`;
    const facadeTex = createBuildingFacadeTexture(
      hexStr,
      '#38bdf8',
      anisotropy,
      Math.max(1, Math.round(w / 7)),
      Math.max(2, Math.round(h / 7)),
    );
    const mainMat = new THREE.MeshStandardMaterial({
      map: facadeTex,
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.14,
    });
    fadeMaterials.push(mainMat);

    const accMat = mkMat(accentColor, 0.4, 0.25);
    const trimMat = mkMat(0x1e293b, 0.5, 0.5);
    const lobbyGlassMat = mkMat(0xbae6fd, 0.12, 0.35);

    const embed = 4.0;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w, h + embed, d), mainMat);
    hull.position.set(x, baseY + (h - embed) / 2, z);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);
    registerOccluder(hull, mainMat, false);

    // Ground-floor architectural lobby podium & entrance glass bay
    const lobbyBandMat = trimMat.clone();
    const lobbyBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 3.2, d + 0.24), lobbyBandMat);
    lobbyBand.position.set(x, baseY + 1.6, z);
    const lobbyDoor = new THREE.Mesh(new THREE.BoxGeometry(w * 0.44, 2.5, d + 0.32), lobbyGlassMat);
    lobbyDoor.position.set(x, baseY + 1.35, z);
    group.add(lobbyBand, lobbyDoor);
    registerOccluder(lobbyBand, lobbyBandMat, false);
    registerOccluder(lobbyDoor, lobbyGlassMat, false);

    // Corner Pilasters
    const pilasterGeo = new THREE.BoxGeometry(1.1, h + 0.5, 1.1);
    for (const [ox, oz] of [
      [-w / 2 + 0.35, -d / 2 + 0.35],
      [w / 2 - 0.35, -d / 2 + 0.35],
      [-w / 2 + 0.35, d / 2 - 0.35],
      [w / 2 - 0.35, d / 2 - 0.35],
    ]) {
      const pilMat = accMat.clone();
      const pil = new THREE.Mesh(pilasterGeo, pilMat);
      pil.position.set(x + ox, baseY + h / 2, z + oz);
      group.add(pil);
      registerOccluder(pil, pilMat, false);
    }

    // Stepped Rooftop Crown & Penthouse Mechanical Room
    const crownMat = accMat.clone();
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 1.6, d * 0.86), crownMat);
    crown.position.set(x, baseY + h + 0.8, z);
    crown.castShadow = true;
    group.add(crown);
    registerOccluder(crown, crownMat, false);

    const acUnit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 1.2, d * 0.28), mkMat(0x94a3b8, 0.48, 0.45));
    acUnit.position.set(x + w * 0.18, baseY + h + 2.1, z - d * 0.14);
    group.add(acUnit);

    if (hasHelipad) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.28, w * 0.28, 0.18, 12), trimMat);
      pad.position.set(x - w * 0.1, baseY + h + 1.65, z + d * 0.1);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.22, 0.45), mkMat(0xfacc15, 0.4));
      hBar.position.set(x - w * 0.1, baseY + h + 1.68, z + d * 0.1);
      group.add(pad, hBar);
    }

    if (hasSpire || h >= 22) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 5.5, 6), trimMat);
      mast.position.set(x, baseY + h + 4.3, z);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 }),
      );
      beacon.position.set(x, baseY + h + 7.2, z);
      group.add(mast, beacon);
    }

    if (hasAwning) {
      const awningMat = accMat.clone();
      const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.38, 2.2), awningMat);
      awning.position.set(x, baseY + 3.4, z + d / 2 + 1.0);
      awning.rotation.x = 0.24;
      group.add(awning);
      registerOccluder(awning, awningMat, false);
    }

    scene.add(group);
    // Solid physics + deterministic AABB collider covering full height + embedded slope skirt!
    addStaticBoxCollider(x, baseY + (h - embed) / 2, z, w / 2, (h + embed) / 2 + 0.5, d / 2);

    occluders.push({
      id,
      name: id,
      bounds: { minX: x - w / 2, maxX: x + w / 2, minY: baseY - 2, maxY: baseY + h + 2.5, minZ: z - d / 2, maxZ: z + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  };

  const cityBuildings: Parameters<typeof addCityBuilding>[0][] = [
    // Downtown Perimeter Towers & Corner Shops (around sidewalks without blocking 18m avenues!)
    { id: 'shop_nw1', x: -82, z: -23, w: 8, d: 10, h: 14, bodyColor: 0xfca5a5, accentColor: 0xb91c1c, hasAwning: true },
    { id: 'tower_nw2', x: -21, z: -76, w: 11, d: 11, h: 22, bodyColor: 0xf3e8ff, accentColor: 0x7c3aed, hasHelipad: true },
    { id: 'tower_ne1', x: 78, z: -72, w: 12, d: 12, h: 25, bodyColor: 0xbae6fd, accentColor: 0x0284c7, hasHelipad: true },
    { id: 'shop_ne2', x: 78, z: -24, w: 12, d: 11, h: 13, bodyColor: 0xfde047, accentColor: 0xca8a04, hasAwning: true },
    { id: 'kiosk_ne3', x: 21, z: -76, w: 11, d: 11, h: 18, bodyColor: 0xd1fae5, accentColor: 0x059669 },

    // Mid-North Metro Skyline (z = -124.. -160 on Uptown Foothills!)
    { id: 'tower_n1', x: -64, z: -124, w: 18, d: 16, h: 28, bodyColor: 0xe2e8f0, accentColor: 0x3b82f6, hasHelipad: true },
    { id: 'tower_n2', x: -28, z: -124, w: 16, d: 15, h: 22, bodyColor: 0xfde68a, accentColor: 0xf97316, hasAwning: true },
    { id: 'tower_n3', x: 28, z: -124, w: 17, d: 15, h: 30, bodyColor: 0xcbd5e1, accentColor: 0x0ea5e9, hasHelipad: true },
    { id: 'tower_n4', x: 64, z: -124, w: 18, d: 16, h: 24, bodyColor: 0xfecdd3, accentColor: 0xe11d48, hasAwning: true },
    { id: 'tower_n5', x: -64, z: -162, w: 16, d: 14, h: 20, bodyColor: 0xdbeafe, accentColor: 0x2563eb },
    { id: 'tower_n6', x: 64, z: -162, w: 16, d: 14, h: 21, bodyColor: 0xfef3c7, accentColor: 0xd97706, hasAwning: true },

    // Uptown Hilltop Ridge Houses & Observatory (z = -225, high elevation!)
    { id: 'hill_h1', x: -66, z: -225, w: 14, d: 12, h: 11, bodyColor: 0xfed7aa, accentColor: 0xea580c, hasAwning: true },
    { id: 'hill_h2', x: -26, z: -225, w: 13, d: 12, h: 12, bodyColor: 0xe0f2fe, accentColor: 0x0284c7 },
    { id: 'hill_h3', x: 26, z: -225, w: 14, d: 12, h: 13, bodyColor: 0xfce7f3, accentColor: 0xdb2777, hasAwning: true },
    { id: 'hill_h4', x: 66, z: -225, w: 14, d: 12, h: 11, bodyColor: 0xdcfce7, accentColor: 0x16a34a },

    // East Metro Towers & Botanical Villas
    { id: 'tower_e1', x: 124, z: -56, w: 16, d: 18, h: 26, bodyColor: 0xf1f5f9, accentColor: 0x6366f1, hasHelipad: true },
    { id: 'tower_e2', x: 124, z: -22, w: 15, d: 14, h: 18, bodyColor: 0xfed7aa, accentColor: 0xea580c, hasAwning: true },
    { id: 'tower_e3', x: 162, z: -48, w: 15, d: 14, h: 15, bodyColor: 0xe0f2fe, accentColor: 0x0284c7 },
    { id: 'villa_e4', x: 224, z: -28, w: 14, d: 14, h: 12, bodyColor: 0xfef08a, accentColor: 0xca8a04, hasAwning: true },
    { id: 'villa_e5', x: 224, z: 32, w: 14, d: 14, h: 11, bodyColor: 0xd1fae5, accentColor: 0x059669 },

    // West Highland Industrial / Commercial
    { id: 'tower_w1', x: -124, z: -58, w: 16, d: 16, h: 24, bodyColor: 0xe2e8f0, accentColor: 0x10b981 },
    { id: 'tower_w2', x: -164, z: -58, w: 15, d: 14, h: 17, bodyColor: 0xfca5a5, accentColor: 0xdc2626, hasAwning: true },
    { id: 'house_w3', x: -224, z: -28, w: 14, d: 14, h: 12, bodyColor: 0xfca5a5, accentColor: 0xdc2626, hasAwning: true },
    { id: 'house_w4', x: -224, z: 28, w: 14, d: 14, h: 12, bodyColor: 0xbae6fd, accentColor: 0x2563eb },

    // Harbor Island Warehouse & Coastal Lighthouse!
    { id: 'port_wh1', x: -64, z: 282, w: 24, d: 16, h: 10, bodyColor: 0x94a3b8, accentColor: 0x0284c7 },
    { id: 'lighthouse', x: 76, z: 286, w: 9, d: 9, h: 24, bodyColor: 0xf8fafc, accentColor: 0xef4444, hasHelipad: true },
  ];

  for (const b of cityBuildings) {
    addCityBuilding(b);
  }

  // ============================================================
  // 10. STUNT YARD, SOLID WEDGE JUMP RAMPS & BRUNO-SIMON TOYS
  // ============================================================
  {
    const stuntRampTex = createRampChevronTexture(anisotropy);
    const rampTopMat = new THREE.MeshStandardMaterial({ map: stuntRampTex, color: 0xffd166, roughness: 0.62 });
    const rampSideMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.68, flatShading: true });

    // Solid ground-anchored wedge jump ramp (10 thick overlapping segments + solid under-block, impossible to clip under!)
    const addJumpRamp = (rx: number, rz: number, rotY: number) => {
      const rw = 8.4;
      const rd = 12.0;
      const peakH = 2.65;
      const gY = terrainTriangleY(rx, rz);
      const segs = 10;
      const dz = rd / segs;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);

      const group = new THREE.Group();
      group.position.set(rx, gY, rz);
      group.rotation.y = rotY;

      for (let i = 0; i < segs; i++) {
        const za = -rd * 0.5 + i * dz;
        const zb = za + dz;
        const zm = (za + zb) * 0.5;
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const ya = (t0 * t0 * 0.6 + t0 * 0.4) * peakH;
        const yb = (t1 * t1 * 0.6 + t1 * 0.4) * peakH;
        const ym = (ya + yb) * 0.5;
        const dy = yb - ya;
        const segLen = Math.hypot(dz, dy) + 0.16;
        const rxSlope = -Math.atan2(dy, dz);
        const slabH = Math.max(0.9, ym + 0.5);
        const hh = slabH * 0.5;

        const deck = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.14, segLen), rampTopMat);
        deck.position.set(0, ym - 0.04, zm);
        deck.rotation.x = rxSlope;
        deck.castShadow = true;
        deck.receiveShadow = true;
        group.add(deck);

        const skirt = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.1, Math.max(0.25, ym + 0.1), dz + 0.04), rampSideMat);
        skirt.position.set(0, Math.max(0.12, ym * 0.5 - 0.04), zm);
        skirt.castShadow = true;
        skirt.receiveShadow = true;
        group.add(skirt);

        // World-space thick physics slab flush with ramp top surface
        const bodyY = gY + ym - hh * Math.cos(rxSlope);
        const localZ = zm - hh * Math.sin(rxSlope);
        const worldX = rx + localZ * sinY;
        const worldZ = rz + localZ * cosY;

        const body = new CANNON.Body({
          mass: 0,
          material: groundMat,
          shape: new CANNON.Box(new CANNON.Vec3(rw * 0.5, hh, segLen * 0.5)),
        });
        body.position.set(worldX, bodyY, worldZ);
        body.quaternion.setFromEuler(rxSlope, rotY, 0, 'YXZ');
        body.updateAABB();
        world.addBody(body);
      }

      // Solid back vertical wall at high end so hitting it from behind behaves as a real solid ramp wall
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(rw, peakH, 0.8), rampSideMat);
      backWall.position.set(0, peakH * 0.5, rd * 0.5 - 0.4);
      backWall.castShadow = true;
      group.add(backWall);

      const backZ = rd * 0.5 - 0.5;
      const backBody = new CANNON.Body({
        mass: 0,
        material: groundMat,
        shape: new CANNON.Box(new CANNON.Vec3(rw * 0.5, peakH * 0.5, 0.5)),
      });
      backBody.position.set(rx + backZ * sinY, gY + peakH * 0.5, rz + backZ * cosY);
      backBody.quaternion.setFromEuler(0, rotY, 0);
      backBody.updateAABB();
      world.addBody(backBody);

      scene.add(group);
    };

    addJumpRamp(-42, 42, 0);
    addJumpRamp(-66, 56, Math.PI / 2);
    addJumpRamp(0, -155, 0);
    addJumpRamp(-165, 42, Math.PI / 2);
    addJumpRamp(162, 42, -Math.PI / 2);

    // Large Collapsible Structures & Colorful Bruno-Simon Block Walls
    spawnProp('gasCanopy', -32, 32, 0);
    spawnProp('gasCanopy', 36, 266, 0); // Harbor Island fuel depot!
    spawnProp('billboard', -24, -84, 0);
    spawnProp('billboard', 24, -84, 0);
    spawnProp('billboard', -84, -28, Math.PI / 2);
    spawnProp('billboard', 120, 84, 0);
    spawnProp('waterTower', -64, 30, 0);
    spawnProp('waterTower', 148, -74, 0);
    spawnProp('brickWall', -46, 56, 0);
    spawnProp('brickWall', -56, 60, 0);
    spawnProp('brickWall', -34, 48, 0.35);
    spawnProp('brickWall', -164, -22, Math.PI / 2);
    spawnProp('containerStack', -54, 272, Math.PI / 2); // Harbor Island containers!
    spawnProp('containerStack', -40, 272, Math.PI / 2);
    spawnProp('containerStack', -26, 272, Math.PI / 2);
    spawnProp('containerStack', 56, 272, Math.PI / 2);
    spawnProp('statue', 0, -195, 0); // Uptown Hilltop Lookout Monument!

    for (let i = 0; i < 4; i++) {
      spawnProp('crate', -54 + i * 1.6, 26, 0.1 * i);
      spawnProp('crate', -54 + i * 1.6, 28, -0.1 * i);
    }
    for (const [bx, bz] of [
      [-32, 48], [-30, 48], [-58, 42], [-58, 44], [-44, 68], [-42, 68],
      [-165, 24], [-165, 26], [32, 274], [34, 274],
    ]) {
      spawnProp('barrel', bx, bz);
    }
    for (let i = 0; i < 6; i++) {
      spawnProp('cone', -24 - i * 4, 20);
      spawnProp('cone', -24 - i * 4, 23.5);
    }

    // Bruno-Simon-inspired Giant Bowling Alley in SW Stunt Yard (x = -42, z = 60..76)!
    const laneMat = new THREE.MeshStandardMaterial({ color: 0xe38f34, roughness: 0.35, metalness: 0.08 });
    const laneDeck = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.16, 22), laneMat);
    laneDeck.position.set(-42, 0.08, 67);
    laneDeck.receiveShadow = true;
    scene.add(laneDeck);
    addStaticBoxCollider(-42, 0.0, 67, 4.6, 0.16, 11, 0, false);

    for (let row = 0; row < 4; row++) {
      const pz = 68.5 + row * 1.65;
      for (let col = 0; col <= row; col++) {
        const px = -42 + (col - row * 0.5) * 1.45;
        spawnProp('bowlingPin', px, pz, 0, 0.16);
      }
    }
    spawnProp('bowlingBall', -42, 59.5, 0, 0.16);
    spawnProp('bowlingBall', -39.5, 61.5, 0, 0.16);
  }

  // ============================================================
  // 10B. GLOWING GLSL BOOST PADS, ZONE ENTRY RINGS & LIGHTHOUSE BEAM
  // ============================================================
  const boostPadMat = createBoostPadMaterial(shaderUniforms);
  const addBoostPad = (x: number, z: number, rotY: number, halfW = 2.6, halfD = 4.2) => {
    const gy = terrainTriangleY(x, z);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), boostPadMat);
    pad.rotation.order = 'YXZ';
    pad.rotation.y = rotY;
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, gy + 0.055, z);
    pad.renderOrder = 2;
    scene.add(pad);
    boostPads.push({
      x,
      y: gy + 0.055,
      z,
      halfW,
      halfD,
      dirX: -Math.sin(rotY),
      dirZ: -Math.cos(rotY),
      cooldown: 0,
    });
  };
  addBoostPad(0, -42, 0);          // Central Blvd Northbound turbo launch
  addBoostPad(0, 94, Math.PI);     // Grand Harbor Bridge Southbound approach launch
  addBoostPad(-42, 24, Math.PI);   // Stunt Yard Southbound launch toward Jump Ramp & Bowling Alley

  const addZoneRing = (x: number, z: number, radius: number, colorHex: number) => {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      createZoneRingMaterial(colorHex, shaderUniforms),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, terrainTriangleY(x, z) + 0.055, z);
    ring.renderOrder = 2;
    scene.add(ring);
  };
  addZoneRing(-68.5, -24, 5.2, 0xfacc15); // PARK P1 West Ramp entry
  addZoneRing(52, -26, 5.6, 0xf43f5e);    // SMASH MART South entry
  addZoneRing(-42, 58, 5.2, 0x38bdf8);    // Bowling Alley approach

  // Volumetric Rotating Searchlight Beam atop Harbor Island Lighthouse (76, 286)
  const lighthouseBeam = new THREE.Group();
  lighthouseBeam.position.set(76, groundHeightAt(76, 286) + 25.5, 286);
  const beamMat = createLighthouseBeamMaterial();
  const beamGeo = new THREE.ConeGeometry(7.2, 46, 16, 1, true);
  beamGeo.translate(0, -23, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamA = new THREE.Mesh(beamGeo, beamMat);
  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  lighthouseBeam.add(beamA, beamB);
  scene.add(lighthouseBeam);

  // ============================================================
  // 11. SIDEWALK FURNITURE, BUS STOPS, BOLLARDS & DESTRUCTIBLE TREES
  // ============================================================
  const streetProps: [PropKind, number, number, number][] = [
    // Bus Stops along Central Boulevards (sitting on Sidewalks!)
    ['busStop', 32, -12.2, 0],
    ['busStop', -32, 12.2, Math.PI],
    ['busStop', 12.2, 34, -Math.PI / 2],
    ['busStop', -12.2, -34, Math.PI / 2],

    // Sidewalk Safety Bollards at corners
    ['bollard', 13, 13, 0], ['bollard', 15.5, 13, 0],
    ['bollard', -13, 13, 0], ['bollard', -15.5, 13, 0],
    ['bollard', 13, -13, 0], ['bollard', 15.5, -13, 0],
    ['bollard', -13, -13, 0], ['bollard', -15.5, -13, 0],

    // Hydrants
    ['hydrant', 11.2, 18, 0], ['hydrant', -11.2, 18, 0],
    ['hydrant', 11.2, -18, 0], ['hydrant', -11.2, -18, 0],
    ['hydrant', -11.2, -74, 0], ['hydrant', 11.2, -74, 0],
    ['hydrant', 74, 11.2, 0], ['hydrant', -74, 11.2, 0],

    // Glowing Streetlamps along all avenues & hill roads
    ['lamp', 11.5, -36, Math.PI], ['lamp', 11.5, -66, Math.PI],
    ['lamp', -11.5, -36, 0], ['lamp', -11.5, -66, 0],
    ['lamp', 11.5, 36, Math.PI], ['lamp', 11.5, 66, Math.PI],
    ['lamp', -11.5, 36, 0], ['lamp', -11.5, 66, 0],
    ['lamp', -42, 11.5, -Math.PI / 2], ['lamp', 42, 11.5, -Math.PI / 2],
    ['lamp', -42, -11.5, Math.PI / 2], ['lamp', 42, -11.5, Math.PI / 2],
    ['lamp', 11.5, -130, Math.PI], ['lamp', -11.5, -130, 0],
    ['lamp', 11.5, -170, Math.PI], ['lamp', -11.5, -170, 0],

    // Sidewalk Trees along Boulevards & Outer Hills (ALL DESTRUCTIBLE!)
    ['treeRound', 24, 11.5, 0], ['treeRound', 64, 11.5, 0],
    ['treeRound', -24, 11.5, 0], ['treeRound', -64, 11.5, 0],
    ['treeRound', 24, -11.5, 0], ['treeRound', 64, -11.5, 0],
    ['treeRound', -24, -11.5, 0], ['treeRound', -64, -11.5, 0],
    ['treePalm', -36, 108, 0], ['treePalm', 36, 108, 0],
    ['treePalm', -78, 108, 0], ['treePalm', 78, 108, 0],
    ['treePalm', -132, 106, 0], ['treePalm', 132, 106, 0],
    ['treePine', -44, -148, 0], ['treePine', 44, -148, 0],
    ['treePine', -84, -155, 0], ['treePine', 84, -155, 0],
    ['treeRound', -164, -36, 0], ['treePine', -164, 62, 0],
    ['treePine', -220, -64, 0], ['treePine', -220, 64, 0],
    ['treeRound', 152, 22, 0], ['treePine', 152, 64, 0],
    ['treeRound', 216, -54, 0], ['treePine', 216, 62, 0],

    // Café Terraces, Mailboxes, Trash Cans & Signs
    ['cafeTable', 52, -26, 0], ['cafeTable', 56, -26, 0.2],
    ['cafeTable', 70, -12, 0.3], ['cafeTable', -70, -12, 0],
    ['cafeTable', -22, 108, 0], ['cafeTable', 22, 108, 0],
    ['mailbox', 18, -12.5, 0], ['mailbox', -18, -12.5, 0], ['mailbox', 18, 12.5, 0],
    ['trashCan', 20, -12.5, 0], ['trashCan', -20, -12.5, 0], ['trashCan', 42, 12.5, 0],
    ['sign', -12.5, 24, 0], ['sign', 12.5, -24, Math.PI],
    ['sign', 11.5, -112, 0], ['sign', -112, 11.5, Math.PI / 2],

    // Harbor Boardwalk & Port Props
    ['crate', -42, 113, 0.2], ['barrel', -39, 113, 0],
    ['crate', 42, 113, -0.2], ['barrel', 45, 113, 0],
    ['parkedCar', 38, -15, Math.PI / 2],
    ['parkedCar', -38, -15, Math.PI / 2],
    ['parkedCar', 72, 82, Math.PI / 2],
    ['parkedCar', -72, -82, Math.PI / 2],
    ['parkedCar', 24, -196, Math.PI / 2],
  ];

  for (const [kind, px, pz, rot] of streetProps) {
    spawnProp(kind, px, pz, rot);
  }

  // ============================================================
  // 12. LIVING ACTORS (Pedestrians, Dogs & Park Ducks)
  // ============================================================
  const spawnActor = (kind: 'pedestrian' | 'dog' | 'duck', hx: number, hz: number, homeRadius: number) => {
    const { group, leftLimb, rightLimb, tail } = createLivingActorVisual(kind, shadowTex);
    const x = hx + (Math.random() - 0.5) * 4;
    const z = hz + (Math.random() - 0.5) * 4;
    const y = groundHeightAt(x, z);
    group.position.set(x, y, z);
    scene.add(group);

    actors.push({
      id: nextActorId++,
      kind,
      mesh: group,
      leftLimb,
      rightLimb,
      tail,
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      heading: Math.random() * Math.PI * 2,
      walkPhase: Math.random() * 10,
      wanderTimer: Math.random() * 3,
      wanderAngle: Math.random() * Math.PI * 2,
      panicTimer: 0,
      knockedTimer: 0,
      rotVelX: 0, rotVelZ: 0,
      homeX: hx,
      homeZ: hz,
      homeRadius,
      points: kind === 'pedestrian' ? 85 : 110,
    });
  };

  for (const [hx, hz, hr] of [
    [22, -12, 8], [38, -12, 8], [-22, -12, 8], [-38, -12, 8],
    [52, -42, 9], [46, -58, 8], [58, -58, 8],
    [-16, 12, 6], [16, 12, 6], [42, 42, 10], [64, 62, 10],
    [-22, 112, 10], [22, 112, 10], [0, -192, 10],
    [-180, -18, 9], [180, 18, 9], [0, 260, 12],
  ] as [number, number, number][]) {
    spawnActor('pedestrian', hx, hz, hr);
  }

  for (const [dx, dz] of [
    [38, 48], [62, 42], [28, 34], [-22, -22], [24, 112], [154, 28],
  ]) {
    spawnActor('dog', dx, dz, 10);
  }

  for (const [ux, uz] of [
    [40, 50], [46, 52], [43, 46], [43, 55], [34, 112],
  ]) {
    spawnActor('duck', ux, uz, 5);
  }

  // ============================================================
  // 13. COLLECTIBLE PICKUPS (Nitro Cells & Bonus Coins)
  // ============================================================
  const spawnPickup = (kind: PickupKind, x: number, z: number, extraY = 1.0) => {
    const yBase = groundHeightAt(x, z) + extraY;
    const g = new THREE.Group();
    if (kind === 'nitro') {
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 1.25, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.75, roughness: 0.25, flatShading: true }),
      );
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.36, 10), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
      cap.position.y = 0.76;
      g.add(tank, cap);
    } else {
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 0.75, 0.22, 12),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.5, metalness: 0.75, roughness: 0.2, flatShading: true }),
      );
      coin.rotation.x = Math.PI / 2;
      g.add(coin);
    }

    g.position.set(x, yBase, z);
    scene.add(g);
    pickups.push({
      id: nextPickupId++,
      kind,
      mesh: g,
      x, y: yBase, z,
      active: true,
      respawnTimer: 0,
      phase: Math.random() * Math.PI * 2,
    });
  };

  spawnPickup('nitro', -44, 0);
  spawnPickup('nitro', 44, 0);
  spawnPickup('nitro', -44, 54);
  spawnPickup('nitro', 0, 95);
  spawnPickup('nitro', 0, -145);
  spawnPickup('nitro', -142, 0, 7.4); // Overpass!
  spawnPickup('nitro', 0, 174, 14.2); // Grand Harbor Bridge Center Span!

  for (const [cx, cz] of [
    [0, -28], [0, 28], [-58, 0], [58, 0],
    [52, -36], [-44, -36], [-42, 30], [52, 30],
    [-95, 95], [95, 95], [0, -195], [-195, 0], [195, 0], [0, 252],
  ]) {
    spawnPickup('coin', cx, cz);
  }

  // ============================================================
  // 14. LOW-POLY SKY CLOUDS, INTERSECTION SIGNALS & HORIZON MOUNTAINS
  // ============================================================
  const cloudsGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  for (let i = 0; i < 16; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 6.5 + ((i * 3 + p * 5) % 5);
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), cloudMat);
      puff.position.set((p - 1) * 7.5, (p % 2) * 2.2, (p % 3) * 2.5);
      puff.scale.y = 0.58;
      cg.add(puff);
    }
    const ang = (i / 16) * Math.PI * 2;
    const rad = 160 + (i % 4) * 55;
    cg.position.set(Math.cos(ang) * rad, 84 + (i % 3) * 12, Math.sin(ang) * rad);
    cloudsGroup.add(cg);
  }
  scene.add(cloudsGroup);

  // Distant Rolling Horizon Hills framing North/West/East Horizon
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x8fb8a8, roughness: 0.94, flatShading: false });
  for (let i = 0; i < 16; i++) {
    const ang = -Math.PI + (i / 15) * Math.PI * 1.15 - 0.1;
    const mx = Math.cos(ang) * 425;
    const mz = Math.sin(ang) * 425 - 30;
    const r = 82 + (i % 3) * 24;
    const peak = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.55), mtnMat);
    peak.scale.set(1.25, 0.36 + (i % 4) * 0.08, 1.0);
    peak.position.set(mx, -6, mz);
    scene.add(peak);
  }

  // Cantilever Traffic Signal Gantries at Central Intersection Corners
  const signalPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6 });
  const sigRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.5 });
  const sigGreen = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.5 });
  for (const [sx, sz, ry] of [
    [-11.8, -11.8, 0],
    [11.8, 11.8, Math.PI],
  ] as [number, number, number][]) {
    const sg = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 6.2, 8), signalPoleMat);
    pole.position.y = 3.1;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.22, 0.22), signalPoleMat);
    arm.position.set(2.6, 5.9, 0);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 0.35), signalPoleMat);
    box.position.set(3.8, 5.7, 0);
    const l1 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), sx < 0 ? sigGreen : sigRed);
    l1.position.set(3.4, 5.7, 0.2);
    const l2 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), sx < 0 ? sigRed : sigGreen);
    l2.position.set(4.2, 5.7, -0.2);
    sg.add(pole, arm, box, l1, l2);
    sg.position.set(sx, 0, sz);
    sg.rotation.y = ry;
    scene.add(sg);
    addStaticBoxCollider(sx, 3.1, sz, 0.35, 3.1, 0.35);
  }

  const trafficWaypoints: [number, number][] = [
    [-95, -95],
    [0, -95],
    [95, -95],
    [95, 0],
    [95, 95],
    [0, 95],
    [-95, 95],
    [-95, 0],
  ];

  return {
    occluders,
    occludableMeshes,
    ceilingBoxes,
    boostPads,
    solidColliders,
    props,
    actors,
    pickups,
    minimapRects,
    trafficWaypoints,
    waterMesh,
    skyDome,
    shaderUniforms,
    cargoShip,
    cloudsGroup,
    lighthouseBeam,
  };
}
