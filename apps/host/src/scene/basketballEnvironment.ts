import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BasketballEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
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

function createCourtSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde047';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.fillText('SUNSET ROOFTOP COURT', 256, 75);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the vibrant "Sunset Rooftop Street Court" in ~3 draw calls:
 * terracotta & teal painted half-court, glowing string lights, concrete parapet,
 * chain-link fence posts, distant golden-hour city skyline silhouettes, bleachers, & boombox!
 */
export function buildBasketballEnvironment(): BasketballEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Rooftop concrete slab & vibrant terracotta/teal street court
  parts.push(box(20, 0.5, 18, '#334155', 0, -0.25, -1));
  parts.push(box(11.6, 0.04, 9.8, '#ea580c', 0, 0.01, -1.2)); // outer court apron
  parts.push(box(9.6, 0.05, 8.2, '#0d9488', 0, 0.02, -1.1)); // painted teal main court
  // Paint lane / key
  parts.push(box(3.4, 0.06, 4.1, '#f97316', 0, 0.025, -3.15));
  parts.push(box(3.48, 0.065, 0.08, '#f8fafc', 0, 0.028, -1.1)); // free throw line
  // White baseline & sidelines
  parts.push(box(9.7, 0.065, 0.09, '#f8fafc', 0, 0.028, -5.2));
  parts.push(box(9.7, 0.065, 0.09, '#f8fafc', 0, 0.028, 3.0));
  parts.push(box(0.09, 0.065, 8.25, '#f8fafc', -4.8, 0.028, -1.1));
  parts.push(box(0.09, 0.065, 8.25, '#f8fafc', 4.8, 0.028, -1.1));
  // Glowing golden markers at the 5 3-point shooting spots
  for (const [sx, sz] of [
    [-3.6, -2.9], [-2.6, -0.6], [0.0, 0.65], [2.6, -0.6], [3.6, -2.9],
  ] as const) {
    emissive.push(cyl(0.28, 0.28, 0.03, 16, '#fde047', sx, 0.04, sz));
  }

  // 2. Rooftop perimeter concrete parapet & tall street-court fence posts
  parts.push(box(20.4, 0.85, 0.45, '#475569', 0, 0.42, -9.8));
  parts.push(box(0.45, 0.85, 18.4, '#475569', -9.8, 0.42, -1));
  parts.push(box(0.45, 0.85, 18.4, '#475569', 9.8, 0.42, -1));
  for (const fx of [-5.8, -2.9, 0, 2.9, 5.8]) {
    parts.push(cyl(0.05, 0.05, 3.2, 8, '#1e293b', fx, 1.6, -6.2));
  }
  parts.push(box(11.8, 0.08, 0.08, '#1e293b', 0, 3.15, -6.2));

  // Warm rooftop string lights overhead
  for (let i = -4; i <= 4; i++) {
    emissive.push(cyl(0.09, 0.09, 0.14, 8, '#fef08a', i * 1.4, 3.02, -6.12));
  }

  // 3. Street-court wooden bleachers flanking the court for food NPCs
  for (const sx of [-5.7, 5.7]) {
    parts.push(box(1.3, 0.34, 4.4, '#7c2d12', sx, 0.17, -1.6));
    parts.push(box(0.7, 0.32, 4.4, '#9a3412', sx + Math.sign(sx) * 0.35, 0.50, -1.6));
  }
  // Retro boombox near right corner
  parts.push(box(0.72, 0.38, 0.28, '#1e293b', 4.6, 0.2, 1.4, 0, -0.45, 0));
  emissive.push(cyl(0.11, 0.11, 0.05, 12, '#38bdf8', 4.46, 0.2, 1.54, Math.PI / 2, 0, 0.45));
  emissive.push(cyl(0.11, 0.11, 0.05, 12, '#f472b6', 4.72, 0.2, 1.42, Math.PI / 2, 0, 0.45));

  // 4. Stylized Sunset City Skyline silhouettes across the horizon!
  const buildings: ReadonlyArray<readonly [number, number, number, number, string]> = [
    [-16, -24, 5.2, 13, '#312e81'],
    [-10, -27, 4.6, 17, '#4c1d95'],
    [-5, -25, 3.8, 11, '#581c87'],
    [1, -29, 5.5, 19, '#3b0764'],
    [7, -26, 4.4, 14, '#4c1d95'],
    [12.5, -24, 4.8, 16, '#312e81'],
    [18, -26, 5.6, 12, '#1e1b4b'],
  ];
  for (const [bx, bz, bw, bh, bcol] of buildings) {
    parts.push(box(bw, bh, 3.6, bcol, bx, bh / 2 - 4, bz));
    // Glowing golden sunset windows
    for (let wy = 1; wy < bh - 5; wy += 2.2) {
      emissive.push(box(0.55, 0.7, 0.08, '#fde68a', bx - bw * 0.22, wy, bz + 1.84));
      emissive.push(box(0.55, 0.7, 0.08, '#fb923c', bx + bw * 0.22, wy, bz + 1.84));
    }
  }

  // Big glowing setting sun sphere on the horizon!
  emissive.push(colored(new THREE.SphereGeometry(4.2, 20, 14), '#fbbf24', 0, 3.8, -36));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge basketball environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.08 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);

  const signTex = createCourtSignTexture();
  const signGeo = new THREE.PlaneGeometry(4.8, 0.96);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42 });
  const signageMesh = new THREE.Mesh(signGeo, signMat);
  signageMesh.position.set(0, 5.15, -6.1);

  return {
    staticMesh,
    emissiveMesh,
    signageMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, signGeo, signMat, signTex],
  };
}
