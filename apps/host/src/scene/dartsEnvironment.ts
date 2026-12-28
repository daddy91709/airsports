import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DARTS_CONSTANTS } from '@airsports/game-core';

export interface DartsPubBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  signageMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

function makeColoredGeo(
  raw: THREE.BufferGeometry,
  hexColor: string,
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
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  const cols = new Float32Array(count * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function box(
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return makeColoredGeo(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  segs: number,
  color: string,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return makeColoredGeo(new THREE.CylinderGeometry(rt, rb, h, segs), color, x, y, z, rx, ry, rz);
}

function makeUvQuad(
  w: number,
  h: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): THREE.BufferGeometry {
  const raw = new THREE.PlaneGeometry(w, h);
  const uv = raw.getAttribute('uv');
  uv.setXY(0, u0, v1);
  uv.setXY(1, u1, v1);
  uv.setXY(2, u0, v0);
  uv.setXY(3, u1, v0);
  const g = raw.toNonIndexed();
  raw.dispose();
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  g.computeVertexNormals();
  return g;
}

function createPubSignageTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Top half: "THE GOLDEN PRETZEL" pub neon sign
  ctx.fillStyle = '#1f1108';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = '900 72px system-ui, sans-serif';
  ctx.fillText('🥨 THE GOLDEN PRETZEL', 512, 122);
  ctx.fillStyle = '#fb7185';
  ctx.font = '800 36px system-ui, sans-serif';
  ctx.fillText('• SNACK PUB & DARTS LOUNGE •', 512, 190);

  // Bottom-left: Chalkboard rules / scores
  ctx.fillStyle = '#14261f';
  ctx.fillRect(0, 256, 512, 256);
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 266, 492, 236);
  ctx.fillStyle = '#fef3c7';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('HIGH SCORE BOARD', 256, 322);
  ctx.font = '700 26px monospace';
  ctx.fillStyle = '#fde047';
  ctx.fillText('PIZZA    284', 256, 376);
  ctx.fillStyle = '#bae6fd';
  ctx.fillText('BURGER   261', 256, 420);
  ctx.fillStyle = '#a7f3d0';
  ctx.fillText('NIGIRI   245', 256, 464);

  // Bottom-right: Cozy "AIRSPORTS DARTS" poster
  const grad = ctx.createLinearGradient(512, 256, 1024, 512);
  grad.addColorStop(0, '#7c2d12');
  grad.addColorStop(1, '#1e1b4b');
  ctx.fillStyle = grad;
  ctx.fillRect(512, 256, 512, 256);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.strokeRect(528, 272, 480, 224);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText('🎯 BULLSEYE NIGHT', 768, 362);
  ctx.fillStyle = '#facc15';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText('BULL 50 • TRIPLE 20!', 768, 424);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds "The Golden Pretzel" Snack Pub & Lounge in only 3 static draw calls!
 * Cozy mahogany paneling, brick accent wall, bar counter with bottles & taps,
 * wooden booths, snack bowls, hanging warm brass lamps, oche throw mat, and neon signage.
 */
export function buildDartsPubEnvironment(): DartsPubBuild {
  const staticParts: THREE.BufferGeometry[] = [];
  const emissiveParts: THREE.BufferGeometry[] = [];
  const bz = DARTS_CONSTANTS.BOARD_Z; // -2.37
  const by = DARTS_CONSTANTS.BULL_Y; // 1.73

  // 1. Floor (warm honey oak planks) + checkered pub walkway + red oche throw mat
  staticParts.push(box(12.0, 0.14, 9.0, '#6b4226', 0, -0.07, -0.4));
  // Plank accent stripes for depth
  for (let i = -5; i <= 5; i++) {
    staticParts.push(box(11.8, 0.012, 0.03, '#4a2b17', 0, 0.004, i * 0.72));
  }
  // Plush dark emerald/red oche throw mat leading straight to dartboard
  staticParts.push(box(1.05, 0.02, 2.7, '#7f1d1d', 0, 0.01, -1.05));
  staticParts.push(box(1.12, 0.016, 2.78, '#d97706', 0, 0.007, -1.05));
  // Brass raised oche toe-line bar at Z = 0.25
  staticParts.push(box(0.95, 0.036, 0.055, '#f59e0b', 0, 0.025, 0.25));

  // 2. Pub Architecture (brick/wainscot back wall, warm mahogany side walls, exposed timber beams)
  staticParts.push(box(12.0, 4.4, 0.28, '#5c2d1f', 0, 2.2, bz - 0.36)); // Warm brick back wall
  staticParts.push(box(12.0, 1.15, 0.34, '#3e2314', 0, 0.575, bz - 0.30)); // Dark oak wainscoting
  staticParts.push(box(12.0, 0.09, 0.40, '#854d27', 0, 1.15, bz - 0.28)); // Chair rail

  // Left & Right enclosing pub walls
  staticParts.push(box(0.28, 4.4, 9.2, '#4c261a', -5.4, 2.2, -0.4));
  staticParts.push(box(0.28, 4.4, 9.2, '#4c261a', 5.4, 2.2, -0.4));
  staticParts.push(box(0.34, 1.15, 9.2, '#351c10', -5.36, 0.575, -0.4));
  staticParts.push(box(0.34, 1.15, 9.2, '#351c10', 5.36, 0.575, -0.4));

  // Ceiling + dark timber rafters
  staticParts.push(box(12.0, 0.24, 9.6, '#23140e', 0, 4.25, -0.4));
  for (let z = -2.2; z <= 2.6; z += 1.2) {
    staticParts.push(box(11.4, 0.22, 0.22, '#3b2114', 0, 4.02, z));
  }

  // 3. Regulation Open Wooden Dartboard Cabinet framing the hero board!
  staticParts.push(box(0.76, 0.78, 0.09, '#3b1e0e', 0, by, bz - 0.08));
  // Open left & right cabinet doors
  staticParts.push(box(0.36, 0.76, 0.04, '#4e2813', -0.54, by, bz - 0.01, 0, 0.24, 0));
  staticParts.push(box(0.36, 0.76, 0.04, '#4e2813', 0.54, by, bz - 0.01, 0, -0.24, 0));
  // Brass hinges & soft dark surround mat behind board
  staticParts.push(cyl(0.32, 0.32, 0.03, 28, '#1e293b', 0, by, bz - 0.045, Math.PI / 2, 0, 0));
  // Mini brass overhead dartboard spotlight bar
  staticParts.push(cyl(0.018, 0.018, 0.38, 10, '#f59e0b', 0, by + 0.42, bz + 0.14, 0, 0, Math.PI / 2));
  staticParts.push(box(0.04, 0.04, 0.28, '#b45309', 0, by + 0.42, bz - 0.02));
  emissiveParts.push(cyl(0.028, 0.028, 0.32, 10, '#fef3c7', 0, by + 0.40, bz + 0.14, 0, 0, Math.PI / 2));

  // 4. Left Cozy Bar Counter with Brass Taps, Backlit Shelves & Colorful Snack Bottles
  staticParts.push(box(1.05, 1.02, 3.8, '#4a2613', -3.15, 0.51, -0.45));
  staticParts.push(box(1.22, 0.09, 3.98, '#92400e', -3.10, 1.05, -0.45));
  // Brass footrail
  staticParts.push(cyl(0.025, 0.025, 3.6, 8, '#f59e0b', -2.52, 0.22, -0.45, Math.PI / 2, 0, 0));
  // Backlit shelves mounted along left wall
  for (const sy of [1.52, 2.04]) {
    staticParts.push(box(0.36, 0.06, 3.2, '#3b1e0e', -3.65, sy, -0.45));
    emissiveParts.push(box(0.05, 0.03, 3.0, '#fde68a', -3.80, sy + 0.05, -0.45));
    // Colorful soda/juice bottles
    const bColors = ['#38bdf8', '#fb7185', '#4ade80', '#fbbf24', '#a78bfa', '#fb923c', '#2dd4bf', '#f472b6'];
    for (let bi = 0; bi < 8; bi++) {
      const bzPos = -1.75 + bi * 0.36;
      const col = bColors[(bi + Math.round(sy * 3)) % bColors.length]!;
      staticParts.push(cyl(0.048, 0.055, 0.22, 10, col, -3.62, sy + 0.14, bzPos));
      staticParts.push(cyl(0.02, 0.032, 0.08, 8, col, -3.62, sy + 0.28, bzPos));
    }
  }
  // 3 cute bar stools in front of counter
  for (const sz of [-1.45, -0.45, 0.55]) {
    staticParts.push(cyl(0.04, 0.06, 0.44, 10, '#64748b', -2.20, 0.22, sz));
    staticParts.push(cyl(0.24, 0.22, 0.08, 16, '#b91c1c', -2.20, 0.48, sz));
  }

  // 5. Right Cozy Pub Lounge Booths & Tables with Golden Pretzel Snack Bowls
  for (const tz of [-1.25, 0.45]) {
    // Table base + oak tabletop
    staticParts.push(cyl(0.06, 0.26, 0.06, 12, '#1e293b', 2.35, 0.03, tz));
    staticParts.push(cyl(0.04, 0.04, 0.68, 10, '#334155', 2.35, 0.36, tz));
    staticParts.push(cyl(0.44, 0.44, 0.06, 18, '#a16207', 2.35, 0.72, tz));
    // Glowing candle votive + snack bowl on table
    emissiveParts.push(cyl(0.04, 0.035, 0.07, 10, '#fef08a', 2.35, 0.78, tz));
    staticParts.push(cyl(0.11, 0.07, 0.06, 12, '#f8fafc', 2.15, 0.77, tz + 0.14));
    // Plush blue-teal leather booth bench behind table
    staticParts.push(box(0.58, 0.42, 1.38, '#0f766e', 3.12, 0.21, tz));
    staticParts.push(box(0.18, 0.68, 1.38, '#115e59', 3.34, 0.62, tz));
  }

  // Background cozy booth near right-back wall
  staticParts.push(cyl(0.42, 0.42, 0.06, 16, '#a16207', 1.85, 0.72, -1.95));
  emissiveParts.push(cyl(0.035, 0.03, 0.065, 8, '#fef08a', 1.85, 0.78, -1.95));

  // 6. Hanging Warm Brass Pendant Lamps (4 lamps casting cozy pub glow)
  for (const [lx, lz] of [
    [-2.5, -0.5],
    [0.0, -1.1],
    [2.6, -1.2],
    [2.7, 0.6],
  ] as const) {
    staticParts.push(cyl(0.012, 0.012, 1.15, 6, '#1e293b', lx, 3.62, lz));
    staticParts.push(cyl(0.08, 0.24, 0.20, 14, '#d97706', lx, 2.98, lz));
    emissiveParts.push(cyl(0.09, 0.09, 0.10, 10, '#fef08a', lx, 2.86, lz));
  }

  // Subtle neon accent strips framing pub back wall cleanly outside posters
  emissiveParts.push(box(0.05, 2.2, 0.05, '#fb923c', -2.45, 2.0, bz - 0.18));
  emissiveParts.push(box(0.05, 2.2, 0.05, '#38bdf8', 2.45, 2.0, bz - 0.18));

  // 7. Signage & chalkboard panels on back wall (1 draw call!)
  const signageGeoParts = [
    // Main pub neon marquee above the dartboard cabinet
    makeUvQuad(3.4, 0.88, 0, 0.5, 1, 1, 0, 2.88, bz - 0.18, 0),
    // Left chalkboard high-score board
    makeUvQuad(1.38, 0.92, 0, 0, 0.5, 0.5, -1.55, 1.88, bz - 0.18, 0),
    // Right poster
    makeUvQuad(1.38, 0.92, 0.5, 0, 1, 0.5, 1.55, 1.88, bz - 0.18, 0),
  ];

  const mergedStatic = mergeGeometries(staticParts, false)!;
  staticParts.forEach((p) => p.dispose());
  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.08,
  });
  const staticMesh = new THREE.Mesh(mergedStatic, staticMat);

  const mergedEmissive = mergeGeometries(emissiveParts, false)!;
  emissiveParts.forEach((p) => p.dispose());
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const emissiveMesh = new THREE.Mesh(mergedEmissive, emissiveMat);

  const signageTex = createPubSignageTexture();
  const mergedSignage = mergeGeometries(signageGeoParts, false)!;
  signageGeoParts.forEach((p) => p.dispose());
  const signageMat = new THREE.MeshBasicMaterial({ map: signageTex });
  const signageMesh = new THREE.Mesh(mergedSignage, signageMat);

  return {
    staticMesh,
    emissiveMesh,
    signageMesh,
    disposables: [
      mergedStatic,
      staticMat,
      mergedEmissive,
      emissiveMat,
      mergedSignage,
      signageMat,
      signageTex,
    ],
  };
}
