import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASKETBALL_CONSTANTS, BASKETBALL_SPOTS } from '@airsports/game-core';

export interface BasketballRackLayout {
  spotIndex: number;
  cx: number;
  cz: number;
  yaw: number;
  forwardX: number;
  forwardZ: number;
  ballSlots: [
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
  ];
}

export interface BasketballEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  signageMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

/** Exact 3D rolling ball cart (`carrellino`) positions beside each of the 5 shooting spots. */
export const BASKETBALL_RACK_LAYOUT: readonly BasketballRackLayout[] = BASKETBALL_SPOTS.map((spot) => {
  const dx = BASKETBALL_CONSTANTS.HOOP_X - spot.x;
  const dz = BASKETBALL_CONSTANTS.HOOP_Z - spot.z;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  // Shooter's right vector (local +X when facing hoop along +Z)
  const rxDir = -fz;
  const rzDir = fx;
  const cx = spot.x + rxDir * 0.68;
  const cz = spot.z + rzDir * 0.68;
  const yaw = Math.atan2(fx, fz);

  const slotAt = (localZ: number) => ({
    x: cx + fx * localZ,
    y: 0.94,
    z: cz + fz * localZ,
  });

  return {
    spotIndex: spot.index,
    cx,
    cz,
    yaw,
    forwardX: fx,
    forwardZ: fz,
    ballSlots: [slotAt(0.28), slotAt(0.0), slotAt(-0.28)],
  };
});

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

