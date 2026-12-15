import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  roadStripeMap: THREE.CanvasTexture;
  sideStreetMap: THREE.CanvasTexture;
  crosswalkMap: THREE.CanvasTexture;
  waterfallMap: THREE.CanvasTexture;
  kuroganeFacadeMap: THREE.CanvasTexture;
  kuroganeEmissiveMap: THREE.CanvasTexture;
  akatsukiFacadeMap: THREE.CanvasTexture;
  akatsukiEmissiveMap: THREE.CanvasTexture;
  minatoFacadeMap: THREE.CanvasTexture;
  minatoEmissiveMap: THREE.CanvasTexture;
  billboards: THREE.CanvasTexture[];
  shopSigns: THREE.CanvasTexture[];
  contactShadowMap: THREE.CanvasTexture;
  softGlowMap: THREE.CanvasTexture;
  skidMarkMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAniso: number): ProceduralTexturePack {
  const rand = seededRand(4207);

  // 1. Wet Asphalt Albedo (dark charcoal base so wet lanes stay readable)
  const [asphCanvas, asphCtx] = createCanvas(512, 512);
  asphCtx.fillStyle = '#07090f';
  asphCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 7 + Math.floor(rand() * 14);
    asphCtx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    asphCtx.fillRect(x, y, 2, 2);
  }
  const asphaltMap = finalizeTexture(asphCanvas, true, maxAniso, 64, 64);

  // 2. Wet Puddle Roughness Map (mostly matte-damp asphalt with localized smoother puddle pockets)
  const [roughCanvas, roughCtx] = createCanvas(512, 512);
  roughCtx.fillStyle = 'rgb(198, 198, 198)';
  roughCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 34; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const rx = 22 + rand() * 56;
    const ry = 14 + rand() * 44;
    const grad = roughCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgb(54, 54, 54)');
    grad.addColorStop(0.65, 'rgb(96, 96, 96)');
    grad.addColorStop(1, 'rgba(198, 198, 198, 0)');
    roughCtx.fillStyle = grad;
    roughCtx.beginPath();
    roughCtx.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    roughCtx.fill();
  }
  const asphaltRoughness = finalizeTexture(roughCanvas, false, maxAniso, 45, 45);

  // 3. 4-Lane Main Boulevard Texture (near-black asphalt + crisp lane lines & double yellow)
  const [laneCanvas, laneCtx] = createCanvas(256, 256);
  laneCtx.fillStyle = '#06080d';
  laneCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 7 + Math.floor(rand() * 12);
    laneCtx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    laneCtx.fillRect(x, y, 2, 2);
  }
  laneCtx.fillStyle = '#94a3b8';
  laneCtx.fillRect(10, 0, 5, 256);
  laneCtx.fillRect(241, 0, 5, 256);
  laneCtx.fillStyle = '#f59e0b';
  laneCtx.fillRect(122, 0, 4.5, 256);
  laneCtx.fillRect(129.5, 0, 4.5, 256);
  laneCtx.fillStyle = '#e2e8f0';
  for (let y = 16; y < 256; y += 64) {
    laneCtx.fillRect(65, y, 4, 34);
    laneCtx.fillRect(187, y, 4, 34);
  }
  const roadStripeMap = finalizeTexture(laneCanvas, true, maxAniso, 1, 1);

  // 3b. 2-Lane Side Street Texture
  const [sideCanvas, sideCtx] = createCanvas(128, 256);
  sideCtx.fillStyle = '#070a10';
  sideCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 7 + Math.floor(rand() * 12);
    sideCtx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    sideCtx.fillRect(rand() * 128, rand() * 256, 2, 2);
  }
  sideCtx.fillStyle = '#64748b';
  sideCtx.fillRect(6, 0, 3, 256);
  sideCtx.fillRect(119, 0, 3, 256);
  sideCtx.fillStyle = '#cbd5e1';
  for (let y = 12; y < 256; y += 48) {
    sideCtx.fillRect(62, y, 4, 24);
  }
  const sideStreetMap = finalizeTexture(sideCanvas, true, maxAniso, 1, 1);

  // 3c. Zebra Crosswalk Texture
  const [cwCanvas, cwCtx] = createCanvas(256, 64);
  cwCtx.clearRect(0, 0, 256, 64);
  cwCtx.fillStyle = 'rgba(241, 245, 249, 0.94)';
  for (let x = 14; x < 242; x += 24) {
    cwCtx.fillRect(x, 8, 12, 48);
  }
  const crosswalkMap = finalizeTexture(cwCanvas, true, maxAniso, 1, 1);
  crosswalkMap.wrapS = THREE.ClampToEdgeWrapping;
  crosswalkMap.wrapT = THREE.ClampToEdgeWrapping;

  // 3d. Cascading Waterfall Texture
  const [wfCanvas, wfCtx] = createCanvas(256, 256);
  const wfGrad = wfCtx.createLinearGradient(0, 0, 256, 0);
  wfGrad.addColorStop(0, '#0284c7');
  wfGrad.addColorStop(0.5, '#38bdf8');
  wfGrad.addColorStop(1, '#0284c7');
  wfCtx.fillStyle = wfGrad;
  wfCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 220; i++) {
    const sx = rand() * 256;
    const sy = rand() * 256;
    const h = 18 + rand() * 54;
    wfCtx.fillStyle = rand() < 0.45 ? 'rgba(224,242,254,0.68)' : 'rgba(14,165,233,0.45)';
    wfCtx.fillRect(sx, sy, 3 + rand() * 5, h);
  }
  const waterfallMap = finalizeTexture(wfCanvas, true, maxAniso, 2, 2);

  // 4. Kurogane Spire Core Facade
  const kuroganeFacade = makeBuildingFacade(
    512,
    512,
    '#0b101b',
    '#141e30',
    ['#38bdf8', '#22d3ee', '#bae6fd', '#60a5fa'],
    0.4,
    16,
    24,
    rand,
  );
  const kuroganeFacadeMap = finalizeTexture(kuroganeFacade.albedo, true, maxAniso, 1, 2);
  const kuroganeEmissiveMap = finalizeTexture(kuroganeFacade.emissive, true, maxAniso, 1, 2);

  // 5. Akatsuki Neon Market Facade
  const akatsukiFacade = makeBuildingFacade(
    512,
    512,
    '#120c18',
    '#1d1324',
    ['#f43f5e', '#fb923c', '#ec4899', '#fde047'],
    0.5,
    12,
    16,
    rand,
  );
  const akatsukiFacadeMap = finalizeTexture(akatsukiFacade.albedo, true, maxAniso, 1, 1.5);
  const akatsukiEmissiveMap = finalizeTexture(akatsukiFacade.emissive, true, maxAniso, 1, 1.5);

  // 6. Minato Industrial Warehouse Facade
  const minatoFacade = makeBuildingFacade(
    512,
    512,
    '#15191e',
    '#20262e',
    ['#f59e0b', '#a3e635', '#fed7aa'],
    0.22,
    8,
    10,
    rand,
  );
  const minatoFacadeMap = finalizeTexture(minatoFacade.albedo, true, maxAniso, 1, 1);
  const minatoEmissiveMap = finalizeTexture(minatoFacade.emissive, true, maxAniso, 1, 1);

  // 7. Overhead District Billboards
  const billboardSpecs: Array<{
    title: string;
    sub: string;
    bg: string;
    fg: string;
    accent: string;
  }> = [
    { title: 'AKATSUKI // 暁', sub: 'NIGHT MARKET ARCADE', bg: '#160718', fg: '#fb7185', accent: '#f59e0b' },
    { title: 'KUROGANE', sub: 'SPIRE FINANCIAL CORE', bg: '#051424', fg: '#22d3ee', accent: '#38bdf8' },
    { title: 'HYPERION', sub: 'TURBO SYNTHETICS', bg: '#110722', fg: '#c084fc', accent: '#22d3ee' },
    { title: 'RAIJIN 雷神', sub: 'MIDNIGHT MOTORWORKS', bg: '#190a14', fg: '#f43f5e', accent: '#e2e8f0' },
    { title: 'MINATO 04', sub: 'HARBOR FREIGHT SECTOR', bg: '#14170c', fg: '#a3e635', accent: '#f59e0b' },
    { title: 'DRIFT // ZONE', sub: 'WET ASPHALT SPEC', bg: '#09111e', fg: '#f59e0b', accent: '#ec4899' },
  ];

  const billboards = billboardSpecs.map((b) => makeSignTexture(b.title, b.sub, b.bg, b.fg, b.accent, maxAniso));

  // 8. Made-Up Street-Level Shop Signs
  const shopSignSpecs: Array<{
    title: string;
    sub: string;
    bg: string;
    fg: string;
    accent: string;
  }> = [
    { title: 'KAIRO RAMEN', sub: 'OPEN 24H · NOODLES', bg: '#1b0912', fg: '#fb7185', accent: '#fbbf24' },
    { title: 'SYNTH BAZAAR', sub: 'PARTS & OPTICS', bg: '#081322', fg: '#22d3ee', accent: '#e879f9' },
    { title: 'VELOX TUNING', sub: 'AERO & TURBO SHOP', bg: '#160d07', fg: '#f59e0b', accent: '#38bdf8' },
    { title: 'YORU ARCADE', sub: 'CABINETS · FLOOR 2', bg: '#160722', fg: '#e879f9', accent: '#f43f5e' },
    { title: 'HIKARI COFFEE', sub: 'ESPRESSO BAR', bg: '#0f1612', fg: '#34d399', accent: '#fde047' },
    { title: 'NEXA DRIFT', sub: 'TIRES & NITROUS', bg: '#110b1c', fg: '#38bdf8', accent: '#ec4899' },
    { title: 'ORBIT CYBER', sub: 'HARDWARE SUPPLY', bg: '#06131c', fg: '#60a5fa', accent: '#a3e635' },
    { title: 'MINATO FUEL', sub: 'SYNTH-98 OCTANE', bg: '#181408', fg: '#a3e635', accent: '#f59e0b' },
  ];
  const shopSigns = shopSignSpecs.map((s) => makeSignTexture(s.title, s.sub, s.bg, s.fg, s.accent, maxAniso));

  // 9. Soft Radial Contact Shadow
  const [shadCanvas, shadCtx] = createCanvas(128, 128);
  const sGrad = shadCtx.createRadialGradient(64, 64, 12, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.88)');
  sGrad.addColorStop(0.55, 'rgba(0,0,0,0.48)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shadCtx.fillStyle = sGrad;
  shadCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = finalizeTexture(shadCanvas, true, maxAniso, 1, 1);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9b. White Radial Soft Glow & Mist Sprite
  const [glowCanvas, glowCtx] = createCanvas(128, 128);
  const gGrad = glowCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
  gGrad.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  gGrad.addColorStop(1, 'rgba(255,255,255,0)');
  glowCtx.fillStyle = gGrad;
  glowCtx.fillRect(0, 0, 128, 128);
  const softGlowMap = finalizeTexture(glowCanvas, true, maxAniso, 1, 1);
  softGlowMap.wrapS = THREE.ClampToEdgeWrapping;
  softGlowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Skid Mark Texture
  const [skidCanvas, skidCtx] = createCanvas(64, 64);
  const skGrad = skidCtx.createLinearGradient(0, 0, 64, 0);
  skGrad.addColorStop(0, 'rgba(5,5,8,0)');
  skGrad.addColorStop(0.25, 'rgba(5,5,8,0.68)');
  skGrad.addColorStop(0.75, 'rgba(5,5,8,0.68)');
  skGrad.addColorStop(1, 'rgba(5,5,8,0)');
  skidCtx.fillStyle = skGrad;
  skidCtx.fillRect(0, 0, 64, 64);
  const skidMarkMap = finalizeTexture(skidCanvas, true, maxAniso, 1, 1);
  skidMarkMap.wrapS = THREE.ClampToEdgeWrapping;
  skidMarkMap.wrapT = THREE.ClampToEdgeWrapping;

  const allTextures: THREE.Texture[] = [
    asphaltMap,
    asphaltRoughness,
    roadStripeMap,
    sideStreetMap,
    crosswalkMap,
    waterfallMap,
    kuroganeFacadeMap,
    kuroganeEmissiveMap,
    akatsukiFacadeMap,
    akatsukiEmissiveMap,
    minatoFacadeMap,
    minatoEmissiveMap,
    contactShadowMap,
    softGlowMap,
    skidMarkMap,
    ...billboards,
    ...shopSigns,
  ];

  return {
    asphaltMap,
    asphaltRoughness,
    roadStripeMap,
    sideStreetMap,
    crosswalkMap,
    waterfallMap,
    kuroganeFacadeMap,
    kuroganeEmissiveMap,
    akatsukiFacadeMap,
    akatsukiEmissiveMap,
    minatoFacadeMap,
    minatoEmissiveMap,
    billboards,
    shopSigns,
    contactShadowMap,
    softGlowMap,
    skidMarkMap,
    dispose: () => {
      for (const t of allTextures) t.dispose();
    },
  };
}

