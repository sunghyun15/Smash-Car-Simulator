import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  applySmashScore,
  bridgeDeckHeightAt,
  CAMERA_OFFSETS,
  clampVehicleAboveGround,
  COLLISION_GROUPS,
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
  shouldSkipDeckOcclusion,
  snapToShadowTexel,
  VEHICLE_SPECS,
  WORLD_PLAYABLE_RADIUS,
} from './rules';
import { soundEngine } from './audio';
import { createContactShadowTexture } from './textures';
import { createAiCarVisual, createPlayerCarVisual } from './models';
import { ParticleSystem } from './particles';
import { buildCityWorld } from './world';
import type {
  AiVehicle,
  CameraPreset,
  DestructibleProp,
  GameState,
  HudSnapshot,
  MinimapData,
  MinimapEntity,
  VehicleId,
} from './types';

export interface EngineCallbacks {
  onStateChange: (state: GameState) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onFastTick?: (speedKmh: number, nitroRatio: number, minimap: MinimapData) => void;
}

export interface EngineHandle {
  startGame: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  restartGame: () => void;
  returnToTitle: () => void;
  selectVehicle: (id: VehicleId) => void;
  cycleCamera: () => CameraPreset;
  flipCar: () => void;
  getMinimapRects: () => ReturnType<typeof buildCityWorld>['minimapRects'];
  dispose: () => void;
}

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecRight = new THREE.Vector3();
const _cannonVec = new CANNON.Vec3();
const _invChassisQuat = new CANNON.Quaternion();
const _wheelLocalVec = new CANNON.Vec3();
const _quatA = new CANNON.Quaternion();
const _raycaster = new THREE.Raycaster();
const _rayOrigin = new THREE.Vector3();
const _rayTarget = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _occludeHitSet = new Set<THREE.Object3D>();
const _raySamplePts: [number, number, number][] = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
];

