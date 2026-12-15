import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import * as THREE from 'three';
import { createProceduralTextures } from '../src/game/proceduralTextures';
import { buildCityWorld } from '../src/game/cityWorld';
import { buildCarModel } from '../src/game/carModels';
import { CAR_SPECS } from '../src/game/carSpecs';
import { createSkyAndWeatherSystem } from '../src/game/skyWeather';
import { WetShaderUniforms } from '../src/game/wetSurfaceShader';

// ---------------------------------------------------------------------------
// 1. Minimal Software 2D Canvas Shim for Node.js (runs real proceduralTextures)
// ---------------------------------------------------------------------------
interface PixelSurface {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '·': ['00000', '00000', '00100', '00100', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function parseCssColor(css: string): [number, number, number, number] {
  const s = css.trim();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        255,
      ];
    }
  }
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(s);
  if (m) {
    return [
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      m[4] !== undefined ? Math.round(Number(m[4]) * 255) : 255,
    ];
  }
  return [255, 255, 255, 255];
}

interface GradStop {
  t: number;
  rgba: [number, number, number, number];
}

class ShimGradient {
  public stops: GradStop[] = [];
  constructor(
    public kind: 'linear' | 'radial',
    public params: number[],
  ) {}
  addColorStop(t: number, color: string): void {
    this.stops.push({ t, rgba: parseCssColor(color) });
    this.stops.sort((a, b) => a.t - b.t);
  }
  sample(x: number, y: number): [number, number, number, number] {
    if (this.stops.length === 0) return [0, 0, 0, 0];
    let t = 0;
    if (this.kind === 'linear') {
      const [x0, y0, x1, y1] = this.params;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const lenSq = dx * dx + dy * dy || 1;
      t = ((x - x0) * dx + (y - y0) * dy) / lenSq;
    } else {
      const [cx, cy, r0, r1] = this.params;
      const dist = Math.hypot(x - cx, y - cy);
      t = (dist - r0) / Math.max(1, r1 - r0);
    }
    t = Math.max(0, Math.min(1, t));
    for (let i = 0; i < this.stops.length - 1; i++) {
      const a = this.stops[i];
      const b = this.stops[i + 1];
      if (t >= a.t && t <= b.t) {
        const k = (t - a.t) / Math.max(0.0001, b.t - a.t);
        return [
          a.rgba[0] + (b.rgba[0] - a.rgba[0]) * k,
          a.rgba[1] + (b.rgba[1] - a.rgba[1]) * k,
          a.rgba[2] + (b.rgba[2] - a.rgba[2]) * k,
          a.rgba[3] + (b.rgba[3] - a.rgba[3]) * k,
        ];
      }
    }
    return this.stops[this.stops.length - 1].rgba;
  }
}

function installCanvasShim(): void {
  const docObj = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return {};
      const surface: PixelSurface = {
        width: 256,
        height: 256,
        data: new Uint8ClampedArray(256 * 256 * 4),
      };
      const resize = (w: number, h: number) => {
        surface.width = w;
        surface.height = h;
        surface.data = new Uint8ClampedArray(w * h * 4);
      };
      let fillStyle: string | ShimGradient = '#000000';
      let strokeStyle = '#ffffff';
      let lineWidth = 1;
      let globalAlpha = 1;
      let font = '700 24px sans-serif';
      let ellipseBox: [number, number, number, number] | null = null;

      const blendPixel = (px: number, py: number, rgba: [number, number, number, number]) => {
        if (px < 0 || py < 0 || px >= surface.width || py >= surface.height) return;
        const a = (rgba[3] / 255) * globalAlpha;
        if (a <= 0.001) return;
        const idx = (py * surface.width + px) * 4;
        const inv = 1 - a;
        surface.data[idx] = Math.round(surface.data[idx] * inv + rgba[0] * a);
        surface.data[idx + 1] = Math.round(surface.data[idx + 1] * inv + rgba[1] * a);
        surface.data[idx + 2] = Math.round(surface.data[idx + 2] * inv + rgba[2] * a);
        surface.data[idx + 3] = Math.min(255, Math.round(surface.data[idx + 3] * inv + 255 * a));
      };

      const ctx = {
        set fillStyle(v: string | ShimGradient) {
          fillStyle = v;
        },
        get fillStyle() {
          return fillStyle;
        },
        set strokeStyle(v: string) {
          strokeStyle = v;
        },
        set lineWidth(v: number) {
          lineWidth = v;
        },
        set globalAlpha(v: number) {
          globalAlpha = v;
        },
        set font(v: string) {
          font = v;
        },
        set textBaseline(_v: string) {},
        clearRect(x: number, y: number, w: number, h: number) {
          const x0 = Math.max(0, Math.floor(x));
          const y0 = Math.max(0, Math.floor(y));
          const x1 = Math.min(surface.width, Math.ceil(x + w));
          const y1 = Math.min(surface.height, Math.ceil(y + h));
          for (let py = y0; py < y1; py++) {
            for (let px = x0; px < x1; px++) {
              const idx = (py * surface.width + px) * 4;
              surface.data[idx] = 0;
              surface.data[idx + 1] = 0;
              surface.data[idx + 2] = 0;
              surface.data[idx + 3] = 0;
            }
          }
        },
        fillRect(x: number, y: number, w: number, h: number) {
          const x0 = Math.max(0, Math.floor(x));
          const y0 = Math.max(0, Math.floor(y));
          const x1 = Math.min(surface.width, Math.ceil(x + w));
          const y1 = Math.min(surface.height, Math.ceil(y + h));
          if (typeof fillStyle === 'string') {
            const c = parseCssColor(fillStyle);
            for (let py = y0; py < y1; py++) {
              for (let px = x0; px < x1; px++) blendPixel(px, py, c);
            }
          } else {
            for (let py = y0; py < y1; py++) {
              for (let px = x0; px < x1; px++) blendPixel(px, py, fillStyle.sample(px, py));
            }
          }
        },
        strokeRect(x: number, y: number, w: number, h: number) {
          const prev = fillStyle;
          fillStyle = strokeStyle;
          const lw = Math.max(1, Math.round(lineWidth));
          ctx.fillRect(x, y, w, lw);
          ctx.fillRect(x, y + h - lw, w, lw);
          ctx.fillRect(x, y, lw, h);
          ctx.fillRect(x + w - lw, y, lw, h);
          fillStyle = prev;
        },
        createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
          return new ShimGradient('linear', [x0, y0, x1, y1]);
        },
        createRadialGradient(x0: number, y0: number, r0: number, _x1: number, _y1: number, r1: number) {
          return new ShimGradient('radial', [x0, y0, r0, r1]);
        },
        beginPath() {
          ellipseBox = null;
        },
        ellipse(cx: number, cy: number, rx: number, ry: number) {
          ellipseBox = [cx, cy, rx, ry];
        },
        fill() {
          if (!ellipseBox) return;
          const [cx, cy, rx, ry] = ellipseBox;
          const x0 = Math.max(0, Math.floor(cx - rx));
          const x1 = Math.min(surface.width, Math.ceil(cx + rx));
          const y0 = Math.max(0, Math.floor(cy - ry));
          const y1 = Math.min(surface.height, Math.ceil(cy + ry));
          for (let py = y0; py < y1; py++) {
            for (let px = x0; px < x1; px++) {
              const dx = (px - cx) / Math.max(1, rx);
              const dy = (py - cy) / Math.max(1, ry);
              if (dx * dx + dy * dy <= 1) {
                const c = typeof fillStyle === 'string' ? parseCssColor(fillStyle) : fillStyle.sample(px, py);
                blendPixel(px, py, c);
              }
            }
          }
        },
        fillText(text: string, x: number, y: number) {
          const m = /(\d+)px/.exec(font);
          const pxH = m ? Number(m[1]) : 28;
          const scale = Math.max(2, Math.round(pxH / 7));
          const c = typeof fillStyle === 'string' ? parseCssColor(fillStyle) : [255, 255, 255, 255] as [number, number, number, number];
          const upper = text.toUpperCase();
          let curX = Math.round(x);
          const topY = Math.round(y - (7 * scale) * 0.5);
          for (const ch of upper) {
            const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
            for (let gy = 0; gy < 7; gy++) {
              for (let gx = 0; gx < 5; gx++) {
                if (glyph[gy][gx] === '1') {
                  for (let sy = 0; sy < scale; sy++) {
                    for (let sx = 0; sx < scale; sx++) {
                      blendPixel(curX + gx * scale + sx, topY + gy * scale + sy, c);
                    }
                  }
                }
              }
            }
            curX += 6 * scale;
          }
        },
      };

      const canvasEl = {
        get width() {
          return surface.width;
        },
        set width(v: number) {
          resize(v, surface.height);
        },
        get height() {
          return surface.height;
        },
        set height(v: number) {
          resize(surface.width, v);
        },
        get __surface() {
          return surface;
        },
        getContext: () => ctx,
      };
      return canvasEl;
    },
  };
  (globalThis as unknown as Record<string, unknown>).document = docObj;
}