function makeSignTexture(
  title: string,
  sub: string,
  bg: string,
  fg: string,
  accent: string,
  maxAniso: number,
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < 256; y += 6) {
    ctx.fillRect(0, y, 512, 2);
  }

  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 468, 212);

  ctx.fillStyle = accent;
  ctx.fillRect(34, 40, 14, 176);

  ctx.fillStyle = fg;
  ctx.font = '800 46px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 66, 106);

  ctx.fillStyle = accent;
  ctx.font = '700 22px monospace';
  ctx.fillText(sub, 68, 172);

  const tex = finalizeTexture(c, true, maxAniso, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makeBuildingFacade(
  w: number,
  h: number,
  baseHex: string,
  ribHex: string,
  litPalette: string[],
  litChance: number,
  cols: number,
  rows: number,
  rand: () => number,
): { albedo: HTMLCanvasElement; emissive: HTMLCanvasElement } {
  const [albedo, aCtx] = createCanvas(w, h);
  const [emissive, eCtx] = createCanvas(w, h);

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const cellW = w / cols;
  const cellH = h / rows;

  aCtx.fillStyle = ribHex;
  for (let c = 0; c <= cols; c++) {
    aCtx.fillRect(c * cellW - 2, 0, 4, h);
  }
  for (let r = 0; r <= rows; r++) {
    aCtx.fillRect(0, r * cellH - 2, w, 4);
  }

  for (let r = 0; r < rows; r++) {
    const floorLitBoost = r === rows - 1 ? 0.25 : 0;
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 5;
      const wy = r * cellH + 5;
      const ww = cellW - 10;
      const wh = cellH - 10;

      if (rand() < litChance + floorLitBoost) {
        const col = litPalette[Math.floor(rand() * litPalette.length)];
        aCtx.fillStyle = col;
        aCtx.globalAlpha = 0.72;
        aCtx.fillRect(wx, wy, ww, wh);
        aCtx.globalAlpha = 1;

        eCtx.fillStyle = col;
        eCtx.globalAlpha = 0.55 + rand() * 0.45;
        eCtx.fillRect(wx, wy, ww, wh);
        eCtx.globalAlpha = 1;
      } else {
        aCtx.fillStyle = '#070a12';
        aCtx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  return { albedo, emissive };
}
