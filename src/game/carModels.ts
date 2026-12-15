import * as THREE from 'three';
import { CarSpec } from './types';

export interface CarModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Group[];
  frontSteerPivots: THREE.Group[];
  steeringWheelPivot: THREE.Group | null;
  helmetMesh: THREE.Mesh | null;
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  headlightTarget: THREE.Object3D;
  headlightLeft: THREE.SpotLight;
  headlightRight: THREE.SpotLight;
  triangleCount: number;
  setPaintColor: (hex: number) => void;
  dispose: () => void;
}

export function countObjectTriangles(root: THREE.Object3D): number {
  let total = 0;
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const geo = (child as THREE.Mesh).geometry;
      if (geo.index) {
        total += geo.index.count / 3;
      } else if (geo.attributes.position) {
        total += geo.attributes.position.count / 3;
      }
    }
  });
  return Math.round(total);
}

function extrudeSideProfile(
  pts: Array<[number, number]>,
  width: number,
  bevelThickness = 0.045,
  bevelSize = 0.035,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createTireAndRim(
  spec: CarSpec,
  radius: number,
  width: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  chromeMat: THREE.Material,
  caliperMat: THREE.Material,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
): THREE.Group {
  const wheelGroup = new THREE.Group();

  const isClassic = spec.id === 'brawler' || spec.id === 'tempest';
  const halfW = width * 0.5;
  const innerR =
    spec.id === 'brawler' ? radius * 0.56 : spec.id === 'tempest' ? radius * 0.58 : radius * 0.65;
  const pts = [
    new THREE.Vector2(innerR, -halfW * 0.86),
    new THREE.Vector2(radius * 0.94, -halfW),
    new THREE.Vector2(radius, -halfW * 0.72),
    new THREE.Vector2(radius, halfW * 0.72),
    new THREE.Vector2(radius * 0.94, halfW),
    new THREE.Vector2(innerR, halfW * 0.86),
    new THREE.Vector2(innerR, -halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, 24);
  tireGeo.rotateZ(Math.PI / 2);
  geometries.push(tireGeo);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  wheelGroup.add(tireMesh);

  const dishGeo = new THREE.CylinderGeometry(innerR * 0.98, innerR * 0.98, width * 0.68, 18);
  dishGeo.rotateZ(Math.PI / 2);
  geometries.push(dishGeo);
  const dishMesh = new THREE.Mesh(dishGeo, rimMat);
  wheelGroup.add(dishMesh);

  if (spec.id === 'kitsune') {
    // R34 S-Tune crisp 5-spoke star wheels
    const spokeGeo = new THREE.BoxGeometry(width * 0.82, innerR * 0.92, 0.052);
    spokeGeo.translate(0, innerR * 0.48, 0);
    geometries.push(spokeGeo);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i * Math.PI * 2) / 5;
      wheelGroup.add(spoke);
    }
  } else if (spec.id === 'raijin') {
    // Huracan forged Y-pattern 10-spoke wheels
    const spokeGeo = new THREE.BoxGeometry(width * 0.82, innerR * 0.94, 0.03);
    spokeGeo.translate(0, innerR * 0.47, 0);
    geometries.push(spokeGeo);
    for (let i = 0; i < 5; i++) {
      const baseAngle = (i * Math.PI * 2) / 5;
      for (const offset of [-0.14, 0.14]) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        spoke.rotation.x = baseAngle + offset;
        wheelGroup.add(spoke);
      }
    }
  } else if (spec.id === 'brawler') {
    // '68 Barracuda deep-dish chrome-lip rally wheels + center hub cap
    const lipGeo = new THREE.TorusGeometry(innerR * 0.95, 0.026, 8, 24);
    lipGeo.rotateY(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(innerR * 0.36, innerR * 0.42, width * 0.88, 14);
    hubGeo.rotateZ(Math.PI / 2);
    const slotGeo = new THREE.BoxGeometry(width * 0.78, innerR * 1.65, 0.065);
    geometries.push(lipGeo, hubGeo, slotGeo);

    const lipL = new THREE.Mesh(lipGeo, chromeMat);
    lipL.position.x = halfW * 0.82;
    const lipR = new THREE.Mesh(lipGeo, chromeMat);
    lipR.position.x = -halfW * 0.82;
    const hub = new THREE.Mesh(hubGeo, chromeMat);
    wheelGroup.add(lipL, lipR, hub);

    for (let i = 0; i < 2; i++) {
      const bar = new THREE.Mesh(slotGeo, chromeMat);
      bar.rotation.x = (i * Math.PI) / 2;
      wheelGroup.add(bar);
    }
  } else if (spec.id === 'tempest') {
    // '65 Fontaine Hardtop chrome outer trim rings + classic domed dog-dish center hubcaps
    const trimRingGeo = new THREE.TorusGeometry(innerR * 0.96, 0.024, 8, 24);
    trimRingGeo.rotateY(Math.PI / 2);
    const dogDishGeo = new THREE.CylinderGeometry(innerR * 0.56, innerR * 0.62, width * 0.86, 18);
    dogDishGeo.rotateZ(Math.PI / 2);
    const centerCapGeo = new THREE.CylinderGeometry(innerR * 0.24, innerR * 0.28, width * 0.92, 12);
    centerCapGeo.rotateZ(Math.PI / 2);
    geometries.push(trimRingGeo, dogDishGeo, centerCapGeo);

    const ringL = new THREE.Mesh(trimRingGeo, chromeMat);
    ringL.position.x = halfW * 0.84;
    const ringR = new THREE.Mesh(trimRingGeo, chromeMat);
    ringR.position.x = -halfW * 0.84;
    const dogDish = new THREE.Mesh(dogDishGeo, chromeMat);
    const centerCap = new THREE.Mesh(centerCapGeo, rimMat);
    wheelGroup.add(ringL, ringR, dogDish, centerCap);
  } else {
    // Valkyrie RS 6-spoke performance wheel
    const spokeGeo = new THREE.BoxGeometry(width * 0.84, innerR * 1.75, 0.055);
    geometries.push(spokeGeo);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i * Math.PI) / 3;
      wheelGroup.add(spoke);
    }
  }

  // Subtle rim accent ring & brake caliper
  const ringGeo = new THREE.TorusGeometry(innerR * 0.88, 0.015, 6, 24);
  ringGeo.rotateY(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: isClassic ? 0.35 : 1.15,
    roughness: 0.25,
    metalness: 0.6,
  });
  geometries.push(ringGeo);
  materials.push(ringMat);
  if (!isClassic) {
    const ringLeft = new THREE.Mesh(ringGeo, ringMat);
    ringLeft.position.x = halfW * 0.78;
    const ringRight = new THREE.Mesh(ringGeo, ringMat);
    ringRight.position.x = -halfW * 0.78;
    wheelGroup.add(ringLeft, ringRight);
  }

  const caliperGeo = new THREE.BoxGeometry(width * 0.45, radius * 0.34, radius * 0.26);
  geometries.push(caliperGeo);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(0, 0.05, -radius * 0.32);
  wheelGroup.add(caliper);

  return wheelGroup;
}

