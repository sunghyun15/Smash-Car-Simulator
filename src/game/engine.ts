import { TRAFFIC_TYPES, TRAFFIC_SPECS } from './rc-vehicles';
import { TrafficRoute,advanceTraffic,createTrafficPose } from './traffic-motion';
import { CameraFollow,cameraImpactOffset } from './camera-follow';
import { BuildingDemolition,buildingFragments,disposeBuildingFragments } from './demolition';
import {TimeAttack} from './time-attack';
import {TimeAttackWorld} from './time-attack-world';
import {DestructionMission,DESTRUCTION_SITE,DESTRUCTION_DURATION} from './destruction-mission';
import {MissionStation} from './mission-station';
import {propImpactMass,impactMotion,impactVehicleRetention,buildingImpactMass,trafficImpactMass} from './impact-response';
import { addPlayerCollisionShapes } from './vehicle-body';
import { VehicleJump } from './vehicle-jump';
import { CityBroadphase } from './city-broadphase';
import { useCityCollisionMatrices } from './city-collision-matrix';
import { findFixtureContact } from './fixture-contact';
import { ExplosionSystem } from './explosions';
import { ExplosionLights } from './explosion-lights';
import { isObjectVisible, updateOccluderOpacity } from './camera-occlusion';
import { SimulationClock } from './simulation-clock';
import { SceneryLod } from './scenery-lod';
import { CITY_SCALE, PLAYER_SCALE, TRAFFIC_SCALE } from './scale-config';
import { compactCar, worldSurfaceHeightAt, worldGroundHeightAt as groundHeightAt, worldBridgeHeightAt as bridgeDeckHeightAt, worldZoneName as getCityZoneName } from './world-scale';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  applySmashScore,
  balancedPropPoints,
  CAMERA_OFFSETS,
  clampVehicleAboveGround,
  COLLISION_GROUPS,
  computeAntiRollCorrection,
  computeBoostDirection,
  computeCeilingCameraClearance,
  computeMidAirUprightAngularVelocity,
  computeSelfRightingHopImpulse,
  getPropSmashMinSpeedKmh,
  isPointInsideBox,
  preserveCollisionMomentum,
  resolveSolidBuildingOverlap,
  segmentBoxHitFraction,
  VEHICLE_SPECS as BASE_VEHICLE_SPECS,
  WORLD_PLAYABLE_RADIUS as DESIGN_PLAYABLE_RADIUS,
} from './rules';
import { soundEngine } from './audio';
import { createContactShadowTexture } from './textures';
import { createAiCarVisual, createPlayerCarVisual } from './models';
import { ParticleSystem } from './particles';
import { VehicleHandling } from './vehicle-handling';
import { SCENE_LOOK, SceneFinishing, createOutdoorEnvironment, styleSceneObject } from './scene-look';
import { updateVegetation } from './vegetation';
import { WaterEffects } from './water-effects';
import { DayNightCycle } from './day-night';
import { NitroLights } from './nitro-lights';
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
  onDemolitionModeChange?:(enabled:boolean)=>void;
  onStateChange: (state: GameState) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onRaceFade?:(opacity:number)=>void;
  onFastTick?: (speedKmh: number, nitroRatio: number, minimap: MinimapData) => void;
}

export interface EngineHandle {
  startTimeAttack:()=>boolean;
  cancelTimeAttack:()=>void;
  saveTimeAttackRecord:(name:string)=>boolean;
  startDestructionMission:()=>boolean;
  cancelDestructionMission:()=>void;
  saveDestructionRecord:(name:string)=>boolean;
  setDemolitionMode:(enabled:boolean)=>void;
  startGame: (initialKeys?: readonly string[]) => void;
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
const _trafficPose=createTrafficPose();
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

const VEHICLE_SPECS={hatch:compactCar(BASE_VEHICLE_SPECS.hatch)};
const WORLD_PLAYABLE_RADIUS=DESIGN_PLAYABLE_RADIUS*CITY_SCALE;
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
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const rect = container.getBoundingClientRect();
  const initW = Math.max(320, rect.width || window.innerWidth);
  const initH = Math.max(240, rect.height || window.innerHeight);
  renderer.setSize(initW, initH);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color(SCENE_LOOK.haze);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(SCENE_LOOK.haze, 0.00062);

  const outdoorEnvironment = createOutdoorEnvironment(renderer);
  scene.environment = outdoorEnvironment.texture;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(CAMERA_OFFSETS.chase.fov, initW / initH, 0.5, 1200);
  camera.position.set(0, 5.2, 16);
  camera.lookAt(0, 1.5, 0);

