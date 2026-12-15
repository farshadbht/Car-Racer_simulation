import * as THREE from 'three';

export interface MovieTourRig {
  posCurve: THREE.CatmullRomCurve3;
  lookCurve: THREE.CatmullRomCurve3;
  sample: (elapsedSec: number, outPos: THREE.Vector3, outLook: THREE.Vector3) => void;
}

const TOUR_DURATION_SEC = 76;

/**
 * Smooth closed-loop Catmull-Rom cinematic tour gliding slowly through:
 * 1. Kurogane Spire Core canyon
 * 2. Kurogane 28m Neon Waterfall plaza
 * 3. Akatsuki Neon Market & shop signs
 * 4. Cable-Stayed Arch Bridge & Canal
 * 5. Elevated Minato Viaduct & Harbor Docks
 */
export function createCityMovieTour(): MovieTourRig {
  const posPoints = [
    new THREE.Vector3(0, 13.5, -240),
    new THREE.Vector3(172, 11.0, -175),
    new THREE.Vector3(198, 12.5, -35),
    new THREE.Vector3(174, 9.2, 146),
    new THREE.Vector3(315, 13.0, 142),
    new THREE.Vector3(446, 20.5, -18),
    new THREE.Vector3(410, 16.5, 220),
    new THREE.Vector3(55, 8.5, 152),
    new THREE.Vector3(-172, 6.8, 146),
    new THREE.Vector3(-295, 14.5, 45),
    new THREE.Vector3(-155, 22.0, -210),
  ];

  const lookPoints = [
    new THREE.Vector3(0, 14.0, -140),
    new THREE.Vector3(196, 15.0, -248),
    new THREE.Vector3(212, 8.0, -120),
    new THREE.Vector3(235, 8.0, 150),
    new THREE.Vector3(450, 11.5, 95),
    new THREE.Vector3(450, 9.0, 110),
    new THREE.Vector3(260, 7.0, 160),
    new THREE.Vector3(-90, 7.5, 150),
    new THREE.Vector3(-85, 8.5, 152),
    new THREE.Vector3(-190, 12.0, -80),
    new THREE.Vector3(-10, 16.0, -150),
  ];

  const posCurve = new THREE.CatmullRomCurve3(posPoints, true, 'catmullrom', 0.45);
  const lookCurve = new THREE.CatmullRomCurve3(lookPoints, true, 'catmullrom', 0.45);

  return {
    posCurve,
    lookCurve,
    sample: (elapsedSec, outPos, outLook) => {
      const u = ((elapsedSec / TOUR_DURATION_SEC) % 1 + 1) % 1;
      posCurve.getPointAt(u, outPos);
      lookCurve.getPointAt(u, outLook);
    },
  };
}
