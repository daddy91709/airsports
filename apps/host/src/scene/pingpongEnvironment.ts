import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PINGPONG_CONSTANTS } from '@airsports/game-core';

export interface PingPongEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

function colored(
  raw: THREE.BufferGeometry,
  hex: string,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  const cols = new Float32Array(count * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function box(w: number, h: number, d: number, col: string, x: number, y: number, z: number) {
  return colored(new THREE.BoxGeometry(w, h, d), col, x, y, z);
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

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge pingpong environment');

  return {
    staticMesh: new THREE.Mesh(
      staticGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
    ),
    emissiveMesh: new THREE.Mesh(emissiveGeo, new THREE.MeshBasicMaterial({ vertexColors: true })),
    disposables: [staticGeo, emissiveGeo],
  };
}