// ---------------------------------------------------------------------------
// 2. PNG Encoder & Textured City Rasterizer
// ---------------------------------------------------------------------------
function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.subarray(y * width * 4, (y + 1) * width * 4).forEach((v, i) => {
      raw[rowStart + 1 + i] = v;
    });
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

interface TexInfo {
  surface: PixelSurface;
  repX: number;
  repY: number;
  clamp: boolean;
}

function getTexInfo(tex: THREE.Texture | null | undefined): TexInfo | null {
  if (!tex || !tex.image) return null;
  const img = tex.image as { __surface?: PixelSurface };
  if (!img.__surface) return null;
  return {
    surface: img.__surface,
    repX: tex.repeat.x,
    repY: tex.repeat.y,
    clamp: tex.wrapS === THREE.ClampToEdgeWrapping,
  };
}

function sampleTex(info: TexInfo, u: number, v: number): [number, number, number, number] {
  let su = u * info.repX;
  let sv = (1 - v) * info.repY;
  if (info.clamp) {
    su = Math.max(0, Math.min(0.9999, su));
    sv = Math.max(0, Math.min(0.9999, sv));
  } else {
    su = su - Math.floor(su);
    sv = sv - Math.floor(sv);
  }
  const px = Math.min(info.surface.width - 1, Math.max(0, Math.floor(su * info.surface.width)));
  const py = Math.min(info.surface.height - 1, Math.max(0, Math.floor(sv * info.surface.height)));
  const idx = (py * info.surface.width + px) * 4;
  const d = info.surface.data;
  return [d[idx] / 255, d[idx + 1] / 255, d[idx + 2] / 255, d[idx + 3] / 255];
}

interface CityTri {
  ax: number; ay: number; az: number; ua: number; va: number;
  bx: number; by: number; bz: number; ub: number; vb: number;
  cx: number; cy: number; cz: number; uc: number; vc: number;
  nx: number; ny: number; nz: number;
  r: number; g: number; b: number;
  emR: number; emG: number; emB: number;
  mapInfo: TexInfo | null;
  emMapInfo: TexInfo | null;
  transparent: boolean;
  opacity: number;
  doubleSided: boolean;
  isRoad: boolean;
  additive: boolean;
}

