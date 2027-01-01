import * as THREE from 'three';
import { SHUFFLEBOARD_CONSTANTS } from '@airsports/game-core';
import { box, colored, cyl, mergeParts } from './geometryKit.js';
import { addRipples, createSceneryMaterial, mergeScenery } from './sceneryKit.js';

export interface ShuffleEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds "Sunset Cruise Lido Deck Shuffleboard" (~3 draw calls):
 * varnished maple shuffleboard table with vibrant 7/8/10 scoring zones & dark gutter cradle,
 * warm teak cruise ship deck, white maritime safety railings, cruise string lights, & open sunset ocean!
 */
export function buildShuffleboardEnvironment(): ShuffleEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const ty = SHUFFLEBOARD_CONSTANTS.TABLE_Y;

  // 1. Cruise ship teak lido deck & maritime white railings
  parts.push(box(14.5, 0.4, 18.5, '#92400e', 0, -0.2, 0));
  parts.push(box(14.7, 0.45, 0.35, '#f8fafc', 0, 0.22, -9.1));
  for (const side of [-1, 1] as const) {
    parts.push(box(0.28, 0.45, 18.5, '#f8fafc', side * 7.2, 0.22, 0));
    for (let z = -8; z <= 8; z += 3.2) {
      parts.push(cyl(0.055, 0.055, 1.05, 8, '#f8fafc', side * 7.1, 0.9, z));
    }
    parts.push(box(0.09, 0.09, 17.5, '#f59e0b', side * 7.1, 1.42, 0));
    // Overhead cruise string-light poles & glowing warm bulbs
    for (const pz of [-6, 0, 6]) {
      parts.push(cyl(0.06, 0.06, 3.6, 8, '#e2e8f0', side * 5.2, 1.8, pz));
      emissive.push(colored(new THREE.SphereGeometry(0.14, 10, 8), '#fef08a', side * 5.2, 3.6, pz));
    }
    // Cozy deck loungers
    parts.push(box(1.15, 0.32, 3.4, '#38bdf8', side * 4.4, 0.16, -2.0));
  }
  for (let x = -6; x <= 6; x += 2.4) {
    parts.push(cyl(0.055, 0.055, 1.05, 8, '#f8fafc', x, 0.9, -9.0));
  }
  parts.push(box(14.2, 0.09, 0.09, '#f59e0b', 0, 1.42, -9.0));

  // 2. Gleaming Varnished Shuffleboard Table + Gutter Cradle + 7/8/10 Scoring Zones!
  parts.push(box(2.55, 0.16, 11.4, '#3b0764', 0, ty - 0.14, -0.2)); // deep plum gutter cradle
  parts.push(box(2.65, 0.26, 0.16, '#581c87', 0, ty - 0.02, -5.85)); // far bumper wall
  parts.push(box(0.16, 0.26, 11.5, '#581c87', -1.24, ty - 0.02, -0.2));
  parts.push(box(0.16, 0.26, 11.5, '#581c87', 1.24, ty - 0.02, -0.2));
  // Pedestal legs
  for (const lz of [-3.8, 0, 3.8]) {
    parts.push(box(1.4, ty - 0.18, 0.34, '#4c1d95', 0, (ty - 0.18) / 2, lz));
  }
  // Polished golden maple playfield
  parts.push(box(1.94, 0.08, 10.2, '#fde68a', 0, ty - 0.04, -0.15));
  // Vibrant painted scoring zones (7, 8, 10, & glowing Hanger strip!)
  parts.push(box(1.92, 0.012, 1.22, '#38bdf8', 0, ty + 0.005, -2.42)); // 7-zone
  parts.push(box(1.92, 0.012, 1.08, '#c084fc', 0, ty + 0.005, -3.60)); // 8-zone
  parts.push(box(1.92, 0.012, 0.78, '#f43f5e', 0, ty + 0.005, -4.55)); // 10-zone
  emissive.push(box(1.94, 0.016, 0.26, '#facc15', 0, ty + 0.008, -5.08)); // 15pt Hanger lip!
  // Crisp white divider lines
  for (const dz of [-1.8, -3.05, -4.15, -4.92]) {
    parts.push(box(1.94, 0.016, 0.045, '#ffffff', 0, ty + 0.008, dz));
  }

  // Setting sunset sun over the ocean
  emissive.push(colored(new THREE.SphereGeometry(4.5, 18, 12), '#fb923c', 0, 4.2, -44));

  const staticGeo = mergeScenery(parts);
  const emissiveGeo = mergeParts(emissive);

  const oceanGeo = new THREE.PlaneGeometry(140, 140);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.2, metalness: 0.3 });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -2.2;
  addRipples(oceanMesh);

  return {
    staticMesh: new THREE.Mesh(
      staticGeo,
      createSceneryMaterial({ roughness: 0.48, metalness: 0.1 }),
    ),
    emissiveMesh: new THREE.Mesh(emissiveGeo, new THREE.MeshBasicMaterial({ vertexColors: true })),
    oceanMesh,
    disposables: [staticGeo, emissiveGeo, oceanGeo, oceanMat],
  };
}
