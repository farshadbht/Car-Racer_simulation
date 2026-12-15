import * as THREE from 'three';
import { createProceduralTextures } from '../src/game/proceduralTextures';
import { buildCityWorld, BRIDGE_PEAK_Y, CANAL_X, BRIDGE_Z, VIADUCT_DECK_Y, VIADUCT_X, getDistrictAt } from '../src/game/cityWorld';
import { CAR_ORDER, CAR_SPECS, PAINT_OPTIONS } from '../src/game/carSpecs';
import { buildCarModel } from '../src/game/carModels';
import { createSkyAndWeatherSystem } from '../src/game/skyWeather';
import { createCityMovieTour } from '../src/game/movieTour';
import { OpenWorldEventsManager, CIRCUIT_EVENTS } from '../src/game/openWorldEvents';
import { createInitialVehicleState, InputState, stepVehiclePhysics } from '../src/game/physics';
import { ProceduralAudioEngine } from '../src/game/audioEngine';
import { WetShaderUniforms } from '../src/game/wetSurfaceShader';
import { WeatherPreset } from '../src/game/types';

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

// ---------------------------------------------------------------------------
// Minimal Browser Window/Canvas/AudioContext Shims for Node E2E Verification
// ---------------------------------------------------------------------------
function installMinimalEnvironment(): {
  audioSnapshots: {
    oscFreqs: number[];
    gains: number[];
    filterFreqs: number[];
    pannerVal: number[];
  };
} {
  // 2D Canvas shim for proceduralTextures
  const dummyCtx = {
    fillStyle: '#000',
    strokeStyle: '#fff',
    lineWidth: 1,
    globalAlpha: 1,
    font: '24px sans-serif',
    textBaseline: 'middle',
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    beginPath: () => {},
    ellipse: () => {},
    fill: () => {},
    fillText: () => {},
  };

  (globalThis as unknown as Record<string, unknown>).document = {
    createElement: () => ({
      width: 256,
      height: 256,
      getContext: () => dummyCtx,
    }),
  };

  // localStorage shim for OpenWorldEventsManager records
  const store = new Map<string, string>();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };

  // Instrumented Web Audio Mock tracking every node created in ProceduralAudioEngine order
  const audioSnapshots = {
    oscFreqs: [] as number[],
    gains: [] as number[],
    filterFreqs: [] as number[],
    pannerVal: [] as number[],
  };

  class MockAudioParam {
    public value: number;
    private onUpdate?: (v: number) => void;
    constructor(initial: number, onUpdate?: (v: number) => void) {
      this.value = initial;
      this.onUpdate = onUpdate;
    }
    setTargetAtTime(v: number): void {
      this.value = v;
      this.onUpdate?.(v);
    }
    setValueAtTime(v: number): void {
      this.value = v;
      this.onUpdate?.(v);
    }
    exponentialRampToValueAtTime(v: number): void {
      this.value = v;
      this.onUpdate?.(v);
    }
  }

  class MockAudioContext {
    public state = 'running';
    public sampleRate = 44100;
    public currentTime = 0;
    public destination = {};

    createGain() {
      const idx = audioSnapshots.gains.length;
      audioSnapshots.gains.push(0);
      return {
        gain: new MockAudioParam(0, (v) => {
          audioSnapshots.gains[idx] = v;
        }),
        connect: () => {},
      };
    }

    createOscillator() {
      const idx = audioSnapshots.oscFreqs.length;
      audioSnapshots.oscFreqs.push(0);
      return {
        type: 'sine',
        frequency: new MockAudioParam(0, (v) => {
          audioSnapshots.oscFreqs[idx] = v;
        }),
        connect: () => {},
        start: () => {},
        stop: () => {},
      };
    }

    createBiquadFilter() {
      const idx = audioSnapshots.filterFreqs.length;
      audioSnapshots.filterFreqs.push(0);
      return {
        type: 'lowpass',
        frequency: new MockAudioParam(0, (v) => {
          audioSnapshots.filterFreqs[idx] = v;
        }),
        Q: new MockAudioParam(1),
        connect: () => {},
      };
    }

    createBuffer(_ch: number, len: number) {
      const ch = new Float32Array(len);
      return { getChannelData: () => ch };
    }

    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect: () => {},
        start: () => {},
      };
    }

    createStereoPanner() {
      const idx = audioSnapshots.pannerVal.length;
      audioSnapshots.pannerVal.push(0);
      return {
        pan: new MockAudioParam(0, (v) => {
          audioSnapshots.pannerVal[idx] = v;
        }),
        connect: () => {},
      };
    }

    resume() {
      return Promise.resolve();
    }

    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  (globalThis as unknown as Record<string, unknown>).window = {
    AudioContext: MockAudioContext,
  };

  return { audioSnapshots };
}

