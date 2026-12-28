import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BaseballEnvBuild {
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

function createStadiumBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('STARLIGHT SNACK STADIUM', 256, 68);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText('HOME RUN DERBY • 100m WALL', 256, 118);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds "Starlight Snack Stadium" (~3 draw calls):
 * striped emerald turf, sandy infield clay, pitcher's mound, chalk foul lines,
 * towering outfield home-run wall with yellow top rail, 4 stadium floodlights,
 * and cheering side dugouts & stands!
 */
export function buildBaseballEnvironment(): BaseballEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Mowed striped outfield turf
  parts.push(box(96, 0.4, 96, '#15803d', 0, -0.22, -26));
  for (let i = -8; i <= 8; i++) {
    if (i % 2 === 0) {
      parts.push(box(4.8, 0.03, 72, '#16a34a', i * 4.8, 0.005, -24));
    }
  }

  // 2. Warm clay infield diamond, home plate circle & pitcher's mound
  parts.push(cyl(4.2, 4.4, 0.06, 20, '#d97706', 0, 0.015, 0));
  parts.push(box(16, 0.05, 16, '#d97706', 0, 0.012, -16, 0, Math.PI / 4, 0));
  parts.push(box(11.6, 0.065, 11.6, '#16a34a', 0, 0.018, -16, 0, Math.PI / 4, 0));
  parts.push(cyl(1.85, 2.4, 0.28, 18, '#b45309', 0, 0.14, -16.2)); // pitcher's mound
  parts.push(box(0.55, 0.07, 0.14, '#f8fafc', 0, 0.28, -16.2)); // rubber
  // Home plate & batter's boxes
  parts.push(box(0.48, 0.05, 0.48, '#f8fafc', 0, 0.04, 0, 0, Math.PI / 4, 0));
  parts.push(box(0.08, 0.05, 36, '#f8fafc', -12.6, 0.035, -12.6, 0, Math.PI / 4, 0)); // 3B foul line
  parts.push(box(0.08, 0.05, 36, '#f8fafc', 12.6, 0.035, -12.6, 0, -Math.PI / 4, 0)); // 1B foul line
  // Bases
  parts.push(box(0.46, 0.08, 0.46, '#ffffff', 9.2, 0.05, -16));
  parts.push(box(0.46, 0.08, 0.46, '#ffffff', -9.2, 0.05, -16));
  parts.push(box(0.46, 0.08, 0.46, '#ffffff', 0, 0.05, -25.2));

  // 3. Curved Outfield Home Run Wall + Glowing Golden Top Rail!
  for (let i = -7; i <= 7; i++) {
    const ang = (i / 7) * 0.68;
    const r = 35.5;
    const wx = Math.sin(ang) * r;
    const wz = -Math.cos(ang) * r;
    parts.push(box(5.4, 3.6, 0.65, '#1e3a8a', wx, 1.8, wz, 0, -ang, 0));
    emissive.push(box(5.45, 0.24, 0.72, '#facc15', wx, 3.65, wz, 0, -ang, 0));
  }
  // Yellow foul poles
  for (const side of [-1, 1] as const) {
    emissive.push(cyl(0.14, 0.14, 14, 8, '#fde047', side * 24.8, 7.0, -24.8));
  }

  // 4. Side spectator bleachers near home plate for cheering food NPCs!
  for (const side of [-1, 1] as const) {
    const bx = side * 6.2;
    parts.push(box(2.6, 0.6, 8.8, '#334155', bx, 0.3, -2.6));
    parts.push(box(1.5, 0.6, 8.8, '#475569', bx + side * 0.7, 0.9, -2.6));
    parts.push(box(2.5, 0.12, 8.8, '#e11d48', bx, 0.62, -2.6));
  }

  // 5. Four towering stadium floodlight towers
  for (const [fx, fz] of [[-24, -34], [-10, -40], [10, -40], [24, -34]] as const) {
    parts.push(cyl(0.24, 0.36, 20, 8, '#334155', fx, 10, fz));
    parts.push(box(4.8, 2.2, 0.5, '#1e293b', fx, 20.2, fz));
    emissive.push(box(4.3, 1.7, 0.2, '#fef9c3', fx, 20.2, fz + 0.3));
  }

  // Outfield scoreboard backing structure
  parts.push(box(14, 5.2, 0.8, '#0f172a', 0, 7.2, -37.2));
  parts.push(cyl(0.32, 0.38, 6, 8, '#334155', -4.5, 3, -37.2));
  parts.push(cyl(0.32, 0.38, 6, 8, '#334155', 4.5, 3, -37.2));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge baseball environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.08 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const signTex = createStadiumBoardTexture();
  const signGeo = new THREE.PlaneGeometry(12.6, 4.1);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.38, emissive: '#1e293b', emissiveIntensity: 0.35 });
  const signageMesh = new THREE.Mesh(signGeo, signMat);
  signageMesh.position.set(0, 7.2, -36.75);

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    signageMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, signGeo, signMat, signTex],
  };
}
