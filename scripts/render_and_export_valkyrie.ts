import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import * as THREE from 'three';
import { buildCarModel } from '../src/game/carModels';
import { CAR_SPECS } from '../src/game/carSpecs';

interface Tri {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  nx: number; ny: number; nz: number;
  r: number; g: number; b: number;
  emR: number; emG: number; emB: number;
  roughness: number;
  metalness: number;
  opacity: number;
  isGlass: boolean;
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    rgba.subarray(y * width * 4, (y + 1) * width * 4).forEach((v, i) => {
      raw[rowStart + 1 + i] = v;
    });
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const makeChunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function extractTriangles(root: THREE.Object3D): Tri[] {
  root.updateMatrixWorld(true);
  const tris: Tri[] = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const norm = new THREE.Vector3();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    // Skip ground contact shadow / additive underglow quads for clean studio vehicle render
    if (mat.blending === THREE.AdditiveBlending || (mat.transparent && !mat.clearcoat && mat.opacity > 0.6)) {
      return;
    }

    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;

    const col = mat.color ? mat.color : new THREE.Color(0xffffff);
    const em = mat.emissive ? mat.emissive : new THREE.Color(0x000000);
    const emInt = mat.emissiveIntensity ?? 0;
    const opacity = mat.transparent ? mat.opacity : 1;
    const isGlass = Boolean(mat.transparent && opacity < 0.6);

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      va.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vb.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vc.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      ab.subVectors(vb, va);
      ac.subVectors(vc, va);
      norm.crossVectors(ab, ac).normalize();

      tris.push({
        ax: va.x, ay: va.y, az: va.z,
        bx: vb.x, by: vb.y, bz: vb.z,
        cx: vc.x, cy: vc.y, cz: vc.z,
        nx: norm.x, ny: norm.y, nz: norm.z,
        r: col.r, g: col.g, b: col.b,
        emR: em.r * emInt, emG: em.g * emInt, emB: em.b * emInt,
        roughness: mat.roughness ?? 0.5,
        metalness: mat.metalness ?? 0.0,
        opacity,
        isGlass,
      });
    }
  });

  return tris;
}