function extractCityScene(scene: THREE.Scene): {
  tris: CityTri[];
  meshCount: number;
  instancedMeshCount: number;
  totalInstances: number;
} {
  scene.updateMatrixWorld(true);
  const tris: CityTri[] = [];
  let meshCount = 0;
  let instancedMeshCount = 0;
  let totalInstances = 0;

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const instMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const instColor = new THREE.Color();

  const pushGeometry = (
    geo: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial,
    xform: THREE.Matrix4,
    colorMult: THREE.Color,
  ) => {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const idx = geo.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;

    const baseCol = mat.color ?? new THREE.Color(0xffffff);
    const r = baseCol.r * colorMult.r;
    const g = baseCol.g * colorMult.g;
    const b = baseCol.b * colorMult.b;

    const em = mat.emissive ?? new THREE.Color(0x000000);
    const emInt = mat.emissiveIntensity ?? 0;
    const mapInfo = getTexInfo(mat.map);
    const emMapInfo = getTexInfo(mat.emissiveMap);

    const isWetRoad = mat.customProgramCacheKey?.() === 'wet_asphalt_reflection_v2';
    const isRoad = isWetRoad && !mat.transparent;
    const additive = mat.blending === THREE.AdditiveBlending;

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      pA.fromBufferAttribute(pos, i0).applyMatrix4(xform);
      pB.fromBufferAttribute(pos, i1).applyMatrix4(xform);
      pC.fromBufferAttribute(pos, i2).applyMatrix4(xform);

      ab.subVectors(pB, pA);
      ac.subVectors(pC, pA);
      nrm.crossVectors(ab, ac).normalize();

      tris.push({
        ax: pA.x, ay: pA.y, az: pA.z,
        ua: uv ? uv.getX(i0) : 0, va: uv ? uv.getY(i0) : 0,
        bx: pB.x, by: pB.y, bz: pB.z,
        ub: uv ? uv.getX(i1) : 0, vb: uv ? uv.getY(i1) : 0,
        cx: pC.x, cy: pC.y, cz: pC.z,
        uc: uv ? uv.getX(i2) : 0, vc: uv ? uv.getY(i2) : 0,
        nx: nrm.x, ny: nrm.y, nz: nrm.z,
        r, g, b,
        emR: em.r * emInt,
        emG: em.g * emInt,
        emB: em.b * emInt,
        mapInfo,
        emMapInfo,
        transparent: Boolean(mat.transparent),
        opacity: mat.transparent ? (mat.opacity ?? 1) : 1,
        doubleSided: mat.side === THREE.DoubleSide,
        isRoad: isRoad && Math.abs(nrm.y) > 0.9 && Math.abs(pA.y) < 0.35,
        additive,
      });
    }
  };

  scene.traverse((obj) => {
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh && inst.visible) {
      instancedMeshCount++;
      totalInstances += inst.count;
      const mat = inst.material as THREE.MeshStandardMaterial;
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(inst.matrixWorld, instMat);
        if (inst.instanceColor) {
          inst.getColorAt(i, instColor);
        } else {
          instColor.setRGB(1, 1, 1);
        }
        pushGeometry(inst.geometry, mat, worldMat, instColor);
      }
      return;
    }

    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && !inst.isInstancedMesh && mesh.visible) {
      // Skip giant 960m sky sphere in CPU triangle rasterizer (sampled analytically instead)
      if ((mesh.geometry as THREE.SphereGeometry).type === 'SphereGeometry' && mesh.material instanceof THREE.ShaderMaterial) {
        return;
      }
      meshCount++;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      instColor.setRGB(1, 1, 1);
      pushGeometry(mesh.geometry, mat, mesh.matrixWorld, instColor);
    }
  });

  return { tris, meshCount, instancedMeshCount, totalInstances };
}

interface FxRenderOptions {
  bigBudget: boolean;
  carPos?: THREE.Vector3;
  carYaw?: number;
  skyPhase?: number;
  rainIntensity?: number;
}

function hash21Cpu(x: number, y: number): number {
  const px = (x * 234.34) % 1;
  const py = (y * 435.345) % 1;
  const d = px * (px + 34.23) + py * (py + 34.23);
  const v = (px + d) * (py + d);
  return v - Math.floor(v);
}