export function buildCarModel(
  spec: CarSpec,
  contactShadowMap: THREE.Texture,
  enableSpotlights: boolean,
): CarModelRig {
  const root = new THREE.Group();
  root.name = `${spec.name.replace(/\s+/g, '_')}_Root`;
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const isClassicMuscle = spec.id === 'brawler' || spec.id === 'tempest';

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.primaryColor,
    metalness: spec.id === 'raijin' ? 0.78 : isClassicMuscle ? 0.62 : 0.72,
    roughness: isClassicMuscle ? 0.2 : 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
    envMapIntensity: 2.6,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x11131a,
    metalness: 0.35,
    roughness: 0.65,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.08,
    envMapIntensity: 2.6,
  });

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d26,
    metalness: 0.08,
    roughness: 0.78,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    metalness: 0.1,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    envMapIntensity: 2.4,
  });

  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.98,
    roughness: 0.04,
    envMapIntensity: 2.4,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x121419,
    metalness: 0.05,
    roughness: 0.84,
  });

  const rimColor =
    spec.id === 'kitsune'
      ? 0xb89b72
      : spec.id === 'raijin'
        ? 0x334155
        : spec.id === 'tempest'
          ? 0x262e3d
          : spec.id === 'brawler'
            ? 0x94a3b8
            : 0xcbd5e1;
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    metalness: 0.9,
    roughness: spec.id === 'raijin' ? 0.28 : 0.18,
    envMapIntensity: 2.4,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.5,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: isClassicMuscle ? 0xfef3c7 : spec.id === 'kitsune' ? 0xe0f2fe : 0xf0f9ff,
    emissiveIntensity: 1.85,
    roughness: 0.12,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xff1a38,
    emissive: 0xff1133,
    emissiveIntensity: 1.45,
    roughness: 0.15,
  });

  const accentGlowMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 1.4,
    roughness: 0.22,
  });

  const dashGlowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.65,
    roughness: 0.22,
  });

  materials.push(
    paintMat,
    carbonMat,
    chromeMat,
    leatherMat,
    glassMat,
    mirrorGlassMat,
    tireMat,
    rimMat,
    caliperMat,
    headlightMat,
    brakeLightMat,
    accentGlowMat,
    dashGlowMat,
  );

  // Dimensions shared across body, headlights, taillights & wheels
  const halfLen = spec.length * 0.5;
  const axleZ = spec.length * 0.31;
  const noseH =
    spec.id === 'raijin'
      ? 0.42
      : spec.id === 'brawler'
        ? 0.72
        : spec.id === 'tempest'
          ? 0.7
          : spec.id === 'kitsune'
            ? 0.68
            : 0.58;
  const tailH =
    spec.id === 'raijin'
      ? 0.82
      : spec.id === 'brawler'
        ? 0.86
        : spec.id === 'tempest'
          ? 0.84
          : spec.id === 'kitsune'
            ? 0.86
            : 0.78;
  const hoodZ = spec.id === 'raijin' ? 0.92 : isClassicMuscle ? 0.62 : 0.75;
  const cabinY = spec.height;

  // =========================================================================
  // 1. CAR-SPECIFIC OPEN-ARCH SCULPTED BODY SHELL + GREENHOUSE + FASCIA
  // =========================================================================
  if (spec.id === 'valkyrie') {
    const hoodW = 1.48;
    const frontGeo = extrudeSideProfile(
      [
        [0.45, 0.24],
        [halfLen - 0.14, 0.22],
        [halfLen, 0.36],
        [halfLen - 0.06, noseH],
        [hoodZ, noseH + 0.14],
        [0.45, 0.72],
      ],
      hoodW,
      0.05,
      0.04,
      2,
    );
    const rearGeo = extrudeSideProfile(
      [
        [-halfLen + 0.08, 0.26],
        [-0.78, 0.24],
        [-0.78, 0.76],
        [-halfLen + 0.18, tailH],
        [-halfLen, tailH - 0.12],
      ],
      hoodW,
      0.05,
      0.04,
      2,
    );
    const sideDoorGeo = new THREE.BoxGeometry(0.22, 0.46, 1.44);
    const tubPanGeo = new THREE.BoxGeometry(1.74, 0.08, 1.48);
    const archCapGeo = new THREE.BoxGeometry(0.26, 0.14, 0.92);
    const roofGeo = new THREE.BoxGeometry(1.28, 0.06, 0.96);
    const pillarAGeo = new THREE.BoxGeometry(0.065, 0.065, 0.86);
    const pillarCGeo = new THREE.BoxGeometry(0.075, 0.065, 0.98);
    const windGeo = new THREE.BoxGeometry(1.18, 0.025, 0.82);
    const rearGlassGeo = new THREE.BoxGeometry(1.18, 0.025, 0.92);
    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.76, 0.76);
    sideWinShape.lineTo(0.42, 0.74);
    sideWinShape.lineTo(0.08, 1.12);
    sideWinShape.lineTo(-0.74, 1.12);
    sideWinShape.closePath();
    const sideGlassGeo = new THREE.ShapeGeometry(sideWinShape);
    sideGlassGeo.rotateY(-Math.PI / 2);

    geometries.push(
      frontGeo,
      rearGeo,
      sideDoorGeo,
      tubPanGeo,
      archCapGeo,
      roofGeo,
      pillarAGeo,
      pillarCGeo,
      windGeo,
      rearGlassGeo,
      sideGlassGeo,
    );

    const frontMesh = new THREE.Mesh(frontGeo, paintMat);
    frontMesh.castShadow = true;
    frontMesh.receiveShadow = true;
    const rearMesh = new THREE.Mesh(rearGeo, paintMat);
    rearMesh.castShadow = true;
    rearMesh.receiveShadow = true;
    const tubPan = new THREE.Mesh(tubPanGeo, carbonMat);
    tubPan.position.set(0, 0.26, -0.18);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.15, -0.34);
    roof.castShadow = true;
    bodyGroup.add(frontMesh, rearMesh, tubPan, roof);

    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(sideDoorGeo, paintMat);
      door.position.set(sx * 0.84, 0.51, -0.18);
      door.castShadow = true;
      door.receiveShadow = true;
      const fArch = new THREE.Mesh(archCapGeo, paintMat);
      fArch.position.set(sx * 0.82, 0.61, axleZ);
      fArch.rotation.x = 0.14;
      const rArch = new THREE.Mesh(archCapGeo, paintMat);
      rArch.position.set(sx * 0.82, 0.74, -axleZ);
      const pA = new THREE.Mesh(pillarAGeo, carbonMat);
      pA.position.set(sx * 0.61, 0.94, 0.44);
      pA.rotation.set(0.56, 0, sx * -0.1);
      const pC = new THREE.Mesh(pillarCGeo, paintMat);
      pC.position.set(sx * 0.63, 0.96, -1.16);
      pC.rotation.set(-0.39, 0, sx * 0.1);
      const sg = new THREE.Mesh(sideGlassGeo, glassMat);
      sg.position.set(sx * 0.65, 0, 0);
      sg.renderOrder = 2;
      bodyGroup.add(door, fArch, rArch, pA, pC, sg);
    }

    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 0.94, 0.45);
    windshield.rotation.x = 0.56;
    windshield.renderOrder = 2;
    const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
    rearGlass.position.set(0, 0.96, -1.16);
    rearGlass.rotation.x = -0.39;
    rearGlass.renderOrder = 2;
    bodyGroup.add(windshield, rearGlass);
  } else if (spec.id === 'kitsune') {
    // NISSAN SKYLINE GT-R R34 S-TUNE BLUEPRINT SILHOUETTE
    const coreW = 1.24;
    // Muscular long R34 front hood + lower nose ahead of front wheel well
    const hoodGeo = extrudeSideProfile(
      [
        [0.48, 0.24],
        [halfLen - 0.12, 0.24],
        [halfLen, 0.42],
        [halfLen - 0.04, 0.68],
        [0.54, 0.82],
      ],
      coreW,
      0.045,
      0.035,
      2,
    );
    // Boxy notchback rear deck & trunk behind cabin
    const trunkGeo = extrudeSideProfile(
      [
        [-halfLen + 0.04, 0.28],
        [-0.86, 0.24],
        [-0.86, 0.84],
        [-halfLen + 0.08, 0.86],
        [-halfLen, 0.72],
      ],
      coreW,
      0.045,
      0.035,
      2,
    );
    // Full-width lower front bumper apron (in front of front tires) & rear bumper apron
    const frontBumperGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.44, 0.42);
    const rearBumperGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.56, 0.44);
    const sideDoorGeo = new THREE.BoxGeometry(0.26, 0.54, 1.56);
    const tubPanGeo = new THREE.BoxGeometry(1.76, 0.08, 1.65);
    const archCapGeo = new THREE.BoxGeometry(0.28, 0.18, 0.92);
    const roofGeo = new THREE.BoxGeometry(1.26, 0.065, 1.04);
    const pillarAGeo = new THREE.BoxGeometry(0.06, 0.06, 0.78);
    const pillarBGeo = new THREE.BoxGeometry(0.06, 0.48, 0.07);
    const pillarCGeo = new THREE.BoxGeometry(0.08, 0.065, 0.86);
    const windGeo = new THREE.BoxGeometry(1.18, 0.025, 0.74);
    const rearGlassGeo = new THREE.BoxGeometry(1.18, 0.025, 0.82);

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.84, 0.84);
    sideWinShape.lineTo(0.46, 0.82);
    sideWinShape.lineTo(0.12, 1.26);
    sideWinShape.lineTo(-0.78, 1.26);
    sideWinShape.closePath();
    const sideGlassGeo = new THREE.ShapeGeometry(sideWinShape);
    sideGlassGeo.rotateY(-Math.PI / 2);

    // Asymmetric NACA hood vent & S-tune graphic stripe
    const nacaGeo = new THREE.BoxGeometry(0.22, 0.04, 0.28);
    const stripeGeo = new THREE.BoxGeometry(0.02, 0.055, 1.95);
    const grilleUpperGeo = new THREE.BoxGeometry(0.86, 0.14, 0.08);
    const grilleLowerGeo = new THREE.BoxGeometry(1.06, 0.18, 0.08);
    const sideDuctGeo = new THREE.BoxGeometry(0.24, 0.22, 0.08);
    const tailBezelGeo = new THREE.BoxGeometry(1.66, 0.24, 0.06);

    geometries.push(
      hoodGeo,
      trunkGeo,
      frontBumperGeo,
      rearBumperGeo,
      sideDoorGeo,
      tubPanGeo,
      archCapGeo,
      roofGeo,
      pillarAGeo,
      pillarBGeo,
      pillarCGeo,
      windGeo,
      rearGlassGeo,
      sideGlassGeo,
      nacaGeo,
      stripeGeo,
      grilleUpperGeo,
      grilleLowerGeo,
      sideDuctGeo,
      tailBezelGeo,
    );

    const hoodMesh = new THREE.Mesh(hoodGeo, paintMat);
    hoodMesh.castShadow = true;
    hoodMesh.receiveShadow = true;
    const trunkMesh = new THREE.Mesh(trunkGeo, paintMat);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    const frontBumper = new THREE.Mesh(frontBumperGeo, paintMat);
    frontBumper.position.set(0, 0.45, halfLen - 0.22);
    frontBumper.castShadow = true;
    const rearBumper = new THREE.Mesh(rearBumperGeo, paintMat);
    rearBumper.position.set(0, 0.56, -halfLen + 0.23);
    rearBumper.castShadow = true;
    const tubPan = new THREE.Mesh(tubPanGeo, carbonMat);
    tubPan.position.set(0, 0.26, -0.15);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.29, -0.34);
    roof.castShadow = true;

    const nacaVent = new THREE.Mesh(nacaGeo, carbonMat);
    nacaVent.position.set(-0.34, 0.76, 1.42);
    nacaVent.rotation.x = 0.08;

    const gUp = new THREE.Mesh(grilleUpperGeo, carbonMat);
    gUp.position.set(0, 0.62, halfLen - 0.01);
    const gLow = new THREE.Mesh(grilleLowerGeo, carbonMat);
    gLow.position.set(0, 0.32, halfLen - 0.01);
    const tailBezel = new THREE.Mesh(tailBezelGeo, paintMat);
    tailBezel.position.set(0, 0.69, -halfLen + 0.01);

    bodyGroup.add(
      hoodMesh,
      trunkMesh,
      frontBumper,
      rearBumper,
      tubPan,
      roof,
      nacaVent,
      gUp,
      gLow,
      tailBezel,
    );

    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(sideDoorGeo, paintMat);
      door.position.set(sx * 0.83, 0.55, -0.15);
      door.castShadow = true;
      const fArch = new THREE.Mesh(archCapGeo, paintMat);
      fArch.position.set(sx * 0.82, 0.76, axleZ);
      const rArch = new THREE.Mesh(archCapGeo, paintMat);
      rArch.position.set(sx * 0.82, 0.79, -axleZ);
      const pA = new THREE.Mesh(pillarAGeo, carbonMat);
      pA.position.set(sx * 0.60, 1.05, 0.34);
      pA.rotation.set(0.64, 0, sx * -0.08);
      const pB = new THREE.Mesh(pillarBGeo, carbonMat);
      pB.position.set(sx * 0.62, 1.04, -0.26);
      const pC = new THREE.Mesh(pillarCGeo, paintMat);
      pC.position.set(sx * 0.62, 1.05, -1.06);
      pC.rotation.set(-0.52, 0, sx * 0.08);
      const sg = new THREE.Mesh(sideGlassGeo, glassMat);
      sg.position.set(sx * 0.64, 0, 0);
      sg.renderOrder = 2;
      const duct = new THREE.Mesh(sideDuctGeo, carbonMat);
      duct.position.set(sx * 0.74, 0.36, halfLen - 0.01);
      const stripe = new THREE.Mesh(stripeGeo, carbonMat);
      stripe.position.set(sx * 0.96, 0.67, -0.35);
      bodyGroup.add(door, fArch, rArch, pA, pB, pC, sg, duct, stripe);
    }

    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 1.05, 0.35);
    windshield.rotation.x = 0.64;
    windshield.renderOrder = 2;
    const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
    rearGlass.position.set(0, 1.05, -1.06);
    rearGlass.rotation.x = -0.52;
    rearGlass.renderOrder = 2;
    bodyGroup.add(windshield, rearGlass);
  } else if (spec.id === 'raijin') {
    // LAMBORGHINI HURACÁN LP610-4 CAB-FORWARD EXOTIC WEDGE SILHOUETTE
    const coreW = 1.28;
    // Razor-sharp low wedge nose climbing smoothly up to windshield base
    const wedgeFrontGeo = extrudeSideProfile(
      [
        [0.52, 0.22],
        [halfLen - 0.06, 0.22],
        [halfLen, 0.32],
        [halfLen - 0.16, 0.44],
        [0.98, 0.72],
        [0.52, 0.76],
      ],
      coreW,
      0.04,
      0.03,
      2,
    );
    // Mid-engine rear deck climbing to tail crest
    const wedgeRearGeo = extrudeSideProfile(
      [
        [-halfLen + 0.06, 0.26],
        [-0.76, 0.24],
        [-0.76, 0.80],
        [-halfLen + 0.08, 0.82],
        [-halfLen, 0.66],
      ],
      coreW,
      0.04,
      0.03,
      2,
    );

    const frontBumperGeo = new THREE.BoxGeometry(spec.width * 0.90, 0.24, 0.38);
    const rearFasciaGeo = new THREE.BoxGeometry(spec.width * 0.94, 0.48, 0.38);
    const sideDoorGeo = new THREE.BoxGeometry(0.28, 0.44, 1.54);
    const tubPanGeo = new THREE.BoxGeometry(1.78, 0.08, 1.66);
    const archCapGeo = new THREE.BoxGeometry(0.28, 0.16, 0.94);

    // Sweeping cab-forward teardrop roof & rear flying buttresses
    const roofGeo = new THREE.BoxGeometry(1.24, 0.055, 0.86);
    const pillarAGeo = new THREE.BoxGeometry(0.055, 0.055, 1.05);
    const buttressGeo = new THREE.BoxGeometry(0.14, 0.075, 1.18);
    const windGeo = new THREE.BoxGeometry(1.16, 0.025, 1.02);
    const louverGeo = new THREE.BoxGeometry(1.06, 0.03, 0.22);

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.56, 0.74);
    sideWinShape.lineTo(0.86, 0.69);
    sideWinShape.lineTo(0.24, 1.11);
    sideWinShape.lineTo(-0.46, 1.11);
    sideWinShape.closePath();
    const sideGlassGeo = new THREE.ShapeGeometry(sideWinShape);
    sideGlassGeo.rotateY(-Math.PI / 2);

    // Hexagonal side air scoop & trapezoidal front mesh intake
    const sideIntakeGeo = new THREE.BoxGeometry(0.14, 0.32, 0.58);
    const frontMeshGeo = new THREE.BoxGeometry(1.48, 0.19, 0.08);
    const diagFinGeo = new THREE.BoxGeometry(0.06, 0.22, 0.14);
    const rearGrilleGeo = new THREE.BoxGeometry(1.74, 0.22, 0.08);

    geometries.push(
      wedgeFrontGeo,
      wedgeRearGeo,
      frontBumperGeo,
      rearFasciaGeo,
      sideDoorGeo,
      tubPanGeo,
      archCapGeo,
      roofGeo,
      pillarAGeo,
      buttressGeo,
      windGeo,
      louverGeo,
      sideGlassGeo,
      sideIntakeGeo,
      frontMeshGeo,
      diagFinGeo,
      rearGrilleGeo,
    );

    const wf = new THREE.Mesh(wedgeFrontGeo, paintMat);
    wf.castShadow = true;
    wf.receiveShadow = true;
    const wr = new THREE.Mesh(wedgeRearGeo, paintMat);
    wr.castShadow = true;
    wr.receiveShadow = true;
    const fb = new THREE.Mesh(frontBumperGeo, paintMat);
    fb.position.set(0, 0.31, halfLen - 0.24);
    const rf = new THREE.Mesh(rearFasciaGeo, paintMat);
    rf.position.set(0, 0.56, -halfLen + 0.22);
    const tubPan = new THREE.Mesh(tubPanGeo, carbonMat);
    tubPan.position.set(0, 0.24, -0.1);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.13, -0.06);
    roof.castShadow = true;

    const frontMesh = new THREE.Mesh(frontMeshGeo, carbonMat);
    frontMesh.position.set(0, 0.29, halfLen - 0.03);
    const rearGrille = new THREE.Mesh(rearGrilleGeo, carbonMat);
    rearGrille.position.set(0, 0.57, -halfLen + 0.01);

    bodyGroup.add(wf, wr, fb, rf, tubPan, roof, frontMesh, rearGrille);

    // 4 slatted engine-bay louvers from roof down to tail (iconic Huracán detail!)
    for (let i = 0; i < 4; i++) {
      const lv = new THREE.Mesh(louverGeo, carbonMat);
      lv.position.set(0, 1.04 - i * 0.068, -0.78 - i * 0.30);
      lv.rotation.x = -0.22;
      bodyGroup.add(lv);
    }

    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(sideDoorGeo, paintMat);
      door.position.set(sx * 0.85, 0.48, -0.08);
      door.castShadow = true;
      const fArch = new THREE.Mesh(archCapGeo, paintMat);
      fArch.position.set(sx * 0.84, 0.65, axleZ);
      fArch.rotation.x = 0.16;
      const rArch = new THREE.Mesh(archCapGeo, paintMat);
      rArch.position.set(sx * 0.84, 0.74, -axleZ);
      const pA = new THREE.Mesh(pillarAGeo, carbonMat);
      pA.position.set(sx * 0.60, 0.91, 0.68);
      pA.rotation.set(0.41, 0, sx * -0.1);
      const butt = new THREE.Mesh(buttressGeo, paintMat);
      butt.position.set(sx * 0.60, 0.95, -1.04);
      butt.rotation.set(-0.28, 0, sx * 0.08);
      const sg = new THREE.Mesh(sideGlassGeo, glassMat);
      sg.position.set(sx * 0.63, 0, 0);
      sg.renderOrder = 2;
      const intake = new THREE.Mesh(sideIntakeGeo, carbonMat);
      intake.position.set(sx * 0.94, 0.46, -0.68);
      intake.rotation.x = 0.25;
      const fin = new THREE.Mesh(diagFinGeo, paintMat);
      fin.position.set(sx * 0.42, 0.29, halfLen - 0.01);
      fin.rotation.z = sx * -0.46;
      bodyGroup.add(door, fArch, rArch, pA, butt, sg, intake, fin);
    }

    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 0.91, 0.68);
    windshield.rotation.x = 0.41;
    windshield.renderOrder = 2;
    bodyGroup.add(windshield);
  } else if (spec.id === 'brawler') {
    // 1968 PLYMOUTH BARRACUDA FASTBACK MUSCLE BLUEPRINT SILHOUETTE
    const coreW = 1.28;
    // Commanding long flat sculpted muscle hood
    const hoodGeo = extrudeSideProfile(
      [
        [0.44, 0.26],
        [halfLen - 0.12, 0.26],
        [halfLen, 0.46],
        [halfLen - 0.04, 0.74],
        [0.44, 0.80],
      ],
      coreW,
      0.045,
      0.035,
      2,
    );
    // Clean fastback lower rear body & short vertical kamm tail
    const rearDeckGeo = extrudeSideProfile(
      [
        [-halfLen + 0.05, 0.28],
        [-0.78, 0.26],
        [-0.78, 0.84],
        [-halfLen + 0.04, 0.86],
        [-halfLen, 0.62],
      ],
      coreW,
      0.045,
      0.035,
      2,
    );

    const frontValanceGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.46, 0.44);
    const rearValanceGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.56, 0.44);
    const sideDoorGeo = new THREE.BoxGeometry(0.27, 0.54, 1.54);
    const tubPanGeo = new THREE.BoxGeometry(1.76, 0.08, 1.68);
    const archCapGeo = new THREE.BoxGeometry(0.28, 0.16, 0.96);

    // Classic fastback roof tapering seamlessly into sweeping C-sail panels!
    const roofGeo = new THREE.BoxGeometry(1.26, 0.06, 0.82);
    const pillarAGeo = new THREE.BoxGeometry(0.05, 0.055, 0.76);
    const fastbackSailGeo = new THREE.BoxGeometry(0.14, 0.075, 1.62);
    const windGeo = new THREE.BoxGeometry(1.18, 0.025, 0.72);
    const fastbackGlassGeo = new THREE.BoxGeometry(1.12, 0.025, 1.48);

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-1.05, 0.84);
    sideWinShape.lineTo(0.42, 0.80);
    sideWinShape.lineTo(0.12, 1.28);
    sideWinShape.lineTo(-0.62, 1.28);
    sideWinShape.closePath();
    const sideGlassGeo = new THREE.ShapeGeometry(sideWinShape);
    sideGlassGeo.rotateY(-Math.PI / 2);

    // Signature '68 Barracuda hood power-bulge louvers, split kidney grilles, and chrome bumpers!
    const louverInsertGeo = new THREE.BoxGeometry(0.20, 0.045, 0.66);
    const kidneyGrilleGeo = new THREE.BoxGeometry(0.56, 0.22, 0.06);
    const kidneyChromeGeo = new THREE.BoxGeometry(0.62, 0.27, 0.04);
    const bumperBarGeo = new THREE.BoxGeometry(spec.width * 0.98, 0.13, 0.16);
    const tailChromeFrameGeo = new THREE.BoxGeometry(1.72, 0.22, 0.05);
    const tailInnerBlackGeo = new THREE.BoxGeometry(1.62, 0.16, 0.06);
    const underPipeGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.24, 10);
    underPipeGeo.rotateX(Math.PI / 2);

    geometries.push(
      hoodGeo,
      rearDeckGeo,
      frontValanceGeo,
      rearValanceGeo,
      sideDoorGeo,
      tubPanGeo,
      archCapGeo,
      roofGeo,
      pillarAGeo,
      fastbackSailGeo,
      windGeo,
      fastbackGlassGeo,
      sideGlassGeo,
      louverInsertGeo,
      kidneyGrilleGeo,
      kidneyChromeGeo,
      bumperBarGeo,
      tailChromeFrameGeo,
      tailInnerBlackGeo,
      underPipeGeo,
    );

    const hMesh = new THREE.Mesh(hoodGeo, paintMat);
    hMesh.castShadow = true;
    hMesh.receiveShadow = true;
    const rMesh = new THREE.Mesh(rearDeckGeo, paintMat);
    rMesh.castShadow = true;
    rMesh.receiveShadow = true;
    const fVal = new THREE.Mesh(frontValanceGeo, paintMat);
    fVal.position.set(0, 0.51, halfLen - 0.23);
    const rVal = new THREE.Mesh(rearValanceGeo, paintMat);
    rVal.position.set(0, 0.56, -halfLen + 0.23);
    const tubPan = new THREE.Mesh(tubPanGeo, carbonMat);
    tubPan.position.set(0, 0.26, -0.14);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.31, -0.24);
    roof.castShadow = true;

    const frontBumper = new THREE.Mesh(bumperBarGeo, chromeMat);
    frontBumper.position.set(0, 0.30, halfLen + 0.04);
    const rearBumper = new THREE.Mesh(bumperBarGeo, chromeMat);
    rearBumper.position.set(0, 0.32, -halfLen - 0.04);
    const tailChromeFrame = new THREE.Mesh(tailChromeFrameGeo, chromeMat);
    tailChromeFrame.position.set(0, 0.62, -halfLen);
    const tailInnerBlack = new THREE.Mesh(tailInnerBlackGeo, carbonMat);
    tailInnerBlack.position.set(0, 0.62, -halfLen - 0.01);

    bodyGroup.add(
      hMesh,
      rMesh,
      fVal,
      rVal,
      tubPan,
      roof,
      frontBumper,
      rearBumper,
      tailChromeFrame,
      tailInnerBlack,
    );

    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(sideDoorGeo, paintMat);
      door.position.set(sx * 0.85, 0.55, -0.14);
      door.castShadow = true;
      const fArch = new THREE.Mesh(archCapGeo, paintMat);
      fArch.position.set(sx * 0.84, 0.77, axleZ);
      const rArch = new THREE.Mesh(archCapGeo, paintMat);
      rArch.position.set(sx * 0.84, 0.80, -axleZ);
      const pA = new THREE.Mesh(pillarAGeo, chromeMat);
      pA.position.set(sx * 0.60, 1.06, 0.29);
      pA.rotation.set(0.68, 0, sx * -0.08);
      // Iconic sloping fastback C-sail pillar running to trunk edge
      const sail = new THREE.Mesh(fastbackSailGeo, paintMat);
      sail.position.set(sx * 0.61, 1.08, -1.38);
      sail.rotation.set(-0.29, 0, sx * 0.06);
      const sg = new THREE.Mesh(sideGlassGeo, glassMat);
      sg.position.set(sx * 0.64, 0, 0);
      sg.renderOrder = 2;

      const hoodLouv = new THREE.Mesh(louverInsertGeo, carbonMat);
      hoodLouv.position.set(sx * 0.34, 0.78, 1.38);
      hoodLouv.rotation.x = 0.03;

      // Signature split twin-kidney mesh grilles
      const kFrame = new THREE.Mesh(kidneyChromeGeo, chromeMat);
      kFrame.position.set(sx * 0.40, 0.57, halfLen - 0.01);
      const kGrille = new THREE.Mesh(kidneyGrilleGeo, carbonMat);
      kGrille.position.set(sx * 0.40, 0.57, halfLen + 0.01);

      const uPipe = new THREE.Mesh(underPipeGeo, chromeMat);
      uPipe.position.set(sx * 0.56, 0.22, -halfLen - 0.02);

      bodyGroup.add(door, fArch, rArch, pA, sail, sg, hoodLouv, kFrame, kGrille, uPipe);
    }

    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 1.06, 0.30);
    windshield.rotation.x = 0.68;
    windshield.renderOrder = 2;
    const fastbackGlass = new THREE.Mesh(fastbackGlassGeo, glassMat);
    fastbackGlass.position.set(0, 1.08, -1.36);
    fastbackGlass.rotation.x = -0.29;
    fastbackGlass.renderOrder = 2;
    bodyGroup.add(windshield, fastbackGlass);
  } else {
    // 1965 FONTAINE HARDTOP COUPE (Tempest 389) — Crisp Notchback Muscle Silhouette
    const coreW = 1.24;
    // Long crisp flat hood with slightly forward-raked upper nose lip
    const hoodGeo = extrudeSideProfile(
      [
        [0.44, 0.26],
        [halfLen - 0.14, 0.26],
        [halfLen - 0.04, 0.46],
        [halfLen, 0.72],
        [0.44, 0.78],
      ],
      coreW,
      0.04,
      0.03,
      2,
    );
    // Long flat horizontal notchback trunk deck behind the rear glass
    const trunkGeo = extrudeSideProfile(
      [
        [-halfLen + 0.04, 0.28],
        [-0.86, 0.26],
        [-0.86, 0.81],
        [-halfLen + 0.02, 0.83],
        [-halfLen, 0.58],
      ],
      coreW,
      0.04,
      0.03,
      2,
    );

    const frontApronGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.48, 0.44);
    const rearApronGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.56, 0.46);
    const sideDoorGeo = new THREE.BoxGeometry(0.25, 0.53, 1.62);
    const tubPanGeo = new THREE.BoxGeometry(1.72, 0.08, 1.72);
    const archCapGeo = new THREE.BoxGeometry(0.26, 0.16, 0.96);

    // Classic flat notchback 2-door hardtop roof & crisp C-pillars
    const roofGeo = new THREE.BoxGeometry(1.26, 0.06, 1.12);
    const pillarAGeo = new THREE.BoxGeometry(0.042, 0.045, 0.74);
    const pillarCGeo = new THREE.BoxGeometry(0.11, 0.065, 0.78);
    const windGeo = new THREE.BoxGeometry(1.18, 0.025, 0.70);
    const rearGlassGeo = new THREE.BoxGeometry(1.16, 0.025, 0.72);

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.90, 0.80);
    sideWinShape.lineTo(0.42, 0.78);
    sideWinShape.lineTo(0.14, 1.28);
    sideWinShape.lineTo(-0.84, 1.28);
    sideWinShape.closePath();
    const sideGlassGeo = new THREE.ShapeGeometry(sideWinShape);
    sideGlassGeo.rotateY(-Math.PI / 2);

    // Center hood scoop, twin black grilles divided by painted center peak, chrome window trim, & rear fender peaks
    const scoopBodyGeo = new THREE.BoxGeometry(0.38, 0.085, 0.62);
    const scoopMouthGeo = new THREE.BoxGeometry(0.32, 0.055, 0.08);
    const grilleSlotGeo = new THREE.BoxGeometry(0.56, 0.19, 0.06);
    const grilleChromeGeo = new THREE.BoxGeometry(0.60, 0.23, 0.04);
    const centerPeakGeo = new THREE.BoxGeometry(0.11, 0.30, 0.12);
    const bumperBarGeo = new THREE.BoxGeometry(spec.width * 0.98, 0.13, 0.16);
    const rearRidgeGeo = new THREE.BoxGeometry(0.16, 0.06, 1.38);
    const beltChromeGeo = new THREE.BoxGeometry(0.025, 0.028, 1.36);
    const quarterDividerGeo = new THREE.BoxGeometry(0.025, 0.48, 0.03);
    const handleGeo = new THREE.BoxGeometry(0.03, 0.028, 0.16);
    const wiperGeo = new THREE.BoxGeometry(0.36, 0.018, 0.022);
    const underPipeGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10);
    underPipeGeo.rotateX(Math.PI / 2);

    geometries.push(
      hoodGeo,
      trunkGeo,
      frontApronGeo,
      rearApronGeo,
      sideDoorGeo,
      tubPanGeo,
      archCapGeo,
      roofGeo,
      pillarAGeo,
      pillarCGeo,
      windGeo,
      rearGlassGeo,
      sideGlassGeo,
      scoopBodyGeo,
      scoopMouthGeo,
      grilleSlotGeo,
      grilleChromeGeo,
      centerPeakGeo,
      bumperBarGeo,
      rearRidgeGeo,
      beltChromeGeo,
      quarterDividerGeo,
      handleGeo,
      wiperGeo,
      underPipeGeo,
    );

    const hMesh = new THREE.Mesh(hoodGeo, paintMat);
    hMesh.castShadow = true;
    hMesh.receiveShadow = true;
    const tMesh = new THREE.Mesh(trunkGeo, paintMat);
    tMesh.castShadow = true;
    tMesh.receiveShadow = true;
    const fAp = new THREE.Mesh(frontApronGeo, paintMat);
    fAp.position.set(0, 0.51, halfLen - 0.24);
    const rAp = new THREE.Mesh(rearApronGeo, paintMat);
    rAp.position.set(0, 0.54, -halfLen + 0.25);
    const tubPan = new THREE.Mesh(tubPanGeo, carbonMat);
    tubPan.position.set(0, 0.26, -0.15);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.30, -0.35);
    roof.castShadow = true;

    // Signature centered forward-facing hood scoop + twin chrome windshield wipers
    const scoopBody = new THREE.Mesh(scoopBodyGeo, paintMat);
    scoopBody.position.set(0, 0.78, 1.32);
    const scoopMouth = new THREE.Mesh(scoopMouthGeo, carbonMat);
    scoopMouth.position.set(0, 0.78, 1.61);

    const centerPeak = new THREE.Mesh(centerPeakGeo, paintMat);
    centerPeak.position.set(0, 0.54, halfLen + 0.01);

    const frontBumper = new THREE.Mesh(bumperBarGeo, chromeMat);
    frontBumper.position.set(0, 0.30, halfLen + 0.05);
    const rearBumper = new THREE.Mesh(bumperBarGeo, chromeMat);
    rearBumper.position.set(0, 0.32, -halfLen - 0.05);

    bodyGroup.add(
      hMesh,
      tMesh,
      fAp,
      rAp,
      tubPan,
      roof,
      scoopBody,
      scoopMouth,
      centerPeak,
      frontBumper,
      rearBumper,
    );

    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(sideDoorGeo, paintMat);
      door.position.set(sx * 0.84, 0.54, -0.15);
      door.castShadow = true;
      const fArch = new THREE.Mesh(archCapGeo, paintMat);
      fArch.position.set(sx * 0.83, 0.76, axleZ);
      const rArch = new THREE.Mesh(archCapGeo, paintMat);
      rArch.position.set(sx * 0.83, 0.78, -axleZ);
      const pA = new THREE.Mesh(pillarAGeo, chromeMat);
      pA.position.set(sx * 0.60, 1.05, 0.32);
      pA.rotation.set(0.68, 0, sx * -0.08);
      const pC = new THREE.Mesh(pillarCGeo, paintMat);
      pC.position.set(sx * 0.61, 1.05, -1.04);
      pC.rotation.set(-0.56, 0, sx * 0.08);
      const sg = new THREE.Mesh(sideGlassGeo, glassMat);
      sg.position.set(sx * 0.63, 0, 0);
      sg.renderOrder = 2;

      const rearRidge = new THREE.Mesh(rearRidgeGeo, paintMat);
      rearRidge.position.set(sx * 0.86, 0.84, -1.72);
      const beltTrim = new THREE.Mesh(beltChromeGeo, chromeMat);
      beltTrim.position.set(sx * 0.65, 0.80, -0.22);
      const qDiv = new THREE.Mesh(quarterDividerGeo, chromeMat);
      qDiv.position.set(sx * 0.64, 1.04, -0.34);
      const handle = new THREE.Mesh(handleGeo, chromeMat);
      handle.position.set(sx * 0.97, 0.74, -0.44);

      const wiper = new THREE.Mesh(wiperGeo, chromeMat);
      wiper.position.set(sx * 0.28, 0.80, 0.58);
      wiper.rotation.y = sx * 0.14;

      // Twin split black horizontal grilles with bright chrome trim
      const gFrame = new THREE.Mesh(grilleChromeGeo, chromeMat);
      gFrame.position.set(sx * 0.35, 0.54, halfLen - 0.01);
      const gSlot = new THREE.Mesh(grilleSlotGeo, carbonMat);
      gSlot.position.set(sx * 0.35, 0.54, halfLen + 0.01);

      const uPipe = new THREE.Mesh(underPipeGeo, chromeMat);
      uPipe.position.set(sx * 0.56, 0.21, -halfLen - 0.03);

      bodyGroup.add(
        door,
        fArch,
        rArch,
        pA,
        pC,
        sg,
        rearRidge,
        beltTrim,
        qDiv,
        handle,
        wiper,
        gFrame,
        gSlot,
        uPipe,
      );
    }

    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 1.05, 0.33);
    windshield.rotation.x = 0.68;
    windshield.renderOrder = 2;
    const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
    rearGlass.position.set(0, 1.05, -1.04);
    rearGlass.rotation.x = -0.56;
    rearGlass.renderOrder = 2;
    bodyGroup.add(windshield, rearGlass);
  }

  // =========================================================================
  // 2. AERODYNAMIC SIDE MIRRORS (All 5 cars, rounded vintage mirror on classics)
  // =========================================================================
  const stalkGeo = new THREE.BoxGeometry(0.14, 0.04, 0.06);
  const mirrorHouseGeo = isClassicMuscle
    ? new THREE.CylinderGeometry(0.065, 0.065, 0.1, 12)
    : new THREE.BoxGeometry(0.2, 0.1, 0.13);
  if (isClassicMuscle) mirrorHouseGeo.rotateX(Math.PI / 2);
  const mirrorFaceGeo = new THREE.BoxGeometry(0.14, 0.07, 0.015);
  geometries.push(stalkGeo, mirrorHouseGeo, mirrorFaceGeo);

  for (const sx of [-1, 1]) {
    if (isClassicMuscle && sx < 0) continue; // Classic single driver-side chrome mirror!
    const stalk = new THREE.Mesh(stalkGeo, isClassicMuscle ? chromeMat : carbonMat);
    stalk.position.set(sx * (spec.width * 0.46), isClassicMuscle ? 0.84 : 0.78, 0.62);
    stalk.rotation.z = sx * 0.24;
    const housing = new THREE.Mesh(mirrorHouseGeo, isClassicMuscle ? chromeMat : paintMat);
    housing.position.set(sx * (spec.width * 0.51), isClassicMuscle ? 0.88 : 0.82, 0.60);
    const face = new THREE.Mesh(mirrorFaceGeo, mirrorGlassMat);
    face.position.set(sx * (spec.width * 0.51), isClassicMuscle ? 0.88 : 0.82, 0.53);
    bodyGroup.add(stalk, housing, face);
  }

  // =========================================================================
  // 3. FULL INTERIOR (Seats, Dashboard, Digital Cluster, Console, Wheel & Hands)
  // =========================================================================
  let steeringWheelPivot: THREE.Group | null = null;
  let helmetMesh: THREE.Mesh | null = null;
  {
    const interior = new THREE.Group();
    interior.name = 'Interior_Group';
    bodyGroup.add(interior);

    const floorGeo = new THREE.BoxGeometry(1.34, 0.05, 1.66);
    const consoleGeo = new THREE.BoxGeometry(0.22, 0.25, 1.4);
    const shifterGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.14, 10);
    const seatBaseGeo = new THREE.BoxGeometry(0.43, 0.11, 0.46);
    const seatBackGeo = new THREE.BoxGeometry(0.41, 0.56, 0.11);
    const headrestGeo = new THREE.BoxGeometry(0.24, 0.15, 0.09);
    const bolsterGeo = new THREE.BoxGeometry(0.065, 0.15, 0.42);
    const dashGeo = new THREE.BoxGeometry(1.32, 0.21, 0.4);
    const dashHoodGeo = new THREE.BoxGeometry(0.42, 0.11, 0.2);
    const dashScreenGeo = new THREE.BoxGeometry(0.34, 0.1, 0.02);
    const infoScreenGeo = new THREE.BoxGeometry(0.24, 0.12, 0.02);

    geometries.push(
      floorGeo,
      consoleGeo,
      shifterGeo,
      seatBaseGeo,
      seatBackGeo,
      headrestGeo,
      bolsterGeo,
      dashGeo,
      dashHoodGeo,
      dashScreenGeo,
      infoScreenGeo,
    );

    const seatYOffset = spec.id === 'raijin' ? -0.05 : 0;
    const dashZ = spec.id === 'raijin' ? 0.68 : 0.54;

    const floor = new THREE.Mesh(floorGeo, carbonMat);
    floor.position.set(0, 0.34 + seatYOffset, -0.2);
    const consoleMesh = new THREE.Mesh(consoleGeo, carbonMat);
    consoleMesh.position.set(0, 0.48 + seatYOffset, -0.15);
    const shifter = new THREE.Mesh(shifterGeo, rimMat);
    shifter.position.set(0, 0.65 + seatYOffset, 0.06);
    shifter.rotation.x = -0.2;
    interior.add(floor, consoleMesh, shifter);

    for (const sx of [-1, 1]) {
      const seatX = sx * 0.36;
      const base = new THREE.Mesh(seatBaseGeo, leatherMat);
      base.position.set(seatX, 0.45 + seatYOffset, -0.32);
      base.rotation.x = -0.08;
      const back = new THREE.Mesh(seatBackGeo, leatherMat);
      back.position.set(seatX, 0.72 + seatYOffset, -0.56);
      back.rotation.x = -0.24;
      const head = new THREE.Mesh(headrestGeo, leatherMat);
      head.position.set(seatX, 1.01 + seatYOffset, -0.65);
      head.rotation.x = -0.14;
      interior.add(base, back, head);

      for (const bx of [-1, 1]) {
        const bolster = new THREE.Mesh(bolsterGeo, paintMat);
        bolster.position.set(seatX + bx * 0.19, 0.51 + seatYOffset, -0.32);
        interior.add(bolster);
      }
    }

    const dash = new THREE.Mesh(dashGeo, leatherMat);
    dash.position.set(0, 0.73 + seatYOffset, dashZ);
    const dashHood = new THREE.Mesh(dashHoodGeo, carbonMat);
    dashHood.position.set(0.36, 0.86 + seatYOffset, dashZ - 0.1);
    const dashDisplay = new THREE.Mesh(dashScreenGeo, dashGlowMat);
    dashDisplay.position.set(0.36, 0.8 + seatYOffset, dashZ - 0.21);
    dashDisplay.rotation.x = -0.14;
    const infoDisplay = new THREE.Mesh(infoScreenGeo, dashGlowMat);
    infoDisplay.position.set(0, 0.75 + seatYOffset, dashZ - 0.21);
    infoDisplay.rotation.x = -0.18;
    interior.add(dash, dashHood, dashDisplay, infoDisplay);

    steeringWheelPivot = new THREE.Group();
    steeringWheelPivot.position.set(0.36, 0.78 + seatYOffset, dashZ - 0.3);
    steeringWheelPivot.rotation.x = -0.32;
    interior.add(steeringWheelPivot);

    const colGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.24, 10);
    colGeo.rotateX(Math.PI / 2);
    const swRimGeo = new THREE.TorusGeometry(0.16, 0.022, 10, 26);
    const swHubGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.036, 12);
    swHubGeo.rotateX(Math.PI / 2);
    const swSpokeHGeo = new THREE.BoxGeometry(0.29, 0.028, 0.018);
    const swSpokeVGeo = new THREE.BoxGeometry(0.03, 0.14, 0.018);

    const suitMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.12 });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      emissive: spec.accentColor,
      emissiveIntensity: 0.35,
      roughness: 0.45,
      metalness: 0.15,
    });
    const helmetMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.15,
      metalness: 0.7,
      clearcoat: 1.0,
    });
    materials.push(suitMat, gloveMat, helmetMat);

    const torsoGeo = new THREE.BoxGeometry(0.34, 0.36, 0.18);
    const helmetGeo = new THREE.SphereGeometry(0.112, 14, 12);
    const forearmGeo = new THREE.CylinderGeometry(0.038, 0.046, 0.34, 8);
    forearmGeo.rotateX(Math.PI / 2);
    const handGeo = new THREE.BoxGeometry(0.058, 0.078, 0.072);
    const thumbGeo = new THREE.BoxGeometry(0.028, 0.044, 0.034);

    geometries.push(
      colGeo,
      swRimGeo,
      swHubGeo,
      swSpokeHGeo,
      swSpokeVGeo,
      torsoGeo,
      helmetGeo,
      forearmGeo,
      handGeo,
      thumbGeo,
    );

    const torso = new THREE.Mesh(torsoGeo, suitMat);
    torso.position.set(0.36, 0.71 + seatYOffset, -0.43);
    torso.rotation.x = -0.22;
    const helmet = new THREE.Mesh(helmetGeo, helmetMat);
    helmet.position.set(0.36, 0.96 + seatYOffset, -0.49);
    helmetMesh = helmet;
    interior.add(torso, helmet);

    const col = new THREE.Mesh(colGeo, carbonMat);
    col.position.z = 0.13;
    const swRimMat =
      spec.id === 'tempest'
        ? new THREE.MeshStandardMaterial({ color: 0x9a4d1e, roughness: 0.28, metalness: 0.15 })
        : leatherMat;
    if (spec.id === 'tempest') materials.push(swRimMat);
    const swRim = new THREE.Mesh(swRimGeo, swRimMat);
    const swHub = new THREE.Mesh(swHubGeo, isClassicMuscle ? chromeMat : carbonMat);
    const swSpokeH = new THREE.Mesh(swSpokeHGeo, isClassicMuscle ? chromeMat : rimMat);
    const swSpokeV = new THREE.Mesh(swSpokeVGeo, isClassicMuscle ? chromeMat : rimMat);
    swSpokeV.position.y = -0.07;
    steeringWheelPivot.add(col, swRim, swHub, swSpokeH, swSpokeV);

    for (const hx of [-1, 1]) {
      const palm = new THREE.Mesh(handGeo, gloveMat);
      palm.position.set(hx * 0.158, 0.01, -0.012);
      palm.rotation.z = hx * -0.18;
      const thumb = new THREE.Mesh(thumbGeo, gloveMat);
      thumb.position.set(hx * 0.128, 0.035, -0.018);
      const arm = new THREE.Mesh(forearmGeo, suitMat);
      arm.position.set(hx * 0.185, -0.045, -0.19);
      arm.rotation.set(0.28, hx * -0.14, 0);
      steeringWheelPivot.add(palm, thumb, arm);
    }
  }

  // =========================================================================
  // 4. LOWER SPLITTERS, SIDE SKIRTS & REAR DIFFUSERS (cut clear around wheels)
  // =========================================================================
  if (!isClassicMuscle) {
    const lipGeo = new THREE.BoxGeometry(spec.width * 0.86, 0.055, 0.52);
    const skirtGeo = new THREE.BoxGeometry(0.14, 0.07, 1.52);
    const diffGeo = new THREE.BoxGeometry(spec.width * 0.76, 0.16, 0.34);
    geometries.push(lipGeo, skirtGeo, diffGeo);

    const frontLip = new THREE.Mesh(lipGeo, carbonMat);
    frontLip.position.set(0, 0.19, halfLen - 0.18);
    frontLip.castShadow = true;
    const diffuser = new THREE.Mesh(diffGeo, carbonMat);
    diffuser.position.set(0, 0.24, -halfLen + 0.02);
    bodyGroup.add(frontLip, diffuser);

    for (const sx of [-1, 1]) {
      const skirt = new THREE.Mesh(skirtGeo, carbonMat);
      skirt.position.set(sx * (spec.width * 0.44), 0.2, -0.12);
      bodyGroup.add(skirt);
    }
  }

  // =========================================================================
  // 5. SIGNATURE HEADLIGHTS, TAILLIGHTS, WINGS & EXHAUSTS PER CAR BLUEPRINT
  // =========================================================================
  if (spec.id === 'valkyrie') {
    const hlGeo = new THREE.BoxGeometry(0.42, 0.09, 0.14);
    const tailGeo = new THREE.BoxGeometry(spec.width * 0.74, 0.09, 0.12);
    const wingGeo = new THREE.BoxGeometry(spec.width * 0.86, 0.1, 0.28);
    const ventGeo = new THREE.BoxGeometry(0.64, 0.05, 0.45);
    geometries.push(hlGeo, tailGeo, wingGeo, ventGeo);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(sx * (spec.width * 0.26), noseH - 0.08, halfLen + 0.02);
      hl.rotation.y = sx * 0.08;
      bodyGroup.add(hl);
    }
    const tailBar = new THREE.Mesh(tailGeo, brakeLightMat);
    tailBar.position.set(0, tailH - 0.11, -halfLen - 0.04);
    const ducktail = new THREE.Mesh(wingGeo, paintMat);
    ducktail.position.set(0, tailH + 0.08, -spec.length * 0.44);
    ducktail.rotation.x = -0.32;
    const vent = new THREE.Mesh(ventGeo, carbonMat);
    vent.position.set(0, noseH + 0.11, 1.15);
    bodyGroup.add(tailBar, ducktail, vent);
  } else if (spec.id === 'kitsune') {
    // R34 Rectangular Dual-Projector Headlamps + Iconic Quad Round Crimson Taillights + Twin-Strut GT Wing + Single Cannon Exhaust
    const hlGeo = new THREE.BoxGeometry(0.38, 0.11, 0.10);
    const outerRingGeo = new THREE.TorusGeometry(0.095, 0.028, 10, 22);
    const innerRingGeo = new THREE.TorusGeometry(0.072, 0.024, 10, 20);
    const wingBladeGeo = new THREE.BoxGeometry(spec.width * 0.96, 0.055, 0.30);
    const endplateGeo = new THREE.BoxGeometry(0.04, 0.20, 0.34);
    const strutGeo = new THREE.BoxGeometry(0.045, 0.28, 0.16);
    const cannonGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.26, 14);
    cannonGeo.rotateX(Math.PI / 2);
    geometries.push(hlGeo, outerRingGeo, innerRingGeo, wingBladeGeo, endplateGeo, strutGeo, cannonGeo);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(sx * 0.64, 0.61, halfLen + 0.01);
      hl.rotation.y = sx * 0.06;

      // Quad round taillights (outer bigger + inner smaller per R34 tail)
      const tailOuter = new THREE.Mesh(outerRingGeo, brakeLightMat);
      tailOuter.position.set(sx * 0.68, 0.69, -halfLen - 0.025);
      const tailInner = new THREE.Mesh(innerRingGeo, brakeLightMat);
      tailInner.position.set(sx * 0.45, 0.69, -halfLen - 0.025);

      const strut = new THREE.Mesh(strutGeo, carbonMat);
      strut.position.set(sx * 0.46, tailH + 0.14, -halfLen + 0.22);
      const endplate = new THREE.Mesh(endplateGeo, paintMat);
      endplate.position.set(sx * (spec.width * 0.48), tailH + 0.28, -halfLen + 0.20);
      bodyGroup.add(hl, tailOuter, tailInner, strut, endplate);
    }

    const gtWing = new THREE.Mesh(wingBladeGeo, paintMat);
    gtWing.position.set(0, tailH + 0.29, -halfLen + 0.20);
    gtWing.rotation.x = 0.08;
    const cannon = new THREE.Mesh(cannonGeo, chromeMat);
    cannon.position.set(0.52, 0.24, -halfLen - 0.03);
    bodyGroup.add(gtWing, cannon);
  } else if (spec.id === 'raijin') {
    // Huracán Swept Y-Blade LED Headlamps + Slim Y-Taillights + Quad Paired Exhaust Pipes
    const hlGeo = new THREE.BoxGeometry(0.40, 0.065, 0.16);
    const tailBladeGeo = new THREE.BoxGeometry(0.46, 0.065, 0.10);
    const pipeGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.22, 12);
    pipeGeo.rotateX(Math.PI / 2);
    geometries.push(hlGeo, tailBladeGeo, pipeGeo);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(sx * 0.66, 0.50, halfLen - 0.22);
      hl.rotation.set(0.18, sx * 0.34, sx * -0.14);

      const tl = new THREE.Mesh(tailBladeGeo, brakeLightMat);
      tl.position.set(sx * 0.64, 0.72, -halfLen - 0.02);
      tl.rotation.z = sx * -0.14;

      // Twin paired exhaust pipes on left & right (quad pipes)
      const pOuter = new THREE.Mesh(pipeGeo, chromeMat);
      pOuter.position.set(sx * 0.62, 0.30, -halfLen - 0.01);
      const pInner = new THREE.Mesh(pipeGeo, chromeMat);
      pInner.position.set(sx * 0.48, 0.30, -halfLen - 0.01);
      bodyGroup.add(hl, tl, pOuter, pInner);
    }
  } else if (spec.id === 'brawler') {
    // '68 Barracuda Single Round Outboard Chrome-Bezel Headlamps + Twin Horizontal Tailbar Lenses
    const roundHlGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.08, 16);
    roundHlGeo.rotateX(Math.PI / 2);
    const bezelGeo = new THREE.TorusGeometry(0.115, 0.02, 8, 18);
    const tailLensGeo = new THREE.BoxGeometry(0.58, 0.095, 0.06);
    geometries.push(roundHlGeo, bezelGeo, tailLensGeo);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(roundHlGeo, headlightMat);
      hl.position.set(sx * 0.77, 0.57, halfLen + 0.01);
      const bezel = new THREE.Mesh(bezelGeo, chromeMat);
      bezel.position.set(sx * 0.77, 0.57, halfLen + 0.03);
      const tl = new THREE.Mesh(tailLensGeo, brakeLightMat);
      tl.position.set(sx * 0.48, 0.62, -halfLen - 0.03);
      bodyGroup.add(hl, bezel, tl);
    }
  } else {
    // '65 Fontaine Hardtop (Tempest 389): Signature Vertically Stacked Quad Round Headlamps + Corner Taillights
    const stackRoundHlGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.08, 16);
    stackRoundHlGeo.rotateX(Math.PI / 2);
    const stackBezelGeo = new THREE.TorusGeometry(0.086, 0.016, 8, 18);
    const stackHousingGeo = new THREE.BoxGeometry(0.22, 0.38, 0.07);
    const cornerTailFrameGeo = new THREE.BoxGeometry(0.46, 0.14, 0.06);
    const cornerTailLensGeo = new THREE.BoxGeometry(0.42, 0.10, 0.075);
    geometries.push(
      stackRoundHlGeo,
      stackBezelGeo,
      stackHousingGeo,
      cornerTailFrameGeo,
      cornerTailLensGeo,
    );

    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(stackHousingGeo, chromeMat);
      pod.position.set(sx * 0.76, 0.54, halfLen - 0.01);
      bodyGroup.add(pod);

      for (const lampY of [0.635, 0.455]) {
        const hl = new THREE.Mesh(stackRoundHlGeo, headlightMat);
        hl.position.set(sx * 0.76, lampY, halfLen + 0.015);
        const bez = new THREE.Mesh(stackBezelGeo, chromeMat);
        bez.position.set(sx * 0.76, lampY, halfLen + 0.035);
        bodyGroup.add(hl, bez);
      }

      const tlFrame = new THREE.Mesh(cornerTailFrameGeo, chromeMat);
      tlFrame.position.set(sx * 0.68, 0.62, -halfLen - 0.01);
      const tlLens = new THREE.Mesh(cornerTailLensGeo, brakeLightMat);
      tlLens.position.set(sx * 0.68, 0.62, -halfLen - 0.02);
      bodyGroup.add(tlFrame, tlLens);
    }
  }

  // =========================================================================
  // 6. NEON UNDERGLOW & GROUND CONTACT SHADOW
  // =========================================================================
  const underglowGeo = new THREE.PlaneGeometry(spec.width * 1.15, spec.length * 1.05);
  underglowGeo.rotateX(-Math.PI / 2);
  const underglowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    color: spec.underglowColor,
    transparent: true,
    opacity: isClassicMuscle ? 0.24 : 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  geometries.push(underglowGeo);
  materials.push(underglowMat);
  const underglow = new THREE.Mesh(underglowGeo, underglowMat);
  underglow.position.y = 0.03;
  root.add(underglow);

  const shadowGeo = new THREE.PlaneGeometry(spec.width * 1.38, spec.length * 1.24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  geometries.push(shadowGeo);
  materials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // =========================================================================
  // 7. NITRO EXHAUST FLAME CONES
  // =========================================================================
  const flameGeo = new THREE.ConeGeometry(0.11, 0.85, 10);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.42);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  geometries.push(flameGeo);
  materials.push(flameMat);

  const nitroFlames: THREE.Mesh[] = [];
  const flamePositions: Array<[number, number]> =
    spec.id === 'kitsune'
      ? [[0.52, 0.24]]
      : [
          [0.54, spec.id === 'raijin' ? 0.3 : 0.24],
          [-0.54, spec.id === 'raijin' ? 0.3 : 0.24],
        ];
  for (const [fx, fy] of flamePositions) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, fy, -halfLen);
    flame.visible = false;
    bodyGroup.add(flame);
    nitroFlames.push(flame);
  }

  // =========================================================================
  // 8. FOUR INDEPENDENT WHEELS & STEERING PIVOTS
  // =========================================================================
  const wheelRadius = spec.id === 'brawler' ? 0.37 : spec.id === 'tempest' ? 0.36 : 0.34;
  const wheelWidth = spec.id === 'brawler' ? 0.29 : spec.id === 'tempest' ? 0.26 : 0.26;
  const trackHalf = spec.width * 0.45;

  const wheels: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];

  const wheelCoords: Array<{ x: number; z: number; front: boolean }> = [
    { x: trackHalf, z: axleZ, front: true },
    { x: -trackHalf, z: axleZ, front: true },
    { x: trackHalf, z: -axleZ, front: false },
    { x: -trackHalf, z: -axleZ, front: false },
  ];

  for (const wc of wheelCoords) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wc.x, wheelRadius, wc.z);
    const wheelMesh = createTireAndRim(
      spec,
      wheelRadius,
      wheelWidth,
      tireMat,
      rimMat,
      chromeMat,
      caliperMat,
      geometries,
      materials,
    );
    if (wc.x < 0) wheelMesh.rotation.y = Math.PI;
    steerPivot.add(wheelMesh);
    root.add(steerPivot);
    wheels.push(wheelMesh);
    if (wc.front) frontSteerPivots.push(steerPivot);
  }

  // =========================================================================
  // 9. FORWARD HEADLIGHT SPOTLIGHTS
  // =========================================================================
  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, 0.1, 24);
  bodyGroup.add(headlightTarget);

  const hlColor = isClassicMuscle ? 0xfde68a : 0xdbeafe;
  const headlightLeft = new THREE.SpotLight(hlColor, enableSpotlights ? 12 : 0, 62, 0.44, 0.72, 1.75);
  headlightLeft.position.set(spec.width * 0.3, noseH - 0.05, halfLen - 0.02);
  headlightLeft.target = headlightTarget;

  const headlightRight = new THREE.SpotLight(hlColor, enableSpotlights ? 12 : 0, 62, 0.44, 0.72, 1.75);
  headlightRight.position.set(-spec.width * 0.3, noseH - 0.05, halfLen - 0.02);
  headlightRight.target = headlightTarget;

  bodyGroup.add(headlightLeft, headlightRight);

  const triangleCount = countObjectTriangles(root);

  return {
    root,
    bodyGroup,
    wheels,
    frontSteerPivots,
    steeringWheelPivot,
    helmetMesh,
    brakeLightMat,
    nitroFlames,
    headlightTarget,
    headlightLeft,
    headlightRight,
    triangleCount,
    setPaintColor: (hex: number) => {
      paintMat.color.setHex(hex);
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