function renderView(
  tris: Tri[],
  width: number,
  height: number,
  camPos: THREE.Vector3,
  camTarget: THREE.Vector3,
  fovDeg: number,
  outPath: string,
): void {
  const rgba = new Uint8Array(width * height * 4);
  const zBuf = new Float32Array(width * height);
  zBuf.fill(Infinity);

  const cam = new THREE.PerspectiveCamera(fovDeg, width / height, 0.08, 100);
  cam.position.copy(camPos);
  cam.lookAt(camTarget);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();

  const viewProj = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const m = viewProj.elements;

  // Studio background + dark reflective floor
  const floorRayOriginY = camPos.y;
  const invMat = new THREE.Matrix4().copy(viewProj).invert();
  const ndcRay = new THREE.Vector3();

  for (let y = 0; y < height; y++) {
    const tGrad = y / height;
    const ny = 1 - (y / height) * 2;
    for (let x = 0; x < width; x++) {
      const pIdx = (y * width + x) * 4;
      let bgR = 8 + tGrad * 10;
      let bgG = 12 + tGrad * 14;
      let bgB = 24 + tGrad * 24;

      // Subtle floor grid intersection for pixels below horizon
      if (y > height * 0.35) {
        const nx = (x / width) * 2 - 1;
        ndcRay.set(nx, ny, 0.5).applyMatrix4(invMat);
        const dirY = ndcRay.y - floorRayOriginY;
        if (dirY < -0.01) {
          const tFloor = -floorRayOriginY / dirY;
          const fx = camPos.x + (ndcRay.x - camPos.x) * tFloor;
          const fz = camPos.z + (ndcRay.z - camPos.z) * tFloor;
          if (tFloor > 0 && tFloor < 45) {
            const gx = Math.abs(fx - Math.round(fx));
            const gz = Math.abs(fz - Math.round(fz));
            const grid = gx < 0.025 || gz < 0.025 ? 1 : 0;
            const fade = Math.max(0, 1 - tFloor / 28);
            bgR = 10 + grid * 12 * fade;
            bgG = 14 + grid * 28 * fade;
            bgB = 22 + grid * 42 * fade;
          }
        }
      }

      rgba[pIdx] = bgR;
      rgba[pIdx + 1] = bgG;
      rgba[pIdx + 2] = bgB;
      rgba[pIdx + 3] = 255;
    }
  }

  const light1 = new THREE.Vector3(0.55, 0.78, 0.48).normalize();
  const light2 = new THREE.Vector3(-0.65, 0.45, -0.6).normalize();
  const viewDir = new THREE.Vector3();
  const halfVec = new THREE.Vector3();

  const proj = (px: number, py: number, pz: number): [number, number, number, number] => {
    const cx = m[0] * px + m[4] * py + m[8] * pz + m[12];
    const cy = m[1] * px + m[5] * py + m[9] * pz + m[13];
    const cz = m[2] * px + m[6] * py + m[10] * pz + m[14];
    const cw = m[3] * px + m[7] * py + m[11] * pz + m[15];
    return [cx, cy, cz, cw];
  };

  // Render opaque first, then translucent glass
  const ordered = [...tris.filter((t) => !t.isGlass), ...tris.filter((t) => t.isGlass)];

  for (const tri of ordered) {
    const [axc, ayc, azc, aw] = proj(tri.ax, tri.ay, tri.az);
    const [bxc, byc, bzc, bw] = proj(tri.bx, tri.by, tri.bz);
    const [cxc, cyc, czc, cw] = proj(tri.cx, tri.cy, tri.cz);

    if (aw <= 0.05 || bw <= 0.05 || cw <= 0.05) continue;

    const sx0 = (axc / aw * 0.5 + 0.5) * width;
    const sy0 = (-ayc / aw * 0.5 + 0.5) * height;
    const sz0 = azc / aw;

    const sx1 = (bxc / bw * 0.5 + 0.5) * width;
    const sy1 = (-byc / bw * 0.5 + 0.5) * height;
    const sz1 = bzc / bw;

    const sx2 = (cxc / cw * 0.5 + 0.5) * width;
    const sy2 = (-cyc / cw * 0.5 + 0.5) * height;
    const sz2 = czc / cw;

    const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
    const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(sy0, sy1, sy2)));

    const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area) < 0.001) continue;

    // Flip normal if facing away for double-sided interior pieces
    const centX = (tri.ax + tri.bx + tri.cx) / 3;
    const centY = (tri.ay + tri.by + tri.cy) / 3;
    const centZ = (tri.az + tri.bz + tri.cz) / 3;
    viewDir.set(camPos.x - centX, camPos.y - centY, camPos.z - centZ).normalize();
    let nx = tri.nx;
    let ny = tri.ny;
    let nz = tri.nz;
    if (nx * viewDir.x + ny * viewDir.y + nz * viewDir.z < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    const ndl1 = Math.max(0, nx * light1.x + ny * light1.y + nz * light1.z);
    const ndl2 = Math.max(0, nx * light2.x + ny * light2.y + nz * light2.z);

    halfVec.copy(light1).add(viewDir).normalize();
    const specPow = Math.max(8, (1 - tri.roughness) * 90);
    const spec = Math.pow(Math.max(0, nx * halfVec.x + ny * halfVec.y + nz * halfVec.z), specPow) * (0.35 + tri.metalness * 0.75);
    const fresnel = Math.pow(1 - Math.max(0, nx * viewDir.x + ny * viewDir.y + nz * viewDir.z), 3) * 0.35;

    const shadeR = tri.r * (0.24 + ndl1 * 0.95 + ndl2 * 0.25) + spec * 0.85 + fresnel * 0.25 + tri.emR * 0.45;
    const shadeG = tri.g * (0.26 + ndl1 * 0.98 + ndl2 * 0.48) + spec * 0.92 + fresnel * 0.55 + tri.emG * 0.45;
    const shadeB = tri.b * (0.30 + ndl1 * 1.05 + ndl2 * 0.75) + spec * 1.0 + fresnel * 0.85 + tri.emB * 0.45;

    // ACES-like tone compression
    const tone = (v: number) => Math.min(255, Math.max(0, Math.round((v / (1 + v * 0.45)) * 255)));
    const fr = tone(shadeR);
    const fg = tone(shadeG);
    const fb = tone(shadeB);

    const invArea = 1 / area;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((sx1 - sx0) * (py + 0.5 - sy0) - (sy1 - sy0) * (px + 0.5 - sx0)) * invArea;
        const w1 = ((sx2 - sx1) * (py + 0.5 - sy1) - (sy2 - sy1) * (px + 0.5 - sx1)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;

        const z = w2 * sz0 + w0 * sz1 + w1 * sz2;
        const idx = py * width + px;
        if (z < -1 || z > 1 || z >= zBuf[idx]) continue;

        const pIdx = idx * 4;
        if (!tri.isGlass) {
          zBuf[idx] = z;
          rgba[pIdx] = fr;
          rgba[pIdx + 1] = fg;
          rgba[pIdx + 2] = fb;
        } else {
          const a = tri.opacity;
          rgba[pIdx] = Math.round(rgba[pIdx] * (1 - a) + fr * a);
          rgba[pIdx + 1] = Math.round(rgba[pIdx + 1] * (1 - a) + fg * a);
          rgba[pIdx + 2] = Math.round(rgba[pIdx + 2] * (1 - a) + fb * a);
        }
      }
    }
  }

  fs.writeFileSync(outPath, encodePng(width, height, rgba));
}

