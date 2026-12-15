import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ProceduralTexturePack } from './proceduralTextures';
import { applyWetAsphaltShader, WetShaderUniforms } from './wetSurfaceShader';
import { CityLifeSystem, TrafficCar } from './cityLife';
import { AABBCollider, DistrictId } from './types';

export const WORLD_HALF = 900;
export const ROAD_LINES = [-750, -600, -450, -300, -150, 0, 150, 300, 450, 600, 750];
export const BLOCK_CENTERS = [-675, -525, -375, -225, -75, 75, 225, 375, 525, 675];
export const ROAD_WIDTH = 24;
export const HALF_ROAD = ROAD_WIDTH * 0.5;
export const CELL_SIZE = 60;

// Kurogane-Minato Canal & Landmark Cable-Stayed Arch Bridge
export const CANAL_X = 225;
export const CANAL_HALF_W = 17;
export const BRIDGE_Z = 150;
export const BRIDGE_HALF_LEN = 40;
export const BRIDGE_PEAK_Y = 2.6;

// Elevated Minato Viaduct constants along x = 450
export const VIADUCT_X = 450;
export const VIADUCT_HALF_W = 11.5;
export const VIADUCT_DECK_Y = 8.5;
export const VIADUCT_DECK_HALF_Z = 175;
export const VIADUCT_RAMP_END_Z = 275;

export function getDistrictAt(x: number, z: number): DistrictId {
  if (x >= 225) return 'minato';
  if (z >= 75) return 'akatsuki';
  return 'kurogane';
}

export function getDistrictLabel(d: DistrictId): string {
  switch (d) {
    case 'kurogane':
      return 'Kurogane Spire Core';
    case 'akatsuki':
      return 'Akatsuki Neon Market';
    case 'minato':
      return 'Minato Docks & Viaduct';
  }
}

/**
 * Deterministic ground, arch bridge, and viaduct height query shared by physics and world geometry.
 */
export function getGroundHeightAt(x: number, z: number, currentY = 0): { y: number; onViaduct: boolean } {
  // 1. Landmark Cable-Stayed Arch Bridge over the Canal at (x=225, z=150)
  if (Math.abs(z - BRIDGE_Z) <= HALF_ROAD && Math.abs(x - CANAL_X) <= BRIDGE_HALF_LEN) {
    const t = (x - CANAL_X) / BRIDGE_HALF_LEN;
    return { y: BRIDGE_PEAK_Y * Math.cos(t * Math.PI * 0.5), onViaduct: false };
  }

  // 2. Elevated Minato Viaduct along x = 450
  const dx = Math.abs(x - VIADUCT_X);
  if (dx <= VIADUCT_HALF_W) {
    const az = Math.abs(z);
    if (az <= VIADUCT_DECK_HALF_Z) {
      if (currentY >= 4.0) {
        return { y: VIADUCT_DECK_Y, onViaduct: true };
      }
      return { y: 0, onViaduct: false };
    }
    if (az <= VIADUCT_RAMP_END_Z) {
      const t = 1 - (az - VIADUCT_DECK_HALF_Z) / (VIADUCT_RAMP_END_Z - VIADUCT_DECK_HALF_Z);
      const rampY = VIADUCT_DECK_Y * t;
      if (currentY >= rampY - 2.6 || t < 0.28) {
        return { y: rampY, onViaduct: true };
      }
    }
  }
  return { y: 0, onViaduct: false };
}

export class SpatialHashGrid {
  private cells = new Map<string, AABBCollider[]>();

  public insert(box: AABBCollider): void {
    const minCx = Math.floor(box.minX / CELL_SIZE);
    const maxCx = Math.floor(box.maxX / CELL_SIZE);
    const minCz = Math.floor(box.minZ / CELL_SIZE);
    const maxCz = Math.floor(box.maxZ / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(box);
      }
    }
  }

  public query(x: number, z: number, radius: number, out: AABBCollider[]): void {
    out.length = 0;
    const minCx = Math.floor((x - radius) / CELL_SIZE);
    const maxCx = Math.floor((x + radius) / CELL_SIZE);
    const minCz = Math.floor((z - radius) / CELL_SIZE);
    const maxCz = Math.floor((z + radius) / CELL_SIZE);
    const seen = new Set<AABBCollider>();
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
          }
        }
      }
    }
  }
}

export interface CityWorldHandle {
  spatialGrid: SpatialHashGrid;
  trafficCars: TrafficCar[];
  buildingPieceCount: number;
  setFxEnabled: (enabled: boolean) => void;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const normalized = geos.map((g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (!nonIdx.attributes.uv) {
      const count = nonIdx.attributes.position.count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!nonIdx.attributes.normal) {
      nonIdx.computeVertexNormals();
    }
    return nonIdx;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return merged;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
  colorHex?: number;
}

export function buildCityWorld(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  wetUniforms: WetShaderUniforms,
): CityWorldHandle {
  const spatialGrid = new SpatialHashGrid();
  const disposables: Array<{ dispose: () => void }> = [];
  const rand = seededRand(90210);

  // 1. Base Wet Ground & Harbor Water
  const baseGroundGeo = new THREE.PlaneGeometry(1640, 1640);
  baseGroundGeo.rotateX(-Math.PI / 2);
  const wetGroundMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.14,
  });
  applyWetAsphaltShader(wetGroundMat, wetUniforms);
  const baseGround = new THREE.Mesh(baseGroundGeo, wetGroundMat);
  baseGround.position.set(-40, -0.02, 0);
  baseGround.receiveShadow = true;
  scene.add(baseGround);
  disposables.push(baseGroundGeo, wetGroundMat);

