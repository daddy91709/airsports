import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHAMBARA_CONSTANTS } from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';

export interface ChambaraSpectatorSpot {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seated: boolean;
  seed: number;
}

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

const SPECTATOR_CHARS: readonly CharacterId[] = [
  'burger',
  'gyoza',
  'broccoli',
  'hotdog',
  'nigiri',
  'carrot',
];

interface StandPlacement {
  cx: number;
  cz: number;
  frontXs: readonly number[];
  backXs: readonly number[];
  bannerColor: string;
  charOffset: number;
}

const STAND_PLACEMENTS: readonly StandPlacement[] = [
  // North stands (clearly visible behind Torii framing in 1P & Split-Screen P1!)
  { cx: -4.55, cz: -5.65, frontXs: [-1.02, 0, 1.02], backXs: [-0.68, 0.68], bannerColor: '#ef4444', charOffset: 0 },
  { cx: 4.55, cz: -5.65, frontXs: [-1.02, 0, 1.02], backXs: [-0.68, 0.68], bannerColor: '#f59e0b', charOffset: 3 },
  // South stands (visible to P2 in Split-Screen & 360° Bracket Orbit!)
  { cx: -4.55, cz: 5.65, frontXs: [-0.68, 0.68], backXs: [-0.68, 0.68], bannerColor: '#f59e0b', charOffset: 1 },
  { cx: 4.55, cz: 5.65, frontXs: [-0.68, 0.68], backXs: [-0.68, 0.68], bannerColor: '#ef4444', charOffset: 4 },
];

function standLocalToWorld(cx: number, cz: number, faceYaw: number, lx: number, ly: number, lz: number) {
  const cosY = Math.cos(faceYaw);
  const sinY = Math.sin(faceYaw);
  return {
    x: cx + lx * cosY + lz * sinY,
    y: ly,
    z: cz - lx * sinY + lz * cosY,
  };
}

/** Exact spectator seat & pier anchors derived directly from stand geometry (zero clipping!). */
export const CHAMBARA_SPECTATOR_SPOTS: ReadonlyArray<ChambaraSpectatorSpot> = (() => {
  const list: ChambaraSpectatorSpot[] = [];
  let seed = 0.25;
  for (const st of STAND_PLACEMENTS) {
    const faceYaw = Math.atan2(-st.cx, -st.cz);
    st.frontXs.forEach((lx, i) => {
      const p = standLocalToWorld(st.cx, st.cz, faceYaw, lx, 0.08, 0.42);
      list.push({
        characterId: SPECTATOR_CHARS[(st.charOffset + i) % SPECTATOR_CHARS.length]!,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: faceYaw,
        seated: true,
        seed,
      });
      seed += 0.67;
    });
    st.backXs.forEach((lx, i) => {
      const p = standLocalToWorld(st.cx, st.cz, faceYaw, lx, 0.62, -0.56);
      list.push({
        characterId: SPECTATOR_CHARS[(st.charOffset + i + 3) % SPECTATOR_CHARS.length]!,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: faceYaw,
        seated: true,
        seed,
      });
      seed += 0.73;
    });
  }
  // 4 standing cheering spectators on the East & West side piers
  const pierSpots: ReadonlyArray<{ x: number; z: number; characterId: CharacterId }> = [
    { x: -5.3, z: -0.95, characterId: 'burger' },
    { x: -5.3, z: 0.95, characterId: 'broccoli' },
    { x: 5.3, z: -0.95, characterId: 'hotdog' },
    { x: 5.3, z: 0.95, characterId: 'nigiri' },
  ];
  for (const ps of pierSpots) {
    list.push({
      characterId: ps.characterId,
      x: ps.x,
      y: 0.08,
      z: ps.z,
      yaw: Math.atan2(-ps.x, -ps.z),
      seated: false,
      seed,
    });
    seed += 0.81;
  }
  return list;
})();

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

