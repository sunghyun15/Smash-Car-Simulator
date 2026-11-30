import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { bridgeDeckHeightAt, COLLISION_GROUPS, groundHeightAt } from './rules';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createCourtTexture,
  createMallTileTexture,
  createParkingFloorTexture,
  createRampChevronTexture,
  createSidewalkTexture,
  createSignTexture,
  type ArchitecturalStyle,
} from './textures';
import { createLivingActorVisual, createPropVisual } from './models';
import {
  applyBrunoSimonLighting,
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
  trafficLoops: [number, number][][];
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
  // 1. EXPANDED 1,760m x 1,760m CONTINUOUS SCULPTED TERRAIN & ALPINE RIM
  // ============================================================
  const terrainSize = 1760;
  const gridStep = 8;
  const gridN = terrainSize / gridStep; // 220 -> 221x221 samples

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
  const groundBody = new CANNON.Body({
    mass: 0,
    material: groundMat,
    collisionFilterGroup: COLLISION_GROUPS.GROUND,
    collisionFilterMask: -1,
  });
  groundBody.addShape(hfShape);
  groundBody.position.set(-terrainSize / 2, 0, terrainSize / 2);
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  groundBody.updateAABB();
  world.addBody(groundBody);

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

    const inCentralPark = x >= 20 && x <= 106 && z >= 20 && z <= 102;
    const inEastPark = x >= 150 && x <= 290 && z >= 24 && z <= 96;
    if (y > 24) {
      cTmp.setHex(0x8c705d);
    } else if (z > 122 && z < 268) {
      cTmp.setHex(0xf2d399);
    } else if (z >= 268) {
      cTmp.setHex(y > 2.2 ? 0x62be58 : 0xe5d3be);
    } else if (inCentralPark || inEastPark) {
      cTmp.setHex(((Math.floor(x / 12) + Math.floor(z / 12)) & 1) === 0 ? 0x62be58 : 0x55af4c);
    } else if (y > 8.5) {
      cTmp.setHex(0x9ab86a);
    } else if (y > 1.2) {
      cTmp.setHex(0xdcb47e);
    } else if (Math.abs(x) < 280 && Math.abs(z) < 250) {
      cTmp.setHex(((Math.floor(x / 12) + Math.floor(z / 12)) & 1) === 0 ? 0xf0aa78 : 0xe99f6d);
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
  applyStylizedTerrainShader(terrainMat, shaderUniforms);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // ============================================================
  // 2. OCEAN CHANNEL, COASTAL BOARDWALK & HARBOR ISLAND
  // ============================================================
  const waterGeo = new THREE.PlaneGeometry(1760, 340, 72, 24);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.14,
    metalness: 0.28,
    flatShading: false,
  });
  applyStylizedWaterShader(waterMat, shaderUniforms);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, -1.4, 240);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  minimapRects.push({ x: 0, z: 195, w: 1380, d: 138, kind: 'water' });

  // Mainland Waterfront Boardwalk meeting Bridge Abutments cleanly at x = ±12.2 (ZERO gaps!)
  const pierMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({ color: 0xc26527, roughness: 0.82 }),
    shaderUniforms,
  );
  for (const side of [-1, 1]) {
    const bwWidth = 608;
    const bx = side * (12.2 + bwWidth * 0.5);
    const bw = new THREE.Mesh(new THREE.BoxGeometry(bwWidth, 0.56, 8.2), pierMat);
    bw.position.set(bx, 0.0, 126.1);
    bw.receiveShadow = true;
    scene.add(bw);

    const bwBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
      shape: new CANNON.Box(new CANNON.Vec3(bwWidth * 0.5, 0.28, 4.1)),
    });
    bwBody.position.set(bx, 0.0, 126.1);
    bwBody.updateAABB();
    world.addBody(bwBody);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(bwWidth, 0.72, 0.5), pierMat);
    rail.position.set(bx, 0.62, 130.0);
    rail.castShadow = true;
    scene.add(rail);

    const rb = new CANNON.Body({
      mass: 0,
      material: groundMat,
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
      shape: new CANNON.Box(new CANNON.Vec3(bwWidth * 0.5, 0.75, 0.4)),
    });
    rb.position.set(bx, 0.65, 130.0);
    rb.updateAABB();
    world.addBody(rb);
    solidColliders.push({
      minX: bx - bwWidth * 0.5,
      maxX: bx + bwWidth * 0.5,
      minY: 0,
      maxY: 1.4,
      minZ: 129.6,
      maxZ: 130.4,
    });
  }

  // ============================================================
  // 3. WIDE MULTI-LANE HIGHWAYS (왕복 4차선/2차선) & WIDE SIDEWALKS
  // ============================================================
  const asphaltTex = createAsphaltTexture(anisotropy);
  const roadMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({
      map: asphaltTex,
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    shaderUniforms,
    { hasLightBounce: false, shadowStrength: 0.52 },
  );
  const sidewalkTex = createSidewalkTexture(anisotropy);
  const sidewalkMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
    }),
    shaderUniforms,
    { hasLightBounce: false, shadowStrength: 0.56 },
  );
  const curbMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.86,
      flatShading: true,
    }),
    shaderUniforms,
    { hasLightBounce: false, shadowStrength: 0.56 },
  );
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

  const roadCrossX = [-540, -320, -120, 0, 120, 320, 540];
  const isNearCrossX = (x: number) => roadCrossX.some((cx) => Math.abs(x - cx) < 13);

  const addContinuousRoadX = (zCenter: number, xStart: number, xEnd: number, width: number, stepLen = 4) => {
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
      const u = (x - xStart) / 16;
      uvs.push(u, 0, u, (width * 0.5) / 16, u, width / 16);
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

    // Center yellow dashes + 2-lane-per-direction white lane dividers for wide 20m+ highways
    for (let i = 0; i < segs; i += 3) {
      const x0 = xStart + i * dx + 0.6;
      const x1 = Math.min(xEnd - 0.6, x0 + dx * 1.5);
      const xm = (x0 + x1) * 0.5;
      if (x1 <= x0 || isNearCrossX(xm)) continue;

      const ym = terrainTriangleY(xm, zCenter) + 0.045;
      const pitch = Math.atan2(terrainTriangleY(x1, zCenter) - terrainTriangleY(x0, zCenter), x1 - x0);
      const dash = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.02, 0.36), lineMat);
      dash.position.set(xm, ym, zCenter);
      dash.rotation.z = pitch;
      dash.renderOrder = 2;
      scene.add(dash);

      if (width >= 20) {
        for (const laneOff of [-width * 0.25, width * 0.25]) {
          const ly = terrainTriangleY(xm, zCenter + laneOff) + 0.045;
          const lDash = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) * 0.72, 0.02, 0.22), whiteMat);
          lDash.position.set(xm, ly, zCenter + laneOff);
          lDash.rotation.z = pitch;
          lDash.renderOrder = 2;
          scene.add(lDash);
        }
      }
    }
  };

  const addContinuousRoadZ = (xCenter: number, zStart: number, zEnd: number, width: number, stepLen = 4) => {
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
      const v = (z - zStart) / 16;
      uvs.push(0, v, (width * 0.5) / 16, v, width / 16, v);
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
      const z0 = zStart + i * dz + 0.6;
      const z1 = Math.min(zEnd - 0.6, z0 + dz * 1.5);
      if (z1 <= z0) continue;
      const zm = (z0 + z1) * 0.5;
      const ym = terrainTriangleY(xCenter, zm) + 0.045;
      const pitch = Math.atan2(terrainTriangleY(xCenter, z1) - terrainTriangleY(xCenter, z0), z1 - z0);
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, z1 - z0), lineMat);
      dash.position.set(xCenter, ym, zm);
      dash.rotation.x = -pitch;
      dash.renderOrder = 2;
      scene.add(dash);

      if (width >= 20) {
        for (const laneOff of [-width * 0.25, width * 0.25]) {
          const ly = terrainTriangleY(xCenter + laneOff, zm) + 0.045;
          const lDash = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, (z1 - z0) * 0.72), whiteMat);
          lDash.position.set(xCenter + laneOff, ly, zm);
          lDash.rotation.x = -pitch;
          lDash.renderOrder = 2;
          scene.add(lDash);
        }
      }
    }
  };

  // E-W Multi-Lane Highways across the 1.4km world
  addContinuousRoadX(0, -636, 636, 24);      // Central 4-Lane Grand Highway
  addContinuousRoadX(-120, -604, 604, 20);   // North Inner Metro 4-Lane Ave
  addContinuousRoadX(112, -604, 604, 20);    // Waterfront Coastal Blvd
  addContinuousRoadX(-320, -604, 604, 20);   // Uptown Foothill Highway
  addContinuousRoadX(-540, -584, 584, 18);   // North Mountain Scenic Road
  addContinuousRoadX(285, -445, 445, 20);    // Harbor Island Port Blvd
  addContinuousRoadX(480, -445, 445, 18);    // Harbor Island South Blvd

  // N-S Multi-Lane Highways split cleanly at intersections -> ZERO Z-fighting!
  const splitRoadZ = (xCenter: number, zRanges: [number, number][], width: number) => {
    for (const [zs, ze] of zRanges) {
      if (ze > zs + 1) addContinuousRoadZ(xCenter, zs, ze, width);
    }
  };
  splitRoadZ(0, [[-636, -549], [-531, -330], [-310, -130], [-110, -12], [12, 102]], 24);
  splitRoadZ(-120, [[-604, -549], [-531, -330], [-310, -130], [-110, -12], [12, 102]], 20);
  splitRoadZ(120, [[-604, -549], [-531, -330], [-310, -130], [-110, -12], [12, 102]], 20);
  splitRoadZ(-320, [[-531, -330], [-310, -130], [-110, -12], [12, 102]], 20);
  splitRoadZ(320, [[-531, -330], [-310, -130], [-110, -12], [12, 102]], 20);
  splitRoadZ(-540, [[-531, -330], [-310, -130], [-110, -12], [12, 102]], 18);
  splitRoadZ(540, [[-531, -330], [-310, -130], [-110, -12], [12, 102]], 18);
  splitRoadZ(0, [[295, 471], [489, 582]], 22);
  splitRoadZ(-240, [[295, 471], [489, 550]], 18);
  splitRoadZ(240, [[295, 471], [489, 550]], 18);

  // Crosswalks at major Metro Intersections
  const addCrosswalk = (cx: number, cz: number, horizontal: boolean) => {
    for (let i = -8; i <= 8; i += 2.6) {
      const bar = new THREE.Mesh(
        horizontal ? new THREE.BoxGeometry(1.1, 0.02, 3.4) : new THREE.BoxGeometry(3.4, 0.02, 1.1),
        whiteMat,
      );
      bar.position.set(horizontal ? cx + i : cx, 0.045, horizontal ? cz : cz + i);
      bar.renderOrder = 2;
      scene.add(bar);
    }
  };
  addCrosswalk(0, -14.5, true);
  addCrosswalk(0, 14.5, true);
  addCrosswalk(-14.5, 0, false);
  addCrosswalk(14.5, 0, false);
  addCrosswalk(-120, -14.5, true);
  addCrosswalk(-120, 14.5, true);
  addCrosswalk(120, -14.5, true);
  addCrosswalk(120, 14.5, true);
  addCrosswalk(0, -106, true);
  addCrosswalk(0, 99, true);
  // Outer Metro, Uptown & Harbor Island Crosswalks
  addCrosswalk(-320, -14.5, true);
  addCrosswalk(-320, 14.5, true);
  addCrosswalk(320, -14.5, true);
  addCrosswalk(320, 14.5, true);
  addCrosswalk(0, -134, true);
  addCrosswalk(0, -306, true);
  addCrosswalk(-120, -306, true);
  addCrosswalk(120, -306, true);
  addCrosswalk(0, 299, true);
  addCrosswalk(-240, 299, true);
  addCrosswalk(240, 299, true);

  // ============================================================
  // WIDE SIDEWALKS (넓은 인도) WITH CURBS & FLUSH DRIVEABLE COLLIDERS
  // ============================================================
  const addSidewalkBlock = (cx: number, cz: number, w: number, d: number) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), sidewalkMat);
    pad.position.set(cx, 0.04, cz);
    pad.receiveShadow = true;
    scene.add(pad);

    const swBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
      shape: new CANNON.Box(new CANNON.Vec3(w / 2, 0.16, d / 2)),
    });
    swBody.position.set(cx, 0.0, cz);
    swBody.updateAABB();
    world.addBody(swBody);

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

  // Extra-wide 7m sidewalk plazas framing the 4 Downtown Quadrants & Mega Sky / Grand Tower blocks!
  for (const [qx, qz] of [
    [-61, -61], // NW PARK P1
    [61, -61],  // NE SMASH MART
    [-61, 57],  // SW Stunt Yard
    [61, 57],   // SE Central Park
  ] as [number, number][]) {
    const sx = Math.sign(qx);
    const sz = Math.sign(qz);
    const innerZ = sz < 0 ? -15.6 : 15.6;
    const outerZ = sz < 0 ? -106.2 : 98.2;
    const innerX = sx < 0 ? -15.6 : 15.6;
    const outerX = sx < 0 ? -106.2 : 106.2;
    addSidewalkBlock(qx, innerZ, 94, 6.8);
    addSidewalkBlock(qx, outerZ, 94, 6.8);
    addSidewalkBlock(innerX, qz, 6.8, qz < 0 ? 84 : 76);
    addSidewalkBlock(outerX, qz, 6.8, qz < 0 ? 84 : 76);
  }
  // Wide Stunt Sidewalk Apron along Central Ave & Mid-Metro Plaza shoulders
  addSidewalkBlock(-220, -15.6, 174, 6.8);
  addSidewalkBlock(220, -15.6, 174, 6.8);
  addSidewalkBlock(-220, 15.6, 174, 6.8);
  addSidewalkBlock(220, 15.6, 174, 6.8);
  addSidewalkBlock(-220, -106.2, 174, 6.8);
  addSidewalkBlock(220, -106.2, 174, 6.8);
  addSidewalkBlock(-220, 98.2, 174, 6.8);
  addSidewalkBlock(220, 98.2, 174, 6.8);
  // North Skyline sidewalk boulevards (z = -134..-224)
  addSidewalkBlock(-61, -134, 94, 6.4);
  addSidewalkBlock(61, -134, 94, 6.4);
  addSidewalkBlock(-220, -134, 174, 6.4);
  addSidewalkBlock(220, -134, 174, 6.4);

  // Terrain-conforming concrete plaza pads for sloped outer districts (Outer West/East, Uptown, Harbor)
  const plazaPadMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({ map: sidewalkTex, color: 0xebe6dc, roughness: 0.85, metalness: 0.02 }),
    shaderUniforms,
    { hasLightBounce: false, shadowStrength: 0.56 },
  );
  const addSlopedPlazaPad = (cx: number, cz: number, w: number, d: number) => {
    const segX = 4;
    const segZ = 4;
    const x0 = cx - w * 0.5;
    const z0 = cz - d * 0.5;
    const dx = w / segX;
    const dz = d / segZ;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let iz = 0; iz <= segZ; iz++) {
      for (let ix = 0; ix <= segX; ix++) {
        const px = x0 + ix * dx;
        const pz = z0 + iz * dz;
        const py = terrainTriangleY(px, pz) + 0.032;
        pos.push(px, py, pz);
        uv.push((ix / segX) * (w / 14), (iz / segZ) * (d / 14));
      }
    }
    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * (segX + 1) + ix;
        const b = a + 1;
        const c = a + (segX + 1);
        const dIdx = c + 1;
        idx.push(a, c, b, b, c, dIdx);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, plazaPadMat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    scene.add(m);
  };

  // Continuous urban district courtyards & harbor port yards
  for (const [px, pz, pw, pd] of [
    // Mid-North skyline plazas
    [-60, -214, 92, 134], [60, -214, 92, 134],
    [-220, -214, 168, 134], [220, -214, 168, 134],
    // Outer West & Outer East Highlands commercial blocks
    [-428, -58, 168, 86], [-428, 54, 168, 82],
    [-428, -218, 168, 138], [428, -58, 168, 86],
    [428, 54, 168, 82], [428, -218, 168, 138],
    // Uptown Foothills districts (north of z = -320 highway)
    [-62, -432, 92, 146], [62, -432, 92, 146],
    [-222, -432, 168, 146], [222, -432, 168, 146],
    [-432, -432, 168, 146], [432, -432, 168, 146],
    // Harbor Island Port & Waterfront plazas (z = 300..466)
    [-118, 384, 198, 150], [118, 384, 198, 150],
    [-325, 384, 165, 150], [325, 384, 165, 150],
    [-115, 535, 165, 72], [115, 535, 165, 72],
  ] as [number, number, number, number][]) {
    addSlopedPlazaPad(px, pz, pw, pd);
  }

  // ============================================================
  // HELPER: SOLID STATIC COLLIDER + PROP SPAWNER (NON-STOPPING!)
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
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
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

    const isPhysicsToy =
      kind === 'cone' ||
      kind === 'crate' ||
      kind === 'bowlingPin' ||
      kind === 'bowlingBall' ||
      kind === 'trashCan' ||
      kind === 'cart' ||
      kind === 'bollard';

    // CRITICAL FIX: Fracturing props do NOT collide with CAR or AI inside Cannon-es solver
    // so driving through trees, lamps, billboards, brick walls & parked cars NEVER stops the car!
    const body = new CANNON.Body({
      mass,
      material: propMat,
      linearDamping: 0.22,
      angularDamping: 0.34,
      collisionFilterGroup: isPhysicsToy ? COLLISION_GROUPS.TOY : COLLISION_GROUPS.PROP,
      collisionFilterMask: isPhysicsToy
        ? COLLISION_GROUPS.GROUND | COLLISION_GROUPS.CAR | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY | COLLISION_GROUPS.AI
        : COLLISION_GROUPS.GROUND | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY,
      shape: new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2])),
    });
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, rotY, 0);
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.4;
    body.sleepTimeLimit = 0.5;
    body.updateAABB();
    world.addBody(body);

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
  // HELPER: SOLID GROUNDED EASED RAMP (0° FLUSH ENTRY & CREST)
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
    useCosine?: boolean;
  }) => {
    const {
      cx, z0, y0, z1, y1, width,
      segs = 14, mat, sideDeckMat, withSidewalks = false,
      withGuardrails = false, railMat, thickness = 2.6, useCosine = false,
    } = opts;

    const minZ = Math.min(z0, z1);
    const maxZ = Math.max(z0, z1);
    const startY = z0 < z1 ? y0 : y1;
    const endY = z0 < z1 ? y1 : y0;
    const spanZ = maxZ - minZ;
    const dz = spanZ / segs;

    const evalY = (z: number) => {
      const t = Math.max(0, Math.min(1, (z - minZ) / spanZ));
      const s = useCosine ? 0.5 * (1 - Math.cos(Math.PI * t)) : t * t * (3 - 2 * t);
      return startY + (endY - startY) * s;
    };

    const hw = width * 0.5;
    const colliderHW = withSidewalks ? hw + 2.75 : hw;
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

    const hh = thickness * 0.5;
    for (let i = 0; i < segs; i++) {
      const za = minZ + i * dz;
      const zb = za + dz;
      const ya = evalY(za);
      const yb = evalY(zb);
      const zm = (za + zb) * 0.5;
      const ym = (ya + yb) * 0.5;
      const dy = yb - ya;
      const segLen = Math.hypot(dz, dy) + 0.16;
      const rx = -Math.atan2(dy, dz);

      const body = new CANNON.Body({
        mass: 0,
        material: groundMat,
        collisionFilterGroup: COLLISION_GROUPS.GROUND,
        collisionFilterMask: -1,
        shape: new CANNON.Box(new CANNON.Vec3(colliderHW, hh, segLen * 0.5)),
      });
      body.position.set(cx, ym - hh * Math.cos(rx), zm - hh * Math.sin(rx));
      body.quaternion.setFromEuler(rx, 0, 0);
      body.updateAABB();
      world.addBody(body);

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
            collisionFilterGroup: COLLISION_GROUPS.GROUND,
            collisionFilterMask: -1,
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
  // 4. GRAND HARBOR CABLE-STAYED BRIDGE (z: 122..275 — Clears z=112 Coastal Hwy!)
  // ============================================================
  const cargoShip = new THREE.Group();
  {
    const bx = 0;
    const deckH = 8.4;
    const endBridgeY = groundHeightAt(0, 275) + 0.03;
    const bridgeRoadMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ map: asphaltTex, color: 0xffffff, roughness: 0.78 }),
      shaderUniforms,
      { hasLightBounce: false, shadowStrength: 0.52 },
    );
    const bridgeConcreteMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.72, flatShading: true }),
      shaderUniforms,
    );
    const bridgePylonMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58, flatShading: true }),
      shaderUniforms,
    );
    const pylonTrimMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45, flatShading: true }),
      shaderUniforms,
    );
    const steelRailMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.6, flatShading: true });
    const cableMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.8 });

    minimapRects.push({ x: bx, z: 198, w: 24, d: 154, label: 'GRAND BRIDGE', kind: 'bridge' });

    addSolidEasedRampZ({
      cx: bx, z0: 122, y0: 0.03, z1: 172, y1: deckH,
      width: 19, segs: 16, mat: bridgeRoadMat, sideDeckMat: bridgeConcreteMat,
      withSidewalks: true, withGuardrails: true, railMat: steelRailMat, thickness: 2.8, useCosine: true,
    });
    addSolidEasedRampZ({
      cx: bx, z0: 218, y0: deckH, z1: 275, y1: endBridgeY,
      width: 19, segs: 16, mat: bridgeRoadMat, sideDeckMat: bridgeConcreteMat,
      withSidewalks: true, withGuardrails: true, railMat: steelRailMat, thickness: 2.8, useCosine: true,
    });

    const spanLen = 46;
    const spanZ = 195;
    const spanDeck = new THREE.Mesh(new THREE.BoxGeometry(24.6, 1.3, spanLen), bridgeConcreteMat);
    spanDeck.position.set(bx, deckH - 0.65, spanZ);
    spanDeck.castShadow = true;
    spanDeck.receiveShadow = true;
    const spanAsph = new THREE.Mesh(new THREE.BoxGeometry(19, 0.12, spanLen), bridgeRoadMat);
    spanAsph.position.set(bx, deckH - 0.04, spanZ);
    spanAsph.receiveShadow = true;
    scene.add(spanDeck, spanAsph);
    addStaticBoxCollider(bx, deckH - 1.3, spanZ, 12.25, 1.3, spanLen / 2, 0, false);
    ceilingBoxes.push({
      minX: bx - 12.25, maxX: bx + 12.25, minY: deckH - 1.3, maxY: deckH,
      minZ: spanZ - spanLen / 2, maxZ: spanZ + spanLen / 2,
    });

    for (const lx of [-0.3, 0.3]) {
      const cLine = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, spanLen), lineMat);
      cLine.position.set(bx + lx, deckH + 0.03, spanZ);
      scene.add(cLine);
    }
    for (const sx of [-10.85, 10.85]) {
      const bSw = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.3, spanLen), sidewalkMat);
      bSw.position.set(bx + sx, deckH + 0.12, spanZ);
      bSw.receiveShadow = true;
      scene.add(bSw);
    }
    for (const gx of [-12.1, 12.1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, spanLen), steelRailMat);
      rail.position.set(bx + gx, deckH + 0.68, spanZ);
      rail.castShadow = true;
      scene.add(rail);
      addStaticBoxCollider(bx + gx, deckH + 0.68, spanZ, 0.4, 0.85, spanLen / 2);
    }

    for (const pz of [164, 195, 224]) {
      for (const px of [-9.2, 9.2]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.8, 16, 3.0), bridgeConcreteMat);
        pier.position.set(px, 0.2, pz);
        const caisson = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 2.2, 8), steelRailMat);
        caisson.position.set(px, -1.6, pz);
        scene.add(pier, caisson);
      }
    }

    for (const pz of [174, 216]) {
      const pylonH = 38;
      for (const px of [-11.8, 11.8]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.4, pylonH, 3.0), bridgePylonMat);
        leg.position.set(px, 13.5, pz);
        leg.castShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3.8, 4), pylonTrimMat);
        spire.position.set(px, 33.8, pz);
        spire.rotation.y = Math.PI / 4;
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.55, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.2 }),
        );
        beacon.position.set(px, 36.0, pz);
        scene.add(leg, spire, beacon);
        addStaticBoxCollider(px, 13.5, pz, 1.3, pylonH / 2, 1.55);

        for (const dz of [-24, -15, -7, 7, 15, 24]) {
          const anchorTop = new THREE.Vector3(px, 27.5 + (Math.abs(dz) < 16 ? 2.8 : 0), pz);
          const anchorDeck = new THREE.Vector3(px * 0.94, deckH + 0.3, pz + dz);
          const dist = anchorTop.distanceTo(anchorDeck);
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, dist, 6), cableMat);
          cable.position.copy(anchorTop).lerp(anchorDeck, 0.5);
          cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), anchorDeck.clone().sub(anchorTop).normalize());
          scene.add(cable);
        }
      }
      const beam1 = new THREE.Mesh(new THREE.BoxGeometry(26, 1.8, 2.2), bridgePylonMat);
      beam1.position.set(0, 29.5, pz);
      const beam2 = new THREE.Mesh(new THREE.BoxGeometry(26, 1.4, 1.8), pylonTrimMat);
      beam2.position.set(0, 21.2, pz);
      scene.add(beam1, beam2);
    }

    const gantryPostL = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 8.6, 8), steelRailMat);
    gantryPostL.position.set(-12.2, 4.3, 123.5);
    const gantryPostR = gantryPostL.clone();
    gantryPostR.position.x = 12.2;
    const gantryBar = new THREE.Mesh(new THREE.BoxGeometry(25, 0.55, 0.55), steelRailMat);
    gantryBar.position.set(0, 8.5, 123.5);
    const hwySignTex = createSignTexture('HARBOR BRIDGE ➔', '#15803d', '#ffffff', '#fde047', anisotropy);
    const hwySign = new THREE.Mesh(
      new THREE.BoxGeometry(11.5, 2.4, 0.35),
      new THREE.MeshStandardMaterial({ map: hwySignTex, roughness: 0.35 }),
    );
    hwySign.position.set(0, 8.0, 123.5);
    scene.add(gantryPostL, gantryPostR, gantryBar, hwySign);

    for (const lz of [172, 188, 202, 218]) {
      spawnProp('lamp', -10.8, lz, 0, deckH + 0.28);
      spawnProp('lamp', 10.8, lz, Math.PI, deckH + 0.28);
    }

    // Cargo Ship
    const hull = new THREE.Mesh(new THREE.BoxGeometry(26, 4.6, 8.5), new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65, flatShading: true }));
    hull.position.y = 0.6;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(23, 0.8, 7.6), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, flatShading: true }));
    deck.position.y = 3.1;
    const bridgeHouse = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.8, 6.2), bridgePylonMat);
    bridgeHouse.position.set(-7.5, 5.4, 0);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 2.8, 8), new THREE.MeshStandardMaterial({ color: 0xf97316, flatShading: true }));
    funnel.position.set(-8.2, 8.6, 0);
    cargoShip.add(hull, deck, bridgeHouse, funnel);
    const cColors = [0x0284c7, 0x16a34a, 0xf59e0b, 0xe11d48];
    for (let ci = 0; ci < 4; ci++) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(3.6, 2.4, 2.6),
        new THREE.MeshStandardMaterial({ color: cColors[ci], roughness: 0.55, flatShading: true }),
      );
      box.position.set(-1.5 + ci * 4.0, 4.5, ci % 2 === 0 ? -1.6 : 1.6);
      cargoShip.add(box);
    }
    cargoShip.position.set(82, -1.25, 192);
    scene.add(cargoShip);
  }

  // Shared ramp & floor textures
  const parkFloorTex = createParkingFloorTexture(anisotropy);
  const rampChevronTex = createRampChevronTexture(anisotropy);
  const mallFloorTex = createMallTileTexture(anisotropy);
  const sharedRampMat = new THREE.MeshStandardMaterial({ map: rampChevronTex, color: 0xffffff, roughness: 0.74 });

  // ============================================================
  // HELPER: ZERO-LIP-SNAG STUNT JUMP RAMP (PLAZAS, SIDEWALKS & ROOFTOPS)
  // ============================================================
  const addJumpRamp = (rx: number, rz: number, rotY: number, baseFloorY?: number, scale = 1.0) => {
    const rw = 8.8 * scale;
    const rd = 13.5 * scale;
    const peakH = 2.85 * scale;
    const segs = 16;
    const dz = rd / segs;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);

    const sampleSurfaceY = (lx: number, lz: number) => {
      if (baseFloorY !== undefined) return baseFloorY;
      const wx = rx + lx * cosY + lz * sinY;
      const wz = rz - lx * sinY + lz * cosY;
      return terrainTriangleY(wx, wz);
    };

    const gYCenter = baseFloorY !== undefined ? baseFloorY : terrainTriangleY(rx, rz);
    const group = new THREE.Group();
    group.position.set(rx, gYCenter, rz);
    group.rotation.y = rotY;

    const rampTopMat = new THREE.MeshStandardMaterial({ map: rampChevronTex, color: 0xffd166, roughness: 0.58 });
    const rampSideMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.66, flatShading: true });

    // Smooth cosine 0°-tangent lead-in starting -0.07m recessed inside floor so bumper/tires NEVER snag lip!
    const evalRampH = (t: number) => {
      const s = 0.5 * (1 - Math.cos(Math.PI * t));
      return -0.07 + s * (peakH + 0.07);
    };

    for (let i = 0; i < segs; i++) {
      const za = -rd * 0.5 + i * dz;
      const zb = za + dz;
      const zm = (za + zb) * 0.5;
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const baseA = sampleSurfaceY(0, za) - gYCenter;
      const baseB = sampleSurfaceY(0, zb) - gYCenter;
      const ya = baseA + evalRampH(t0);
      const yb = baseB + evalRampH(t1);
      const ym = (ya + yb) * 0.5;
      const dy = yb - ya;
      const segLen = Math.hypot(dz, dy) + 0.22;
      const rxSlope = -Math.atan2(dy, dz);
      const slabH = Math.max(1.4, ym + 1.2);
      const hh = slabH * 0.5;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.14, segLen), rampTopMat);
      deck.position.set(0, ym - 0.04, zm);
      deck.rotation.x = rxSlope;
      deck.castShadow = true;
      deck.receiveShadow = true;
      group.add(deck);

      if (ym > 0.04) {
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.1, Math.max(0.2, ym + 0.08), dz + 0.04), rampSideMat);
        skirt.position.set(0, Math.max(0.1, ym * 0.5 - 0.02), zm);
        skirt.castShadow = true;
        skirt.receiveShadow = true;
        group.add(skirt);
      }

      const bodyY = gYCenter + ym - hh * Math.cos(rxSlope);
      const localZ = zm - hh * Math.sin(rxSlope);
      const worldX = rx + localZ * sinY;
      const worldZ = rz + localZ * cosY;

      const body = new CANNON.Body({
        mass: 0,
        material: groundMat,
        collisionFilterGroup: COLLISION_GROUPS.GROUND,
        collisionFilterMask: -1,
        shape: new CANNON.Box(new CANNON.Vec3(rw * 0.5, hh, segLen * 0.5)),
      });
      body.position.set(worldX, bodyY, worldZ);
      body.quaternion.setFromEuler(rxSlope, rotY, 0, 'YXZ');
      body.updateAABB();
      world.addBody(body);
    }

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(rw, peakH, 0.8), rampSideMat);
    backWall.position.set(0, peakH * 0.5, rd * 0.5 - 0.4);
    backWall.castShadow = true;
    group.add(backWall);

    const backZ = rd * 0.5 - 0.5;
    const backBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
      shape: new CANNON.Box(new CANNON.Vec3(rw * 0.5, peakH * 0.5, 0.5)),
    });
    backBody.position.set(rx + backZ * sinY, gYCenter + peakH * 0.5, rz + backZ * cosY);
    backBody.quaternion.setFromEuler(0, rotY, 0);
    backBody.updateAABB();
    world.addBody(backBody);

    scene.add(group);
  };

  // ============================================================
  // HELPER: REALISTIC SEMI TRACTOR + DROP-DECK CAR-CARRIER TRAILER (차량 수송 트레일러)
  // Low-profile rear tandem wheels sit strictly outside the ±1.55m center deck under steel
  // wheel housings/skirts (ZERO protrusion through ramp!), + automatic jump boost crest.
  // ============================================================
  const addCarCarrierTruck = (tx: number, tz: number, rotY: number) => {
    const gY = terrainTriangleY(tx, tz);
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);

    const truck = new THREE.Group();
    truck.position.set(tx, gY, tz);
    truck.rotation.y = rotY;

    const cabMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.22 }),
      shaderUniforms,
    );
    const sleeperMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.38, metalness: 0.2 }),
      shaderUniforms,
    );
    const frameMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.55 }),
      shaderUniforms,
    );
    const carrierSteelMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45, metalness: 0.35 }),
      shaderUniforms,
    );
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.16, metalness: 0.9 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.08, metalness: 0.4 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
    const deckMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ map: rampChevronTex, color: 0xfde047, roughness: 0.58 }),
      shaderUniforms,
    );

    // 1. Long-nose Heavy Semi Tractor Cab at Front (+Z = +5.0..+10.0)
    const chassisBeam = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.38, 14.6), frameMat);
    chassisBeam.position.set(0, 0.72, 2.0);
    truck.add(chassisBeam);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.32, 2.3), cabMat);
    hood.position.set(0, 1.48, 8.65);
    hood.castShadow = true;
    const frontFenderL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.82, 2.2), cabMat);
    frontFenderL.position.set(-1.32, 1.12, 8.6);
    const frontFenderR = frontFenderL.clone();
    frontFenderR.position.x = 1.32;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.12, 0.18), chromeMat);
    grille.position.set(0, 1.45, 9.82);
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.4, 0.34), chromeMat);
    frontBumper.position.set(0, 0.65, 9.92);
    for (const hx of [-1.02, 1.02]) {
      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.24, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.5 }),
      );
      hl.position.set(hx, 1.08, 9.84);
      truck.add(hl);
    }

    const dayCab = new THREE.Mesh(new THREE.BoxGeometry(2.78, 1.82, 2.05), cabMat);
    dayCab.position.set(0, 1.84, 6.65);
    dayCab.castShadow = true;
    const sleeper = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.9, 1.35), sleeperMat);
    sleeper.position.set(0, 1.88, 5.15);
    sleeper.castShadow = true;
    const aeroRoof = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.26, 2.1), cabMat);
    aeroRoof.position.set(0, 2.84, 5.9);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.72, 0.16), glassMat);
    windshield.position.set(0, 2.24, 7.66);
    windshield.rotation.x = -0.14;
    const sunVisor = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.2, 0.4), chromeMat);
    sunVisor.position.set(0, 2.7, 7.76);

    for (const sx of [-1.58, 1.58]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.54, 0.24), chromeMat);
      mirror.position.set(sx, 2.24, 7.4);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.4, 10), chromeMat);
      stack.position.set(sx * 0.96, 2.4, 4.7);
      const fuelTank = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 2.0, 12), chromeMat);
      fuelTank.rotation.x = Math.PI / 2;
      fuelTank.position.set(sx * 0.82, 0.78, 5.6);
      truck.add(mirror, stack, fuelTank);
    }

    truck.add(
      hood, frontFenderL, frontFenderR, grille, frontBumper,
      dayCab, sleeper, aeroRoof, windshield, sunVisor,
    );

    // 2. Semi-Tractor Wheels (radius 0.56) + Low-Profile Car-Carrier Trailer Wheels (radius 0.42)
    // Placed strictly outside the ±1.52m inner carrier deck & covered by raised wheel-well fenders!
    const tractorTireGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.42, 16);
    tractorTireGeo.rotateZ(Math.PI / 2);
    const tractorRimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.44, 12);
    tractorRimGeo.rotateZ(Math.PI / 2);
    for (const wz of [2.5, 4.0, 8.6]) {
      for (const wx of [-1.42, 1.42]) {
        const tire = new THREE.Mesh(tractorTireGeo, wheelMat);
        tire.position.set(wx, 0.56, wz);
        tire.castShadow = true;
        const rim = new THREE.Mesh(tractorRimGeo, chromeMat);
        rim.position.set(wx, 0.56, wz);
        truck.add(tire, rim);
      }
    }

    const trailerTireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);
    trailerTireGeo.rotateZ(Math.PI / 2);
    const trailerRimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.36, 12);
    trailerRimGeo.rotateZ(Math.PI / 2);
    for (const wz of [-6.0, -4.85]) {
      for (const wx of [-2.04, 2.04]) {
        const tire = new THREE.Mesh(trailerTireGeo, wheelMat);
        tire.position.set(wx, 0.42, wz);
        tire.castShadow = true;
        const rim = new THREE.Mesh(trailerRimGeo, chromeMat);
        rim.position.set(wx, 0.42, wz);
        truck.add(tire, rim);
      }
    }
    // Outer protective steel wheel-well fender skirts flanking the rear tandem axles
    for (const fx of [-2.04, 2.04]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 2.5), frameMat);
      fender.position.set(fx, 0.88, -5.42);
      fender.castShadow = true;
      truck.add(fender);
    }

    // 3. Open-Truss Car-Carrier Deck & Folding Rear Launch Ramp (-10.8m -> +4.2m)
    // Generous 3.56m visual deck & 4.7m forgiving physics ramp width so jumps never snag on edges!
    const rw = 3.56;
    const colliderHW = 2.35;
    const zStart = -10.8;
    const zEnd = 4.2;
    const segs = 16;
    const span = zEnd - zStart;
    const dz = span / segs;
    const peakH = 2.95;

    // Steel side truss lattice & diagonal bracing placed well outside (±1.98m) so ramp stays open & easy to hit
    for (const sx of [-1.98, 1.98]) {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 10.6), carrierSteelMat);
      topRail.position.set(sx, 2.85, -1.2);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 10.6), frameMat);
      midRail.position.set(sx, 1.55, -1.2);
      truck.add(topRail, midRail);
      for (let pz = -6.4; pz <= 3.8; pz += 2.55) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.15, 0.18), carrierSteelMat);
        strut.position.set(sx, 1.75, pz);
        truck.add(strut);
      }
      // Hydraulic lift piston cylinder under upper deck front
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.2, 8), chromeMat);
      piston.position.set(sx * 0.78, 1.65, 2.4);
      piston.rotation.x = -0.3;
      truck.add(piston);
    }

    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const za = zStart + i * dz;
      const zb = za + dz;
      const zm = (za + zb) * 0.5;
      const s0 = 0.5 * (1 - Math.cos(Math.PI * t0));
      const s1 = 0.5 * (1 - Math.cos(Math.PI * t1));
      const ya = -0.05 + s0 * (peakH + 0.05);
      const yb = -0.05 + s1 * (peakH + 0.05);
      const ym = (ya + yb) * 0.5;
      const dy = yb - ya;
      const segLen = Math.hypot(dz, dy) + 0.24;
      const rxSlope = -Math.atan2(dy, dz);
      const slabH = Math.max(1.1, ym + 0.9);
      const hh = slabH * 0.5;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.16, segLen), deckMat);
      deck.position.set(0, ym - 0.04, zm);
      deck.rotation.x = rxSlope;
      deck.castShadow = true;
      deck.receiveShadow = true;
      truck.add(deck);

      const bodyY = gY + ym - hh * Math.cos(rxSlope);
      const localZ = zm - hh * Math.sin(rxSlope);
      const body = new CANNON.Body({
        mass: 0,
        material: groundMat,
        collisionFilterGroup: COLLISION_GROUPS.GROUND,
        collisionFilterMask: -1,
        shape: new CANNON.Box(new CANNON.Vec3(colliderHW, hh, segLen * 0.5)),
      });
      body.position.set(tx + localZ * sinY, bodyY, tz + localZ * cosY);
      body.quaternion.setFromEuler(rxSlope, rotY, 0, 'YXZ');
      body.updateAABB();
      world.addBody(body);
    }

    // Rear bumper tail lights flanking folding ramp tail
    for (const lx of [-1.98, 1.98]) {
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.2, 0.16),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.4 }),
      );
      tail.position.set(lx, 0.45, -10.45);
      truck.add(tail);
    }

    // Low-clearance tractor cab hood collider (top <= 1.85m so launching off upper 2.95m deck NEVER snags!)
    const cabBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      collisionFilterGroup: COLLISION_GROUPS.GROUND,
      collisionFilterMask: -1,
      shape: new CANNON.Box(new CANNON.Vec3(1.25, 0.92, 1.65)),
    });
    cabBody.position.set(tx + 8.0 * sinY, gY + 0.92, tz + 8.0 * cosY);
    cabBody.quaternion.setFromEuler(0, rotY, 0);
    cabBody.updateAABB();
    world.addBody(cabBody);

    // Wide, orientation-aware boost trigger across upper deck so jumps feel effortless!
    const boostLocalZ = 0.6;
    const isXAligned = Math.abs(sinY) > 0.7;
    boostPads.push({
      x: tx + boostLocalZ * sinY,
      y: gY + 2.35,
      z: tz + boostLocalZ * cosY,
      halfW: isXAligned ? 4.8 : 2.7,
      halfD: isXAligned ? 2.7 : 4.8,
      dirX: sinY,
      dirZ: cosY,
      cooldown: 0,
      isTruckRamp: true,
    });

    scene.add(truck);
  };

  // ============================================================
  // 5. REALISTIC SUPERMARKET: SMASH MART (NE: 62, -62, 72x56m + CUSTOMER PARKING APRON)
  // ============================================================
  {
    const cx = 62;
    const cz = -62;
    const w = 72;
    const d = 56;
    const h = 14.0;
    const floor2H = 5.4;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'SMASH MART', kind: 'mall' });

    const mallGroup = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkFadeMat = (hex: number, roughness = 0.55, metalness = 0.1) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, flatShading: true });
      fadeMaterials.push(m);
      return m;
    };

    // Exterior Customer Parking Lot Apron directly South of Smash Mart entrance (z = -34..-22)
    const lotMat = new THREE.MeshStandardMaterial({ map: asphaltTex, color: 0x94a3b8, roughness: 0.85 });
    const lotApron = new THREE.Mesh(new THREE.BoxGeometry(72, 0.18, 13), lotMat);
    lotApron.position.set(cx, 0.04, cz + d / 2 + 6.5);
    lotApron.receiveShadow = true;
    scene.add(lotApron);
    addStaticBoxCollider(cx, 0.0, cz + d / 2 + 6.5, 36, 0.14, 6.5, 0, false);

    // Painted white customer parking stall stripes flanking the main storefront entrance
    for (const stallX of [-30, -25, -20, -15, 15, 20, 25, 30]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 4.6), whiteMat);
      stripe.position.set(cx + stallX, 0.15, cz + d / 2 + 7.2);
      scene.add(stripe);
    }
    for (const carX of [-27.5, -22.5, 22.5, 27.5]) {
      spawnProp('parkedCar', cx + carX, cz + d / 2 + 7.2, Math.PI, 0.13);
    }
    // Storefront Cart Corral & Red Storefront Entrance Canopy
    for (const kx of [-12.5, -11.2, 11.2, 12.5]) {
      spawnProp('cart', cx + kx, cz + d / 2 + 3.2, 0, 0.13);
    }

    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.28, d),
      new THREE.MeshStandardMaterial({ map: mallFloorTex, color: 0xffffff, roughness: 0.3, metalness: 0.08 }),
    );
    floorMesh.position.set(cx, 0.08, cz);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    addStaticBoxCollider(cx, 0.0, cz, w / 2, 0.22, d / 2, 0, false);

    const wallMat = mkFadeMat(0xfef3c7, 0.62);
    const trimMat = mkFadeMat(0xe11d48, 0.42);
    const roofMat = mkFadeMat(0xf8fafc, 0.52);
    const glassRoofMat = mkFadeMat(0xbae6fd, 0.14, 0.25);
    const counterMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.25 });
    const conveyorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
    const counterAccentMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 });
    const freshAwningMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });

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

    // Realistic Supermarket Shell: wide South Customer Glazed Entrance (18m) + West Side Entrance (14m) + Rear Service Bay
    addSolidMallWall(cx, h / 2, cz - d / 2, w, h, 2.2, wallMat); // Solid North Rear Fresh Wall
    addSolidMallWall(cx + w / 2, h / 2, cz, 2.2, h, d, wallMat); // Solid East Wall behind 2F ramp
    addSolidMallWall(cx - w / 2, h / 2, cz - 19, 2.2, h, 18, wallMat);
    addSolidMallWall(cx - w / 2, h / 2, cz + 19, 2.2, h, 18, wallMat);
    addSolidMallWall(cx - 24, h / 2, cz + d / 2, 24, h, 2.2, wallMat);
    addSolidMallWall(cx + 24, h / 2, cz + d / 2, 24, h, 2.2, wallMat);

    // Storefront Entrance Portico Canopy over South Sliding Glass Doors
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(24, 0.6, 4.2), trimMat.clone());
    canopy.position.set(cx, 4.6, cz + d / 2 + 1.8);
    mallGroup.add(canopy);

    // Ground Floor: 4 Front Cashier Checkout Conveyor Counters near South Entrance (leaving wide drive aisles!)
    for (const laneX of [-16, -9, 9, 16]) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 4.4), counterMat);
      belt.position.set(cx + laneX, 0.56, cz + 18);
      belt.castShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 4.0), conveyorMat);
      strip.position.set(cx + laneX, 1.06, cz + 18);
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.2), counterAccentMat);
      badge.position.set(cx + laneX, 2.1, cz + 19.8);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), counterMat);
      pole.position.set(cx + laneX, 1.5, cz + 19.8);
      mallGroup.add(belt, strip, badge, pole);
    }

    // Rear Fresh Produce / Deli / Bakery Service Counter along North Wall
    const freshCounter = new THREE.Mesh(new THREE.BoxGeometry(36, 1.2, 3.2), counterMat);
    freshCounter.position.set(cx - 8, 0.72, cz - d / 2 + 3.2);
    const freshTop = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.18, 3.4), roofMat.clone());
    freshTop.position.set(cx - 8, 1.38, cz - d / 2 + 3.2);
    const freshAwning = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.45, 2.8), freshAwningMat);
    freshAwning.position.set(cx - 8, 3.4, cz - d / 2 + 2.6);
    freshAwning.rotation.x = 0.25;
    mallGroup.add(freshCounter, freshTop, freshAwning);

    // 2F North-East Food Court / Café Mezzanine (flush perimeter East Wall Ramp!)
    const mezzMat = roofMat.clone();
    const mezz = new THREE.Mesh(new THREE.BoxGeometry(38, 0.7, 20), mezzMat);
    mezz.position.set(cx + 15, floor2H - 0.35, cz - 17);
    mezz.castShadow = true;
    mezz.receiveShadow = true;
    mallGroup.add(mezz);
    addStaticBoxCollider(cx + 15, floor2H - 0.85, cz - 17, 19, 0.85, 10, 0, false);
    registerOccluder(mezz, mezzMat, true);
    ceilingBoxes.push({
      minX: cx - 4, maxX: cx + 34, minY: floor2H - 0.85, maxY: floor2H, minZ: cz - 27, maxZ: cz - 7,
    });

    // Clean East-perimeter drive-up ramp from 1F South-East up to 2F Café Mezzanine
    addSolidEasedRampZ({
      cx: cx + 28, z0: cz + 18, y0: 0.2, z1: cz - 8, y1: floor2H,
      width: 10, segs: 14, mat: sharedRampMat, sideDeckMat: trimMat, thickness: 2.2,
    });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 1.0, d + 2.2), roofMat);
    roof.position.set(cx, h + 0.5, cz);
    roof.castShadow = true;
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(34, 1.3, 24), glassRoofMat);
    skylight.position.set(cx, h + 0.85, cz);
    mallGroup.add(roof, skylight);
    registerOccluder(roof, roofMat, true);
    registerOccluder(skylight, glassRoofMat, true);
    ceilingBoxes.push({
      minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: h, maxY: h + 1.2,
      minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1,
    });

    const signTex = createSignTexture('SMASH MART', '#be123c', '#ffffff', '#fde047', anisotropy);
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.32 });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(18, 3.6, 0.7), signMat);
    signBoard.position.set(cx, h + 2.8, cz + d / 2 + 0.45);
    mallGroup.add(signBoard);
    registerOccluder(signBoard, signMat, false);

    // West & South Facade Architectural Trim (crimson fascia cornice, dark slate wainscot & storefront windows)
    const facadeBandW = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.5, d + 0.6), trimMat);
    facadeBandW.position.set(cx - w / 2 - 1.15, h - 1.2, cz);
    const facadeBandS = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 1.5, 0.45), trimMat);
    facadeBandS.position.set(cx, h - 1.2, cz + d / 2 + 1.15);
    const baseTrimW = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.5, d + 0.4), counterMat);
    baseTrimW.position.set(cx - w / 2 - 1.12, 0.75, cz);
    const baseTrimS = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 1.5, 0.4), counterMat);
    baseTrimS.position.set(cx, 0.75, cz + d / 2 + 1.12);
    mallGroup.add(facadeBandW, facadeBandS, baseTrimW, baseTrimS);

    const sideSignBoard = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.4, 18), signMat);
    sideSignBoard.position.set(cx - w / 2 - 0.5, h + 2.6, cz);
    mallGroup.add(sideSignBoard);
    registerOccluder(sideSignBoard, signMat, false);

    for (const wzOff of [-19, 19]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.8, 12), glassRoofMat);
      win.position.set(cx - w / 2 - 1.12, 4.4, cz + wzOff);
      mallGroup.add(win);
      registerOccluder(win, glassRoofMat, false);
    }
    for (const wxOff of [-24, 24]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(16, 3.8, 0.32), glassRoofMat);
      win.position.set(cx + wxOff, 4.4, cz + d / 2 + 1.12);
      mallGroup.add(win);
      registerOccluder(win, glassRoofMat, false);
    }

    scene.add(mallGroup);

    // Breakable storefront sliding glass doors
    spawnProp('glassPanel', cx - 3.0, cz + d / 2, 0, 0.22);
    spawnProp('glassPanel', cx + 3.0, cz + d / 2, 0, 0.22);
    spawnProp('glassPanel', cx - w / 2, cz - 2.5, Math.PI / 2, 0.22);
    spawnProp('glassPanel', cx - w / 2, cz + 2.5, Math.PI / 2, 0.22);

    // 4 Parallel Supermarket Product Aisle Rows (double-sided stocked gondola racks!)
    for (const aisleX of [cx - 21, cx - 9, cx + 3, cx + 15]) {
      for (const aisleZ of [cz + 7, cz - 1, cz - 9]) {
        spawnProp('rack', aisleX, aisleZ, Math.PI / 2, 0.22);
      }
    }
    // 2F Food Court Café Tables overlooking the market floor!
    for (const [fx, fz] of [
      [cx + 2, cz - 17], [cx + 10, cz - 17], [cx + 18, cz - 17],
    ]) {
      spawnProp('cafeTable', fx, fz, 0, floor2H + 0.04);
    }

    occluders.push({
      id: 'department_store',
      name: '스매시 마트',
      bounds: { minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: 0, maxY: h + 4.5, minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1 },
      interiorBounds: { minX: cx - w / 2, maxX: cx + w / 2, minY: -0.5, maxY: h + 0.5, minZ: cz - d / 2, maxZ: cz + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  }

  // ============================================================
  // 6. ENTERABLE BUILDING #2: ENLARGED PARK P1 (NW: -62, -62, 72x56m, 3F + ROOF JUMP)
  // ============================================================
  {
    const cx = -62;
    const cz = -62;
    const w = 72;
    const d = 56;
    const floorH = 5.0;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'PARK P1 (3F)', kind: 'parking' });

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
    const coreMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, flatShading: true });

    const coreMesh = new THREE.Mesh(new THREE.BoxGeometry(7, floorH * 2 + 4.4, 7), coreMat);
    coreMesh.position.set(cx, floorH + 2.2, cz);
    coreMesh.castShadow = true;
    scene.add(coreMesh);
    addStaticBoxCollider(cx, floorH + 2.2, cz, 3.5, floorH + 2.2, 3.5);
    registerOccluder(coreMesh, coreMat, false);

    const addGarageWall = (wx: number, wy: number, wz: number, ww: number, wh: number, wd: number) => {
      const wMat = concreteMat.clone();
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), wMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      garageGroup.add(m);
      addStaticBoxCollider(wx, wy, wz, ww / 2, wh / 2, wd / 2);
      registerOccluder(m, wMat, false);
    };

    addGarageWall(cx, 1.6, cz - d / 2, w, 3.2, 1.4);
    addGarageWall(cx - w / 2, 1.6, cz, 1.4, 3.2, d);
    // South wall leaving West Ramp Portal (cx-33..cx-16) and Main Portal (cx-10..cx+10) open
    addGarageWall(cx - 34.5, 1.6, cz + d / 2, 3, 3.2, 1.4);
    addGarageWall(cx - 13.0, 1.6, cz + d / 2, 6, 3.2, 1.4);
    addGarageWall(cx + 23.0, 1.6, cz + d / 2, 26, 3.2, 1.4);
    addGarageWall(cx + w / 2, 1.6, cz - 19, 1.4, 3.2, 18);
    addGarageWall(cx + w / 2, 1.6, cz + 19, 1.4, 3.2, 18);

    // 2F Deck + NW Landing
    const deck2W = 52;
    const deck2X = cx + 10;
    const deck2Mat = deckMat.clone();
    const deck2 = new THREE.Mesh(new THREE.BoxGeometry(deck2W, 0.7, d), deck2Mat);
    deck2.position.set(deck2X, floorH - 0.35, cz);
    deck2.receiveShadow = true;
    garageGroup.add(deck2);
    addStaticBoxCollider(deck2X, floorH - 0.85, cz, deck2W / 2, 0.85, d / 2, 0, false);
    registerOccluder(deck2, deck2Mat, true);
    ceilingBoxes.push({ minX: deck2X - deck2W / 2, maxX: deck2X + deck2W / 2, minY: floorH - 0.85, maxY: floorH, minZ: cz - d / 2, maxZ: cz + d / 2 });

    const land2Mat = deckMat.clone();
    const land2 = new THREE.Mesh(new THREE.BoxGeometry(22, 0.7, 16), land2Mat);
    land2.position.set(cx - 25, floorH - 0.35, cz - 20);
    land2.receiveShadow = true;
    garageGroup.add(land2);
    addStaticBoxCollider(cx - 25, floorH - 0.85, cz - 20, 11, 0.85, 8, 0, false);
    registerOccluder(land2, land2Mat, true);
    ceilingBoxes.push({ minX: cx - 36, maxX: cx - 14, minY: floorH - 0.85, maxY: floorH, minZ: cz - 28, maxZ: cz - 12 });

    // 3F Rooftop Deck + SE Landing
    const deck3W = 52;
    const deck3X = cx - 10;
    const deck3Mat = deckMat.clone();
    const deck3 = new THREE.Mesh(new THREE.BoxGeometry(deck3W, 0.7, d), deck3Mat);
    deck3.position.set(deck3X, floorH * 2 - 0.35, cz);
    deck3.receiveShadow = true;
    garageGroup.add(deck3);
    addStaticBoxCollider(deck3X, floorH * 2 - 0.85, cz, deck3W / 2, 0.85, d / 2, 0, false);
    registerOccluder(deck3, deck3Mat, true);
    ceilingBoxes.push({ minX: deck3X - deck3W / 2, maxX: deck3X + deck3W / 2, minY: floorH * 2 - 0.85, maxY: floorH * 2, minZ: cz - d / 2, maxZ: cz + d / 2 });

    const land3Mat = deckMat.clone();
    const land3 = new THREE.Mesh(new THREE.BoxGeometry(22, 0.7, 16), land3Mat);
    land3.position.set(cx + 25, floorH * 2 - 0.35, cz + 20);
    land3.receiveShadow = true;
    garageGroup.add(land3);
    addStaticBoxCollider(cx + 25, floorH * 2 - 0.85, cz + 20, 11, 0.85, 8, 0, false);
    registerOccluder(land3, land3Mat, true);
    ceilingBoxes.push({ minX: cx + 14, maxX: cx + 36, minY: floorH * 2 - 0.85, maxY: floorH * 2, minZ: cz + 12, maxZ: cz + 28 });

    // Sealed 2F & 3F safety parapets (leaving South-West 3F Rooftop Jump Bay open!)
    addGarageWall(deck2X, floorH + 0.65, cz - d / 2 + 0.4, deck2W, 1.1, 0.8);
    addGarageWall(deck2X + deck2W / 2 - 0.4, floorH + 0.65, cz, 0.8, 1.1, d);
    addGarageWall(deck2X, floorH + 0.65, cz + d / 2 - 0.4, deck2W, 1.1, 0.8);
    addGarageWall(cx - 25, floorH + 0.65, cz - d / 2 + 0.4, 22, 1.1, 0.8);
    addGarageWall(cx - w / 2 + 0.4, floorH + 0.65, cz - 20, 0.8, 1.1, 16);
    addGarageWall(cx - 33.8, floorH + 0.65, cz + 8, 4.4, 1.1, d - 16);
    addGarageWall(cx - 15.6, floorH + 0.65, cz + 8, 0.9, 1.1, d - 16);

    addGarageWall(deck3X, floorH * 2 + 0.65, cz - d / 2 + 0.4, deck3W, 1.1, 0.8);
    addGarageWall(deck3X - deck3W / 2 + 0.4, floorH * 2 + 0.65, cz, 0.8, 1.1, d);
    // Open launch gap on 3F South edge around cx - 22 for rooftop jump ramp!
    addGarageWall(cx + 2, floorH * 2 + 0.65, cz + d / 2 - 0.4, 28, 1.1, 0.8);
    addGarageWall(cx + 25, floorH * 2 + 0.65, cz + d / 2 - 0.4, 22, 1.1, 0.8);
    addGarageWall(cx + w / 2 - 0.4, floorH * 2 + 0.65, cz + 20, 0.8, 1.1, 16);
    addGarageWall(cx + 33.8, floorH * 2 + 0.65, cz - 8, 4.4, 1.1, d - 16);
    addGarageWall(cx + 15.6, floorH * 2 + 0.65, cz - 8, 0.9, 1.1, d - 16);
    addGarageWall(cx + 25, floorH * 2 + 0.65, cz - 14.5, 16, 1.1, 0.8);

    const pSignTex = createSignTexture('PARK P1 · 3F JUMP', '#1e3a8a', '#ffffff', '#facc15', anisotropy);
    const pSignMat = new THREE.MeshStandardMaterial({ map: pSignTex, roughness: 0.38 });
    const pSign = new THREE.Mesh(new THREE.BoxGeometry(16, 2.8, 0.6), pSignMat);
    pSign.position.set(cx + 4, floorH + 2.4, cz + d / 2 + 0.35);
    garageGroup.add(pSign);
    registerOccluder(pSign, pSignMat, false);

    scene.add(garageGroup);

    // Wide 14m Internal Ramps (1F->2F West, 2F->3F East)
    addSolidEasedRampZ({
      cx: cx - 24.5, z0: cz + 24, y0: 0.18, z1: cz - 12.5, y1: floorH,
      width: 14.4, segs: 16, mat: sharedRampMat, sideDeckMat: concreteMat, thickness: 2.6,
    });
    addSolidEasedRampZ({
      cx: cx + 24.5, z0: cz - 14, y0: floorH, z1: cz + 12.5, y1: floorH * 2,
      width: 14.4, segs: 16, mat: sharedRampMat, sideDeckMat: concreteMat, thickness: 2.6,
    });

    // 3F Rooftop Sky-Jump Ramp!
    addJumpRamp(cx - 22, cz + d / 2 - 8, 0, floorH * 2, 1.0);

    spawnProp('parkingBarrier', cx - 24.5, cz + d / 2 + 1.8, 0, 0.22);
    spawnProp('parkingBarrier', cx, cz + d / 2 + 1.8, Math.PI, 0.22);
    spawnProp('parkedCar', cx + 10, cz - 14, 0, 0.22);
    spawnProp('parkedCar', cx + 12, cz - 14, Math.PI, floorH + 0.04);
    spawnProp('parkedCar', cx - 14, cz + 12, 0, floorH * 2 + 0.04);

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
  // 7. NEW HUGE ENTERABLE BUILDING #3: MEGA SKY PLAZA (3F + SKY JUMP)
  //    Center: (-220, -60), Size: 100m x 78m, 3 Floors (0 -> 5.4 -> 10.8m)
  // ============================================================
  {
    const cx = -220;
    const cz = -60;
    const w = 100;
    const d = 78;
    const floorH = 5.4;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'MEGA PLAZA 3F', kind: 'mall' });

    const plazaGroup = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkMat = (hex: number, roughness = 0.6) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness, flatShading: true });
      fadeMaterials.push(m);
      return m;
    };
    const wallMat = mkMat(0xfff1f2, 0.58);
    const accentMat = mkMat(0xf97316, 0.42);
    const deckMat = new THREE.MeshStandardMaterial({ map: mallFloorTex, color: 0xfef9c3, roughness: 0.45 });
    fadeMaterials.push(deckMat);

    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.28, d),
      new THREE.MeshStandardMaterial({ map: mallFloorTex, color: 0xffffff, roughness: 0.35 }),
    );
    floorMesh.position.set(cx, 0.08, cz);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    addStaticBoxCollider(cx, 0.0, cz, w / 2, 0.22, d / 2, 0, false);

    const addPlazaWall = (wx: number, wy: number, wz: number, ww: number, wh: number, wd: number, mat = wallMat) => {
      const mMat = mat.clone();
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), mMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      plazaGroup.add(m);
      addStaticBoxCollider(wx, wy, wz, ww / 2, wh / 2, wd / 2);
      registerOccluder(m, mMat, false);
    };

    // Huge 24m wide drive-in portals on South, North, East & West walls!
    addPlazaWall(cx - 32, 2.2, cz + d / 2, 36, 4.4, 1.8);
    addPlazaWall(cx + 32, 2.2, cz + d / 2, 36, 4.4, 1.8);
    addPlazaWall(cx - 32, 2.2, cz - d / 2, 36, 4.4, 1.8);
    addPlazaWall(cx + 32, 2.2, cz - d / 2, 36, 4.4, 1.8);
    addPlazaWall(cx + w / 2, 2.2, cz - 24, 1.8, 4.4, 30);
    addPlazaWall(cx + w / 2, 2.2, cz + 24, 1.8, 4.4, 30);
    addPlazaWall(cx - w / 2, 2.2, cz - 24, 1.8, 4.4, 30);
    addPlazaWall(cx - w / 2, 2.2, cz + 24, 1.8, 4.4, 30);

    // 2F Concourse (leaves West Ramp bay [cx-48..cx-30] open!)
    const d2W = 76;
    const d2X = cx + 12;
    const d2Mat = deckMat.clone();
    const d2Mesh = new THREE.Mesh(new THREE.BoxGeometry(d2W, 0.7, d), d2Mat);
    d2Mesh.position.set(d2X, floorH - 0.35, cz);
    d2Mesh.receiveShadow = true;
    plazaGroup.add(d2Mesh);
    addStaticBoxCollider(d2X, floorH - 0.85, cz, d2W / 2, 0.85, d / 2, 0, false);
    registerOccluder(d2Mesh, d2Mat, true);
    ceilingBoxes.push({ minX: d2X - d2W / 2, maxX: d2X + d2W / 2, minY: floorH - 0.85, maxY: floorH, minZ: cz - d / 2, maxZ: cz + d / 2 });

    const l2Mat = deckMat.clone();
    const l2Mesh = new THREE.Mesh(new THREE.BoxGeometry(24, 0.7, 22), l2Mat);
    l2Mesh.position.set(cx - 38, floorH - 0.35, cz - 28);
    l2Mesh.receiveShadow = true;
    plazaGroup.add(l2Mesh);
    addStaticBoxCollider(cx - 38, floorH - 0.85, cz - 28, 12, 0.85, 11, 0, false);
    registerOccluder(l2Mesh, l2Mat, true);
    ceilingBoxes.push({ minX: cx - 50, maxX: cx - 26, minY: floorH - 0.85, maxY: floorH, minZ: cz - 39, maxZ: cz - 17 });

    // 3F Sky-Arena Rooftop Deck (leaves East Ramp bay [cx+30..cx+48] open!)
    const d3W = 76;
    const d3X = cx - 12;
    const d3Mat = deckMat.clone();
    const d3Mesh = new THREE.Mesh(new THREE.BoxGeometry(d3W, 0.7, d), d3Mat);
    d3Mesh.position.set(d3X, floorH * 2 - 0.35, cz);
    d3Mesh.receiveShadow = true;
    plazaGroup.add(d3Mesh);
    addStaticBoxCollider(d3X, floorH * 2 - 0.85, cz, d3W / 2, 0.85, d / 2, 0, false);
    registerOccluder(d3Mesh, d3Mat, true);
    ceilingBoxes.push({ minX: d3X - d3W / 2, maxX: d3X + d3W / 2, minY: floorH * 2 - 0.85, maxY: floorH * 2, minZ: cz - d / 2, maxZ: cz + d / 2 });

    const l3Mat = deckMat.clone();
    const l3Mesh = new THREE.Mesh(new THREE.BoxGeometry(24, 0.7, 22), l3Mat);
    l3Mesh.position.set(cx + 38, floorH * 2 - 0.35, cz + 28);
    l3Mesh.receiveShadow = true;
    plazaGroup.add(l3Mesh);
    addStaticBoxCollider(cx + 38, floorH * 2 - 0.85, cz + 28, 12, 0.85, 11, 0, false);
    registerOccluder(l3Mesh, l3Mat, true);
    ceilingBoxes.push({ minX: cx + 26, maxX: cx + 50, minY: floorH * 2 - 0.85, maxY: floorH * 2, minZ: cz + 17, maxZ: cz + 39 });

    // Parapets & Ramp Pit Curbs on 2F & 3F (leaving 3F East jump edge open!)
    addPlazaWall(d2X, floorH + 0.65, cz - d / 2 + 0.4, d2W, 1.1, 0.8, accentMat);
    addPlazaWall(d2X, floorH + 0.65, cz + d / 2 - 0.4, d2W, 1.1, 0.8, accentMat);
    addPlazaWall(cx + w / 2 - 0.4, floorH + 0.65, cz, 0.8, 1.1, d, accentMat);
    addPlazaWall(cx - 38, floorH + 0.65, cz - d / 2 + 0.4, 24, 1.1, 0.8, accentMat);
    addPlazaWall(cx - w / 2 + 0.4, floorH + 0.65, cz - 28, 0.8, 1.1, 22, accentMat);
    addPlazaWall(cx - 26.4, floorH + 0.65, cz + 11, 0.9, 1.1, d - 22, accentMat);

    addPlazaWall(d3X, floorH * 2 + 0.65, cz - d / 2 + 0.4, d3W, 1.1, 0.8, accentMat);
    addPlazaWall(d3X, floorH * 2 + 0.65, cz + d / 2 - 0.4, d3W, 1.1, 0.8, accentMat);
    addPlazaWall(cx - w / 2 + 0.4, floorH * 2 + 0.65, cz, 0.8, 1.1, d, accentMat);
    addPlazaWall(cx + 38, floorH * 2 + 0.65, cz + d / 2 - 0.4, 24, 1.1, 0.8, accentMat);
    addPlazaWall(cx + w / 2 - 0.4, floorH * 2 + 0.65, cz + 28, 0.8, 1.1, 22, accentMat);
    addPlazaWall(cx + 26.4, floorH * 2 + 0.65, cz - 11, 0.9, 1.1, d - 22, accentMat);

    const mpSignTex = createSignTexture('MEGA SKY PLAZA 3F', '#ea580c', '#ffffff', '#fef08a', anisotropy);
    const mpSignMat = new THREE.MeshStandardMaterial({ map: mpSignTex, roughness: 0.35 });
    const mpSign = new THREE.Mesh(new THREE.BoxGeometry(22, 3.2, 0.7), mpSignMat);
    mpSign.position.set(cx, floorH * 2 + 2.2, cz + d / 2 + 0.5);
    plazaGroup.add(mpSign);
    registerOccluder(mpSign, mpSignMat, false);

    scene.add(plazaGroup);

    // Wide 16m Internal Ramps (1F->2F West bay, 2F->3F East bay)
    addSolidEasedRampZ({
      cx: cx - 37, z0: cz + 32, y0: 0.18, z1: cz - 18, y1: floorH,
      width: 16, segs: 16, mat: sharedRampMat, sideDeckMat: wallMat, thickness: 2.6,
    });
    addSolidEasedRampZ({
      cx: cx + 37, z0: cz - 24, y0: floorH, z1: cz + 18, y1: floorH * 2,
      width: 16, segs: 16, mat: sharedRampMat, sideDeckMat: wallMat, thickness: 2.6,
    });

    // Huge 3F Rooftop Sky-Jump Ramp launching South across Central Grand Highway!
    addJumpRamp(cx - 10, cz + d / 2 - 9, 0, floorH * 2, 1.15);

    // Fun smashables inside Mega Sky Plaza on 1F, 2F, 3F!
    spawnProp('glassPanel', cx - 3, cz + d / 2, 0, 0.22);
    spawnProp('glassPanel', cx + 3, cz + d / 2, 0, 0.22);
    for (const dx of [-18, -6, 6, 18]) {
      spawnProp('rack', cx + dx, cz - 16, 0, 0.22);
      spawnProp('crate', cx + dx, cz + 12, 0, floorH + 0.04);
      spawnProp('cone', cx + dx, cz - 8, 0, floorH * 2 + 0.04);
    }
    spawnProp('parkedCar', cx - 14, cz + 16, Math.PI / 2, floorH + 0.04);
    spawnProp('parkedCar', cx + 10, cz - 18, 0, floorH * 2 + 0.04);

    occluders.push({
      id: 'mega_sky_plaza',
      name: '메가 스카이 플라자',
      bounds: { minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: 0, maxY: floorH * 2 + 4, minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1 },
      interiorBounds: { minX: cx - w / 2, maxX: cx + w / 2, minY: -0.5, maxY: floorH * 2 - 0.8, minZ: cz - d / 2, maxZ: cz + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  }

  // ============================================================
  // 8. NEW HUGE ENTERABLE BUILDING #4: GRAND TOWER GARAGE (4F · 15m SKY JUMP!)
  //    Center: (220, -60), Size: 96m x 74m, 4 Floors (0 -> 5.0 -> 10.0 -> 15.0m)
  // ============================================================
  {
    const cx = 220;
    const cz = -60;
    const w = 96;
    const d = 74;
    const floorH = 5.0;

    minimapRects.push({ x: cx, z: cz, w, d, label: 'GRAND TOWER 4F', kind: 'parking' });

    const towerGroup = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78, flatShading: true });
    fadeMaterials.push(concreteMat);
    const blueTrimMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45, flatShading: true });
    fadeMaterials.push(blueTrimMat);
    const deckMat = new THREE.MeshStandardMaterial({ map: parkFloorTex, color: 0xe0f2fe, roughness: 0.78 });
    fadeMaterials.push(deckMat);

    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.28, d),
      new THREE.MeshStandardMaterial({ map: parkFloorTex, color: 0xffffff, roughness: 0.84 }),
    );
    floorMesh.position.set(cx, 0.08, cz);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    addStaticBoxCollider(cx, 0.0, cz, w / 2, 0.22, d / 2, 0, false);

    const addTowerWall = (wx: number, wy: number, wz: number, ww: number, wh: number, wd: number, mat = concreteMat) => {
      const mMat = mat.clone();
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), mMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      towerGroup.add(m);
      addStaticBoxCollider(wx, wy, wz, ww / 2, wh / 2, wd / 2);
      registerOccluder(m, mMat, false);
    };

    // Wide 22m Ground Portals on South, West & North walls
    addTowerWall(cx - 31, 2.0, cz + d / 2, 34, 4.0, 1.8);
    addTowerWall(cx + 31, 2.0, cz + d / 2, 34, 4.0, 1.8);
    addTowerWall(cx - 31, 2.0, cz - d / 2, 34, 4.0, 1.8);
    addTowerWall(cx + 31, 2.0, cz - d / 2, 34, 4.0, 1.8);
    addTowerWall(cx - w / 2, 2.0, cz - 22, 1.8, 4.0, 30);
    addTowerWall(cx - w / 2, 2.0, cz + 22, 1.8, 4.0, 30);
    addTowerWall(cx + w / 2, 2.0, cz, 1.8, 4.0, d);

    // Helper for floors 2F (west ramp), 3F (east ramp), 4F (west ramp)
    const addGarageLevel = (levelIdx: number, rampOnWest: boolean) => {
      const fy = floorH * levelIdx;
      const deckW = 72;
      const deckX = rampOnWest ? cx + 12 : cx - 12;

      const dMat = deckMat.clone();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.7, d), dMat);
      deck.position.set(deckX, fy - 0.35, cz);
      deck.receiveShadow = true;
      towerGroup.add(deck);
      addStaticBoxCollider(deckX, fy - 0.85, cz, deckW / 2, 0.85, d / 2, 0, false);
      registerOccluder(deck, dMat, true);
      ceilingBoxes.push({ minX: deckX - deckW / 2, maxX: deckX + deckW / 2, minY: fy - 0.85, maxY: fy, minZ: cz - d / 2, maxZ: cz + d / 2 });

      // Landing connecting ramp crest cleanly to floor deck
      const landX = rampOnWest ? cx - 36 : cx + 36;
      const landZ = rampOnWest ? cz - 26 : cz + 26;
      const lMat = deckMat.clone();
      const land = new THREE.Mesh(new THREE.BoxGeometry(24, 0.7, 22), lMat);
      land.position.set(landX, fy - 0.35, landZ);
      land.receiveShadow = true;
      towerGroup.add(land);
      addStaticBoxCollider(landX, fy - 0.85, landZ, 12, 0.85, 11, 0, false);
      registerOccluder(land, lMat, true);
      ceilingBoxes.push({ minX: landX - 12, maxX: landX + 12, minY: fy - 0.85, maxY: fy, minZ: landZ - 11, maxZ: landZ + 11 });

      // Perimeter safety curbs (leaving 4F South jump zone open!)
      addTowerWall(deckX, fy + 0.65, cz - d / 2 + 0.4, deckW, 1.1, 0.8, blueTrimMat);
      if (levelIdx < 3) {
        addTowerWall(deckX, fy + 0.65, cz + d / 2 - 0.4, deckW, 1.1, 0.8, blueTrimMat);
      } else {
        addTowerWall(cx + 22, fy + 0.65, cz + d / 2 - 0.4, 34, 1.1, 0.8, blueTrimMat);
      }
      addTowerWall(rampOnWest ? cx + w / 2 - 0.4 : cx - w / 2 + 0.4, fy + 0.65, cz, 0.8, 1.1, d, blueTrimMat);
      addTowerWall(landX, fy + 0.65, rampOnWest ? cz - d / 2 + 0.4 : cz + d / 2 - 0.4, 24, 1.1, 0.8, blueTrimMat);
      addTowerWall(rampOnWest ? cx - 24.4 : cx + 24.4, fy + 0.65, rampOnWest ? cz + 11 : cz - 11, 0.9, 1.1, d - 22, blueTrimMat);

      // Smooth 16m Wide Ramp up to this floor
      addSolidEasedRampZ({
        cx: rampOnWest ? cx - 35 : cx + 35,
        z0: rampOnWest ? cz + 28 : cz - 28,
        y0: fy - floorH + (levelIdx === 1 ? 0.18 : 0),
        z1: rampOnWest ? cz - 16 : cz + 16,
        y1: fy,
        width: 16,
        segs: 16,
        mat: sharedRampMat,
        sideDeckMat: concreteMat,
        thickness: 2.6,
      });
    };

    addGarageLevel(1, true);   // 2F (5.0m) via West ramp
    addGarageLevel(2, false);  // 3F (10.0m) via East ramp
    addGarageLevel(3, true);   // 4F Rooftop (15.0m!) via West ramp

    // 15m-High 4F Rooftop Mega Jump Ramp!
    addJumpRamp(cx - 10, cz + d / 2 - 9, 0, floorH * 3, 1.15);

    const gtSignTex = createSignTexture('GRAND TOWER 4F · SKY JUMP', '#0369a1', '#ffffff', '#facc15', anisotropy);
    const gtSignMat = new THREE.MeshStandardMaterial({ map: gtSignTex, roughness: 0.35 });
    const gtSign = new THREE.Mesh(new THREE.BoxGeometry(24, 3.2, 0.7), gtSignMat);
    gtSign.position.set(cx, floorH * 2 + 2.2, cz + d / 2 + 0.5);
    towerGroup.add(gtSign);
    registerOccluder(gtSign, gtSignMat, false);

    scene.add(towerGroup);

    spawnProp('parkingBarrier', cx, cz + d / 2 + 1.8, 0, 0.22);
    spawnProp('parkedCar', cx + 10, cz - 12, 0, 0.22);
    spawnProp('parkedCar', cx + 8, cz + 10, Math.PI, floorH + 0.04);
    spawnProp('parkedCar', cx - 8, cz - 10, 0, floorH * 2 + 0.04);
    spawnProp('barrel', cx - 18, cz + 12, 0, floorH * 3 + 0.04);

    occluders.push({
      id: 'grand_tower_garage',
      name: '그랜드 4층 타워 주차장',
      bounds: { minX: cx - w / 2 - 1, maxX: cx + w / 2 + 1, minY: 0, maxY: floorH * 3 + 4, minZ: cz - d / 2 - 1, maxZ: cz + d / 2 + 1 },
      interiorBounds: { minX: cx - w / 2, maxX: cx + w / 2, minY: -0.5, maxY: floorH * 3 - 0.8, minZ: cz - d / 2, maxZ: cz + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  }

  // ============================================================
  // 9. LANDSCAPED CENTRAL PARK (SE: 62, 57) & EAST BOTANICAL PARK (220, 57)
  // ============================================================
  {
    const cx = 62;
    const cz = 57;
    minimapRects.push({ x: cx, z: cz, w: 78, d: 68, label: 'CENTRAL PARK', kind: 'park' });

    const pathMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85, flatShading: true }),
      shaderUniforms,
    );
    const stoneMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.82, flatShading: true }),
      shaderUniforms,
    );
    const woodMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.78, flatShading: true }),
      shaderUniforms,
    );
    const gazeboRoofMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.65, flatShading: true }),
      shaderUniforms,
    );
    const parkWaterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.3 });

    const addParkPath = (x: number, z: number, pw: number, pd: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.14, pd), pathMat);
      m.position.set(x, 0.08, z);
      m.receiveShadow = true;
      scene.add(m);
    };
    addParkPath(cx, cz - 24, 62, 4.6);
    addParkPath(cx, cz + 24, 62, 4.6);
    addParkPath(cx - 28, cz, 4.6, 52);
    addParkPath(cx + 28, cz, 4.6, 52);
    addParkPath(cx, cz, 64, 4.2);
    addParkPath(cx, cz, 4.2, 56);

    // Central Tiered Stone Fountain Plaza (cx, cz)
    const plazaRing = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.8, 0.18, 24), pathMat);
    plazaRing.position.set(cx, 0.09, cz);
    plazaRing.receiveShadow = true;
    const ftnBasin = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 5.2, 0.75, 20), stoneMat);
    ftnBasin.position.set(cx, 0.42, cz);
    ftnBasin.castShadow = true;
    const ftnPool = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.78, 20), parkWaterMat);
    ftnPool.position.set(cx, 0.45, cz);
    const ftnStem = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 2.8, 12), stoneMat);
    ftnStem.position.set(cx, 1.5, cz);
    const ftnTier1 = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 1.1, 0.45, 16), stoneMat);
    ftnTier1.position.set(cx, 2.2, cz);
    const ftnTier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 0.6, 0.35, 14), stoneMat);
    ftnTier2.position.set(cx, 3.2, cz);
    const ftnJet = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.2, 10), parkWaterMat);
    ftnJet.position.set(cx, 3.9, cz);
    scene.add(plazaRing, ftnBasin, ftnPool, ftnStem, ftnTier1, ftnTier2, ftnJet);
    addStaticBoxCollider(cx, 1.2, cz, 3.6, 1.4, 3.6, 0, true);

    // Wooden Park Gazebo Pavilion (NE quadrant of Central Park)
    const addParkGazebo = (gx: number, gz: number) => {
      const gy = terrainTriangleY(gx, gz);
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.8, 0.4, 8), woodMat);
      deck.position.set(gx, gy + 0.2, gz);
      deck.receiveShadow = true;
      scene.add(deck);
      for (const ang of [0.39, 1.96, 3.53, 5.1]) {
        const px = gx + Math.cos(ang) * 3.5;
        const pz = gz + Math.sin(ang) * 3.5;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.4, 8), woodMat);
        post.position.set(px, gy + 1.9, pz);
        post.castShadow = true;
        scene.add(post);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(5.3, 2.3, 8), gazeboRoofMat);
      roof.position.set(gx, gy + 4.7, gz);
      roof.castShadow = true;
      scene.add(roof);
      spawnProp('bench', gx, gz - 1.2, 0, gy + 0.4);
    };
    addParkGazebo(cx + 16, cz - 14);

    // Stone-Rimmed Park Pond with Wooden Footbridge & Lily Pads (West side)
    const pondX = cx - 15;
    const pondZ = cz - 4;
    const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 11.0, 0.36, 20), stoneMat);
    pondRim.position.set(pondX, 0.14, pondZ);
    const pondWater = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.6, 0.38, 20), parkWaterMat);
    pondWater.position.set(pondX, 0.08, pondZ);
    scene.add(pondRim, pondWater);
    addStaticBoxCollider(pondX, 0.0, pondZ, 10.2, 0.18, 10.2, 0, false);

    const bridgeWalk = new THREE.Mesh(new THREE.BoxGeometry(19, 0.42, 3.6), woodMat);
    bridgeWalk.position.set(pondX, 0.78, pondZ);
    bridgeWalk.castShadow = true;
    scene.add(bridgeWalk);
    addStaticBoxCollider(pondX, 0.52, pondZ, 9.5, 0.48, 1.8, 0, false);
    for (const [lx, lz] of [[-4, -5], [4, -6], [-3, 5], [5, 4]]) {
      const lily = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 0.75, 0.06, 10),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.75 }),
      );
      lily.position.set(pondX + lx, 0.28, pondZ + lz);
      scene.add(lily);
    }

    // Basketball Court (SE Quadrant)
    const courtX = cx + 15;
    const courtZ = cz + 14;
    const courtTex = createCourtTexture(anisotropy);
    const court = new THREE.Mesh(
      new THREE.BoxGeometry(22, 0.16, 13),
      new THREE.MeshStandardMaterial({ map: courtTex, color: 0xffffff, roughness: 0.78 }),
    );
    court.position.set(courtX, 0.08, courtZ);
    court.receiveShadow = true;
    scene.add(court);
    addStaticBoxCollider(courtX, 0.0, courtZ, 11, 0.16, 6.5, 0, false);
    spawnProp('hoop', courtX - 10.0, courtZ, Math.PI / 2, 0.16);
    spawnProp('hoop', courtX + 10.0, courtZ, -Math.PI / 2, 0.16);

    // Park Perimeter Entrances, Flower Beds, Benches, Park Lamps & Lush Trees
    for (const [fx, fz] of [
      [cx - 28, cz - 30], [cx + 28, cz - 30], [cx - 28, cz + 30], [cx + 28, cz + 30],
    ]) {
      spawnProp('fence', fx, fz, 0);
      spawnProp('flowerBed', fx, fz + (fz < cz ? 4 : -4), 0);
    }
    for (const [bx, bz, rot] of [
      [cx - 10, cz + 21, 0], [cx + 10, cz - 21, Math.PI], [cx - 25, cz + 12, Math.PI / 2],
    ] as [number, number, number][]) {
      spawnProp('bench', bx, bz, rot);
    }
    for (const [lx, lz] of [
      [cx - 12, cz - 24], [cx + 12, cz - 24], [cx - 12, cz + 24], [cx + 12, cz + 24],
    ]) {
      spawnProp('lamp', lx, lz, 0);
    }
    for (const [tx, tz, k] of [
      [cx - 26, cz - 20, 'treeRound'], [cx - 26, cz + 18, 'treePine'],
      [cx + 27, cz - 22, 'treePine'], [cx + 29, cz + 2, 'treeRound'],
      [cx + 27, cz + 23, 'treeRound'], [cx - 15, cz + 16, 'treeRound'],
      [cx + 4, cz - 14, 'treePine'], [cx - 6, cz - 18, 'treeRound'],
    ] as [number, number, 'treePine' | 'treeRound'][]) {
      spawnProp(k, tx, tz, Math.random() * Math.PI * 2);
    }

    // Landscaped East Botanical Park (220, 57) replacing empty field
    const ex = 220;
    const ez = 57;
    minimapRects.push({ x: ex, z: ez, w: 96, d: 68, label: 'EAST PARK', kind: 'park' });
    addParkPath(ex, ez, 76, 4.4);
    addParkPath(ex, ez, 4.4, 52);
    addParkGazebo(ex - 22, ez - 14);
    const ePond = new THREE.Mesh(new THREE.CylinderGeometry(9.0, 9.5, 0.36, 18), stoneMat);
    ePond.position.set(ex + 18, 0.14, ez - 6);
    const eWater = new THREE.Mesh(new THREE.CylinderGeometry(8.1, 8.1, 0.38, 18), parkWaterMat);
    eWater.position.set(ex + 18, 0.08, ez - 6);
    scene.add(ePond, eWater);
    for (const [bx, bz] of [[ex - 12, ez + 8], [ex + 10, ez + 14], [ex - 28, ez + 16]]) {
      spawnProp('flowerBed', bx, bz, 0);
      spawnProp('bench', bx + 4, bz, 0);
    }
    for (const [tx, tz, k] of [
      [ex - 34, ez - 18, 'treePine'], [ex - 30, ez + 20, 'treeRound'],
      [ex + 32, ez - 18, 'treeRound'], [ex + 32, ez + 18, 'treePine'],
      [ex, ez - 20, 'treeRound'], [ex, ez + 20, 'treePine'],
    ] as [number, number, 'treePine' | 'treeRound'][]) {
      spawnProp(k, tx, tz, Math.random() * Math.PI * 2);
    }
  }

  // ============================================================
  // 10. ARCHITECTURAL BUILDINGS ACROSS ALL URBAN SECTORS (HIGH-DENSITY!)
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
    style?: ArchitecturalStyle;
    hasAwning?: boolean;
    hasHelipad?: boolean;
    hasSpire?: boolean;
    setbackTier?: boolean;
  }) => {
    const {
      id, x, z, w, d, h, bodyColor, accentColor,
      style = 'curtain_wall', hasAwning, hasHelipad, hasSpire, setbackTier,
    } = opts;
    const baseY = groundHeightAt(x, z);
    minimapRects.push({ x, z, w, d, kind: 'building' });

    const group = new THREE.Group();
    const fadeMaterials: THREE.MeshStandardMaterial[] = [];
    const mkMat = (col: number, r = 0.6, m = 0.12) => {
      const mat = applyBrunoSimonLighting(
        new THREE.MeshStandardMaterial({ color: col, roughness: r, metalness: m }),
        shaderUniforms,
      );
      fadeMaterials.push(mat);
      return mat;
    };

    const hexStr = `#${bodyColor.toString(16).padStart(6, '0')}`;
    const facadeTex = createBuildingFacadeTexture(
      hexStr,
      style === 'curtain_wall' ? '#2563eb' : '#38bdf8',
      anisotropy,
      Math.max(2, Math.round(w / 10)),
      Math.max(2, Math.round(h / 10)),
      style,
    );
    const mainMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({
        map: facadeTex,
        color: 0xffffff,
        roughness: style === 'curtain_wall' ? 0.36 : 0.62,
        metalness: style === 'curtain_wall' ? 0.24 : 0.08,
      }),
      shaderUniforms,
    );
    fadeMaterials.push(mainMat);

    const accMat = mkMat(accentColor, 0.38, 0.26);
    const trimMat = mkMat(0x1e293b, 0.5, 0.45);
    const stoneMat = mkMat(0xd6d3d1, 0.72, 0.05);
    const lobbyGlassMat = mkMat(0x7dd3fc, 0.14, 0.35);

    const embed = 6.0;
    const lowerH = setbackTier ? h * 0.64 : h;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w, lowerH + embed, d), mainMat);
    hull.position.set(x, baseY + (lowerH - embed) / 2, z);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);
    registerOccluder(hull, mainMat, false);

    // Architectural Style Structural Detailing (pilaster fins, balconies, podium colonnades)
    if (style === 'art_deco' || style === 'masonry') {
      // Corner pilaster columns + projecting intermediate cornice belt
      for (const cx of [-w * 0.48, w * 0.48]) {
        for (const cz of [-d * 0.48, d * 0.48]) {
          const pilaster = new THREE.Mesh(new THREE.BoxGeometry(1.4, lowerH, 1.4), stoneMat.clone());
          pilaster.position.set(x + cx, baseY + lowerH * 0.5, z + cz);
          group.add(pilaster);
        }
      }
      const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.8, d + 0.8), stoneMat.clone());
      belt.position.set(x, baseY + lowerH - 0.4, z);
      group.add(belt);
    } else if (style === 'residential' && h >= 18) {
      // Projecting horizontal balcony slabs every ~7m
      for (let by = 7.0; by < lowerH - 2; by += 7.0) {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.35, d + 1.2), stoneMat.clone());
        slab.position.set(x, baseY + by, z);
        group.add(slab);
      }
    }

    if (setbackTier) {
      const upperMat = mainMat.clone();
      const upperH = h * 0.4;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, upperH, d * 0.7), upperMat);
      upper.position.set(x, baseY + lowerH + upperH / 2 - 0.5, z);
      upper.castShadow = true;
      group.add(upper);
      registerOccluder(upper, upperMat, false);
    }

    // Retail Ground Floor Podium & Glazed Entrance Lobby
    const lobbyBandMat = trimMat.clone();
    const lobbyBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 4.0, d + 0.35), lobbyBandMat);
    lobbyBand.position.set(x, baseY + 2.0, z);
    const lobbyDoor = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 3.0, d + 0.48), lobbyGlassMat);
    lobbyDoor.position.set(x, baseY + 1.5, z);
    group.add(lobbyBand, lobbyDoor);

    // Rooftop Parapet Crown + HVAC Mechanical Penthouse
    const crownW = w * (setbackTier ? 0.62 : 0.88);
    const crownD = d * (setbackTier ? 0.62 : 0.88);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(crownW, 2.0, crownD), accMat.clone());
    crown.position.set(x, baseY + h + 0.8, z);
    crown.castShadow = true;
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(crownW * 0.35, 1.8, crownD * 0.35), stoneMat.clone());
    hvac.position.set(x - crownW * 0.2, baseY + h + 2.4, z - crownD * 0.15);
    group.add(crown, hvac);

    if (hasHelipad) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.22, w * 0.22, 0.22, 16), trimMat);
      pad.position.set(x + crownW * 0.15, baseY + h + 1.9, z + crownD * 0.1);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.2, 0.25, 0.45), mkMat(0xfacc15, 0.4));
      hBar.position.set(x + crownW * 0.15, baseY + h + 1.95, z + crownD * 0.1);
      group.add(pad, hBar);
    }
    if (hasSpire || h >= 44) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 9.5, 8), trimMat);
      mast.position.set(x, baseY + h + 6.4, z);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 }),
      );
      beacon.position.set(x, baseY + h + 11.4, z);
      group.add(mast, beacon);
    }
    if (hasAwning) {
      const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.42, 3.0), accMat);
      awning.position.set(x, baseY + 4.1, z + d / 2 + 1.3);
      awning.rotation.x = 0.22;
      group.add(awning);
    }

    scene.add(group);
    addStaticBoxCollider(x, baseY + (h - embed) / 2, z, w / 2, (h + embed) / 2 + 0.8, d / 2);

    occluders.push({
      id,
      name: id,
      bounds: { minX: x - w / 2, maxX: x + w / 2, minY: baseY - 2, maxY: baseY + h + 3, minZ: z - d / 2, maxZ: z + d / 2 },
      fadeMaterials,
      currentOpacity: 1,
      targetOpacity: 1,
    });
  };

  // High-Density Multi-District City Buildings across ALL sectors (-520..+520, -500..+520)
  const cityBuildings: Parameters<typeof addCityBuilding>[0][] = [
    // 1) Central & Mid-North Skyline (z = -175..-270)
    { id: 'sky_n1', x: -62, z: -172, w: 36, d: 30, h: 66, bodyColor: 0x94a3b8, accentColor: 0x2563eb, style: 'curtain_wall', hasHelipad: true, setbackTier: true },
    { id: 'sky_n2', x: 62, z: -172, w: 36, d: 30, h: 74, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall', hasHelipad: true, hasSpire: true, setbackTier: true },
    { id: 'sky_n3', x: -62, z: -252, w: 40, d: 34, h: 52, bodyColor: 0xd9a773, accentColor: 0xc2410c, style: 'art_deco', hasAwning: true, setbackTier: true },
    { id: 'sky_n4', x: 62, z: -252, w: 40, d: 34, h: 58, bodyColor: 0xe2c7b8, accentColor: 0xbe123c, style: 'art_deco', hasAwning: true, hasHelipad: true },
    { id: 'sky_n5', x: -34, z: -212, w: 26, d: 24, h: 42, bodyColor: 0xc4b5fd, accentColor: 0x6d28d9, style: 'residential' },
    { id: 'sky_n6', x: 34, z: -212, w: 26, d: 24, h: 46, bodyColor: 0xcbd5e1, accentColor: 0x0f766e, style: 'masonry', hasAwning: true },

    // 2) West Metro & Mid-West Corporate Blocks (x = -155..-290)
    { id: 'w_mid_1', x: -180, z: -182, w: 40, d: 34, h: 68, bodyColor: 0xcbd5e1, accentColor: 0x10b981, style: 'curtain_wall', hasHelipad: true, setbackTier: true },
    { id: 'w_mid_2', x: -260, z: -182, w: 38, d: 34, h: 48, bodyColor: 0xd8b4a0, accentColor: 0xb45309, style: 'masonry', hasAwning: true },
    { id: 'w_mid_3', x: -185, z: -260, w: 38, d: 32, h: 54, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall', setbackTier: true },
    { id: 'w_mid_4', x: -265, z: -260, w: 36, d: 32, h: 38, bodyColor: 0xe2e8f0, accentColor: 0x3b82f6, style: 'residential' },
    { id: 'w_arena', x: -215, z: 58, w: 68, d: 52, h: 28, bodyColor: 0xfef3c7, accentColor: 0xf97316, style: 'art_deco', hasAwning: true, hasHelipad: true },
    { id: 'w_hotel', x: -275, z: 58, w: 32, d: 44, h: 44, bodyColor: 0xcbd5e1, accentColor: 0x2563eb, style: 'residential', setbackTier: true },

    // 3) Outer West Highlands Urban District (x = -360..-505)
    { id: 'w_out_1', x: -385, z: -58, w: 44, d: 40, h: 58, bodyColor: 0xcbd5e1, accentColor: 0x7c3aed, style: 'curtain_wall', setbackTier: true },
    { id: 'w_out_2', x: -468, z: -58, w: 42, d: 40, h: 44, bodyColor: 0xd6b89c, accentColor: 0xd97706, style: 'masonry', hasAwning: true },
    { id: 'w_out_3', x: -385, z: 56, w: 44, d: 38, h: 42, bodyColor: 0xfecdd3, accentColor: 0xdc2626, style: 'residential', hasAwning: true },
    { id: 'w_out_4', x: -468, z: 56, w: 42, d: 38, h: 32, bodyColor: 0xd1fae5, accentColor: 0x059669, style: 'masonry' },
    { id: 'w_out_5', x: -385, z: -185, w: 44, d: 38, h: 50, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall', setbackTier: true },
    { id: 'w_out_6', x: -472, z: -185, w: 40, d: 36, h: 36, bodyColor: 0xfde68a, accentColor: 0xb45309, style: 'art_deco' },
    { id: 'w_out_7', x: -385, z: -262, w: 42, d: 34, h: 40, bodyColor: 0xe2e8f0, accentColor: 0x4f46e5, style: 'residential' },
    { id: 'w_out_8', x: -472, z: -262, w: 40, d: 34, h: 28, bodyColor: 0x94a3b8, accentColor: 0x0f172a, style: 'industrial' },

    // 4) East Metro & Mid-East Financial District (x = +155..+290)
    { id: 'e_mid_1', x: 180, z: -182, w: 42, d: 36, h: 78, bodyColor: 0x94a3b8, accentColor: 0x0ea5e9, style: 'curtain_wall', hasHelipad: true, hasSpire: true, setbackTier: true },
    { id: 'e_mid_2', x: 260, z: -182, w: 38, d: 34, h: 54, bodyColor: 0xe9d5ff, accentColor: 0x7c3aed, style: 'art_deco', setbackTier: true },
    { id: 'e_mid_3', x: 185, z: -260, w: 38, d: 32, h: 56, bodyColor: 0xdbeafe, accentColor: 0x2563eb, style: 'curtain_wall', hasHelipad: true },
    { id: 'e_mid_4', x: 265, z: -260, w: 36, d: 32, h: 40, bodyColor: 0xfde68a, accentColor: 0xd97706, style: 'masonry', hasAwning: true },
    { id: 'e_mall', x: 278, z: 58, w: 34, d: 44, h: 38, bodyColor: 0xe2e8f0, accentColor: 0x16a34a, style: 'residential', setbackTier: true },

    // 5) Outer East Commercial & Residential Blocks (x = +360..+505)
    { id: 'e_out_1', x: 385, z: -58, w: 46, d: 40, h: 64, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall', hasHelipad: true, setbackTier: true },
    { id: 'e_out_2', x: 468, z: -58, w: 42, d: 40, h: 46, bodyColor: 0xfed7aa, accentColor: 0xea580c, style: 'art_deco', hasAwning: true },
    { id: 'e_out_3', x: 385, z: 56, w: 42, d: 38, h: 44, bodyColor: 0xfef08a, accentColor: 0xca8a04, style: 'residential', hasAwning: true },
    { id: 'e_out_4', x: 468, z: 56, w: 40, d: 38, h: 34, bodyColor: 0xd6d3d1, accentColor: 0x334155, style: 'masonry' },
    { id: 'e_out_5', x: 385, z: -185, w: 42, d: 38, h: 52, bodyColor: 0xcbd5e1, accentColor: 0x0284c7, style: 'curtain_wall', setbackTier: true },
    { id: 'e_out_6', x: 472, z: -185, w: 40, d: 36, h: 38, bodyColor: 0xfecdd3, accentColor: 0xe11d48, style: 'residential' },
    { id: 'e_out_7', x: 385, z: -262, w: 42, d: 34, h: 42, bodyColor: 0xe2e8f0, accentColor: 0x10b981, style: 'art_deco' },
    { id: 'e_out_8', x: 472, z: -262, w: 40, d: 34, h: 30, bodyColor: 0x94a3b8, accentColor: 0xf97316, style: 'industrial' },

    // 6) Uptown Foothills & North Horizon Blocks (z = -380..-485, spanning x = -470..+470)
    { id: 'up_1', x: -64, z: -395, w: 38, d: 34, h: 40, bodyColor: 0xfed7aa, accentColor: 0xea580c, style: 'masonry', hasAwning: true },
    { id: 'up_2', x: 64, z: -395, w: 38, d: 34, h: 46, bodyColor: 0xe0f2fe, accentColor: 0x0284c7, style: 'curtain_wall', hasHelipad: true },
    { id: 'up_3', x: -64, z: -475, w: 36, d: 32, h: 34, bodyColor: 0xe2e8f0, accentColor: 0x6366f1, style: 'residential' },
    { id: 'up_4', x: 64, z: -475, w: 36, d: 32, h: 36, bodyColor: 0xfde68a, accentColor: 0xd97706, style: 'art_deco' },
    { id: 'up_5', x: -185, z: -395, w: 42, d: 34, h: 42, bodyColor: 0xfce7f3, accentColor: 0xdb2777, style: 'residential', setbackTier: true },
    { id: 'up_6', x: -265, z: -395, w: 36, d: 32, h: 30, bodyColor: 0xd6d3d1, accentColor: 0x475569, style: 'masonry' },
    { id: 'up_7', x: -220, z: -475, w: 44, d: 32, h: 34, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall' },
    { id: 'up_8', x: 185, z: -395, w: 42, d: 34, h: 44, bodyColor: 0xdcfce7, accentColor: 0x16a34a, style: 'curtain_wall', hasHelipad: true },
    { id: 'up_9', x: 265, z: -395, w: 36, d: 32, h: 32, bodyColor: 0xfecdd3, accentColor: 0xe11d48, style: 'art_deco' },
    { id: 'up_10', x: 220, z: -475, w: 44, d: 32, h: 36, bodyColor: 0xe2e8f0, accentColor: 0x2563eb, style: 'residential' },
    { id: 'up_11', x: -390, z: -395, w: 40, d: 34, h: 34, bodyColor: 0xfef3c7, accentColor: 0xd97706, style: 'masonry' },
    { id: 'up_12', x: -472, z: -395, w: 38, d: 32, h: 28, bodyColor: 0x94a3b8, accentColor: 0x0ea5e9, style: 'industrial' },
    { id: 'up_13', x: -430, z: -475, w: 46, d: 32, h: 30, bodyColor: 0xcbd5e1, accentColor: 0x3b82f6, style: 'residential' },
    { id: 'up_14', x: 390, z: -395, w: 40, d: 34, h: 36, bodyColor: 0xe2e8f0, accentColor: 0x2563eb, style: 'art_deco' },
    { id: 'up_15', x: 472, z: -395, w: 38, d: 32, h: 30, bodyColor: 0xfed7aa, accentColor: 0xc2410c, style: 'masonry' },
    { id: 'up_16', x: 430, z: -475, w: 46, d: 32, h: 32, bodyColor: 0xbae6fd, accentColor: 0x0284c7, style: 'curtain_wall' },

    // 7) Harbor Island Port District, Resort Hotels, Warehouses & Coastal Lighthouse (z = 325..530)
    { id: 'port_wh1', x: -115, z: 365, w: 54, d: 32, h: 18, bodyColor: 0x64748b, accentColor: 0x0284c7, style: 'industrial' },
    { id: 'port_wh2', x: -115, z: 420, w: 54, d: 32, h: 18, bodyColor: 0x94a3b8, accentColor: 0xf97316, style: 'industrial' },
    { id: 'port_wh3', x: -320, z: 365, w: 56, d: 34, h: 20, bodyColor: 0x475569, accentColor: 0xfacc15, style: 'industrial' },
    { id: 'port_wh4', x: -320, z: 420, w: 56, d: 34, h: 22, bodyColor: 0x64748b, accentColor: 0xea580c, style: 'industrial' },
    { id: 'port_tw1', x: 115, z: 365, w: 38, d: 34, h: 48, bodyColor: 0xe0f2fe, accentColor: 0x0ea5e9, style: 'curtain_wall', hasHelipad: true, setbackTier: true },
    { id: 'port_tw2', x: 115, z: 425, w: 38, d: 34, h: 36, bodyColor: 0xfef3c7, accentColor: 0xd97706, style: 'residential', hasAwning: true },
    { id: 'port_tw3', x: 320, z: 425, w: 40, d: 34, h: 38, bodyColor: 0xdbeafe, accentColor: 0x2563eb, style: 'art_deco', setbackTier: true },
    { id: 'port_s1', x: -115, z: 535, w: 48, d: 32, h: 28, bodyColor: 0xcbd5e1, accentColor: 0x0284c7, style: 'residential' },
    { id: 'port_s2', x: 115, z: 535, w: 48, d: 32, h: 32, bodyColor: 0xfde68a, accentColor: 0xea580c, style: 'masonry', hasAwning: true },
    { id: 'lighthouse', x: 350, z: 350, w: 14, d: 14, h: 40, bodyColor: 0xf8fafc, accentColor: 0xef4444, style: 'art_deco', hasHelipad: true },
  ];

  for (const b of cityBuildings) {
    addCityBuilding(b);
  }

  // ============================================================
  // 11. STUNT YARD, CAR-CARRIER TRUCKS & OUTER DISTRICT STRUCTURES
  // ============================================================
  {
    // Standalone ground/sidewalk jump ramps removed cleanly;
    // multi-story rooftop jumps (Park P1 3F, Mega Sky Plaza 3F, Grand Tower 4F) + Car-Carrier Trucks provide intentional launches!

    // 3 Well-spaced Car-Carrier Trucks oriented STRICTLY WITH RIGHT-HAND TRAFFIC!
    // (+Z forward -> +PI/2 faces +X East, -PI/2 faces -X West, PI faces -Z North, 0 faces +Z South)
    addCarCarrierTruck(8.6, -64, Math.PI);        // Central Ave Northbound (-Z)
    addCarCarrierTruck(-84, -8.6, -Math.PI / 2);  // Central Hwy Westbound (-X)
    addCarCarrierTruck(88, 293.4, Math.PI / 2);   // Harbor Island Port Blvd Eastbound (+X)

    spawnProp('gasCanopy', -38, 36, 0);
    spawnProp('gasCanopy', 64, 340, 0);
    spawnProp('gasCanopy', -348, -32, 0);
    spawnProp('gasCanopy', 348, -32, 0);
    spawnProp('gasCanopy', -180, -346, 0);
    spawnProp('gasCanopy', 180, -346, 0);
    spawnProp('billboard', -34, -104, 0);
    spawnProp('billboard', 34, -104, 0);
    spawnProp('billboard', -104, -34, Math.PI / 2);
    spawnProp('billboard', 165, 96, 0);
    spawnProp('billboard', -345, -104, 0);
    spawnProp('billboard', 345, -104, 0);
    spawnProp('billboard', -150, -335, 0);
    spawnProp('billboard', 150, -335, 0);
    spawnProp('billboard', -150, 305, 0);
    spawnProp('billboard', 150, 305, 0);
    spawnProp('waterTower', -84, 34, 0);
    spawnProp('waterTower', 280, 40, 0);
    spawnProp('waterTower', -360, 22, 0);
    spawnProp('waterTower', -420, -355, 0);
    spawnProp('waterTower', 420, -355, 0);
    spawnProp('brickWall', -58, 72, 0);
    spawnProp('brickWall', -72, 76, 0);
    spawnProp('brickWall', -42, 68, 0.3);
    spawnProp('brickWall', -220, 32, 0);
    spawnProp('brickWall', 220, 32, 0);
    spawnProp('containerStack', -64, 340, Math.PI / 2);
    spawnProp('containerStack', -48, 340, Math.PI / 2);
    spawnProp('containerStack', -32, 340, Math.PI / 2);
    spawnProp('containerStack', 64, 420, Math.PI / 2);
    spawnProp('containerStack', -260, 340, Math.PI / 2);
    spawnProp('containerStack', -244, 340, Math.PI / 2);
    spawnProp('containerStack', -290, 445, 0);
    spawnProp('containerStack', -274, 445, 0);

    for (let i = 0; i < 4; i++) {
      spawnProp('crate', -74 + i * 1.8, 32, 0.1 * i);
      spawnProp('crate', -74 + i * 1.8, 34, -0.1 * i);
    }
    for (const [bx, bz] of [
      [-40, 56], [-38, 56], [-78, 48], [-78, 50], [-54, 84], [-52, 84],
      [-235, 34], [235, 34], [48, 340], [50, 340], [-360, 34], [360, 34],
    ]) {
      spawnProp('barrel', bx, bz);
    }
    for (let i = 0; i < 6; i++) {
      spawnProp('cone', -30 - i * 4.5, 24);
      spawnProp('cone', -30 - i * 4.5, 27.5);
    }

    // Bruno-Simon-inspired Giant Bowling Alley in SW Stunt Yard (x = -56, z = 72..92)
    const laneMat = new THREE.MeshStandardMaterial({ color: 0xe38f34, roughness: 0.35, metalness: 0.08 });
    const laneDeck = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.16, 24), laneMat);
    laneDeck.position.set(-56, 0.08, 82);
    laneDeck.receiveShadow = true;
    scene.add(laneDeck);
    addStaticBoxCollider(-56, 0.0, 82, 5.0, 0.16, 12, 0, false);

    for (let row = 0; row < 4; row++) {
      const pz = 84 + row * 1.65;
      for (let col = 0; col <= row; col++) {
        const px = -56 + (col - row * 0.5) * 1.45;
        spawnProp('bowlingPin', px, pz, 0, 0.16);
      }
    }
    spawnProp('bowlingBall', -56, 74, 0, 0.16);
    spawnProp('bowlingBall', -53.2, 76, 0, 0.16);
  }

  // ============================================================
  // 11B. OMNIDIRECTIONAL GLSL BOOST PADS, ZONE RINGS & LIGHTHOUSE BEAM
  // ============================================================
  const boostPadMat = createBoostPadMaterial(shaderUniforms);
  const addBoostPad = (x: number, z: number, halfW = 3.2, halfD = 4.2) => {
    const gy = terrainTriangleY(x, z);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), boostPadMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, gy + 0.055, z);
    pad.renderOrder = 2;
    scene.add(pad);
    boostPads.push({
      x, y: gy + 0.055, z, halfW, halfD, dirX: 0, dirZ: -1, cooldown: 0,
    });
  };
  addBoostPad(0, -48);
  addBoostPad(0, 96);
  addBoostPad(-62, 28);
  addBoostPad(-175, 0);
  addBoostPad(175, 0);
  addBoostPad(0, -240);
  addBoostPad(0, 320);

  const addZoneRing = (x: number, z: number, radius: number, colorHex: number, extraY = 0.055) => {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      createZoneRingMaterial(colorHex, shaderUniforms),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, terrainTriangleY(x, z) + extraY, z);
    ring.renderOrder = 2;
    scene.add(ring);
  };
  addZoneRing(-86.5, -28, 5.6, 0xfacc15);
  addZoneRing(62, -21, 5.6, 0xf43f5e, 0.175);
  addZoneRing(-220, -18, 6.5, 0xf97316);
  addZoneRing(220, -18, 6.5, 0x38bdf8);

  const lighthouseBeam = new THREE.Group();
  lighthouseBeam.position.set(350, groundHeightAt(350, 350) + 42.5, 350);
  const beamMat = createLighthouseBeamMaterial();
  const beamGeo = new THREE.ConeGeometry(9.0, 62, 16, 1, true);
  beamGeo.translate(0, -31, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamA = new THREE.Mesh(beamGeo, beamMat);
  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  lighthouseBeam.add(beamA, beamB);
  scene.add(lighthouseBeam);

  // ============================================================
  // 12. ROAD BARRICADES AT OUTER MOUNTAIN PASSES (NO OVERLAPPING CONES!)
  // ============================================================
  const jerseyMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 }),
    shaderUniforms,
  );
  const stripeRedMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 }),
    shaderUniforms,
  );
  const stripeAmberMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.9 });
  const barSignTex = createSignTexture('ROAD CLOSED · MOUNTAIN', '#b91c1c', '#ffffff', '#fde047', anisotropy);
  const barSignMat = new THREE.MeshStandardMaterial({ map: barSignTex, roughness: 0.4 });

  const addRoadBarricade = (bx: number, bz: number, rotY: number, spanW = 24) => {
    const gy = terrainTriangleY(bx, bz);
    const bg = new THREE.Group();
    bg.position.set(bx, gy, bz);
    bg.rotation.y = rotY;

    const wall = new THREE.Mesh(new THREE.BoxGeometry(spanW, 1.35, 1.2), jerseyMat);
    wall.position.y = 0.68;
    wall.castShadow = true;
    bg.add(wall);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(spanW, 0.45, 1.3), stripeRedMat);
    rail.position.y = 1.6;
    bg.add(rail);

    for (let sx = -spanW * 0.38; sx <= spanW * 0.38; sx += spanW * 0.38) {
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), stripeAmberMat);
      beacon.position.set(sx, 2.05, 0);
      bg.add(beacon);
    }

    const sign = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.8, 0.25), barSignMat);
    sign.position.set(0, 2.75, 0);
    bg.add(sign);
    scene.add(bg);

    const isZAligned = Math.abs(Math.sin(rotY)) > 0.7;
    addStaticBoxCollider(
      bx, gy + 1.4, bz,
      isZAligned ? 0.9 : spanW * 0.5, 1.6, isZAligned ? spanW * 0.5 : 0.9, 0, true,
    );
  };

  for (const zRoad of [-540, -320, -120, 0, 112]) {
    const edgeX = zRoad === 0 ? 632 : zRoad === -540 ? 580 : 600;
    addRoadBarricade(-edgeX, zRoad, Math.PI / 2, 24);
    addRoadBarricade(edgeX, zRoad, Math.PI / 2, 24);
  }
  for (const xRoad of [-540, -320, -120, 0, 120, 320, 540]) {
    const northZ = xRoad === 0 ? -632 : Math.abs(xRoad) <= 120 ? -600 : -538;
    addRoadBarricade(xRoad, northZ, 0, 24);
  }
  addRoadBarricade(0, 580, 0, 24);
  addRoadBarricade(-440, 285, Math.PI / 2, 22);
  addRoadBarricade(440, 285, Math.PI / 2, 22);
  addRoadBarricade(-440, 480, Math.PI / 2, 20);
  addRoadBarricade(440, 480, Math.PI / 2, 20);

  // ============================================================
  // 13. FULL-MAP SIDEWALK FURNITURE, OUTER DISTRICT PROPS & PEDESTRIANS
  // ============================================================
  const streetProps: [PropKind, number, number, number][] = [
    // Bus Stops across Central, Metro West/East, Outer Highlands, Uptown & Harbor Island
    ['busStop', 36, -15.6, 0], ['busStop', -36, 15.6, Math.PI],
    ['busStop', 15.6, 36, -Math.PI / 2], ['busStop', -15.6, -36, Math.PI / 2],
    ['busStop', -220, 15.6, Math.PI], ['busStop', 220, -15.6, 0],
    ['busStop', -390, 15.6, Math.PI], ['busStop', 390, -15.6, 0],
    ['busStop', -62, -334, 0], ['busStop', 62, -334, 0],
    ['busStop', -82, 298, Math.PI], ['busStop', 82, 298, Math.PI],

    ['bollard', 16, 16, 0], ['bollard', 19, 16, 0], ['bollard', -16, 16, 0], ['bollard', -19, 16, 0],
    ['bollard', 16, -16, 0], ['bollard', 19, -16, 0], ['bollard', -16, -16, 0], ['bollard', -19, -16, 0],

    ['hydrant', 14.8, 22, 0], ['hydrant', -14.8, 22, 0],
    ['hydrant', 14.8, -22, 0], ['hydrant', -14.8, -22, 0],
    ['hydrant', -14.8, -90, 0], ['hydrant', 14.8, -90, 0],
    ['hydrant', 90, 14.8, 0], ['hydrant', -90, 14.8, 0],
    ['hydrant', -160, -14.8, 0], ['hydrant', 160, -14.8, 0],
    ['hydrant', -360, -14.8, 0], ['hydrant', 360, -14.8, 0],
    ['hydrant', -48, -333, 0], ['hydrant', 48, -333, 0],
    ['hydrant', -48, 298, 0], ['hydrant', 48, 298, 0],

    // Streetlights lining Central, North Skyline, West/East Metro, Outer Highlands, Uptown & Harbor Island
    ['lamp', 15, -42, Math.PI], ['lamp', 15, -82, Math.PI], ['lamp', -15, -42, 0], ['lamp', -15, -82, 0],
    ['lamp', 15, 42, Math.PI], ['lamp', 15, 82, Math.PI], ['lamp', -15, 42, 0], ['lamp', -15, 82, 0],
    ['lamp', 15, -160, Math.PI], ['lamp', -15, -160, 0], ['lamp', 15, -240, Math.PI], ['lamp', -15, -240, 0],
    ['lamp', -165, -15, -Math.PI / 2], ['lamp', -220, -15, -Math.PI / 2], ['lamp', -275, -15, -Math.PI / 2],
    ['lamp', 165, -15, -Math.PI / 2], ['lamp', 220, -15, -Math.PI / 2], ['lamp', 275, -15, -Math.PI / 2],
    ['lamp', -220, 15, Math.PI / 2], ['lamp', 220, 15, Math.PI / 2],
    ['lamp', -334, -40, 0], ['lamp', 334, -40, Math.PI],
    ['lamp', -334, 40, 0], ['lamp', 334, 40, Math.PI],
    ['lamp', -380, 15, Math.PI / 2], ['lamp', -450, 15, Math.PI / 2],
    ['lamp', 380, 15, Math.PI / 2], ['lamp', 450, 15, Math.PI / 2],
    ['lamp', -380, -135, -Math.PI / 2], ['lamp', 380, -135, -Math.PI / 2],
    ['lamp', -180, -334, -Math.PI / 2], ['lamp', -60, -334, -Math.PI / 2],
    ['lamp', 60, -334, -Math.PI / 2], ['lamp', 180, -334, -Math.PI / 2],
    ['lamp', -380, -334, -Math.PI / 2], ['lamp', 380, -334, -Math.PI / 2],
    ['lamp', -140, 298, Math.PI / 2], ['lamp', -80, 298, Math.PI / 2],
    ['lamp', 80, 298, Math.PI / 2], ['lamp', 140, 298, Math.PI / 2],
    ['lamp', -280, 298, Math.PI / 2], ['lamp', 280, 298, Math.PI / 2],

    // Street Trees across ALL districts
    ['treeRound', 28, 15.6, 0], ['treeRound', 76, 15.6, 0], ['treeRound', -28, 15.6, 0], ['treeRound', -76, 15.6, 0],
    ['treeRound', 28, -15.6, 0], ['treeRound', 76, -15.6, 0], ['treeRound', -28, -15.6, 0], ['treeRound', -76, -15.6, 0],
    ['treeRound', -155, 15.6, 0], ['treeRound', -285, 15.6, 0], ['treeRound', 155, -15.6, 0], ['treeRound', 285, -15.6, 0],
    ['treeRound', -155, -134, 0], ['treeRound', 155, -134, 0], ['treeRound', -42, -134, 0], ['treeRound', 42, -134, 0],
    ['treePalm', -48, 123, 0], ['treePalm', 48, 123, 0], ['treePalm', -96, 123, 0], ['treePalm', 96, 123, 0],
    ['treePalm', -190, 123, 0], ['treePalm', 190, 123, 0], ['treePalm', -360, 123, 0], ['treePalm', 360, 123, 0],
    ['treePalm', -48, 299, 0], ['treePalm', 48, 299, 0], ['treePalm', 175, 299, 0], ['treePalm', 295, 299, 0],
    ['treePine', -65, -295, 0], ['treePine', 65, -295, 0], ['treePine', -180, -345, 0], ['treePine', 180, -345, 0],
    ['treePine', -360, -180, 0], ['treePine', 360, -180, 0], ['treeRound', -360, 42, 0], ['treePine', 360, 42, 0],
    ['treePine', -480, -320, 0], ['treePine', 480, -320, 0], ['treeRound', -440, 15.6, 0], ['treeRound', 440, 15.6, 0],
    ['treePine', -425, -430, 0], ['treePine', 425, -430, 0], ['treeRound', -115, -430, 0], ['treeRound', 115, -430, 0],
    ['treePine', -360, -295, 0], ['treePine', 360, -295, 0],

    // Sidewalk Cafe Tables, Benches, Mailboxes & Trash Cans in Inner + Outer Neighborhoods
    ['cafeTable', 50, -16.2, 0], ['cafeTable', 74, -16.2, 0.2],
    ['cafeTable', -200, -16, 0], ['cafeTable', 200, -16, 0],
    ['cafeTable', -360, 16, 0], ['cafeTable', 360, 16, 0],
    ['cafeTable', 95, 345, 0], ['cafeTable', 135, 345, 0.2],
    ['bench', -185, 15.6, 0], ['bench', 185, 15.6, 0],
    ['bench', -410, 15.6, 0], ['bench', 410, 15.6, 0],
    ['bench', -45, -334, Math.PI], ['bench', 45, -334, Math.PI],
    ['bench', -105, 298, 0], ['bench', 105, 298, 0],
    ['mailbox', 22, -16, 0], ['mailbox', -22, -16, 0], ['mailbox', 22, 16, 0],
    ['mailbox', -172, -15.6, 0], ['mailbox', 172, -15.6, 0],
    ['mailbox', -372, -15.6, 0], ['mailbox', 372, -15.6, 0],
    ['trashCan', 24, -16, 0], ['trashCan', -24, -16, 0], ['trashCan', 48, 16, 0],
    ['trashCan', -176, 15.6, 0], ['trashCan', 176, 15.6, 0],
    ['trashCan', -70, 298, 0], ['trashCan', 70, 298, 0],
    ['sign', -16, 28, 0], ['sign', 16, -28, Math.PI],
    ['sign', -334, -22, 0], ['sign', 334, -22, Math.PI],

    // Harbor Boardwalk & Port Cargo Yards + Realistic Parked Cars across ALL Districts
    ['crate', -48, 125, 0.2], ['barrel', -45, 125, 0], ['crate', 48, 125, -0.2], ['barrel', 51, 125, 0],
    ['crate', -95, 342, 0.1], ['barrel', -92, 342, 0],
    ['parkedCar', 44, -104, Math.PI / 2], ['parkedCar', -44, -104, Math.PI / 2],
    ['parkedCar', 88, 92, Math.PI / 2], ['parkedCar', -88, -92, Math.PI / 2],
    ['parkedCar', -178, -22, Math.PI / 2], ['parkedCar', -262, -22, Math.PI / 2],
    ['parkedCar', 178, -22, Math.PI / 2], ['parkedCar', 262, -22, Math.PI / 2],
    ['parkedCar', -355, -24, Math.PI / 2], ['parkedCar', -430, -24, Math.PI / 2],
    ['parkedCar', 355, -24, Math.PI / 2], ['parkedCar', 430, -24, Math.PI / 2],
    ['parkedCar', -36, -342, Math.PI / 2], ['parkedCar', 36, -342, Math.PI / 2],
    ['parkedCar', -215, -342, Math.PI / 2], ['parkedCar', 215, -342, Math.PI / 2],
    ['parkedCar', 90, 336, Math.PI / 2], ['parkedCar', -155, 336, Math.PI / 2],
  ];

  for (const [kind, px, pz, rot] of streetProps) {
    spawnProp(kind, px, pz, rot);
  }

  // Strictly constrain pedestrians to sidewalk blocks, park walkways, boardwalk & outer promenades!
  const spawnActor = (
    kind: 'pedestrian' | 'dog' | 'duck',
    hx: number,
    hz: number,
    patrolBounds: SolidColliderBox,
  ) => {
    const { group, leftLimb, rightLimb, tail } = createLivingActorVisual(kind, shadowTex);
    const x = Math.max(patrolBounds.minX, Math.min(patrolBounds.maxX, hx));
    const z = Math.max(patrolBounds.minZ, Math.min(patrolBounds.maxZ, hz));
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
      homeX: x,
      homeZ: z,
      homeRadius: 12,
      patrolBounds,
      points: kind === 'pedestrian' ? 85 : 110,
    });
  };

  // Sidewalk strips (strictly off highway asphalt!) & Outer District Promenades
  const swNE: SolidColliderBox = { minX: 16, maxX: 98, minY: -1, maxY: 5, minZ: -18.5, maxZ: -13.2 };
  const swNW: SolidColliderBox = { minX: -98, maxX: -16, minY: -1, maxY: 5, minZ: -18.5, maxZ: -13.2 };
  const swSE: SolidColliderBox = { minX: 16, maxX: 98, minY: -1, maxY: 5, minZ: 13.2, maxZ: 18.5 };
  const swSW: SolidColliderBox = { minX: -98, maxX: -16, minY: -1, maxY: 5, minZ: 13.2, maxZ: 18.5 };
  const swWestMetro: SolidColliderBox = { minX: -280, maxX: -150, minY: -1, maxY: 5, minZ: 13.2, maxZ: 18.5 };
  const swEastMetro: SolidColliderBox = { minX: 150, maxX: 280, minY: -1, maxY: 5, minZ: 13.2, maxZ: 18.5 };
  const swUptown: SolidColliderBox = { minX: -90, maxX: 90, minY: -1, maxY: 20, minZ: -340, maxZ: -331 };
  const swHarborW: SolidColliderBox = { minX: -140, maxX: -30, minY: -1, maxY: 5, minZ: 296, maxZ: 304 };
  const swHarborE: SolidColliderBox = { minX: 30, maxX: 140, minY: -1, maxY: 5, minZ: 296, maxZ: 304 };
  const parkWalk: SolidColliderBox = { minX: 28, maxX: 94, minY: -1, maxY: 5, minZ: 28, maxZ: 92 };
  const eastParkWalk: SolidColliderBox = { minX: 192, maxX: 248, minY: -1, maxY: 5, minZ: 28, maxZ: 86 };
  const boardwalkW: SolidColliderBox = { minX: -95, maxX: -20, minY: -1, maxY: 5, minZ: 123, maxZ: 128 };
  const boardwalkE: SolidColliderBox = { minX: 20, maxX: 95, minY: -1, maxY: 5, minZ: 123, maxZ: 128 };
  const crosswalkN: SolidColliderBox = { minX: -11, maxX: 11, minY: -1, maxY: 5, minZ: -17, maxZ: -12.5 };

  for (const [hx, hz, bounds] of [
    [32, -16, swNE], [58, -16, swNE], [82, -16, swNE],
    [-32, -16, swNW], [-58, -16, swNW], [-82, -16, swNW],
    [34, 16, swSE], [66, 16, swSE], [-34, 16, swSW], [-66, 16, swSW],
    [-195, 16, swWestMetro], [-245, 16, swWestMetro],
    [195, 16, swEastMetro], [245, 16, swEastMetro],
    [-40, -335, swUptown], [40, -335, swUptown],
    [-80, 300, swHarborW], [80, 300, swHarborE],
    [0, -14.8, crosswalkN],
    [48, 48, parkWalk], [74, 68, parkWalk],
    [210, 48, eastParkWalk], [232, 66, eastParkWalk],
    [-38, 125.5, boardwalkW], [38, 125.5, boardwalkE],
  ] as [number, number, SolidColliderBox][]) {
    spawnActor('pedestrian', hx, hz, bounds);
  }
  for (const [dx, dz, b] of [
    [44, 54, parkWalk], [72, 48, parkWalk], [34, 38, parkWalk],
    [224, 54, eastParkWalk], [28, 125.5, boardwalkE],
  ] as [number, number, SolidColliderBox][]) {
    spawnActor('dog', dx, dz, b);
  }
  const pondBank: SolidColliderBox = { minX: 38, maxX: 54, minY: -1, maxY: 5, minZ: 48, maxZ: 64 };
  for (const [ux, uz] of [[42, 54], [50, 56], [46, 50], [46, 60]]) {
    spawnActor('duck', ux, uz, pondBank);
  }

  // ============================================================
  // 14. COLLECTIBLE PICKUPS & CLOUDS
  // ============================================================
  const spawnPickup = (kind: PickupKind, x: number, z: number, extraY = 1.0) => {
    const yBase = groundHeightAt(x, z) + extraY;
    const g = new THREE.Group();
    if (kind === 'nitro') {
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 1.35, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.75, roughness: 0.25 }),
      );
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.38, 10), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
      cap.position.y = 0.8;
      g.add(tank, cap);
    } else {
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 0.8, 0.24, 14),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.5, metalness: 0.75, roughness: 0.2 }),
      );
      coin.rotation.x = Math.PI / 2;
      g.add(coin);
    }
    g.position.set(x, yBase, z);
    scene.add(g);
    pickups.push({
      id: nextPickupId++, kind, mesh: g, x, y: yBase, z,
      active: true, respawnTimer: 0, phase: Math.random() * Math.PI * 2,
    });
  };

  spawnPickup('nitro', -48, 0);
  spawnPickup('nitro', 48, 0);
  spawnPickup('nitro', -62, 58);
  spawnPickup('nitro', -220, -60, 11.8);
  spawnPickup('nitro', 220, -60, 16.0);
  spawnPickup('nitro', 0, 195, 9.7 - groundHeightAt(0, 195));
  spawnPickup('nitro', 0, -320);

  for (const [cx, cz] of [
    [0, -36], [0, 36], [-80, 0], [80, 0],
    [62, -40], [-62, -40], [-220, 0], [220, 0],
    [-120, 112], [120, 112], [0, -540], [-320, 0], [320, 0], [0, 285], [0, 480],
  ]) {
    spawnPickup('coin', cx, cz);
  }

  const cloudsGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  for (let i = 0; i < 20; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 9.0 + ((i * 3 + p * 5) % 6);
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), cloudMat);
      puff.position.set((p - 1) * 10.5, (p % 2) * 3.0, (p % 3) * 3.0);
      puff.scale.y = 0.58;
      cg.add(puff);
    }
    const ang = (i / 20) * Math.PI * 2;
    const rad = 260 + (i % 4) * 95;
    cg.position.set(Math.cos(ang) * rad, 118 + (i % 3) * 16, Math.sin(ang) * rad);
    cloudsGroup.add(cg);
  }
  scene.add(cloudsGroup);

  // ============================================================
  // 15. MULTI-LOOP NATURAL CIVILIAN TRAFFIC ROUTES (RIGHT-HAND LANES + FULL BRIDGE LOOP)
  // ============================================================
  const trafficLoops: [number, number][][] = [
    // Loop 0: Downtown Inner Clockwise
    [[-115.2, -115.2], [115.2, -115.2], [115.2, 107.2], [-115.2, 107.2]],
    // Loop 1: Downtown Inner Counter-Clockwise
    [[-124.8, 116.8], [124.8, 116.8], [124.8, -124.8], [-124.8, -124.8]],
    // Loop 2: Mid-Metro Grand Ring Highway
    [[-315.2, -315.2], [315.2, -315.2], [315.2, 107.2], [-315.2, 107.2]],
    // Loop 3: Central Cross-Metro & Uptown Avenue Loop
    [[-5.2, 104], [-5.2, -315.2], [115.2, -315.2], [115.2, -4.8], [-115.2, -4.8], [-115.2, 104]],
    // Loop 4: Uptown Foothill & West/East Boulevard Loop
    [[-324.8, -535], [324.8, -535], [324.8, -324.8], [-324.8, -324.8]],
    // Loop 5: Grand Harbor Bridge & Harbor Island Port Loop (clean right-hand bridge entry at x=±4.8, z=114..285!)
    [
      [-4.8, 114], [-4.8, 172], [-4.8, 218], [-4.8, 280],
      [235, 280], [235, 475], [-235, 475], [-235, 280],
      [4.8, 280], [4.8, 218], [4.8, 172], [4.8, 114],
    ],
  ];

  const trafficWaypoints: [number, number][] = trafficLoops[0];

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
    trafficLoops,
    waterMesh,
    skyDome,
    shaderUniforms,
    cargoShip,
    cloudsGroup,
    lighthouseBeam,
  };
}
