import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FrisbeeEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  oceanMesh: THREE.Mesh;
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

/**
 * Builds "Tropical Sunset Beach Cove" (~3 draw calls):
 * golden sandy beach tee & sweeping lagoon coastline, wooden boardwalk,
 * colorful striped beach umbrellas, glowing tiki torches, distant volcanic islands,
 * and turquoise ocean waves!
 */
export function buildFrisbeeEnvironment(): FrisbeeEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // 1. Golden sand beach launching peninsula & sweeping shoreline
  parts.push(cyl(9.5, 11.2, 0.7, 24, '#fde68a', 0, -0.35, 2.2));
  parts.push(box(2.4, 0.14, 3.8, '#b45309', 0, 0.04, 0.6)); // wooden tee boardwalk
  parts.push(box(2.1, 0.16, 0.16, '#ffffff', 0, 0.06, -1.1)); // launch line

  // Surrounding cove islets framing the lagoon
  parts.push(cyl(5.2, 6.8, 1.3, 14, '#fcd34d', -11.5, -0.3, -12.5));
  parts.push(cyl(4.8, 6.2, 1.2, 14, '#fcd34d', 11.8, -0.3, -13.2));
  parts.push(cyl(6.5, 8.2, 1.8, 14, '#15803d', -14.5, 0.2, -26.0));
  parts.push(cyl(7.0, 9.0, 2.2, 14, '#166534', 15.0, 0.4, -28.0));

  // 2. Colorful beach umbrellas & towels flanking the launching beach!
  for (const [ux, uz, col] of [
    [-4.8, 0.6, '#f43f5e'],
    [4.8, 0.6, '#0ea5e9'],
    [-5.8, -2.5, '#f59e0b'],
    [5.8, -2.5, '#10b981'],
  ] as const) {
    parts.push(cyl(0.045, 0.05, 2.2, 8, '#f8fafc', ux, 1.1, uz, 0.08, 0, -Math.sign(ux) * 0.1));
    parts.push(colored(new THREE.ConeGeometry(1.35, 0.48, 10), col, ux - Math.sign(ux) * 0.1, 2.22, uz));
    parts.push(box(1.1, 0.04, 1.8, '#ffffff', ux * 0.85, 0.02, uz + 0.5));
  }

  // 3. Warm glowing Tiki Torches lining the tee beach!
  for (const [tx, tz] of [[-2.6, -1.6], [2.6, -1.6], [-4.2, 2.4], [4.2, 2.4]] as const) {
    parts.push(cyl(0.05, 0.06, 1.65, 8, '#78350f', tx, 0.82, tz));
    parts.push(cyl(0.11, 0.07, 0.28, 8, '#92400e', tx, 1.68, tz));
    emissive.push(colored(new THREE.ConeGeometry(0.11, 0.28, 8), '#fbbf24', tx, 1.94, tz));
  }

  // Big warm sunset sun over the tropical ocean horizon
  emissive.push(colored(new THREE.SphereGeometry(4.8, 20, 14), '#fde047', 0, 5.2, -48));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge frisbee environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.04 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const oceanGeo = new THREE.PlaneGeometry(140, 140);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: '#06b6d4',
    roughness: 0.18,
    metalness: 0.24,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.22;

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    oceanMesh,
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, oceanGeo, oceanMat],
  };
}
