import * as THREE from 'three';
import { box, colored, cyl, mergeParts } from './geometryKit.js';
import { addRipples, createSceneryMaterial, mergeScenery } from './sceneryKit.js';

export interface FrisbeeEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds "Tropical Sunset Beach Cove" (~3 draw calls):
 * golden sandy beach tee & sweeping lagoon coastline, wooden boardwalk,
 * colorful striped beach umbrellas, glowing tiki torches, distant volcanic islands,
 * and turquoise ocean waves!
 */
export function buildFrisbeeEnvironment(): FrisbeeEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Golden sand beach launching peninsula & sweeping shoreline
  parts.push(cyl(9.5, 11.2, 0.7, 24, '#fde68a', 0, -0.35, 2.2));
  parts.push(box(2.4, 0.14, 3.8, '#b45309', 0, 0.04, 0.6)); // wooden tee boardwalk
  parts.push(box(2.1, 0.16, 0.16, '#ffffff', 0, 0.06, -1.1)); // launch line

  // Surrounding cove islets framing the lagoon
  parts.push(cyl(5.2, 6.8, 1.3, 14, '#fcd34d', -11.5, -0.3, -12.5));
  parts.push(cyl(4.8, 6.2, 1.2, 14, '#fcd34d', 11.8, -0.3, -13.2));
  parts.push(cyl(6.5, 8.2, 1.8, 14, '#15803d', -14.5, 0.2, -26.0));
  parts.push(cyl(7.0, 9.0, 2.2, 14, '#166534', 15.0, 0.4, -28.0));

  // 2. Colorful beach umbrellas & towels flanking the launching beach!
  for (const [ux, uz, col] of [
    [-4.8, 0.6, '#f43f5e'],
    [4.8, 0.6, '#0ea5e9'],
    [-5.8, -2.5, '#f59e0b'],
    [5.8, -2.5, '#10b981'],
  ] as const) {
    parts.push(cyl(0.045, 0.05, 2.2, 8, '#f8fafc', ux, 1.1, uz, 0.08, 0, -Math.sign(ux) * 0.1));
    parts.push(colored(new THREE.ConeGeometry(1.35, 0.48, 10), col, ux - Math.sign(ux) * 0.1, 2.22, uz));
    parts.push(box(1.1, 0.04, 1.8, '#ffffff', ux * 0.85, 0.02, uz + 0.5));
  }

  // 3. Warm glowing Tiki Torches lining the tee beach!
  for (const [tx, tz] of [[-2.6, -1.6], [2.6, -1.6], [-4.2, 2.4], [4.2, 2.4]] as const) {
    parts.push(cyl(0.05, 0.06, 1.65, 8, '#78350f', tx, 0.82, tz));
    parts.push(cyl(0.11, 0.07, 0.28, 8, '#92400e', tx, 1.68, tz));
    emissive.push(colored(new THREE.ConeGeometry(0.11, 0.28, 8), '#fbbf24', tx, 1.94, tz));
  }

  // Big warm sunset sun over the tropical ocean horizon
  emissive.push(colored(new THREE.SphereGeometry(4.8, 20, 14), '#fde047', 0, 5.2, -48));

  const staticGeo = mergeScenery(parts);
  const emissiveGeo = mergeParts(emissive);

  const staticMat = createSceneryMaterial({ roughness: 0.68, metalness: 0.04 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const oceanGeo = new THREE.PlaneGeometry(140, 140);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: '#06b6d4',
    roughness: 0.18,
    metalness: 0.24,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.22;
  addRipples(oceanMesh);

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    oceanMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, oceanGeo, oceanMat],
  };
}
