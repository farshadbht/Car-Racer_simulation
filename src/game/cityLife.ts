import * as THREE from 'three';

export interface TrafficCar {
  x: number;
  z: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  laneCoord: number;
  speed: number;
  colorHex: number;
}

interface Pedestrian {
  x: number;
  z: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  minBound: number;
  maxBound: number;
  speed: number;
  phase: number;
}

const ROAD_CANDIDATES = [-600, -450, -300, -150, 0, 150, 300, 600];
const TRAFFIC_COLORS = [0x94a3b8, 0x334155, 0x1e3a8a, 0x991b1b, 0x0f766e, 0xd97706, 0x475569];
const PED_COLORS = [0x38bdf8, 0xf43f5e, 0xfbbf24, 0xe2e8f0, 0xa855f7, 0x34d399];

const _dummy = new THREE.Object3D();

export class CityLifeSystem {
  public trafficCars: TrafficCar[] = [];
  private pedestrians: Pedestrian[] = [];

  private carBodyInst: THREE.InstancedMesh;
  private carCabinInst: THREE.InstancedMesh;
  private carHeadInst: THREE.InstancedMesh;
  private carTailInst: THREE.InstancedMesh;

  private pedBodyInst: THREE.InstancedMesh;
  private pedHeadInst: THREE.InstancedMesh;

  private disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    // 1. Spawn 24 Lane-Following Traffic Cars on Main Boulevards
    for (let i = 0; i < 24; i++) {
      const axis: 'x' | 'z' = i % 2 === 0 ? 'z' : 'x';
      const dir: 1 | -1 = i % 4 < 2 ? 1 : -1;
      const roadLine = ROAD_CANDIDATES[i % ROAD_CANDIDATES.length];
      // Right-hand lane offset: moving +Z -> +5.5 on X; moving -Z -> -5.5 on X
      const laneOffset = dir * 5.5;
      const progress = -680 + ((i * 197) % 1360);

      this.trafficCars.push({
        axis,
        dir,
        laneCoord: roadLine + laneOffset,
        x: axis === 'z' ? roadLine + laneOffset : progress,
        z: axis === 'x' ? roadLine + laneOffset : progress,
        speed: 13 + (i % 5) * 2.2,
        colorHex: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
      });
    }

