import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHAMBARA_CONSTANTS } from '@airsports/game-core';

export interface ChambaraEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  outerRingMesh: THREE.Mesh;
  outerRingMat: THREE.MeshStandardMaterial;
  midRingMesh: THREE.Mesh;
  midRingMat: THREE.MeshStandardMaterial;
  innerRingMesh: THREE.Mesh;
  innerRingMat: THREE.MeshStandardMaterial;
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

/** Builds a clean hollow concentric ring using LatheGeometry with vertex color. */
function makeHollowRing(
  rInner: number,
  rOuter: number,
  yBot: number,
  yTop: number,
  hex: string,
  segments = 40,
): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(rInner, yBot),
    new THREE.Vector2(rOuter, yBot),
    new THREE.Vector2(rOuter, yTop),
    new THREE.Vector2(rInner, yTop),
    new THREE.Vector2(rInner, yBot),
  ];
  const raw = new THREE.LatheGeometry(pts, segments);
  return colored(raw, hex, 0, 0, 0);
}

/**
 * Builds the Sunset Pagoda Floating Duel Arena (~6 draw calls total):
 * - 3 dynamic concentric duel rings (`outerRingMesh`, `midRingMesh`, `innerRingMesh`) that flash & sink!
 * - Duel axis aligned along World Z (`-1.08` vs `+1.08`) so P1 faces the iconic Torii/Pagoda
 *   and P2 faces a matching southern Sakura Pavilion & cherry blossom islets in Split-Screen!
 */