function noise2DCpu(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash21Cpu(ix, iy);
  const b = hash21Cpu(ix + 1, iy);
  const c = hash21Cpu(ix, iy + 1);
  const d = hash21Cpu(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbmCpu(x: number, y: number): number {
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 4; i++) {
    v += a * noise2DCpu(x, y);
    const nx = x * 0.8 + y * 0.6;
    const ny = -x * 0.6 + y * 0.8;
    x = nx * 2.04;
    y = ny * 2.04;
    a *= 0.5;
  }
  return v;
}

function lightStreakCpu(
  fx: number,
  fz: number,
  lx: number,
  lz: number,
  cdx: number,
  cdz: number,
  wTight: number,
  lenSpread: number,
): number {
  const dx = fx - lx;
  const dz = fz - lz;
  const along = dx * cdx + dz * cdz;
  const ax = dx - cdx * along;
  const az = dz - cdz * along;
  const acrossSq = ax * ax + az * az;
  return Math.exp(-Math.abs(along) * lenSpread) * Math.exp(-acrossSq * wTight);
}

function renderCityBuffer(
  tris: CityTri[],
  width: number,
  height: number,
  camPos: THREE.Vector3,
  camTarget: THREE.Vector3,
  camUp: THREE.Vector3,
  fovDeg: number,
  fogDensity: number,
  opts: FxRenderOptions = { bigBudget: false },
): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const hdrR = new Float32Array(width * height);
  const hdrG = new Float32Array(width * height);
  const hdrB = new Float32Array(width * height);
  const glowR = new Float32Array(width * height);
  const glowG = new Float32Array(width * height);
  const glowB = new Float32Array(width * height);
  const zBuf = new Float32Array(width * height);
  zBuf.fill(Infinity);

  const cam = new THREE.PerspectiveCamera(fovDeg, width / height, 0.5, 2800);
  cam.up.copy(camUp);
  cam.position.copy(camPos);
  cam.lookAt(camTarget);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();

  const camFwd = new THREE.Vector3().subVectors(camTarget, camPos).normalize();
  const camRight = new THREE.Vector3().crossVectors(camFwd, camUp).normalize();
  const camRealUp = new THREE.Vector3().crossVectors(camRight, camFwd).normalize();
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const aspect = width / height;

  const skyPhase = opts.skyPhase ?? 1.85;
  const rainInt = opts.rainIntensity ?? 0.85;

  // Sky backdrop: flat baseline vs evolving twilight-storm sky + moving FBM clouds
  for (let y = 0; y < height; y++) {
    const ndcY = 1 - (2 * (y + 0.5)) / height;
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!opts.bigBudget) {
        const t = y / height;
        hdrR[idx] = 0.024 + t * 0.03;
        hdrG[idx] = 0.035 + t * 0.045;
        hdrB[idx] = 0.075 + t * 0.095;
        continue;
      }

      const ndcX = (2 * (x + 0.5)) / width - 1;
      const rx = camFwd.x + camRight.x * ndcX * tanHalfFov * aspect + camRealUp.x * ndcY * tanHalfFov;
      const ry = camFwd.y + camRight.y * ndcX * tanHalfFov * aspect + camRealUp.y * ndcY * tanHalfFov;
      const rz = camFwd.z + camRight.z * ndcX * tanHalfFov * aspect + camRealUp.z * ndcY * tanHalfFov;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      const dx = rx / rLen;
      const dy = Math.max(0, ry / rLen);
      const dz = rz / rLen;

      // Blend Violet Dusk & Teal Storm palette
      const zenR = 0.032, zenG = 0.03, zenB = 0.095;
      const horR = 0.21, horG = 0.095, horB = 0.285;
      const hPow = Math.pow(dy, 0.56);
      let sr = horR + (zenR - horR) * hPow;
      let sg = horG + (zenG - horG) * hPow;
      let sb = horB + (zenB - horB) * hPow;

      // Drifting FBM storm clouds backlit by city neon glow
      const cu = dx / (Math.max(dy, 0.07) + 0.14);
      const cv = dz / (Math.max(dy, 0.07) + 0.14);
      const c1 = fbmCpu(cu * 1.65 + skyPhase * 0.7, cv * 1.65 + 1.2);
      const c2 = fbmCpu(cu * 3.1 - skyPhase * 0.35 + 4.3, cv * 3.1 + 2.1);
      const cDens = Math.max(0, Math.min(1, (c1 * 0.7 + c2 * 0.35 - 0.31) / 0.44));
      const rim = Math.max(0, Math.min(1, (c1 - c2 * 0.4 - 0.18) / 0.52));
      const cloudR = 0.035 + (horR * 1.45 + 0.32) * rim;
      const cloudG = 0.048 + (horG * 1.35 + 0.24) * rim;
      const cloudB = 0.095 + (horB * 1.45 + 0.38) * rim;
      const cMask = cDens * Math.min(1, dy / 0.18);
      sr = sr * (1 - cMask * 0.85) + cloudR * (cMask * 0.85);
      sg = sg * (1 - cMask * 0.85) + cloudG * (cMask * 0.85);
      sb = sb * (1 - cMask * 0.85) + cloudB * (cMask * 0.85);

      const horGlow = Math.pow(1 - dy, 4.2) * 0.42;
      hdrR[idx] = sr + horR * horGlow;
      hdrG[idx] = sg + horG * horGlow;
      hdrB[idx] = sb + horB * horGlow;
    }
  }

  const viewProj = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const m = viewProj.elements;

  const proj = (px: number, py: number, pz: number): [number, number, number, number] => [
    m[0] * px + m[4] * py + m[8] * pz + m[12],
    m[1] * px + m[5] * py + m[9] * pz + m[13],
    m[2] * px + m[6] * py + m[10] * pz + m[14],
    m[3] * px + m[7] * py + m[11] * pz + m[15],
  ];

  interface ClipVert {
    x: number; y: number; z: number; w: number;
    u: number; v: number;
    wx: number; wy: number; wz: number;
  }

  const clipPolyNear = (verts: ClipVert[], nearW = 0.4): ClipVert[] => {
    const out: ClipVert[] = [];
    for (let i = 0; i < verts.length; i++) {
      const curr = verts[i];
      const prev = verts[(i + verts.length - 1) % verts.length];
      const cIn = curr.w >= nearW;
      const pIn = prev.w >= nearW;
      if (cIn !== pIn) {
        const t = (nearW - prev.w) / (curr.w - prev.w);
        out.push({
          x: prev.x + (curr.x - prev.x) * t,
          y: prev.y + (curr.y - prev.y) * t,
          z: prev.z + (curr.z - prev.z) * t,
          w: nearW,
          u: prev.u + (curr.u - prev.u) * t,
          v: prev.v + (curr.v - prev.v) * t,
          wx: prev.wx + (curr.wx - prev.wx) * t,
          wy: prev.wy + (curr.wy - prev.wy) * t,
          wz: prev.wz + (curr.wz - prev.wz) * t,
        });
      }
      if (cIn) out.push(curr);
    }
    return out;
  };

  const lightDir = new THREE.Vector3(0.45, 0.85, 0.35).normalize();
  const fogR = opts.bigBudget ? 0.085 : 0.024;
  const fogG = opts.bigBudget ? 0.068 : 0.036;
  const fogB = opts.bigBudget ? 0.145 : 0.072;

  const carPos = opts.carPos ?? new THREE.Vector3(0, -100, 0);
  const carYaw = opts.carYaw ?? 0;
  const carFwdX = Math.sin(carYaw);
  const carFwdZ = Math.cos(carYaw);
  const carRightX = Math.cos(carYaw);
  const carRightZ = -Math.sin(carYaw);

  const ordered = [...tris.filter((t) => !t.transparent), ...tris.filter((t) => t.transparent)];

  const rasterTri = (
    v0: ClipVert,
    v1: ClipVert,
    v2: ClipVert,
    tri: CityTri,
    lightAmt: number,
  ) => {
    const sx0 = (v0.x / v0.w * 0.5 + 0.5) * width;
    const sy0 = (-v0.y / v0.w * 0.5 + 0.5) * height;
    const sz0 = v0.z / v0.w;
    const invW0 = 1 / v0.w;

    const sx1 = (v1.x / v1.w * 0.5 + 0.5) * width;
    const sy1 = (-v1.y / v1.w * 0.5 + 0.5) * height;
    const sz1 = v1.z / v1.w;
    const invW1 = 1 / v1.w;

    const sx2 = (v2.x / v2.w * 0.5 + 0.5) * width;
    const sy2 = (-v2.y / v2.w * 0.5 + 0.5) * height;
    const sz2 = v2.z / v2.w;
    const invW2 = 1 / v2.w;

    const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
    const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(sy0, sy1, sy2)));
    if (minX > maxX || minY > maxY) return;

    const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area) < 0.001) return;
    const invArea = 1 / area;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((sx1 - sx0) * (py + 0.5 - sy0) - (sy1 - sy0) * (px + 0.5 - sx0)) * invArea;
        const w1 = ((sx2 - sx1) * (py + 0.5 - sy1) - (sy2 - sy1) * (px + 0.5 - sx1)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;

        const z = w1 * sz0 + w2 * sz1 + w0 * sz2;
        const idx = py * width + px;
        if (z < -1 || z > 1 || z >= zBuf[idx]) continue;

        const invW = w1 * invW0 + w2 * invW1 + w0 * invW2;
        const u = (w1 * v0.u * invW0 + w2 * v1.u * invW1 + w0 * v2.u * invW2) / invW;
        const v = (w1 * v0.v * invW0 + w2 * v1.v * invW1 + w0 * v2.v * invW2) / invW;
        const wx = (w1 * v0.wx * invW0 + w2 * v1.wx * invW1 + w0 * v2.wx * invW2) / invW;
        const wy = (w1 * v0.wy * invW0 + w2 * v1.wy * invW1 + w0 * v2.wy * invW2) / invW;
        const wz = (w1 * v0.wz * invW0 + w2 * v1.wz * invW1 + w0 * v2.wz * invW2) / invW;

        let ar = tri.r;
        let ag = tri.g;
        let ab = tri.b;
        let alpha = tri.opacity;

        if (tri.mapInfo) {
          const texel = sampleTex(tri.mapInfo, u, v);
          ar *= texel[0];
          ag *= texel[1];
          ab *= texel[2];
          if (tri.transparent) alpha *= texel[3];
        }
        if (tri.transparent && alpha < 0.08) continue;

        let er = tri.emR;
        let eg = tri.emG;
        let eb = tri.emB;
        if (tri.emMapInfo) {
          const emT = sampleTex(tri.emMapInfo, u, v);
          er *= emT[0];
          eg *= emT[1];
          eb *= emT[2];
        }

        // BEFORE baseline keeps lights flatter; AFTER boosts emissives + wet reflections + soft shadow
        if (!opts.bigBudget) {
          er *= 0.55;
          eg *= 0.55;
          eb *= 0.55;
        } else {
          // Soft shadow under the car on asphalt
          if (tri.isRoad && opts.carPos) {
            const dxS = wx - (carPos.x - 0.9);
            const dzS = wz - (carPos.z - 0.6);
            const projF = dxS * carFwdX + dzS * carFwdZ;
            const projR = dxS * carRightX + dzS * carRightZ;
            const ell = (projF * projF) / 7.2 + (projR * projR) / 2.2;
            const sh = 1 - 0.68 * Math.exp(-ell * 1.4);
            ar *= sh;
            ag *= sh;
            ab *= sh;

            // Wet road reflections of neon signs & car tail lights
            const camToX = wx - camPos.x;
            const camToZ = wz - camPos.z;
            const cDist = Math.max(1, Math.hypot(camToX, camToZ));
            const vdX = camToX / cDist;
            const vdZ = camToZ / cDist;
            const fresnel = 0.32 + 0.68 * Math.pow(1 - Math.min(1, Math.abs(camPos.y - wy) / cDist), 2.1);
            const ripple = 0.78 + 0.36 * Math.sin(wx * 2.2 + wz * 2.4);

            // Tail lights & brake reflection streaks behind car
            const tailLX = carPos.x - carFwdX * 2.15 + carRightX * 0.68;
            const tailLZ = carPos.z - carFwdZ * 2.15 + carRightZ * 0.68;
            const tailRX = carPos.x - carFwdX * 2.15 - carRightX * 0.68;
            const tailRZ = carPos.z - carFwdZ * 2.15 - carRightZ * 0.68;
            const tStr =
              (lightStreakCpu(wx, wz, tailLX, tailLZ, vdX, vdZ, 2.4, 0.085) +
                lightStreakCpu(wx, wz, tailRX, tailRZ, vdX, vdZ, 2.4, 0.085)) *
              2.6;
            er += 1.25 * tStr * fresnel * ripple;
            eg += 0.1 * tStr * fresnel * ripple;
            eb += 0.22 * tStr * fresnel * ripple;

            // Headlight wet pool
            const headLX = carPos.x + carFwdX * 2.3 + carRightX * 0.64;
            const headLZ = carPos.z + carFwdZ * 2.3 + carRightZ * 0.64;
            const headRX = carPos.x + carFwdX * 2.3 - carRightX * 0.64;
            const headRZ = carPos.z + carFwdZ * 2.3 - carRightZ * 0.64;
            const hStr =
              lightStreakCpu(wx, wz, headLX, headLZ, carFwdX, carFwdZ, 0.85, 0.06) +
              lightStreakCpu(wx, wz, headRX, headRZ, carFwdX, carFwdZ, 0.85, 0.06);
            er += 0.72 * hStr * fresnel * ripple;
            eg += 0.92 * hStr * fresnel * ripple;
            eb += 1.15 * hStr * fresnel * ripple;

            // District Neon Shop Signs & Boulevard Streetlamp Wet Reflections
            const bx = Math.abs((((wx + 75) % 150) + 150) % 150 - 75);
            const bz = Math.abs((((wz + 75) % 150) + 150) % 150 - 75);
            const curbX = Math.exp(-Math.pow(Math.abs(bx - 13.5) * 0.19, 2));
            const curbZ = Math.exp(-Math.pow(Math.abs(bz - 13.5) * 0.19, 2));
            const sPulse = 0.55 + 0.45 * Math.sin(wx * 0.19 + wz * 0.17);
            const puddleNoise = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(wx * 0.31 + wz * 0.12) * Math.cos(wz * 0.39 - wx * 0.11));
            const dFade = Math.exp(-cDist * 0.0024);
            let nr = 0.15, ng = 0.72, nb = 1.0;
            if (wx >= 225) {
              nr = 1.0; ng = 0.62; nb = 0.18;
            } else if (wz >= 75) {
              const synthCyan = Math.max(0, Math.sin(wx * 0.14));
              nr = 1.0 - synthCyan * 0.75;
              ng = 0.22 + sPulse * 0.45 + synthCyan * 0.48;
              nb = 0.58 + synthCyan * 0.42;
            }
            const neonRef =
              Math.max(curbX, curbZ) *
              (0.38 + 0.62 * sPulse) *
              fresnel *
              dFade *
              ripple *
              puddleNoise *
              (0.65 + rainInt * 0.4);
            er += nr * neonRef * 1.45;
            eg += ng * neonRef * 1.45;
            eb += nb * neonRef * 1.45;

            // Subtle sky/cloud sheen in the center puddle strip
            const puddleCenter = Math.exp(-Math.min(bx, bz) * 0.09) * puddleNoise * fresnel;
            er += 0.12 * puddleCenter;
            eg += 0.09 * puddleCenter;
            eb += 0.22 * puddleCenter;
          }
        }

        const dist = 1 / Math.max(0.0005, invW);
        const fogFactor = 1 - Math.exp(-Math.pow(dist * fogDensity, 2));

        let cr = ar * lightAmt + er * 0.9;
        let cg = ag * lightAmt + eg * 0.9;
        let cb = ab * lightAmt + eb * 0.9;

        // Subtle volumetric canyon fog between buildings in AFTER mode
        let extraMist = 0;
        if (opts.bigBudget) {
          const lowMist = Math.exp(-Math.max(0, wy - 2) * 0.085);
          const distMist = 1 - Math.exp(-Math.max(0, dist - 22) * 0.011);
          extraMist = lowMist * distMist * 0.36;
        }
        const totalFog = Math.min(0.95, fogFactor + extraMist);

        cr = cr * (1 - totalFog) + fogR * totalFog;
        cg = cg * (1 - totalFog) + fogG * totalFog;
        cb = cb * (1 - totalFog) + fogB * totalFog;

        if (!tri.transparent) {
          zBuf[idx] = z;
          hdrR[idx] = cr;
          hdrG[idx] = cg;
          hdrB[idx] = cb;
          if (opts.bigBudget) {
            const lum = Math.max(er, eg, eb);
            if (lum > 0.75) {
              glowR[idx] = Math.min(3.0, er * 0.55);
              glowG[idx] = Math.min(3.0, eg * 0.55);
              glowB[idx] = Math.min(3.0, eb * 0.55);
            }
          }
        } else if (tri.additive) {
          if (opts.bigBudget) {
            hdrR[idx] += cr * alpha;
            hdrG[idx] += cg * alpha;
            hdrB[idx] += cb * alpha;
            glowR[idx] += cr * alpha * 0.45;
            glowG[idx] += cg * alpha * 0.45;
            glowB[idx] += cb * alpha * 0.45;
          }
        } else {
          hdrR[idx] = hdrR[idx] * (1 - alpha) + cr * alpha;
          hdrG[idx] = hdrG[idx] * (1 - alpha) + cg * alpha;
          hdrB[idx] = hdrB[idx] * (1 - alpha) + cb * alpha;
        }
      }
    }
  };

  for (const tri of ordered) {
    const [axc, ayc, azc, aw] = proj(tri.ax, tri.ay, tri.az);
    const [bxc, byc, bzc, bw] = proj(tri.bx, tri.by, tri.bz);
    const [cxc, cyc, czc, cw] = proj(tri.cx, tri.cy, tri.cz);

    if (aw <= 0.4 && bw <= 0.4 && cw <= 0.4) continue;

    const ndl = Math.max(0, tri.nx * lightDir.x + tri.ny * lightDir.y + tri.nz * lightDir.z);
    const lightAmt = 0.45 + ndl * 0.68;

    if (aw >= 0.4 && bw >= 0.4 && cw >= 0.4) {
      rasterTri(
        { x: axc, y: ayc, z: azc, w: aw, u: tri.ua, v: tri.va, wx: tri.ax, wy: tri.ay, wz: tri.az },
        { x: bxc, y: byc, z: bzc, w: bw, u: tri.ub, v: tri.vb, wx: tri.bx, wy: tri.by, wz: tri.bz },
        { x: cxc, y: cyc, z: czc, w: cw, u: tri.uc, v: tri.vc, wx: tri.cx, wy: tri.cy, wz: tri.cz },
        tri,
        lightAmt,
      );
    } else {
      const clipped = clipPolyNear([
        { x: axc, y: ayc, z: azc, w: aw, u: tri.ua, v: tri.va, wx: tri.ax, wy: tri.ay, wz: tri.az },
        { x: bxc, y: byc, z: bzc, w: bw, u: tri.ub, v: tri.vb, wx: tri.bx, wy: tri.by, wz: tri.bz },
        { x: cxc, y: cyc, z: czc, w: cw, u: tri.uc, v: tri.vc, wx: tri.cx, wy: tri.cy, wz: tri.cz },
      ]);
      for (let i = 1; i + 1 < clipped.length; i++) {
        rasterTri(clipped[0], clipped[i], clipped[i + 1], tri, lightAmt);
      }
    }
  }

  // Post-FX for AFTER mode: Screen-space Bloom glow + Crosswind Heavy Rain + Radial Edge Speed Blur
  if (opts.bigBudget) {
    // 1. Separable box bloom blur over emissive/bright pixels
    const tmpR = new Float32Array(width * height);
    const tmpG = new Float32Array(width * height);
    const tmpB = new Float32Array(width * height);
    const rad = 7;
    const invWin = 1 / (rad * 2 + 1);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sr = 0, sg = 0, sb = 0;
        for (let k = -rad; k <= rad; k++) {
          const sx = Math.min(width - 1, Math.max(0, x + k));
          const sIdx = y * width + sx;
          sr += glowR[sIdx];
          sg += glowG[sIdx];
          sb += glowB[sIdx];
        }
        const idx = y * width + x;
        tmpR[idx] = sr * invWin;
        tmpG[idx] = sg * invWin;
        tmpB[idx] = sb * invWin;
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sr = 0, sg = 0, sb = 0;
        for (let k = -rad; k <= rad; k++) {
          const sy = Math.min(height - 1, Math.max(0, y + k));
          const sIdx = sy * width + x;
          sr += tmpR[sIdx];
          sg += tmpG[sIdx];
          sb += tmpB[sIdx];
        }
        const idx = y * width + x;
        hdrR[idx] += sr * invWin * 0.92;
        hdrG[idx] += sg * invWin * 0.92;
        hdrB[idx] += sb * invWin * 0.92;
      }
    }

    // 2. Crisp foreground-to-midground diagonal rain streaks
    for (let r = 0; r < 240; r++) {
      const rx = ((r * 197 + 31) % width);
      const ry = ((r * 131 + 17) % height);
      const len = 14 + (r % 18);
      const alpha = 0.18 + (r % 5) * 0.05;
      for (let s = 0; s < len; s++) {
        const px = Math.round(rx - s * 0.14);
        const py = Math.round(ry + s);
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const idx = py * width + px;
        hdrR[idx] += 0.58 * alpha;
        hdrG[idx] += 0.82 * alpha;
        hdrB[idx] += 1.0 * alpha;
      }
    }

    // 3. Radial edge speed blur (same kernel as SpeedBlurShader)
    const srcR = new Float32Array(hdrR);
    const srcG = new Float32Array(hdrG);
    const srcB = new Float32Array(hdrB);
    for (let y = 0; y < height; y++) {
      const v = (y + 0.5) / height;
      const dy = v - 0.48;
      for (let x = 0; x < width; x++) {
        const u = (x + 0.5) / width;
        const dx = u - 0.5;
        const dist = Math.hypot(dx, dy);
        if (dist <= 0.19) continue;
        const edge = Math.min(1, (dist - 0.19) / 0.55) * 0.44;
        const stepX = dx * edge * 0.032 * width;
        const stepY = dy * edge * 0.032 * height;
        let ar = srcR[y * width + x];
        let ag = srcG[y * width + x];
        let ab = srcB[y * width + x];
        for (let t = 1; t <= 4; t++) {
          const k = t * 0.42;
          const sx = Math.min(width - 1, Math.max(0, Math.round(x - stepX * k)));
          const sy = Math.min(height - 1, Math.max(0, Math.round(y - stepY * k)));
          const sIdx = sy * width + sx;
          ar += srcR[sIdx];
          ag += srcG[sIdx];
          ab += srcB[sIdx];
        }
        const idx = y * width + x;
        hdrR[idx] = ar / 5;
        hdrG[idx] = ag / 5;
        hdrB[idx] = ab / 5;
      }
    }
  }

  for (let i = 0; i < width * height; i++) {
    const cr = hdrR[i];
    const cg = hdrG[i];
    const cb = hdrB[i];
    const pIdx = i * 4;
    rgba[pIdx] = Math.min(255, Math.max(0, Math.round((cr / (1 + cr * 0.42)) * 255)));
    rgba[pIdx + 1] = Math.min(255, Math.max(0, Math.round((cg / (1 + cg * 0.42)) * 255)));
    rgba[pIdx + 2] = Math.min(255, Math.max(0, Math.round((cb / (1 + cb * 0.42)) * 255)));
    rgba[pIdx + 3] = 255;
  }

  return rgba;
}

