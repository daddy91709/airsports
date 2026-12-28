import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GolfIslandBuild {
  oceanMesh: THREE.Mesh;
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  signageMesh: THREE.Mesh;
  palmTransforms: Array<{ x: number; y: number; z: number; s: number; ry: number }>;
  sailboatGroup: THREE.Group;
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

function createTikiSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#78350f';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText('🌴 TIKI SNACK SHACK', 256, 86);
  ctx.fillStyle = '#bae6fd';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText('SUNNY ISLAND GOLF CLUB', 256, 140);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the lush "Sunny Snack Island" tropical Mini Golf resort in only ~5 draw calls:
 * turquoise ocean, golden sandy beach, rolling green hills, Tiki Snack Shack clubhouse,
 * wooden boardwalk pier, coastal lighthouse, floating sailboats, white fences, pennant posts,
 * and palm tree instancing positions.
 */
export function buildGolfIslandEnvironment(): GolfIslandBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Sparkling turquoise ocean plane
  const oceanGeo = new THREE.CircleGeometry(62, 40);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: '#06b6d4',
    roughness: 0.2,
    metalness: 0.14,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.72;

  // 2. Golden sandy coastline base & lush green island plateau
  parts.push(cyl(9.8, 12.2, 0.72, 28, '#fde68a', 0, -0.46, 0));
  parts.push(cyl(8.2, 9.1, 0.28, 28, '#4ade80', 0, -0.15, 0));
  // Gentle decorative outer hills
  parts.push(sphere(3.4, '#22c55e', -7.0, -0.35, -6.4, 1.35, 0.62, 1.15));
  parts.push(sphere(3.0, '#16a34a', 7.2, -0.35, -6.5, 1.25, 0.68, 1.05));
  parts.push(sphere(2.8, '#22c55e', -6.8, -0.35, 3.6, 1.1, 0.48, 1.0));
  // Cute coastal smooth boulders
  for (const [bx, bz, br] of [
    [-5.0, -2.5, 0.52],
    [5.2, -2.2, 0.48],
    [4.4, 3.8, 0.42],
    [-4.8, 4.0, 0.55],
  ] as const) {
    parts.push(sphere(br, '#94a3b8', bx, -0.05, bz, 1.3, 0.75, 1.1));
  }

  // 3. Tiki Snack Shack Clubhouse (back-left island overlook)
  const tx = -4.3;
  const tz = -3.8;
  parts.push(box(2.8, 0.18, 2.2, '#92400e', tx, 0.08, tz)); // raised deck
  parts.push(box(2.5, 1.4, 0.16, '#b45309', tx, 0.85, tz - 0.92)); // back wall
  for (const sx of [-1.2, 1.2]) {
    parts.push(cyl(0.08, 0.09, 1.7, 8, '#78350f', tx + sx, 0.95, tz + 0.85));
    parts.push(cyl(0.08, 0.09, 1.7, 8, '#78350f', tx + sx, 0.95, tz - 0.85));
  }
  // Striped resort awning roof
  parts.push(box(3.3, 0.24, 2.8, '#f97316', tx, 1.88, tz, 0.14, 0, 0));
  parts.push(box(3.3, 0.18, 0.55, '#fef3c7', tx, 1.96, tz + 0.98, 0.14, 0, 0));
  parts.push(box(3.3, 0.18, 0.55, '#fef3c7', tx, 1.96, tz - 0.18, 0.14, 0, 0));
  // Serving counter
  parts.push(box(2.2, 0.78, 0.52, '#78350f', tx, 0.52, tz + 0.45));
  parts.push(box(2.4, 0.09, 0.68, '#fef3c7', tx, 0.94, tz + 0.45));
  emissive.push(cyl(0.08, 0.08, 0.12, 8, '#fef08a', tx - 0.75, 1.62, tz + 0.75));
  emissive.push(cyl(0.08, 0.08, 0.12, 8, '#fef08a', tx + 0.75, 1.62, tz + 0.75));

  // 4. Striped Red & White Coastal Lighthouse (back-right hill)
  const lx = 4.6;
  const lz = -4.6;
  parts.push(cyl(0.68, 0.86, 1.1, 16, '#f8fafc', lx, 0.55, lz));
  parts.push(cyl(0.54, 0.68, 1.0, 16, '#ef4444', lx, 1.60, lz));
  parts.push(cyl(0.42, 0.54, 1.0, 16, '#f8fafc', lx, 2.60, lz));
  parts.push(cyl(0.48, 0.44, 0.16, 16, '#1e293b', lx, 3.16, lz));
  emissive.push(cyl(0.28, 0.28, 0.42, 12, '#fef08a', lx, 3.44, lz));
  parts.push(cyl(0.04, 0.42, 0.52, 16, '#dc2626', lx, 3.90, lz));

  // 5. Wooden boardwalk pier + lounge benches on right side
  parts.push(box(2.2, 0.12, 4.6, '#b4733e', 3.45, 0.02, 0.6));
  for (let i = 0; i < 6; i++) {
    parts.push(box(2.22, 0.02, 0.04, '#78350f', 3.45, 0.09, -1.4 + i * 0.8));
  }
  // Cute wooden benches for cheering NPCs
  parts.push(box(0.58, 0.38, 1.65, '#92400e', 3.65, 0.24, 0.1));
  parts.push(box(0.14, 0.58, 1.65, '#78350f', 3.88, 0.58, 0.1));
  parts.push(box(0.58, 0.38, 1.65, '#92400e', -3.65, 0.24, 0.8));
  parts.push(box(0.14, 0.58, 1.65, '#78350f', -3.88, 0.58, 0.8));

  // Colorful beach umbrellas!
  for (const [ux, uz, c1] of [
    [-3.85, 2.55, '#fb7185'],
    [3.85, 2.35, '#38bdf8'],
  ] as const) {
    parts.push(cyl(0.035, 0.04, 1.9, 8, '#f8fafc', ux, 0.95, uz));
    parts.push(cyl(0.05, 1.05, 0.38, 12, c1, ux, 1.92, uz));
  }

  // White resort perimeter fence posts
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const fx = Math.cos(ang) * 7.6;
    const fz = Math.sin(ang) * 7.6;
    if (fz > 4.5 && Math.abs(fx) < 2.2) continue;
    parts.push(cyl(0.055, 0.06, 0.52, 8, '#f8fafc', fx, 0.24, fz));
  }

  // 6. Floating Sailboat Group (gently bobs in ocean!)
  const sailboatGroup = new THREE.Group();
  const boatParts = [
    box(0.65, 0.28, 1.5, '#ef4444', 0, 0.06, 0),
    box(0.52, 0.12, 1.35, '#fef3c7', 0, 0.20, 0),
    cyl(0.028, 0.035, 1.65, 8, '#78350f', 0, 0.95, 0),
    colored(new THREE.ConeGeometry(0.62, 1.25, 3), '#ffffff', 0.0, 1.05, 0.18, 0, Math.PI / 2, 0),
  ];
  const mergedBoat = mergeGeometries(boatParts, false)!;
  boatParts.forEach((p) => p.dispose());
  const boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  const boatMesh1 = new THREE.Mesh(mergedBoat, boatMat);
  boatMesh1.position.set(-10.5, -0.62, -9.8);
  boatMesh1.rotation.y = 0.65;
  const boatMesh2 = new THREE.Mesh(mergedBoat, boatMat);
  boatMesh2.position.set(11.2, -0.62, -11.5);
  boatMesh2.rotation.y = -2.2;
  sailboatGroup.add(boatMesh1, boatMesh2);

  // 7. Tiki Shack Signage Banner
  const signGeo = new THREE.PlaneGeometry(2.6, 0.72);
  const signTex = createTikiSignTexture();
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signageMesh = new THREE.Mesh(signGeo, signMat);
  signageMesh.position.set(tx, 1.72, tz + 1.32);

  const mergedStatic = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.04,
  });
  const staticMesh = new THREE.Mesh(mergedStatic, staticMat);

  const mergedEmissive = mergeGeometries(emissive, false)!;
  emissive.forEach((p) => p.dispose());
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const emissiveMesh = new THREE.Mesh(mergedEmissive, emissiveMat);

  const palmTransforms = [
    { x: -6.2, y: -0.05, z: -2.2, s: 1.08, ry: 0.4 },
    { x: -2.4, y: -0.05, z: -5.4, s: 0.96, ry: 1.9 },
    { x: 2.8, y: -0.05, z: -5.8, s: 1.15, ry: 2.8 },
    { x: 6.1, y: -0.05, z: -2.0, s: 1.02, ry: 4.1 },
    { x: -5.6, y: -0.05, z: 3.1, s: 0.92, ry: 5.0 },
    { x: 5.4, y: -0.05, z: 3.2, s: 1.05, ry: 0.9 },
  ];

  return {
    oceanMesh,
    staticMesh,
    emissiveMesh,
    signageMesh,
    palmTransforms,
    sailboatGroup,
    disposables: [
      oceanGeo,
      oceanMat,
      mergedStatic,
      staticMat,
      mergedEmissive,
      emissiveMat,
      mergedBoat,
      boatMat,
      signGeo,
      signMat,
      signTex,
    ],
  };
}