    const carCount = this.trafficCars.length;
    const bodyGeo = new THREE.BoxGeometry(1.85, 0.72, 4.15);
    const cabinGeo = new THREE.BoxGeometry(1.52, 0.5, 2.05);
    const lightGeo = new THREE.BoxGeometry(1.48, 0.14, 0.12);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.68,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x090e1a,
      roughness: 0.12,
      metalness: 0.4,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.65,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xff1a38,
      emissive: 0xff1133,
      emissiveIntensity: 1.75,
    });

    this.carBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, carCount);
    this.carCabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, carCount);
    this.carHeadInst = new THREE.InstancedMesh(lightGeo, headMat, carCount);
    this.carTailInst = new THREE.InstancedMesh(lightGeo, tailMat, carCount);

    this.carBodyInst.frustumCulled = false;
    this.carCabinInst.frustumCulled = false;
    this.carHeadInst.frustumCulled = false;
    this.carTailInst.frustumCulled = false;

    const col = new THREE.Color();
    this.trafficCars.forEach((c, idx) => {
      this.carBodyInst.setColorAt(idx, col.setHex(c.colorHex));
    });
    if (this.carBodyInst.instanceColor) this.carBodyInst.instanceColor.needsUpdate = true;

    scene.add(this.carBodyInst, this.carCabinInst, this.carHeadInst, this.carTailInst);
    this.disposables.push(bodyGeo, cabinGeo, lightGeo, bodyMat, cabinMat, headMat, tailMat);

    // 2. Spawn 140 Pedestrians Walking Along Block Sidewalks
    const sidewalkBlocks = [-375, -225, -75, 75, 375, 525];
    const pedCount = 140;
    const pedBodyGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.28, 8);
    const pedHeadGeo = new THREE.SphereGeometry(0.17, 8, 8);
    const pedBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.1,
    });
    const pedHeadMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.5,
    });

    this.pedBodyInst = new THREE.InstancedMesh(pedBodyGeo, pedBodyMat, pedCount);
    this.pedHeadInst = new THREE.InstancedMesh(pedHeadGeo, pedHeadMat, pedCount);
    this.pedBodyInst.frustumCulled = false;
    this.pedHeadInst.frustumCulled = false;

    for (let i = 0; i < pedCount; i++) {
      const bx = sidewalkBlocks[i % sidewalkBlocks.length];
      const bz = sidewalkBlocks[Math.floor(i / sidewalkBlocks.length) % sidewalkBlocks.length];
      const axis: 'x' | 'z' = i % 2 === 0 ? 'x' : 'z';
      const side = i % 4 < 2 ? 57 : -57;
      const posAlong = -48 + ((i * 23) % 96);

      this.pedestrians.push({
        x: axis === 'x' ? bx + posAlong : bx + side,
        z: axis === 'z' ? bz + posAlong : bz + side,
        axis,
        dir: i % 3 === 0 ? 1 : -1,
        minBound: (axis === 'x' ? bx : bz) - 54,
        maxBound: (axis === 'x' ? bx : bz) + 54,
        speed: 1.35 + (i % 4) * 0.25,
        phase: i * 0.7,
      });

      this.pedBodyInst.setColorAt(i, col.setHex(PED_COLORS[i % PED_COLORS.length]));
    }
    if (this.pedBodyInst.instanceColor) this.pedBodyInst.instanceColor.needsUpdate = true;

    scene.add(this.pedBodyInst, this.pedHeadInst);
    this.disposables.push(pedBodyGeo, pedHeadGeo, pedBodyMat, pedHeadMat);

    // Sync initial matrices immediately
    this.update(0, 0);
  }

  public update(dt: number, elapsed: number): void {
    // 1. Update Lane-Following Traffic Cars
    for (let i = 0; i < this.trafficCars.length; i++) {
      const car = this.trafficCars[i];
      if (dt > 0) {
        if (car.axis === 'z') {
          car.z += car.dir * car.speed * dt;
          if (car.z > 740) car.z = -740;
          if (car.z < -740) car.z = 740;
        } else {
          car.x += car.dir * car.speed * dt;
          if (car.x > 740) car.x = -740;
          if (car.x < -740) car.x = 740;
        }
      }

      // Compute road height (bridge arch at x=225, z=150 if applicable)
      let y = 0;
      if (Math.abs(car.z - 150) <= 13 && Math.abs(car.x - 225) <= 40) {
        const t = (car.x - 225) / 40;
        y = 2.6 * Math.cos(t * Math.PI * 0.5);
      }

      const yaw =
        car.axis === 'z'
          ? car.dir > 0
            ? 0
            : Math.PI
          : car.dir > 0
            ? Math.PI * 0.5
            : -Math.PI * 0.5;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);

      _dummy.position.set(car.x, y + 0.52, car.z);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.carBodyInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(car.x - fwdX * 0.18, y + 1.08, car.z - fwdZ * 0.18);
      _dummy.updateMatrix();
      this.carCabinInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(car.x + fwdX * 2.08, y + 0.54, car.z + fwdZ * 2.08);
      _dummy.updateMatrix();
      this.carHeadInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(car.x - fwdX * 2.08, y + 0.58, car.z - fwdZ * 2.08);
      _dummy.updateMatrix();
      this.carTailInst.setMatrixAt(i, _dummy.matrix);
    }

    this.carBodyInst.instanceMatrix.needsUpdate = true;
    this.carCabinInst.instanceMatrix.needsUpdate = true;
    this.carHeadInst.instanceMatrix.needsUpdate = true;
    this.carTailInst.instanceMatrix.needsUpdate = true;

    // 2. Update Sidewalk Pedestrians
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (dt > 0) {
        if (p.axis === 'x') {
          p.x += p.dir * p.speed * dt;
          if (p.x > p.maxBound) {
            p.x = p.maxBound;
            p.dir = -1;
          } else if (p.x < p.minBound) {
            p.x = p.minBound;
            p.dir = 1;
          }
        } else {
          p.z += p.dir * p.speed * dt;
          if (p.z > p.maxBound) {
            p.z = p.maxBound;
            p.dir = -1;
          } else if (p.z < p.minBound) {
            p.z = p.minBound;
            p.dir = 1;
          }
        }
      }

      const bob = Math.abs(Math.sin(elapsed * 5.2 + p.phase)) * 0.08;
      _dummy.position.set(p.x, 0.24 + 0.64 + bob, p.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.pedBodyInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(p.x, 0.24 + 1.46 + bob, p.z);
      _dummy.updateMatrix();
      this.pedHeadInst.setMatrixAt(i, _dummy.matrix);
    }
    this.pedBodyInst.instanceMatrix.needsUpdate = true;
    this.pedHeadInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
