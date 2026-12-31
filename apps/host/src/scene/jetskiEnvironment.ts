import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { JETSKI_COURSE_LENGTH, JETSKI_HALF_WIDTH } from '@airsports/game-core';

export interface JetSkiEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  disposables: Array<{ dispose(): void }>;
}

function colorize(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes['normal']) g.computeVertexNormals();
  const c = new THREE.Color(hex);
  const count = g.attributes['position']!.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

function addBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  ry = 0,
  rx = 0,
  rz = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

function addCyl(
  list: THREE.BufferGeometry[],
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rx = 0,
  ry = 0,
): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

function addCone(
  list: THREE.BufferGeometry[],
  r: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
): void {
  const g = new THREE.ConeGeometry(r, h, segs);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

function addSphere(
  list: THREE.BufferGeometry[],
  r: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  hex: string,
): void {
  const g = new THREE.SphereGeometry(r, 8, 6);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

/**
 * Detailed multi-part floating marine wave jump ramp normalized to
 * x in [-0.5, 0.5], z in [-0.5, 0.5], sloping upward along +Z.
 * Renders all ramps across the entire bay in 1 single instanced draw call!
 */
export function createJetSkiRampGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. True sloped marine launch wedge body (entry z=-0.5 low -> lip z=+0.5 high)
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(-0.5, 0.04);
  wedgeShape.lineTo(0.5, 0.04);
  wedgeShape.lineTo(0.5, 0.96);
  wedgeShape.lineTo(-0.5, 0.14);
  wedgeShape.closePath();
  const wedge = new THREE.ExtrudeGeometry(wedgeShape, { depth: 0.88, bevelEnabled: false });
  // Extrude is in XY along +Z -> map shape X to world +Z and extrude depth to world X
  wedge.translate(0, 0, -0.44);
  wedge.rotateY(-Math.PI / 2);
  parts.push(colorize(wedge, '#1e3a5f'));
  wedge.dispose();

  // Deck slope angle from (-0.5, 0.14) to (+0.5, 0.96)
  const slopeAngle = -Math.atan2(0.96 - 0.14, 1.0);
  const deckYAt = (z: number) => 0.14 + (z + 0.5) * 0.82;

  // 2. Angled composite/wooden deck plank slats flush on the slope
  for (let i = 0; i < 6; i++) {
    const z = -0.41 + i * 0.165;
    addBox(parts, 0.84, 0.05, 0.145, 0, deckYAt(z) + 0.015, z, i % 2 === 0 ? '#f59e0b' : '#d97706', 0, slopeAngle);
  }

  // 3. Three bold yellow/cyan directional chevron bars (>>>) pointing toward +Z
  for (const cz of [-0.24, 0.06, 0.34]) {
    const cy = deckYAt(cz) + 0.048;
    const col = cz === 0.34 ? '#38bdf8' : '#fef08a';
    addBox(parts, 0.24, 0.032, 0.065, -0.10, cy, cz, col, -0.58, slopeAngle);
    addBox(parts, 0.24, 0.032, 0.065, 0.10, cy, cz, col, 0.58, slopeAngle);
  }

  // 4. Twin bright orange & white striped cylindrical pontoon floats + dark end caps
  for (const side of [-1, 1] as const) {
    const px = side * 0.48;
    for (let s = 0; s < 4; s++) {
      const sz = -0.375 + s * 0.25;
      const segCol = s % 2 === 0 ? '#f97316' : '#f8fafc';
      addCyl(parts, 0.115, 0.115, 0.25, 10, px, 0.11, sz, segCol, Math.PI / 2);
    }
    addCyl(parts, 0.08, 0.118, 0.07, 10, px, 0.11, -0.525, '#1e293b', Math.PI / 2);
    addCyl(parts, 0.118, 0.08, 0.07, 10, px, 0.11, 0.525, '#1e293b', Math.PI / 2);

    // 5. Side safety guardrails & stanchions
    const railX = side * 0.44;
    for (const sz of [-0.36, 0.0, 0.38]) {
      const topY = deckYAt(sz) + 0.26;
      addCyl(parts, 0.022, 0.022, 0.3, 6, railX, topY - 0.12, sz, '#0f172a');
    }
    addBox(parts, 0.045, 0.055, 0.94, railX, deckYAt(0) + 0.25, 0.0, '#facc15', 0, slopeAngle);
  }

  // 6. Bright amber-white exit launch lip trim across top edge
  addBox(parts, 0.92, 0.06, 0.08, 0, 0.985, 0.47, '#fef08a');

  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Sunny Tropical Island Bay Environment for Jet Ski Wave Runner (3 draw calls total).
 * Features a sprawling Dogfight-inspired coastal island along the +X shore with
 * Mediterranean pastel village, bell tower, hilltop castle, windmills, red-and-white
 * lighthouse, volcano & waterfall, stone sea arch, marinas, sailboats, hot-air balloons,
 * sky blimp, and an inflatable Finish Arch at 840m!
 */
export function buildJetSkiEnvironment(): JetSkiEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const addPalm = (px: number, py: number, pz: number, sc = 1.0) => {
    addCyl(solid, 0.24 * sc, 0.44 * sc, 5.4 * sc, 6, px, py + 2.7 * sc, pz, '#92400e');
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      addBox(
        solid,
        2.7 * sc,
        0.22 * sc,
        0.78 * sc,
        px + Math.cos(a) * 1.18 * sc,
        py + 5.3 * sc,
        pz + Math.sin(a) * 1.18 * sc,
        '#16a34a',
        -a,
      );
    }
  };

  const addCypress = (tx: number, py: number, tz: number, sc = 1.0) => {
    addCyl(solid, 0.26 * sc, 0.36 * sc, 2.2 * sc, 5, tx, py + 1.1 * sc, tz, '#78350f');
    addCone(solid, 1.15 * sc, 5.6 * sc, 6, tx, py + 4.6 * sc, tz, '#166534');
  };

  const addVilla = (
    x: number,
    baseY: number,
    z: number,
    w: number,
    h: number,
    d: number,
    wallHex: string,
    roofHex: string,
    ry = 0,
  ) => {
    addBox(solid, w, h, d, x, baseY + h * 0.5, z, wallHex, ry);
    addBox(glow, w * 0.78, Math.min(0.85, h * 0.22), d + 0.16, x, baseY + h * 0.62, z, '#fef08a', ry);
    addBox(glow, w + 0.16, Math.min(0.85, h * 0.22), d * 0.7, x, baseY + h * 0.62, z, '#fef08a', ry);
    const rg = new THREE.ConeGeometry(Math.max(w, d) * 0.76, Math.max(1.8, h * 0.44), 4);
    rg.rotateY(Math.PI / 4 + ry);
    rg.translate(x, baseY + h + Math.max(0.9, h * 0.22), z);
    solid.push(colorize(rg, roofHex));
    rg.dispose();
  };

  const addWindmill = (wx: number, baseY: number, wz: number, ry: number) => {
    addCyl(solid, 1.6, 2.5, 9.8, 8, wx, baseY + 4.9, wz, '#f8fafc');
    addCone(solid, 2.0, 2.4, 8, wx, baseY + 10.8, wz, '#dc2626');
    const ox = Math.sin(ry) * 1.95;
    const oz = Math.cos(ry) * 1.95;
    addBox(solid, 0.55, 10.0, 0.24, wx + ox, baseY + 8.2, wz + oz, '#fef3c7', ry);
    addBox(solid, 10.0, 0.55, 0.24, wx + ox, baseY + 8.2, wz + oz, '#fef3c7', ry);
  };

  const addSailboat = (bx: number, bz: number, hullHex: string, ry: number) => {
    addBox(solid, 2.0, 0.85, 5.4, bx, 0.25, bz, hullHex, ry);
    addCyl(solid, 0.12, 0.12, 6.4, 6, bx, 3.6, bz, '#78350f');
    addBox(glow, 0.16, 4.9, 2.6, bx + Math.sin(ry) * 0.45, 3.9, bz + Math.cos(ry) * 0.45, '#f8fafc', ry);
  };

  const addHotAirBalloon = (bx: number, by: number, bz: number, hex: string) => {
    addSphere(glow, 4.2, 0.95, 1.15, 0.95, bx, by, bz, hex);
    addBox(solid, 1.6, 1.2, 1.6, bx, by - 5.6, bz, '#92400e');
  };

  // --- 1. Continuous sprawling Dogfight-style Tropical Island Coastline along +X (screen-left) ---
  // Shallow turquoise reef shelf + sandy beach + tiered lush hills spanning full 840m!
  for (let i = 0; i < 16; i++) {
    const z = -10 + i * 58;
    const bulge = Math.sin(i * 0.72) * 5.0;
    const beachX = JETSKI_HALF_WIDTH + 21 + bulge;
    const rSand = 20 + (i % 3) * 4;
    addCyl(solid, rSand + 4, rSand + 8, 0.5, 14, beachX - 3, -0.15, z, '#38bdf8');
    addCyl(solid, rSand, rSand + 3, 1.7, 14, beachX, 0.45, z, '#fde68a');
    addCyl(solid, rSand * 0.82, rSand * 0.94, 3.0, 12, beachX + 10, 2.2, z, '#22c55e');
    if (i % 2 === 0) {
      addCyl(solid, rSand * 0.56, rSand * 0.72, 4.8, 10, beachX + 20, 5.2, z + 6, '#16a34a');
    }
    // Palm & cypress groves along the shore
    addPalm(beachX - 9.5, 1.2, z - 8, 1.05 + (i % 2) * 0.2);
    addPalm(beachX - 7.5, 1.2, z + 10, 0.95);
    addCypress(beachX + 6, 3.4, z + 4, 1.25);
    addCypress(beachX + 12, 3.5, z - 12, 1.1);
  }

  // Mediterranean pastel village overlooking early/mid bay (z = 90..360)
  const villas: Array<[number, number, number, number, number, string, string]> = [
    [29, 3.6, 95, 6.2, 6.8, '#fef3c7', '#ea580c'],
    [35, 3.6, 118, 5.8, 7.6, '#fde68a', '#dc2626'],
    [31, 3.6, 142, 6.8, 5.8, '#e0f2fe', '#0284c7'],
    [39, 7.4, 155, 5.8, 6.5, '#ffe4e6', '#e11d48'],
    [28, 3.6, 225, 6.4, 6.2, '#f8fafc', '#ea580c'],
    [36, 3.6, 248, 6.0, 7.2, '#fef08a', '#dc2626'],
    [30, 3.6, 272, 6.6, 5.6, '#e0f2fe', '#2563eb'],
    [34, 3.6, 365, 5.8, 6.0, '#ffe4e6', '#dc2626'],
    [30, 3.6, 392, 6.5, 6.4, '#fef3c7', '#ea580c'],
    [32, 3.6, 515, 6.2, 6.6, '#e0f2fe', '#0284c7'],
    [38, 3.6, 540, 5.8, 5.8, '#fef3c7', '#dc2626'],
    [30, 3.6, 720, 6.4, 6.2, '#fde68a', '#ea580c'],
    [35, 3.6, 748, 5.8, 6.8, '#ffe4e6', '#e11d48'],
  ];
  for (let i = 0; i < villas.length; i++) {
    const [vx, by, vz, vw, vh, wc, rc] = villas[i]!;
    addVilla(vx, by, vz, vw, vh, vw * 0.9, wc, rc, (i % 3 - 1) * 0.14);
  }
  // Village bell tower (z = 132)
  addBox(solid, 4.4, 15.5, 4.4, 36, 11.2, 132, '#fef3c7');
  addBox(glow, 4.6, 2.0, 2.2, 36, 16.5, 132, '#facc15');
  addCone(solid, 3.6, 4.2, 4, 36, 21.0, 132, '#dc2626');

  // Coastal windmills along breezy ridges (z = 188, 480)
  addWindmill(42, 7.2, 188, 0.35);
  addWindmill(44, 7.2, 480, -0.4);

  // Hilltop Castle Fortress overlooking mid-course cove (z = 320)
  const cx = 46;
  const cz = 320;
  addCyl(solid, 14, 18, 9, 10, cx, 6.5, cz, '#78716c');
  addBox(solid, 16, 11, 16, cx, 16.5, cz, '#e7e5e4');
  for (const [ox, oz] of [[-8, -8], [8, -8], [-8, 8], [8, 8]] as const) {
    addCyl(solid, 2.8, 3.1, 15, 8, cx + ox, 18.5, cz + oz, '#d6d3d1');
    addCone(solid, 3.3, 4.0, 8, cx + ox, 27.8, cz + oz, '#0284c7');
  }

  // Natural Stone Sea Arch near shoreline (z = 420)
  addBox(solid, 4.0, 9.0, 4.0, 16.5, 4.0, 412, '#78716c');
  addBox(solid, 4.0, 9.0, 4.0, 16.5, 4.0, 428, '#78716c');
  addBox(solid, 4.4, 3.4, 20.0, 16.5, 9.5, 420, '#57534e');

  // Iconic Red & White Coastal Lighthouse on rocky headland (z = 590)
  const lhX = JETSKI_HALF_WIDTH + 16;
  const lhZ = 590;
  addCyl(solid, 6.4, 8.8, 4.4, 12, lhX, 2.0, lhZ, '#78716c');
  addCyl(solid, 2.0, 2.7, 5.2, 12, lhX, 6.6, lhZ, '#f8fafc');
  addCyl(solid, 1.7, 2.0, 4.8, 12, lhX, 11.4, lhZ, '#dc2626');
  addCyl(solid, 1.4, 1.7, 4.2, 12, lhX, 15.8, lhZ, '#f8fafc');
  addCyl(glow, 1.35, 1.35, 2.0, 12, lhX, 18.8, lhZ, '#fef08a');
  addCone(solid, 1.9, 2.5, 12, lhX, 21.0, lhZ, '#dc2626');

  // Towering Tropical Volcano + Turquoise Waterfall (z = 685)
  addCone(solid, 34, 42, 10, 56, 20, 685, '#57534e');
  addCyl(glow, 6.5, 8.0, 2.0, 10, 56, 39.5, 685, '#f97316');
  addBox(glow, 5.2, 22, 1.4, 35, 11, 685, '#38bdf8', Math.PI / 2);

  // --- 2. Open-ocean -X shoreline: sandy islets, marina piers, umbrellas & sailboats ---
  for (let i = 0; i < 9; i++) {
    const z = 55 + i * 92;
    const ix = -(JETSKI_HALF_WIDTH + 16 + (i % 3) * 5);
    const rSand = 9.0 + (i % 3) * 2.5;
    addCyl(solid, rSand, rSand + 2.8, 1.4, 12, ix, 0.35, z, '#fde68a');
    addCyl(solid, rSand * 0.72, rSand * 0.85, 1.8, 10, ix, 1.5, z, '#22c55e');
    addPalm(ix - 2, 2.2, z - 1.5, 1.05);
    addPalm(ix + 2, 2.2, z + 2, 0.9);
    if (i % 2 === 0) {
      addCyl(solid, 1.8, 1.8, 2.1, 8, ix, 3.2, z, '#fef3c7');
      addCone(solid, 2.6, 1.6, 8, ix, 5.0, z, '#d97706');
    } else {
      addCyl(solid, 0.14, 0.14, 2.4, 5, ix + 3, 2.2, z + 2, '#78350f');
      addCone(glow, 1.7, 0.75, 8, ix + 3, 3.5, z + 2, '#f43f5e');
    }
  }

  // Spectator boardwalk piers at Start, Mid-Bay & Finish approach
  for (const [px, pz] of [
    [-JETSKI_HALF_WIDTH - 5.5, 10],
    [JETSKI_HALF_WIDTH + 5.5, 10],
    [JETSKI_HALF_WIDTH + 5.8, 235],
    [-JETSKI_HALF_WIDTH - 5.8, 420],
    [JETSKI_HALF_WIDTH + 5.8, 735],
  ] as const) {
    addBox(solid, 4.2, 0.6, 19.0, px, 0.55, pz, '#b45309');
    for (const [dz, hex] of [[-5, '#38bdf8'], [5, '#facc15']] as const) {
      addCyl(solid, 0.14, 0.14, 2.6, 5, px, 1.9, pz + dz, '#78350f');
      addCone(glow, 1.75, 0.75, 8, px, 3.2, pz + dz, hex);
    }
  }

  // Moored colorful sailboats along the bay
  for (const [bx, bz, col, ry] of [
    [-20, 120, '#ef4444', 0.3],
    [16, 175, '#facc15', -0.4],
    [-19, 310, '#38bdf8', 0.45],
    [16, 465, '#f8fafc', -0.25],
    [-21, 560, '#fb7185', 0.35],
    [16, 650, '#22c55e', -0.35],
    [-18, 765, '#f59e0b', 0.25],
  ] as const) {
    addSailboat(bx, bz, col, ry);
  }

  // Festive hot-air balloons & sky blimp overhead
  addHotAirBalloon(-28, 34, 190, '#f43f5e');
  addHotAirBalloon(34, 42, 430, '#facc15');
  addHotAirBalloon(-32, 38, 670, '#a855f7');
  addSphere(glow, 5.2, 1.1, 0.85, 2.6, -12, 44, 520, '#38bdf8');
  addBox(solid, 2.2, 1.6, 4.4, -12, 38.8, 520, '#f8fafc');

  // Horizon mountain peaks, sun disc & fluffy clouds
  addCone(solid, 38, 40, 8, -36, 18, JETSKI_COURSE_LENGTH + 95, '#15803d');
  addCone(solid, 46, 52, 8, 22, 24, JETSKI_COURSE_LENGTH + 115, '#166534');
  addCone(solid, 30, 32, 7, 68, 14, JETSKI_COURSE_LENGTH + 85, '#15803d');
  addCyl(glow, 12, 12, 0.5, 16, 54, 62, JETSKI_COURSE_LENGTH + 130, '#fef08a');
  for (let c = 0; c < 12; c++) {
    const cxC = -65 + (c % 4) * 44;
    const czC = 80 + Math.floor(c / 4) * 260;
    const cyC = 32 + (c % 3) * 7;
    addSphere(glow, 6.2, 2.2, 0.65, 1.15, cxC, cyC, czC, '#ffffff');
  }

  // Inflatable Tropical Finish Arch Gantry at z = JETSKI_COURSE_LENGTH (840m!)
  addCyl(solid, 0.78, 0.98, 9.6, 10, -JETSKI_HALF_WIDTH - 0.4, 4.8, JETSKI_COURSE_LENGTH, '#0284c7');
  addCyl(solid, 0.78, 0.98, 9.6, 10, JETSKI_HALF_WIDTH + 0.4, 4.8, JETSKI_COURSE_LENGTH, '#0284c7');
  addBox(glow, JETSKI_HALF_WIDTH * 2 + 2.6, 1.8, 1.0, 0, 8.9, JETSKI_COURSE_LENGTH, '#facc15');
  addBox(solid, JETSKI_HALF_WIDTH * 2 + 2.8, 0.5, 1.1, 0, 9.9, JETSKI_COURSE_LENGTH, '#f43f5e');

  // Vertex-animated Ocean Surface Plane covering the full 840m island bay
  const waterGeo = new THREE.PlaneGeometry(220, JETSKI_COURSE_LENGTH + 220, 24, 110);
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(0, 0, JETSKI_COURSE_LENGTH * 0.5 + 40);

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#0284c7',
    emissive: '#075985',
    emissiveIntensity: 0.25,
    roughness: 0.16,
    metalness: 0.22,
    flatShading: true,
  });

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    waterMesh: new THREE.Mesh(waterGeo, waterMat),
    disposables: [staticGeo, emissiveGeo, waterGeo, staticMat, emissiveMat, waterMat],
  };
}
