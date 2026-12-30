import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BoxingEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  emissiveMat: THREE.MeshBasicMaterial;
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

function createArenaBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('NEON CANDY ARENA', 256, 76);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds "Neon Candy Boxing Arena" (~3 draw calls):
 * elevated championship canvas boxing ring with corner posts & red/white/blue ropes,
 * overhead neon lighting truss, surrounding arena seating tiers for cheering food crowd!
 */
export function buildBoxingEnvironment(): BoxingEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Arena floor & elevated championship boxing ring platform
  parts.push(box(28, 0.4, 28, '#0f172a', 0, -0.9, 0));
  parts.push(box(5.6, 0.72, 5.6, '#1e293b', 0, -0.36, 0)); // ring apron skirt
  parts.push(box(5.2, 0.08, 5.2, '#e0f2fe', 0, 0.02, 0)); // bright canvas mat
  parts.push(box(3.8, 0.085, 3.8, '#bae6fd', 0, 0.024, 0)); // inner ring graphic
  parts.push(cyl(0.65, 0.65, 0.09, 24, '#f43f5e', 0, 0.028, 0)); // center logo

  // 2. Four corner steel turnbuckle posts & 3 tiers of taut boxing ropes!
  const corners: ReadonlyArray<readonly [number, number, string]> = [
    [-2.45, -2.45, '#38bdf8'],
    [2.45, -2.45, '#f43f5e'],
    [-2.45, 2.45, '#f8fafc'],
    [2.45, 2.45, '#f8fafc'],
  ];
  for (const [cx, cz, col] of corners) {
    parts.push(cyl(0.11, 0.12, 1.55, 10, col, cx, 0.78, cz));
  }
  const ropeCols = ['#ef4444', '#f8fafc', '#38bdf8'];
  [0.48, 0.88, 1.28].forEach((ry, idx) => {
    const rc = ropeCols[idx]!;
    parts.push(box(4.9, 0.055, 0.055, rc, 0, ry, -2.45));
    parts.push(box(0.055, 0.055, 4.9, rc, -2.45, ry, 0));
    parts.push(box(0.055, 0.055, 4.9, rc, 2.45, ry, 0));
    // Keep front rope low/subtle on both N/S ends so behind-the-back POV stays clear
    if (idx === 0) parts.push(box(4.9, 0.045, 0.045, rc, 0, 0.36, 2.45));
  });

  // 3. Overhead Arena Lighting Truss & Glowing Neon Strips
  parts.push(box(7.2, 0.35, 0.35, '#1e293b', 0, 4.5, -2.4));
  parts.push(box(7.2, 0.35, 0.35, '#1e293b', 0, 4.5, 2.4));
  parts.push(box(0.35, 0.35, 5.2, '#1e293b', -3.4, 4.5, 0));
  parts.push(box(0.35, 0.35, 5.2, '#1e293b', 3.4, 4.5, 0));
  emissive.push(box(6.4, 0.12, 0.14, '#fef08a', 0, 4.28, -2.4));
  emissive.push(box(6.4, 0.12, 0.14, '#38bdf8', 0, 4.28, 2.4));
  emissive.push(box(0.14, 0.12, 4.4, '#f472b6', -3.4, 4.28, 0));
  emissive.push(box(0.14, 0.12, 4.4, '#f472b6', 3.4, 4.28, 0));

  // 4. 360-degree Tiered Arena Crowd Stands (N/S/W/E for behind-the-back & split-screen!)
  parts.push(box(12.5, 0.8, 2.4, '#1e1b4b', 0, -0.3, -5.6));
  parts.push(box(13.5, 1.4, 2.4, '#312e81', 0, 0.0, -7.8));
  parts.push(box(12.5, 0.8, 2.4, '#1e1b4b', 0, -0.3, 5.6));
  parts.push(box(13.5, 1.4, 2.4, '#312e81', 0, 0.0, 7.8));
  parts.push(box(2.4, 0.8, 9.5, '#1e1b4b', -5.6, -0.3, 0));
  parts.push(box(2.4, 0.8, 9.5, '#1e1b4b', 5.6, -0.3, 0));
  emissive.push(box(12.2, 0.12, 0.12, '#ec4899', 0, 0.15, -4.4));
  emissive.push(box(12.2, 0.12, 0.12, '#38bdf8', 0, 0.15, 4.4));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge boxing environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.14 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const signTex = createArenaBannerTexture();
  const signGeo = new THREE.PlaneGeometry(5.2, 1.15);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35, emissive: '#1e293b', emissiveIntensity: 0.3 });
  const signageMesh = new THREE.Mesh(signGeo, signMat);
  signageMesh.position.set(0, 1.85, -6.1);

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    emissiveMat,
    signageMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, signGeo, signMat, signTex],
  };
}
