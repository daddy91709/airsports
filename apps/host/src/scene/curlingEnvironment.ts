import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CURLING_CONSTANTS } from '@airsports/game-core';

export interface CurlingEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  iceMesh: THREE.Mesh;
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

function box(w: number, h: number, d: number, col: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  return colored(new THREE.BoxGeometry(w, h, d), col, x, y, z, rx, ry, rz);
}

function cyl(rt: number, rb: number, h: number, segs: number, col: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  return colored(new THREE.CylinderGeometry(rt, rb, h, segs), col, x, y, z, rx, ry, rz);
}

/**
 * Builds "Alpine Cozy Ice Hall" (~3 draw calls):
 * gleaming pebbled ice sheet with iconic Olympic concentric House rings (Blue/White/Red/Button),
 * wooden chalet rink boards, cozy timber rafters, snowy mountain peaks out the back window,
 * warm pendant chalet lamps, and side benches for cheering food spectators!
 */
export function buildCurlingEnvironment(): CurlingEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const hz = CURLING_CONSTANTS.HOUSE_Z;

  // 1. Target House concentric rings painted crisp inside the ice surface (y = 0.004..0.01)
  parts.push(cyl(CURLING_CONSTANTS.HOUSE_RADIUS, CURLING_CONSTANTS.HOUSE_RADIUS, 0.008, 36, '#0284c7', 0, 0.004, hz));
  parts.push(cyl(1.4, 1.4, 0.01, 32, '#f8fafc', 0, 0.005, hz));
  parts.push(cyl(CURLING_CONSTANTS.RED_RADIUS, CURLING_CONSTANTS.RED_RADIUS, 0.012, 32, '#dc2626', 0, 0.006, hz));
  parts.push(cyl(CURLING_CONSTANTS.BUTTON_RADIUS, CURLING_CONSTANTS.BUTTON_RADIUS, 0.014, 24, '#ffffff', 0, 0.007, hz));
  // Centerline, tee line, hog lines & back line
  parts.push(box(0.05, 0.01, 18.8, '#0ea5e9', 0, 0.006, -0.4));
  parts.push(box(4.8, 0.01, 0.06, '#0284c7', 0, 0.006, hz));
  parts.push(box(4.8, 0.01, 0.09, '#dc2626', 0, 0.006, 3.2)); // near hog
  parts.push(box(4.8, 0.01, 0.09, '#dc2626', 0, 0.006, -3.2)); // far hog
  parts.push(box(4.8, 0.01, 0.06, '#334155', 0, 0.006, CURLING_CONSTANTS.OUT_BACK_Z));
  // Rubber hack blocks at launch end
  parts.push(box(0.24, 0.08, 0.14, '#1e293b', -0.22, 0.04, CURLING_CONSTANTS.HACK_Z + 0.55));
  parts.push(box(0.24, 0.08, 0.14, '#1e293b', 0.22, 0.04, CURLING_CONSTANTS.HACK_Z + 0.55));

  // 2. Wooden chalet rink boards & cozy timber walkways
  for (const side of [-1, 1] as const) {
    parts.push(box(0.26, 0.38, 22.5, '#78350f', side * 2.58, 0.19, -0.5));
    parts.push(box(0.32, 0.08, 22.5, '#f59e0b', side * 2.58, 0.40, -0.5));
    parts.push(box(3.4, 0.34, 22.5, '#451a03', side * 4.4, 0.17, -0.5));
    // Spectator warm wooden benches
    parts.push(box(0.95, 0.32, 11.5, '#92400e', side * 3.55, 0.50, -3.0));
  }
  // Far back bumper board
  parts.push(box(5.6, 0.45, 0.35, '#78350f', 0, 0.22, -10.8));

  // 3. Exposed Alpine Chalet Timber Arches & Warm Hanging Pendant Lamps!
  for (const az of [5.5, 0.5, -4.5, -9.5]) {
    for (const side of [-1, 1] as const) {
      parts.push(box(0.34, 6.2, 0.34, '#5c3a21', side * 5.8, 3.1, az));
    }
    parts.push(box(12.2, 0.34, 0.34, '#5c3a21', 0, 6.1, az));
    // Hanging warm chalet lanterns
    for (const lx of [-2.0, 2.0]) {
      parts.push(cyl(0.025, 0.025, 1.0, 6, '#1e293b', lx, 5.5, az));
      emissive.push(cyl(0.22, 0.28, 0.26, 12, '#fef08a', lx, 4.95, az));
    }
  }

  // 4. Snowy Alpine Mountains visible through the grand chalet rear panorama!
  const peaks: ReadonlyArray<readonly [number, number, number, number]> = [
    [-9.5, -24, 6.8, 12.5],
    [-2.5, -27, 8.2, 15.8],
    [5.0, -25, 7.2, 13.5],
    [11.5, -23, 6.4, 11.2],
  ];
  for (const [px, pz, pr, ph] of peaks) {
    parts.push(colored(new THREE.ConeGeometry(pr, ph, 6), '#475569', px, ph * 0.45 - 1.5, pz));
    parts.push(colored(new THREE.ConeGeometry(pr * 0.48 + 0.1, ph * 0.46, 6), '#f8fafc', px, ph * 0.725 - 1.5, pz));
  }
  // Evergreen snowy pines outside the window
  for (const [tx, tz] of [[-6.5, -14], [-3.2, -15.2], [3.4, -14.8], [6.8, -13.8]] as const) {
    parts.push(cyl(0.14, 0.18, 1.4, 6, '#451a03', tx, 0.7, tz));
    parts.push(colored(new THREE.ConeGeometry(1.05, 2.8, 7), '#15803d', tx, 2.4, tz));
    parts.push(colored(new THREE.ConeGeometry(0.62, 1.3, 7), '#e2e8f0', tx, 3.25, tz));
  }

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge curling environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.06 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const iceGeo = new THREE.PlaneGeometry(5.1, 22.5);
  iceGeo.rotateX(-Math.PI / 2);
  const iceMat = new THREE.MeshStandardMaterial({
    color: '#dff6ff',
    roughness: 0.14,
    metalness: 0.18,
  });
  const iceMesh = new THREE.Mesh(iceGeo, iceMat);
  iceMesh.position.set(0, 0, -0.5);

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    iceMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, iceGeo, iceMat],
  };
}