function renderCityShot(
  tris: CityTri[],
  width: number,
  height: number,
  camPos: THREE.Vector3,
  camTarget: THREE.Vector3,
  camUp: THREE.Vector3,
  fovDeg: number,
  fogDensity: number,
  outPath: string,
): void {
  const rgba = renderCityBuffer(tris, width, height, camPos, camTarget, camUp, fovDeg, fogDensity, {
    bigBudget: false,
  });
  fs.writeFileSync(outPath, encodePng(width, height, rgba));
}

function drawRectOnRgba(
  rgba: Uint8Array,
  bufW: number,
  bufH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  col: [number, number, number, number],
): void {
  const a = col[3] / 255;
  const inv = 1 - a;
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(bufW, x + w);
  const y1 = Math.min(bufH, y + h);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const idx = (py * bufW + px) * 4;
      rgba[idx] = Math.round(rgba[idx] * inv + col[0] * a);
      rgba[idx + 1] = Math.round(rgba[idx + 1] * inv + col[1] * a);
      rgba[idx + 2] = Math.round(rgba[idx + 2] * inv + col[2] * a);
    }
  }
}

function drawTextOnRgba(
  rgba: Uint8Array,
  bufW: number,
  bufH: number,
  text: string,
  x: number,
  y: number,
  scale: number,
  col: [number, number, number],
): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] === '1') {
          drawRectOnRgba(rgba, bufW, bufH, cx + gx * scale, y + gy * scale, scale, scale, [
            col[0],
            col[1],
            col[2],
            255,
          ]);
        }
      }
    }
    cx += 6 * scale;
  }
}

