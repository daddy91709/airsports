import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHAMBARA_CONSTANTS } from '@airsports/game-core';

export interface ChambaraEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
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
 * Builds the Sunset Pagoda Floating Duel Arena (~3 draw calls):
 * circular cedar wood duel ring with red lacquer danger rim over glistening bay water,
 * left/right spectator viewing docks, glowing paper lanterns, sakura cherry blossom islets,
 * and distant crimson sunset pagoda tower!
 */
export function buildChambaraEnvironment(): ChambaraEnvBuild {
  const parts: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];
  const R = CHAMBARA_CONSTANTS.RING_RADIUS;

  // 1. Floating circular duel platform (multi-tiered cedar + vermilion danger edge + tatami center)
  parts.push(cyl(R + 0.16, R + 0.24, 0.56, 36, '#7c2d12', 0, -0.34, 0));
  parts.push(cyl(R + 0.08, R + 0.12, 0.12, 36, '#dc2626', 0, -0.04, 0)); // red danger ring
  parts.push(cyl(R - 0.24, R - 0.22, 0.13, 36, '#d97706', 0, -0.03, 0)); // warm wood deck
  parts.push(cyl(R - 0.82, R - 0.82, 0.14, 32, '#fde68a', 0, -0.025, 0)); // inner sand-gold ring
  parts.push(cyl(0.45, 0.45, 0.145, 20, '#b91c1c', 0, -0.022, 0)); // center crest
  // Duelist starting markers
  parts.push(box(0.14, 0.02, 0.72, '#ffffff', -1.08, 0.055, 0));
  parts.push(box(0.14, 0.02, 0.72, '#ffffff', 1.08, 0.055, 0));

  // 2. Left & Right wooden spectator viewing piers in the bay
  for (const side of [-1, 1] as const) {
    const px = side * 5.65;
    parts.push(box(2.3, 0.28, 4.4, '#78350f', px, -0.1, -1.6));
    parts.push(box(2.15, 0.06, 4.25, '#b45309', px, 0.05, -1.6));
    // Wooden pier pilings into water
    for (const pz of [-3.5, -1.6, 0.3]) {
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px - side * 0.95, -0.68, pz));
      parts.push(cyl(0.11, 0.12, 1.35, 8, '#451a03', px + side * 0.95, -0.68, pz));
    }
    // Red wooden handrail posts along inner dock edge
    for (const pz of [-3.4, -1.6, 0.2]) {
      parts.push(cyl(0.055, 0.055, 0.65, 8, '#dc2626', px - side * 1.05, 0.36, pz));
    }
    parts.push(box(0.08, 0.07, 3.85, '#dc2626', px - side * 1.05, 0.64, -1.6));
  }

  // 3. Glowing paper lanterns on pilings framing the ring!
  const lanternSpots: ReadonlyArray<readonly [number, number]> = [
    [-3.7, -3.5], [3.7, -3.5], [-4.5, 1.8], [4.5, 1.8], [-6.5, -3.6], [6.5, -3.6],
  ];
  for (const [lx, lz] of lanternSpots) {
    parts.push(cyl(0.08, 0.09, 2.3, 8, '#451a03', lx, 0.35, lz));
    parts.push(box(0.32, 0.06, 0.32, '#1e293b', lx, 1.54, lz));
    emissive.push(cyl(0.16, 0.14, 0.38, 10, '#fef08a', lx, 1.74, lz));
    parts.push(colored(new THREE.ConeGeometry(0.28, 0.18, 4), '#1e293b', lx, 2.02, lz, 0, Math.PI / 4, 0));
  }

  // 4. Rocky Sakura Cherry Blossom Islets behind the arena!
  const islets: ReadonlyArray<readonly [number, number, number]> = [
    [-7.8, -9.8, 1.15],
    [7.8, -9.8, 1.05],
    [-12.5, -14.0, 1.4],
    [12.5, -14.0, 1.3],
  ];
  for (const [ix, iz, sc] of islets) {
    parts.push(cyl(2.2 * sc, 2.8 * sc, 1.2, 10, '#475569', ix, -0.5, iz));
    parts.push(cyl(1.9 * sc, 2.1 * sc, 0.35, 10, '#15803d', ix, 0.12, iz));
    // Twisted sakura trunk
    parts.push(cyl(0.14 * sc, 0.24 * sc, 2.2 * sc, 8, '#5c3a21', ix, 1.1 * sc, iz, 0.08, 0, 0.12));
    // Lush pink cherry blossom puffs
    for (const [ox, oy, oz, r, hc] of [
      [0, 2.5, 0, 1.15, '#fbcfe8'],
      [-0.85, 2.15, 0.3, 0.85, '#f9a8d4'],
      [0.85, 2.2, -0.25, 0.88, '#f472b6'],
      [0.1, 2.95, -0.2, 0.78, '#fce7f3'],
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
  }

  // 5. Distant Sunset 3-Tier Pagoda Island centered behind Torii!
  parts.push(cyl(4.8, 5.8, 1.4, 12, '#334155', 0, -0.5, -18.5));
  for (let tier = 0; tier < 3; tier++) {
    const ty = 0.9 + tier * 1.95;
    const w = 3.2 - tier * 0.55;
    parts.push(box(w, 1.2, w, '#b91c1c', 0, ty, -18.5));
    parts.push(colored(new THREE.ConeGeometry(w * 0.98, 0.78, 4), '#1e293b', 0, ty + 0.95, -18.5, 0, Math.PI / 4, 0));
    emissive.push(box(w * 0.42, 0.55, 0.08, '#fde68a', 0, ty, -18.5 + w * 0.52));
  }
  parts.push(cyl(0.06, 0.12, 1.6, 8, '#facc15', 0, 7.6, -18.5)); // golden spire

  // Giant glowing orange-gold sunset disc on the horizon
  emissive.push(colored(new THREE.SphereGeometry(5.0, 20, 14), '#fbbf24', 0, 4.6, -38));

  const staticGeo = mergeGeometries(parts, false);
  const emissiveGeo = mergeGeometries(emissive, false);
  for (const p of parts) p.dispose();
  for (const e of emissive) e.dispose();
  if (!staticGeo || !emissiveGeo) throw new Error('Failed to merge chambara environment');

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const waterGeo = new THREE.PlaneGeometry(110, 110);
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
    disposables: [staticGeo, staticMat, emissiveGeo, emissiveMat, waterGeo, waterMat],
  };
}
