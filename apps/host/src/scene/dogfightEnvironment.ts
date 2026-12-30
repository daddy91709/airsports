import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface DogfightEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  cloudsMesh: THREE.Mesh;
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
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

function addCone(
  list: THREE.BufferGeometry[],
  r: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
): void {
  const g = new THREE.ConeGeometry(r, h, segs);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

function addSphere(
  list: THREE.BufferGeometry[],
  r: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  hex: string,
): void {
  const g = new THREE.SphereGeometry(r, 9, 7);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

/**
 * Sunny Tropical Island Airspace Environment for Sky Dogfight.
 * Merged into just 3 draw calls total so even 2P split-screen stays well under 35 DC!
 * Features turquoise ocean, sandy shores, central volcano peak, lighthouse, fly-through stone arch,
 * palm clusters, drifting hot-air balloons, and puffy white clouds.
 */
export function buildDogfightEnvironment(): DogfightEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const clouds: THREE.BufferGeometry[] = [];

  // Endless turquoise ocean
  addCyl(solid, 260, 260, 0.5, 24, 0, -0.3, 0, '#0284c7');
  addCyl(solid, 64, 64, 0.55, 24, 0, -0.25, 0, '#0ea5e9'); // bright lagoon halo

  // Main sandy island base + lush green plateau
  addCyl(solid, 46, 54, 2.2, 20, 0, 0.6, 0, '#fde68a');
  addCyl(solid, 38, 44, 2.6, 18, 0, 2.4, 0, '#22c55e');
  addCyl(solid, 22, 28, 3.8, 16, -4, 4.6, -2, '#16a34a');

  // Dramatic volcano peak in the center with glowing lava crater
  addCone(solid, 19, 21, 14, -4, 15.0, -2, '#57534e');
  addCyl(solid, 4.6, 6.2, 2.2, 12, -4, 23.2, -2, '#44403c');
  addCyl(glow, 3.8, 3.8, 0.4, 12, -4, 24.1, -2, '#f97316');

  // Fly-through stone arch over the eastern beach
  addBox(solid, 3.4, 14, 3.8, 22, 7, 16, '#78716c');
  addBox(solid, 3.4, 14, 3.8, 35, 7, 16, '#78716c');
  addBox(solid, 16.5, 3.2, 4.2, 28.5, 14.2, 16, '#a8a29e');

  // Striped red & white coastal lighthouse on the southern bluff
  addCyl(solid, 2.2, 3.2, 4, 10, -26, 4.5, 22, '#f8fafc');
  addCyl(solid, 1.9, 2.2, 3.8, 10, -26, 8.4, 22, '#ef4444');
  addCyl(solid, 1.6, 1.9, 3.8, 10, -26, 12.2, 22, '#f8fafc');
  addCyl(glow, 1.5, 1.5, 2.1, 10, -26, 15.1, 22, '#fef08a');
  addCone(solid, 2.1, 2.8, 10, -26, 17.5, 22, '#b91c1c');

  // Small satellite rock islets around the perimeter
  for (const [ix, iz, ir] of [[-52, -24, 9], [50, -34, 11], [12, -56, 8], [-38, 46, 10]] as const) {
    addCyl(solid, ir * 0.85, ir, 1.8, 10, ix, 0.5, iz, '#fde68a');
    addCone(solid, ir * 0.72, ir * 0.95, 8, ix, 5.0, iz, '#15803d');
  }

  // Stylized palm/pine tufts across the green island
  const treeCoords: Array<[number, number, number]> = [
    [12, 8, 1.1], [16, -6, 1.3], [8, -14, 1.0], [-18, -12, 1.2], [-22, 6, 1.0],
    [-12, 22, 1.2], [4, 24, 1.1], [20, 4, 1.0], [18, -18, 1.3], [-16, -24, 1.0],
  ];
  for (const [tx, tz, sc] of treeCoords) {
    addCyl(solid, 0.35 * sc, 0.48 * sc, 4.0 * sc, 6, tx, 5.0 + 1.5 * sc, tz, '#78350f');
    addSphere(solid, 2.2 * sc, 1.2, 0.65, 1.2, tx, 5.0 + 3.8 * sc, tz, '#15803d');
  }

  // Festive floating hot-air balloons in the distance
  const balloons: Array<[number, number, number, string]> = [
    [-44, 34, -18, '#f43f5e'],
    [46, 30, 12, '#facc15'],
    [18, 36, -42, '#a855f7'],
  ];
  for (const [bx, by, bz, col] of balloons) {
    addSphere(glow, 4.2, 0.92, 1.15, 0.92, bx, by, bz, col);
    addBox(solid, 1.8, 1.4, 1.8, bx, by - 5.9, bz, '#92400e');
  }

  // Bright sun disc in sky
  addSphere(glow, 11, 1, 1, 1, -90, 78, -110, '#fef08a');

  // Fluffy high-altitude clouds
  const cloudSpots: Array<[number, number, number, number]> = [
    [-42, 42, -32, 1.3], [32, 46, -26, 1.5], [48, 38, 28, 1.2], [-34, 44, 36, 1.4],
    [0, 50, 46, 1.3], [-58, 36, 6, 1.1], [62, 40, -10, 1.25], [8, 44, -58, 1.4],
  ];
  for (const [cx, cy, cz, sc] of cloudSpots) {
    addSphere(clouds, 4.2 * sc, 1.5, 0.62, 1.1, cx, cy, cz, '#f8fafc');
    addSphere(clouds, 3.2 * sc, 1.2, 0.6, 1.0, cx - 4.0 * sc, cy - 0.5, cz + 0.8, '#ffffff');
    addSphere(clouds, 3.0 * sc, 1.2, 0.58, 1.0, cx + 4.2 * sc, cy - 0.4, cz - 0.6, '#f1f5f9');
  }

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  const cloudsGeo = mergeGeometries(clouds, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();
  for (const g of clouds) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.05,
  });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const cloudsMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
  });

  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);
  const cloudsMesh = new THREE.Mesh(cloudsGeo, cloudsMat);

  return {
    staticMesh,
    emissiveMesh,
    cloudsMesh,
    disposables: [staticGeo, emissiveGeo, cloudsGeo, staticMat, emissiveMat, cloudsMat],
  };
}
