import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TENNIS_CONSTANTS } from '@airsports/game-core';

export interface TennisEnvBuild {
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
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  const m = new THREE.Matrix4().makeTranslation(x, y, z);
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
 * Builds "Sunny Resort Doubles Tennis Stadium" (~2 draw calls):
 * ocean-blue hardcourt inside coral-terracotta apron, regulation doubles/singles/service lines,
 * tensioned net & posts, umpire chair, terraced spectator stands & resort hedges!
 */
export function buildTennisEnvironment(): TennisEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const hw = TENNIS_CONSTANTS.COURT_HALF_W;
  const hl = TENNIS_CONSTANTS.COURT_HALF_L;
  const singlesHW = hw * 0.78;
  const serviceZ = 4.15;

  // 1. Coral resort apron + grass border + ocean-blue hardcourt
  parts.push(box(32, 0.3, 36, '#15803d', 0, -0.15, 0));
  parts.push(box(hw * 2 + 5.6, 0.04, hl * 2 + 6.4, '#ea580c', 0, 0.01, 0));
  parts.push(box(hw * 2 + 0.1, 0.05, hl * 2 + 0.1, '#0284c7', 0, 0.018, 0));

  // Crisp regulation white court lines
  const ly = 0.046;
  const lw = 0.085;
  parts.push(box(hw * 2 + lw, 0.01, lw, '#f8fafc', 0, ly, -hl));
  parts.push(box(hw * 2 + lw, 0.01, lw, '#f8fafc', 0, ly, hl));
  parts.push(box(lw, 0.01, hl * 2 + lw, '#f8fafc', -hw, ly, 0));
  parts.push(box(lw, 0.01, hl * 2 + lw, '#f8fafc', hw, ly, 0));
  // Singles sidelines
  parts.push(box(lw, 0.01, hl * 2, '#f8fafc', -singlesHW, ly, 0));
  parts.push(box(lw, 0.01, hl * 2, '#f8fafc', singlesHW, ly, 0));
  // Service lines & center service line
  parts.push(box(singlesHW * 2, 0.01, lw, '#f8fafc', 0, ly, -serviceZ));
  parts.push(box(singlesHW * 2, 0.01, lw, '#f8fafc', 0, ly, serviceZ));
  parts.push(box(lw, 0.01, serviceZ * 2, '#f8fafc', 0, ly, 0));
  // Center baseline ticks
  parts.push(box(lw, 0.01, 0.35, '#f8fafc', 0, ly, -(hl - 0.18)));
  parts.push(box(lw, 0.01, 0.35, '#f8fafc', 0, ly, hl - 0.18));

  // 2. Tensioned net, top white band & steel posts
  const nh = TENNIS_CONSTANTS.NET_HEIGHT;
  parts.push(box(hw * 2 + 1.0, nh - 0.06, 0.06, '#334155', 0, (nh - 0.06) / 2 + 0.05, 0));
  parts.push(box(hw * 2 + 1.08, 0.09, 0.08, '#ffffff', 0, nh, 0));
  parts.push(box(0.06, nh + 0.04, 0.08, '#f8fafc', 0, nh / 2, 0)); // center strap
  parts.push(box(0.16, nh + 0.12, 0.16, '#14532d', -(hw + 0.56), (nh + 0.12) / 2, 0));
  parts.push(box(0.16, nh + 0.12, 0.16, '#14532d', hw + 0.56, (nh + 0.12) / 2, 0));

  // 3. Umpire Chair & Side Terraced Spectator Bleachers
  parts.push(box(0.9, 1.45, 0.9, '#1e293b', -(hw + 1.65), 0.725, 0));
  parts.push(box(0.78, 0.25, 0.78, '#f8fafc', -(hw + 1.65), 1.56, 0));
  for (const side of [-1, 1] as const) {
    parts.push(box(1.9, 0.55, 11.5, '#fef3c7', side * (hw + 4.3), 0.275, 0));
    parts.push(box(1.4, 1.05, 11.5, '#fde68a', side * (hw + 5.7), 0.525, 0));
    // Hedges framing stadium walls
    parts.push(box(0.9, 0.95, 15.0, '#166534', side * (hw + 7.1), 0.475, 0));
  }
  // Low back wall with sunlit banner
  parts.push(box(20, 1.4, 0.6, '#1e3a8a', 0, 0.7, -(hl + 3.8)));
  emissive.push(box(12, 0.18, 0.1, '#a3e635', 0, 1.45, -(hl + 3.45)));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge tennis environment');

  return {
    staticMesh: new THREE.Mesh(
      staticGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }),
    ),
    emissiveMesh: new THREE.Mesh(emissiveGeo, new THREE.MeshBasicMaterial({ vertexColors: true })),
    disposables: [staticGeo, emissiveGeo],
  };
}