export function buildChambaraEnvironment(): ChambaraEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const R1 = CHAMBARA_CONSTANTS.RING_STAGE_1_RADIUS; // 2.50m
  const R2 = CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS; // 1.85m
  const R_MAX = CHAMBARA_CONSTANTS.RING_RADIUS; // 3.15m

  // 1. Dynamic Concentric Arena Rings (built separately so they can warn & sink!)
  const outerParts = [
    makeHollowRing(R1 - 0.02, R_MAX + 0.14, -0.56, 0.0, '#7c2d12', 40),
    makeHollowRing(R1 - 0.01, R_MAX + 0.18, -0.02, 0.04, '#dc2626', 40), // vermilion danger band
  ];
  const outerGeo = mergeGeometries(outerParts, false)!;
  outerParts.forEach((p) => p.dispose());
  const outerRingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.08,
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
  });
  const outerRingMesh = new THREE.Mesh(outerGeo, outerRingMat);

  const midParts = [
    makeHollowRing(R2 - 0.02, R1 + 0.02, -0.56, 0.01, '#92400e', 40),
    makeHollowRing(R2 - 0.01, R1 + 0.04, -0.01, 0.045, '#d97706', 40), // warm cedar mid ring
    makeHollowRing(R1 - 0.14, R1 + 0.02, 0.042, 0.052, '#ef4444', 40), // subtle danger edge trim
  ];
  const midGeo = mergeGeometries(midParts, false)!;
  midParts.forEach((p) => p.dispose());
  const midRingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.08,
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
  });
  const midRingMesh = new THREE.Mesh(midGeo, midRingMat);

  const innerParts = [
    cyl(R2 + 0.02, R2 + 0.08, 0.58, 36, '#78350f', 0, -0.27, 0),
    cyl(R2, R2 + 0.02, 0.08, 36, '#fde68a', 0, 0.015, 0), // inner sand-gold tatami
    makeHollowRing(R2 - 0.12, R2 + 0.02, 0.05, 0.06, '#dc2626', 36), // inner danger edge
    cyl(0.45, 0.45, 0.09, 20, '#b91c1c', 0, 0.02, 0), // center crest
    // Duelist start markers along World Z axis!
    box(0.72, 0.02, 0.14, '#ffffff', 0, 0.062, 1.08),
    box(0.72, 0.02, 0.14, '#ffffff', 0, 0.062, -1.08),
  ];
  const innerGeo = mergeGeometries(innerParts, false)!;
  innerParts.forEach((p) => p.dispose());
  const innerRingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.06,
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
  });
  const innerRingMesh = new THREE.Mesh(innerGeo, innerRingMat);

  // 2. Left & Right wooden spectator viewing piers in the bay
  for (const side of [-1, 1] as const) {
    const px = side * 5.65;
    parts.push(box(2.3, 0.28, 4.8, '#78350f', px, -0.1, 0));
    parts.push(box(2.15, 0.06, 4.65, '#b45309', px, 0.05, 0));
    for (const pz of [-2.0, 0, 2.0]) {
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px - side * 0.95, -0.68, pz));
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px + side * 0.95, -0.68, pz));
      parts.push(cyl(0.055, 0.055, 0.65, 8, '#dc2626', px - side * 1.05, 0.36, pz));
    }
    parts.push(box(0.08, 0.07, 4.2, '#dc2626', px - side * 1.05, 0.64, 0));
  }

  // 3. Glowing paper lanterns on pilings framing both North & South!
  const lanternSpots: ReadonlyArray<readonly [number, number]> = [
    [-3.8, -3.7], [3.8, -3.7], [-3.8, 3.7], [3.8, 3.7],
    [-6.5, -3.6], [6.5, -3.6], [-6.5, 3.6], [6.5, 3.6],
  ];
  for (const [lx, lz] of lanternSpots) {
    parts.push(cyl(0.08, 0.09, 2.3, 8, '#451a03', lx, 0.35, lz));
    parts.push(box(0.32, 0.06, 0.32, '#1e293b', lx, 1.54, lz));
    emissive.push(cyl(0.16, 0.14, 0.38, 10, '#fef08a', lx, 1.74, lz));
    parts.push(colored(new THREE.ConeGeometry(0.28, 0.18, 4), '#1e293b', lx, 2.02, lz, 0, Math.PI / 4, 0));
  }

  // 4. Rocky Sakura Cherry Blossom Islets on BOTH North (-Z) and South (+Z) horizons for Split-Screen!
  const islets: ReadonlyArray<readonly [number, number, number]> = [
    [-7.8, -9.8, 1.15],
    [7.8, -9.8, 1.05],
    [-12.5, -14.0, 1.4],
    [12.5, -14.0, 1.3],
    [-7.6, 10.2, 1.1],
    [7.6, 10.2, 1.12],
    [-11.8, 14.2, 1.35],
    [11.8, 14.2, 1.32],
  ];
  for (const [ix, iz, sc] of islets) {
    parts.push(cyl(2.2 * sc, 2.8 * sc, 1.2, 10, '#475569', ix, -0.5, iz));
    parts.push(cyl(1.9 * sc, 2.1 * sc, 0.35, 10, '#15803d', ix, 0.12, iz));
    parts.push(cyl(0.14 * sc, 0.24 * sc, 2.2 * sc, 8, '#5c3a21', ix, 1.1 * sc, iz, 0.08, 0, 0.12));
    for (const [ox, oy, oz, r, hc] of [
      [0, 2.5, 0, 1.15, '#fbcfe8'],
      [-0.85, 2.15, 0.3, 0.85, '#f9a8d4'],
      [0.85, 2.2, -0.25, 0.88, '#f472b6'],
      [0.1, 2.95, -0.2, 0.78, '#fce7f3'],
    ] as const) {
      parts.push(
        colored(
          new THREE.IcosahedronGeometry(r * sc, 1),
          hc,
          ix + ox * sc,
          oy * sc,
          iz + oz * sc,
        ),
      );
    }
  }

  // 5. Distant Sunset 3-Tier Pagoda Island (-Z North) & Cozy Lakeside Pavilion (+Z South)
  parts.push(cyl(4.8, 5.8, 1.4, 12, '#334155', 0, -0.5, -18.5));
  for (let tier = 0; tier < 3; tier++) {
    const ty = 0.9 + tier * 1.95;
    const w = 3.2 - tier * 0.55;
    parts.push(box(w, 1.2, w, '#b91c1c', 0, ty, -18.5));
    parts.push(colored(new THREE.ConeGeometry(w * 0.98, 0.78, 4), '#1e293b', 0, ty + 0.95, -18.5, 0, Math.PI / 4, 0));
    emissive.push(box(w * 0.42, 0.55, 0.08, '#fde68a', 0, ty, -18.5 + w * 0.52));
  }
  parts.push(cyl(0.06, 0.12, 1.6, 8, '#facc15', 0, 7.6, -18.5));

  // South Pavilion facing Fighter 1 in Split-Screen (+Z side)
  parts.push(cyl(4.2, 5.0, 1.3, 12, '#334155', 0, -0.5, 16.5));
  parts.push(box(3.4, 1.5, 2.8, '#b91c1c', 0, 1.0, 16.5));
  parts.push(colored(new THREE.ConeGeometry(3.2, 1.0, 4), '#1e293b', 0, 2.3, 16.5, 0, Math.PI / 4, 0));
  emissive.push(box(1.2, 0.65, 0.1, '#fde68a', 0, 1.05, 15.05));
  parts.push(cyl(0.06, 0.12, 1.1, 8, '#facc15', 0, 3.2, 16.5));

  // Glowing sunset discs on both horizons
  emissive.push(colored(new THREE.SphereGeometry(5.0, 20, 14), '#fbbf24', 0, 4.6, -38));
  emissive.push(colored(new THREE.SphereGeometry(3.8, 18, 12), '#fb923c', 0, 3.8, 36));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge chambara environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const waterGeo = new THREE.PlaneGeometry(120, 120);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#0e7490',
    roughness: 0.22,
    metalness: 0.35,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = -0.58;

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    waterMesh,
    outerRingMesh,
    outerRingMat,
    midRingMesh,
    midRingMat,
    innerRingMesh,
    innerRingMat,
    disposables: [
      staticGeo,
      staticMat,
      emissiveGeo,
      emissiveMat,
      waterGeo,
      waterMat,
      outerGeo,
      outerRingMat,
      midGeo,
      midRingMat,
      innerGeo,
      innerRingMat,
    ],
  };
}
