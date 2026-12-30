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
 * Bustling Tropical Island Airspace Environment for Sky Dogfight.
 * Merged into just 3 draw calls total so even 2P split-screen stays strictly < 35 DC!
 * Features turquoise reef ocean, sprawling sandy/green island, Mediterranean town + bell tower,
 * hilltop castle fortress, beachfront resort & marina with sailboats + arch bridge, island airfield
 * with runway/hangar/control tower, volcano + waterfall, windmills, lighthouse, stone arch,
 * 45+ palm/cypress trees, floating hot-air balloons, a festive sky blimp, and fluffy clouds.
 */
export function buildDogfightEnvironment(): DogfightEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const clouds: THREE.BufferGeometry[] = [];

  const addHouse = (
    x: number,
    baseY: number,
    z: number,
    w: number,
    h: number,
    d: number,
    wallHex: string,
    roofHex: string,
    ry = 0,
  ) => {
    addBox(solid, w, h, d, x, baseY + h * 0.5, z, wallHex, ry);
    // Warm lit window strip
    addBox(glow, w * 0.82, Math.min(0.9, h * 0.22), d + 0.14, x, baseY + h * 0.62, z, '#fef08a', ry);
    addBox(glow, w + 0.14, Math.min(0.9, h * 0.22), d * 0.72, x, baseY + h * 0.62, z, '#fef08a', ry);
    // Pitched / pyramid roof
    const rg = new THREE.ConeGeometry(Math.max(w, d) * 0.76, Math.max(1.8, h * 0.45), 4);
    rg.rotateY(Math.PI / 4 + ry);
    rg.translate(x, baseY + h + Math.max(0.9, h * 0.225), z);
    solid.push(colorize(rg, roofHex));
    rg.dispose();
  };

  const addTree = (tx: number, baseY: number, tz: number, sc: number, cypress = false) => {
    if (cypress) {
      addCyl(solid, 0.3 * sc, 0.4 * sc, 2.2 * sc, 5, tx, baseY + 1.1 * sc, tz, '#78350f');
      addCone(solid, 1.15 * sc, 5.4 * sc, 6, tx, baseY + 4.4 * sc, tz, '#166534');
    } else {
      addCyl(solid, 0.32 * sc, 0.46 * sc, 3.8 * sc, 6, tx, baseY + 1.9 * sc, tz, '#78350f');
      addSphere(solid, 2.1 * sc, 1.25, 0.55, 1.25, tx, baseY + 4.0 * sc, tz, '#15803d');
    }
  };

  const addWindmill = (wx: number, baseY: number, wz: number, ry: number) => {
    addCyl(solid, 1.6, 2.5, 9.5, 8, wx, baseY + 4.75, wz, '#f8fafc');
    addCone(solid, 2.0, 2.4, 8, wx, baseY + 10.6, wz, '#dc2626');
    const sailOffsetZ = Math.cos(ry) * 1.9;
    const sailOffsetX = Math.sin(ry) * 1.9;
    addBox(solid, 0.5, 9.6, 0.22, wx + sailOffsetX, baseY + 8.0, wz + sailOffsetZ, '#fef3c7', ry);
    addBox(solid, 9.6, 0.5, 0.22, wx + sailOffsetX, baseY + 8.0, wz + sailOffsetZ, '#fef3c7', ry);
  };

  const addSailboat = (bx: number, bz: number, hullHex: string, ry: number) => {
    addBox(solid, 1.6, 0.7, 4.4, bx, 0.45, bz, hullHex, ry);
    addCyl(solid, 0.1, 0.1, 4.8, 5, bx, 3.0, bz, '#78350f');
    addBox(glow, 0.14, 3.8, 2.1, bx + Math.sin(ry) * 0.4, 3.3, bz + Math.cos(ry) * 0.4, '#f8fafc', ry);
  };

  // Endless turquoise ocean + wide shallow reef halo
  addCyl(solid, 280, 280, 0.5, 24, 0, -0.35, 0, '#0284c7');
  addCyl(solid, 92, 92, 0.55, 28, 0, -0.28, 0, '#0ea5e9');
  addCyl(solid, 78, 84, 0.6, 24, 0, -0.22, 0, '#38bdf8');

  // Sprawling golden sandy shores + lush layered green plateau
  addCyl(solid, 66, 74, 2.2, 24, 0, 0.7, 0, '#fde68a');
  addCyl(solid, 58, 64, 2.8, 22, 0, 2.6, 0, '#22c55e');
  // Subtle coastal road ring around the town/harbor plateau
  addCyl(solid, 46, 46, 0.2, 24, 0, 4.02, 0, '#94a3b8');
  addCyl(solid, 42, 42, 0.24, 24, 0, 4.05, 0, '#22c55e');

  // Raised green central ridge (NW volcano ridge)
  addCyl(solid, 22, 29, 3.6, 16, -6, 5.4, -6, '#16a34a');

  // 1. CENTRAL VOLCANO PEAK (truncated volcanic cone!) + GLOWING LAVA CRATER + WATERFALL
  addCyl(solid, 5.2, 18.5, 19.5, 14, -6, 15.2, -6, '#57534e');
  addCyl(solid, 5.4, 5.8, 1.4, 14, -6, 25.0, -6, '#44403c');
  addCyl(glow, 4.5, 4.5, 0.4, 12, -6, 25.55, -6, '#f97316');
  // Sparkling lagoon at base of SE ridge
  addCyl(glow, 9.5, 10.2, 0.35, 14, 10.5, 4.1, 10.5, '#0ea5e9');
  addCyl(solid, 10.6, 11.4, 0.25, 14, 10.5, 4.02, 10.5, '#fde68a');

  // 2. MEDITERRANEAN COASTAL TOWN (South & South-West)
  // Town stone plaza + fountain
  addCyl(solid, 11.5, 12.0, 0.3, 14, -18, 4.1, 20, '#e2e8f0');
  addCyl(glow, 2.4, 2.8, 0.8, 10, -18, 4.5, 20, '#38bdf8');
  // Tall Bell / Clock Tower on the plaza
  addBox(solid, 4.2, 17.5, 4.2, -11, 12.7, 21, '#fef3c7');
  addBox(glow, 2.6, 2.6, 4.4, -11, 18.2, 21, '#fef9c3');
  addBox(glow, 4.4, 2.6, 2.6, -11, 18.2, 21, '#fef9c3');
  addCone(solid, 3.6, 4.4, 4, -11, 23.6, 21, '#dc2626');
  // Colorful village houses & villas
  const houses: Array<[number, number, number, number, number, string, string, number]> = [
    [-26, 24, 5.2, 5.2, 4.6, '#fef3c7', '#ea580c', 0.2],
    [-20, 30, 4.8, 4.4, 4.2, '#fed7aa', '#dc2626', -0.1],
    [-12, 31, 5.6, 6.0, 4.8, '#e0f2fe', '#0284c7', 0.15],
    [-3, 29, 4.6, 4.8, 4.2, '#fef9c3', '#c2410c', -0.2],
    [-30, 14, 5.4, 5.6, 4.8, '#fecdd3', '#be123c', 0.4],
    [-33, 22, 4.8, 4.5, 4.4, '#f8fafc', '#2563eb', 0.3],
    [-24, 10, 5.0, 4.8, 4.6, '#fde68a', '#b91c1c', 0.05],
    [-8, 12, 4.8, 5.0, 4.2, '#f8fafc', '#ea580c', -0.15],
    [-36, 6, 5.2, 5.2, 4.6, '#ffedd5', '#dc2626', 0.25],
    [-40, 16, 4.6, 4.2, 4.4, '#e0f2fe', '#0369a1', -0.1],
    [4, 24, 5.2, 5.8, 4.4, '#fef3c7', '#b45309', 0.12],
    [10, 30, 4.8, 4.6, 4.6, '#fce7f3', '#e11d48', -0.25],
    [-18, 39, 5.0, 4.6, 4.4, '#f8fafc', '#dc2626', 0.0],
    [-6, 40, 5.4, 5.4, 4.2, '#fde68a', '#1d4ed8', 0.3],
    [-28, 35, 4.6, 4.4, 4.2, '#fed7aa', '#ea580c', -0.35],
    [4, 38, 4.6, 4.2, 4.2, '#e0f2fe', '#dc2626', 0.2],
    [-44, -2, 5.0, 4.8, 4.6, '#fef3c7', '#c2410c', 0.1],
    [-38, -10, 4.8, 5.2, 4.4, '#f8fafc', '#2563eb', -0.2],
  ];
  for (const [hx, hz, w, h, d, wall, roof, ry] of houses) {
    addHouse(hx, 4.0, hz, w, h, d, wall, roof, ry);
  }

  // 3. HILLTOP CASTLE / FORTRESS (North-West cliff)
  const cx = -28;
  const cz = -28;
  const cy = 4.0;
  addCyl(solid, 14, 16, 4.2, 12, cx, cy + 2.1, cz, '#78716c');
  const kBase = cy + 4.2;
  addBox(solid, 15, 7.2, 15, cx, kBase + 3.6, cz, '#d6d3d1');
  // Central tall keep + roof
  addBox(solid, 6.8, 13.5, 6.8, cx, kBase + 6.75, cz, '#e7e5e4');
  addCone(solid, 5.6, 5.5, 4, cx, kBase + 16.0, cz, '#1d4ed8');
  // 4 corner castle turrets + red flags
  for (const [ox, oz] of [[-7.2, -7.2], [7.2, -7.2], [-7.2, 7.2], [7.2, 7.2]] as const) {
    addCyl(solid, 2.3, 2.6, 10.5, 8, cx + ox, kBase + 5.25, cz + oz, '#a8a29e');
    addCone(solid, 2.8, 3.8, 8, cx + ox, kBase + 12.2, cz + oz, '#dc2626');
    addCyl(solid, 0.14, 0.14, 3.2, 5, cx + ox, kBase + 15.2, cz + oz, '#334155');
    addBox(glow, 1.8, 0.9, 0.15, cx + ox + 0.9, kBase + 16.2, cz + oz, '#facc15');
  }

  // 4. BEACHFRONT RESORT HOTEL & HARBOR MARINA (South-East bay)
  addBox(solid, 14, 10.5, 7.5, 24, 9.25, 28, '#f8fafc', -0.4);
  addBox(solid, 14.4, 0.9, 7.9, 24, 14.7, 28, '#0284c7', -0.4);
  addBox(glow, 11.8, 1.3, 7.7, 24, 7.4, 28, '#fef08a', -0.4);
  addBox(glow, 11.8, 1.3, 7.7, 24, 10.8, 28, '#fef08a', -0.4);
  // Rooftop pool + colorful beach umbrellas
  addBox(glow, 6.2, 0.4, 3.4, 24, 15.35, 28, '#38bdf8', -0.4);
  for (const [ux, uz, uc] of [[34, 34, '#f43f5e'], [38, 30, '#facc15'], [30, 39, '#10b981'], [42, 26, '#38bdf8']] as const) {
    addCyl(solid, 0.16, 0.16, 2.6, 5, ux, 3.1, uz, '#78350f');
    addCone(solid, 1.9, 0.9, 8, ux, 4.4, uz, uc);
  }
  // Wooden piers/docks + harbor warehouses + 5 sailboats
  addBox(solid, 3.2, 0.8, 18, 42, 1.8, 44, '#92400e', 0.35);
  addBox(solid, 3.2, 0.8, 16, 50, 1.8, 36, '#92400e', 0.35);
  addHouse(38, 4.0, 22, 6.5, 4.2, 5.5, '#cbd5e1', '#0369a1', 0.35);
  addSailboat(48, 52, '#ef4444', 0.5);
  addSailboat(58, 44, '#facc15', -0.4);
  addSailboat(38, 58, '#f8fafc', 0.9);
  addSailboat(64, 26, '#3b82f6', 0.2);
  addSailboat(-56, 36, '#10b981', -0.6);

  // 5. ISLAND AIRFIELD (East plateau: runway, hangar, ATC control tower)
  addBox(solid, 8.5, 0.25, 44, 36, 4.1, -6, '#334155', 0.08);
  for (let rz = -22; rz <= 10; rz += 6.4) {
    addBox(glow, 0.65, 0.29, 3.0, 36 + rz * 0.08, 4.12, rz, '#f8fafc', 0.08);
  }
  // Red & white aircraft hangar
  addBox(solid, 10.5, 6.2, 12.0, 48, 7.1, -14, '#e2e8f0', 0.08);
  addBox(solid, 10.8, 1.2, 12.2, 48, 10.4, -14, '#dc2626', 0.08);
  // Air-traffic control tower with glowing cab
  addBox(solid, 3.6, 13.5, 3.6, 47, 10.75, 2, '#f1f5f9');
  addCyl(glow, 2.8, 2.3, 2.8, 8, 47, 18.6, 2, '#7dd3fc');
  addCyl(solid, 3.2, 3.2, 0.7, 8, 47, 20.2, 2, '#dc2626');

  // 6. NORTH COASTAL WINDMILLS, LIGHTHOUSE & FLY-THROUGH STONE ARCH
  addWindmill(16, 4.0, -32, 0.4);
  addWindmill(2, 4.0, -40, -0.5);

  // Giant fly-through stone arch over the NE coast
  addBox(solid, 3.8, 16, 4.2, 18, 8, 16, '#78716c');
  addBox(solid, 3.8, 16, 4.2, 32, 8, 16, '#78716c');
  addBox(solid, 18.0, 3.4, 4.6, 25, 16.2, 16, '#a8a29e');

  // Striped coastal lighthouse on the SW cliff
  addCyl(solid, 2.3, 3.4, 4.5, 10, -48, 4.8, 24, '#f8fafc');
  addCyl(solid, 2.0, 2.3, 4.2, 10, -48, 9.1, 24, '#ef4444');
  addCyl(solid, 1.7, 2.0, 4.2, 10, -48, 13.3, 24, '#f8fafc');
  addCyl(glow, 1.6, 1.6, 2.3, 10, -48, 16.5, 24, '#fef08a');
  addCone(solid, 2.2, 3.0, 10, -48, 19.1, 24, '#b91c1c');

  // Offshore rock islets + arched bridge connecting East islet
  const islets: Array<[number, number, number]> = [[-64, -30, 11], [62, -36, 12], [10, -68, 10], [-48, 56, 12]];
  for (const [ix, iz, ir] of islets) {
    addCyl(solid, ir * 0.85, ir, 2.0, 10, ix, 0.6, iz, '#fde68a');
    addCone(solid, ir * 0.7, ir * 0.9, 8, ix, 5.2, iz, '#15803d');
  }
  addBox(solid, 3.8, 1.1, 24, 56, 5.2, -24, '#cbd5e1', 0.45);
  addBox(solid, 1.4, 6.2, 1.4, 52, 2.6, -18, '#78716c');
  addBox(solid, 1.4, 6.2, 1.4, 60, 2.6, -30, '#78716c');

  // 7. 42+ PALM & CYPRESS TREES framing villages, hills & shoreline
  const trees: Array<[number, number, number, boolean]> = [
    [12, 8, 1.1, false], [16, -6, 1.2, false], [8, -16, 1.0, true], [-18, -12, 1.2, true],
    [-22, 4, 1.0, false], [-14, 24, 1.1, true], [4, 20, 1.1, false], [20, 4, 1.0, false],
    [18, -20, 1.3, true], [-14, -26, 1.1, true], [-36, -18, 1.2, true], [-46, -18, 1.1, false],
    [-50, -8, 1.0, false], [-52, 8, 1.2, false], [-44, 34, 1.1, false], [-32, 44, 1.2, false],
    [-14, 48, 1.1, false], [2, 46, 1.0, false], [18, 44, 1.2, false], [32, 12, 1.1, false],
    [26, -10, 1.0, true], [28, -24, 1.2, true], [12, -30, 1.1, true], [4, -26, 1.0, true],
    [-6, -36, 1.2, false], [-18, -42, 1.1, true], [-28, -46, 1.2, false], [14, -46, 1.1, false],
    [28, -44, 1.2, false], [42, -36, 1.1, false], [52, -26, 1.0, false], [54, -4, 1.1, false],
    [52, 14, 1.2, false], [44, 16, 1.0, false], [14, 24, 1.1, true], [-4, 18, 1.0, true],
    [-24, 18, 1.0, true], [-34, 28, 1.1, true], [-2, 34, 1.0, true], [22, 36, 1.1, false],
    [-38, 18, 1.0, true], [6, 2, 1.0, true],
  ];
  for (const [tx, tz, sc, cypress] of trees) {
    addTree(tx, 4.0, tz, sc, cypress);
  }

  // 8. 4 FESTIVE HOT-AIR BALLOONS + SKY BLIMP / DIRIGIBLE
  const balloons: Array<[number, number, number, string]> = [
    [-46, 36, -18, '#f43f5e'],
    [48, 34, 12, '#facc15'],
    [22, 37, -44, '#a855f7'],
    [-12, 35, 44, '#10b981'],
  ];
  for (const [bx, by, bz, col] of balloons) {
    addSphere(glow, 4.4, 0.92, 1.15, 0.92, bx, by, bz, col);
    addBox(solid, 1.8, 1.4, 1.8, bx, by - 6.1, bz, '#92400e');
  }
  // Sky blimp cruising high above the harbor
  addSphere(glow, 4.8, 2.4, 0.9, 0.9, 26, 40, 14, '#f8fafc');
  addBox(solid, 5.8, 0.75, 9.6, 26, 40, 14, '#ef4444');
  addBox(solid, 3.8, 1.6, 2.0, 26, 34.6, 14, '#334155');

  // Bright sun disc in sky
  addSphere(glow, 11, 1, 1, 1, -90, 78, -110, '#fef08a');

  // Fluffy high-altitude clouds
  const cloudSpots: Array<[number, number, number, number]> = [
    [-42, 44, -32, 1.3], [32, 48, -26, 1.5], [48, 40, 28, 1.2], [-34, 46, 36, 1.4],
    [0, 52, 46, 1.3], [-58, 38, 6, 1.1], [62, 42, -10, 1.25], [8, 46, -58, 1.4],
  ];
  for (const [cx2, cy2, cz2, sc] of cloudSpots) {
    addSphere(clouds, 4.2 * sc, 1.5, 0.62, 1.1, cx2, cy2, cz2, '#f8fafc');
    addSphere(clouds, 3.2 * sc, 1.2, 0.6, 1.0, cx2 - 4.0 * sc, cy2 - 0.5, cz2 + 0.8, '#ffffff');
    addSphere(clouds, 3.0 * sc, 1.2, 0.58, 1.0, cx2 + 4.2 * sc, cy2 - 0.4, cz2 - 0.6, '#f1f5f9');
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
