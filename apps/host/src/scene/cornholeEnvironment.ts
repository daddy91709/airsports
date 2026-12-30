import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CornholeEnvBuild {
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
  x: number,
  y: number,
  z: number,
  hex: string,
): void {
  const g = new THREE.SphereGeometry(r, 8, 6);
  g.translate(x, y, z);
  list.push(colorize(g, hex));
  g.dispose();
}

/**
 * Warm Twilight Backyard Park Cornhole Venue (2 draw calls total).
 * Features lush mowed lawn stripes, cedar privacy fence, string-light poles & glowing bulbs,
 * picnic tables, shade trees, patio stones, and cheerful summer-party atmosphere.
 */
export function buildCornholeEnvironment(): CornholeEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // Lush mowed lawn with alternating darker/lighter stripes
  addBox(solid, 44, 0.4, 48, 0, -0.2, -8, '#166534');
  for (let i = -8; i <= 8; i++) {
    if (i % 2 === 0) {
      addBox(solid, 40, 0.02, 1.4, 0, 0.01, -18 + i * 2.2, '#15803d');
    }
  }

  // Thrower's wooden deck / pitcher's box
  addBox(solid, 3.6, 0.06, 2.2, 0, 0.03, 0.25, '#92400e');
  addBox(solid, 3.8, 0.04, 0.14, 0, 0.05, -0.85, '#fef3c7'); // foul line!

  // Cedar backyard privacy fence wrapping left, right & back
  for (let x = -11; x <= 11; x += 2.2) {
    addBox(solid, 2.1, 1.85, 0.12, x, 0.92, -13.5, x % 4.4 === 0 ? '#92400e' : '#78350f');
    addBox(solid, 0.16, 2.05, 0.16, x - 1.05, 1.02, -13.48, '#451a03');
  }
  for (let z = -12; z <= 6; z += 2.2) {
    addBox(solid, 0.12, 1.75, 2.1, -11.2, 0.88, z, '#92400e');
    addBox(solid, 0.12, 1.75, 2.1, 11.2, 0.88, z, '#92400e');
  }

  // String-light poles + glowing warm Edison bulbs crossing above the lawn
  const poleXs = [-4.6, 4.6];
  const poleZs = [-2.2, -6.8, -11.2];
  for (const px of poleXs) {
    for (const pz of poleZs) {
      addCyl(solid, 0.06, 0.08, 3.8, 8, px, 1.9, pz, '#1f2937');
      addSphere(glow, 0.11, px, 3.82, pz, '#fde047');
    }
  }
  for (const pz of poleZs) {
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const bx = -4.6 + t * 9.2;
      const sag = Math.sin(t * Math.PI) * 0.42;
      addSphere(glow, 0.095, bx, 3.72 - sag, pz, i % 2 === 0 ? '#fef08a' : '#fbbf24');
    }
    addBox(solid, 9.2, 0.025, 0.025, 0, 3.55, pz, '#111827');
  }

  // Cozy picnic tables on left & right sidelines
  for (const tx of [-7.0, 7.0]) {
    for (const tz of [-4.2, -9.2]) {
      addBox(solid, 1.6, 0.09, 2.4, tx, 0.78, tz, '#b45309');
      addBox(solid, 0.35, 0.07, 2.4, tx - 1.05, 0.44, tz, '#92400e');
      addBox(solid, 0.35, 0.07, 2.4, tx + 1.05, 0.44, tz, '#92400e');
      addBox(solid, 0.14, 0.76, 0.14, tx - 0.65, 0.38, tz - 0.85, '#451a03');
      addBox(solid, 0.14, 0.76, 0.14, tx + 0.65, 0.38, tz - 0.85, '#451a03');
      addBox(solid, 0.14, 0.76, 0.14, tx - 0.65, 0.38, tz + 0.85, '#451a03');
      addBox(solid, 0.14, 0.76, 0.14, tx + 0.65, 0.38, tz + 0.85, '#451a03');
      // Glowing tabletop lantern
      addCyl(glow, 0.08, 0.09, 0.22, 8, tx, 0.94, tz, '#fde68a');
    }
  }

  // Pine & leafy backyard trees framing the horizon
  const trees: Array<[number, number, number]> = [
    [-9.4, -15.6, 1.25], [-5.2, -16.8, 1.4], [0.2, -17.4, 1.55], [5.8, -16.5, 1.35],
    [9.8, -15.4, 1.2], [-13.0, -7.5, 1.15], [13.2, -7.8, 1.25],
  ];
  for (const [tx, tz, sc] of trees) {
    addCyl(solid, 0.22 * sc, 0.32 * sc, 2.2 * sc, 8, tx, 1.1 * sc, tz, '#78350f');
    addCone(solid, 1.55 * sc, 2.8 * sc, 8, tx, 3.0 * sc, tz, '#15803d');
    addCone(solid, 1.2 * sc, 2.3 * sc, 8, tx, 4.4 * sc, tz, '#16a34a');
  }

  // Distant warm house silhouette behind fence
  addBox(solid, 8.8, 4.2, 5.2, -6.5, 2.1, -20.5, '#fef3c7');
  addBox(solid, 9.4, 0.5, 5.8, -6.5, 4.4, -20.5, '#7c2d12');
  addBox(glow, 1.1, 1.2, 0.1, -8.2, 2.3, -17.85, '#fde047');
  addBox(glow, 1.1, 1.2, 0.1, -4.8, 2.3, -17.85, '#fde047');

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
  });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);

  return {
    staticMesh,
    emissiveMesh,
    disposables: [staticGeo, emissiveGeo, staticMat, emissiveMat],
  };
}