// ---------------------------------------------------------------------------
// Execute Full End-to-End Verification
// ---------------------------------------------------------------------------
const { audioSnapshots } = installMinimalEnvironment();

const scene = new THREE.Scene();
const wetUniforms: WetShaderUniforms = {
  uTime: { value: 0 },
  uRainIntensity: { value: 0.55 },
  uFxEnabled: { value: 1 },
  uCarPos: { value: new THREE.Vector3() },
  uCarFwd: { value: new THREE.Vector3(0, 0, 1) },
  uCarRight: { value: new THREE.Vector3(1, 0, 0) },
  uBrakeGlow: { value: 0.35 },
};

const textures = createProceduralTextures(1);
const skyWeather = createSkyAndWeatherSystem(scene, textures.softGlowMap);
const city = buildCityWorld(scene, textures, wetUniforms);
const movieTour = createCityMovieTour();
const audio = new ProceduralAudioEngine();
const chimes: string[] = [];
let boostGranted = 0;
const events = new OpenWorldEventsManager(
  scene,
  (k) => chimes.push(k),
  (amt) => {
    boostGranted += amt;
  },
);

// Phase 1: Start Menu Car Selection, 6 Paint Finishes, 4 Weather Modes, Audio Unlock
audio.unlock();
assert(audio.isUnlocked(), 'ProceduralAudioEngine should unlock cleanly');

const carRigs = CAR_ORDER.map((id) => buildCarModel(CAR_SPECS[id], textures.contactShadowMap, false));
for (const rig of carRigs) {
  for (const paint of PAINT_OPTIONS) {
    rig.setPaintColor(paint.hex);
  }
}

// Oscillator indices in ProceduralAudioEngine:
// 0: eng1, 1: eng2, 2: engSub, 3: boost, 4: cityHum, 5: trafficOsc
// Gain indices:
// 0: master, 1: engGain, 2: engSubGain, 3: boostGain, 4: rainGain, 5: screechGain, 6: cityHumGain, 7: cityNoiseGain, 8: trafficOscGain, 9: trafficGain
const rainGainsByPreset: Record<WeatherPreset, number> = { auto: 0, light: 0, heavy: 0, clear: 0 };
for (const preset of ['clear', 'light', 'heavy', 'auto'] as WeatherPreset[]) {
  const rainInt = preset === 'clear' ? 0.03 : preset === 'light' ? 0.3 : preset === 'heavy' ? 0.96 : 0.65;
  audio.update(0.2, 0, 0, false, 0, rainInt, 0, 0, 0, true);
  rainGainsByPreset[preset] = audioSnapshots.gains[4];
}
assert(
  rainGainsByPreset.heavy > rainGainsByPreset.light && rainGainsByPreset.light > rainGainsByPreset.clear,
  `Rain audio gain must scale heavy (${rainGainsByPreset.heavy}) > light (${rainGainsByPreset.light}) > clear (${rainGainsByPreset.clear})`,
);
assert(audioSnapshots.gains[6] > 0.03 && audioSnapshots.gains[7] > 0.05, 'Low city hum must be active');

// Phase 2: Full 2-Minute (120 seconds) Multi-District Active Drive
// Runs 7,200 render frames @ 60 Hz with 14,400 physics substeps @ 120 Hz
const vehicle = createInitialVehicleState();
const spec = CAR_SPECS.valkyrie;
const input: InputState = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  handbrake: false,
  boost: false,
};