const BEST_SCORE_STORAGE_KEY = 'smash_city_best_score_v3';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function mountCitySimulation(
  container: HTMLElement,
  callbacks: EngineCallbacks,
  initialVehicle: VehicleId = 'hatch',
  autostart = false,
): EngineHandle {
  const isSoftwareGl = detectSoftwareGl();

  // ============================================================
  // 1. THREE.JS RENDERER, SCENE, ENVIRONMENT & LIGHTING
  // ============================================================
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const rect = container.getBoundingClientRect();
  const initW = Math.max(320, rect.width || window.innerWidth);
  const initH = Math.max(240, rect.height || window.innerHeight);
  renderer.setSize(initW, initH);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color(0xf6d4b8);
  scene.background = skyColor;
  scene.fog = new THREE.Fog(0xf7c9a8, 420, 1180);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(CAMERA_OFFSETS.chase.fov, initW / initH, 0.5, 1200);
  camera.position.set(0, 5.2, 16);
  camera.lookAt(0, 1.5, 0);

  const hemiLight = new THREE.HemisphereLight(0x8ec8ff, 0xe89c68, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff3de, 1.95);
  sunLight.position.set(64, 92, 48);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 260;
  const shadowSpan = 72;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 3;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight(0x8be0ff, 0.42);
  rimLight.position.set(-55, 36, -45);
  scene.add(rimLight);

  // ============================================================
  // 2. CANNON-ES PHYSICS WORLD & STIFF SOLID BUILDING CONTACTS
  // ============================================================
  const world = new CANNON.World();
  world.gravity.set(0, -19, 0);
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  (world.solver as CANNON.GSSolver).iterations = 18;
  world.defaultContactMaterial.contactEquationStiffness = 1e8;
  world.defaultContactMaterial.contactEquationRelaxation = 2;

  const groundMat = new CANNON.Material('ground');
  const propMat = new CANNON.Material('prop');
  const carMat = new CANNON.Material('car');

  world.addContactMaterial(
    new CANNON.ContactMaterial(carMat, groundMat, {
      friction: 0.02,
      restitution: 0.0,
      contactEquationStiffness: 1e8,
      contactEquationRelaxation: 2,
    }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(propMat, groundMat, {
      friction: 0.55,
      restitution: 0.25,
    }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(carMat, propMat, {
      friction: 0.12,
      restitution: 0.35,
    }),
  );

  // ============================================================
  // 3. BUILD EXPANDED WORLD, PARTICLES & FRACTURE DEBRIS
  // ============================================================
  const anisotropy = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
  const shadowTex = createContactShadowTexture();
  const particles = new ParticleSystem();
  scene.add(particles.mesh);
  scene.add(particles.skidMesh);
  scene.add(particles.fragmentGroup);

  const worldData = buildCityWorld({
    scene,
    world,
    groundMat,
    propMat,
    anisotropy,
    shadowTex,
  });

  const occludeMeshesOnly: THREE.Mesh[] = worldData.occludableMeshes.map((e) => e.mesh);

  const bodyIdToProp = new Map<number, DestructibleProp>();
  for (const p of worldData.props) {
    bodyIdToProp.set(p.body.id, p);
  }
  const bodyIdToAiCar = new Map<number, AiVehicle>();

  // ============================================================
  // 4. PLAYER VEHICLE & SANDBOX STATE (3RD-PERSON, NO POLICE)
  // ============================================================
  let gameState: GameState = autostart ? 'playing' : 'title';
  document.body.dataset.state = gameState;

  let currentVehicleId: VehicleId = initialVehicle;
  let cameraPreset: CameraPreset = 'chase';
  let bestScore = 0;
  try {
    bestScore = Number(localStorage.getItem(BEST_SCORE_STORAGE_KEY) || '0') || 0;
  } catch {
    bestScore = 0;
  }

  let score = 0;
  let combo = 0;
  let comboTimer = 0;
  let propsSmashed = 0;
  let nitro = VEHICLE_SPECS[currentVehicleId].nitroCapacity;
  let elapsedSeconds = 0;
  let lastSmashLabel: string | null = null;
  let lastSmashLabelTimer = 0;
  let hitstopTimer = 0;
  let trauma = 0;
  let driftSoundCooldown = 0;
  let wallBumpCooldown = 0;
  let skidCooldown = 0;
  let nextAiId = 1;
  let titlePanAngle = 0.65;
  let camYaw = Math.PI; // Car spawns facing -Z (North down Central Ave)
  let camCeilingHeight = CAMERA_OFFSETS[cameraPreset].height;
  let camCeilingDist = CAMERA_OFFSETS[cameraPreset].dist;
  let camAnchorY = 1.4;
  let camSmoothSpeed = 0;
  let camPullFraction = 1.0;
  let toyOrAiImpactThisFrame = false;
  let stuckFlippedTimer = 0;
  let recoveringFlipTimer = 0;

  let playerVisual = createPlayerCarVisual(VEHICLE_SPECS[currentVehicleId], shadowTex);
  let chassisBody!: CANNON.Body;
  let vehicle!: CANNON.RaycastVehicle;
  const aiVehicles: AiVehicle[] = [];

  const spawnPlayerVehicle = (vehicleId: VehicleId, keepPosition = false) => {
    let savedPos: [number, number, number] | null = null;
    let savedQuat: [number, number, number, number] | null = null;
    if (keepPosition && chassisBody) {
      savedPos = [chassisBody.position.x, chassisBody.position.y + 0.5, chassisBody.position.z];
      savedQuat = [chassisBody.quaternion.x, chassisBody.quaternion.y, chassisBody.quaternion.z, chassisBody.quaternion.w];
    }

    if (vehicle) vehicle.removeFromWorld(world);
    if (chassisBody) world.removeBody(chassisBody);
    if (playerVisual) {
      scene.remove(playerVisual.group);
      for (const w of playerVisual.wheels) scene.remove(w);
    }

    currentVehicleId = vehicleId;
    stuckFlippedTimer = 0;
    recoveringFlipTimer = 0;
    const spec = VEHICLE_SPECS[vehicleId];
    playerVisual = createPlayerCarVisual(spec, shadowTex);
    scene.add(playerVisual.group);
    for (const w of playerVisual.wheels) scene.add(w);

    const [cw, ch, cl] = spec.chassisSize;
    chassisBody = new CANNON.Body({
      mass: spec.mass,
      material: carMat,
      linearDamping: 0.05,
      angularDamping: 0.48,
      collisionFilterGroup: COLLISION_GROUPS.CAR,
      collisionFilterMask: -1,
    });
    chassisBody.addShape(new CANNON.Box(new CANNON.Vec3(cw / 2, ch / 2, cl / 2)), new CANNON.Vec3(0, 0.06, 0));
    chassisBody.addShape(
      new CANNON.Box(new CANNON.Vec3(cw * 0.46, 0.18, cl * 0.42)),
      new CANNON.Vec3(0, -0.15, 0),
    );

    if (savedPos && savedQuat) {
      chassisBody.position.set(savedPos[0], savedPos[1], savedPos[2]);
      chassisBody.quaternion.set(savedQuat[0], savedQuat[1], savedQuat[2], savedQuat[3]);
    } else {
      chassisBody.position.set(0, 0.95, 8);
      chassisBody.quaternion.setFromEuler(0, Math.PI, 0);
      camYaw = Math.PI;
    }
    chassisBody.previousPosition.copy(chassisBody.position);
    chassisBody.interpolatedPosition.copy(chassisBody.position);
    chassisBody.previousQuaternion.copy(chassisBody.quaternion);
    chassisBody.interpolatedQuaternion.copy(chassisBody.quaternion);
    chassisBody.updateAABB();
    world.addBody(chassisBody);

    vehicle = new CANNON.RaycastVehicle({
      chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOptions = {
      radius: spec.wheelRadius,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: spec.suspensionStiffness,
      suspensionRestLength: spec.suspensionRestLength + 0.04,
      frictionSlip: 6.2,
      dampingRelaxation: 4.8,
      dampingCompression: 6.0,
      maxSuspensionForce: 120000,
      rollInfluence: 0.005,
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(),
      maxSuspensionTravel: 0.28,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    const trackW = cw * 0.52;
    const wheelZ = cl * 0.34;
    const wheelY = 0.0;

    for (const [wx, wy, wz] of [
      [-trackW, wheelY, wheelZ],
      [trackW, wheelY, wheelZ],
      [-trackW, wheelY, -wheelZ],
      [trackW, wheelY, -wheelZ],
    ] as [number, number, number][]) {
      wheelOptions.chassisConnectionPointLocal.set(wx, wy, wz);
      vehicle.addWheel(wheelOptions);
    }

    vehicle.addToWorld(world);

    chassisBody.addEventListener('collide', (ev: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
      if (gameState !== 'playing') return;
      const other = ev.body;
      const relVel = Math.abs(ev.contact.getImpactVelocityAlongNormal());

      const prop = bodyIdToProp.get(other.id);
      if (prop && !prop.smashed) {
        if (prop.isPhysicsToy) toyOrAiImpactThisFrame = true;
        const carSpd = Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z);
        const impactKmh = Math.max(relVel, carSpd) * 3.6;
        if (impactKmh >= getPropSmashMinSpeedKmh(prop.kind)) {
          handlePropSmash(prop, Math.max(relVel, carSpd));
          return;
        }
      }

      const aiCar = bodyIdToAiCar.get(other.id);
      if (aiCar) {
        toyOrAiImpactThisFrame = true;
        if (relVel > 4.5) {
          const specCur = VEHICLE_SPECS[currentVehicleId];
          const carSpd = Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z);
          const launchPower = Math.max(relVel, carSpd) * (specCur.mass / 720);

          trauma = Math.min(1, trauma + Math.min(0.6, launchPower * 0.025));
          soundEngine.playSmash(Math.min(1.6, launchPower * 0.08));
          particles.spawnBurst(other.position.x, other.position.y + 0.7, other.position.z, 12, 0xfbbf24, {
            speed: 9,
            upward: 6,
            scale: 1.2,
          });

          if (launchPower > 10 && aiCar.launchedTimer <= 0) {
            launchAiCar(aiCar, launchPower);
          }
        }
      }
    });
  };

  const PROP_LABELS: Record<string, string> = {
    hydrant: '소화전 폭발!',
    barrel: '드럼통 폭파!',
    lamp: '가로등 절단!',
    parkedCar: '주차 차량 분쇄!',
    cafeTable: '테라스 산산조각!',
    rack: '진열대 박살!',
    cart: '쇼핑카트 날리기!',
    glassPanel: '유리문 돌파!',
    busStop: '버스 정류장 돌파!',
    bollard: '볼라드 격파!',
    parkingBarrier: '주차 차단기 돌파!',
    flowerBed: '화단 분쇄!',
    hoop: '농구 골대 박살!',
    bowlingPin: '볼링 스트라이크!',
    bowlingBall: '볼링공 강타!',
    crate: '상자 분쇄!',
    cone: '라바콘 격파!',
    bench: '벤치 박살!',
    mailbox: '우체통 파괴!',
    trashCan: '쓰레기통 격파!',
    sign: '표지판 절단!',
    fence: '울타리 돌파!',
    treePine: '소나무 쓰러뜨림!',
    treeRound: '가로수 격파!',
    treePalm: '야자수 절단!',
    billboard: '대형 광고판 붕괴!',
    waterTower: '대형 급수탑 붕괴!',
    brickWall: '벽돌 벽 돌파!',
    gasCanopy: '주유소 캐노피 폭파!',
    containerStack: '컨테이너 붕괴!',
  };

  const handlePropSmash = (prop: DestructibleProp, impactSpeed: number) => {
    if (prop.smashed) return;
    const spec = VEHICLE_SPECS[currentVehicleId];
    const px = prop.body.position.x;
    const py = prop.body.position.y;
    const pz = prop.body.position.z;
    const dirX = px - chassisBody.position.x;
    const dirZ = pz - chassisBody.position.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const ndx = dirX / len;
    const ndz = dirZ / len;

    // Bruno-Simon live rigid-body toy physics: cones, crates, bowling pins/balls, carts & bollards
    // physically scatter, roll, and knock into each other instead of instantly vanishing!
    if (prop.isPhysicsToy) {
      if (prop.smashCooldown > 0) return;
      prop.smashCooldown = 0.9;
      prop.scatterTimer = 9.0;
      prop.body.wakeUp();

      const push = prop.kind === 'bowlingBall'
        ? Math.min(34, 14 + impactSpeed * 1.15)
        : Math.min(26, 8 + impactSpeed * 0.95);
      const upVel = prop.kind === 'bowlingBall'
        ? 1.8
        : 3.5 + Math.min(5.5, impactSpeed * 0.25);

      prop.body.velocity.set(
        ndx * push + chassisBody.velocity.x * 0.35,
        upVel,
        ndz * push + chassisBody.velocity.z * 0.35,
      );
      prop.body.angularVelocity.set(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 12,
      );

      chassisBody.velocity.x *= 0.985;
      chassisBody.velocity.z *= 0.985;

      propsSmashed += 1;
      const res = applySmashScore({
        basePoints: prop.points,
        currentScore: score,
        currentCombo: combo,
        vehicleMultiplier: spec.smashMultiplier,
      });
      score = res.nextScore;
      combo = res.nextCombo;
      comboTimer = res.comboTimer;
      lastSmashLabel = `${PROP_LABELS[prop.kind] ?? '오브젝트 격파!'} +${res.awarded}`;
      lastSmashLabelTimer = 1.6;
      if (score > bestScore) {
        bestScore = score;
        try {
          localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(bestScore));
        } catch {
          // ignore storage error
        }
      }

      soundEngine.playSmash(Math.min(1.2, impactSpeed * 0.08));
      trauma = Math.min(1, trauma + 0.08);
      const burstCol = prop.kind === 'cone' ? 0xf97316 : prop.kind === 'crate' ? 0xd97706 : prop.kind === 'bowlingBall' ? 0x38bdf8 : 0xfefce8;
      particles.spawnBurst(px, py + 0.4, pz, 7, burstCol, { speed: 5, upward: 4.5, scale: 0.78 });
      return;
    }

    prop.smashed = true;
    prop.smashCooldown = 0.6;
    prop.respawnTimer = prop.isLargeStructure ? 35 : 24;

    prop.mesh.visible = false;
    prop.body.collisionResponse = false;
    prop.body.collisionFilterMask = 0;
    prop.body.sleep();

    const q = prop.mesh.quaternion;
    particles.spawnFracturePieces(px, py, pz, q, prop.parts, ndx, ndz, impactSpeed);

    const slowdown = prop.isLargeStructure ? 0.85 : prop.isTree ? 0.92 : 0.97;
    chassisBody.velocity.x *= slowdown;
    chassisBody.velocity.z *= slowdown;

    propsSmashed += 1;
    const res = applySmashScore({
      basePoints: prop.points,
      currentScore: score,
      currentCombo: combo,
      vehicleMultiplier: spec.smashMultiplier,
    });
    score = res.nextScore;
    combo = res.nextCombo;
    comboTimer = res.comboTimer;
    lastSmashLabel = `${PROP_LABELS[prop.kind] ?? '오브젝트 파괴!'} +${res.awarded}`;
    lastSmashLabelTimer = 1.7;
    if (score > bestScore) {
      bestScore = score;
      try {
        localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(bestScore));
      } catch {
        // ignore storage error
      }
    }

    if (prop.isHydrant) {
      prop.hydrantSprayTimer = 4.2;
      soundEngine.playHydrantBurst();
      particles.spawnBurst(px, py + 0.6, pz, 22, 0x38bdf8, { speed: 5, upward: 13, scale: 1.25, life: 0.78 });
    } else if (prop.isExplosive) {
      soundEngine.playHeavyCollapse();
      hitstopTimer = 0.048;
      trauma = Math.min(1, trauma + 0.52);
      particles.spawnBurst(px, py + 0.8, pz, 28, 0xf97316, { speed: 13, upward: 10, scale: 1.6, life: 0.85 });
      particles.spawnBurst(px, py + 1.0, pz, 12, 0xfef08a, { speed: 10, upward: 11, scale: 1.2, life: 0.6 });
    } else if (prop.isLargeStructure) {
      soundEngine.playHeavyCollapse();
      hitstopTimer = 0.045;
      trauma = Math.min(1, trauma + 0.48);
      particles.spawnBurst(px, py + 1.2, pz, 26, 0xe2e8f0, { speed: 11, upward: 8, scale: 1.5, life: 0.85 });
    } else if (prop.isTree) {
      soundEngine.playTreeCrack();
      hitstopTimer = 0.032;
      trauma = Math.min(1, trauma + 0.25);
      particles.spawnBurst(px, py + 1.5, pz, 18, 0x22c55e, { speed: 8, upward: 7, scale: 1.15, life: 0.75 });
      particles.spawnBurst(px, py + 0.5, pz, 8, 0x78350f, { speed: 6, upward: 5, scale: 0.85 });
    } else {
      soundEngine.playSmash(Math.min(1.4, impactSpeed * 0.09));
      trauma = Math.min(1, trauma + 0.14);
      if (impactSpeed > 15) hitstopTimer = 0.028;
      const burstCol = prop.kind === 'glassPanel' ? 0xbae6fd : prop.kind === 'bench' ? 0xd97706 : 0xe2e8f0;
      particles.spawnBurst(px, py + 0.5, pz, 11, burstCol, { speed: 7, upward: 6, scale: 0.95 });
    }
  };

  const launchAiCar = (ai: AiVehicle, power: number) => {
    ai.launchedTimer = 3.2;
    ai.body.type = CANNON.Body.DYNAMIC;
    ai.body.mass = 680;
    ai.body.updateMassProperties();
    ai.body.collisionResponse = true;
    ai.body.collisionFilterMask =
      COLLISION_GROUPS.GROUND | COLLISION_GROUPS.CAR | COLLISION_GROUPS.TOY | COLLISION_GROUPS.AI;
    ai.body.wakeUp();

    const dx = ai.body.position.x - chassisBody.position.x;
    const dz = ai.body.position.z - chassisBody.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const push = Math.min(28, 12 + power * 0.8);
    ai.body.velocity.set((dx / len) * push, 7.5 + Math.random() * 4, (dz / len) * push);
    ai.body.angularVelocity.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

    const res = applySmashScore({
      basePoints: 160,
      currentScore: score,
      currentCombo: combo,
      vehicleMultiplier: VEHICLE_SPECS[currentVehicleId].smashMultiplier,
    });
    score = res.nextScore;
    combo = res.nextCombo;
    comboTimer = res.comboTimer;
    propsSmashed += 1;
    lastSmashLabel = `차량 추돌! +${res.awarded}`;
    lastSmashLabelTimer = 1.8;

    hitstopTimer = 0.042;
    trauma = Math.min(1, trauma + 0.55);
    soundEngine.playExplosion();
    particles.spawnBurst(ai.body.position.x, ai.body.position.y + 0.9, ai.body.position.z, 22, 0xf97316, {
      speed: 11,
      upward: 10,
      scale: 1.4,
    });
  };

  // ============================================================
  // 5. MULTI-LOOP CIVILIAN TRAFFIC VEHICLES (Police Removed!)
  // ============================================================
  const getPropCollisionMask = (isPhysicsToy: boolean | undefined) =>
    isPhysicsToy
      ? COLLISION_GROUPS.GROUND | COLLISION_GROUPS.CAR | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY | COLLISION_GROUPS.AI
      : COLLISION_GROUPS.GROUND | COLLISION_GROUPS.PROP | COLLISION_GROUPS.TOY;

  const trafficSurfaceY = (x: number, z: number) =>
    Math.abs(x) < 12 && z >= 122 && z <= 275 ? bridgeDeckHeightAt(z) : groundHeightAt(x, z);

  const spawnAiVehicle = (loopIdx: number, waypointIdx: number) => {
    const loops = worldData.trafficLoops;
    const safeLoopIdx = ((loopIdx % loops.length) + loops.length) % loops.length;
    const loop = loops[safeLoopIdx];
    const safeWp = ((waypointIdx % loop.length) + loop.length) % loop.length;
    const nextWp = (safeWp + 1) % loop.length;
    const [x0, z0] = loop[safeWp];
    const [x1, z1] = loop[nextWp];
    const x = x0 + (x1 - x0) * 0.35;
    const z = z0 + (z1 - z0) * 0.35;
    const rotY = Math.atan2(x1 - x0, z1 - z0);

    const colors = [0xfacc15, 0x38bdf8, 0xf43f5e, 0xa855f7, 0x10b981, 0xf97316, 0xf472b6, 0x2dd4bf];
    const visual = createAiCarVisual('civilian', shadowTex, colors[nextAiId % colors.length]);
    scene.add(visual.group);

    // Kinematic cruising eliminates ground-mesh collision jitter completely; switches to Dynamic upon player crash!
    const body = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      material: carMat,
      linearDamping: 0.22,
      angularDamping: 0.48,
      collisionResponse: false,
      collisionFilterGroup: COLLISION_GROUPS.AI,
      collisionFilterMask: COLLISION_GROUPS.CAR | COLLISION_GROUPS.TOY,
      shape: new CANNON.Box(new CANNON.Vec3(0.92, 0.52, 1.9)),
    });
    const y = trafficSurfaceY(x, z) + 0.52;
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, rotY, 0);
    body.previousPosition.copy(body.position);
    body.interpolatedPosition.copy(body.position);
    body.previousQuaternion.copy(body.quaternion);
    body.interpolatedQuaternion.copy(body.quaternion);
    body.updateAABB();
    world.addBody(body);

    visual.group.position.set(x, y, z);
    visual.group.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);

    const ai: AiVehicle = {
      id: nextAiId++,
      kind: 'civilian',
      mesh: visual.group,
      wheels: visual.wheels,
      body,
      speed: 8.5 + (nextAiId % 4) * 0.7,
      loopIdx: safeLoopIdx,
      waypointIdx: nextWp,
      stuckTimer: 0,
      lastX: x,
      lastZ: z,
      launchedTimer: 0,
    };
    aiVehicles.push(ai);
    bodyIdToAiCar.set(body.id, ai);
    return ai;
  };

  const resetAllWorldEntities = () => {
    for (const ai of aiVehicles) {
      scene.remove(ai.mesh);
      world.removeBody(ai.body);
      bodyIdToAiCar.delete(ai.body.id);
    }
    aiVehicles.length = 0;

    for (const p of worldData.props) {
      p.smashed = false;
      p.smashCooldown = 0;
      p.respawnTimer = 0;
      p.scatterTimer = 0;
      p.hydrantSprayTimer = 0;
      p.mesh.visible = true;
      p.body.collisionResponse = true;
      p.body.collisionFilterMask = getPropCollisionMask(p.isPhysicsToy);
      p.body.position.set(p.spawnPos[0], p.spawnPos[1], p.spawnPos[2]);
      p.body.quaternion.set(p.spawnQuat[0], p.spawnQuat[1], p.spawnQuat[2], p.spawnQuat[3]);
      p.body.velocity.setZero();
      p.body.angularVelocity.setZero();
      p.body.updateAABB();
      p.body.sleep();
    }

    for (const pk of worldData.pickups) {
      pk.active = true;
      pk.respawnTimer = 0;
      pk.mesh.visible = true;
    }

    // Spawn 8 calm, evenly-spaced civilian traffic cars cruising at urban speeds
    const initialSpawns: [number, number][] = [
      [0, 0],
      [1, 2],
      [2, 0],
      [2, 2],
      [3, 1],
      [4, 0],
      [5, 1],
      [5, 5],
    ];
    for (const [lIdx, wIdx] of initialSpawns) {
      spawnAiVehicle(lIdx, wIdx);
    }
  };

  spawnPlayerVehicle(currentVehicleId);
  resetAllWorldEntities();

  // ============================================================
  // 6. UNIFIED INPUT HYGIENE
  // ============================================================
  const keysPressed = new Set<string>();
  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    keysPressed.add(code);

    if (e.repeat) return;
    soundEngine.unlock();

    if (gameState === 'playing') {
      if (code === 'Escape' || code === 'KeyP') {
        pauseGame();
      } else if (code === 'KeyC') {
        cycleCamera();
      } else if (code === 'KeyR') {
        flipCar();
      }
    } else if (gameState === 'paused') {
      if (code === 'Escape' || code === 'KeyP') {
        resumeGame();
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keysPressed.delete(e.code);
  };

  const clearInputs = () => {
    keysPressed.clear();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', clearInputs);

  const handleResize = () => {
    const r = container.getBoundingClientRect();
    const w = Math.max(320, r.width || window.innerWidth);
    const h = Math.max(240, r.height || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  // ============================================================
  // 7. UPDATE SUBSYSTEMS
  // ============================================================
  const updateVehicleControls = (dt: number) => {
    const spec = VEHICLE_SPECS[currentVehicleId];
    const forward = keysPressed.has('KeyW') || keysPressed.has('ArrowUp');
    const backward = keysPressed.has('KeyS') || keysPressed.has('ArrowDown');
    const left = keysPressed.has('KeyA') || keysPressed.has('ArrowLeft');
    const right = keysPressed.has('KeyD') || keysPressed.has('ArrowRight');
    const drifting = keysPressed.has('Space');
    const boostHeld = keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight');

    if (forward || backward || left || right || boostHeld) {
      chassisBody.wakeUp();
    }

    const forwardVec = _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
    const upVec = _vecB.set(0, 1, 0).applyQuaternion(playerVisual.group.quaternion);
    const rightVec = _vecRight.set(1, 0, 0).applyQuaternion(playerVisual.group.quaternion);
    const vel = chassisBody.velocity;
    const forwardSpeed = vel.x * forwardVec.x + vel.z * forwardVec.z;
    const speedKmh = Math.abs(forwardSpeed) * 3.6;

    // Responsive steering curve at both low and high speeds
    const speedSteerScale = Math.max(0.76, 1.0 - speedKmh / 520);
    const targetSteer =
      (left ? 1 : 0) * spec.maxSteerVal * speedSteerScale -
      (right ? 1 : 0) * spec.maxSteerVal * speedSteerScale;
    const currentSteer = vehicle.wheelInfos[0].steering;
    const nextSteer = THREE.MathUtils.damp(currentSteer, targetSteer, 24, dt);
    vehicle.setSteeringValue(nextSteer, 0);
    vehicle.setSteeringValue(nextSteer, 1);

    let engineForce = 0;
    let brakeForce = 0;
    if (forward) {
      if (forwardSpeed < -1.5) {
        brakeForce = spec.maxBrakeForce;
      } else if (speedKmh < spec.maxSpeedKmh) {
        engineForce = speedKmh < 48 ? spec.maxEngineForce * 1.25 : spec.maxEngineForce;
      }
    } else if (backward) {
      if (forwardSpeed > 1.5) {
        brakeForce = spec.maxBrakeForce;
      } else if (speedKmh < spec.maxSpeedKmh * 0.58) {
        engineForce = -spec.maxEngineForce * 0.85;
      }
    } else {
      brakeForce = 1.6;
    }

    let boosting = false;
    if (boostHeld && nitro > 2 && forward) {
      boosting = true;
      nitro = Math.max(0, nitro - 30 * dt);
      engineForce *= 1.48;
      _cannonVec.set(forwardVec.x * 19 * spec.mass * dt, 0, forwardVec.z * 19 * spec.mass * dt);
      chassisBody.applyImpulse(_cannonVec);
      if (Math.random() < 0.7) {
        particles.spawnBurst(
          chassisBody.position.x - forwardVec.x * 2.0,
          chassisBody.position.y + 0.1,
          chassisBody.position.z - forwardVec.z * 2.0,
          2,
          0x38bdf8,
          { speed: 3.5, upward: 1.5, scale: 0.78, life: 0.28, gravity: 1 },
        );
      }
    } else {
      nitro = Math.min(spec.nitroCapacity, nitro + 14 * dt);
    }

    vehicle.applyEngineForce(-engineForce * 0.6, 0);
    vehicle.applyEngineForce(-engineForce * 0.6, 1);
    vehicle.applyEngineForce(-engineForce * 0.94, 2);
    vehicle.applyEngineForce(-engineForce * 0.94, 3);

    const isActuallyDrifting = drifting && speedKmh > 16;
    vehicle.wheelInfos[0].frictionSlip = 6.2;
    vehicle.wheelInfos[1].frictionSlip = 6.2;
    vehicle.wheelInfos[2].frictionSlip = isActuallyDrifting ? 1.15 : 5.8;
    vehicle.wheelInfos[3].frictionSlip = isActuallyDrifting ? 1.15 : 5.8;

    // Gentle high-speed steering yaw-assist when planted on wheels (without over-rotation)
    const grounded = vehicle.wheelInfos.some((w) => w.isInContact);
    if (grounded && left !== right && speedKmh > 18 && upVec.y > 0.7) {
      const steerSign = (left ? 1 : -1) * (forwardSpeed >= -0.5 ? 1 : -1);
      const yawBoost = Math.min(0.65, (speedKmh / 140) * 0.65) * (isActuallyDrifting ? 1.35 : 1.0);
      chassisBody.angularVelocity.y += steerSign * yawBoost * dt * 4.0;
    }

    // Active lateral grip damping eliminates high-speed sideways sliding while preserving intentional drift
    if (grounded && speedKmh > 10 && upVec.y > 0.72) {
      const gripped = computeLateralGripVelocity(
        vel.x,
        vel.z,
        rightVec.x,
        rightVec.z,
        dt,
        isActuallyDrifting,
      );
      chassisBody.velocity.x = gripped.vx;
      chassisBody.velocity.z = gripped.vz;
      if (left === right && !isActuallyDrifting) {
        chassisBody.angularVelocity.y *= Math.exp(-5.0 * dt);
      }
    }

    vehicle.setBrake(brakeForce, 0);
    vehicle.setBrake(brakeForce, 1);
    vehicle.setBrake(isActuallyDrifting ? spec.maxBrakeForce * 0.4 : brakeForce, 2);
    vehicle.setBrake(isActuallyDrifting ? spec.maxBrakeForce * 0.4 : brakeForce, 3);

    if (isActuallyDrifting) {
      skidCooldown -= dt;
      driftSoundCooldown -= dt;
      const yaw = Math.atan2(forwardVec.x, forwardVec.z);
      if (skidCooldown <= 0) {
        skidCooldown = 0.05;
        const w2 = vehicle.wheelInfos[2].worldTransform.position;
        const w3 = vehicle.wheelInfos[3].worldTransform.position;
        const gy2 = groundHeightAt(w2.x, w2.z);
        const gy3 = groundHeightAt(w3.x, w3.z);
        if (w2.y < gy2 + 0.65) particles.spawnSkid(w2.x, gy2 + 0.04, w2.z, yaw);
        if (w3.y < gy3 + 0.65) particles.spawnSkid(w3.x, gy3 + 0.04, w3.z, yaw);
        particles.spawnBurst((w2.x + w3.x) * 0.5, gy2 + 0.25, (w2.z + w3.z) * 0.5, 2, 0xe2e8f0, {
          speed: 2.2,
          upward: 2.0,
          scale: 0.78,
          life: 0.38,
          gravity: -1,
        });
      }
      if (driftSoundCooldown <= 0) {
        driftSoundCooldown = 0.1;
        soundEngine.playDriftTick();
      }
    }

    // Soft outer perimeter guide inside natural mountain rim & Harbor waterfront guardrails
    const px = chassisBody.position.x;
    const pz = chassisBody.position.z;
    if (Math.abs(px) > WORLD_PLAYABLE_RADIUS) {
      chassisBody.velocity.x -= Math.sign(px) * 26 * dt;
      chassisBody.position.x = THREE.MathUtils.clamp(px, -WORLD_PLAYABLE_RADIUS - 2, WORLD_PLAYABLE_RADIUS + 2);
    }
    if (pz < -WORLD_PLAYABLE_RADIUS) {
      chassisBody.velocity.z += 26 * dt;
      chassisBody.position.z = Math.max(-WORLD_PLAYABLE_RADIUS - 2, pz);
    }
    if (pz > WORLD_PLAYABLE_RADIUS) {
      chassisBody.velocity.z -= 26 * dt;
      chassisBody.position.z = Math.min(WORLD_PLAYABLE_RADIUS + 2, pz);
    }
    if (pz > 129.5 && pz < 264 && Math.abs(px) > 15) {
      // Waterfront guardrail keeping car out of deep ocean channel off the boardwalk / island coast
      if (pz < 195) {
        chassisBody.velocity.z -= 30 * dt;
        chassisBody.position.z = Math.min(129.5, pz);
      } else {
        chassisBody.velocity.z += 30 * dt;
        chassisBody.position.z = Math.max(264, pz);
      }
    }

    const av = chassisBody.angularVelocity;
    const effectiveSpeedKmh = Math.abs(vel.y) > 4.0 ? 99 : Math.hypot(vel.x, vel.z) * 3.6;

    if (recoveringFlipTimer > 0) {
      recoveringFlipTimer = Math.max(0, recoveringFlipTimer - dt);
      chassisBody.wakeUp();
      const mid = computeMidAirUprightAngularVelocity(
        upVec.x,
        upVec.y,
        upVec.z,
        forwardVec.x,
        forwardVec.y,
        forwardVec.z,
        rightVec.y,
      );
      if (mid.upright) {
        recoveringFlipTimer = 0;
        av.x = THREE.MathUtils.damp(av.x, 0, 14, dt);
        av.z = THREE.MathUtils.damp(av.z, 0, 14, dt);
      } else {
        av.x = THREE.MathUtils.damp(av.x, mid.wx, 18, dt);
        av.z = THREE.MathUtils.damp(av.z, mid.wz, 18, dt);
        av.y *= Math.exp(-3.0 * dt);
      }
    } else {
      // Anti-roll stabilizer: only active while reasonably upright so it never fights flip recovery!
      if (upVec.y > 0.65) {
        const antiRoll = computeAntiRollCorrection(rightVec.y, upVec.y, forwardSpeed);
        const rollAngVel = av.x * forwardVec.x + av.y * forwardVec.y + av.z * forwardVec.z;
        const desiredRollDelta = (-rollAngVel * (1 - antiRoll.rollDamp) * 60 - antiRoll.rollTorque) * dt;
        av.x += forwardVec.x * desiredRollDelta;
        av.y += forwardVec.y * desiredRollDelta;
        av.z += forwardVec.z * desiredRollDelta;
      }

      // Keep overturned vehicle awake and trigger a delayed physical hop + upright roll recovery
      if (upVec.y < 0.55) {
        chassisBody.wakeUp();
      }
      const hopRes = computeSelfRightingHopImpulse(upVec.y, rightVec.y, effectiveSpeedKmh, stuckFlippedTimer, dt);
      stuckFlippedTimer = hopRes.nextTimer;
      if (hopRes.trigger) {
        chassisBody.wakeUp();
        chassisBody.position.y += 0.08;
        chassisBody.velocity.y = Math.max(chassisBody.velocity.y, hopRes.hopVy);
        recoveringFlipTimer = 0.95;
        const mid = computeMidAirUprightAngularVelocity(
          upVec.x,
          upVec.y,
          upVec.z,
          forwardVec.x,
          forwardVec.y,
          forwardVec.z,
          rightVec.y,
        );
        av.set(mid.wx, av.y * 0.3, mid.wz);
      }
    }

    return { speedKmh, boosting, drifting: isActuallyDrifting };
  };

  // Deterministic anti-tunneling + terrain safety floor resolver after cannon-es step
  const enforceSolidBuildings = (dt: number) => {
    if (wallBumpCooldown > 0) wallBumpCooldown -= dt;
    const spec = VEHICLE_SPECS[currentVehicleId];
    const radius = spec.chassisSize[0] * 0.56;
    const halfH = spec.chassisSize[1] * 0.55;
    const hit = resolveSolidBuildingOverlap(
      chassisBody.position.x,
      chassisBody.position.y,
      chassisBody.position.z,
      radius,
      halfH,
      worldData.solidColliders,
    );
    if (hit) {
      chassisBody.position.x = hit.x;
      chassisBody.position.z = hit.z;
      const vn = chassisBody.velocity.x * hit.nx + chassisBody.velocity.z * hit.nz;
      if (vn < 0) {
        const impact = Math.abs(vn);
        chassisBody.velocity.x -= (1.18 * vn) * hit.nx;
        chassisBody.velocity.z -= (1.18 * vn) * hit.nz;
        chassisBody.angularVelocity.y *= 0.65;
        if (impact > 7 && wallBumpCooldown <= 0) {
          wallBumpCooldown = 0.22;
          trauma = Math.min(1, trauma + Math.min(0.45, impact * 0.02));
          soundEngine.playWallBump(Math.min(1.3, impact * 0.06));
          particles.spawnBurst(hit.x, chassisBody.position.y + 0.4, hit.z, 8, 0xfbbf24, {
            speed: 5,
            upward: 4,
            scale: 0.75,
          });
        }
      }
    }

    // Hard anti-fall-through terrain clamp so car can NEVER drop beneath terrain Heightfield
    const gY = groundHeightAt(chassisBody.position.x, chassisBody.position.z);
    const clamped = clampVehicleAboveGround(chassisBody.position.y, chassisBody.velocity.y, gY);
    if (clamped.clamped) {
      chassisBody.position.y = clamped.y;
      chassisBody.velocity.y = clamped.vy;
    }
  };

  // Sync car & wheels from Cannon's sub-step interpolated transform so high-speed driving has ZERO jitter!
  const syncCarVisuals = () => {
    const ip = chassisBody.interpolatedPosition;
    const iq = chassisBody.interpolatedQuaternion;
    playerVisual.group.position.set(ip.x, ip.y, ip.z);
    playerVisual.group.quaternion.set(iq.x, iq.y, iq.z, iq.w);

    chassisBody.quaternion.conjugate(_invChassisQuat);
    for (let i = 0; i < vehicle.wheelInfos.length; i++) {
      vehicle.updateWheelTransform(i);
      const t = vehicle.wheelInfos[i].worldTransform;
      _wheelLocalVec.set(
        t.position.x - chassisBody.position.x,
        t.position.y - chassisBody.position.y,
        t.position.z - chassisBody.position.z,
      );
      _invChassisQuat.vmult(_wheelLocalVec, _wheelLocalVec);
      iq.vmult(_wheelLocalVec, _wheelLocalVec);
      const wMesh = playerVisual.wheels[i];
      wMesh.position.set(ip.x + _wheelLocalVec.x, ip.y + _wheelLocalVec.y, ip.z + _wheelLocalVec.z);
      _invChassisQuat.mult(t.quaternion, _quatA);
      iq.mult(_quatA, _quatA);
      wMesh.quaternion.set(_quatA.x, _quatA.y, _quatA.z, _quatA.w);
    }
  };

  // Exact camera-sightline per-mesh semi-transparent occlusion:
  // ONLY meshes that literally block rays from the player's camera to the car fade to 0.44!
  const updateBuildingOcclusion = (dt: number) => {
    const px = chassisBody.position.x;
    const py = chassisBody.position.y;
    const pz = chassisBody.position.z;

    let insideName: string | null = null;
    for (let i = 0; i < worldData.occluders.length; i++) {
      const occ = worldData.occluders[i];
      if (occ.interiorBounds && isPointInsideBox(px, py + 0.6, pz, occ.interiorBounds)) {
        insideName = occ.name;
        break;
      }
    }

    _occludeHitSet.clear();
    _rayOrigin.copy(camera.position);
    _vecRight.set(1, 0, 0).applyQuaternion(playerVisual.group.quaternion);

    _raySamplePts[0][0] = px;
    _raySamplePts[0][1] = py + 0.65;
    _raySamplePts[0][2] = pz;

    _raySamplePts[1][0] = px + _vecRight.x * 0.72;
    _raySamplePts[1][1] = py + 0.55;
    _raySamplePts[1][2] = pz + _vecRight.z * 0.72;

    _raySamplePts[2][0] = px - _vecRight.x * 0.72;
    _raySamplePts[2][1] = py + 0.55;
    _raySamplePts[2][2] = pz - _vecRight.z * 0.72;

    for (let s = 0; s < 3; s++) {
      const pt = _raySamplePts[s];
      _rayTarget.set(pt[0], pt[1], pt[2]);
      _rayDir.subVectors(_rayTarget, _rayOrigin);
      const dist = _rayDir.length();
      if (dist <= 0.45) continue;
      _rayDir.divideScalar(dist);
      _raycaster.set(_rayOrigin, _rayDir);
      _raycaster.near = 0.1;
      _raycaster.far = dist - 0.35;
      const hits = _raycaster.intersectObjects(occludeMeshesOnly, false);
      for (let h = 0; h < hits.length; h++) {
        _occludeHitSet.add(hits[h].object);
      }
    }

    for (let i = 0; i < worldData.occludableMeshes.length; i++) {
      const entry = worldData.occludableMeshes[i];
      const skip = shouldSkipDeckOcclusion(entry.bounds.maxY, entry.isDeck, py);
      entry.targetOpacity = !skip && _occludeHitSet.has(entry.mesh) ? 0.44 : 1.0;

      const prev = entry.currentOpacity;
      entry.currentOpacity = THREE.MathUtils.damp(entry.currentOpacity, entry.targetOpacity, 16, dt);
      if (Math.abs(entry.currentOpacity - prev) > 0.002) {
        const isTransparent = entry.currentOpacity < 0.98;
        entry.material.transparent = isTransparent;
        entry.material.opacity = entry.currentOpacity;
        entry.material.depthWrite = !isTransparent;
      }
    }

    return insideName;
  };

  const updateBoostPads = (dt: number) => {
    const px = chassisBody.position.x;
    const py = chassisBody.position.y;
    const pz = chassisBody.position.z;
    const spec = VEHICLE_SPECS[currentVehicleId];

    for (let i = 0; i < worldData.boostPads.length; i++) {
      const pad = worldData.boostPads[i];
      if (pad.cooldown > 0) {
        pad.cooldown -= dt;
        continue;
      }
      if (
        Math.abs(px - pad.x) <= pad.halfW + 0.85 &&
        Math.abs(pz - pad.z) <= pad.halfD + 0.85 &&
        Math.abs(py - pad.y) < (pad.isTruckRamp ? 3.4 : 2.6)
      ) {
        pad.cooldown = 0.85;
        chassisBody.wakeUp();
        const fwd = _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
        const { dirX, dirZ } = computeBoostDirection(
          chassisBody.velocity.x,
          chassisBody.velocity.z,
          fwd.x,
          fwd.z,
        );
        const curAlong = chassisBody.velocity.x * dirX + chassisBody.velocity.z * dirZ;
        const targetAlong = pad.isTruckRamp
          ? Math.min(64, Math.max(curAlong + 18, 44))
          : Math.min(58, Math.max(curAlong + 14, 36));
        const addVel = targetAlong - curAlong;
        chassisBody.velocity.x += dirX * addVel;
        chassisBody.velocity.z += dirZ * addVel;
        if (pad.isTruckRamp) {
          chassisBody.velocity.y = Math.max(chassisBody.velocity.y, 1.8);
          nitro = Math.min(spec.nitroCapacity, nitro + 25);
          lastSmashLabel = '트럭 점프 부스트!';
          particles.spawnBurst(px, py + 0.45, pz, 16, 0xfacc15, { speed: 9, upward: 6, scale: 1.05 });
        } else {
          nitro = Math.min(spec.nitroCapacity, nitro + 28);
          lastSmashLabel = '터보 부스트 패드!';
        }
        lastSmashLabelTimer = 1.3;
        soundEngine.playPickup('nitro');
        particles.spawnBurst(px, py + 0.35, pz, 14, 0x38bdf8, { speed: 8, upward: 5, scale: 1.0 });
      }
    }
  };

  const updatePropsAndHydrants = (dt: number) => {
    const px = chassisBody.position.x;
    const py = chassisBody.position.y;
    const pz = chassisBody.position.z;
    const carSpd = Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z);
    const spec = VEHICLE_SPECS[currentVehicleId];
    const hitRadiusBonus = spec.chassisSize[0] * 0.55;

    for (const p of worldData.props) {
      if (p.smashCooldown > 0) p.smashCooldown -= dt;

      if (p.hydrantSprayTimer > 0) {
        p.hydrantSprayTimer -= dt;
        if (Math.random() < 0.6) {
          particles.spawnBurst(p.spawnPos[0], groundHeightAt(p.spawnPos[0], p.spawnPos[2]) + 0.9, p.spawnPos[2], 2, 0x7dd3fc, {
            speed: 1.8,
            upward: 12,
            scale: 0.78,
            life: 0.55,
            gravity: 14,
          });
        }
      }

      if (p.smashed) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          const distSq = (px - p.spawnPos[0]) ** 2 + (pz - p.spawnPos[2]) ** 2;
          if (distSq > 120) {
            p.smashed = false;
            p.mesh.visible = true;
            p.body.collisionResponse = true;
            p.body.collisionFilterMask = getPropCollisionMask(p.isPhysicsToy);
            p.body.position.set(p.spawnPos[0], p.spawnPos[1], p.spawnPos[2]);
            p.body.quaternion.set(p.spawnQuat[0], p.spawnQuat[1], p.spawnQuat[2], p.spawnQuat[3]);
            p.body.velocity.setZero();
            p.body.angularVelocity.setZero();
            p.body.sleep();
          } else {
            p.respawnTimer = 4;
          }
        }
        continue;
      }

      if (p.scatterTimer > 0) {
        p.scatterTimer -= dt;
        if (p.scatterTimer <= 0) {
          const distSq = (px - p.spawnPos[0]) ** 2 + (pz - p.spawnPos[2]) ** 2;
          if (distSq > 160) {
            p.body.position.set(p.spawnPos[0], p.spawnPos[1], p.spawnPos[2]);
            p.body.quaternion.set(p.spawnQuat[0], p.spawnQuat[1], p.spawnQuat[2], p.spawnQuat[3]);
            p.body.velocity.setZero();
            p.body.angularVelocity.setZero();
            p.body.sleep();
          } else {
            p.scatterTimer = 2.0;
          }
        }
      } else if (p.kind === 'bowlingPin' && p.smashCooldown <= 0 && p.body.velocity.lengthSquared() > 3.2) {
        // Domino strike: bowling ball or another pin knocked this pin over!
        p.smashCooldown = 1.2;
        p.scatterTimer = 9.0;
        propsSmashed += 1;
        const res = applySmashScore({
          basePoints: p.points,
          currentScore: score,
          currentCombo: combo,
          vehicleMultiplier: spec.smashMultiplier,
        });
        score = res.nextScore;
        combo = res.nextCombo;
        comboTimer = res.comboTimer;
        lastSmashLabel = `볼링 스트라이크! +${res.awarded}`;
        lastSmashLabelTimer = 1.6;
        soundEngine.playSmash(0.85);
      }

      const propDx = px - p.body.position.x;
      const propDz = pz - p.body.position.z;
      const propDy = Math.abs(py - p.body.position.y);
      const rot = p.mesh.rotation.y;
      const cosR = Math.abs(Math.cos(rot));
      const sinR = Math.abs(Math.sin(rot));
      const padR = hitRadiusBonus * 0.85;
      const hx = cosR * p.halfExtents[0] + sinR * p.halfExtents[2] + padR;
      const hz = sinR * p.halfExtents[0] + cosR * p.halfExtents[2] + padR;

      if (propDy < p.halfExtents[1] + 1.0 && Math.abs(propDx) < hx && Math.abs(propDz) < hz) {
        const carSpdKmh = carSpd * 3.6;
        const minKmh = getPropSmashMinSpeedKmh(p.kind);
        if (carSpdKmh >= minKmh && p.smashCooldown <= 0) {
          handlePropSmash(p, carSpd);
          if (p.smashed) continue;
        } else if (!p.isPhysicsToy) {
          // Below destruction threshold: act as a firm solid obstacle with gentle pushout
          const penX = hx - Math.abs(propDx);
          const penZ = hz - Math.abs(propDz);
          if (penX < penZ) {
            const nx = propDx >= 0 ? 1 : -1;
            chassisBody.position.x = p.body.position.x + nx * hx;
            const vn = chassisBody.velocity.x * nx;
            if (vn < 0) chassisBody.velocity.x -= 1.08 * vn * nx;
          } else {
            const nz = propDz >= 0 ? 1 : -1;
            chassisBody.position.z = p.body.position.z + nz * hz;
            const vn = chassisBody.velocity.z * nz;
            if (vn < 0) chassisBody.velocity.z -= 1.08 * vn * nz;
          }
        }
      }

      const ip = p.body.interpolatedPosition;
      const iq = p.body.interpolatedQuaternion;
      p.mesh.position.set(ip.x, ip.y, ip.z);
      p.mesh.quaternion.set(iq.x, iq.y, iq.z, iq.w);
    }
  };

  const updateLivingActors = (dt: number) => {
    const px = chassisBody.position.x;
    const pz = chassisBody.position.z;
    const carSpd = Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z);

    for (const actor of worldData.actors) {
      if (actor.knockedTimer > 0) {
        actor.knockedTimer -= dt;
        actor.vy -= 22 * dt;
        actor.x += actor.vx * dt;
        actor.y += actor.vy * dt;
        actor.z += actor.vz * dt;
        const floorY = groundHeightAt(actor.x, actor.z);
        if (actor.y <= floorY) {
          actor.y = floorY;
          actor.vy *= -0.3;
          actor.vx *= 0.7;
          actor.vz *= 0.7;
        }
        actor.mesh.position.set(actor.x, actor.y, actor.z);
        actor.mesh.rotation.x += actor.rotVelX * dt;
        actor.mesh.rotation.z += actor.rotVelZ * dt;

        if (actor.knockedTimer <= 0) {
          actor.x = actor.homeX;
          actor.z = actor.homeZ;
          actor.y = groundHeightAt(actor.x, actor.z);
          actor.vx = 0;
          actor.vy = 0;
          actor.vz = 0;
          actor.mesh.rotation.set(0, actor.heading, 0);
        }
        continue;
      }

      const dx = actor.x - px;
      const dz = actor.z - pz;
      const dist = Math.hypot(dx, dz);

      if (dist < 2.1 && carSpd > 2.6) {
        actor.knockedTimer = 2.6;
        const nx = dx / (dist || 1);
        const nz = dz / (dist || 1);
        const launch = Math.min(22, 8 + carSpd * 0.75);
        actor.vx = nx * launch;
        actor.vy = 7.0 + Math.random() * 3.5;
        actor.vz = nz * launch;
        actor.rotVelX = (Math.random() - 0.5) * 14;
        actor.rotVelZ = (Math.random() - 0.5) * 14;

        soundEngine.playCartoonBoop(actor.kind !== 'pedestrian');
        particles.spawnBurst(actor.x, actor.y + 0.9, actor.z, 9, 0xfacc15, { speed: 6, upward: 6, scale: 0.78 });
        const res = applySmashScore({
          basePoints: actor.points,
          currentScore: score,
          currentCombo: combo,
          vehicleMultiplier: VEHICLE_SPECS[currentVehicleId].smashMultiplier,
        });
        score = res.nextScore;
        combo = res.nextCombo;
        comboTimer = res.comboTimer;
        propsSmashed += 1;
        lastSmashLabel = `${actor.kind === 'pedestrian' ? '행인 점프!' : actor.kind === 'dog' ? '강아지 폴짝!' : '오리 꽥꽥!'} +${res.awarded}`;
        lastSmashLabelTimer = 1.4;
        continue;
      }

      if (dist < 12 && carSpd > 4.5) {
        actor.panicTimer = 1.6;
        actor.wanderAngle = Math.atan2(dx, dz);
      }

      let moveSpeed = actor.kind === 'dog' ? 3.2 : actor.kind === 'duck' ? 1.7 : 2.2;
      if (actor.panicTimer > 0) {
        actor.panicTimer -= dt;
        moveSpeed *= 2.4;
      } else {
        actor.wanderTimer -= dt;
        if (actor.wanderTimer <= 0) {
          actor.wanderTimer = 1.8 + Math.random() * 2.8;
          const fromHomeX = actor.homeX - actor.x;
          const fromHomeZ = actor.homeZ - actor.z;
          if (Math.hypot(fromHomeX, fromHomeZ) > actor.homeRadius) {
            actor.wanderAngle = Math.atan2(fromHomeX, fromHomeZ);
          } else {
            actor.wanderAngle += (Math.random() - 0.5) * 2.2;
          }
        }
      }

      const stepX = Math.sin(actor.wanderAngle) * moveSpeed * dt;
      const stepZ = Math.cos(actor.wanderAngle) * moveSpeed * dt;
      actor.x += stepX;
      actor.z += stepZ;

      // Strictly keep pedestrians/dogs/ducks on assigned sidewalks, crosswalks, boardwalks, or park paths
      const pb = actor.patrolBounds;
      if (pb) {
        const marginX = Math.min(0.45, (pb.maxX - pb.minX) * 0.25);
        const marginZ = Math.min(0.45, (pb.maxZ - pb.minZ) * 0.25);
        const bMinX = pb.minX + marginX;
        const bMaxX = pb.maxX - marginX;
        const bMinZ = pb.minZ + marginZ;
        const bMaxZ = pb.maxZ - marginZ;
        if (actor.x <= bMinX || actor.x >= bMaxX || actor.z <= bMinZ || actor.z >= bMaxZ) {
          actor.x = THREE.MathUtils.clamp(actor.x, bMinX, bMaxX);
          actor.z = THREE.MathUtils.clamp(actor.z, bMinZ, bMaxZ);
          const targetX = bMinX + Math.random() * Math.max(0.1, bMaxX - bMinX);
          const targetZ = bMinZ + Math.random() * Math.max(0.1, bMaxZ - bMinZ);
          actor.wanderAngle = Math.atan2(targetX - actor.x, targetZ - actor.z);
          actor.wanderTimer = 1.6 + Math.random() * 2.2;
        }
      }

      actor.y = groundHeightAt(actor.x, actor.z);
      actor.heading = actor.wanderAngle;

      const distMoved = Math.hypot(stepX, stepZ);
      actor.walkPhase += distMoved * 4.5;
      const swing = Math.sin(actor.walkPhase) * 0.55;
      if (actor.leftLimb) actor.leftLimb.rotation.x = swing;
      if (actor.rightLimb) actor.rightLimb.rotation.x = -swing;
      if (actor.tail) actor.tail.rotation.z = Math.sin(actor.walkPhase * 1.6) * 0.45;

      actor.mesh.position.set(actor.x, actor.y + Math.abs(Math.sin(actor.walkPhase)) * 0.08, actor.z);
      actor.mesh.rotation.set(0, actor.heading, 0);
    }
  };

  const updateAiVehicles = (dt: number) => {
    const px = chassisBody.position.x;
    const py = chassisBody.position.y;
    const pz = chassisBody.position.z;
    const playerSpd = Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z);
    const loops = worldData.trafficLoops;

    for (let i = aiVehicles.length - 1; i >= 0; i--) {
      const ai = aiVehicles[i];

      if (ai.launchedTimer > 0) {
        ai.mesh.position.set(
          ai.body.interpolatedPosition.x,
          ai.body.interpolatedPosition.y,
          ai.body.interpolatedPosition.z,
        );
        ai.mesh.quaternion.set(
          ai.body.interpolatedQuaternion.x,
          ai.body.interpolatedQuaternion.y,
          ai.body.interpolatedQuaternion.z,
          ai.body.interpolatedQuaternion.w,
        );
        ai.launchedTimer -= dt;
        if (Math.random() < 0.3) {
          particles.spawnBurst(ai.body.position.x, ai.body.position.y + 0.7, ai.body.position.z, 1, 0x94a3b8, {
            speed: 1.5,
            upward: 3.5,
            scale: 1.0,
            gravity: -1,
          });
        }
        if (ai.launchedTimer <= 0) {
          const loop = loops[ai.loopIdx % loops.length];
          const safeWp = ai.waypointIdx % loop.length;
          const prevWp = (safeWp - 1 + loop.length) % loop.length;
          const wp = loop[safeWp];
          const wpPrev = loop[prevWp];
          const ax = wp[0];
          const az = wp[1];
          const resetYaw = Math.atan2(wp[0] - wpPrev[0], wp[1] - wpPrev[1]);
          ai.body.type = CANNON.Body.KINEMATIC;
          ai.body.mass = 0;
          ai.body.updateMassProperties();
          ai.body.collisionResponse = false;
          ai.body.collisionFilterMask = COLLISION_GROUPS.CAR | COLLISION_GROUPS.TOY;
          const ay = trafficSurfaceY(ax, az) + 0.52;
          ai.body.position.set(ax, ay, az);
          ai.body.quaternion.setFromEuler(0, resetYaw, 0);
          ai.body.previousPosition.copy(ai.body.position);
          ai.body.interpolatedPosition.copy(ai.body.position);
          ai.body.previousQuaternion.copy(ai.body.quaternion);
          ai.body.interpolatedQuaternion.copy(ai.body.quaternion);
          ai.body.velocity.setZero();
          ai.body.angularVelocity.setZero();
          ai.mesh.position.set(ax, ay, az);
          ai.mesh.quaternion.set(ai.body.quaternion.x, ai.body.quaternion.y, ai.body.quaternion.z, ai.body.quaternion.w);
        }
        continue;
      }

      const ax = ai.body.position.x;
      const ayCur = ai.body.position.y;
      const az = ai.body.position.z;

      // Smooth player impact transition from zero-jitter kinematic cruise -> dynamic crash physics
      if (gameState === 'playing') {
        const dxP = px - ax;
        const dzP = pz - az;
        const distSq = dxP * dxP + dzP * dzP;
        if (distSq < 9.6 && Math.abs(py - ayCur) < 2.2) {
          const relSpd = Math.hypot(
            chassisBody.velocity.x - ai.body.velocity.x,
            chassisBody.velocity.z - ai.body.velocity.z,
          );
          if (relSpd > 3.2 || playerSpd > 3.5) {
            const specCur = VEHICLE_SPECS[currentVehicleId];
            const launchPower = Math.max(12, Math.max(relSpd, playerSpd) * (specCur.mass / 720));
            launchAiCar(ai, launchPower);
            chassisBody.velocity.x *= 0.92;
            chassisBody.velocity.z *= 0.92;
            continue;
          }
        }
      }

      const loop = loops[ai.loopIdx % loops.length];
      const wp = loop[ai.waypointIdx % loop.length];
      const targetX = wp[0];
      const targetZ = wp[1];
      if (Math.hypot(targetX - ax, targetZ - az) < 8.5) {
        ai.waypointIdx = (ai.waypointIdx + 1) % loop.length;
      }

      const distToPlayer = Math.hypot(px - ax, pz - az);
      _vecA.set(0, 0, 1).applyQuaternion(ai.mesh.quaternion);
      const currentYaw = Math.atan2(_vecA.x, _vecA.z);
      const fwdX = Math.sin(currentYaw);
      const fwdZ = Math.cos(currentYaw);

      let desiredSpd = ai.speed;
      // Yield gently only when player or another NPC is ahead in the lane
      const playerAheadDot = (px - ax) * fwdX + (pz - az) * fwdZ;
      if (distToPlayer < 13 && playerAheadDot > 1.5 && Math.abs((px - ax) * fwdZ - (pz - az) * fwdX) < 3.5) {
        desiredSpd *= 0.35;
      }
      for (let j = 0; j < aiVehicles.length; j++) {
        if (j === i) continue;
        const other = aiVehicles[j];
        const dxO = other.body.position.x - ax;
        const dzO = other.body.position.z - az;
        const aheadDot = dxO * fwdX + dzO * fwdZ;
        const sideDist = Math.abs(dxO * fwdZ - dzO * fwdX);
        if (aheadDot > 0.5 && aheadDot < 11.5 && sideDist < 3.0) {
          desiredSpd *= 0.25;
          break;
        }
      }

      const nextWpPt = loop[ai.waypointIdx % loop.length];
      const desiredYaw = Math.atan2(nextWpPt[0] - ax, nextWpPt[1] - az);
      let diff = desiredYaw - currentYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const maxTurn = Math.min(Math.abs(diff), 3.4 * dt);
      const smoothYaw = currentYaw + Math.sign(diff) * maxTurn;
      const moveX = Math.sin(smoothYaw);
      const moveZ = Math.cos(smoothYaw);

      const nx = ax + moveX * desiredSpd * dt;
      const nz = az + moveZ * desiredSpd * dt;
      const ny = trafficSurfaceY(nx, nz) + 0.52;

      const yAhead = trafficSurfaceY(nx + moveX * 1.6, nz + moveZ * 1.6);
      const yBehind = trafficSurfaceY(nx - moveX * 1.6, nz - moveZ * 1.6);
      const slopePitch = Math.atan2(yAhead - yBehind, 3.2);

      ai.body.position.set(nx, ny, nz);
      ai.body.quaternion.setFromEuler(-slopePitch, smoothYaw, 0, 'YXZ');
      ai.body.previousPosition.copy(ai.body.position);
      ai.body.interpolatedPosition.copy(ai.body.position);
      ai.body.previousQuaternion.copy(ai.body.quaternion);
      ai.body.interpolatedQuaternion.copy(ai.body.quaternion);
      ai.body.velocity.set(moveX * desiredSpd, 0, moveZ * desiredSpd);
      ai.body.angularVelocity.setZero();

      ai.mesh.position.set(nx, ny, nz);
      ai.mesh.quaternion.set(
        ai.body.quaternion.x,
        ai.body.quaternion.y,
        ai.body.quaternion.z,
        ai.body.quaternion.w,
      );

      for (const w of ai.wheels) {
        w.rotation.x += desiredSpd * dt * 0.65;
      }

      ai.lastX = nx;
      ai.lastZ = nz;
      ai.stuckTimer = 0;
    }
  };

  const updatePickups = (dt: number) => {
    const px = chassisBody.position.x;
    const py = chassisBody.position.y;
    const pz = chassisBody.position.z;
    const spec = VEHICLE_SPECS[currentVehicleId];

    for (const pk of worldData.pickups) {
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          pk.active = true;
          pk.mesh.visible = true;
        }
        continue;
      }

      pk.phase += dt * 3;
      pk.mesh.rotation.y += dt * 2.2;
      pk.mesh.position.y = pk.y + Math.sin(pk.phase) * 0.24;

      if (Math.hypot(px - pk.x, pz - pk.z) < 3.0 && Math.abs(py - pk.y) < 3.5) {
        pk.active = false;
        pk.mesh.visible = false;
        pk.respawnTimer = 18;
        soundEngine.playPickup(pk.kind);

        if (pk.kind === 'nitro') {
          nitro = spec.nitroCapacity;
          lastSmashLabel = '니트로 풀충전!';
          lastSmashLabelTimer = 1.6;
          particles.spawnBurst(pk.x, pk.y, pk.z, 12, 0x38bdf8, { speed: 6, upward: 6 });
        } else {
          score += 250;
          if (score > bestScore) bestScore = score;
          lastSmashLabel = '보너스 코인! +250';
          lastSmashLabelTimer = 1.4;
          particles.spawnBurst(pk.x, pk.y, pk.z, 10, 0xfacc15, { speed: 6, upward: 6 });
        }
      }
    }
  };

  // ============================================================
  // 8. ZERO-JITTER 3RD-PERSON CHASE CAMERA WITH WALL PULL-IN & SMOOTH FOV
  // ============================================================
  const updateThirdPersonCamera = (dt: number, speedKmh: number, boosting: boolean) => {
    const camCfg = CAMERA_OFFSETS[cameraPreset];
    _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
    const carYaw = Math.atan2(_vecA.x, _vecA.z);

    // Exponentially damp camera yaw behind car heading (shortest angular arc)
    let yawDiff = carYaw - camYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const yawRate = 1 - Math.exp(-6.2 * dt);
    camYaw += yawDiff * yawRate;

    const fwdX = Math.sin(camYaw);
    const fwdZ = Math.cos(camYaw);

    const px = playerVisual.group.position.x;
    const py = playerVisual.group.position.y;
    const pz = playerVisual.group.position.z;

    camAnchorY = THREE.MathUtils.damp(camAnchorY, py, 14, dt);
    camSmoothSpeed = THREE.MathUtils.damp(camSmoothSpeed, speedKmh, 5.5, dt);

    _camTarget.set(
      px + fwdX * camCfg.lookAhead * 0.45,
      camAnchorY + 1.48,
      pz + fwdZ * camCfg.lookAhead * 0.45,
    );
    const extraDist = boosting ? 1.45 : Math.min(1.65, camSmoothSpeed / 108);
    const baseDist = camCfg.dist + extraDist;
    const baseHeight = camCfg.height + (boosting ? 0.25 : 0);

    const clearance = computeCeilingCameraClearance(
      px,
      camAnchorY,
      pz,
      worldData.ceilingBoxes,
      baseHeight,
      baseDist,
    );
    camCeilingHeight = THREE.MathUtils.damp(camCeilingHeight, clearance.height, 9.0, dt);
    camCeilingDist = THREE.MathUtils.damp(camCeilingDist, clearance.dist, 9.0, dt);

    _camDesired.set(
      px - fwdX * camCeilingDist,
      camAnchorY + camCeilingHeight,
      pz - fwdZ * camCeilingDist,
    );

    // Raycast camera-to-target against solid buildings & overhead ceilings
    let minHit = 1.0;
    for (let i = 0; i < worldData.solidColliders.length; i++) {
      const t = segmentBoxHitFraction(
        _camTarget.x,
        _camTarget.y,
        _camTarget.z,
        _camDesired.x,
        _camDesired.y,
        _camDesired.z,
        worldData.solidColliders[i],
        0.4,
      );
      if (t !== null && t < minHit) {
        minHit = t;
      }
    }
    for (let i = 0; i < worldData.ceilingBoxes.length; i++) {
      const ceil = worldData.ceilingBoxes[i];
      if (ceil.minY <= camAnchorY + 0.55) continue;
      const t = segmentBoxHitFraction(
        _camTarget.x,
        _camTarget.y,
        _camTarget.z,
        _camDesired.x,
        _camDesired.y,
        _camDesired.z,
        ceil,
        0.15,
      );
      if (t !== null && t < minHit) {
        minHit = t;
      }
    }
    const targetPull = minHit < 1.0 ? Math.max(0.32, minHit - 0.08) : 1.0;
    camPullFraction = THREE.MathUtils.damp(
      camPullFraction,
      targetPull,
      targetPull < camPullFraction ? 18 : 7,
      dt,
    );

    // Direct car-locked polar offset (zero world-space lerp lag -> zero high-speed smearing/jitter!)
    camera.position.lerpVectors(_camTarget, _camDesired, camPullFraction);

    // Keep camera above local ground slope
    const minCamGroundY = groundHeightAt(camera.position.x, camera.position.z) + 1.35;
    if (camera.position.y < minCamGroundY) camera.position.y = minCamGroundY;

    // Smooth speed-based FOV kick (threshold avoids unneeded matrix rebuilds)
    const targetFov = camCfg.fov + (boosting ? 6.0 : Math.min(4.2, camSmoothSpeed / 38));
    const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 6.5, dt);
    if (Math.abs(camera.fov - nextFov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    if (trauma > 0) {
      const shake = trauma * trauma * 0.95;
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.position.z += (Math.random() - 0.5) * shake;
      trauma = Math.max(0, trauma - 2.6 * dt);
    }

    camera.lookAt(_camTarget);
  };

  // ============================================================
  // 9. HUD SNAPSHOT EMISSION
  // ============================================================
  const emitHudSnapshot = () => {
    const spec = VEHICLE_SPECS[currentVehicleId];
    const spd = Math.round(Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z) * 3.6);
    const px = chassisBody.position.x;
    const pz = chassisBody.position.z;
    const inside = updateBuildingOcclusion(0.016);
    callbacks.onHudUpdate({
      score,
      bestScore,
      combo,
      comboTimerRatio: Math.max(0, Math.min(1, comboTimer / 3.8)),
      propsSmashed,
      speedKmh: spd,
      nitro: Math.round(nitro),
      maxNitro: spec.nitroCapacity,
      zoneName: getCityZoneName(px, pz),
      insideBuilding: inside,
      cameraPreset,
      elapsedSeconds: Math.floor(elapsedSeconds),
      lastSmashLabel: lastSmashLabelTimer > 0 ? lastSmashLabel : null,
      selectedVehicle: currentVehicleId,
    });
  };

  // ============================================================
  // 10. MAIN SIMULATION LOOP
  // ============================================================
  let frameId = 0;
  let disposed = false;
  let lastTime = performance.now();
  let hudAccum = 0;

  function afterDraw(cb: () => void) {
    if (disposed) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    worldData.shaderUniforms.uTime.value = now * 0.001;
    if (worldData.lighthouseBeam) {
      worldData.lighthouseBeam.rotation.y += dt * 0.85;
    }

    if (gameState === 'title') {
      vehicle.setBrake(25, 0);
      vehicle.setBrake(25, 1);
      vehicle.setBrake(25, 2);
      vehicle.setBrake(25, 3);
      world.step(1 / 120, dt, 4);
      enforceSolidBuildings(dt);
      updateAiVehicles(dt);
      titlePanAngle += dt * 0.2;
      const radius = 13.5;
      camera.position.set(
        chassisBody.position.x + Math.sin(titlePanAngle) * radius,
        5.5,
        chassisBody.position.z + Math.cos(titlePanAngle) * radius,
      );
      camera.lookAt(chassisBody.position.x, 1.5, chassisBody.position.z);
      worldData.skyDome.position.copy(camera.position);
      syncCarVisuals();
      updateBuildingOcclusion(dt);
      worldData.waterMesh.position.y = -1.35 + Math.sin(now * 0.0009) * 0.05;
    } else if (gameState === 'playing') {
      elapsedSeconds += dt;
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) combo = 0;
      }
      if (lastSmashLabelTimer > 0) lastSmashLabelTimer -= dt;

      let speedKmh = 0;
      let boosting = false;
      if (hitstopTimer > 0) {
        hitstopTimer -= dt;
      } else {
        const ctrl = updateVehicleControls(dt);
        speedKmh = ctrl.speedKmh;
        boosting = ctrl.boosting;
        const preStepVx = chassisBody.velocity.x;
        const preStepVz = chassisBody.velocity.z;
        toyOrAiImpactThisFrame = false;
        world.step(1 / 120, dt, 8);
        if (toyOrAiImpactThisFrame) {
          const kept = preserveCollisionMomentum(
            preStepVx,
            preStepVz,
            chassisBody.velocity.x,
            chassisBody.velocity.z,
            0.92,
          );
          if (kept.preserved) {
            chassisBody.velocity.x = kept.vx;
            chassisBody.velocity.z = kept.vz;
          }
        }
        enforceSolidBuildings(dt);
        syncCarVisuals();
        updateAiVehicles(dt);
        updateLivingActors(dt);
        updatePropsAndHydrants(dt);
        updatePickups(dt);
        updateBoostPads(dt);
        soundEngine.updateContinuous({
          active: true,
          speedKmh: ctrl.speedKmh,
          boosting: ctrl.boosting,
        });
      }

      particles.update(dt);
      worldData.waterMesh.position.y = -1.35 + Math.sin(now * 0.0009) * 0.05;
      if (worldData.cargoShip) {
        worldData.cargoShip.position.y = -1.2 + Math.sin(now * 0.0018) * 0.18;
        worldData.cargoShip.rotation.z = Math.sin(now * 0.0014) * 0.025;
      }
      if (worldData.cloudsGroup) {
        worldData.cloudsGroup.rotation.y += dt * 0.004;
      }

      const snapX = snapToShadowTexel(playerVisual.group.position.x, shadowSpan, 2048);
      const snapY = snapToShadowTexel(playerVisual.group.position.y, shadowSpan, 2048);
      const snapZ = snapToShadowTexel(playerVisual.group.position.z, shadowSpan, 2048);
      sunLight.position.set(snapX + 64, snapY + 92, snapZ + 48);
      sunLight.target.position.set(snapX, snapY, snapZ);

      updateThirdPersonCamera(dt, speedKmh, boosting);
      worldData.skyDome.position.copy(camera.position);
      const inside = updateBuildingOcclusion(dt);

      if (callbacks.onFastTick) {
        const spdKmh = Math.round(Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z) * 3.6);
        const spec = VEHICLE_SPECS[currentVehicleId];
        _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
        const heading = Math.atan2(_vecA.x, _vecA.z);
        const entities: MinimapEntity[] = [];
        for (const ai of aiVehicles) {
          entities.push({ x: ai.body.position.x, z: ai.body.position.z, type: 'traffic' });
        }
        for (const pk of worldData.pickups) {
          if (pk.active && pk.kind === 'nitro') {
            entities.push({ x: pk.x, z: pk.z, type: 'pickup' });
          }
        }
        callbacks.onFastTick(spdKmh, nitro / spec.nitroCapacity, {
          playerX: chassisBody.position.x,
          playerZ: chassisBody.position.z,
          playerHeading: heading,
          entities,
        });
      }

      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        const spec = VEHICLE_SPECS[currentVehicleId];
        _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
        const yaw = Math.atan2(_vecA.x, _vecA.z);
        document.body.dataset.pos = `${chassisBody.position.x.toFixed(1)},${chassisBody.position.y.toFixed(1)},${chassisBody.position.z.toFixed(1)},${yaw.toFixed(2)}`;
        callbacks.onHudUpdate({
          score,
          bestScore,
          combo,
          comboTimerRatio: Math.max(0, Math.min(1, comboTimer / 3.8)),
          propsSmashed,
          speedKmh: Math.round(Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z) * 3.6),
          nitro: Math.round(nitro),
          maxNitro: spec.nitroCapacity,
          zoneName: getCityZoneName(chassisBody.position.x, chassisBody.position.z),
          insideBuilding: inside,
          cameraPreset,
          elapsedSeconds: Math.floor(elapsedSeconds),
          lastSmashLabel: lastSmashLabelTimer > 0 ? lastSmashLabel : null,
          selectedVehicle: currentVehicleId,
        });
      }
    }

    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  emitHudSnapshot();
  tick();

  // ============================================================
  // 11. PUBLIC ENGINE CONTROLLER METHODS
  // ============================================================
  const startGame = () => {
    soundEngine.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    keysPressed.clear();
    const spec = VEHICLE_SPECS[currentVehicleId];
    score = 0;
    combo = 0;
    comboTimer = 0;
    propsSmashed = 0;
    nitro = spec.nitroCapacity;
    elapsedSeconds = 0;
    lastSmashLabel = null;
    lastSmashLabelTimer = 0;
    hitstopTimer = 0;
    trauma = 0;
    stuckFlippedTimer = 0;
    recoveringFlipTimer = 0;

    spawnPlayerVehicle(currentVehicleId, false);
    resetAllWorldEntities();

    const camCfg = CAMERA_OFFSETS[cameraPreset];
    camAnchorY = 1.4;
    camSmoothSpeed = 0;
    camPullFraction = 1.0;
    camCeilingHeight = camCfg.height;
    camCeilingDist = camCfg.dist;
    camera.fov = camCfg.fov;
    camera.updateProjectionMatrix();
    camera.position.set(0, 1.4 + camCfg.height, 8 + camCfg.dist);
    camera.lookAt(0, 2.0, 2);

    gameState = 'playing';
    document.body.dataset.state = 'playing';
    callbacks.onStateChange('playing');
    emitHudSnapshot();
  };

  const pauseGame = () => {
    if (gameState !== 'playing') return;
    gameState = 'paused';
    document.body.dataset.state = 'paused';
    keysPressed.clear();
    soundEngine.silenceAll();
    callbacks.onStateChange('paused');
    emitHudSnapshot();
  };

  const resumeGame = () => {
    if (gameState !== 'paused') return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    keysPressed.clear();
    lastTime = performance.now();
    gameState = 'playing';
    document.body.dataset.state = 'playing';
    callbacks.onStateChange('playing');
  };

  const restartGame = () => {
    startGame();
  };

  const returnToTitle = () => {
    keysPressed.clear();
    soundEngine.silenceAll();
    spawnPlayerVehicle(currentVehicleId, false);
    resetAllWorldEntities();
    gameState = 'title';
    document.body.dataset.state = 'title';
    callbacks.onStateChange('title');
    emitHudSnapshot();
  };

  const selectVehicle = (id: VehicleId) => {
    currentVehicleId = id;
    const spec = VEHICLE_SPECS[id];
    nitro = spec.nitroCapacity;
    spawnPlayerVehicle(id, gameState !== 'title');
    emitHudSnapshot();
  };

  const cycleCamera = (): CameraPreset => {
    const order: CameraPreset[] = ['chase', 'close', 'far'];
    const idx = order.indexOf(cameraPreset);
    cameraPreset = order[(idx + 1) % order.length];
    camera.fov = CAMERA_OFFSETS[cameraPreset].fov;
    camera.updateProjectionMatrix();
    emitHudSnapshot();
    return cameraPreset;
  };

  const flipCar = () => {
    if (gameState !== 'playing') return;
    stuckFlippedTimer = 0;
    chassisBody.wakeUp();
    const fwd = _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
    const up = _vecB.set(0, 1, 0).applyQuaternion(playerVisual.group.quaternion);
    const right = _vecRight.set(1, 0, 0).applyQuaternion(playerVisual.group.quaternion);
    if (up.y < 0.78) {
      chassisBody.position.y += 0.08;
      chassisBody.velocity.y = Math.max(chassisBody.velocity.y, 10.4);
      recoveringFlipTimer = 0.95;
      const mid = computeMidAirUprightAngularVelocity(up.x, up.y, up.z, fwd.x, fwd.y, fwd.z, right.y);
      chassisBody.angularVelocity.set(mid.wx, chassisBody.angularVelocity.y * 0.3, mid.wz);
    } else {
      chassisBody.velocity.y = Math.max(chassisBody.velocity.y, 5.2);
    }
  };

  const dispose = () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    soundEngine.silenceAll();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearInputs);
    document.removeEventListener('visibilitychange', clearInputs);
    resizeObserver.disconnect();
    particles.dispose();
    shadowTex.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    startGame,
    pauseGame,
    resumeGame,
    restartGame,
    returnToTitle,
    selectVehicle,
    cycleCamera,
    flipCar,
    getMinimapRects: () => worldData.minimapRects,
    dispose,
  };
}
