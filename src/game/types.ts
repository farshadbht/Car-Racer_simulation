export type CarId = 'valkyrie' | 'kitsune' | 'raijin' | 'brawler' | 'tempest';

export type CameraMode = 'chase' | 'hood' | 'driver' | 'movie';

export type DistrictId = 'kurogane' | 'akatsuki' | 'minato';

export type WeatherPreset = 'auto' | 'light' | 'heavy' | 'clear';

export interface PaintOption {
  id: string;
  label: string;
  hex: number;
  css: string;
}

export interface CarSpec {
  id: CarId;
  name: string;
  subtitle: string;
  hotkey: string;
  defaultColorId: string;
  primaryColor: number;
  accentColor: number;
  accentCss: string;
  underglowColor: number;
  topSpeedKmh: number;
  accelPower: number;
  brakePower: number;
  driftGrip: number;
  normalGrip: number;
  turnRate: number;
  boostPower: number;
  boostChargeMult: number;
  mass: number;
  length: number;
  width: number;
  height: number;
  statSpeed: number; // 1-100 display rating
  statDrift: number; // 1-100 display rating
  statAccel: number; // 1-100 display rating
}

export interface AABBCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  tag: 'building' | 'barrier' | 'prop';
}

export interface DriftZoneDef {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  radius: number;
  targetScore: number;
}

export interface SpeedTrapDef {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  rotationY: number;
  width: number;
  targetKmh: number;
}

export interface CheckpointPoint {
  x: number;
  y: number;
  z: number;
}

export interface CircuitEventDef {
  id: string;
  name: string;
  type: 'circuit' | 'sprint';
  district: DistrictId;
  startX: number;
  startZ: number;
  startRotY: number;
  laps: number;
  checkpoints: CheckpointPoint[];
  parTimeSec: number;
}

export interface ActiveRaceState {
  eventId: string;
  name: string;
  type: 'circuit' | 'sprint';
  checkpointIndex: number;
  totalCheckpoints: number;
  lap: number;
  totalLaps: number;
  elapsedSec: number;
  nextCheckpoint: CheckpointPoint;
}

export interface EventBanner {
  title: string;
  detail: string;
  accent: 'cyan' | 'magenta' | 'amber' | 'emerald';
  expiresAt: number;
}

export interface GameRecords {
  bestSpeeds: Record<string, number>;
  bestDrifts: Record<string, number>;
  bestRaces: Record<string, number>;
}

export interface HudTelemetry {
  speedKmh: number;
  rpmNorm: number;
  gear: number;
  boost: number; // 0..100
  isBoosting: boolean;
  isDrifting: boolean;
  driftScoreLive: number;
  driftMultiplier: number;
  totalDriftScore: number;
  bestDriftChain: number;
  district: DistrictId;
  districtLabel: string;
  carId: CarId;
  carColorId: string;
  cameraMode: CameraMode;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  activeRace: ActiveRaceState | null;
  nearbyEvent: { id: string; name: string; kind: 'race'; distance: number } | null;
  activeDriftZone: { name: string; targetScore: number } | null;
  banner: EventBanner | null;
  records: GameRecords;
  audioMuted: boolean;
  audioUnlocked: boolean;
  contextLost: boolean;
  fps: number;
  rainIntensity: number;
  weatherPreset: WeatherPreset;
  weatherLabel: string;
  bigBudgetFx: boolean;
  inStartMenu: boolean;
  tourActive: boolean;
}
