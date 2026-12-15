import * as THREE from 'three';

export interface WetShaderUniforms {
  uTime: { value: number };
  uRainIntensity: { value: number };
  uFxEnabled: { value: number };
  uCarPos: { value: THREE.Vector3 };
  uCarFwd: { value: THREE.Vector3 };
  uCarRight: { value: THREE.Vector3 };
  uBrakeGlow: { value: number };
}

/**
 * Extends wet asphalt & road MeshStandardMaterials with:
 * 1) Localized organic puddles & subtle concentric raindrop ripples (preserving dark asphalt)
 * 2) Subtle, rippled wet-puddle reflections of neon signs & taillights (never washing out lanes)
 * 3) Painted lane-marking & crosswalk preservation so road markings stay crisp at night
 */
export function applyWetAsphaltShader(
  material: THREE.MeshStandardMaterial,
  sharedUniforms: WetShaderUniforms,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uRainIntensity = sharedUniforms.uRainIntensity;
    shader.uniforms.uFxEnabled = sharedUniforms.uFxEnabled;
    shader.uniforms.uCarPos = sharedUniforms.uCarPos;
    shader.uniforms.uCarFwd = sharedUniforms.uCarFwd;
    shader.uniforms.uCarRight = sharedUniforms.uCarRight;
    shader.uniforms.uBrakeGlow = sharedUniforms.uBrakeGlow;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPosWet;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWorldPosWet = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uRainIntensity;
        uniform float uFxEnabled;
        uniform vec3 uCarPos;
        uniform vec3 uCarFwd;
        uniform vec3 uCarRight;
        uniform float uBrakeGlow;
        varying vec3 vWorldPosWet;

        float hash21Wet(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2DWet(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21Wet(i), hash21Wet(i + vec2(1.0, 0.0)), u.x),
            mix(hash21Wet(i + vec2(0.0, 1.0)), hash21Wet(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float rainRippleRing(vec2 uv, float t) {
          vec2 cell = floor(uv);
          vec2 f = fract(uv) - 0.5;
          float rnd = hash21Wet(cell);
          float phase = fract(t * (1.0 + uRainIntensity * 0.65) + rnd * 6.2831);
          vec2 offset = vec2(rnd - 0.5, fract(rnd * 17.3) - 0.5) * 0.42;
          float d = length(f - offset);
          float ring = smoothstep(0.05, 0.0, abs(d - phase * 0.42));
          return ring * (1.0 - phase);
        }

        float lightStreak(vec2 fragXZ, vec2 lightXZ, vec2 camDirXZ, float widthTight, float lenSpread) {
          vec2 d = fragXZ - lightXZ;
          float along = dot(d, camDirXZ);
          float across = length(d - camDirXZ * along);
          float streakAlong = exp(-abs(along) * lenSpread);
          float streakAcross = exp(-across * across * widthTight);
          return streakAlong * streakAcross;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float pN1 = noise2DWet(vWorldPosWet.xz * 0.085);
        float pN2 = noise2DWet(vWorldPosWet.xz * 0.24 + vec2(11.3, 5.7));
        float puddleNoise = pN1 * 0.68 + pN2 * 0.32;
        float puddleMask = smoothstep(0.56 - uRainIntensity * 0.14, 0.78 - uRainIntensity * 0.08, puddleNoise);
        float r1 = rainRippleRing(vWorldPosWet.xz * 0.62, uTime);
        float rippleBoost = clamp(r1 * puddleMask * (0.25 + 0.55 * uRainIntensity), 0.0, 1.0);
        // Keep asphalt dark & matte outside localized puddles; smooth rippled sheen inside puddles
        roughnessFactor = clamp(roughnessFactor - puddleMask * (0.14 + uRainIntensity * 0.22) - rippleBoost * 0.08, 0.18, 0.94);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uFxEnabled > 0.5) {
          float pL1 = noise2DWet(vWorldPosWet.xz * 0.085);
          float pL2 = noise2DWet(vWorldPosWet.xz * 0.24 + vec2(11.3, 5.7));
          float puddleLocal = smoothstep(0.54 - uRainIntensity * 0.14, 0.78 - uRainIntensity * 0.08, pL1 * 0.68 + pL2 * 0.32);
          float puddleMix = mix(0.18, 1.0, puddleLocal);

          // Protect painted lane lines, double yellow centerlines & crosswalks from reflection washout
          float diffLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float paintProtect = 1.0 - smoothstep(0.10, 0.34, diffLuma) * 0.85;

          float wetGloss = clamp(1.0 - roughnessFactor * 1.05, 0.05, 0.88) * paintProtect;
          vec2 camToFrag = vWorldPosWet.xz - cameraPosition.xz;
          float camDist = max(1.0, length(camToFrag));
          vec2 viewDirXZ = camToFrag / camDist;
          float fresnelWet = mix(0.22, 0.85, pow(1.0 - clamp(abs(cameraPosition.y - vWorldPosWet.y) / camDist, 0.0, 1.0), 2.5));

          // Broken-up rippled shimmer so reflections stay streaked rather than solid white sheets
          float streakBreakup = (0.55 + 0.45 * sin(vWorldPosWet.x * 3.1 + vWorldPosWet.z * 3.7 + uTime * 3.6))
                              * (0.55 + 0.45 * noise2DWet(vWorldPosWet.xz * 0.48 + vec2(0.0, uTime * 0.3)));

          // 1. Player Car Tail Lights & Subtle Headlight Glint in Puddles
          vec2 carXZ = uCarPos.xz;
          vec2 fwdXZ = normalize(uCarFwd.xz + vec2(0.0001));
          vec2 rightXZ = normalize(uCarRight.xz + vec2(0.0001));

          vec2 tailL = carXZ - fwdXZ * 2.15 + rightXZ * 0.68;
          vec2 tailR = carXZ - fwdXZ * 2.15 - rightXZ * 0.68;
          float tStreakL = lightStreak(vWorldPosWet.xz, tailL, viewDirXZ, 5.2, 0.18);
          float tStreakR = lightStreak(vWorldPosWet.xz, tailR, viewDirXZ, 5.2, 0.18);
          float tailPower = (tStreakL + tStreakR) * (0.32 + uBrakeGlow * 0.52);
          totalEmissiveRadiance += vec3(0.88, 0.06, 0.14) * tailPower * wetGloss * fresnelWet * puddleMix * streakBreakup;

          vec2 headL = carXZ + fwdXZ * 2.3 + rightXZ * 0.64;
          vec2 headR = carXZ + fwdXZ * 2.3 - rightXZ * 0.64;
          float hStreak = lightStreak(vWorldPosWet.xz, headL, fwdXZ, 1.8, 0.11) + lightStreak(vWorldPosWet.xz, headR, fwdXZ, 1.8, 0.11);
          totalEmissiveRadiance += vec3(0.24, 0.38, 0.54) * hStreak * 0.16 * wetGloss * puddleLocal * streakBreakup;

          // 2. Localized Saturated District Neon Puddle Reflections along curbs
          float bxDist = abs(mod(vWorldPosWet.x + 75.0, 150.0) - 75.0);
          float bzDist = abs(mod(vWorldPosWet.z + 75.0, 150.0) - 75.0);
          float curbBandX = exp(-pow(abs(bxDist - 12.2) * 0.42, 2.0));
          float curbBandZ = exp(-pow(abs(bzDist - 12.2) * 0.42, 2.0));
          float signPulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(vWorldPosWet.x * 0.21 + vWorldPosWet.z * 0.17), 2.0);
          float distFade = exp(-camDist * 0.0045);

          vec3 neonCol = vec3(0.06, 0.48, 0.78);
          if (vWorldPosWet.x >= 225.0) {
            neonCol = mix(vec3(0.76, 0.38, 0.06), vec3(0.36, 0.68, 0.10), step(0.5, fract(vWorldPosWet.z * 0.03)));
          } else if (vWorldPosWet.z >= 75.0) {
            neonCol = mix(vec3(0.78, 0.10, 0.38), vec3(0.76, 0.42, 0.08), signPulse);
          }

          float neonRefl = max(curbBandX, curbBandZ) * signPulse * wetGloss * fresnelWet * distFade * puddleLocal * streakBreakup;
          totalEmissiveRadiance += neonCol * neonRefl * (0.18 + uRainIntensity * 0.18);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'wet_asphalt_reflection_v2';
}
