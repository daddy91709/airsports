import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { JETSKI_COURSE_LENGTH, JETSKI_HALF_WIDTH } from '@airsports/game-core';

export interface JetSkiEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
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
): void {
  const g = new THREE.BoxGeometry(w, h, d);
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

/**
 * Sunny Tropical Bay Environment for Jet Ski Wave Runner (3 draw calls total).
 * Features rolling vertex-animated turquoise ocean, sandy palm-fringed islands,
 * red-and-white coastal lighthouse, wooden marina piers with umbrellas & sailboats,
 * distant tropical volcano peaks, fluffy clouds, and an inflatable Finish Arch!
 */
export function buildJetSkiEnvironment(): JetSkiEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const addPalm = (px: number, py: number, pz: number, sc = 1.0) => {
    addCyl(solid, 0.24 * sc, 0.42 * sc, 5.2 * sc, 6, px, py + 2.6 * sc, pz, '#92400e');
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      addBox(
        solid,
        2.6 * sc,
        0.22 * sc,
        0.75 * sc,
        px + Math.cos(a) * 1.15 * sc,
        py + 5.1 * sc,
        pz + Math.sin(a) * 1.15 * sc,
        '#16a34a',
        -a,
      );
    }
  };

  const addSailboat = (bx: number, bz: number, hullHex: string, ry: number) => {
    addBox(solid, 2.0, 0.8, 5.4, bx, 0.25, bz, hullHex, ry);
    addCyl(solid, 0.12, 0.12, 6.2, 6, bx, 3.5, bz, '#78350f');
    addBox(glow, 0.16, 4.8, 2.6, bx + Math.sin(ry) * 0.45, 3.8, bz + Math.cos(ry) * 0.45, '#f8fafc', ry);
  };

  // Flanking sandy tropical islands along the 420m bay channel
  for (let i = 0; i < 9; i++) {
    const z = 18 + i * 50;
    const side = i % 2 === 0 ? -1 : 1;
    const ix = side * (JETSKI_HALF_WIDTH + 15 + (i % 3) * 4);
    const rSand = 9.5 + (i % 3) * 2.5;
    addCyl(solid, rSand, rSand + 2.8, 1.4, 14, ix, 0.35, z, '#fde68a');
    addCyl(solid, rSand * 0.72, rSand * 0.85, 1.8, 12, ix, 1.5, z, '#22c55e');
    addPalm(ix - 2.2, 2.2, z - 1.5, 1.1);
    addPalm(ix + 2.5, 2.2, z + 2.0, 0.95);
    // Cute tiki hut or beach umbrellas on alternating islands
    if (i % 2 === 0) {
      addCyl(solid, 1.8, 1.8, 2.1, 8, ix, 3.2, z, '#fef3c7');
      addCone(solid, 2.6, 1.6, 8, ix, 5.0, z, '#d97706');
    } else {
      addCyl(solid, 0.14, 0.14, 2.4, 5, ix - 3, 2.2, z + 2, '#78350f');
      addCone(glow, 1.7, 0.75, 8, ix - 3, 3.5, z + 2, '#f43f5e');
    }
  }

  // Iconic Red & White Coastal Lighthouse on the right headland (z = 225)
  const lhX = JETSKI_HALF_WIDTH + 17;
  const lhZ = 225;
  addCyl(solid, 5.8, 7.6, 3.6, 12, lhX, 1.5, lhZ, '#78716c');
  addCyl(solid, 1.8, 2.4, 4.5, 12, lhX, 5.5, lhZ, '#f8fafc');
  addCyl(solid, 1.5, 1.8, 4.2, 12, lhX, 9.8, lhZ, '#dc2626');
  addCyl(solid, 1.25, 1.5, 3.8, 12, lhX, 13.8, lhZ, '#f8fafc');
  addCyl(glow, 1.25, 1.25, 1.7, 12, lhX, 16.5, lhZ, '#fef08a');
  addCone(solid, 1.7, 2.2, 12, lhX, 18.4, lhZ, '#dc2626');

  // Floating spectator boardwalk piers near Start & Mid-Bay + moored sailboats
  for (const [px, pz] of [[-JETSKI_HALF_WIDTH - 5.5, 8], [JETSKI_HALF_WIDTH + 5.5, 8], [-JETSKI_HALF_WIDTH - 6, 175]] as const) {
    addBox(solid, 4.2, 0.6, 18.0, px, 0.55, pz, '#b45309');
    addCyl(solid, 0.14, 0.14, 2.6, 5, px, 1.9, pz - 4, '#78350f');
    addCone(glow, 1.7, 0.7, 8, px, 3.2, pz - 4, '#38bdf8');
    addCyl(solid, 0.14, 0.14, 2.6, 5, px, 1.9, pz + 4, '#78350f');
    addCone(glow, 1.7, 0.7, 8, px, 3.2, pz + 4, '#facc15');
  }

  addSailboat(-JETSKI_HALF_WIDTH - 10, 88, '#ef4444', 0.3);
  addSailboat(JETSKI_HALF_WIDTH + 11, 145, '#facc15', -0.4);
  addSailboat(-JETSKI_HALF_WIDTH - 12, 295, '#38bdf8', 0.5);
  addSailboat(JETSKI_HALF_WIDTH + 10, 355, '#f8fafc', -0.2);

  // Tropical horizon islands & bright sun disc + fluffy clouds
  addCone(solid, 32, 34, 8, -32, 15, JETSKI_COURSE_LENGTH + 95, '#15803d');
  addCone(solid, 38, 44, 8, 18, 20, JETSKI_COURSE_LENGTH + 115, '#166534');
  addCone(solid, 26, 28, 7, 56, 12, JETSKI_COURSE_LENGTH + 85, '#15803d');
  addCyl(glow, 10, 10, 0.5, 16, 48, 56, JETSKI_COURSE_LENGTH + 130, '#fef08a');
  for (let c = 0; c < 8; c++) {
    const cx = -65 + c * 22;
    const cz = 90 + (c % 4) * 95;
    const cy = 28 + (c % 3) * 6;
    const g = new THREE.SphereGeometry(5.5, 8, 6);
    g.scale(2.1, 0.65, 1.1);
    g.translate(cx, cy, cz);
    glow.push(colorize(g, '#ffffff'));
    g.dispose();
  }

  // Inflatable Tropical Finish Arch Gantry at z = JETSKI_COURSE_LENGTH
  addCyl(solid, 0.75, 0.95, 9.2, 10, -JETSKI_HALF_WIDTH - 0.4, 4.6, JETSKI_COURSE_LENGTH, '#0284c7');
  addCyl(solid, 0.75, 0.95, 9.2, 10, JETSKI_HALF_WIDTH + 0.4, 4.6, JETSKI_COURSE_LENGTH, '#0284c7');
  addBox(glow, JETSKI_HALF_WIDTH * 2 + 2.4, 1.6, 0.9, 0, 8.6, JETSKI_COURSE_LENGTH, '#facc15');
  addBox(solid, JETSKI_HALF_WIDTH * 2 + 2.6, 0.45, 1.0, 0, 9.5, JETSKI_COURSE_LENGTH, '#f43f5e');

  // Vertex-animated Ocean Surface Plane covering the entire bay
  const waterGeo = new THREE.PlaneGeometry(180, JETSKI_COURSE_LENGTH + 200, 26, 72);
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(0, 0, JETSKI_COURSE_LENGTH * 0.5 + 35);

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#0284c7',
    emissive: '#075985',
    emissiveIntensity: 0.25,
    roughness: 0.16,
    metalness: 0.22,
    flatShading: true,
  });

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    waterMesh: new THREE.Mesh(waterGeo, waterMat),
    disposables: [staticGeo, emissiveGeo, waterGeo, staticMat, emissiveMat, waterMat],
  };
}