  const hemiLight = new THREE.HemisphereLight(SCENE_LOOK.sky, SCENE_LOOK.ground, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(SCENE_LOOK.sun, 3.0);
  sunLight.position.set(-58, 92, 35);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = isSoftwareGl ? 1024 : 2048;
  sunLight.shadow.mapSize.height = isSoftwareGl ? 1024 : 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 260;
  const shadowSpan = 72;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.bias = -0.00016;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 3.5;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight(0xb8cce7, 0.22);
  rimLight.position.set(-55, 36, -45);
  scene.add(rimLight);

  // ============================================================
  // 2. CANNON-ES PHYSICS WORLD & STIFF SOLID BUILDING CONTACTS
  // ============================================================
  const world = new CANNON.World();
  useCityCollisionMatrices(world);
  world.gravity.set(0, -19, 0);
  world.broadphase = new CityBroadphase(world);
  world.allowSleep = true;
  world.doProfiling=import.meta.env.DEV;
  (world.solver as CANNON.GSSolver).iterations = 11;
  const simulationClock=new SimulationClock(world);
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
      restitution: 0.14,
    }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(carMat, propMat, {
      friction: 0.12,
      restitution: 0.06,
    }),
  );

  // ============================================================
  // 3. BUILD EXPANDED WORLD, PARTICLES & FRACTURE DEBRIS
  // ============================================================
  const anisotropy = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
  const shadowTex = createContactShadowTexture();
  const particles = new ParticleSystem();
  const waterEffects = new WaterEffects();
  const nitroLights = new NitroLights();
  const explosionLights=new ExplosionLights();
  scene.add(explosionLights.group);
  let nitroVisualActive = false;
  scene.add(nitroLights.group);
  scene.add(waterEffects.group);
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
  const trafficRoutes=worldData.trafficLoops.map(loop=>new TrafficRoute(loop));
  const race=new TimeAttack();
  const destructionMission=new DestructionMission();
  const destructionWorld=new MissionStation(DESTRUCTION_SITE.start,DESTRUCTION_SITE.yaw,DESTRUCTION_SITE.board,'SMASH RUSH','SCORE',`${DESTRUCTION_DURATION} SEC · LOCAL TOP 5`,0xeac181,false,0);
  scene.add(destructionWorld.group);world.addBody(destructionWorld.boardBody);destructionWorld.setRecords(destructionMission.records.map(r=>({name:r.name,value:r.score.toLocaleString()})));
  const challengeActive=()=>race.active||destructionMission.active;
  const controlsLocked=()=>race.controlsLocked||destructionMission.controlsLocked;
  const boardSites=[[-36,-10.8],[-45,-10.8],[-27,-10.8],[-36,10.8]];
  const boardSite=boardSites.map(([x,z])=>({x:x*CITY_SCALE,z:z*CITY_SCALE})).sort((a,b)=>{
    const clearance=(p:{x:number;z:number})=>Math.min(...worldData.props.map(prop=>Math.hypot((prop.spawnPos[0]-p.x)*.5,prop.spawnPos[2]-p.z)-Math.min(2,prop.halfExtents[0])));
    return clearance(b)-clearance(a);
  })[0];
  const raceWorld=new TimeAttackWorld(race.course,boardSite);scene.add(raceWorld.group);world.addBody(raceWorld.boardBody);raceWorld.setRecords(race.records);raceWorld.update(race,0);

  styleSceneObject(scene);
  const sceneryLod=new SceneryLod(scene);
  const dayNight = new DayNightCycle(renderer, scene, sunLight, hemiLight, rimLight, worldData.skyDome, worldData.shaderUniforms, worldData.props, isSoftwareGl);
  const finishing = new SceneFinishing(renderer, scene, camera, isSoftwareGl);
  for (const source of worldData.fountainSources ?? []) waterEffects.emit(source.id, source.x, source.y, source.z, Infinity, true);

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
  const cameraFollow=new CameraFollow();
  let camCeilingHeight = CAMERA_OFFSETS[cameraPreset].height;
  let camCeilingDist = CAMERA_OFFSETS[cameraPreset].dist;
  let camPullFraction = 1.0;
  let toyOrAiImpactThisFrame = false;
  let stuckFlippedTimer = 0;
  let recoveringFlipTimer = 0;

  let playerVisual = createPlayerCarVisual(VEHICLE_SPECS[currentVehicleId], shadowTex);
  let chassisBody!: CANNON.Body;
  let vehicle!: CANNON.RaycastVehicle;
  let driftAmount = 0;
  let handlingController: VehicleHandling | undefined;
  let jumpController: VehicleJump | undefined;
  const aiVehicles: AiVehicle[] = [];

  const recordSkidTrails = () => {
    const velocity = chassisBody.velocity;
    const lateralSpeed = handlingController?.lateralSpeed ?? 0;
    const speedKmh = Math.hypot(velocity.x, velocity.z) * 3.6;
    const slipping = Math.abs(lateralSpeed) > 1.6 || vehicle.wheelInfos[2].brake > 12;
    if (gameState !== 'playing' || speedKmh < 15 || !slipping) {
      particles.endSkidTrails();
      return;
    }
    for (const wheel of [0, 1] as const) {
      const info = vehicle.wheelInfos[wheel + 2];
      const hit = info.raycastResult;
      if (hit.body && info.suspensionForce > 0 && hit.hitNormalWorld.y > 0.4) {
        particles.addSkidPoint(wheel, hit.hitPointWorld, hit.hitNormalWorld, VEHICLE_SPECS[currentVehicleId].wheelWidth * 0.82);
      } else {
        particles.endSkidTrails(wheel);
      }
    }
  };

  const spawnPlayerVehicle = (vehicleId: VehicleId, keepPosition = false) => {
    let savedPos: [number, number, number] | null = null;
    let savedQuat: [number, number, number, number] | null = null;
    if (keepPosition && chassisBody) {
      savedPos = [chassisBody.position.x, chassisBody.position.y + 0.5, chassisBody.position.z];
      savedQuat = [chassisBody.quaternion.x, chassisBody.quaternion.y, chassisBody.quaternion.z, chassisBody.quaternion.w];
    }

    if (vehicle) {
      world.removeEventListener('preStep', recordSkidTrails);
      handlingController?.dispose();
    }
    if (chassisBody) world.removeBody(chassisBody);
    if (playerVisual) {
      scene.remove(playerVisual.group);
      for (const w of playerVisual.wheels) scene.remove(w);
    }

    currentVehicleId = vehicleId;
    particles.endSkidTrails();
    driftAmount = 0;
    handlingController?.reset();
    jumpController?.reset();
    stuckFlippedTimer = 0;
    recoveringFlipTimer = 0;
    const spec = VEHICLE_SPECS[vehicleId];
    playerVisual = createPlayerCarVisual(spec, shadowTex);
    styleSceneObject(playerVisual.group);
    for (const wheel of playerVisual.wheels) styleSceneObject(wheel);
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
    addPlayerCollisionShapes(chassisBody,spec);

    if (savedPos && savedQuat) {
      chassisBody.position.set(savedPos[0], savedPos[1], savedPos[2]);
      chassisBody.quaternion.set(savedQuat[0], savedQuat[1], savedQuat[2], savedQuat[3]);
    } else {
      chassisBody.position.set(0, spec.wheelRadius+spec.suspensionRestLength+.1, 8*CITY_SCALE);
      chassisBody.quaternion.setFromEuler(0, Math.PI, 0);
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

    handlingController = new VehicleHandling(world, vehicle, spec);
    jumpController = new VehicleJump(chassisBody);
    world.addEventListener('preStep', recordSkidTrails);

    chassisBody.addEventListener('collide', (ev: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
      if (gameState !== 'playing') return;
      const other = ev.body;
      const relVel = Math.abs(ev.contact.getImpactVelocityAlongNormal());

      const prop = bodyIdToProp.get(other.id);
      if (prop && !prop.smashed) {
        if (prop.isPhysicsToy) toyOrAiImpactThisFrame = true;
        const impactKmh = relVel * 3.6;
        if (impactKmh >= getPropSmashMinSpeedKmh(prop.kind)) {
          handlePropSmash(prop, relVel);
          return;
        }
      }

      const aiCar = bodyIdToAiCar.get(other.id);
      if (aiCar) {
        toyOrAiImpactThisFrame = true;
        if (relVel > 4.5) {
          const launchPower = relVel;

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
    fuelPump:'주유기 폭발!',
    explosiveCrate:'폭발물 상자 폭파!',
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
    rock:'바위 격파!',
  };

  const propScore=(prop:DestructibleProp,multiplier:number)=>destructionMission.active?destructionMission.recordSmash(prop.id,prop.kind,prop.points,multiplier):applySmashScore({basePoints:balancedPropPoints(prop.kind,prop.points),currentScore:score,currentCombo:combo,vehicleMultiplier:multiplier});
  const handlePropSmash = (prop: DestructibleProp, impactSpeed: number) => {
    if (prop.smashed||prop.indestructible||destructionMission.controlsLocked) return;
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
    if (prop.isPhysicsToy&&!(['crate','bench','trashCan','cart'].includes(prop.kind)&&impactSpeed>8)) {
      if (prop.smashCooldown > 0) return;
      prop.smashCooldown = 0.9;
      prop.scatterTimer = 9.0;
      prop.body.wakeUp();

      const mass=prop.impactMass??propImpactMass(prop.kind,prop.halfExtents);
      const closing=Math.max(0,chassisBody.velocity.x*ndx+chassisBody.velocity.z*ndz-prop.body.velocity.x*ndx-prop.body.velocity.z*ndz);
      const motion=impactMotion(Math.min(impactSpeed,closing),mass);
      const oldAlong=Math.max(0,prop.body.velocity.x*ndx+prop.body.velocity.z*ndz);
      prop.body.velocity.set(
        prop.body.velocity.x+ndx*Math.max(0,motion.horizontal-oldAlong),
        prop.kind==='bowlingBall'?Math.min(.15,prop.body.velocity.y):Math.max(prop.body.velocity.y,motion.upward),
        prop.body.velocity.z+ndz*Math.max(0,motion.horizontal-oldAlong),
      );
      prop.body.angularVelocity.set(
        (Math.random() - 0.5) * motion.spin,
        (Math.random() - 0.5) * motion.spin,
        (Math.random() - 0.5) * motion.spin,
      );
      if(prop.kind==='bowlingBall')prop.body.angularVelocity.set(prop.body.velocity.z/prop.halfExtents[1],0,-prop.body.velocity.x/prop.halfExtents[1]);

      const retention=impactVehicleRetention(impactSpeed,mass);
      chassisBody.velocity.x *= retention;
      chassisBody.velocity.z *= retention;

      propsSmashed += 1;
      const res=propScore(prop,spec.smashMultiplier);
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
      particles.spawnBurst(px, py + 0.4, pz, 5, burstCol, { speed: motion.horizontal*.3, upward: motion.upward, scale: 0.5 });
      return;
    }

    prop.smashed = true;
    prop.smashCooldown = 0.6;
    prop.respawnTimer = prop.isLargeStructure ? 35 : 24;

    prop.mesh.visible = false;
    prop.body.collisionResponse = false;
    prop.body.collisionFilterMask = 0;
    prop.body.sleep();
    for(const box of prop.occlusionBoxes??[])box.disabled=true;

    const q = prop.mesh.quaternion;
    const mass=prop.impactMass??propImpactMass(prop.kind,prop.halfExtents);
    particles.spawnFracturePieces(px, py, pz, q, prop.parts, ndx, ndz, impactSpeed,{mass});

    const slowdown = impactVehicleRetention(impactSpeed,mass);
    chassisBody.velocity.x *= slowdown;
    chassisBody.velocity.z *= slowdown;

    propsSmashed += 1;
    const res=propScore(prop,spec.smashMultiplier);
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
      explosionSystem.emit(prop);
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

  const explosionSystem=new ExplosionSystem(()=>chassisBody,worldData.props,aiVehicles,handlePropSmash,origin=>explosionLights.emit(origin));
  const demolition=new BuildingDemolition(world,worldData.demolitionBuildings,(building,speed)=>{
    const b=building.bounds,cx=(b.minX+b.maxX)/2,cy=(b.minY+b.maxY)/2,cz=(b.minZ+b.maxZ)/2;
    const length=Math.max(.01,Math.hypot(chassisBody.velocity.x,chassisBody.velocity.z));
    const mass=buildingImpactMass(b.maxX-b.minX,b.maxY-b.minY,b.maxZ-b.minZ);
    particles.spawnFracturePieces(cx,cy,cz,new THREE.Quaternion(),buildingFragments(building),chassisBody.velocity.x/length,chassisBody.velocity.z/length,speed,{mass,structure:true});
    particles.spawnBurst(chassisBody.position.x,chassisBody.position.y+.6,chassisBody.position.z,24,0xc8baa3,{speed:8,upward:6,scale:1.2,life:.65});
    const result=applySmashScore({basePoints:1200,currentScore:score,currentCombo:combo,vehicleMultiplier:VEHICLE_SPECS[currentVehicleId].smashMultiplier});
    score=result.nextScore;combo=result.nextCombo;comboTimer=result.comboTimer;bestScore=Math.max(bestScore,score);propsSmashed++;
    lastSmashLabel=`건물 붕괴! +${result.awarded}`;lastSmashLabelTimer=2;trauma=Math.min(1,trauma+.4);hitstopTimer=.035;
    const retention=impactVehicleRetention(speed,mass);
    soundEngine.playSmash(1.3);chassisBody.velocity.x*=retention;chassisBody.velocity.z*=retention;
    if(import.meta.env.DEV)document.body.dataset.lastDemolition=building.id;
  });

  const launchAiCar = (ai: AiVehicle, power: number) => {
    ai.launchedTimer = 3.2;
    ai.body.type = CANNON.Body.DYNAMIC;
    ai.body.mass = trafficImpactMass(ai.kind);
    ai.body.updateMassProperties();
    ai.body.collisionResponse = true;
    ai.body.collisionFilterMask =
      COLLISION_GROUPS.GROUND | COLLISION_GROUPS.CAR | COLLISION_GROUPS.TOY | COLLISION_GROUPS.AI;
    ai.body.wakeUp();

    const dx = ai.body.position.x - chassisBody.position.x;
    const dz = ai.body.position.z - chassisBody.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const motion=impactMotion(power,ai.body.mass);
    ai.body.velocity.set(ai.body.velocity.x*.65+(dx/len)*motion.horizontal,motion.upward,ai.body.velocity.z*.65+(dz/len)*motion.horizontal);
    ai.body.angularVelocity.set((Math.random()-.5)*motion.spin,(Math.random()-.5)*motion.spin,(Math.random()-.5)*motion.spin);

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

    if(power>14)hitstopTimer = 0.025;
    trauma = Math.min(1, trauma + Math.min(.4,power*.012));
    soundEngine.playSmash(Math.min(1.2,power*.05));
    particles.spawnBurst(ai.body.position.x, ai.body.position.y + 0.3, ai.body.position.z, 7, 0xc9baa0, {
      speed: motion.horizontal*.4,
      upward: motion.upward,
      scale: .6,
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
    Math.abs(x) < 12*CITY_SCALE && z >= 122*CITY_SCALE && z <= 275*CITY_SCALE ? bridgeDeckHeightAt(z) : groundHeightAt(x, z);

  const spawnAiVehicle = (loopIdx: number, waypointIdx: number) => {
    const safeLoopIdx=((loopIdx%trafficRoutes.length)+trafficRoutes.length)%trafficRoutes.length,route=trafficRoutes[safeLoopIdx];
    const start=route.distanceAtWaypoint(waypointIdx),end=route.distanceAtWaypoint(waypointIdx+1);
    const distance=(start+((end-start+route.length)%route.length)*.35)%route.length,cruise=8.5+((nextAiId+1)%4)*.7;
    const initialSpeed=route.speedLimit(distance,cruise,_trafficPose);route.sample(distance,_trafficPose);
    const x=_trafficPose.x,z=_trafficPose.z,rotY=_trafficPose.yaw;

    const colors = [0xfacc15, 0x38bdf8, 0xf43f5e, 0xa855f7, 0x10b981, 0xf97316, 0xf472b6, 0x2dd4bf];
    const kind=TRAFFIC_TYPES[(nextAiId-1)%TRAFFIC_TYPES.length],trafficSpec=TRAFFIC_SPECS[kind];
    const visual = createAiCarVisual(kind, shadowTex, colors[nextAiId % colors.length]);
    visual.group.scale.setScalar(TRAFFIC_SCALE);
    styleSceneObject(visual.group);
    for (const wheel of visual.wheels) styleSceneObject(wheel);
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

    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(trafficSpec.w*.5*TRAFFIC_SCALE,trafficSpec.height*.5*TRAFFIC_SCALE,trafficSpec.l*.5*TRAFFIC_SCALE)),new CANNON.Vec3(0,(trafficSpec.height*.5-trafficSpec.ride)*TRAFFIC_SCALE,0));
    const y = trafficSurfaceY(x, z) + trafficSpec.ride*TRAFFIC_SCALE;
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
      kind,rideHeight:trafficSpec.ride*TRAFFIC_SCALE,halfWidth:trafficSpec.w*.5*TRAFFIC_SCALE,halfLength:trafficSpec.l*.5*TRAFFIC_SCALE,
      mesh: visual.group,
      wheels: visual.wheels,
      body,
      speed: cruise,
      loopIdx: safeLoopIdx,
      motion:{distance,speed:initialSpeed,steering:0},
      launchedTimer: 0,
    };
    aiVehicles.push(ai);
    bodyIdToAiCar.set(body.id, ai);
    return ai;
  };

  const resetAllWorldEntities = () => {
    demolition.reset();particles.clearFracturePieces();callbacks.onDemolitionModeChange?.(false);
    if(import.meta.env.DEV){document.body.dataset.demolitionMode='false';delete document.body.dataset.lastDemolition;}
    explosionSystem.clear();
    explosionLights.clear();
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
      for(const box of p.occlusionBoxes??[])box.disabled=false;
    }

    for(const item of worldData.physicsDecorations){item.body.position.set(...item.spawnPos);item.body.quaternion.set(...item.spawnQuat);item.body.velocity.setZero();item.body.angularVelocity.setZero();item.body.wakeUp();}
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
  const raceTraffic=new Map<AiVehicle,{visible:boolean;mask:number;response:boolean}>();
  let raceBodyMask=-1;
  let raceBodyLocked=false;
  const raceHoldPosition=new CANNON.Vec3(),raceHoldQuaternion=new CANNON.Quaternion();
  const releaseRaceCar=()=>{
    if(!raceBodyLocked)return;raceBodyLocked=false;chassisBody.type=CANNON.Body.DYNAMIC;chassisBody.collisionFilterMask=raceBodyMask;chassisBody.updateMassProperties();chassisBody.aabbNeedsUpdate=true;chassisBody.wakeUp();
    for(let i=0;i<4;i++)vehicle.setBrake(0,i);handlingController?.reset();jumpController?.reset();
  };
  const raceEnvironment=(active:boolean)=>{
    if(active){for(const ai of aiVehicles){raceTraffic.set(ai,{visible:ai.mesh.visible,mask:ai.body.collisionFilterMask,response:ai.body.collisionResponse});ai.mesh.visible=false;ai.body.collisionFilterMask=0;ai.body.collisionResponse=false;ai.body.velocity.setZero();ai.body.angularVelocity.setZero();}}
    else{for(const [ai,state] of raceTraffic){ai.mesh.visible=state.visible;ai.body.collisionFilterMask=state.mask;ai.body.collisionResponse=state.response;ai.body.wakeUp();}raceTraffic.clear();}
    for(const pickup of worldData.pickups)pickup.mesh.visible=!active&&pickup.active;
  };
  const holdRaceCar=()=>{
    const spec=VEHICLE_SPECS[currentVehicleId];
    chassisBody.position.copy(raceHoldPosition);chassisBody.quaternion.copy(raceHoldQuaternion);
    chassisBody.velocity.setZero();chassisBody.angularVelocity.setZero();chassisBody.force.setZero();chassisBody.torque.setZero();
    chassisBody.previousPosition.copy(chassisBody.position);chassisBody.interpolatedPosition.copy(chassisBody.position);chassisBody.previousQuaternion.copy(chassisBody.quaternion);chassisBody.interpolatedQuaternion.copy(chassisBody.quaternion);chassisBody.aabbNeedsUpdate=true;
    for(let i=0;i<4;i++){vehicle.applyEngineForce(0,i);vehicle.setBrake(spec.maxBrakeForce,i);vehicle.setSteeringValue(0,i);}
    if(handlingController)handlingController.enabled=false;
  };
  const lockRaceCar=()=>{
    if(!raceBodyLocked){raceBodyMask=chassisBody.collisionFilterMask;raceBodyLocked=true;raceHoldPosition.copy(chassisBody.position);raceHoldQuaternion.copy(chassisBody.quaternion);}
    chassisBody.type=CANNON.Body.KINEMATIC;chassisBody.collisionFilterMask=0;chassisBody.updateMassProperties();holdRaceCar();
  };
  const alignRaceCar=()=>{
    const start=destructionMission.active?DESTRUCTION_SITE.start:race.course.start,yaw=destructionMission.active?DESTRUCTION_SITE.yaw:race.course.startYaw,spec=VEHICLE_SPECS[currentVehicleId];raceHoldPosition.set(start.x,start.y+spec.wheelRadius+spec.suspensionRestLength+.04,start.z);raceHoldQuaternion.setFromEuler(0,yaw,0);
    holdRaceCar();syncCarVisuals();handlingController?.reset();jumpController?.reset();cameraFollow.reset(chassisBody.position,yaw);
    const cfg=CAMERA_OFFSETS[cameraPreset];camPullFraction=1;camCeilingHeight=cfg.height;camCeilingDist=cfg.dist;camera.fov=cfg.fov;camera.updateProjectionMatrix();
    nitro=spec.nitroCapacity;driftAmount=0;trauma=hitstopTimer=stuckFlippedTimer=recoveringFlipTimer=0;
  };
  const cancelTimeAttack=()=>{if(destructionMission.active)return;releaseRaceCar();raceEnvironment(false);race.cancel();race.update(0,chassisBody.position);keysPressed.clear();nitroVisualActive=false;nitroLights.clear();callbacks.onRaceFade?.(0);};
  const saveTimeAttackRecord=(name:string):boolean=>{
    if(!race.saveResult(name))return false;raceWorld.setRecords(race.records);cancelTimeAttack();emitHudSnapshot();return true;
  };
  const startTimeAttack=():boolean=>{
    if(gameState!=='playing'||destructionMission.active||!race.canEnter(chassisBody.position))return false;
    releaseRaceCar();raceEnvironment(false);race.start();keysPressed.clear();
    nitro=VEHICLE_SPECS[currentVehicleId].nitroCapacity;nitroVisualActive=false;nitroLights.clear();particles.clearSkidTrails();particles.clearFracturePieces();waterEffects.clearTransient();explosionSystem.clear();hitstopTimer=trauma=0;stuckFlippedTimer=recoveringFlipTimer=0;
    handlingController?.reset();jumpController?.reset();lockRaceCar();emitHudSnapshot();return true;
  };
  const cancelDestructionMission=()=>{
    if(race.active)return;releaseRaceCar();raceEnvironment(false);destructionMission.cancel();destructionMission.update(0,chassisBody.position);keysPressed.clear();nitroVisualActive=false;nitroLights.clear();callbacks.onRaceFade?.(0);
  };
  const saveDestructionRecord=(name:string):boolean=>{
    if(!destructionMission.saveResult(name))return false;destructionWorld.setRecords(destructionMission.records.map(r=>({name:r.name,value:r.score.toLocaleString()})));cancelDestructionMission();emitHudSnapshot();return true;
  };
  const startDestructionMission=():boolean=>{
    if(gameState!=='playing'||race.active||!destructionMission.canEnter(chassisBody.position))return false;
    releaseRaceCar();raceEnvironment(false);destructionMission.start();keysPressed.clear();score=combo=comboTimer=propsSmashed=0;lastSmashLabel=null;lastSmashLabelTimer=0;
    nitro=VEHICLE_SPECS[currentVehicleId].nitroCapacity;nitroVisualActive=false;nitroLights.clear();particles.clearSkidTrails();particles.clearFracturePieces();waterEffects.clearTransient();explosionSystem.clear();hitstopTimer=trauma=stuckFlippedTimer=recoveringFlipTimer=0;
    handlingController?.reset();jumpController?.reset();lockRaceCar();emitHudSnapshot();return true;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
    if(code==='Enter'&&e.target instanceof Element&&e.target.closest('button'))return;
    if(race.phase==='finished'||destructionMission.phase==='finished')return;
    if ((e.ctrlKey&&gameState==='playing')||['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ControlLeft', 'ControlRight'].includes(code)) {
      e.preventDefault();
    }
    keysPressed.add(code);

    if (e.repeat) return;
    soundEngine.unlock();

    if (gameState === 'playing') {
      if(code==='Enter'){
        if(startDestructionMission()||startTimeAttack())e.preventDefault();
      } else if(code==='Backspace'&&challengeActive()){
        e.preventDefault();if(destructionMission.active)cancelDestructionMission();else cancelTimeAttack();emitHudSnapshot();
      } else if (code === 'Escape' || code === 'KeyP') {
        pauseGame();
      } else if (code === 'KeyC') {
        cycleCamera();
      } else if (code === 'KeyR'&&!controlsLocked()) {
        flipCar();
      } else if (code === 'Space'&&!controlsLocked()) {
        jumpController?.request();
      } else if (code === 'KeyT') {
        dayNight.advance();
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
    if(document.hidden&&gameState==='playing'&&challengeActive())pauseGame();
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
    finishing.resize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  // ============================================================
  // 7. UPDATE SUBSYSTEMS
  // ============================================================
  const updateVehicleControls = (dt: number) => {
    const spec = VEHICLE_SPECS[currentVehicleId];
    if(controlsLocked()){holdRaceCar();nitroVisualActive=false;return {speedKmh:0,boosting:false};}
    const forward = keysPressed.has('ArrowUp');
    const backward = keysPressed.has('ArrowDown');
    const left = keysPressed.has('ArrowLeft');
    const right = keysPressed.has('ArrowRight');
    const brakeHeld = keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight');
    const boostHeld = keysPressed.has('ControlLeft') || keysPressed.has('ControlRight');

    if (forward || backward || left || right || brakeHeld || boostHeld) {
      chassisBody.wakeUp();
    }

    const forwardVec = _vecA.set(0, 0, 1).applyQuaternion(chassisBody.quaternion);
    const upVec = _vecB.set(0, 1, 0).applyQuaternion(chassisBody.quaternion);
    const rightVec = _vecRight.set(1, 0, 0).applyQuaternion(chassisBody.quaternion);
    const vel = chassisBody.velocity;
    const forwardSpeed = vel.x * forwardVec.x + vel.z * forwardVec.z;
    const speedKmh = Math.hypot(vel.x, vel.z) * 3.6;

    const grounded = handlingController?.grounded ?? false;
    driftAmount = handlingController?.slideAmount ?? 0;
    jumpController?.update(dt,grounded,upVec.y);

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

    const speedLimit=spec.maxSpeedKmh*1.22;
    if(speedKmh>speedLimit){const limit=speedLimit/speedKmh;vel.x*=limit;vel.z*=limit;}
    let boosting = false;
    if (boostHeld && nitro > 2 && forward && speedKmh<spec.maxSpeedKmh*1.22 && !brakeHeld && (handlingController?.driveTraction ?? 1) > 0.65) {
      boosting = true;
      nitro = Math.max(0, nitro - 30 * dt);
      engineForce *= 1.36;
      _cannonVec.set(forwardVec.x * 15 * spec.mass * dt, 0, forwardVec.z * 15 * spec.mass * dt);
      chassisBody.applyImpulse(_cannonVec);

    } else {
      if(!race.active)nitro = Math.min(spec.nitroCapacity, nitro + 14 * dt);
    }

    handlingController?.setControls({ steering: (left ? 1 : 0) - (right ? 1 : 0), handbrake: brakeHeld, engineForce, brakeForce });
    const isActuallyDrifting = grounded && driftAmount > 0.15 && Math.abs(handlingController?.lateralSpeed ?? 0) > 1;
    if (isActuallyDrifting) {
      skidCooldown -= dt;
      driftSoundCooldown -= dt;
      if (skidCooldown <= 0) {
        skidCooldown = 0.05;
        const contacts = vehicle.wheelInfos.slice(2).filter(w => w.raycastResult.body && w.suspensionForce > 0);
        if (contacts.length) {
          const p = contacts[0].raycastResult.hitPointWorld;
          particles.spawnBurst(p.x, p.y + 0.2, p.z, 2, 0xe2e8f0, {
            speed: 2.2, upward: 2.0, scale: 0.78, life: 0.38, gravity: -1,
          });
        }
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

    nitroVisualActive = boosting;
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

  // The car and follow camera share the same interpolated physics pose.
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
      if(occ.bounds.disabled)continue;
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
        if(isObjectVisible(hits[h].object))_occludeHitSet.add(hits[h].object);
      }
    }

    for (let i = 0; i < worldData.occludableMeshes.length; i++) {
      const entry = worldData.occludableMeshes[i];
      updateOccluderOpacity(entry,_occludeHitSet.has(entry.mesh),py,dt);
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
    const c=Math.abs(Math.cos(playerVisual.group.rotation.y)),s=Math.abs(Math.sin(playerVisual.group.rotation.y));
    const halfX=c*spec.chassisSize[0]*.55+s*spec.chassisSize[2]*.5,halfZ=s*spec.chassisSize[0]*.55+c*spec.chassisSize[2]*.5;
    const carBounds={minX:px-halfX,maxX:px+halfX,minY:py-.35,maxY:py+spec.chassisSize[1]*1.6,minZ:pz-halfZ,maxZ:pz+halfZ};

    for (const p of worldData.props) {
      if (p.smashCooldown > 0) p.smashCooldown -= dt;

      if (p.hydrantSprayTimer > 0) {
        p.hydrantSprayTimer -= dt;
        waterEffects.emit('hydrant-'+p.id, p.spawnPos[0], groundHeightAt(p.spawnPos[0],p.spawnPos[2])+0.22, p.spawnPos[2]);
      }

      if (p.smashed) {
        if(!destructionMission.active)p.respawnTimer -= dt;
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
            for(const box of p.occlusionBoxes??[])box.disabled=false;
          } else {
            p.respawnTimer = 4;
          }
        }
        continue;
      }

      if (p.scatterTimer > 0) {
        if(!destructionMission.active)p.scatterTimer -= dt;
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
      } else if (p.kind === 'bowlingPin' && p.smashCooldown <= 0 && p.body.velocity.lengthSquared() > 3.2 && (!destructionMission.active||destructionMission.phase==='running')) {
        // Domino strike: bowling ball or another pin knocked this pin over!
        p.smashCooldown = 1.2;
        p.scatterTimer = 9.0;
        propsSmashed += 1;
        const res=propScore(p,spec.smashMultiplier);
        score = res.nextScore;
        combo = res.nextCombo;
        comboTimer = res.comboTimer;
        lastSmashLabel = `볼링 스트라이크! +${res.awarded}`;
        lastSmashLabelTimer = 1.6;
        soundEngine.playSmash(0.85);
      }

      const fixtureContact=p.hitBoxes?findFixtureContact(carBounds,p.hitBoxes):null;
      if(p.hitBoxes&&!fixtureContact)continue;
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
        const directionLength=Math.max(.01,Math.hypot(propDx,propDz));
        const closing=fixtureContact?Math.max(0,-chassisBody.velocity.x*fixtureContact.nx-chassisBody.velocity.z*fixtureContact.nz):Math.max(0,((p.body.velocity.x-chassisBody.velocity.x)*propDx+(p.body.velocity.z-chassisBody.velocity.z)*propDz)/directionLength);
        const carSpdKmh = closing * 3.6;
        const minKmh = getPropSmashMinSpeedKmh(p.kind);
        if (!p.indestructible&&carSpdKmh >= minKmh && p.smashCooldown <= 0) {
          handlePropSmash(p, closing);
          if (p.smashed) continue;
        } else if (!p.isPhysicsToy) {
          // Below destruction threshold: act as a firm solid obstacle with gentle pushout
          if(fixtureContact){
            chassisBody.position.x+=fixtureContact.dx;chassisBody.position.z+=fixtureContact.dz;
            const vn=chassisBody.velocity.x*fixtureContact.nx+chassisBody.velocity.z*fixtureContact.nz;
            if(vn<0){chassisBody.velocity.x-=1.08*vn*fixtureContact.nx;chassisBody.velocity.z-=1.08*vn*fixtureContact.nz;}
            continue;
          }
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
        const floorY = worldSurfaceHeightAt(actor.x, actor.z);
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
          actor.y = worldSurfaceHeightAt(actor.x, actor.z);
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
        if(!destructionMission.active){const res = applySmashScore({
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
        lastSmashLabelTimer = 1.4;}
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

      actor.y = worldSurfaceHeightAt(actor.x, actor.z);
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
          const route=trafficRoutes[ai.loopIdx];ai.motion.distance=(ai.motion.distance+3)%route.length;ai.motion.speed=0;ai.motion.steering=0;route.sample(ai.motion.distance,_trafficPose);
          const ax=_trafficPose.x,az=_trafficPose.z,resetYaw=_trafficPose.yaw;
          ai.body.type = CANNON.Body.KINEMATIC;
          ai.body.mass = 0;
          ai.body.updateMassProperties();
          ai.body.collisionResponse = false;
          ai.body.collisionFilterMask = COLLISION_GROUPS.CAR | COLLISION_GROUPS.TOY;
          const ay = trafficSurfaceY(ax, az) + ai.rideHeight;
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
        const heading=new CANNON.Vec3();ai.body.quaternion.vmult(new CANNON.Vec3(0,0,1),heading);
        const along=dxP*heading.x+dzP*heading.z,across=dxP*heading.z-dzP*heading.x;
        if (distSq < (ai.halfLength+2)**2&&Math.abs(along)<ai.halfLength+1.1&&Math.abs(across)<ai.halfWidth+.7&&Math.abs(py - ayCur) < 2.2) {
          const distance=Math.max(.01,Math.sqrt(distSq));
          const launchPower=Math.max(0,-((chassisBody.velocity.x-ai.body.velocity.x)*dxP+(chassisBody.velocity.z-ai.body.velocity.z)*dzP)/distance);
          if (launchPower > 2.2) {
            launchAiCar(ai, launchPower);
            const retention=impactVehicleRetention(launchPower,trafficImpactMass(ai.kind));
            chassisBody.velocity.x *= retention;
            chassisBody.velocity.z *= retention;
            continue;
          }
        }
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

      advanceTraffic(trafficRoutes[ai.loopIdx],ai.motion,dt,desiredSpd,ai.halfLength*1.36,_trafficPose);
      const smoothYaw=_trafficPose.yaw,actualSpeed=ai.motion.speed;
      const moveX = Math.sin(smoothYaw);
      const moveZ = Math.cos(smoothYaw);

      const nx = _trafficPose.x;
      const nz = _trafficPose.z;
      const ny = trafficSurfaceY(nx, nz) + ai.rideHeight;

      const yAhead = trafficSurfaceY(nx + moveX * 1.6, nz + moveZ * 1.6);
      const yBehind = trafficSurfaceY(nx - moveX * 1.6, nz - moveZ * 1.6);
      const slopePitch = Math.atan2(yAhead - yBehind, 3.2);

      ai.body.position.set(nx, ny, nz);
      const lean=ai.kind==='motorcycle'?THREE.MathUtils.clamp(-actualSpeed*actualSpeed*_trafficPose.curvature*.03,-.18,.18):0;
      ai.body.quaternion.setFromEuler(-slopePitch, smoothYaw, lean, 'YXZ');
      ai.body.previousPosition.copy(ai.body.position);
      ai.body.interpolatedPosition.copy(ai.body.position);
      ai.body.previousQuaternion.copy(ai.body.quaternion);
      ai.body.interpolatedQuaternion.copy(ai.body.quaternion);
      ai.body.velocity.set(moveX * actualSpeed, 0, moveZ * actualSpeed);
      ai.body.angularVelocity.setZero();

      ai.mesh.position.set(nx, ny, nz);
      ai.mesh.quaternion.set(
        ai.body.quaternion.x,
        ai.body.quaternion.y,
        ai.body.quaternion.z,
        ai.body.quaternion.w,
      );

      for (const w of ai.wheels) {
        w.rotation.order='YXZ';w.rotation.x+=actualSpeed*dt/(TRAFFIC_SPECS[ai.kind].radius*TRAFFIC_SCALE);w.rotation.y=w.position.z>0?ai.motion.steering:0;
      }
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
          lastSmashLabel = '부스터 풀충전!';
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
  // 8. SMOOTH CHASE CAMERA WITH WALL PULL-IN
  // ============================================================
  const updateThirdPersonCamera = (dt: number, speedKmh: number, boosting: boolean, moving: boolean) => {
    const camCfg = CAMERA_OFFSETS[cameraPreset];
    _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
    const carYaw = Math.atan2(_vecA.x, _vecA.z);

    // Follow the travel direction during slides so the angled car stays visible.
    const velocity = chassisBody.velocity;
    const travelYaw = Math.atan2(velocity.x, velocity.z);
    const travelDiff = Math.atan2(Math.sin(travelYaw - carYaw), Math.cos(travelYaw - carYaw));
    const driftCameraBlend = THREE.MathUtils.smoothstep(speedKmh,15,35)*driftAmount*.4;
    const targetYaw = carYaw + travelDiff * driftCameraBlend;
    cameraFollow.update(dt,playerVisual.group.position,targetYaw,moving?velocity:{x:0,z:0},speedKmh,boosting,handlingController?.grounded??true);
    const fwdX = Math.sin(cameraFollow.yaw),fwdZ = Math.cos(cameraFollow.yaw);
    const px=cameraFollow.anchor.x,pz=cameraFollow.anchor.z,camAnchorY=cameraFollow.anchor.y;

    _camTarget.set(
      px + fwdX * camCfg.lookAhead * 0.45,
      camAnchorY + VEHICLE_SPECS[currentVehicleId].chassisSize[1]*1.1,
      pz + fwdZ * camCfg.lookAhead * 0.45,
    );
    const extraDist = THREE.MathUtils.lerp(Math.min(1.65,cameraFollow.speedKmh/108),1.45,cameraFollow.boost);
    const baseDist = camCfg.dist + extraDist;
    const baseHeight = camCfg.height + cameraFollow.boost*.25;

    const clearance = computeCeilingCameraClearance(
      px,
      camAnchorY,
      pz,
      worldData.ceilingBoxes,
      baseHeight,
      baseDist,
    );
    camCeilingHeight = Math.min(clearance.height,THREE.MathUtils.damp(camCeilingHeight, clearance.height, 9.0, dt));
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
      if(ceil.disabled)continue;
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

    // The anchor follows predicted travel; body suspension does not shake the whole view.
    camera.position.lerpVectors(_camTarget, _camDesired, camPullFraction);

    // Keep camera above local ground slope
    const minCamGroundY = groundHeightAt(camera.position.x, camera.position.z) + 1.35;
    if (camera.position.y < minCamGroundY) camera.position.y = minCamGroundY;

    // Smooth speed-based FOV kick (threshold avoids unneeded matrix rebuilds)
    const targetFov = camCfg.fov + THREE.MathUtils.lerp(Math.min(4.2,cameraFollow.speedKmh/38),6,cameraFollow.boost);
    const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 6.5, dt);
    if (Math.abs(camera.fov - nextFov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    if (trauma > 0) {
      camera.position.add(cameraImpactOffset(elapsedSeconds,trauma,_vecB));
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
      timeAttack:race.snapshot(),
      destructionMission:destructionMission.snapshot(),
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
    const dt = Math.min(Math.max(rawDt, 0.001), 0.12);
    let physicsMs=0;

    worldData.shaderUniforms.uTime.value = now * 0.001;
    updateVegetation(now * 0.001,chassisBody.position,chassisBody.velocity);
    dayNight.update(gameState === 'paused' ? 0 : dt, chassisBody.position);
    if (worldData.lighthouseBeam) {
      worldData.lighthouseBeam.rotation.y += dt * 0.85;
    }

    if (gameState === 'title') {
      if (handlingController) handlingController.enabled = false;
      vehicle.setBrake(25, 0);
      vehicle.setBrake(25, 1);
      vehicle.setBrake(25, 2);
      vehicle.setBrake(25, 3);
      simulationClock.advance(dt);
      enforceSolidBuildings(dt);
      updateAiVehicles(dt);
      const titleCamera=CAMERA_OFFSETS[cameraPreset];
      camera.position.set(chassisBody.position.x,1.4+titleCamera.height,chassisBody.position.z+titleCamera.dist);
      camera.lookAt(chassisBody.position.x,1.4,chassisBody.position.z-6);

      worldData.skyDome.position.copy(camera.position);
      syncCarVisuals();
      updateBuildingOcclusion(dt);
      worldData.waterMesh.position.y = (-1.35 + Math.sin(now * 0.0009) * 0.05)*CITY_SCALE;
    } else if (gameState === 'playing') {
      const missionEvents=destructionMission.update(destructionMission.phase==='running'?rawDt:dt,chassisBody.position);
      if(race.active)destructionMission.ready=false;
      if(missionEvents.align){if(destructionMission.phase==='staging'){resetAllWorldEntities();raceEnvironment(true);score=combo=comboTimer=propsSmashed=0;}alignRaceCar();}
      if(missionEvents.prepared||missionEvents.resultReady){keysPressed.clear();emitHudSnapshot();}
      if(missionEvents.go){releaseRaceCar();soundEngine.playPickup('nitro');emitHudSnapshot();}
      if(missionEvents.finished){lockRaceCar();keysPressed.clear();nitroVisualActive=false;nitroLights.clear();particles.endSkidTrails();trauma=hitstopTimer=0;soundEngine.playPickup('nitro');emitHudSnapshot();}
      elapsedSeconds += dt;
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) combo = 0;
      }
      if (lastSmashLabelTimer > 0) lastSmashLabelTimer -= dt;

      let speedKmh = Math.hypot(chassisBody.velocity.x,chassisBody.velocity.z)*3.6;
      let boosting = nitroVisualActive;
      let cameraMotionAdvanced=false;
      if (hitstopTimer > 0) {
        hitstopTimer -= dt;
      } else {
        const ctrl = updateVehicleControls(dt);
        speedKmh = ctrl.speedKmh;
        boosting = ctrl.boosting;
        demolition.impact(chassisBody,VEHICLE_SPECS[currentVehicleId].chassisSize[0]*.56,dt,VEHICLE_SPECS[currentVehicleId].chassisSize[2]*.55);
        const preStepVx = chassisBody.velocity.x;
        const preStepVz = chassisBody.velocity.z;
        toyOrAiImpactThisFrame = false;
        const physicsStart=performance.now();
        (world.broadphase as CityBroadphase).queryTimeMs=0;(world.broadphase as CityBroadphase).queries=0;
        simulationClock.advance(dt);
        cameraMotionAdvanced=true;
        physicsMs=performance.now()-physicsStart;
        driftAmount = handlingController?.slideAmount ?? 0;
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
        for(const item of worldData.physicsDecorations){item.mesh.position.set(item.body.position.x,item.body.position.y,item.body.position.z);item.mesh.quaternion.set(item.body.quaternion.x,item.body.quaternion.y,item.body.quaternion.z,item.body.quaternion.w);}
        if(!challengeActive())updateAiVehicles(dt);
        updateLivingActors(dt);
        updatePropsAndHydrants(dt);
        explosionSystem.update();
        if(!challengeActive()){updatePickups(dt);updateBoostPads(dt);}
        soundEngine.updateContinuous({
          active: true,
          speedKmh: ctrl.speedKmh,
          boosting: ctrl.boosting,
        });
      }

      if(controlsLocked())holdRaceCar();
      const raceEvents=race.update(race.phase==='running'?rawDt:dt,chassisBody.position);
      if(destructionMission.active){race.ready=false;score=destructionMission.score;propsSmashed=destructionMission.destroyed;combo=destructionMission.combo;comboTimer=destructionMission.comboTimer;}
      if(raceEvents.align){
        if(race.phase==='staging'){resetAllWorldEntities();raceEnvironment(true);}
        alignRaceCar();
      }
      if(raceEvents.prepared||raceEvents.resultReady){keysPressed.clear();emitHudSnapshot();}
      if(raceEvents.go){releaseRaceCar();soundEngine.playPickup('nitro');}
      if(raceEvents.refills){
        nitro=Math.min(VEHICLE_SPECS[currentVehicleId].nitroCapacity,nitro+35*raceEvents.refills);soundEngine.playPickup('nitro');
        particles.spawnBurst(chassisBody.position.x,chassisBody.position.y,chassisBody.position.z,5,0x8de2dc,{speed:1.2,upward:1,scale:.45,life:.4});
      }
      if(raceEvents.finished){lockRaceCar();keysPressed.clear();nitroVisualActive=false;nitroLights.clear();particles.endSkidTrails();trauma=hitstopTimer=0;soundEngine.playPickup('nitro');emitHudSnapshot();}
      particles.update(dt);
      worldData.waterMesh.position.y = (-1.35 + Math.sin(now * 0.0009) * 0.05)*CITY_SCALE;
      if (worldData.cargoShip) {
        worldData.cargoShip.position.y = (-1.2 + Math.sin(now * 0.0018) * 0.18)*CITY_SCALE;
        worldData.cargoShip.rotation.z = Math.sin(now * 0.0014) * 0.025;
      }
      if (worldData.cloudsGroup) {
        worldData.cloudsGroup.rotation.y += dt * 0.004;
      }



      updateThirdPersonCamera(dt, speedKmh, boosting,cameraMotionAdvanced);
      worldData.skyDome.position.copy(camera.position);
      const inside = updateBuildingOcclusion(dt);

      if (callbacks.onFastTick) {
        const spdKmh = Math.round(Math.hypot(chassisBody.velocity.x, chassisBody.velocity.z) * 3.6);
        const spec = VEHICLE_SPECS[currentVehicleId];
        _vecA.set(0, 0, 1).applyQuaternion(playerVisual.group.quaternion);
        const heading = Math.atan2(_vecA.x, _vecA.z);
        const entities: MinimapEntity[] = [];
        for (const ai of challengeActive()?[]:aiVehicles) {
          entities.push({ x: ai.body.position.x, z: ai.body.position.z, type: 'traffic' });
        }
        for (const pk of worldData.pickups) {
          if (!challengeActive()&&pk.active && pk.kind === 'nitro') {
            entities.push({ x: pk.x, z: pk.z, type: 'pickup' });
          }
        }
        callbacks.onFastTick(spdKmh, nitro / spec.nitroCapacity, {
          timeAttack:{active:race.guidanceVisible,start:race.course.start,route:race.course.minimapPoints,next:race.guidanceVisible?race.course.gates[race.checkpoint]:null,checkpoint:race.checkpoint},
          destructionMission:{start:DESTRUCTION_SITE.start,active:destructionMission.active},
          playerX: chassisBody.position.x,
          playerZ: chassisBody.position.z,
          playerHeading: heading,
          mapRevision:demolition.revision,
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
        if (import.meta.env.DEV) {
          const v = chassisBody.velocity;
          document.body.dataset.driving = JSON.stringify({
            speed: Number((Math.hypot(v.x, v.z) * 3.6).toFixed(1)),
            slip: Number((Math.atan2(Math.abs(v.x * _vecA.z - v.z * _vecA.x), Math.abs(v.x * _vecA.x + v.z * _vecA.z)) * 180 / Math.PI).toFixed(1)),
            grounded: handlingController?.grounded,
            traction: Number((handlingController?.driveTraction ?? 1).toFixed(2)),
            keys: Array.from(keysPressed),
          });
        }
        callbacks.onHudUpdate({
          timeAttack:race.snapshot(),
          destructionMission:destructionMission.snapshot(),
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

    if (gameState !== 'paused') waterEffects.update(dt, camera, renderer.domElement.height);
    worldData.fixtureBatcher?.update();
    nitroLights.update(gameState === 'paused' ? 0 : dt, camera, playerVisual.group, VEHICLE_SPECS[currentVehicleId], gameState === 'playing' && nitroVisualActive);
    explosionLights.update(gameState === 'paused' ? 0 : dt);
    raceWorld.update(race,gameState==='paused'?0:dt,camera,playerVisual.group.position);
    destructionWorld.update(gameState==='paused'?0:dt,!race.active&&destructionMission.phase==='idle'&&destructionMission.ready,camera,playerVisual.group.position);
    callbacks.onRaceFade?.(Math.max(race.fadeOpacity,destructionMission.fadeOpacity));
    if(import.meta.env.DEV)document.body.dataset.destructionMission=JSON.stringify({...destructionMission.snapshot(),start:DESTRUCTION_SITE.start,board:destructionWorld.boardBody.position.toArray()});
    if(import.meta.env.DEV)document.body.dataset.race=JSON.stringify({...race.snapshot(),progress:Math.round(race.progress),length:Math.round(race.course.length),refills:race.collected.size,start:race.course.start,board:raceWorld.boardBody.position.toArray()});
    sceneryLod.update(dt,camera);
    const renderStart=performance.now();renderer.info.autoReset=false;renderer.info.reset();
    finishing.render(dt);
    if(import.meta.env.DEV)document.body.dataset.performance=JSON.stringify({fps:Math.round(1/rawDt),frameMs:Math.round(rawDt*1000),physicsMs:Math.round(physicsMs),cpuMs:Math.round(performance.now()-now),renderMs:Math.round(performance.now()-renderStart),calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,bodies:world.bodies.length,awake:world.bodies.filter(b=>b.type===CANNON.Body.DYNAMIC&&b.sleepState!==CANNON.Body.SLEEPING).length,contacts:world.contacts.length,profile:world.profile,queryMs:Math.round((world.broadphase as CityBroadphase).queryTimeMs),queries:(world.broadphase as CityBroadphase).queries});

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
  const startGame = (initialKeys: readonly string[] = []) => {
    cancelTimeAttack();
    cancelDestructionMission();
    const enteringFromTitle = gameState === 'title';
    soundEngine.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    keysPressed.clear();
    for (const code of initialKeys) keysPressed.add(code);
    const spec = VEHICLE_SPECS[currentVehicleId];
    particles.clearSkidTrails();
    waterEffects.clearTransient();
    nitroLights.clear();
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

    if (!enteringFromTitle) {
      spawnPlayerVehicle(currentVehicleId, false);
      resetAllWorldEntities();
    } else {
      handlingController?.reset();
    jumpController?.reset();
    }

    const camCfg = CAMERA_OFFSETS[cameraPreset];
    const q=chassisBody.quaternion;
    cameraFollow.reset(chassisBody.position,Math.atan2(2*(q.x*q.z+q.w*q.y),1-2*(q.x*q.x+q.y*q.y)));
    camPullFraction = 1.0;
    camCeilingHeight = camCfg.height;
    camCeilingDist = camCfg.dist;
    camera.fov = camCfg.fov;
    camera.updateProjectionMatrix();
    if (!enteringFromTitle) {
      camera.position.set(0, 1.4 + camCfg.height, 8 + camCfg.dist);
      camera.lookAt(0, 2.0, 2);
    }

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

  const setDemolitionMode=(enabled:boolean)=>{
    if(gameState!=='title')return;
    demolition.enabled=enabled;callbacks.onDemolitionModeChange?.(enabled);
    if(import.meta.env.DEV)document.body.dataset.demolitionMode=String(enabled);
  };

  const returnToTitle = () => {
    cancelTimeAttack();
    cancelDestructionMission();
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
    if (gameState !== 'playing'||controlsLocked()) return;
    driftAmount = 0;
    handlingController?.reset();
    jumpController?.reset();
    particles.endSkidTrails();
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
    cancelTimeAttack();cancelDestructionMission();raceWorld.dispose();if(raceWorld.boardBody.world===world)world.removeBody(raceWorld.boardBody);
    destructionWorld.dispose();if(destructionWorld.boardBody.world===world)world.removeBody(destructionWorld.boardBody);
    disposed = true;
    scene.userData.disposed=true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    soundEngine.silenceAll();
    world.removeEventListener('preStep', recordSkidTrails);
    handlingController?.dispose();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearInputs);
    document.removeEventListener('visibilitychange', clearInputs);
    resizeObserver.disconnect();
    particles.dispose();
    disposeBuildingFragments(worldData.demolitionBuildings);
    waterEffects.dispose();
    nitroLights.dispose();
    explosionLights.dispose();
    dayNight.dispose();
    finishing.dispose();
    outdoorEnvironment.dispose();
    sunLight.shadow.dispose();
    shadowTex.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    startTimeAttack,
    cancelTimeAttack:()=>{cancelTimeAttack();emitHudSnapshot();},
    saveTimeAttackRecord,
    startDestructionMission,
    cancelDestructionMission:()=>{cancelDestructionMission();emitHudSnapshot();},
    saveDestructionRecord,
    setDemolitionMode,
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