// ---------------------------------------------------------------------------
// 3. Build City, Run CPU Update Benchmark & Render City + Before/After Views
// ---------------------------------------------------------------------------
installCanvasShim();

const scene = new THREE.Scene();
const carPos = new THREE.Vector3(-148, 0, 148.5);
const carYaw = Math.PI * 0.44;
const wetUniforms: WetShaderUniforms = {
  uTime: { value: 2.5 },
  uRainIntensity: { value: 0.92 },
  uFxEnabled: { value: 1 },
  uCarPos: { value: carPos.clone() },
  uCarFwd: { value: new THREE.Vector3(Math.sin(carYaw), 0, Math.cos(carYaw)) },
  uCarRight: { value: new THREE.Vector3(Math.cos(carYaw), 0, -Math.sin(carYaw)) },
  uBrakeGlow: { value: 1.0 },
};
const textures = createProceduralTextures(1);
const skyWeather = createSkyAndWeatherSystem(scene, textures.softGlowMap);
const city = buildCityWorld(scene, textures, wetUniforms);

// Add player Valkyrie RS braking on Akatsuki Neon Boulevard for the Before/After showcase
const valkyrieRig = buildCarModel(CAR_SPECS.valkyrie, textures.contactShadowMap, false);
valkyrieRig.root.position.copy(carPos);
valkyrieRig.root.rotation.set(0, carYaw, 0);
valkyrieRig.brakeLightMat.emissiveIntensity = 5.4;
for (const p of valkyrieRig.frontSteerPivots) p.rotation.y = -0.32;
scene.add(valkyrieRig.root);