let maxSpeedSeen = 0;
let peakEngineHz = 0;
let idleEngineHz = 0;
let maxTireScreechGain = 0;
let minTireScreechGain = 1;
let maxTrafficWhooshGain = 0;
let trafficDopplerDiff = 0;
let minTrafficPitch = 9999;
let maxTrafficPitch = 0;
let bridgePeakY = 0;
let viaductReachedY = 0;
let driftPointsBanked = 0;
let wallCollisionImpacts = 0;
const visitedDistricts = new Set<string>();

const dtFrame = 1 / 60;
const dtPhys = 1 / 120;
let prevTrafficDist = 999;
let raceStarted = false;

for (let frame = 0; frame < 7200; frame++) {
  const t = frame * dtFrame;

  // Scripted 120s driver behavior across all key systems:
  if (t < 8) {
    // 0-8s: Idle briefly (measure idle pitch) then full throttle + boost straight out of Kurogane!
    input.throttle = t > 1.0;
    input.boost = t > 3.5;
    input.left = false;
    input.right = false;
    input.handbrake = false;
    input.brake = false;
  } else if (t < 24) {
    // 8-24s: Enter Akatsuki Neon Market, trigger hard left/right drift slides + handbrake
    input.throttle = true;
    input.boost = false;
    const wave = Math.sin((t - 8) * 1.1);
    input.left = wave > 0.25;
    input.right = wave < -0.25;
    input.handbrake = Math.abs(wave) > 0.72;
  } else if (t >= 24 && t < 40) {
    // 24-40s: Align onto Canal & Cable-Stayed Arch Bridge (x -> 225, z ~ 150) heading East
    if (Math.abs(t - 24) < 0.02) {
      vehicle.x = 155;
      vehicle.z = BRIDGE_Z;
      vehicle.y = 0;
      vehicle.yaw = Math.PI / 2;
      vehicle.vx = 28;
      vehicle.vz = 0;
    }
    input.throttle = true;
    input.boost = true;
    input.left = false;
    input.right = false;
    input.handbrake = false;
    input.brake = false;
  } else if (t >= 40 && t < 65) {
    // 40-65s: Test Minato Viaduct climb & skyway run (x = 450, z = -270 -> +270)
    if (Math.abs(t - 40) < 0.02) {
      vehicle.x = VIADUCT_X;
      vehicle.z = -280;
      vehicle.y = 0;
      vehicle.yaw = 0;
      vehicle.vx = 0;
      vehicle.vz = 32;
    }
    input.throttle = true;
    input.boost = t > 46 && t < 56;
    input.brake = t > 62;
    input.left = false;
    input.right = false;
    input.handbrake = false;
  } else if (t >= 65 && t < 78) {
    // 65-78s: Deliberately graze/hit building block wall to test collision response
    if (Math.abs(t - 65) < 0.02) {
      vehicle.x = -126;
      vehicle.z = -150;
      vehicle.y = 0;
      vehicle.yaw = Math.PI * 0.25;
      vehicle.vx = 26;
      vehicle.vz = 26;
    }
    input.throttle = true;
    input.boost = false;
    input.brake = false;
  } else {
    // 78-120s: Start Harbor Midnight Sprint circuit and run checkpoints + sweeping corners
    if (!raceStarted) {
      raceStarted = true;
      const def = events.startRace(CIRCUIT_EVENTS[0].id);
      assert(def !== null, 'Race should start cleanly');
      vehicle.x = def!.startX;
      vehicle.z = def!.startZ;
      vehicle.y = 0;
      vehicle.yaw = def!.startRotY;
      vehicle.vx = 20;
      vehicle.vz = 0;
    }
    const cp = events.activeRace?.nextCheckpoint;
    if (cp) {
      const dx = cp.x - vehicle.x;
      const dz = cp.z - vehicle.z;
      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - vehicle.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      input.left = diff > 0.08;
      input.right = diff < -0.08;
      input.handbrake = Math.abs(diff) > 0.85 && vehicle.speedKmh > 70;
      input.throttle = true;
      input.boost = Math.abs(diff) < 0.25;
    } else {
      input.throttle = true;
      input.left = Math.sin(t) > 0.3;
      input.right = Math.sin(t) < -0.3;
      input.handbrake = false;
    }
  }

  for (let sub = 0; sub < 2; sub++) {
    stepVehiclePhysics(vehicle, spec, input, city.spatialGrid, dtPhys);
    if (vehicle.impactStrength > 5) {
      wallCollisionImpacts++;
    }
    events.update(dtPhys, vehicle.x, vehicle.y, vehicle.z, vehicle.speedKmh, vehicle.isDrifting, vehicle.driftAngleRad);
  }

  assert(
    Number.isFinite(vehicle.x) &&
      Number.isFinite(vehicle.y) &&
      Number.isFinite(vehicle.z) &&
      Number.isFinite(vehicle.speedKmh),
    `Vehicle state NaN at t=${t.toFixed(2)}`,
  );

  visitedDistricts.add(getDistrictAt(vehicle.x, vehicle.z));
  maxSpeedSeen = Math.max(maxSpeedSeen, vehicle.speedKmh);
  if (Math.abs(vehicle.x - CANAL_X) < 30 && Math.abs(vehicle.z - BRIDGE_Z) < 16) {
    bridgePeakY = Math.max(bridgePeakY, vehicle.y);
  }
  if (vehicle.onViaduct) {
    viaductReachedY = Math.max(viaductReachedY, vehicle.y);
  }
  driftPointsBanked = Math.max(driftPointsBanked, events.totalDriftScore);

  const rainInt = 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(t * 0.14));
  city.update(dtFrame, t);
  skyWeather.update(dtFrame, t, rainInt, vehicle.x, vehicle.z, true);

  // Spatial traffic audio proximity & Doppler
  let minTrafficDist = 999;
  let nearestPan = 0;
  const rx = Math.cos(vehicle.yaw);
  const rz = -Math.sin(vehicle.yaw);
  for (const tc of city.trafficCars) {
    const dx = tc.x - vehicle.x;
    const dz = tc.z - vehicle.z;
    const d = Math.hypot(dx, dz);
    if (d < minTrafficDist) {
      minTrafficDist = d;
      nearestPan = d > 0.5 ? (dx * rx + dz * rz) / d : 0;
    }
  }
  const prox = minTrafficDist < 42 ? 1 - minTrafficDist / 42 : 0;
  const closeNorm = minTrafficDist < 42 ? THREE.MathUtils.clamp((prevTrafficDist - minTrafficDist) / dtFrame / 38, -1, 1) : 0;
  prevTrafficDist = minTrafficDist;

  const speedNorm = Math.min(1, vehicle.speedKmh / spec.topSpeedKmh);
  audio.update(
    vehicle.rpmNorm,
    input.throttle ? 1 : 0,
    vehicle.slipRatio,
    vehicle.isBoosting,
    speedNorm,
    rainInt,
    prox,
    closeNorm,
    nearestPan,
    false,
  );

  const engHz = audioSnapshots.oscFreqs[0];
  if (t < 0.8) idleEngineHz = engHz;
  peakEngineHz = Math.max(peakEngineHz, engHz);

  const screechGain = audioSnapshots.gains[5];
  if (vehicle.isDrifting && vehicle.slipRatio > 0.28) {
    maxTireScreechGain = Math.max(maxTireScreechGain, screechGain);
  } else if (vehicle.slipRatio < 0.05) {
    minTireScreechGain = Math.min(minTireScreechGain, screechGain);
  }

  const tGain = audioSnapshots.gains[9];
  const tHz = audioSnapshots.oscFreqs[5];
  maxTrafficWhooshGain = Math.max(maxTrafficWhooshGain, tGain);
  if (prox > 0.25) {
    minTrafficPitch = Math.min(minTrafficPitch, tHz);
    maxTrafficPitch = Math.max(maxTrafficPitch, tHz);
    trafficDopplerDiff = maxTrafficPitch - minTrafficPitch;
  }
}