  // Harbor Ocean (East of x = 768)
  const oceanGeo = new THREE.PlaneGeometry(2400, 3200);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x040812,
    roughness: 0.22,
    metalness: 0.45,
    envMapIntensity: 0.35,
  });
  applyWetAsphaltShader(oceanMat, wetUniforms);
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(1968, -1.4, 0);
  scene.add(ocean);
  disposables.push(oceanGeo, oceanMat);

  // Kurogane-Minato Canal (x = 225, width = 34m, running North-South)
  const canalWaterGeo = new THREE.PlaneGeometry(CANAL_HALF_W * 2, 1540);
  canalWaterGeo.rotateX(-Math.PI / 2);
  const canalWaterMat = new THREE.MeshStandardMaterial({
    color: 0x051324,
    emissive: 0x03111e,
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.45,
    envMapIntensity: 0.4,
  });
  applyWetAsphaltShader(canalWaterMat, wetUniforms);
  const canalWater = new THREE.Mesh(canalWaterGeo, canalWaterMat);
  canalWater.position.set(CANAL_X, 0.02, 0);
  scene.add(canalWater);
  disposables.push(canalWaterGeo, canalWaterMat);

  // 2. Wide Main Roads + Side Streets + Crosswalks
  const roadStripMat = new THREE.MeshStandardMaterial({
    map: textures.roadStripeMap,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyWetAsphaltShader(roadStripMat, wetUniforms);
  const sideStreetMat = new THREE.MeshStandardMaterial({
    map: textures.sideStreetMap,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(roadStripMat, sideStreetMat);

  const roadGeos: THREE.BufferGeometry[] = [];
  const sideStreetGeos: THREE.BufferGeometry[] = [];
  const interGeos: THREE.BufferGeometry[] = [];
  const segLen = 150 - ROAD_WIDTH; // 126m

  for (const rx of ROAD_LINES) {
    for (const bz of BLOCK_CENTERS) {
      const g = new THREE.PlaneGeometry(ROAD_WIDTH, segLen);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 5);
      g.translate(rx, 0.008, bz);
      roadGeos.push(g);
    }
  }

  for (const rz of ROAD_LINES) {
    for (const bx of BLOCK_CENTERS) {
      // Skip flat ground road over the arched bridge span at (x=225, z=150)
      if (rz === BRIDGE_Z && bx === CANAL_X) continue;
      const g = new THREE.PlaneGeometry(ROAD_WIDTH, segLen);
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 5);
      g.translate(bx, 0.035, rz);
      roadGeos.push(g);
    }
  }

  for (const rx of ROAD_LINES) {
    for (const rz of ROAD_LINES) {
      const g = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH);
      g.rotateX(-Math.PI / 2);
      g.translate(rx, 0.006, rz);
      interGeos.push(g);
    }
  }

  // Side streets (10m wide) bisecting blocks in Kurogane & Akatsuki (avoid canal block x=225)
  const sideStreetLines = [-375, -225, -75, 75];
  for (const sx of sideStreetLines) {
    for (const bz of [-375, -225, -75, 75, 225, 375]) {
      const g = new THREE.PlaneGeometry(10, segLen);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 4);
      g.translate(sx, 0.032, bz);
      sideStreetGeos.push(g);
    }
  }
  for (const sz of [-375, -225, -75, 75, 225, 375]) {
    for (const bx of [-375, -225, -75, 75]) {
      const g = new THREE.PlaneGeometry(10, segLen);
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 4);
      g.translate(bx, 0.031, sz);
      sideStreetGeos.push(g);
    }
  }

  const mergedRoads = safeMerge(roadGeos);
  if (mergedRoads) {
    const m = new THREE.Mesh(mergedRoads, roadStripMat);
    m.receiveShadow = true;
    scene.add(m);
    disposables.push(mergedRoads);
  }
  const mergedSideStreets = safeMerge(sideStreetGeos);
  if (mergedSideStreets) {
    const m = new THREE.Mesh(mergedSideStreets, sideStreetMat);
    m.receiveShadow = true;
    scene.add(m);
    disposables.push(mergedSideStreets);
  }
  const mergedInter = safeMerge(interGeos);
  if (mergedInter) {
    const m = new THREE.Mesh(mergedInter, wetGroundMat);
    m.receiveShadow = true;
    scene.add(m);
    disposables.push(mergedInter);
  }

  // Instanced Zebra Crosswalks around Main Intersections
  const cwPositions: Array<{ x: number; z: number; rotY: number }> = [];
  for (const rx of ROAD_LINES) {
    for (const rz of ROAD_LINES) {
      if (Math.abs(rx) > 650 || Math.abs(rz) > 650) continue;
      cwPositions.push({ x: rx, z: rz + 14.2, rotY: 0 });
      cwPositions.push({ x: rx, z: rz - 14.2, rotY: 0 });
      cwPositions.push({ x: rx + 14.2, z: rz, rotY: Math.PI / 2 });
      cwPositions.push({ x: rx - 14.2, z: rz, rotY: Math.PI / 2 });
    }
  }
  const cwGeo = new THREE.PlaneGeometry(21, 4.4);
  cwGeo.rotateX(-Math.PI / 2);
  const cwMat = new THREE.MeshStandardMaterial({
    map: textures.crosswalkMap,
    transparent: true,
    roughness: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const cwInst = new THREE.InstancedMesh(cwGeo, cwMat, cwPositions.length);
  const dummy = new THREE.Object3D();
  cwPositions.forEach((p, idx) => {
    dummy.position.set(p.x, 0.045, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cwInst.setMatrixAt(idx, dummy.matrix);
  });
  cwInst.instanceMatrix.needsUpdate = true;
  cwInst.computeBoundingSphere();
  scene.add(cwInst);
  disposables.push(cwGeo, cwMat);

  // 3. 12 Reusable Building Kit Pieces (InstancedMesh Collection)
  const kitTransforms: Record<string, InstanceTransform[]> = {
    plaza_podium: [],
    kurogane_shaft: [],
    stepped_crown: [],
    spire_beacon: [],
    akatsuki_block: [],
    neon_awning: [],
    arcade_arch: [],
    skybridge_corridor: [],
    minato_warehouse: [],
    cargo_container: [],
    dock_silo: [],
    gantry_crane: [],
  };

  const sidewalkGeos: THREE.BufferGeometry[] = [];
  const extraBridgeGeos: THREE.BufferGeometry[] = [];
  const cyanTrimGeos: THREE.BufferGeometry[] = [];
  const amberTrimGeos: THREE.BufferGeometry[] = [];
  const limeTrimGeos: THREE.BufferGeometry[] = [];

  const streetLampTransforms: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
  const treeTransforms: Array<{ x: number; z: number; scale: number; tint: number }> = [];
  const signPlacements: Array<{
    x: number;
    y: number;
    z: number;
    rotY: number;
    w: number;
    h: number;
    isShop: boolean;
    texIdx: number;
  }> = [];

  // Canal retaining walls along block segments (open at road bridges)
  for (const bz of BLOCK_CENTERS) {
    for (const sx of [-1, 1]) {
      const wx = CANAL_X + sx * (CANAL_HALF_W + 1);
      const wall = new THREE.BoxGeometry(2, 1.4, segLen);
      wall.translate(wx, 0.7, bz);
      extraBridgeGeos.push(wall);
      const railTrim = new THREE.BoxGeometry(0.4, 0.25, segLen);
      railTrim.translate(wx, 1.5, bz);
      cyanTrimGeos.push(railTrim);

      spatialGrid.insert({
        minX: wx - 1.2,
        maxX: wx + 1.2,
        minZ: bz - segLen * 0.5,
        maxZ: bz + segLen * 0.5,
        height: 2,
        tag: 'barrier',
      });
    }
  }

  // 4. Landmark Cable-Stayed Arch Bridge at (x = 225, z = 150)
  const bridgeSegments = 16;
  const bridgeMat = new THREE.MeshStandardMaterial({
    map: textures.roadStripeMap,
    roughness: 0.86,
    metalness: 0.05,
    envMapIntensity: 0.14,
  });
  disposables.push(bridgeMat);
  const bridgeRoadGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < bridgeSegments; i++) {
    const t0 = -1 + (2 * i) / bridgeSegments;
    const t1 = -1 + (2 * (i + 1)) / bridgeSegments;
    const x0 = CANAL_X + t0 * BRIDGE_HALF_LEN;
    const x1 = CANAL_X + t1 * BRIDGE_HALF_LEN;
    const y0 = BRIDGE_PEAK_Y * Math.cos(t0 * Math.PI * 0.5);
    const y1 = BRIDGE_PEAK_Y * Math.cos(t1 * Math.PI * 0.5);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const angle = Math.atan2(y1 - y0, x1 - x0);

    const seg = new THREE.BoxGeometry(len + 0.3, 0.65, ROAD_WIDTH);
    seg.rotateZ(angle);
    seg.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 0.28, BRIDGE_Z);
    bridgeRoadGeos.push(seg);

    for (const sz of [-1, 1]) {
      const rail = new THREE.BoxGeometry(len + 0.3, 0.75, 0.4);
      rail.rotateZ(angle);
      rail.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 0.45, BRIDGE_Z + sz * (HALF_ROAD - 0.3));
      cyanTrimGeos.push(rail);
    }
  }
  const mergedBridgeRoad = safeMerge(bridgeRoadGeos);
  if (mergedBridgeRoad) {
    const m = new THREE.Mesh(mergedBridgeRoad, bridgeMat);
    m.receiveShadow = true;
    scene.add(m);
    disposables.push(mergedBridgeRoad);
  }

  // Bridge A-Frame Pylons & Tension Cables
  for (const px of [CANAL_X - 18, CANAL_X + 18]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.BoxGeometry(1.8, 25, 1.8);
      leg.rotateX(sz * 0.16);
      leg.translate(px, 12.5, BRIDGE_Z + sz * 11.5);
      extraBridgeGeos.push(leg);

      // Suspension cables fanning from pylon top to deck
      for (const cxOff of [-16, -9, 9, 16]) {
        const start = new THREE.Vector3(px, 23.5, BRIDGE_Z + sz * 9.5);
        const end = new THREE.Vector3(px + cxOff, 1.8, BRIDGE_Z + sz * 11.2);
        const cLen = start.distanceTo(end);
        const mid = start.clone().add(end).multiplyScalar(0.5);
        const cable = new THREE.CylinderGeometry(0.08, 0.08, cLen, 6);
        const dir = end.clone().sub(start).normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        cable.applyQuaternion(quat);
        cable.translate(mid.x, mid.y, mid.z);
        amberTrimGeos.push(cable);
      }
    }
    const crossBeam = new THREE.BoxGeometry(1.8, 1.6, 20);
    crossBeam.translate(px, 23.5, BRIDGE_Z);
    cyanTrimGeos.push(crossBeam);
  }

  // 5. Monumental 28m Terraced Waterfall at (x = 225, z = -235) cascading into Canal
  const wfRockGeo = new THREE.BoxGeometry(34, 28, 18);
  wfRockGeo.translate(CANAL_X, 14, -242);
  extraBridgeGeos.push(wfRockGeo);

  const wfLipGeo = new THREE.BoxGeometry(36, 1.2, 6);
  wfLipGeo.translate(CANAL_X, 27.5, -232);
  cyanTrimGeos.push(wfLipGeo);

  const waterfallSheetGeo = new THREE.PlaneGeometry(28, 28);
  const waterfallMat = new THREE.MeshStandardMaterial({
    map: textures.waterfallMap,
    emissiveMap: textures.waterfallMap,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.15,
    roughness: 0.25,
    transparent: true,
    opacity: 0.9,
  });
  const waterfallMesh = new THREE.Mesh(waterfallSheetGeo, waterfallMat);
  waterfallMesh.position.set(CANAL_X, 14, -231.5);
  scene.add(waterfallMesh);
  disposables.push(waterfallSheetGeo, waterfallMat);

  spatialGrid.insert({
    minX: CANAL_X - 18,
    maxX: CANAL_X + 18,
    minZ: -252,
    maxZ: -230,
    height: 28,
    tag: 'prop',
  });

  // 6. Populate 100 City Blocks with the 12 Reusable Building Kit Pieces, Trees & Shop Signs
  const isSideStreetBlock = (bx: number, bz: number) =>
    bx >= -375 && bx <= 75 && bz >= -375 && bz <= 375;

  for (const bx of BLOCK_CENTERS) {
    for (const bz of BLOCK_CENTERS) {
      // Canal runs straight through bx === 225 (skip building/sidewalk pad inside canal channel)
      const isCanalBlock = bx === CANAL_X;
      const district = getDistrictAt(bx, bz);
      const splitBlock = !isCanalBlock && isSideStreetBlock(bx, bz);

      if (!isCanalBlock) {
        if (splitBlock) {
          // 4 quadrant sidewalks around bisecting 10m side streets
          for (const qx of [-33, 33]) {
            for (const qz of [-33, 33]) {
              const pad = new THREE.BoxGeometry(52, 0.24, 52);
              pad.translate(bx + qx, 0.12, bz + qz);
              sidewalkGeos.push(pad);
            }
          }
        } else {
          const pad = new THREE.BoxGeometry(124, 0.24, 124);
          pad.translate(bx, 0.12, bz);
          sidewalkGeos.push(pad);
        }
      }

      // Corner streetlamps
      const lampColor =
        district === 'kurogane' ? 0x38bdf8 : district === 'akatsuki' ? 0xf43f5e : 0xf59e0b;
      if (!isCanalBlock) {
        for (const lo of [
          { ox: -59, oz: -59, rotY: Math.PI * 0.25 },
          { ox: 59, oz: -59, rotY: -Math.PI * 0.25 },
          { ox: -59, oz: 59, rotY: Math.PI * 0.75 },
          { ox: 59, oz: 59, rotY: -Math.PI * 0.75 },
        ]) {
          if (rand() < 0.78) {
            streetLampTransforms.push({ x: bx + lo.ox, y: 0.24, z: bz + lo.oz, rotY: lo.rotY, color: lampColor });
          }
        }
      }

      if (isCanalBlock) {
        // Canal promenade trees along both banks
        for (const sx of [-23, 23]) {
          for (const oz of [-42, 0, 42]) {
            treeTransforms.push({
              x: bx + sx,
              z: bz + oz,
              scale: 0.85 + rand() * 0.3,
              tint: 0x10b981,
            });
          }
        }
        continue;
      }

      // Sidewalk trees in Kurogane & Akatsuki
      if (district !== 'minato') {
        for (const to of [
          { ox: -56, oz: -22 },
          { ox: 56, oz: 22 },
          { ox: -22, oz: 56 },
          { ox: 22, oz: -56 },
        ]) {
          if (rand() < 0.65) {
            treeTransforms.push({
              x: bx + to.ox,
              z: bz + to.oz,
              scale: 0.85 + rand() * 0.3,
              tint: district === 'kurogane' ? 0x06b6d4 : 0x22c55e,
            });
          }
        }
      }

      // District Building Assembly using the 12 Reusable Kit Pieces
      if (district === 'kurogane') {
        const subOffsets = splitBlock
          ? [
              { ox: -33, oz: -33, w: 38, d: 38 },
              { ox: 33, oz: 33, w: 38, d: 38 },
              { ox: -33, oz: 33, w: 34, d: 34 },
              { ox: 33, oz: -33, w: 34, d: 34 },
            ]
          : [{ ox: 0, oz: 0, w: 78, d: 78 }];

        for (const sub of subOffsets) {
          const cx = bx + sub.ox;
          const cz = bz + sub.oz;
          const h = (subOffsets.length > 1 ? 58 : 88) + rand() * 82;

          // Piece 1: Plaza Podium
          kitTransforms.plaza_podium.push({
            x: cx,
            y: 0.24,
            z: cz,
            sx: sub.w * 1.06,
            sy: 8,
            sz: sub.d * 1.06,
            rotY: 0,
          });
          // Piece 2: Kurogane Glass Tower Shaft
          kitTransforms.kurogane_shaft.push({
            x: cx,
            y: 8.24,
            z: cz,
            sx: sub.w,
            sy: h,
            sz: sub.d,
            rotY: 0,
          });
          // Piece 3: Stepped Crown
          const crownH = 12 + rand() * 14;
          kitTransforms.stepped_crown.push({
            x: cx,
            y: 8.24 + h,
            z: cz,
            sx: sub.w * 0.66,
            sy: crownH,
            sz: sub.d * 0.66,
            rotY: 0,
          });
          // Piece 4: Spire Beacon
          kitTransforms.spire_beacon.push({
            x: cx,
            y: 8.24 + h + crownH,
            z: cz,
            sx: 1.4,
            sy: 16 + rand() * 14,
            sz: 1.4,
            rotY: 0,
          });

          // Shop sign on ground podium face (facing Z or X avenue)
          if (rand() < 0.65) {
            const faceX = rand() < 0.5;
            signPlacements.push({
              x: faceX ? cx + (sub.ox >= 0 ? 1 : -1) * (sub.w * 0.54 + 0.6) : cx,
              y: 6.4,
              z: faceX ? cz : cz + (sub.oz >= 0 ? 1 : -1) * (sub.d * 0.54 + 0.6),
              rotY: faceX ? (sub.ox >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5) : (sub.oz >= 0 ? 0 : Math.PI),
              w: 11.5,
              h: 4.8,
              isShop: true,
              texIdx: Math.floor(rand() * textures.shopSigns.length),
            });
          }

          spatialGrid.insert({
            minX: cx - sub.w * 0.53,
            maxX: cx + sub.w * 0.53,
            minZ: cz - sub.d * 0.53,
            maxZ: cz + sub.d * 0.53,
            height: h + 8,
            tag: 'building',
          });
        }

        // Piece 8: Skybridge Corridor spanning across avenues
        if (bx < 0 && bz < 0 && rand() < 0.4) {
          kitTransforms.skybridge_corridor.push({
            x: bx + 75,
            y: 28,
            z: bz,
            sx: 38,
            sy: 5.2,
            sz: 9.5,
            rotY: 0,
          });
        }
      } else if (district === 'akatsuki') {
        const subCoords = [
          { ox: -33, oz: -33 },
          { ox: 33, oz: -33 },
          { ox: -33, oz: 33 },
          { ox: 33, oz: 33 },
        ];
        for (const sc of subCoords) {
          const w = 36 + rand() * 10;
          const d = 36 + rand() * 10;
          const h = 18 + rand() * 32;
          const cx = bx + sc.ox;
          const cz = bz + sc.oz;

          // Piece 5: Akatsuki Market Block
          kitTransforms.akatsuki_block.push({
            x: cx,
            y: 0.24,
            z: cz,
            sx: w,
            sy: h,
            sz: d,
            rotY: 0,
          });
          // Piece 6: Street-Level Neon Awning
          kitTransforms.neon_awning.push({
            x: cx,
            y: 4.8,
            z: cz,
            sx: w + 1.8,
            sy: 1.0,
            sz: d + 1.8,
            rotY: 0,
          });

          // Made-up street-level shop signs + overhead neon billboards facing main & side streets
          const sideZ = sc.oz > 0 ? 1 : -1;
          const sideX = sc.ox > 0 ? 1 : -1;
          signPlacements.push({
            x: cx,
            y: 7.4,
            z: cz + sideZ * (d * 0.5 + 1.05),
            rotY: sideZ > 0 ? 0 : Math.PI,
            w: 12.5,
            h: 5.2,
            isShop: true,
            texIdx: Math.floor(rand() * textures.shopSigns.length),
          });
          if (rand() < 0.7) {
            signPlacements.push({
              x: cx + sideX * (w * 0.5 + 1.05),
              y: 7.4,
              z: cz,
              rotY: sideX > 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
              w: 11.5,
              h: 4.8,
              isShop: true,
              texIdx: Math.floor(rand() * textures.shopSigns.length),
            });
          }
          if (rand() < 0.65) {
            signPlacements.push({
              x: cx,
              y: 14.5 + rand() * 5,
              z: cz + sideZ * (d * 0.5 + 0.8),
              rotY: sideZ > 0 ? 0 : Math.PI,
              w: 14.5,
              h: 6.4,
              isShop: false,
              texIdx: Math.floor(rand() * textures.billboards.length),
            });
          }

          spatialGrid.insert({
            minX: cx - w * 0.5,
            maxX: cx + w * 0.5,
            minZ: cz - d * 0.5,
            maxZ: cz + d * 0.5,
            height: h,
            tag: 'building',
          });
        }

        // Piece 7: Overhead Arcade Arch spanning z = 150 avenue
        if (bz === 75 && Math.abs(bx) <= 150) {
          kitTransforms.arcade_arch.push({
            x: bx,
            y: 11.5,
            z: 150,
            sx: 8,
            sy: 1.4,
            sz: 28,
            rotY: 0,
          });
        }
      } else {
        // MINATO DOCKS & EXPRESSWAYS
        const isWaterfront = bx >= 600;
        if (!isWaterfront && rand() < 0.55) {
          const w = 72 + rand() * 20;
          const d = 52 + rand() * 20;
          const h = 14 + rand() * 12;
          // Piece 9: Industrial Warehouse Bay
          kitTransforms.minato_warehouse.push({
            x: bx,
            y: 0.24,
            z: bz,
            sx: w,
            sy: h,
            sz: d,
            rotY: 0,
          });

          signPlacements.push({
            x: bx,
            y: 7.5,
            z: bz + d * 0.5 + 0.5,
            rotY: 0,
            w: 13,
            h: 5.5,
            isShop: true,
            texIdx: 7, // MINATO FUEL
          });

          spatialGrid.insert({
            minX: bx - w * 0.5,
            maxX: bx + w * 0.5,
            minZ: bz - d * 0.5,
            maxZ: bz + d * 0.5,
            height: h,
            tag: 'building',
          });
        } else {
          // Piece 10: Shipping Containers
          const containerColors = [0xb91c1c, 0x0369a1, 0xd97706, 0x3f6212, 0x334155];
          for (let stack = 0; stack < 4; stack++) {
            const sx = bx + (stack % 2 === 0 ? -24 : 24);
            const sz = bz + (stack < 2 ? -22 : 22);
            const tiers = 1 + Math.floor(rand() * 3);
            for (let t = 0; t < tiers; t++) {
              kitTransforms.cargo_container.push({
                x: sx,
                y: 0.24 + 1.5 + t * 3.05,
                z: sz,
                sx: 12.2,
                sy: 3.0,
                sz: 4.4,
                rotY: rand() < 0.5 ? 0 : Math.PI * 0.5,
                colorHex: containerColors[Math.floor(rand() * containerColors.length)],
              });
            }
            spatialGrid.insert({
              minX: sx - 8,
              maxX: sx + 8,
              minZ: sz - 8,
              maxZ: sz + 8,
              height: tiers * 3.1,
              tag: 'prop',
            });
          }

          // Piece 11: Cylindrical Industrial Silos
          if (rand() < 0.6) {
            kitTransforms.dock_silo.push({
              x: bx,
              y: 0.24,
              z: bz,
              sx: 9,
              sy: 18 + rand() * 8,
              sz: 9,
              rotY: 0,
            });
            spatialGrid.insert({
              minX: bx - 9,
              maxX: bx + 9,
              minZ: bz - 9,
              maxZ: bz + 9,
              height: 24,
              tag: 'prop',
            });
          }

          // Piece 12: Waterfront Gantry Cranes
          if (isWaterfront) {
            kitTransforms.gantry_crane.push({
              x: bx + 20,
              y: 0.24,
              z: bz,
              sx: 1,
              sy: 1,
              sz: 1,
              rotY: 0,
            });
          }
        }
      }
    }
  }

  // 7. Elevated Minato Viaduct Expressway (along x = 450, z = -275 to +275)
  const deckGeo = new THREE.BoxGeometry(VIADUCT_HALF_W * 2, 1.2, VIADUCT_DECK_HALF_Z * 2);
  deckGeo.translate(VIADUCT_X, VIADUCT_DECK_Y - 0.6, 0);
  extraBridgeGeos.push(deckGeo);

  for (const sx of [-1, 1]) {
    const rail = new THREE.BoxGeometry(0.45, 0.9, VIADUCT_DECK_HALF_Z * 2);
    rail.translate(VIADUCT_X + sx * (VIADUCT_HALF_W - 0.3), VIADUCT_DECK_Y + 0.45, 0);
    limeTrimGeos.push(rail);
  }

  for (const pz of [-120, -60, 60, 120]) {
    for (const sx of [-1, 1]) {
      const pier = new THREE.BoxGeometry(2.0, VIADUCT_DECK_Y, 2.2);
      pier.translate(VIADUCT_X + sx * (VIADUCT_HALF_W - 1.5), VIADUCT_DECK_Y * 0.5, pz);
      extraBridgeGeos.push(pier);
      spatialGrid.insert({
        minX: VIADUCT_X + sx * (VIADUCT_HALF_W - 1.5) - 1.1,
        maxX: VIADUCT_X + sx * (VIADUCT_HALF_W - 1.5) + 1.1,
        minZ: pz - 1.2,
        maxZ: pz + 1.2,
        height: VIADUCT_DECK_Y,
        tag: 'prop',
      });
    }
  }

  const rampLen = VIADUCT_RAMP_END_Z - VIADUCT_DECK_HALF_Z;
  const rampAngle = Math.atan2(VIADUCT_DECK_Y, rampLen);
  const rampHyp = Math.hypot(rampLen, VIADUCT_DECK_Y);
  for (const sz of [-1, 1]) {
    const rampGeo = new THREE.BoxGeometry(VIADUCT_HALF_W * 2, 0.8, rampHyp);
    rampGeo.rotateX(sz * rampAngle);
    rampGeo.translate(VIADUCT_X, VIADUCT_DECK_Y * 0.5 - 0.38, sz * (VIADUCT_DECK_HALF_Z + rampLen * 0.5));
    extraBridgeGeos.push(rampGeo);

    for (const sx of [-1, 1]) {
      const rRail = new THREE.BoxGeometry(0.4, 0.75, rampHyp);
      rRail.rotateX(sz * rampAngle);
      rRail.translate(
        VIADUCT_X + sx * (VIADUCT_HALF_W - 0.3),
        VIADUCT_DECK_Y * 0.5 + 0.35,
        sz * (VIADUCT_DECK_HALF_Z + rampLen * 0.5),
      );
      amberTrimGeos.push(rRail);
    }
  }

  // 8. Outer Expressway Guardrails & Horizon Silhouettes
  for (const pw of [
    { x: 0, z: -768, w: 1540, d: 3 },
    { x: 0, z: 768, w: 1540, d: 3 },
    { x: -768, z: 0, w: 3, d: 1540 },
    { x: 768, z: 0, w: 3, d: 1540 },
  ]) {
    const wg = new THREE.BoxGeometry(pw.w, 1.4, pw.d);
    wg.translate(pw.x, 0.7, pw.z);
    extraBridgeGeos.push(wg);
    const wTrim = new THREE.BoxGeometry(pw.w, 0.25, pw.d + 0.2);
    wTrim.translate(pw.x, 1.45, pw.z);
    cyanTrimGeos.push(wTrim);

    spatialGrid.insert({
      minX: pw.x - pw.w * 0.5,
      maxX: pw.x + pw.w * 0.5,
      minZ: pw.z - pw.d * 0.5,
      maxZ: pw.z + pw.d * 0.5,
      height: 2,
      tag: 'barrier',
    });
  }

  // 9. Build & Populate the 12 Reusable Building Kit InstancedMeshes
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x10141e,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.2,
  });
  const kuroganeMat = new THREE.MeshStandardMaterial({
    map: textures.kuroganeFacadeMap,
    emissiveMap: textures.kuroganeEmissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 1.32,
    roughness: 0.48,
    metalness: 0.45,
    envMapIntensity: 0.35,
  });
  const akatsukiMat = new THREE.MeshStandardMaterial({
    map: textures.akatsukiFacadeMap,
    emissiveMap: textures.akatsukiEmissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 1.36,
    roughness: 0.56,
    metalness: 0.22,
    envMapIntensity: 0.3,
  });
  const minatoMat = new THREE.MeshStandardMaterial({
    map: textures.minatoFacadeMap,
    emissiveMap: textures.minatoEmissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 1.24,
    roughness: 0.68,
    metalness: 0.35,
    envMapIntensity: 0.25,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x151923,
    roughness: 0.82,
    metalness: 0.12,
    envMapIntensity: 0.2,
  });
  const cyanTrimMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.5, roughness: 0.25 });
  const magentaTrimMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xec4899, emissiveIntensity: 1.5, roughness: 0.25 });
  const amberTrimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.42, roughness: 0.25 });
  const limeTrimMat = new THREE.MeshStandardMaterial({ color: 0x84cc16, emissive: 0x84cc16, emissiveIntensity: 1.38, roughness: 0.25 });
  const containerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.3, envMapIntensity: 0.35 });

  disposables.push(
    sidewalkMat,
    kuroganeMat,
    akatsukiMat,
    minatoMat,
    concreteMat,
    cyanTrimMat,
    magentaTrimMat,
    amberTrimMat,
    limeTrimMat,
    containerMat,
  );

  // Unit geometries (bottom-pivot y=0 where stacked)
  const unitBoxBase0 = new THREE.BoxGeometry(1, 1, 1);
  unitBoxBase0.translate(0, 0.5, 0);
  const unitBoxCentered = new THREE.BoxGeometry(1, 1, 1);

  const siloGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(1, 0),
      new THREE.Vector2(1, 0.88),
      new THREE.Vector2(0.75, 1),
      new THREE.Vector2(0, 1),
    ],
    18,
  );

  const craneGeos = [
    new THREE.BoxGeometry(2.4, 34, 2.4).translate(0, 17, -16),
    new THREE.BoxGeometry(2.4, 34, 2.4).translate(0, 17, 16),
    new THREE.BoxGeometry(58, 2.8, 3.2).translate(16, 33, 0),
  ];
  const craneMerged = safeMerge(craneGeos) ?? unitBoxBase0;

  disposables.push(unitBoxBase0, unitBoxCentered, siloGeo, craneMerged);

  const pieceDefs: Array<{
    key: keyof typeof kitTransforms;
    geo: THREE.BufferGeometry;
    mat: THREE.Material;
    shadows: boolean;
  }> = [
    { key: 'plaza_podium', geo: unitBoxBase0, mat: concreteMat, shadows: true },
    { key: 'kurogane_shaft', geo: unitBoxBase0, mat: kuroganeMat, shadows: true },
    { key: 'stepped_crown', geo: unitBoxBase0, mat: kuroganeMat, shadows: false },
    { key: 'spire_beacon', geo: unitBoxBase0, mat: cyanTrimMat, shadows: false },
    { key: 'akatsuki_block', geo: unitBoxBase0, mat: akatsukiMat, shadows: true },
    { key: 'neon_awning', geo: unitBoxCentered, mat: magentaTrimMat, shadows: false },
    { key: 'arcade_arch', geo: unitBoxCentered, mat: amberTrimMat, shadows: false },
    { key: 'skybridge_corridor', geo: unitBoxCentered, mat: kuroganeMat, shadows: false },
    { key: 'minato_warehouse', geo: unitBoxBase0, mat: minatoMat, shadows: true },
    { key: 'cargo_container', geo: unitBoxCentered, mat: containerMat, shadows: false },
    { key: 'dock_silo', geo: siloGeo, mat: minatoMat, shadows: true },
    { key: 'gantry_crane', geo: craneMerged, mat: amberTrimMat, shadows: false },
  ];

  const col = new THREE.Color();
  for (const pd of pieceDefs) {
    const list = kitTransforms[pd.key];
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(pd.geo, pd.mat, list.length);
    inst.castShadow = pd.shadows;
    inst.receiveShadow = pd.shadows;
    list.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(t.sx, t.sy, t.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      if (t.colorHex !== undefined) {
        inst.setColorAt(idx, col.setHex(t.colorHex));
      }
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  }

  // Merged Static World Infrastructure (Sidewalks, Bridges, Viaduct, Trims)
  const batchPairs: Array<[THREE.BufferGeometry[], THREE.Material, boolean]> = [
    [sidewalkGeos, sidewalkMat, true],
    [extraBridgeGeos, concreteMat, true],
    [cyanTrimGeos, cyanTrimMat, false],
    [amberTrimGeos, amberTrimMat, false],
    [limeTrimGeos, limeTrimMat, false],
  ];
  for (const [geos, mat, shadows] of batchPairs) {
    const merged = safeMerge(geos);
    if (merged) {
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      scene.add(m);
      disposables.push(merged);
    }
  }

  // 10. Instanced Urban Trees (Trunk + Foliage Crown with ±15% Scale & Color Variation)
  if (treeTransforms.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 });
    const crownGeo = new THREE.DodecahedronGeometry(2.2, 1);
    crownGeo.translate(0, 4.4, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.05,
    });

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeTransforms.length);
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeTransforms.length);
    crownInst.castShadow = true;

    treeTransforms.forEach((tr, idx) => {
      dummy.position.set(tr.x, 0.24, tr.z);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.scale.set(tr.scale, tr.scale, tr.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
      crownInst.setMatrixAt(idx, dummy.matrix);
      crownInst.setColorAt(idx, col.setHex(tr.tint));
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    scene.add(trunkInst, crownInst);
    disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);
  }

  // 11. Instanced Streetlamps & Additive Glow Halos
  let lampHaloInst: THREE.InstancedMesh | null = null;
  if (streetLampTransforms.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 7.6, 8);
    poleGeo.translate(0, 3.8, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.35 });
    const headGeo = new THREE.BoxGeometry(1.4, 0.22, 0.5);
    headGeo.translate(0.55, 7.6, 0);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.65 });

    const haloGeo = new THREE.PlaneGeometry(4.2, 4.2);
    haloGeo.translate(0.75, 7.35, 0);
    const haloMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, streetLampTransforms.length);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, streetLampTransforms.length);
    lampHaloInst = new THREE.InstancedMesh(haloGeo, haloMat, streetLampTransforms.length);
    streetLampTransforms.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);
      headInst.setMatrixAt(idx, dummy.matrix);
      lampHaloInst!.setMatrixAt(idx, dummy.matrix);
      headInst.setColorAt(idx, col.setHex(t.color));
      lampHaloInst!.setColorAt(idx, col.setHex(t.color));
    });
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    lampHaloInst.instanceMatrix.needsUpdate = true;
    if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;
    if (lampHaloInst.instanceColor) lampHaloInst.instanceColor.needsUpdate = true;
    poleInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    lampHaloInst.computeBoundingSphere();
    scene.add(poleInst, headInst, lampHaloInst);
    disposables.push(poleGeo, poleMat, headGeo, headMat, haloGeo, haloMat);
  }

  // 12. Made-Up Shop Signs & District Billboards (Instanced per Sign Texture)
  const billboardMats = textures.billboards.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 1.32,
        roughness: 0.25,
        side: THREE.DoubleSide,
      }),
  );
  const shopMats = textures.shopSigns.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 1.38,
        roughness: 0.25,
        side: THREE.DoubleSide,
      }),
  );
  const signGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(signGeo, ...billboardMats, ...shopMats);

  const groupedSigns = new Map<string, typeof signPlacements>();
  for (const sp of signPlacements) {
    const key = sp.isShop ? `s_${sp.texIdx % shopMats.length}` : `b_${sp.texIdx % billboardMats.length}`;
    let arr = groupedSigns.get(key);
    if (!arr) {
      arr = [];
      groupedSigns.set(key, arr);
    }
    arr.push(sp);
  }
  for (const [key, list] of groupedSigns.entries()) {
    const [kind, idxStr] = key.split('_');
    const idxNum = Number(idxStr);
    const mat = kind === 's' ? shopMats[idxNum] : billboardMats[idxNum];
    const inst = new THREE.InstancedMesh(signGeo, mat, list.length);
    list.forEach((sp, i) => {
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, sp.rotY, 0);
      dummy.scale.set(sp.w, sp.h, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  }

  // 13. Lane Traffic Cars & Sidewalk Pedestrians
  const cityLife = new CityLifeSystem(scene);

  return {
    spatialGrid,
    trafficCars: cityLife.trafficCars,
    buildingPieceCount: pieceDefs.length,
    setFxEnabled: (enabled: boolean) => {
      if (lampHaloInst) lampHaloInst.visible = enabled;
    },
    update: (dt: number, elapsed: number) => {
      textures.waterfallMap.offset.y = (elapsed * 1.45) % 1;
      cityLife.update(dt, elapsed);
    },
    dispose: () => {
      cityLife.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