// Advance city traffic & pedestrians so they are cleanly distributed in lanes & sidewalks
for (let step = 0; step < 60; step++) {
  city.update(0.05, step * 0.05);
  skyWeather.update(0.05, step * 0.05, 0.92, carPos.x, carPos.z, true);
}

// CPU Update Benchmarks for BEFORE (classic) and AFTER (big-budget weather/halos)
city.setFxEnabled(false);
const benchBeforeStart = performance.now();
for (let i = 0; i < 240; i++) {
  city.update(1 / 60, i / 60);
  skyWeather.update(1 / 60, i / 60, 0, carPos.x, carPos.z, false);
}
const benchBeforeMs = (performance.now() - benchBeforeStart) / 240;

city.setFxEnabled(true);
const benchAfterStart = performance.now();
for (let i = 0; i < 240; i++) {
  city.update(1 / 60, i / 60);
  skyWeather.update(1 / 60, i / 60, 0.92, carPos.x, carPos.z, true);
}
const benchAfterMs = (performance.now() - benchAfterStart) / 240;

const outDir = path.resolve('public/renders');
fs.mkdirSync(outDir, { recursive: true });

// Extract BEFORE scene (no lamp halos or mist sprites)
city.setFxEnabled(false);
skyWeather.update(0.016, 2.5, 0, carPos.x, carPos.z, false);
const beforeExtracted = extractCityScene(scene);