function exportGlbFromObject(root: THREE.Object3D, outPath: string): number {
  root.updateMatrixWorld(true);

  const buffers: Buffer[] = [];
  let byteOffset = 0;

  const bufferViews: Array<{ buffer: number; byteOffset: number; byteLength: number; target?: number }> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const matCache = new Map<THREE.Material, number>();

  const align4 = (n: number) => (n + 3) & ~3;
  const appendBuffer = (buf: Buffer, target?: number): number => {
    const pad = align4(buf.length) - buf.length;
    const padded = pad > 0 ? Buffer.concat([buf, Buffer.alloc(pad)]) : buf;
    const viewIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length, ...(target ? { target } : {}) });
    buffers.push(padded);
    byteOffset += padded.length;
    return viewIndex;
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.blending === THREE.AdditiveBlending) return;

    let matIdx = matCache.get(mat);
    if (matIdx === undefined) {
      matIdx = materials.length;
      const col = mat.color ?? new THREE.Color(0xffffff);
      const em = mat.emissive ?? new THREE.Color(0x000000);
      const emInt = Math.min(1, (mat.emissiveIntensity ?? 0) * 0.4);
      materials.push({
        name: mat.name || `Mat_${matIdx}`,
        pbrMetallicRoughness: {
          baseColorFactor: [col.r, col.g, col.b, mat.transparent ? mat.opacity : 1],
          metallicFactor: mat.metalness ?? 0.5,
          roughnessFactor: mat.roughness ?? 0.5,
        },
        emissiveFactor: [em.r * emInt, em.g * emInt, em.b * emInt],
        alphaMode: mat.transparent ? 'BLEND' : 'OPAQUE',
      });
      matCache.set(mat, matIdx);
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;

    const posArr = new Float32Array(pos.count * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
    const posView = appendBuffer(Buffer.from(posArr.buffer), 34962);
    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126,
      count: pos.count,
      type: 'VEC3',
      min,
      max,
    });

    const normArr = new Float32Array(norm.count * 3);
    for (let i = 0; i < norm.count; i++) {
      normArr[i * 3] = norm.getX(i);
      normArr[i * 3 + 1] = norm.getY(i);
      normArr[i * 3 + 2] = norm.getZ(i);
    }
    const normView = appendBuffer(Buffer.from(normArr.buffer), 34962);
    const normAcc = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: norm.count,
      type: 'VEC3',
    });

    const prim: Record<string, unknown> = {
      attributes: { POSITION: posAcc, NORMAL: normAcc },
      material: matIdx,
    };

    if (geo.index) {
      const idxAttr = geo.index;
      const idxArr = new Uint32Array(idxAttr.count);
      for (let i = 0; i < idxAttr.count; i++) idxArr[i] = idxAttr.getX(i);
      const idxView = appendBuffer(Buffer.from(idxArr.buffer), 34963);
      const idxAcc = accessors.length;
      accessors.push({
        bufferView: idxView,
        componentType: 5125,
        count: idxAttr.count,
        type: 'SCALAR',
      });
      prim.indices = idxAcc;
    }

    const meshIdx = meshes.length;
    meshes.push({ name: mesh.name || `Mesh_${meshIdx}`, primitives: [prim] });
    nodes.push({ name: mesh.name || `Node_${meshIdx}`, mesh: meshIdx });
    geo.dispose();
  });

  const gltf = {
    asset: { version: '2.0', generator: 'NeonDownpour-Valkyrie-Exporter' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = align4(jsonRaw.length) - jsonRaw.length;
  const jsonChunkData = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

  const binChunkData = Buffer.concat(buffers);
  const totalLength = 12 + 8 + jsonChunkData.length + 8 + binChunkData.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonChunkData.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binChunkData.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  const glb = Buffer.concat([header, jsonHdr, jsonChunkData, binHdr, binChunkData]);
  fs.writeFileSync(outPath, glb);
  return glb.length;
}

// Run export + 4 view renders
const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
const rig = buildCarModel(CAR_SPECS.valkyrie, dummyTex, false);

// Turn front wheels & steering wheel slightly to show steering rig in action
for (const p of rig.frontSteerPivots) p.rotation.y = 0.28;
if (rig.steeringWheelPivot) rig.steeringWheelPivot.rotation.z = -0.52;

const publicModelsDir = path.resolve('public/models');
const publicRendersDir = path.resolve('public/renders');
fs.mkdirSync(publicModelsDir, { recursive: true });
fs.mkdirSync(publicRendersDir, { recursive: true });

const glbBytes = exportGlbFromObject(rig.root, path.join(publicModelsDir, 'valkyrie_rs.glb'));
const tris = extractTriangles(rig.root);

const views: Array<{ name: string; pos: THREE.Vector3; target: THREE.Vector3; fov: number }> = [
  { name: 'front', pos: new THREE.Vector3(1.65, 1.32, 5.2), target: new THREE.Vector3(0, 0.56, 0.4), fov: 38 },
  { name: 'back', pos: new THREE.Vector3(-1.75, 1.38, -5.25), target: new THREE.Vector3(0, 0.58, -0.4), fov: 38 },
  { name: 'side', pos: new THREE.Vector3(5.6, 1.05, 0.1), target: new THREE.Vector3(0, 0.58, 0), fov: 40 },
  { name: 'driver_seat', pos: new THREE.Vector3(0.36, 1.04, -0.44), target: new THREE.Vector3(0.34, 0.78, 1.15), fov: 66 },
];

for (const v of views) {
  const outPublic = path.join(publicRendersDir, `${v.name}.png`);
  renderView(tris, 800, 450, v.pos, v.target, v.fov, outPublic);
}

console.log(`EXPORTED_GLB_BYTES=${glbBytes}`);
console.log(`RENDERED_TRIANGLES=${tris.length}`);
console.log(`TOTAL_RIG_TRIANGLES=${rig.triangleCount}`);

rig.dispose();
dummyTex.dispose();