function transformRackPart(
  geo: THREE.BufferGeometry,
  cx: number,
  cz: number,
  yaw: number,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(cx, 0, cz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
}

function addBallCart(parts: THREE.BufferGeometry[], rack: BasketballRackLayout): void {
  const addC = (g: THREE.BufferGeometry) => parts.push(transformRackPart(g, rack.cx, rack.cz, rack.yaw));
  // 4 small black caster wheels
  for (const wx of [-0.14, 0.14]) {
    for (const wz of [-0.34, 0.34]) {
      addC(cyl(0.055, 0.055, 0.04, 8, '#0f172a', wx, 0.055, wz, 0, 0, Math.PI / 2));
    }
  }
  // Base lower crossbar tray
  addC(box(0.32, 0.04, 0.72, '#1e293b', 0, 0.12, 0));
  // Vertical tubular steel end frames
  for (const wx of [-0.13, 0.13]) {
    for (const wz of [-0.32, 0.32]) {
      addC(cyl(0.022, 0.022, 0.72, 6, '#334155', wx, 0.46, wz));
    }
    // Twin horizontal top rails supporting the 3 balls at y=0.94 (radius 0.12)
    addC(cyl(0.024, 0.024, 0.84, 6, '#475569', wx, 0.82, 0, Math.PI / 2, 0, 0));
  }
  // End stop bars so balls stay neatly cradled
  for (const wz of [-0.41, 0.41]) {
    addC(cyl(0.02, 0.02, 0.28, 6, '#f97316', 0, 0.82, wz, 0, 0, Math.PI / 2));
    addC(box(0.28, 0.035, 0.035, '#1e293b', 0, 0.42, wz));
  }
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
 * terracotta & teal painted half-court, painted white 3-point arc, 5 rolling ball carts (`carrellini`),
 * glowing string lights, concrete parapet, distant golden-hour skyline, outward bleachers, & boombox!
 */
export function buildBasketballEnvironment(): BasketballEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Rooftop concrete slab & vibrant terracotta/teal street court
  parts.push(box(24, 0.5, 19, '#334155', 0, -0.25, -1));
  parts.push(box(12.2, 0.04, 10.2, '#ea580c', 0, 0.01, -1.2)); // outer court apron
  parts.push(box(9.8, 0.05, 8.4, '#0d9488', 0, 0.02, -1.1)); // painted teal main court
  // Paint lane / key
  parts.push(box(3.4, 0.06, 4.1, '#f97316', 0, 0.025, -3.15));
  parts.push(box(3.48, 0.065, 0.08, '#f8fafc', 0, 0.028, -1.1)); // free throw line
  // White baseline & sidelines
  parts.push(box(9.9, 0.065, 0.09, '#f8fafc', 0, 0.028, -5.2));
  parts.push(box(9.9, 0.065, 0.09, '#f8fafc', 0, 0.028, 3.0));
  parts.push(box(0.09, 0.065, 8.25, '#f8fafc', -4.9, 0.028, -1.1));
  parts.push(box(0.09, 0.065, 8.25, '#f8fafc', 4.9, 0.028, -1.1));

  // Painted white 3-point arc connecting the 5 shooting spots!
  for (let i = 0; i < BASKETBALL_SPOTS.length - 1; i++) {
    const a = BASKETBALL_SPOTS[i]!;
    const b = BASKETBALL_SPOTS[i + 1]!;
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1) / segs;
      const x0 = a.x + (b.x - a.x) * t0;
      const z0 = a.z + (b.z - a.z) * t0;
      const x1 = a.x + (b.x - a.x) * t1;
      const z1 = a.z + (b.z - a.z) * t1;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const segLen = Math.hypot(x1 - x0, z1 - z0) + 0.04;
      const ang = Math.atan2(x1 - x0, z1 - z0);
      parts.push(box(0.09, 0.066, segLen, '#f8fafc', mx, 0.029, mz, 0, ang, 0));
    }
  }

  // Glowing golden markers at the 5 3-point shooting spots
  for (const s of BASKETBALL_SPOTS) {
    emissive.push(cyl(0.28, 0.28, 0.03, 16, '#fde047', s.x, 0.04, s.z));
  }

  // 2. Five rolling metal ball carts (`carrellini`) merged cleanly into staticMesh (+0 DC!)
  for (const rack of BASKETBALL_RACK_LAYOUT) {
    addBallCart(parts, rack);
  }

  // 3. Rooftop perimeter concrete parapet & tall street-court fence posts
  parts.push(box(24.4, 0.85, 0.45, '#475569', 0, 0.42, -9.8));
  parts.push(box(0.45, 0.85, 19.4, '#475569', -11.6, 0.42, -1));
  parts.push(box(0.45, 0.85, 19.4, '#475569', 11.6, 0.42, -1));
  for (const fx of [-6.0, -3.0, 0, 3.0, 6.0]) {
    parts.push(cyl(0.05, 0.05, 3.2, 8, '#1e293b', fx, 1.6, -6.2));
  }
  parts.push(box(12.2, 0.08, 0.08, '#1e293b', 0, 3.15, -6.2));

  // Warm rooftop string lights overhead
  for (let i = -4; i <= 4; i++) {
    emissive.push(cyl(0.09, 0.09, 0.14, 8, '#fef08a', i * 1.4, 3.02, -6.12));
  }

  // 4. Street-court wooden bleachers shifted outward (`x = ±6.95`) so corner cameras never clip!
  for (const sx of [-6.95, 6.95]) {
    parts.push(box(1.3, 0.34, 4.4, '#7c2d12', sx, 0.17, -1.6));
    parts.push(box(0.7, 0.32, 4.4, '#9a3412', sx + Math.sign(sx) * 0.35, 0.50, -1.6));
  }
  // Retro boombox near right corner
  parts.push(box(0.72, 0.38, 0.28, '#1e293b', 5.2, 0.2, 1.6, 0, -0.45, 0));
  emissive.push(cyl(0.11, 0.11, 0.05, 12, '#38bdf8', 5.06, 0.2, 1.74, Math.PI / 2, 0, 0.45));
  emissive.push(cyl(0.11, 0.11, 0.05, 12, '#f472b6', 5.32, 0.2, 1.62, Math.PI / 2, 0, 0.45));

  // 5. Stylized Sunset City Skyline silhouettes across the horizon!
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