// Extract AFTER scene (with lamp halos & street-canyon mist sprites)
city.setFxEnabled(true);
skyWeather.update(0.016, 2.5, 0.92, carPos.x, carPos.z, true);
const afterExtracted = extractCityScene(scene);

// Keep original 4 city renders updated cleanly
renderCityShot(
  beforeExtracted.tris,
  960,
  540,
  new THREE.Vector3(60, 1480, 0),
  new THREE.Vector3(60, 0, 0),
  new THREE.Vector3(0, 0, -1),
  62,
  0.00015,
  path.join(outDir, 'city_topdown_map.png'),
);

renderCityShot(
  afterExtracted.tris,
  960,
  540,
  new THREE.Vector3(208, 7.2, -135),
  new THREE.Vector3(195, 16.0, -245),
  new THREE.Vector3(0, 1, 0),
  64,
  0.0014,
  path.join(outDir, 'street_kurogane.png'),
);

renderCityShot(
  afterExtracted.tris,
  960,
  540,
  new THREE.Vector3(-184, 5.2, 144),
  new THREE.Vector3(-75, 8.2, 152),
  new THREE.Vector3(0, 1, 0),
  66,
  0.0016,
  path.join(outDir, 'street_akatsuki.png'),
);

renderCityShot(
  afterExtracted.tris,
  960,
  540,
  new THREE.Vector3(165, 6.2, 155),
  new THREE.Vector3(295, 10.5, 148),
  new THREE.Vector3(0, 1, 0),
  64,
  0.0014,
  path.join(outDir, 'street_minato_bridge.png'),
);

// 5. Same-Street Side-by-Side BEFORE vs AFTER Comparison (1280x540 -> 640x540 + 640x540)
const compCamPos = new THREE.Vector3(-164, 3.6, 144.2);
const compCamTarget = new THREE.Vector3(-118, 4.4, 151.0);
const halfW = 640;
const compH = 540;

const beforeBuf = renderCityBuffer(
  beforeExtracted.tris,
  halfW,
  compH,
  compCamPos,
  compCamTarget,
  new THREE.Vector3(0, 1, 0),
  62,
  0.0011,
  { bigBudget: false, carPos, carYaw },
);

const afterBuf = renderCityBuffer(
  afterExtracted.tris,
  halfW,
  compH,
  compCamPos,
  compCamTarget,
  new THREE.Vector3(0, 1, 0),
  62,
  0.0021,
  { bigBudget: true, carPos, carYaw, skyPhase: 2.1, rainIntensity: 0.92 },
);

const compW = halfW * 2;
const compRgba = new Uint8Array(compW * compH * 4);
for (let y = 0; y < compH; y++) {
  const rowLeft = beforeBuf.subarray(y * halfW * 4, (y + 1) * halfW * 4);
  const rowRight = afterBuf.subarray(y * halfW * 4, (y + 1) * halfW * 4);
  compRgba.set(rowLeft, y * compW * 4);
  compRgba.set(rowRight, (y * compW + halfW) * 4);
}

// Crisp center divider + top badges
drawRectOnRgba(compRgba, compW, compH, halfW - 2, 0, 4, compH, [34, 211, 238, 255]);
drawRectOnRgba(compRgba, compW, compH, 14, 14, 236, 30, [8, 11, 18, 215]);
drawTextOnRgba(compRgba, compW, compH, 'BEFORE - CLASSIC', 24, 22, 2, [226, 232, 240]);
drawRectOnRgba(compRgba, compW, compH, halfW + 14, 14, 272, 30, [8, 11, 18, 215]);
drawTextOnRgba(compRgba, compW, compH, 'AFTER - FULL WEATHER FX', halfW + 24, 22, 2, [56, 189, 248]);

fs.writeFileSync(path.join(outDir, 'before_after_comparison.png'), encodePng(compW, compH, compRgba));

console.log(`CITY_BUILDING_KIT_PIECES=${city.buildingPieceCount}`);
console.log(`BEFORE_DRAW_CALLS=${beforeExtracted.instancedMeshCount + beforeExtracted.meshCount}`);
console.log(`AFTER_DRAW_CALLS=${afterExtracted.instancedMeshCount + afterExtracted.meshCount}`);
console.log(`BEFORE_INSTANCES=${beforeExtracted.totalInstances}`);
console.log(`AFTER_INSTANCES=${afterExtracted.totalInstances}`);
console.log(`TOTAL_TRIANGLES=${afterExtracted.tris.length}`);
console.log(`BEFORE_CPU_UPDATE_MS=${benchBeforeMs.toFixed(4)}`);
console.log(`AFTER_CPU_UPDATE_MS=${benchAfterMs.toFixed(4)}`);

valkyrieRig.dispose();
skyWeather.dispose();
city.dispose();
textures.dispose();