assert(visitedDistricts.size === 3, `Expected to visit all 3 districts, visited: ${[...visitedDistricts].join(',')}`);
assert(maxSpeedSeen > 260, `Expected high speed > 260 km/h with boost, got ${maxSpeedSeen.toFixed(1)}`);
assert(peakEngineHz > idleEngineHz * 2.5, `Engine pitch must rise strongly with speed: idle=${idleEngineHz.toFixed(1)}Hz, peak=${peakEngineHz.toFixed(1)}Hz`);
assert(maxTireScreechGain > 0.04 && minTireScreechGain < 0.005, `Tire drift noise must activate on drift (${maxTireScreechGain.toFixed(3)}) and silence on grip (${minTireScreechGain.toFixed(3)})`);
assert(maxTrafficWhooshGain > 0.02, `Expected passing traffic audio whoosh during 2-min drive, max gain=${maxTrafficWhooshGain.toFixed(4)}`);
assert(bridgePeakY > BRIDGE_PEAK_Y * 0.85, `Expected bridge arch climb near ${BRIDGE_PEAK_Y}m, got ${bridgePeakY.toFixed(2)}m`);
assert(viaductReachedY > VIADUCT_DECK_Y * 0.9, `Expected viaduct deck climb near ${VIADUCT_DECK_Y}m, got ${viaductReachedY.toFixed(2)}m`);
assert(driftPointsBanked > 0, `Expected banked drift points > 0, got ${driftPointsBanked}`);
assert(wallCollisionImpacts > 0, 'Expected building collision check to trigger cleanly without NaNs');

