import { buildConstructionYard } from './playable-districts';
import { createPropCollisionShape } from './prop-physics';
import { createSidewalkCollider } from './sidewalk-physics';
import { registerOverheadOccluders } from './camera-occlusion';
import { FixtureBatcher } from './fixture-batching';
import {propImpactMass} from './impact-response';
import { voxelizeObject, voxelStats, convertedVoxelMaterial } from './voxel-art';
import { buildBeachDressing } from './beach-dressing';
import { addResidentialLandscape } from './neighborhood-ground';
import { buildNeighborhoodArchitecture } from './neighborhood-architecture';
import { addSolidRoofColor } from './architecture-material';
import { addGeneratedCarts } from './generated-props';
import { batchStaticScenery } from './static-batching';
import { compactCity } from './world-scale';
import * as THREE from 'three';
import { softBox, surfaceUVs, masonryColor } from './environment-art';
import * as CANNON from 'cannon-es';
import { bridgeDeckHeightAt, COLLISION_GROUPS, groundHeightAt } from './rules';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createWindowGlowTexture,
  createCourtTexture,
  createHeightTexture,
  createMallTileTexture,
  createParkingFloorTexture,
  createRampChevronTexture,
  createSidewalkTexture,
  createSignTexture,
  type ArchitecturalStyle,
} from './textures';
import { createLivingActorVisual, createPropVisual, extractFractureParts } from './models';
import { addCityDetails } from './city-details';
import { buildStreetNetwork, footwaySurfaceHeightAt } from './city-streets';
import { planCityLots, curbSites, cityTrafficLoops, insideLandmark, type CityLot, districtAt, isHarborBeach } from './city-plan';
import { buildDistrictLandmarks } from './district-landmarks';
import {
  applyBrunoSimonLighting,
  applyStylizedTerrainShader,
  applyStylizedWaterShader,
  createBoostPadMaterial,
  createLighthouseBeamMaterial,
  createSharedShaderUniforms,
  createSkyDomeMesh,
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
  PhysicsDecoration,
  SolidColliderBox,
  DemolitionBuilding,
} from './types';

