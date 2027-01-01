import * as THREE from 'three';
import { PINGPONG_CONSTANTS } from '@airsports/game-core';
import { box, mergeParts } from './geometryKit.js';
import { createSceneryMaterial, mergeScenery } from './sceneryKit.js';

export interface PingPongEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds "Arcade Neon Table Tennis Loft" (~2 draw calls):
 * tournament blue ping-pong table with white borders & net, hardwood loft floor,
 * brick & neon arcade walls, glowing lounge booths & stools for cheering food spectators!
 */
export function buildPingPongEnvironment(): PingPongEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const hw = PINGPONG_CONSTANTS.TABLE_HALF_W;
  const hl = PINGPONG_CONSTANTS.TABLE_HALF_L;
  const ty = PINGPONG_CONSTANTS.TABLE_Y;
  const nh = PINGPONG_CONSTANTS.NET_HEIGHT;

  // 1. Warm loft hardwood floor & brick walls
  parts.push(box(18, 0.3, 18, '#78350f', 0, -0.15, 0));
  parts.push(box(13.5, 0.02, 12.0, '#1e293b', 0, 0.005, 0)); // sleek dark tournament court rug
  parts.push(box(18, 7.5, 0.4, '#451a03', 0, 3.6, -6.4)); // north brick loft wall
  parts.push(box(18, 7.5, 0.4, '#451a03', 0, 3.6, 6.4));  // south brick loft wall (for 2P split-screen!)
  parts.push(box(0.4, 7.5, 16, '#3b1506', -6.8, 3.6, 0));
  parts.push(box(0.4, 7.5, 16, '#3b1506', 6.8, 3.6, 0));

  // Neon arcade trim tubes along back & side walls
  emissive.push(box(10.5, 0.14, 0.12, '#38bdf8', 0, 3.9, -6.12));
  emissive.push(box(7.8, 0.12, 0.12, '#f472b6', 0, 3.55, -6.12));
  emissive.push(box(10.5, 0.14, 0.12, '#f472b6', 0, 3.9, 6.12));
  emissive.push(box(7.8, 0.12, 0.12, '#38bdf8', 0, 3.55, 6.12));
  emissive.push(box(0.12, 0.12, 9.5, '#facc15', -6.5, 3.4, -0.5));
  emissive.push(box(0.12, 0.12, 9.5, '#facc15', 6.5, 3.4, -0.5));

  // 2. Tournament Royal-Blue Ping Pong Table + White Lines + Net
  parts.push(box(hw * 2 + 0.02, 0.08, hl * 2 + 0.02, '#0369a1', 0, ty - 0.04, 0));
  // Crisp white border & center line
  parts.push(box(hw * 2 + 0.04, 0.012, 0.045, '#f8fafc', 0, ty + 0.004, -(hl - 0.015)));
  parts.push(box(hw * 2 + 0.04, 0.012, 0.045, '#f8fafc', 0, ty + 0.004, hl - 0.015));
  parts.push(box(0.045, 0.012, hl * 2 + 0.02, '#f8fafc', -(hw - 0.015), ty + 0.004, 0));
  parts.push(box(0.045, 0.012, hl * 2 + 0.02, '#f8fafc', hw - 0.015, ty + 0.004, 0));
  parts.push(box(0.03, 0.012, hl * 2 - 0.02, '#f8fafc', 0, ty + 0.004, 0));
  // Table steel undercarriage legs
  for (const [lx, lz] of [
    [-hw * 0.78, -hl * 0.7],
    [hw * 0.78, -hl * 0.7],
    [-hw * 0.78, hl * 0.7],
    [hw * 0.78, hl * 0.7],
  ] as const) {
    parts.push(box(0.09, ty - 0.06, 0.09, '#1e293b', lx, (ty - 0.06) / 2, lz));
  }
  // Center net & white top tape
  parts.push(box(hw * 2 + 0.24, nh, 0.022, '#334155', 0, ty + nh / 2, 0));
  parts.push(box(hw * 2 + 0.26, 0.03, 0.03, '#ffffff', 0, ty + nh, 0));
  parts.push(box(0.055, nh + 0.04, 0.055, '#0f172a', -(hw + 0.12), ty + (nh + 0.04) / 2, 0));
  parts.push(box(0.055, nh + 0.04, 0.055, '#0f172a', hw + 0.12, ty + (nh + 0.04) / 2, 0));

  // 3. Cozy side lounge benches & retro arcade cabinets!
  for (const side of [-1, 1] as const) {
    parts.push(box(1.1, 0.42, 4.8, '#1e293b', side * 4.45, 0.21, -0.5));
    parts.push(box(0.98, 0.1, 4.65, '#f59e0b', side * 4.45, 0.45, -0.5));
    // Arcade cabinet in back corner
    parts.push(box(0.95, 2.1, 0.95, '#312e81', side * 4.8, 1.05, -5.2));
    emissive.push(box(0.74, 0.55, 0.06, side < 0 ? '#38bdf8' : '#fb7185', side * 4.8, 1.45, -4.7));
  }

  const staticGeo = mergeScenery(parts);
  const emissiveGeo = mergeParts(emissive);

  return {
    staticMesh: new THREE.Mesh(
      staticGeo,
      createSceneryMaterial({ roughness: 0.55, metalness: 0.1 }),
    ),
    emissiveMesh: new THREE.Mesh(emissiveGeo, new THREE.MeshBasicMaterial({ vertexColors: true })),
    disposables: [staticGeo, emissiveGeo],
  };
}
