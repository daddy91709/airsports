import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CLAYSHOOTING_CONSTANTS } from '@airsports/game-core';

export interface ClayShootingEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  disposables: Array<{ dispose(): void }>;
}

function colorize(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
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
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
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
): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

/**
 * Sunny Countryside Skeet & Trap Club Environment merged into just 2 draw calls!
 * Features rolling green hills, timber shooting deck, 3 trap houses, pine grove,
 * wooden lodge cabin, side bleacher stands, and bright safety range flags.
 */
export function buildClayShootingEnvironment(): ClayShootingEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // Broad meadow lawn & gravel firing range arc
  addBox(solid, 96, 0.4, 96, 0, -0.2, -20, '#4d7c0f');
  addCyl(solid, 19, 19, 0.08, 28, 0, 0.02, -13.5, '#65a30d');
  addCyl(solid, 11.5, 11.5, 0.06, 24, 0, 0.04, -12, '#84cc16');

  // Shooting platform pad & low safety railing
  addBox(solid, 4.4, 0.14, 2.8, 0, 0.07, 3.6, '#d6d3d1');
  addBox(solid, 4.6, 0.06, 0.22, 0, 0.16, 2.25, '#f59e0b');
  addBox(solid, 0.24, 0.9, 2.4, -2.15, 0.55, 3.6, '#78350f');
  addBox(solid, 0.24, 0.9, 2.4, 2.15, 0.55, 3.6, '#78350f');

  // 3 Trap Houses (matching CLAYSHOOTING_CONSTANTS.TRAP_POSITIONS!)
  const traps = CLAYSHOOTING_CONSTANTS.TRAP_POSITIONS;
  // Left high house
  addBox(solid, 2.8, 2.3, 2.4, traps.left.x - 1.1, 1.15, traps.left.z, '#e7e5e4');
  addBox(solid, 3.1, 0.22, 2.7, traps.left.x - 1.1, 2.38, traps.left.z, '#9a3412');
  addBox(solid, 0.18, 0.65, 1.1, traps.left.x + 0.32, 1.55, traps.left.z, '#1e293b');
  // Right house
  addBox(solid, 2.8, 2.3, 2.4, traps.right.x + 1.1, 1.15, traps.right.z, '#e7e5e4');
  addBox(solid, 3.1, 0.22, 2.7, traps.right.x + 1.1, 2.38, traps.right.z, '#9a3412');
  addBox(solid, 0.18, 0.65, 1.1, traps.right.x - 0.32, 1.55, traps.right.z, '#1e293b');
  // Center bunker house
  addBox(solid, 3.0, 1.0, 2.2, traps.center.x, 0.5, traps.center.z, '#d6d3d1');
  addBox(solid, 3.3, 0.18, 2.45, traps.center.x, 1.08, traps.center.z, '#78350f');

  // Safety boundary timber fence
  for (let x = -22; x <= 22; x += 4.4) {
    addBox(solid, 0.24, 1.25, 0.24, x, 0.62, -26, '#78350f');
  }
  addBox(solid, 44.5, 0.14, 0.12, 0, 1.05, -26, '#92400e');
  addBox(solid, 44.5, 0.14, 0.12, 0, 0.55, -26, '#92400e');

  // Rolling golden-green countryside hills behind the range (clear bright sky backdrop for clays!)
  const hills: Array<[number, number, number, number, string]> = [
    [-26, -42, 16, 6.2, '#3f6212'],
    [0, -48, 22, 5.2, '#4d7c0f'],
    [26, -40, 17, 6.8, '#365314'],
    [-14, -36, 12, 3.4, '#65a30d'],
    [16, -34, 13, 3.8, '#65a30d'],
  ];
  for (const [hx, hz, rad, hh, hex] of hills) {
    addCyl(solid, rad * 0.48, rad, hh, 12, hx, hh * 0.42, hz, hex);
  }

  // Pine tree clusters along left & right edges (leaving center sky wide open!)
  const trees: Array<[number, number, number]> = [
    [-18, -18, 1.2], [-21, -24, 1.4], [-16, -29, 1.1],
    [18, -18, 1.25], [21, -23, 1.35], [16, -28, 1.05],
    [-15, -8, 1.0], [15, -8, 1.05],
  ];
  for (const [tx, tz, sc] of trees) {
    addCyl(solid, 0.24 * sc, 0.34 * sc, 2.2 * sc, 7, tx, 1.1 * sc, tz, '#78350f');
    addCyl(solid, 0.1, 1.8 * sc, 3.0 * sc, 7, tx, 3.0 * sc, tz, '#15803d');
    addCyl(solid, 0.08, 1.35 * sc, 2.4 * sc, 7, tx, 4.7 * sc, tz, '#16a34a');
  }

  // Cozy wooden clubhouse cabin on far left ridge
  addBox(solid, 5.8, 2.8, 3.8, -18.5, 1.4, -2, '#b45309', 0.45);
  addBox(solid, 6.4, 0.32, 4.4, -18.5, 2.95, -2, '#7f1d1d', 0.45);
  addBox(glow, 1.3, 0.9, 0.14, -16.8, 1.5, -1.2, '#fef08a', 0.45);

  // Side wooden bleacher benches for cheering food spectators
  addBox(solid, 1.6, 0.45, 7.6, -7.8, 0.22, -2.5, '#78350f');
  addBox(solid, 1.6, 0.45, 7.6, 7.8, 0.22, -2.5, '#78350f');

  // Bright wind flags flanking the shooting range
  for (const fx of [-9.2, 9.2]) {
    addCyl(solid, 0.05, 0.06, 4.2, 6, fx, 2.1, -18.5, '#f8fafc');
    addBox(glow, 1.15, 0.52, 0.06, fx + (fx < 0 ? 0.58 : -0.58), 3.9, -18.5, '#f97316');
  }

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);

  return {
    staticMesh,
    emissiveMesh,
    disposables: [staticGeo, emissiveGeo, staticMat, emissiveMat],
  };
}
