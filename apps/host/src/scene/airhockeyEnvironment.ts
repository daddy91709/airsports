import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIRHOCKEY_CONSTANTS } from '@airsports/game-core';

export interface AirHockeyEnvBuild {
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
 * Builds "Neon Arcade Air Hockey Rink" (~2 draw calls):
 * dark glossy ice surface, glowing cyan/magenta rink markings, beveled neon rails
 * with real recessed goal pockets, arcade floor, side lounge stools & corner cabinets!
 */
export function buildAirHockeyEnvironment(): AirHockeyEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const hw = AIRHOCKEY_CONSTANTS.TABLE_HALF_W;
  const hl = AIRHOCKEY_CONSTANTS.TABLE_HALF_L;
  const ty = AIRHOCKEY_CONSTANTS.TABLE_Y;
  const gw = AIRHOCKEY_CONSTANTS.GOAL_HALF_W;

  // 1. Arcade floor & outer neon hall borders
  parts.push(box(16, 0.25, 16, '#0f172a', 0, -0.125, 0));
  parts.push(box(11, 0.02, 9.5, '#1e1b4b', 0, 0.005, 0));
  parts.push(box(16, 6, 0.4, '#090d1f', 0, 2.8, -5.8));
  parts.push(box(0.4, 6, 16, '#0c1028', -6.2, 2.8, 0));
  parts.push(box(0.4, 6, 16, '#0c1028', 6.2, 2.8, 0));

  // Side lounge benches for cheering food spectators
  for (const side of [-1, 1] as const) {
    parts.push(box(1.0, 0.42, 4.6, '#1e293b', side * 3.15, 0.21, 0));
    parts.push(box(0.88, 0.08, 4.4, side < 0 ? '#06b6d4' : '#ec4899', side * 3.15, 0.44, 0));
  }

  // Sleek neon-framed 3D arcade side scoreboard console mounted flush beside the left rail (0 extra DC!)
  const sbX = -(hw + 0.72);
  parts.push(box(0.84, 0.16, 2.16, '#0f172a', sbX, ty + 0.02, 0));
  parts.push(box(0.14, ty - 0.08, 1.5, '#1e293b', sbX, (ty - 0.08) / 2, 0));
  emissive.push(box(0.88, 0.025, 0.035, '#fb7185', sbX, ty + 0.105, -1.07));
  emissive.push(box(0.88, 0.025, 0.035, '#38bdf8', sbX, ty + 0.105, 1.07));
  emissive.push(box(0.035, 0.025, 2.16, '#22d3ee', sbX - 0.42, ty + 0.105, 0));
  emissive.push(box(0.035, 0.025, 2.16, '#f472b6', sbX + 0.42, ty + 0.105, 0));

  // 2. Table base cabinet & legs
  parts.push(box(hw * 2 + 0.36, 0.22, hl * 2 + 0.36, '#1e293b', 0, ty - 0.14, 0));
  for (const [lx, lz] of [[-hw * 0.85, -hl * 0.78], [hw * 0.85, -hl * 0.78], [-hw * 0.85, hl * 0.78], [hw * 0.85, hl * 0.78]] as const) {
    parts.push(box(0.14, ty - 0.2, 0.14, '#0f172a', lx, (ty - 0.2) / 2, lz));
  }

  // 3. Smooth icy neon playing surface
  parts.push(box(hw * 2, 0.06, hl * 2, '#0c4a6e', 0, ty - 0.03, 0));
  parts.push(box(hw * 2 - 0.06, 0.01, hl * 2 - 0.06, '#e0f2fe', 0, ty - 0.002, 0));

  // Center line & circle + goal creases (emissive!)
  emissive.push(box(hw * 2 - 0.02, 0.008, 0.035, '#06b6d4', 0, ty + 0.005, 0));
  emissive.push(
    colored(
      new THREE.RingGeometry(0.28, 0.32, 32),
      '#ec4899',
      0,
      ty + 0.006,
      0,
      -Math.PI / 2,
      0,
      0,
    ),
  );
  for (const endSign of [-1, 1] as const) {
    const col = endSign < 0 ? '#f43f5e' : '#38bdf8';
    emissive.push(
      colored(
        new THREE.RingGeometry(gw - 0.02, gw + 0.02, 24, 1, 0, Math.PI),
        col,
        0,
        ty + 0.006,
        endSign * hl,
        -Math.PI / 2,
        0,
        endSign < 0 ? Math.PI : 0,
      ),
    );
  }

  // 4. Side rails & split end rails framing real recessed goal pockets
  const railH = 0.12;
  const railW = 0.14;
  for (const side of [-1, 1] as const) {
    parts.push(box(railW, railH, hl * 2 + railW * 2, '#0f172a', side * (hw + railW / 2), ty + railH / 2 - 0.02, 0));
    emissive.push(box(0.03, 0.028, hl * 2, side < 0 ? '#22d3ee' : '#f472b6', side * (hw + 0.02), ty + railH - 0.015, 0));
  }
  const endSegLen = hw - gw;
  for (const endSign of [-1, 1] as const) {
    const goalCol = endSign < 0 ? '#fb7185' : '#38bdf8';
    for (const side of [-1, 1] as const) {
      const segX = side * (gw + endSegLen / 2);
      parts.push(box(endSegLen, railH, railW, '#0f172a', segX, ty + railH / 2 - 0.02, endSign * (hl + railW / 2)));
      emissive.push(box(endSegLen, 0.028, 0.03, goalCol, segX, ty + railH - 0.015, endSign * (hl + 0.02)));
    }
    // Recessed glowing goal slot backdrop
    emissive.push(box(gw * 2, 0.06, 0.04, goalCol, 0, ty + 0.02, endSign * (hl + railW + 0.02)));
  }

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge airhockey environment');

  return {
    staticMesh: new THREE.Mesh(
      staticGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.16 }),
    ),
    emissiveMesh: new THREE.Mesh(emissiveGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    disposables: [staticGeo, emissiveGeo],
  };
}