export interface WorldBuildResult {
  demolitionBuildings:DemolitionBuilding[];
  fixtureBatcher?:FixtureBatcher;
  physicsDecorations:PhysicsDecoration[];
  fountainSources?: {id:string; x:number; y:number; z:number}[];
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
  /** Preserve editable source objects for the Unity scene exporter. Gameplay still batches normally. */
  editableExport?: boolean;
}): WorldBuildResult {
  const { scene, world, groundMat, propMat, anisotropy, shadowTex } = params;
  const existingObjects=new Set(scene.children);

  const physicsDecorations:PhysicsDecoration[]=[];
  const occluders: OccludableBuilding[] = [];
  const occludableMeshes: OccluderMeshEntry[] = [];
  const ceilingBoxes: SolidColliderBox[] = [];
  const boostPads: BoostPadZone[] = [];
  const solidColliders: SolidColliderBox[] = [];
  const props: DestructibleProp[] = [];
  const actors: LivingActor[] = [];
  const pickups: PickupItem[] = [];
  const minimapRects: BuildingRect[] = [];
  const demolitionRoots:{id:string;root:THREE.Group}[]=[],buildingCandidates:{body:CANNON.Body;wall?:SolidColliderBox}[]=[],rampAttachments:THREE.Group[]=[];
  const registerBuilding=(id:string,root:THREE.Group)=>{root.userData.demolitionRoot=true;demolitionRoots.push({id,root});};

  const shaderUniforms = createSharedShaderUniforms();
  const skyDome = createSkyDomeMesh(shaderUniforms);
  scene.add(skyDome);

  const registerOccluder = (mesh: THREE.Mesh, material: THREE.MeshStandardMaterial, isDeck = false) => {
    mesh.userData.cameraOccluder=true;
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
  const gridStep = 4;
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
    const localX=THREE.MathUtils.clamp(x+terrainSize/2,0,terrainSize-.001);
    const localY=THREE.MathUtils.clamp(terrainSize/2-z,0,terrainSize-.001);
    return hfShape.getHeightAt(localX,localY,true);
  };

  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, gridN, gridN);
  terrainGeo.rotateX(-Math.PI / 2);
  // Match Cannon's heightfield diagonal so the rendered surface and wheel hits agree.
  const terrainIndices:number[]=[];
  for(let row=0;row<gridN;row++)for(let column=0;column<gridN;column++){
    const a=row*(gridN+1)+column,b=a+1,c=a+gridN+1,d=c+1;
    terrainIndices.push(a,c,d,a,d,b);
  }
  terrainGeo.setIndex(terrainIndices);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const inCentralPark = x >= 20 && x <= 290 && z >= 18 && z <= 102;
    const inEastPark = x >= 150 && x <= 290 && z >= 24 && z <= 96;
    if (y > 24) {
      cTmp.setHex(0x8c705d);
    } else if (z > 122 && z < 268) {
      cTmp.setHex(0xf2d399);
    } else if (isHarborBeach(x,z)) {
      cTmp.setHex(0xdcc79c);
    } else if ((z<122||z>320)&&districtAt(x,z).includes('residential')) {
      cTmp.setHex(0x879c70);
    } else if (z >= 268) {
      cTmp.setHex(y > 2.2 ? 0x95a46a : 0xd4c3a5);
    } else if (inCentralPark || inEastPark) {
      cTmp.setHex(0x9caa70);
    } else if (y > 8.5) {
      cTmp.setHex(0x9ab86a);
    } else if (y > 1.2) {
      cTmp.setHex(0xdcb47e);
    } else if (Math.abs(x) < 280 && Math.abs(z) < 250) {
      cTmp.setHex(0xcdb28b);
    } else {
      cTmp.setHex(0xc8ad89);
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
  const waterGeo = new THREE.PlaneGeometry(1760, 170, 288, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.14,
    metalness: 0.06,
    flatShading: false,
    transparent:true,opacity:.68,depthWrite:false,
  });
  applyStylizedWaterShader(waterMat, shaderUniforms);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, -1.4, 196);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder=3;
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
      bumpMap: createHeightTexture(asphaltTex),
      bumpScale: 0.025,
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
      bumpMap: createHeightTexture(sidewalkTex),
      bumpScale: 0.035,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
    }),
    shaderUniforms,
    { hasLightBounce: false, shadowStrength: 0.56 },
  );
  const curbMat = applyBrunoSimonLighting(
    new THREE.MeshStandardMaterial({
      color: 0xc0b49b,
      roughness: 0.9,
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

    const wall=registerSolid?{minX:body.aabb.lowerBound.x,maxX:body.aabb.upperBound.x,minY:body.aabb.lowerBound.y,maxY:body.aabb.upperBound.y,minZ:body.aabb.lowerBound.z,maxZ:body.aabb.upperBound.z}:undefined;
    if(wall&&rotY===0)solidColliders.push(wall);
    buildingCandidates.push({body,wall});
    return body;
  };

  buildStreetNetwork(scene,roadMat,sidewalkMat,terrainTriangleY,patch=>world.addBody(createSidewalkCollider(patch,groundMat)));

  const spawnProp = (kind: PropKind, x: number, z: number, rotY = 0, yOffset?: number) => {
    const { group, halfExtents, points, parts, isLargeStructure, isTree } = createPropVisual(kind);
    const groundY = Math.max(yOffset??groundHeightAt(x,z),groundHeightAt(x,z)+footwaySurfaceHeightAt(x,z));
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
      kind === 'bench' ||
      kind === 'bollard';

    // CRITICAL FIX: Fracturing props do NOT collide with CAR or AI inside Cannon-es solver
    // so driving through trees, lamps, billboards, brick walls & parked cars NEVER stops the car!
    const body = new CANNON.Body({
      mass:propImpactMass(kind,halfExtents),
      material: propMat,
      linearDamping: kind==='bowlingBall'?.055:.22,
      angularDamping: kind==='bowlingBall'?.045:.34,
      collisionFilterGroup: isPhysicsToy ? COLLISION_GROUPS.TOY : COLLISION_GROUPS.PROP,
      collisionFilterMask: isPhysicsToy
        ? COLLISION_GROUPS.GROUND | COLLISION_GROUPS.CAR | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY | COLLISION_GROUPS.AI
        : COLLISION_GROUPS.GROUND | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY,
      shape: createPropCollisionShape(kind,halfExtents),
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
      isExplosive: kind === 'barrel' || kind === 'explosiveCrate' || kind === 'fuelPump' || kind === 'gasCanopy',
      impactMass:propImpactMass(kind,halfExtents),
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

  const registerBreakableFixture=(kind:PropKind,mesh:THREE.Group,points=100):DestructibleProp=>{
    mesh.updateWorldMatrix(true,true);
    const initialBounds=new THREE.Box3().setFromObject(mesh),supportPoints=[[initialBounds.min.x,initialBounds.min.z],[initialBounds.min.x,initialBounds.max.z],[initialBounds.max.x,initialBounds.min.z],[initialBounds.max.x,initialBounds.max.z],[(initialBounds.min.x+initialBounds.max.x)/2,(initialBounds.min.z+initialBounds.max.z)/2]];
    let lift=0;for(const [x,z] of supportPoints){const footway=footwaySurfaceHeightAt(x,z);if(footway>0)lift=Math.max(lift,groundHeightAt(x,z)+footway-initialBounds.min.y);}
    if(lift>0&&lift<.65)mesh.position.y+=lift;
    mesh.updateWorldMatrix(true,true);const original=mesh.matrixWorld.clone(),bounds=new THREE.Box3().setFromObject(mesh),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    mesh.removeFromParent();const wrapper=new THREE.Group();wrapper.position.copy(center);wrapper.userData.dynamicAsset=true;wrapper.name='Breakable '+kind;
    new THREE.Matrix4().makeTranslation(-center.x,-center.y,-center.z).multiply(original).decompose(mesh.position,mesh.quaternion,mesh.scale);wrapper.add(mesh);scene.add(wrapper);
    voxelizeObject(wrapper,.24);wrapper.updateMatrixWorld(true);
    const hitBoxes:SolidColliderBox[]=[];wrapper.traverse(object=>{if(!(object instanceof THREE.Mesh)||object.geometry.getAttribute('aWindWeight'))return;const b=new THREE.Box3().setFromObject(object);hitBoxes.push({minX:b.min.x,maxX:b.max.x,minY:b.min.y,maxY:b.max.y,minZ:b.min.z,maxZ:b.max.z});});
    const halfExtents:[number,number,number]=[Math.max(.08,size.x/2),Math.max(.08,size.y/2),Math.max(.08,size.z/2)];
    const body=new CANNON.Body({mass:0,material:propMat,collisionFilterGroup:COLLISION_GROUPS.PROP,collisionFilterMask:COLLISION_GROUPS.GROUND|COLLISION_GROUPS.PROP|COLLISION_GROUPS.TOY});
    for(const box of hitBoxes)body.addShape(new CANNON.Box(new CANNON.Vec3(Math.max(.015,(box.maxX-box.minX)/2),Math.max(.015,(box.maxY-box.minY)/2),Math.max(.015,(box.maxZ-box.minZ)/2))),new CANNON.Vec3((box.minX+box.maxX)/2-center.x,(box.minY+box.maxY)/2-center.y,(box.minZ+box.maxZ)/2-center.z));
    body.position.set(center.x,center.y,center.z);body.updateAABB();world.addBody(body);
    const prop:DestructibleProp={id:nextPropId++,kind,mesh:wrapper,body,spawnPos:[center.x,center.y,center.z],spawnQuat:[0,0,0,1],halfExtents,points,smashed:false,smashCooldown:0,respawnTimer:0,scatterTimer:0,hydrantSprayTimer:0,parts:extractFractureParts(wrapper,0),hitBoxes,isExplosive:kind==='fuelPump',impactMass:propImpactMass(kind,halfExtents)};props.push(prop);return prop;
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
    linear?: boolean;
    hideSurface?: boolean;
  }) => {
    const {
      cx, z0, y0, z1, y1, width,
      segs = 14, mat, sideDeckMat, withSidewalks = false,
      withGuardrails = false, railMat, thickness = 2.6, useCosine = false, linear = false,
    } = opts;

    const rampGroup=new THREE.Group();scene.add(rampGroup);rampAttachments.push(rampGroup);
    const minZ = Math.min(z0, z1);
    const maxZ = Math.max(z0, z1);
    const startY = z0 < z1 ? y0 : y1;
    const endY = z0 < z1 ? y1 : y0;
    const spanZ = maxZ - minZ;
    const dz = spanZ / segs;

    const evalY = (z: number) => {
      const t = Math.max(0, Math.min(1, (z - minZ) / spanZ));
      const s = linear ? t : useCosine ? 0.5 * (1 - Math.cos(Math.PI * t)) : t * t * (3 - 2 * t);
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
    topMesh.visible = !opts.hideSurface;
    rampGroup.add(topMesh);

    const hh = thickness * 0.5;
    if(withSidewalks){
      // One continuous road collider avoids hitting the vertical ends of overlapping ramp boxes.
      const cell=spanZ/Math.ceil(spanZ/1.25),nz=Math.round(spanZ/cell),nx=nz;
      // Cannon raycasts assume square heightfields. Bury the unused side cells below the terrain.
      const heights=Array.from({length:nx+1},(_,i)=>Array.from({length:nz+1},(_,j)=>{const x=cx-spanZ/2+i*cell,z=maxZ-j*cell;return Math.abs(x-cx)<=colliderHW+cell?evalY(z):groundHeightAt(x,z)-12;}));
      const shape=new CANNON.Heightfield(heights,{elementSize:cell}),body=new CANNON.Body({mass:0,material:groundMat,collisionFilterGroup:COLLISION_GROUPS.GROUND,collisionFilterMask:-1});
      body.addShape(shape);body.position.set(cx-spanZ/2,0,maxZ);body.quaternion.setFromEuler(-Math.PI/2,0,0);body.updateAABB();world.addBody(body);
    }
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

      if(!withSidewalks){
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
      world.addBody(body);buildingCandidates.push({body});

      }

      if (sideDeckMat) {
        const soffit = new THREE.Mesh(new THREE.BoxGeometry(width + (withSidewalks ? 4.8 : 0.4), 0.75, segLen), sideDeckMat);
        soffit.position.set(cx, ym - 0.42 * Math.cos(rx), zm - 0.42 * Math.sin(rx));
        soffit.rotation.x = rx;
        soffit.castShadow = true;
        soffit.receiveShadow = true;
        rampGroup.add(soffit);
      }
      if (withSidewalks) {
        for (const sx of [-hw - 1.35, hw + 1.35]) {
          const sw = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.28, segLen), sidewalkMat);
          sw.position.set(cx + sx, ym + 0.08, zm);
          sw.rotation.x = rx;
          sw.receiveShadow = true;
          rampGroup.add(sw);
        }
      }
      if (withGuardrails && railMat) {
        for (const gx of [-hw - (withSidewalks ? 2.6 : 0.3), hw + (withSidewalks ? 2.6 : 0.3)]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.2, segLen), railMat);
          rail.position.set(cx + gx, ym + 0.65, zm);
          rail.rotation.x = rx;
          rail.castShadow = true;
          rampGroup.add(rail);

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
          world.addBody(gBody);if(!withSidewalks)buildingCandidates.push({body:gBody});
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

  const addPhysicsDecoration=(mesh:THREE.Group,body:CANNON.Body)=>{body.material=propMat;world.addBody(body);scene.add(mesh);physicsDecorations.push({mesh,body,spawnPos:[body.position.x,body.position.y,body.position.z],spawnQuat:[body.quaternion.x,body.quaternion.y,body.quaternion.z,body.quaternion.w]});};
  const fountainSources = buildDistrictLandmarks({
    registerBuilding,
    scene,minimapRects,occluders,ceilingBoxes,anisotropy,paving:sidewalkMat,asphalt:roadMat,fixture:registerBreakableFixture,
    collider:addStaticBoxCollider,register:registerOccluder,prop:spawnProp,ramp:addSolidEasedRampZ,
    addToy:addPhysicsDecoration,
  });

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
    skyline?: CityLot['skyline'];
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
    minimapRects.push({ id,x, z, w, d, kind: 'building' });

    if(style==='residential'||opts.skyline){
      const architecture=buildNeighborhoodArchitecture({lot:{...opts,style},baseY,shared:shaderUniforms,anisotropy,collider:addStaticBoxCollider,register:registerOccluder});
      scene.add(architecture.group);
      const {min,max}=architecture.bounds;
      occluders.push({id,name:id,bounds:{minX:min.x,maxX:max.x,minY:min.y,maxY:max.y,minZ:min.z,maxZ:max.z},fadeMaterials:architecture.fadeMaterials,currentOpacity:1,targetOpacity:1});
      registerBuilding(id,architecture.group);
      return;
    }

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

    const hexStr = '#d9d3c7';
    const facadeTex = createBuildingFacadeTexture(
      hexStr,
      style === 'curtain_wall' ? '#90aaa4' : '#8b9e94',
      anisotropy,
      Math.max(1, Math.round(w / 12)),
      Math.max(1, Math.round(h / 9)),
      style,
    );
    const mainMat = applyBrunoSimonLighting(
      new THREE.MeshStandardMaterial({
        map: facadeTex,
        color: masonryColor(bodyColor),
        emissiveMap:createWindowGlowTexture(anisotropy,Math.max(1,Math.round(w/12)),Math.max(1,Math.round(h/9)),style),
        emissive:0xffd2a1,emissiveIntensity:.25,
        roughness: 0.86,
        metalness: 0.02,
      }),
      shaderUniforms,
    );
    addSolidRoofColor(mainMat,[0x79918b,0xb59a7e,0x8397a1][Number(id.split('-').pop())%3]);
    mainMat.userData.nightLight=true;mainMat.userData.noPointLight=true;mainMat.userData.windowLight=true;
    fadeMaterials.push(mainMat);

    const accMat = mkMat(masonryColor(accentColor).getHex(), 0.78, 0.05);
    const trimMat = mkMat(0x56645b, 0.8, 0.12);
    const stoneMat = mkMat(0xd8cbb3, 0.9, 0.0);
    const lobbyGlassMat = mkMat(0x728f88, 0.48, 0.12);

    const embed = 6.0;
    const lowerH = setbackTier ? h * 0.64 : h;
    const hull = new THREE.Mesh(softBox(w, lowerH + embed, d), mainMat);
    hull.position.set(x, baseY + (lowerH - embed) / 2, z);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);
    registerOccluder(hull, mainMat, false);

    const structuralMeshes=new Set<THREE.Object3D>([hull]);

    // Architectural Style Structural Detailing (pilaster fins, balconies, podium colonnades)
    if (style === 'art_deco' || style === 'masonry') {
      // Corner pilaster columns + projecting intermediate cornice belt
      for (const cx of [-w * 0.48, w * 0.48]) {
        for (const cz of [-d * 0.48, d * 0.48]) {
          const pilaster = new THREE.Mesh(softBox(1.4, lowerH, 1.4), stoneMat.clone());
          pilaster.position.set(x + cx, baseY + lowerH * 0.5, z + cz);
          group.add(pilaster);
        }
      }
      const belt = new THREE.Mesh(softBox(w + 0.8, 0.8, d + 0.8), stoneMat.clone());
      belt.position.set(x, baseY + lowerH - 0.4, z);
      group.add(belt);
    }

    if (setbackTier) {
      const upperMat = applyBrunoSimonLighting(mainMat.clone(),shaderUniforms);
      addSolidRoofColor(upperMat,0x81958d);
      const upperH = h * 0.4;
      const upper = new THREE.Mesh(softBox(w * 0.7, upperH, d * 0.7), upperMat);
      upper.position.set(x, baseY + lowerH + upperH / 2 - 0.5, z);
      upper.castShadow = true;
      group.add(upper);structuralMeshes.add(upper);
      registerOccluder(upper, upperMat, false);
    }

    const plinth = new THREE.Mesh(softBox(w + 0.7, 0.65, d + 0.7, 0.12), stoneMat);
    plinth.position.set(x, baseY + 0.3, z);
    plinth.receiveShadow = true; group.add(plinth);

    // Retail Ground Floor Podium & Glazed Entrance Lobby
    const lobbyBandMat = trimMat.clone();
    const lobbyBand = new THREE.Mesh(softBox(w + 0.35, 4.0, d + 0.35), lobbyBandMat);
    lobbyBand.position.set(x, baseY + 2.0, z);
    const lobbyDoor = new THREE.Mesh(softBox(w * 0.48, 3.0, d + 0.48), lobbyGlassMat);
    lobbyDoor.position.set(x, baseY + 1.5, z);
    group.add(lobbyBand, lobbyDoor);

    // Rooftop Parapet Crown + HVAC Mechanical Penthouse
    const crownW = w * (setbackTier ? 0.72 : 1.035);
    const crownD = d * (setbackTier ? 0.72 : 1.035);
    const crown = new THREE.Mesh(softBox(crownW, 0.75, crownD, 0.18), accMat.clone());
    crown.position.set(x, baseY + h + 0.25, z);
    crown.castShadow = true;
    const hvac = new THREE.Mesh(softBox(crownW * 0.35, 1.8, crownD * 0.35), stoneMat.clone());
    hvac.position.set(x - crownW * 0.2, baseY + h + 1.5, z - crownD * 0.15);
    group.add(crown, hvac);

    if (hasHelipad) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.22, w * 0.22, 0.22, 16), trimMat);
      pad.position.set(x + crownW * 0.15, baseY + h + 1.9, z + crownD * 0.1);
      const hBar = new THREE.Mesh(softBox(w * 0.2, 0.25, 0.45), mkMat(0xfacc15, 0.4));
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
      const awning = new THREE.Mesh(softBox(w * 0.78, 0.42, 3.0), accMat);
      awning.position.set(x, baseY + 4.1, z + d / 2 + 1.3);
      awning.rotation.x = 0.22;
      group.add(awning);
    }

    const details=new THREE.Group();details.name='Building details';details.userData.lodDistance=120;
    for(const child of [...group.children])if(!structuralMeshes.has(child))details.add(child);
    group.add(details);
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
    registerBuilding(id,group);
  };

  // High-Density Multi-District City Buildings across ALL sectors (-520..+520, -500..+520)
  const cityBuildings = planCityLots();

  for (const b of cityBuildings) {
    addCityBuilding(b);
  }

  const fixtureSpaces=addCityDetails(scene,cityBuildings,addStaticBoxCollider,registerBreakableFixture,spawnProp);
  addResidentialLandscape(scene,cityBuildings,groundHeightAt,(kind,x,z,rotation,y)=>{
    const tree=spawnProp(kind,x,z,rotation,y);
    // Planted trees fracture on impact; their intact trunks need no dynamic solver body.
    tree.body.type=CANNON.Body.STATIC;tree.body.mass=0;tree.body.updateMassProperties();
    tree.mesh.userData.dynamicAsset=true;
    return tree;
  });
  buildBeachDressing(scene,addStaticBoxCollider,addPhysicsDecoration,registerBreakableFixture);
  addGeneratedCarts(scene,registerBreakableFixture);
  // A compact harbor square anchors the new street blocks beyond the bridge.
  const harborFloor=groundHeightAt(-52,333),square=new THREE.Mesh(new THREE.BoxGeometry(34,.12,26),sidewalkMat);square.position.set(-52,harborFloor+.03,333);square.receiveShadow=true;scene.add(square);
  addStaticBoxCollider(-52,harborFloor-.03,333,17,.06,13,0,false);
  for(const [x,z,rotation] of [[-64,333,Math.PI/2],[-40,333,-Math.PI/2],[-52,321,0]])spawnProp('bench',x,z,rotation,harborFloor+.1);
  for(const [x,z] of [[-67,322],[-37,322]])spawnProp('treeRound',x,z,0,harborFloor);
  spawnProp('hydrant',-36,344,0,harborFloor);spawnProp('trashCan',-66,343,0,harborFloor);
  minimapRects.push({x:-52,z:333,w:34,d:26,label:'HARBOR SQUARE',kind:'park'});

  buildConstructionYard({registerBuilding,scene,minimapRects,occluders,ceilingBoxes,anisotropy,paving:sidewalkMat,asphalt:roadMat,fixture:registerBreakableFixture,collider:addStaticBoxCollider,register:registerOccluder,prop:spawnProp,ramp:addSolidEasedRampZ,addToy:addPhysicsDecoration});
  addCarCarrierTruck(65,285,Math.PI/2);
  const bowlingFloor=new THREE.Mesh(new THREE.BoxGeometry(19,.12,51),sidewalkMat);bowlingFloor.position.set(-139,.06,57);bowlingFloor.receiveShadow=true;scene.add(bowlingFloor);
  minimapRects.push({x:-139,z:58,w:48,d:72,label:'BOWLING YARD',kind:'park'});
  for(let row=0;row<4;row++)for(let col=0;col<=row;col++)spawnProp('bowlingPin',-139+(col-row/2)*1.8,72+row*1.8,0,.12);
  spawnProp('bowlingBall',-139,49,0,.12);
  const lighthouseBeam: THREE.Group | undefined = undefined;

  // ============================================================
  // 13. FULL-MAP SIDEWALK FURNITURE, OUTER DISTRICT PROPS & PEDESTRIANS
  // ============================================================
  const roadsideSites = curbSites();
  for(let i=0;i<roadsideSites.length;i++){
    const site=roadsideSites[i];
    const px=site.x+site.outX*4.15,pz=site.z+site.outZ*4.15;
    if(i%7===0){
      const y=groundHeightAt(site.x,site.z);
      const clear=!solidColliders.some(box=>y+1.7>box.minY&&y<box.maxY&&site.x>box.minX-2.4&&site.x<box.maxX+2.4&&site.z>box.minZ-2.4&&site.z<box.maxZ+2.4);
      if(clear)spawnProp('parkedCar',site.x,site.z,site.rotation,y+.04);
    }
    if(insideLandmark(px,pz,.6))continue;
    const fixtureClear=!fixtureSpaces.some(space=>Math.hypot(px-space.x,pz-space.z)<space.radius+(i%4===1?2:0));
    if(fixtureClear&&i%4===0)spawnProp('lamp',px,pz,site.rotation);
    else if(fixtureClear&&i%4===1)spawnProp('treeRound',px,pz,site.rotation);
    if(i%11===0)spawnProp('hydrant',px+Math.sin(site.rotation)*3,pz+Math.cos(site.rotation)*3,site.rotation);
    if(i%13===0)spawnProp('trashCan',px-Math.sin(site.rotation)*3,pz-Math.cos(site.rotation)*3,site.rotation);
  }

  for(let i=props.length-1;i>=0;i--){const prop=props[i];if(prop.isTree&&fixtureSpaces.some(space=>Math.hypot(prop.spawnPos[0]-space.x,prop.spawnPos[2]-space.z)<space.radius+2)){scene.remove(prop.mesh);world.removeBody(prop.body);props.splice(i,1);}}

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
    const y = groundHeightAt(x, z)+footwaySurfaceHeightAt(x,z);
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

  for(let i=3;i<roadsideSites.length;i+=15){
    const site=roadsideSites[i],s=Math.sin(site.rotation),c=Math.cos(site.rotation);
    const x=site.x+site.outX*2.6,z=site.z+site.outZ*2.6,alongX=Math.abs(s)>Math.abs(c);
    const bounds={minX:x-(alongX?3:.6),maxX:x+(alongX?3:.6),minY:-1,maxY:20,minZ:z-(alongX?.6:3),maxZ:z+(alongX?.6:3)};
    spawnActor('pedestrian',x,z,bounds);
  }
  for(const [x,z] of [[41,95],[78,96],[201,96],[242,96]]){
    const bounds={minX:x-4,maxX:x+4,minY:-1,maxY:5,minZ:z-1,maxZ:z+1};
    spawnActor('pedestrian',x,z,bounds);spawnActor('dog',x+1,z,bounds);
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
  spawnPickup('nitro', -206, -71, 11.8);
  spawnPickup('nitro', 220, -16);
  spawnPickup('nitro', 0, 195, 9.7 - groundHeightAt(0, 195));
  spawnPickup('nitro', 50, -290);

  for (const [cx, cz] of [
    [0, -36], [0, 36], [-80, 0], [80, 0],
    [62, -40], [-62, -40], [-220, 0], [220, 0],
    [-120, 112], [160, 112], [50, -290], [-320, 0], [320, 0], [0, 285], [0, 480],
  ]) {
    spawnPickup('coin', cx, cz);
  }

  const cloudsGroup = new THREE.Group();
  const trafficLoops = cityTrafficLoops();

  const trafficWaypoints: [number, number][] = trafficLoops[0];


  const voxelExcluded=new Set<THREE.Object3D>([...existingObjects,...actors.map(actor=>actor.mesh),skyDome,waterMesh,...props.filter(prop=>prop.isTree).map(prop=>prop.mesh)]);
  registerOverheadOccluders(scene,occludableMeshes,ceilingBoxes,props,groundHeightAt);
  const demolitionBuildings:DemolitionBuilding[]=demolitionRoots.map(({id,root})=>{
    const box=new THREE.Box3().setFromObject(root),zone=occluders.find(item=>item.id===id);
    if(zone)box.union(new THREE.Box3(new THREE.Vector3(zone.bounds.minX,zone.bounds.minY,zone.bounds.minZ),new THREE.Vector3(zone.bounds.maxX,zone.bounds.maxY,zone.bounds.maxZ)));
    for(const ramp of rampAttachments){if(ramp.parent!==scene)continue;const rampBox=new THREE.Box3().setFromObject(ramp),center=rampBox.getCenter(new THREE.Vector3());if(center.x>=box.min.x-3&&center.x<=box.max.x+3&&center.z>=box.min.z-3&&center.z<=box.max.z+3){root.attach(ramp);box.union(rampBox);}}
    const inside=(x:number,z:number)=>x>=box.min.x-.2&&x<=box.max.x+.2&&z>=box.min.z-.2&&z<=box.max.z+.2;
    const candidates=buildingCandidates.filter(item=>inside((item.body.aabb.lowerBound.x+item.body.aabb.upperBound.x)/2,(item.body.aabb.lowerBound.z+item.body.aabb.upperBound.z)/2));
    const walls=candidates.flatMap(item=>item.wall?[item.wall]:[]),roofs=ceilingBoxes.filter(b=>inside((b.minX+b.maxX)/2,(b.minZ+b.maxZ)/2));
    const bounds={minX:box.min.x,maxX:box.max.x,minY:box.min.y,maxY:box.max.y,minZ:box.min.z,maxZ:box.max.z};
    const blockers=[bounds,...walls,...roofs,...(zone?[zone.bounds,...(zone.interiorBounds?[zone.interiorBounds]:[])]:[])];
    for(const entry of occludableMeshes){let parent:THREE.Object3D|null=entry.mesh;while(parent&&parent!==root)parent=parent.parent;if(parent===root){entry.owner=root;blockers.push(entry.bounds);}}
    return {id,root,bounds,walls,blockers,bodies:candidates.map(item=>item.body),mapRect:minimapRects.find(item=>item.id===id),destroyed:false};
  });
  terrainMesh.userData.noVoxel=true;if(cloudsGroup)cloudsGroup.userData.natural=true;
  for(const root of scene.children)if(!voxelExcluded.has(root))voxelizeObject(root,.35);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const map = (material as THREE.MeshStandardMaterial).map;
      if (map === asphaltTex || map === sidewalkTex) {
        surfaceUVs(object.geometry, map === asphaltTex ? 3 : 3.2);
        break;
      }
    }
  });

  for(const entry of occludableMeshes)entry.material=entry.mesh.material as THREE.MeshStandardMaterial;
  for(const entry of occluders)entry.fadeMaterials=entry.fadeMaterials.map(material=>convertedVoxelMaterial(material) as THREE.MeshStandardMaterial);
  if(import.meta.env.DEV)document.body.dataset.voxel=JSON.stringify(voxelStats);
  const fixtureBatcher=params.editableExport?undefined:new FixtureBatcher(scene,props);
  if(!params.editableExport)batchStaticScenery(scene,new Set<THREE.Object3D>([...existingObjects,...props.map(p=>p.mesh),...actors.map(a=>a.mesh),...pickups.map(p=>p.mesh),...physicsDecorations.map(p=>p.mesh),skyDome,waterMesh,cargoShip]),new Set(occludableMeshes.map(entry=>entry.mesh)));
  return compactCity(scene,world,{
    demolitionBuildings,
    fixtureBatcher,
    fountainSources,
    physicsDecorations,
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
  },existingObjects);
}
