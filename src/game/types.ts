import type * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type {TimeAttackSnapshot} from './time-attack';
import type {DestructionSnapshot} from './destruction-mission';

export type GameState = 'title' | 'playing' | 'paused';

export type VehicleId = 'hatch';

export type CameraPreset = 'chase' | 'close' | 'far';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  koreanName: string;
  tagline: string;
  color: number;
  accentColor: number;
  mass: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  maxSpeedKmh: number;
  maxSteerVal: number;
  suspensionStiffness: number;
  suspensionRestLength: number;
  wheelRadius: number;
  wheelWidth: number;
  chassisSize: [number, number, number];
  nitroCapacity: number;
  smashMultiplier: number;
  speedRating: number; // 1..5
  powerRating: number; // 1..5
  driftRating: number; // 1..5
}

export interface HudSnapshot {
  timeAttack?:TimeAttackSnapshot;
  destructionMission?:DestructionSnapshot;
  score: number;
  bestScore: number;
  combo: number;
  comboTimerRatio: number;
  propsSmashed: number;
  speedKmh: number;
  nitro: number;
  maxNitro: number;
  zoneName: string;
  insideBuilding: string | null;
  cameraPreset: CameraPreset;
  elapsedSeconds: number;
  lastSmashLabel: string | null;
  selectedVehicle: VehicleId;
}

export interface MinimapEntity {
  x: number;
  z: number;
  type: 'traffic' | 'pickup';
}

export interface MinimapData {
  destructionMission?:{start:{x:number;z:number};active:boolean};
  timeAttack?:{active:boolean;start:{x:number;z:number};route:readonly {x:number;z:number}[];next:{x:number;z:number;index:number;finish:boolean}|null;checkpoint:number};
  mapRevision?:number;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  entities: MinimapEntity[];
}

export interface SolidColliderBox {
  disabled?: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface DemolitionBuilding {
  id:string;
  root:THREE.Group;
  bounds:SolidColliderBox;
  walls:SolidColliderBox[];
  blockers:SolidColliderBox[];
  bodies:CANNON.Body[];
  mapRect?:BuildingRect;
  destroyed:boolean;
}

export interface PhysicsDecoration {
  mesh: THREE.Group;
  body: CANNON.Body;
  spawnPos: [number, number, number];
  spawnQuat: [number, number, number, number];
}

export interface OccludableBuilding {
  id: string;
  name: string;
  bounds: SolidColliderBox;
  interiorBounds?: SolidColliderBox;
  fadeMaterials: THREE.MeshStandardMaterial[];
  currentOpacity: number;
  targetOpacity: number;
}

export interface OccluderMeshEntry {
  owner?: THREE.Object3D;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  bounds: SolidColliderBox;
  isDeck?: boolean;
  currentOpacity: number;
  targetOpacity: number;
}

export interface BoostPadZone {
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfD: number;
  dirX: number;
  dirZ: number;
  cooldown: number;
  isTruckRamp?: boolean;
}

export type PropKind =
  | 'fuelPump'
  | 'explosiveCrate'
  | 'cone'
  | 'crate'
  | 'barrel'
  | 'hydrant'
  | 'lamp'
  | 'bench'
  | 'cafeTable'
  | 'trashCan'
  | 'mailbox'
  | 'sign'
  | 'fence'
  | 'rack'
  | 'cart'
  | 'glassPanel'
  | 'busStop'
  | 'bollard'
  | 'parkingBarrier'
  | 'flowerBed'
  | 'hoop'
  | 'bowlingPin'
  | 'bowlingBall'
  | 'treePine'
  | 'treeRound'
  | 'treePalm'
  | 'parkedCar'
  | 'billboard'
  | 'waterTower'
  | 'brickWall'
  | 'gasCanopy'
  | 'containerStack'
  | 'rock';

export interface FracturePieceTemplate {
  mass?: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localPos: [number, number, number];
  localRot: [number, number, number];
  localScale: [number, number, number];
}

export interface DestructibleProp {
  impactMass?:number;
  hitBoxes?:SolidColliderBox[];
  id: number;
  kind: PropKind;
  mesh: THREE.Group;
  body: CANNON.Body;
  spawnPos: [number, number, number];
  spawnQuat: [number, number, number, number];
  halfExtents: [number, number, number];
  points: number;
  smashed: boolean;
  smashCooldown: number;
  respawnTimer: number;
  isLargeStructure?: boolean;
  isExplosive?: boolean;
  indestructible?: boolean;
  occlusionBoxes?: SolidColliderBox[];
  isHydrant?: boolean;
  isTree?: boolean;
  isPhysicsToy?: boolean;
  scatterTimer: number;
  hydrantSprayTimer: number;
  parts: FracturePieceTemplate[];
}

export type ActorKind = 'pedestrian' | 'dog' | 'duck';

export interface LivingActor {
  id: number;
  kind: ActorKind;
  mesh: THREE.Group;
  leftLimb?: THREE.Object3D;
  rightLimb?: THREE.Object3D;
  tail?: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  walkPhase: number;
  wanderTimer: number;
  wanderAngle: number;
  panicTimer: number;
  knockedTimer: number;
  rotVelX: number;
  rotVelZ: number;
  homeX: number;
  homeZ: number;
  homeRadius: number;
  patrolBounds?: SolidColliderBox;
  points: number;
}

export type AiCarKind = 'civilian'|'motorcycle'|'pickup'|'boxTruck'|'cargoTruck';

export interface AiVehicle {
  rideHeight:number;
  halfWidth:number;
  halfLength:number;
  id: number;
  kind: AiCarKind;
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  body: CANNON.Body;
  speed: number;
  loopIdx: number;
  motion:{distance:number;speed:number;steering:number};
  launchedTimer: number;
}

export type PickupKind = 'nitro' | 'coin';

export interface PickupItem {
  id: number;
  kind: PickupKind;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
  phase: number;
}

export interface BuildingRect {
  id?:string;
  disabled?:boolean;
  x: number;
  z: number;
  w: number;
  d: number;
  label?: string;
  kind: 'building' | 'parking' | 'mall' | 'park' | 'water' | 'hill' | 'bridge';
}