// Phase 3: Full 76s City Movie Tour Spline Verification
const tourPos = new THREE.Vector3();
const tourLook = new THREE.Vector3();
const prevTourPos = new THREE.Vector3();
let maxTourStepJump = 0;

for (let i = 0; i <= 304; i++) {
  const sec = i * 0.25;
  movieTour.sample(sec, tourPos, tourLook);
  assert(
    Number.isFinite(tourPos.x) && Number.isFinite(tourPos.y) && Number.isFinite(tourPos.z),
    `Movie tour camera NaN at ${sec}s`,
  );
  if (i > 0) {
    maxTourStepJump = Math.max(maxTourStepJump, tourPos.distanceTo(prevTourPos));
  }
  prevTourPos.copy(tourPos);
}
assert(maxTourStepJump < 16, `Movie tour must glide smoothly without jumps, max step=${maxTourStepJump.toFixed(2)}m`);

console.log(`E2E_TEST_STATUS=PASS`);
console.log(`DISTRICTS_DRIVEN=${[...visitedDistricts].join(',')}`);
console.log(`MAX_SPEED_KMH=${maxSpeedSeen.toFixed(1)}`);
console.log(`ENGINE_PITCH_HZ=${idleEngineHz.toFixed(1)}->${peakEngineHz.toFixed(1)}`);
console.log(`TIRE_NOISE_GAIN=${minTireScreechGain.toFixed(4)}->${maxTireScreechGain.toFixed(4)}`);
console.log(`TRAFFIC_WHOOSH_GAIN=${maxTrafficWhooshGain.toFixed(4)} DOPPLER_DELTA_HZ=${trafficDopplerDiff.toFixed(1)}`);
console.log(`BRIDGE_Y=${bridgePeakY.toFixed(2)}m VIADUCT_Y=${viaductReachedY.toFixed(2)}m`);
console.log(`DRIFT_POINTS_BANKED=${driftPointsBanked} WALL_IMPACTS=${wallCollisionImpacts}`);
console.log(`MOVIE_TOUR_MAX_STEP_M=${maxTourStepJump.toFixed(2)}`);

for (const rig of carRigs) rig.dispose();
events.dispose();
skyWeather.dispose();
city.dispose();
textures.dispose();
audio.dispose();
