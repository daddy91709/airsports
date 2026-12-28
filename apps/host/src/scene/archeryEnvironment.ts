import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ArcheryEnvBuild {
  staticMesh: THREE.Mesh;
  bannerGroup: THREE.Group;
  signageMesh: THREE.Mesh;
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

function sphere(r: number, col: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) {
  const raw = new THREE.SphereGeometry(r, 12, 8);
  raw.scale(sx, sy, sz);
  return colored(raw, col, x, y, z);
}

function createFestivalBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText('ROYAL ORCHARD TOURNAMENT', 256, 74);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the vibrant "Royal Orchard Festival Grounds" in ~3 draw calls:
 * sunlit meadow, shooting line timber & stone path, distance lane stakes, hay bales,
 * medieval tournament pavilions, apple orchard trees, spectator bleachers,
 * and animated fluttering wind flags.
 */
export function buildArcheryEnvironment(): ArcheryEnvBuild {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Lush meadow ground & distant rolling orchard hills
  parts.push(box(76, 0.4, 86, '#4ade80', 0, -0.2, -16));
  parts.push(box(5.6, 0.04, 34, '#86efac', 0, 0.01, -14)); // mowed lane carpet
  parts.push(box(5.8, 0.05, 0.22, '#fef9c3', 0, 0.02, 0.2)); // shooting foul line
  parts.push(box(5.8, 0.05, 0.14, '#fef9c3', 0, 0.02, -1.6));

  // Rolling meadow hills in background
  parts.push(sphere(9.5, '#22c55e', -15, -2.5, -34, 1.5, 0.6, 0.9));
  parts.push(sphere(10.5, '#16a34a', 14, -2.4, -36, 1.6, 0.68, 0.95));
  parts.push(sphere(12.0, '#15803d', 0, -3.5, -44, 2.0, 0.55, 0.8));

  // 2. Distance marker stakes along both lane sides (12m, 16m, 20m, 24m)
  for (const dist of [12, 16, 20, 24]) {
    parts.push(box(6.4, 0.03, 0.08, '#fde68a', 0, 0.02, -dist));
    for (const sx of [-3.3, 3.3]) {
      parts.push(cyl(0.06, 0.07, 0.85, 8, '#78350f', sx, 0.42, -dist));
      parts.push(box(0.28, 0.18, 0.06, '#facc15', sx, 0.72, -dist));
    }
  }

  // 3. Wooden spectator bleachers & hay bales flanking the shooter line
  for (const sx of [-3.1, 3.1]) {
    parts.push(box(1.5, 0.36, 4.2, '#92400e', sx, 0.18, -1.4));
    parts.push(box(0.75, 0.34, 4.2, '#78350f', sx + Math.sign(sx) * 0.42, 0.52, -1.4));
  }
  // Golden hay bales safety backstop & side decor
  for (const [hx, hz, ry] of [
    [-2.4, -14, 0.18],
    [2.5, -14, -0.2],
    [-2.6, -26, 0.08],
    [0.0, -27.2, 0.0],
    [2.6, -26, -0.1],
    [-3.6, 1.4, 0.35],
    [3.8, 1.2, -0.3],
  ] as const) {
    parts.push(cyl(0.55, 0.55, 0.95, 14, '#eab308', hx, 0.48, hz, 0, ry, Math.PI / 2));
    parts.push(cyl(0.56, 0.56, 0.06, 14, '#b45309', hx, 0.48, hz, 0, ry, Math.PI / 2));
  }

  // 4. Festive Medieval Tournament Pavilions (red/gold & teal/cream tents!)
  const tents = [
    { x: -6.8, z: -7.5, c1: '#dc2626', c2: '#fef08a' },
    { x: 6.8, z: -7.5, c1: '#0284c7', c2: '#fef9c3' },
    { x: -7.8, z: -18.5, c1: '#059669', c2: '#fde047' },
    { x: 7.8, z: -18.5, c1: '#ea580c', c2: '#fef3c7' },
  ];
  for (const t of tents) {
    parts.push(box(2.8, 1.85, 2.8, t.c2, t.x, 0.92, t.z));
    parts.push(box(2.9, 0.25, 2.9, t.c1, t.x, 1.92, t.z));
    parts.push(cyl(0.08, 2.18, 1.65, 4, t.c1, t.x, 2.85, t.z, 0, Math.PI / 4, 0));
    parts.push(cyl(0.03, 0.03, 0.85, 6, '#78350f', t.x, 3.85, t.z));
    parts.push(box(0.55, 0.28, 0.04, t.c2, t.x + 0.28, 4.12, t.z));
  }

  // 5. Lush Apple Orchard Trees with bright red apples
  const trees: ReadonlyArray<readonly [number, number]> = [
    [-5.8, -2.5], [5.8, -2.5], [-6.2, -13.0], [6.4, -13.2],
    [-8.5, -24.5], [8.5, -24.5], [-4.2, -29.0], [4.4, -29.5],
  ];
  for (const [tx, tz] of trees) {
    parts.push(cyl(0.20, 0.30, 1.85, 9, '#78350f', tx, 0.92, tz));
    parts.push(sphere(1.25, '#16a34a', tx, 2.55, tz, 1.1, 0.92, 1.1));
    parts.push(sphere(0.88, '#22c55e', tx + 0.65, 2.85, tz + 0.25, 1.0, 0.88, 1.0));
    parts.push(sphere(0.75, '#15803d', tx - 0.65, 2.35, tz - 0.2, 1.0, 0.85, 1.0));
    // Red orchard apples!
    for (const [ax, ay, az] of [
      [0.45, 2.3, 0.85], [-0.55, 2.7, 0.65], [0.1, 3.15, 0.72],
    ] as const) {
      parts.push(sphere(0.11, '#ef4444', tx + ax, ay, tz + az));
    }
  }

  // 6. Tournament Archway overhead behind shooting line & flagpole bases
  for (const sx of [-3.2, 3.2]) {
    parts.push(cyl(0.12, 0.14, 4.4, 10, '#78350f', sx, 2.2, -4.8));
    parts.push(cyl(0.06, 0.08, 4.2, 8, '#475569', sx * 0.95, 2.1, -16));
  }

  const staticGeo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!staticGeo) throw new Error('Failed to merge archery environment');
  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.04,
  });
  const staticMesh = new THREE.Mesh(staticGeo, staticMat);

  // Tournament Sign Banner mounted cleanly over lane (-4.8m)
  const bannerTex = createFestivalBannerTexture();
  const signGeo = new THREE.PlaneGeometry(5.6, 0.92);
  const signMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.45 });
  const signageMesh = new THREE.Mesh(signGeo, signMat);
  signageMesh.position.set(0, 3.35, -4.75);

  // Dynamic Wind Flags group (rotated & swayed live with windX!)
  const bannerGroup = new THREE.Group();
  const flagMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.4, side: THREE.DoubleSide });
  const flagGeo = new THREE.BoxGeometry(1.15, 0.46, 0.04);
  flagGeo.translate(0.575, 0, 0);
  for (const [fx, fz] of [
    [-3.05, -16],
    [3.05, -16],
    [-2.4, -12],
    [2.4, -12],
  ] as const) {
    const fm = new THREE.Mesh(flagGeo, flagMat);
    fm.position.set(fx, fz === -16 ? 3.95 : 2.35, fz);
    bannerGroup.add(fm);
  }

  return {
    staticMesh,
    bannerGroup,
    signageMesh,
    disposables: [staticGeo, staticMat, signGeo, signMat, bannerTex, flagGeo, flagMat],
  };
}
