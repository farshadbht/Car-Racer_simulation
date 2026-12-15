import * as THREE from 'three';
import {
  ActiveRaceState,
  CircuitEventDef,
  DriftZoneDef,
  EventBanner,
  GameRecords,
  SpeedTrapDef,
} from './types';
import { VIADUCT_DECK_Y, VIADUCT_X } from './cityWorld';

export const DRIFT_ZONES: DriftZoneDef[] = [
  {
    id: 'akatsuki_sweeper',
    name: 'Akatsuki Alley Sweeper',
    district: 'akatsuki',
    x: 0,
    z: 150,
    radius: 62,
    targetScore: 1800,
  },
  {
    id: 'kurogane_plaza',
    name: 'Spire Apex Hairpin',
    district: 'kurogane',
    x: -300,
    z: -150,
    radius: 60,
    targetScore: 2200,
  },
  {
    id: 'minato_pier_loop',
    name: 'Minato Container Slide',
    district: 'minato',
    x: 600,
    z: 300,
    radius: 65,
    targetScore: 2500,
  },
];

export const SPEED_TRAPS: SpeedTrapDef[] = [
  {
    id: 'spire_overdrive',
    name: 'Spire Overdrive Gate',
    district: 'kurogane',
    x: 110,
    z: 150,
    rotationY: Math.PI / 2,
    width: 24,
    targetKmh: 185,
  },
  {
    id: 'kurogane_straight',
    name: 'Kurogane Velocity Strip',
    district: 'kurogane',
    x: -150,
    z: -300,
    rotationY: 0,
    width: 24,
    targetKmh: 225,
  },
  {
    id: 'viaduct_crest',
    name: 'Viaduct Skyway Trap',
    district: 'minato',
    x: VIADUCT_X,
    z: 0,
    rotationY: 0,
    width: 22,
    targetKmh: 215,
  },
];

export const CIRCUIT_EVENTS: CircuitEventDef[] = [
  {
    id: 'neon_harbor_sprint',
    name: 'Harbor Midnight Sprint',
    type: 'sprint',
    district: 'minato',
    startX: 280,
    startZ: 150,
    startRotY: Math.PI / 2,
    laps: 1,
    parTimeSec: 52,
    checkpoints: [
      { x: 450, y: 0, z: 150 },
      { x: 600, y: 0, z: 150 },
      { x: 600, y: 0, z: -150 },
      { x: 450, y: 0, z: -300 },
      { x: 450, y: VIADUCT_DECK_Y, z: 0 },
      { x: 450, y: 0, z: 300 },
      { x: 150, y: 0, z: 300 },
      { x: 0, y: 0, z: 150 },
    ],
  },
  {
    id: 'three_district_circuit',
    name: 'Three-District Grand Loop',
    type: 'circuit',
    district: 'kurogane',
    startX: 0,
    startZ: -150,
    startRotY: 0,
    laps: 2,
    parTimeSec: 88,
    checkpoints: [
      { x: 0, y: 0, z: -450 },
      { x: -300, y: 0, z: -450 },
      { x: -300, y: 0, z: 150 },
      { x: 0, y: 0, z: 300 },
      { x: 300, y: 0, z: 300 },
      { x: 300, y: 0, z: -150 },
      { x: 0, y: 0, z: -150 },
    ],
  },
  {
    id: 'akatsuki_drift_cup',
    name: 'Akatsuki Arcade Circuit',
    type: 'circuit',
    district: 'akatsuki',
    startX: -150,
    startZ: 300,
    startRotY: Math.PI / 2,
    laps: 2,
    parTimeSec: 68,
    checkpoints: [
      { x: 150, y: 0, z: 300 },
      { x: 150, y: 0, z: 450 },
      { x: -150, y: 0, z: 450 },
      { x: -300, y: 0, z: 300 },
      { x: -150, y: 0, z: 150 },
      { x: -150, y: 0, z: 300 },
    ],
  },
];

const STORAGE_KEY = 'neon_downpour_records_v1';

export function loadRecords(): GameRecords {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GameRecords>;
      return {
        bestSpeeds: parsed.bestSpeeds ?? {},
        bestDrifts: parsed.bestDrifts ?? {},
        bestRaces: parsed.bestRaces ?? {},
      };
    }
  } catch {
    // ignore storage failures
  }
  return { bestSpeeds: {}, bestDrifts: {}, bestRaces: {} };
}