/** Transforms a local geometry into a stand's angled world coordinates (zero extra draw calls!). */
function transformToStand(
  geo: THREE.BufferGeometry,
  cx: number,
  cz: number,
  faceYaw: number,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(cx, 0, cz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, faceYaw, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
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

/** Builds a small carved stone lantern (tōrō) for pagoda/pavilion shores & sakura islets. */
function addStoneLantern(
  parts: THREE.BufferGeometry[],
  emissive: THREE.BufferGeometry[],
  x: number,
  y: number,
  z: number,
  scale = 1,
): void {
  const s = scale;
  parts.push(box(0.46 * s, 0.14 * s, 0.46 * s, '#475569', x, y + 0.07 * s, z));
  parts.push(cyl(0.11 * s, 0.14 * s, 0.48 * s, 6, '#64748b', x, y + 0.38 * s, z));
  parts.push(box(0.38 * s, 0.08 * s, 0.38 * s, '#475569', x, y + 0.66 * s, z));
  emissive.push(box(0.22 * s, 0.22 * s, 0.22 * s, '#fde68a', x, y + 0.81 * s, z));
  // Thin stone corner ribs framing the warm light box
  for (const sx of [-0.11, 0.11]) {
    for (const sz of [-0.11, 0.11]) {
      parts.push(box(0.045 * s, 0.24 * s, 0.045 * s, '#334155', x + sx * s, y + 0.81 * s, z + sz * s));
    }
  }
  parts.push(colored(new THREE.ConeGeometry(0.38 * s, 0.24 * s, 4), '#475569', x, y + 1.04 * s, z, 0, Math.PI / 4, 0));
  parts.push(colored(new THREE.SphereGeometry(0.055 * s, 8, 6), '#94a3b8', x, y + 1.18 * s, z));
}

/** Builds a detailed tiered timber spectator stand (spalti) with canopy, lanterns, railings & nobori banners. */
function buildStand(
  parts: THREE.BufferGeometry[],
  emissive: THREE.BufferGeometry[],
  st: StandPlacement,
): void {
  const faceYaw = Math.atan2(-st.cx, -st.cz);
  const addS = (g: THREE.BufferGeometry) => parts.push(transformToStand(g, st.cx, st.cz, faceYaw));
  const addE = (g: THREE.BufferGeometry) => emissive.push(transformToStand(g, st.cx, st.cz, faceYaw));

  // Water pilings & cross-bracing beams
  for (const lx of [-1.5, -0.5, 0.5, 1.5]) {
    addS(cyl(0.095, 0.11, 1.15, 8, '#451a03', lx, -0.45, 0.78));
    addS(cyl(0.095, 0.11, 1.15, 8, '#451a03', lx, -0.45, -0.78));
  }
  addS(box(3.35, 0.09, 0.09, '#3b1808', 0, -0.35, 0.78));
  addS(box(3.35, 0.09, 0.09, '#3b1808', 0, -0.35, -0.78));

  // Tier 1 main deck + cedar plank top
  addS(box(3.4, 0.24, 1.9, '#78350f', 0, -0.06, 0));
  addS(box(3.3, 0.04, 1.8, '#b45309', 0, 0.07, 0));
  // Subtle deck fascia trim strip facing arena
  addS(box(3.42, 0.08, 0.06, '#b91c1c', 0, 0.02, 0.96));

  // Tier 1 front seating bench (top surface y = 0.34)
  addS(box(3.0, 0.07, 0.38, '#92400e', 0, 0.305, 0.42));
  for (const bx of [-1.25, 0, 1.25]) {
    addS(box(0.12, 0.24, 0.26, '#451a03', bx, 0.19, 0.42));
  }

  // Tier 2 raised platform (top surface y = 0.62)
  addS(box(3.4, 0.54, 0.96, '#78350f', 0, 0.33, -0.45));
  addS(box(3.3, 0.04, 0.90, '#b45309', 0, 0.61, -0.45));
  addS(box(3.42, 0.06, 0.05, '#b91c1c', 0, 0.58, 0.04));

  // Tier 2 back seating bench (top surface y = 0.88)
  addS(box(3.0, 0.07, 0.38, '#92400e', 0, 0.845, -0.56));
  for (const bx of [-1.25, 0, 1.25]) {
    addS(box(0.12, 0.24, 0.26, '#451a03', bx, 0.73, -0.56));
  }

  // Low vermilion front railing (keeps seated Tier 1 faces & cheering arms unobstructed!)
  addS(box(3.38, 0.06, 0.07, '#dc2626', 0, 0.52, 0.90));
  addS(box(3.34, 0.04, 0.05, '#991b1b', 0, 0.30, 0.90));
  for (const rx of [-1.64, -0.82, 0, 0.82, 1.64]) {
    addS(cyl(0.05, 0.055, 0.48, 8, '#dc2626', rx, 0.32, 0.90));
  }
  for (const rx of [-1.64, 1.64]) {
    addS(colored(new THREE.SphereGeometry(0.07, 8, 6), '#facc15', rx, 0.59, 0.90));
    // Side railings sloping up toward Tier 2
    addS(box(0.06, 0.06, 1.82, '#dc2626', rx, 0.72, 0.0, -0.22, 0, 0));
  }

  // Rear wooden canopy posts & angled knee braces
  for (const px of [-1.56, 1.56]) {
    addS(cyl(0.085, 0.095, 1.92, 8, '#451a03', px, 1.50, -0.82));
    addS(box(0.09, 0.52, 0.09, '#78350f', px, 2.08, -0.56, 0.75, 0, 0));
    // Thin front canopy tie rods tucked at far edges
    addS(cyl(0.04, 0.04, 1.72, 6, '#451a03', px, 1.38, 0.74));
  }
  // Rear wooden privacy screen behind Tier 2
  addS(box(3.16, 0.92, 0.07, '#7c2d12', 0, 1.24, -0.88));
  addS(box(3.16, 0.07, 0.1, '#f59e0b', 0, 1.71, -0.88));

  // Traditional sloped dark-slate canopy roof with vermilion eave trim & gold corner tips
  addS(box(3.92, 0.14, 2.38, '#1e293b', 0, 2.42, -0.04, 0.14, 0, 0));
  addS(box(4.02, 0.09, 2.48, '#b91c1c', 0, 2.35, -0.04, 0.14, 0, 0));
  addS(box(4.06, 0.11, 0.22, '#334155', 0, 2.61, -0.96));
  addS(box(0.24, 0.14, 0.24, '#facc15', -1.96, 2.62, -0.96));
  addS(box(0.24, 0.14, 0.24, '#facc15', 1.96, 2.62, -0.96));

  // 3 hanging glowing festival lanterns (chōchin) beneath the front eave
  for (const lx of [-1.05, 0, 1.05]) {
    addS(cyl(0.015, 0.015, 0.14, 6, '#1e293b', lx, 2.22, 0.78));
    addE(colored(new THREE.SphereGeometry(0.115, 10, 8), '#fef08a', lx, 2.06, 0.78, 0, 0, 0));
    addS(cyl(0.065, 0.075, 0.045, 8, '#dc2626', lx, 2.16, 0.78));
    addS(cyl(0.075, 0.065, 0.045, 8, '#dc2626', lx, 1.96, 0.78));
  }

  // Twin vertical festival pennant banners (nobori) flanking each stand
  for (const side of [-1, 1] as const) {
    const bx = side * 1.92;
    addS(cyl(0.032, 0.04, 2.95, 6, '#a16207', bx, 1.25, -0.45));
    addS(box(0.42, 0.04, 0.04, '#a16207', bx + side * 0.2, 2.66, -0.45));
    addS(box(0.38, 1.28, 0.025, st.bannerColor, bx + side * 0.2, 1.98, -0.45));
    // Gold emblem stripe across pennant
    addS(box(0.39, 0.18, 0.032, '#facc15', bx + side * 0.2, 2.22, -0.45));
  }
}

/**
 * Builds the Sunset Pagoda Floating Duel Arena (~6 draw calls total, zero extra DC from new scenery!):
 * - 3 dynamic concentric duel rings (`outerRingMesh`, `midRingMesh`, `innerRingMesh`) that flash & sink!
 * - 4 angled tiered timber spectator stands (`spalti`) with lanterns, railings & nobori banners!
 * - Detailed 3-tier Sunset Pagoda (-Z), matching 2-tier South Lakeside Pavilion (+Z), Sakura islets & tōrō lanterns.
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

  // 2. Four angled tiered lakeside spectator stands (`spalti`)
  for (const st of STAND_PLACEMENTS) {
    buildStand(parts, emissive, st);
  }

  // 3. Detailed Left & Right wooden spectator viewing piers in the bay
  for (const side of [-1, 1] as const) {
    const px = side * 5.65;
    parts.push(box(2.3, 0.28, 4.6, '#78350f', px, -0.1, 0));
    parts.push(box(2.15, 0.06, 4.45, '#b45309', px, 0.05, 0));
    // Cedar plank groove stripes
    for (const sz of [-1.45, -0.5, 0.5, 1.45]) {
      parts.push(box(2.12, 0.02, 0.05, '#7c2d12', px, 0.075, sz));
    }
    // Rear wooden pier bench
    parts.push(box(0.42, 0.07, 2.8, '#92400e', px + side * 0.68, 0.34, 0));
    for (const bz of [-1.1, 1.1]) {
      parts.push(box(0.28, 0.26, 0.12, '#451a03', px + side * 0.68, 0.20, bz));
    }
    for (const pz of [-1.95, 0, 1.95]) {
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px - side * 0.95, -0.68, pz));
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px + side * 0.95, -0.68, pz));
      parts.push(cyl(0.055, 0.055, 0.65, 8, '#dc2626', px - side * 1.05, 0.36, pz));
      parts.push(colored(new THREE.SphereGeometry(0.075, 8, 6), '#facc15', px - side * 1.05, 0.71, pz));
    }
    parts.push(box(0.08, 0.07, 4.0, '#dc2626', px - side * 1.05, 0.64, 0));
    // Twin end-post pier lanterns
    for (const lz of [-2.05, 2.05]) {
      parts.push(cyl(0.06, 0.07, 1.35, 6, '#451a03', px + side * 0.92, 0.72, lz));
      emissive.push(cyl(0.11, 0.1, 0.26, 8, '#fef08a', px + side * 0.92, 1.48, lz));
      parts.push(colored(new THREE.ConeGeometry(0.2, 0.12, 4), '#1e293b', px + side * 0.92, 1.66, lz, 0, Math.PI / 4, 0));
    }
  }

  // 4. Detailed glowing paper lanterns on pilings framing outer edges of stands (zero face occlusion!)
  const lanternSpots: ReadonlyArray<readonly [number, number]> = [
    [-3.95, -2.15], [3.95, -2.15], [-3.95, 2.15], [3.95, 2.15],
    [-6.8, -3.4], [6.8, -3.4], [-6.8, 3.4], [6.8, 3.4],
  ];
  for (const [lx, lz] of lanternSpots) {
    parts.push(cyl(0.08, 0.095, 2.3, 8, '#451a03', lx, 0.35, lz));
    // Cross-arm bracket under lantern tray
    parts.push(box(0.46, 0.055, 0.07, '#78350f', lx, 1.44, lz));
    parts.push(box(0.07, 0.055, 0.46, '#78350f', lx, 1.44, lz));
    parts.push(box(0.36, 0.06, 0.36, '#1e293b', lx, 1.54, lz));
    emissive.push(cyl(0.16, 0.14, 0.38, 10, '#fef08a', lx, 1.74, lz));
    // 4 thin dark-wood corner ribs framing the lantern paper core
    for (const rx of [-0.125, 0.125]) {
      for (const rz of [-0.125, 0.125]) {
        parts.push(box(0.03, 0.4, 0.03, '#1e293b', lx + rx, 1.74, lz + rz));
      }
    }
    parts.push(colored(new THREE.ConeGeometry(0.31, 0.2, 4), '#1e293b', lx, 2.02, lz, 0, Math.PI / 4, 0));
    parts.push(colored(new THREE.SphereGeometry(0.048, 8, 6), '#facc15', lx, 2.15, lz));
  }

  // 5. Detailed Sakura Cherry Blossom Islets on BOTH North (-Z) and South (+Z) horizons!
  const islets: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [-7.8, -9.8, 1.15, true],
    [7.8, -9.8, 1.05, true],
    [-12.5, -14.0, 1.4, false],
    [12.5, -14.0, 1.3, false],
    [-7.6, 10.2, 1.1, true],
    [7.6, 10.2, 1.12, true],
    [-11.8, 14.2, 1.35, false],
    [11.8, 14.2, 1.32, false],
  ];
  for (const [ix, iz, sc, hasLantern] of islets) {
    // Layered rocky base + mossy shore boulders
    parts.push(cyl(2.2 * sc, 2.85 * sc, 1.2, 10, '#334155', ix, -0.5, iz));
    parts.push(cyl(1.92 * sc, 2.15 * sc, 0.35, 10, '#15803d', ix, 0.12, iz));
    parts.push(colored(new THREE.DodecahedronGeometry(0.72 * sc, 0), '#475569', ix + 1.55 * sc, -0.05, iz + 0.85 * sc));
    parts.push(colored(new THREE.DodecahedronGeometry(0.54 * sc, 0), '#64748b', ix - 1.45 * sc, -0.1, iz + 1.05 * sc));

    // Gnarled trunk + angled secondary branches into cherry blossom crown
    parts.push(cyl(0.14 * sc, 0.25 * sc, 2.2 * sc, 8, '#5c3a21', ix, 1.1 * sc, iz, 0.08, 0, 0.12));
    parts.push(cyl(0.08 * sc, 0.13 * sc, 1.15 * sc, 6, '#5c3a21', ix - 0.55 * sc, 1.75 * sc, iz + 0.18 * sc, 0.15, 0, 0.65));
    parts.push(cyl(0.08 * sc, 0.13 * sc, 1.1 * sc, 6, '#5c3a21', ix + 0.52 * sc, 1.78 * sc, iz - 0.18 * sc, -0.12, 0, -0.62));
    for (const [ox, oy, oz, r, hc] of [
      [0, 2.52, 0, 1.15, '#fbcfe8'],
      [-0.85, 2.16, 0.3, 0.86, '#f9a8d4'],
      [0.85, 2.22, -0.25, 0.88, '#f472b6'],
      [0.1, 2.96, -0.2, 0.78, '#fce7f3'],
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

    if (hasLantern) {
      const towardZ = iz < 0 ? 1.25 * sc : -1.25 * sc;
      const towardX = ix < 0 ? 0.85 * sc : -0.85 * sc;
      addStoneLantern(parts, emissive, ix + towardX, 0.28, iz + towardZ, 0.82);
    }

    // Floating pink sakura petal flecks on the water near shore
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + ix * 0.3;
      const pr = (2.8 + (k % 2) * 0.55) * sc;
      parts.push(box(0.24, 0.02, 0.18, k % 2 === 0 ? '#fbcfe8' : '#f9a8d4', ix + Math.cos(ang) * pr, -0.56, iz + Math.sin(ang) * pr, 0, ang, 0));
    }
  }

  // 6. Upgraded 3-Tier Sunset Pagoda Island (-Z North)
  const pgZ = -18.5;
  parts.push(cyl(5.2, 6.2, 1.4, 12, '#334155', 0, -0.5, pgZ));
  parts.push(cyl(4.4, 4.9, 0.45, 12, '#475569', 0, 0.35, pgZ)); // stepped ishigaki foundation
  parts.push(box(2.2, 0.32, 1.2, '#64748b', 0, 0.22, pgZ + 4.4)); // front stone steps
  addStoneLantern(parts, emissive, -2.6, 0.55, pgZ + 3.4, 1.15);
  addStoneLantern(parts, emissive, 2.6, 0.55, pgZ + 3.4, 1.15);
  // Stylized pine accents flanking Pagoda island
  for (const px of [-3.65, 3.65]) {
    parts.push(cyl(0.14, 0.2, 1.35, 6, '#5c3a21', px, 1.15, pgZ + 1.5));
    parts.push(colored(new THREE.ConeGeometry(0.95, 1.5, 6), '#14532d', px, 2.15, pgZ + 1.5));
    parts.push(colored(new THREE.ConeGeometry(0.72, 1.2, 6), '#166534', px, 2.95, pgZ + 1.5));
  }
  for (let tier = 0; tier < 3; tier++) {
    const ty = 1.15 + tier * 2.02;
    const w = 3.4 - tier * 0.58;
    // Cream-white shoji wall core + vermilion corner timber columns
    parts.push(box(w, 1.18, w, '#fef3c7', 0, ty, pgZ));
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        parts.push(box(0.24, 1.24, 0.24, '#991b1b', sx * (w * 0.48), ty, pgZ + sz * (w * 0.48)));
      }
    }
    // Wrap-around wooden balcony deck & railing
    const bw = w + 0.72;
    parts.push(box(bw, 0.14, bw, '#78350f', 0, ty - 0.56, pgZ));
    parts.push(box(bw + 0.06, 0.08, 0.08, '#b91c1c', 0, ty - 0.22, pgZ + bw * 0.5));
    parts.push(box(bw + 0.06, 0.08, 0.08, '#b91c1c', 0, ty - 0.22, pgZ - bw * 0.5));
    parts.push(box(0.08, 0.08, bw + 0.06, '#b91c1c', bw * 0.5, ty - 0.22, pgZ));
    parts.push(box(0.08, 0.08, bw + 0.06, '#b91c1c', -bw * 0.5, ty - 0.22, pgZ));
    // Glowing framed lattice window facing arena (+Z)
    emissive.push(box(w * 0.44, 0.58, 0.08, '#fde68a', 0, ty + 0.02, pgZ + w * 0.51));
    parts.push(box(0.06, 0.62, 0.1, '#451a03', 0, ty + 0.02, pgZ + w * 0.52));
    parts.push(box(w * 0.48, 0.06, 0.1, '#451a03', 0, ty + 0.02, pgZ + w * 0.52));
    // Double-layered flared dark-slate roof with gold corner ridges
    parts.push(colored(new THREE.ConeGeometry(w * 1.12, 0.44, 4), '#334155', 0, ty + 0.72, pgZ, 0, Math.PI / 4, 0));
    parts.push(colored(new THREE.ConeGeometry(w * 0.96, 0.78, 4), '#1e293b', 0, ty + 1.05, pgZ, 0, Math.PI / 4, 0));
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        parts.push(box(0.18, 0.14, 0.18, '#f59e0b', sx * (w * 0.74), ty + 0.62, pgZ + sz * (w * 0.74)));
      }
    }
  }
  // Ornate multi-ring golden sōrin spire
  parts.push(cyl(0.065, 0.14, 1.9, 8, '#facc15', 0, 7.95, pgZ));
  for (let r = 0; r < 4; r++) {
    parts.push(cyl(0.24 - r * 0.03, 0.24 - r * 0.03, 0.06, 10, '#f59e0b', 0, 7.25 + r * 0.24, pgZ));
  }
  parts.push(colored(new THREE.SphereGeometry(0.14, 10, 8), '#fde047', 0, 8.98, pgZ));

  // 7. Upgraded 2-Tier South Lakeside Dojo Pavilion (+Z South, facing P2 in Split-Screen!)
  const pvZ = 16.5;
  parts.push(cyl(4.5, 5.4, 1.3, 12, '#334155', 0, -0.5, pvZ));
  parts.push(cyl(3.8, 4.3, 0.36, 12, '#475569', 0, 0.28, pvZ));
  parts.push(box(2.0, 0.26, 1.1, '#64748b', 0, 0.18, pvZ - 3.9));
  addStoneLantern(parts, emissive, -2.4, 0.44, pvZ - 2.9, 1.05);
  addStoneLantern(parts, emissive, 2.4, 0.44, pvZ - 2.9, 1.05);
  for (let tier = 0; tier < 2; tier++) {
    const ty = 1.08 + tier * 1.85;
    const w = 3.2 - tier * 0.78;
    parts.push(box(w, 1.16, w * 0.9, '#fef3c7', 0, ty, pvZ));
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        parts.push(box(0.22, 1.22, 0.22, '#991b1b', sx * (w * 0.48), ty, pvZ + sz * (w * 0.43)));
      }
    }
    const bw = w + 0.68;
    parts.push(box(bw, 0.12, bw * 0.9, '#78350f', 0, ty - 0.56, pvZ));
    parts.push(box(bw + 0.06, 0.08, 0.08, '#b91c1c', 0, ty - 0.22, pvZ - bw * 0.45));
    parts.push(box(bw + 0.06, 0.08, 0.08, '#b91c1c', 0, ty - 0.22, pvZ + bw * 0.45));
    emissive.push(box(w * 0.46, 0.56, 0.08, '#fde68a', 0, ty + 0.02, pvZ - w * 0.46));
    parts.push(box(0.06, 0.6, 0.1, '#451a03', 0, ty + 0.02, pvZ - w * 0.47));
    parts.push(colored(new THREE.ConeGeometry(w * 1.08, 0.42, 4), '#334155', 0, ty + 0.68, pvZ, 0, Math.PI / 4, 0));
    parts.push(colored(new THREE.ConeGeometry(w * 0.92, 0.74, 4), '#1e293b', 0, ty + 0.98, pvZ, 0, Math.PI / 4, 0));
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        parts.push(box(0.16, 0.12, 0.16, '#f59e0b', sx * (w * 0.7), ty + 0.58, pvZ + sz * (w * 0.64)));
      }
    }
  }
  parts.push(cyl(0.06, 0.12, 1.35, 8, '#facc15', 0, 4.95, pvZ));
  parts.push(colored(new THREE.SphereGeometry(0.12, 10, 8), '#fde047', 0, 5.68, pvZ));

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
