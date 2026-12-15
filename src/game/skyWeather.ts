import * as THREE from 'three';

/**
 * Single-pass radial edge motion blur + boost chromatic fringe shader.
 * Stays virtually free (<0.4ms) on normal laptops via 6-tap directional sampling.
 */
export const SpeedBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uBlurStrength: { value: 0.0 },
    uBoostGlow: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uBoostGlow;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uBlurStrength <= 0.002) {
        gl_FragColor = base;
        return;
      }

      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);
      // Keep center road & car sharp while streaking peripheral edges
      float edgeMask = smoothstep(0.18, 0.85, dist) * uBlurStrength;
      vec2 stepVec = dir * (edgeMask * 0.028);

      vec3 accum = base.rgb;
      accum += texture2D(tDiffuse, vUv - stepVec * 0.35).rgb;
      accum += texture2D(tDiffuse, vUv - stepVec * 0.7).rgb;
      accum += texture2D(tDiffuse, vUv - stepVec * 1.05).rgb;
      accum += texture2D(tDiffuse, vUv - stepVec * 1.4).rgb;
      accum += texture2D(tDiffuse, vUv - stepVec * 1.8).rgb;
      vec3 blurred = accum / 6.0;

      // Subtle nitro cyan/red radial fringe only at the very outer frame
      if (uBoostGlow > 0.01) {
        vec2 cOff = dir * (edgeMask * 0.014 * uBoostGlow);
        float rCh = texture2D(tDiffuse, vUv + cOff).r;
        float bCh = texture2D(tDiffuse, vUv - cOff).b;
        blurred.r = mix(blurred.r, rCh, 0.35);
        blurred.b = mix(blurred.b, bCh, 0.35);
      }

      gl_FragColor = vec4(blurred, base.a);
    }
  `,
};

export interface SkyWeatherSystem {
  skyMesh: THREE.Mesh;
  mistInst: THREE.InstancedMesh;
  mistCount: number;
  fogColor: THREE.Color;
  hemiSkyColor: THREE.Color;
  update: (
    dt: number,
    elapsed: number,
    rainIntensity: number,
    playerX: number,
    playerZ: number,
    fxEnabled: boolean,
  ) => void;
  dispose: () => void;
}

interface MistPatch {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  vx: number;
  vz: number;
  phase: number;
}

const _dummy = new THREE.Object3D();

export function createSkyAndWeatherSystem(
  scene: THREE.Scene,
  softRadialTex: THREE.Texture,
): SkyWeatherSystem {
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Time-Evolving Sky Dome + Moving FBM Clouds
  const skyUniforms = {
    uTime: { value: 0 },
    uSkyPhase: { value: 0 },
    uRainIntensity: { value: 0.6 },
  };

  const skyGeo = new THREE.SphereGeometry(960, 32, 18);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSkyPhase;
      uniform float uRainIntensity;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise2D(p);
          p = rot * p * 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Smooth 4-stage time-of-night cycle:
        // 0: Deep Storm Midnight -> 1: Electric Teal Squall -> 2: Neon Violet Dusk -> 3: Indigo Pre-Dawn
        float cyc = mod(uSkyPhase, 4.0);
        vec3 zen0 = vec3(0.010, 0.016, 0.045);
        vec3 hor0 = vec3(0.024, 0.048, 0.105);

        vec3 zen1 = vec3(0.012, 0.025, 0.052);
        vec3 hor1 = vec3(0.025, 0.068, 0.115);

        vec3 zen2 = vec3(0.024, 0.014, 0.056);
        vec3 hor2 = vec3(0.072, 0.035, 0.108);

        vec3 zen3 = vec3(0.014, 0.018, 0.056);
        vec3 hor3 = vec3(0.058, 0.044, 0.112);

        vec3 zen = zen0;
        vec3 hor = hor0;
        if (cyc < 1.0) {
          zen = mix(zen0, zen1, cyc);
          hor = mix(hor0, hor1, cyc);
        } else if (cyc < 2.0) {
          zen = mix(zen1, zen2, cyc - 1.0);
          hor = mix(hor1, hor2, cyc - 1.0);
        } else if (cyc < 3.0) {
          zen = mix(zen2, zen3, cyc - 2.0);
          hor = mix(hor2, hor3, cyc - 2.0);
        } else {
          zen = mix(zen3, zen0, cyc - 3.0);
          hor = mix(hor3, hor0, cyc - 3.0);
        }

        // Subtle horizon neon glow band from metropolis below
        float horizonGlow = pow(1.0 - h, 5.2);
        vec3 skyCol = mix(hor, zen, pow(h, 0.58));

        // Project ray onto high cloud ceiling plane & scroll with wind
        vec2 cloudUv = dir.xz / (max(dir.y, 0.08) + 0.15);
        vec2 wind = vec2(uTime * 0.045, uTime * 0.022);
        float c1 = fbm(cloudUv * 1.45 + wind);
        float c2 = fbm(cloudUv * 2.8 - wind * 0.65 + 4.3);
        float cloudDens = smoothstep(0.44 - uRainIntensity * 0.12, 0.84, c1 * 0.7 + c2 * 0.35);

        // Cloud shading: dark storm belly + subtle city underlighting on rims
        float rim = smoothstep(0.22, 0.78, c1 - c2 * 0.4);
        vec3 cityBounce = mix(vec3(0.04, 0.22, 0.36), vec3(0.28, 0.08, 0.24), 0.5 + 0.5 * sin(uSkyPhase * 1.57));
        vec3 cloudCol = mix(vec3(0.016, 0.024, 0.048), hor * 1.15 + cityBounce * 0.28, rim);

        float cloudMask = cloudDens * smoothstep(0.02, 0.26, h);
        skyCol = mix(skyCol, cloudCol, cloudMask * (0.65 + uRainIntensity * 0.22));
        skyCol += hor * horizonGlow * 0.24;

        gl_FragColor = vec4(skyCol, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Subtle Elevated Atmospheric Haze Bands (kept high & dark indigo so street view stays crystal clear)
  const mistCount = 32;
  const mistPatches: MistPatch[] = [];
  for (let i = 0; i < mistCount; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    mistPatches.push({
      x: -450 + col * 185 + (i % 3) * 35,
      y: 26 + (i % 4) * 10,
      z: -450 + row * 175 + (i % 2) * 30,
      sx: 72 + (i % 4) * 16,
      sy: 20 + (i % 3) * 6,
      vx: 3.2 + (i % 4) * 1.1,
      vz: 1.6 + (i % 3) * 0.8,
      phase: i * 0.65,
    });
  }

  const mistGeo = new THREE.PlaneGeometry(1, 1);
  const mistMat = new THREE.MeshBasicMaterial({
    map: softRadialTex,
    color: 0x1e293b,
    transparent: true,
    opacity: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistInst = new THREE.InstancedMesh(mistGeo, mistMat, mistCount);
  mistInst.frustumCulled = false;
  const c = new THREE.Color();
  for (let i = 0; i < mistCount; i++) {
    const px = mistPatches[i].x;
    const pz = mistPatches[i].z;
    if (px >= 225) c.setHex(0x1b2b34);
    else if (pz >= 75) c.setHex(0x281c3a);
    else c.setHex(0x162442);
    mistInst.setColorAt(i, c);
  }
  if (mistInst.instanceColor) mistInst.instanceColor.needsUpdate = true;
  scene.add(mistInst);
  disposables.push(mistGeo, mistMat);

  const fogColor = new THREE.Color(0x050916);
  const hemiSkyColor = new THREE.Color(0x1d3b6e);

  return {
    skyMesh,
    mistInst,
    mistCount,
    fogColor,
    hemiSkyColor,
    update: (dt, elapsed, rainIntensity, playerX, playerZ, fxEnabled) => {
      skyMesh.visible = fxEnabled;
      mistInst.visible = fxEnabled;
      skyMesh.position.set(playerX, 0, playerZ);

      // Slow cycle through time-evolving night/storm/dusk skies (~80s full loop)
      const skyPhase = elapsed * 0.05;
      skyUniforms.uTime.value = elapsed;
      skyUniforms.uSkyPhase.value = skyPhase;
      skyUniforms.uRainIntensity.value = rainIntensity;

      const cyc = skyPhase % 4;
      if (cyc < 1) fogColor.setRGB(0.015, 0.025 + cyc * 0.01, 0.056 + cyc * 0.012);
      else if (cyc < 2) fogColor.setRGB(0.015 + (cyc - 1) * 0.018, 0.035 - (cyc - 1) * 0.01, 0.068);
      else if (cyc < 3) fogColor.setRGB(0.033 - (cyc - 2) * 0.008, 0.025 + (cyc - 2) * 0.005, 0.068);
      else fogColor.setRGB(0.025 - (cyc - 3) * 0.01, 0.03 - (cyc - 3) * 0.005, 0.068 - (cyc - 3) * 0.012);

      hemiSkyColor.copy(fogColor).multiplyScalar(1.45);

      if (!fxEnabled) return;

      mistMat.opacity = 0.022 + rainIntensity * 0.035;
      for (let i = 0; i < mistCount; i++) {
        const m = mistPatches[i];
        m.x += m.vx * dt;
        m.z += m.vz * dt;
        if (m.x > playerX + 520) m.x -= 1040;
        if (m.x < playerX - 520) m.x += 1040;
        if (m.z > playerZ + 520) m.z -= 1040;
        if (m.z < playerZ - 520) m.z += 1040;

        _dummy.position.set(m.x, m.y + Math.sin(elapsed * 0.45 + m.phase) * 1.4, m.z);
        _dummy.rotation.set(0, Math.atan2(playerX - m.x, playerZ - m.z), 0);
        _dummy.scale.set(m.sx, m.sy, 1);
        _dummy.updateMatrix();
        mistInst.setMatrixAt(i, _dummy.matrix);
      }
      mistInst.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