export function saveRecords(records: GameRecords): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage failures
  }
}

export class OpenWorldEventsManager {
  private group = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
  private checkpointBeacon: THREE.Group;
  private checkpointRing: THREE.Mesh;
  private trapCooldowns = new Map<string, number>();

  public activeRace: ActiveRaceState | null = null;
  public activeDriftZone: DriftZoneDef | null = null;
  public currentZoneDriftPoints = 0;
  public liveDriftScore = 0;
  public liveDriftMultiplier = 1;
  public totalDriftScore = 0;
  public bestDriftChain = 0;
  private driftGraceTimer = 0;
  public nearbyEvent: { id: string; name: string; kind: 'race'; distance: number } | null = null;
  public banner: EventBanner | null = null;
  public records: GameRecords;

  private onChime: (kind: 'checkpoint' | 'trap' | 'finish') => void;
  private onGrantBoost: (amount: number) => void;

  constructor(
    scene: THREE.Scene,
    onChime: (kind: 'checkpoint' | 'trap' | 'finish') => void,
    onGrantBoost: (amount: number) => void,
  ) {
    this.onChime = onChime;
    this.onGrantBoost = onGrantBoost;
    this.records = loadRecords();

    // 1. Drift Zone Floor Rings
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xec4899,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(ringMat);

    for (const dz of DRIFT_ZONES) {
      const ringGeo = new THREE.RingGeometry(dz.radius - 1.4, dz.radius, 48);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(dz.x, 0.04, dz.z);
      this.group.add(ring);
      this.disposables.push(ringGeo);
    }

    // 2. Speed Trap Laser Arches
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.55,
      roughness: 0.22,
    });
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposables.push(archMat, laserMat);

    for (const st of SPEED_TRAPS) {
      const arch = new THREE.Group();
      const baseY = st.id === 'viaduct_crest' ? VIADUCT_DECK_Y : 0;
      arch.position.set(st.x, baseY, st.z);
      arch.rotation.y = st.rotationY;

      const pillarGeo = new THREE.BoxGeometry(0.9, 8.5, 0.9);
      const topGeo = new THREE.BoxGeometry(st.width, 0.9, 1.1);
      const planeGeo = new THREE.PlaneGeometry(st.width - 1, 7.6);
      this.disposables.push(pillarGeo, topGeo, planeGeo);

      const pL = new THREE.Mesh(pillarGeo, archMat);
      pL.position.set(-st.width * 0.5, 4.25, 0);
      const pR = new THREE.Mesh(pillarGeo, archMat);
      pR.position.set(st.width * 0.5, 4.25, 0);
      const top = new THREE.Mesh(topGeo, archMat);
      top.position.set(0, 8.5, 0);
      const gate = new THREE.Mesh(planeGeo, laserMat);
      gate.position.set(0, 4.0, 0);

      arch.add(pL, pR, top, gate);
      this.group.add(arch);
    }

    // 3. Circuit Start Gates
    const gateMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.5,
    });
    this.disposables.push(gateMat);

    for (const ev of CIRCUIT_EVENTS) {
      const g = new THREE.Group();
      g.position.set(ev.startX, 0.05, ev.startZ);
      g.rotation.y = ev.startRotY;

      const cylGeo = new THREE.CylinderGeometry(0.45, 0.55, 11, 12);
      const barGeo = new THREE.BoxGeometry(20, 0.85, 0.85);
      this.disposables.push(cylGeo, barGeo);

      const cL = new THREE.Mesh(cylGeo, gateMat);
      cL.position.set(-10, 5.5, 0);
      const cR = new THREE.Mesh(cylGeo, gateMat);
      cR.position.set(10, 5.5, 0);
      const cross = new THREE.Mesh(barGeo, gateMat);
      cross.position.set(0, 10.6, 0);

      g.add(cL, cR, cross);
      this.group.add(g);
    }

    // 4. Active Race Checkpoint Beacon
    this.checkpointBeacon = new THREE.Group();
    const cpCylGeo = new THREE.CylinderGeometry(7.2, 7.2, 32, 24, 1, true);
    const cpCylMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cpRingGeo = new THREE.RingGeometry(6.6, 7.6, 32);
    cpRingGeo.rotateX(-Math.PI / 2);
    const cpRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.disposables.push(cpCylGeo, cpCylMat, cpRingGeo, cpRingMat);

    const cpColumn = new THREE.Mesh(cpCylGeo, cpCylMat);
    cpColumn.position.y = 16;
    this.checkpointRing = new THREE.Mesh(cpRingGeo, cpRingMat);
    this.checkpointRing.position.y = 0.08;
    this.checkpointBeacon.add(cpColumn, this.checkpointRing);
    this.checkpointBeacon.visible = false;
    this.group.add(this.checkpointBeacon);

    scene.add(this.group);
  }

  public startRace(eventId: string): CircuitEventDef | null {
    const def = CIRCUIT_EVENTS.find((e) => e.id === eventId);
    if (!def) return null;

    this.activeRace = {
      eventId: def.id,
      name: def.name,
      type: def.type,
      checkpointIndex: 0,
      totalCheckpoints: def.checkpoints.length,
      lap: 1,
      totalLaps: def.laps,
      elapsedSec: 0,
      nextCheckpoint: def.checkpoints[0],
    };

    const cp = def.checkpoints[0];
    this.checkpointBeacon.position.set(cp.x, cp.y, cp.z);
    this.checkpointBeacon.visible = true;
    this.setBanner(def.name, `${def.type === 'circuit' ? `${def.laps} Laps` : 'Point-to-Point Sprint'} · Hit the cyan beacons`, 'amber', 4);
    this.onChime('checkpoint');
    return def;
  }

  public cancelRace(): void {
    this.activeRace = null;
    this.checkpointBeacon.visible = false;
  }

  private setBanner(
    title: string,
    detail: string,
    accent: EventBanner['accent'],
    durationSec: number,
  ): void {
    this.banner = {
      title,
      detail,
      accent,
      expiresAt: performance.now() + durationSec * 1000,
    };
  }

  public update(
    dt: number,
    px: number,
    py: number,
    pz: number,
    speedKmh: number,
    isDrifting: boolean,
    driftAngleRad: number,
  ): void {
    const now = performance.now();
    if (this.banner && now > this.banner.expiresAt) {
      this.banner = null;
    }

    // Pulse checkpoint beacon
    if (this.checkpointBeacon.visible) {
      const s = 1 + Math.sin(now * 0.008) * 0.07;
      this.checkpointRing.scale.set(s, s, 1);
    }

    // 1. Active Race Update
    if (this.activeRace) {
      this.activeRace.elapsedSec += dt;
      const cp = this.activeRace.nextCheckpoint;
      const distSq = (px - cp.x) ** 2 + (pz - cp.z) ** 2;
      const heightDiff = Math.abs(py - cp.y);

      if (distSq < 14 * 14 && heightDiff < 5.5) {
        const def = CIRCUIT_EVENTS.find((e) => e.id === this.activeRace!.eventId)!;
        this.onGrantBoost(22);

        if (this.activeRace.checkpointIndex + 1 < def.checkpoints.length) {
          this.activeRace.checkpointIndex += 1;
          const next = def.checkpoints[this.activeRace.checkpointIndex];
          this.activeRace.nextCheckpoint = next;
          this.checkpointBeacon.position.set(next.x, next.y, next.z);
          this.onChime('checkpoint');
        } else if (this.activeRace.lap < def.laps) {
          this.activeRace.lap += 1;
          this.activeRace.checkpointIndex = 0;
          const next = def.checkpoints[0];
          this.activeRace.nextCheckpoint = next;
          this.checkpointBeacon.position.set(next.x, next.y, next.z);
          this.setBanner(`Lap ${this.activeRace.lap} / ${def.laps}`, def.name, 'cyan', 2.4);
          this.onChime('checkpoint');
        } else {
          // Race finished!
          const finishTime = this.activeRace.elapsedSec;
          const prevBest = this.records.bestRaces[def.id];
          const isBest = prevBest === undefined || finishTime < prevBest;
          if (isBest) {
            this.records.bestRaces[def.id] = finishTime;
            saveRecords(this.records);
          }
          this.setBanner(
            `${def.name} Complete`,
            `${finishTime.toFixed(2)}s${isBest ? ' · New Personal Best!' : ''}`,
            'emerald',
            5,
          );
          this.onChime('finish');
          this.cancelRace();
        }
      }
    }

    // 2. Speed Traps
    for (const st of SPEED_TRAPS) {
      const cd = this.trapCooldowns.get(st.id) ?? 0;
      if (now < cd) continue;
      const baseY = st.id === 'viaduct_crest' ? VIADUCT_DECK_Y : 0;
      if (Math.abs(py - baseY) > 4) continue;
      const d = Math.hypot(px - st.x, pz - st.z);
      if (d < 13 && speedKmh > 40) {
        this.trapCooldowns.set(st.id, now + 4500);
        const rounded = Math.round(speedKmh);
        const prev = this.records.bestSpeeds[st.id] ?? 0;
        const isNew = rounded > prev;
        if (isNew) {
          this.records.bestSpeeds[st.id] = rounded;
          saveRecords(this.records);
        }
        this.onGrantBoost(18);
        this.onChime('trap');
        this.setBanner(
          `${st.name}: ${rounded} km/h`,
          isNew ? `New Speed Record! (Target ${st.targetKmh} km/h)` : `Personal Best: ${prev} km/h`,
          rounded >= st.targetKmh ? 'cyan' : 'amber',
          3.5,
        );
      }
    }

    // 3. Free-Roam Live Drift Score & Drift Zones
    const absAngle = Math.abs(driftAngleRad);
    if (isDrifting && speedKmh > 28 && absAngle > 0.12) {
      this.driftGraceTimer = 1.25;
      this.liveDriftMultiplier = absAngle > 0.55 ? 4 : absAngle > 0.36 ? 3 : 2;
      const pts = dt * speedKmh * (0.95 + absAngle * 2.2) * (this.liveDriftMultiplier * 0.65);
      this.liveDriftScore += pts;
    } else if (this.liveDriftScore > 0) {
      this.driftGraceTimer -= dt;
      if (this.driftGraceTimer <= 0) {
        const bankedChain = Math.round(this.liveDriftScore);
        if (bankedChain >= 25) {
          this.totalDriftScore += bankedChain;
          if (bankedChain > this.bestDriftChain) this.bestDriftChain = bankedChain;
        }
        this.liveDriftScore = 0;
        this.liveDriftMultiplier = 1;
      }
    }

    let insideZone: DriftZoneDef | null = null;
    for (const dz of DRIFT_ZONES) {
      if (py < 3 && Math.hypot(px - dz.x, pz - dz.z) <= dz.radius) {
        insideZone = dz;
        break;
      }
    }

    if (insideZone) {
      if (this.activeDriftZone?.id !== insideZone.id) {
        this.activeDriftZone = insideZone;
        this.currentZoneDriftPoints = 0;
      }
      if (isDrifting && speedKmh > 30) {
        this.currentZoneDriftPoints += dt * speedKmh * (1.2 + absAngle * 2.4);
      }
    } else if (this.activeDriftZone) {
      const banked = Math.round(this.currentZoneDriftPoints);
      if (banked > 180) {
        const prev = this.records.bestDrifts[this.activeDriftZone.id] ?? 0;
        const isNew = banked > prev;
        if (isNew) {
          this.records.bestDrifts[this.activeDriftZone.id] = banked;
          saveRecords(this.records);
        }
        this.setBanner(
          `${this.activeDriftZone.name}: ${banked.toLocaleString()} pts`,
          isNew ? 'New Drift Zone Record!' : `Target ${this.activeDriftZone.targetScore.toLocaleString()} pts`,
          'magenta',
          3.5,
        );
        this.onChime('trap');
      }
      this.activeDriftZone = null;
      this.currentZoneDriftPoints = 0;
    }

    // 4. Nearby Race Start Prompt (when not already in a race)
    this.nearbyEvent = null;
    if (!this.activeRace) {
      for (const ev of CIRCUIT_EVENTS) {
        const dist = Math.hypot(px - ev.startX, pz - ev.startZ);
        if (dist < 22 && py < 3) {
          this.nearbyEvent = { id: ev.id, name: ev.name, kind: 'race', distance: dist };
          break;
        }
      }
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
