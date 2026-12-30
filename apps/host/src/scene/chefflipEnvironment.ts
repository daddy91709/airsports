import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ChefFlipEnvBuild {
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
): void {
  const g = new THREE.BoxGeometry(w, h, d);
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
 * Bright TV Cooking-Show Kitchen Studio Environment (2 draw calls total).
 * Features checkered studio floor, stainless counter, 4 gas burner grates & flames,
 * overhead range hood with hanging spotlights, pastel backsplash, and audience risers.
 */
export function buildChefFlipEnvironment(): ChefFlipEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // Studio floor with warm checkered tiles
  addBox(solid, 28, 0.3, 22, 0, -0.15, -2, '#fef3c7');
  for (let x = -6; x <= 6; x++) {
    for (let z = -5; z <= 4; z++) {
      if ((x + z) % 2 === 0) {
        addBox(solid, 1.5, 0.02, 1.5, x * 1.5, 0.01, z * 1.5, '#fde68a');
      }
    }
  }

  // Cheerful pastel studio back wall & warm wood wainscoting
  addBox(solid, 24, 9.0, 0.4, 0, 4.5, -5.2, '#fed7aa');
  addBox(solid, 24, 2.2, 0.46, 0, 1.1, -5.18, '#b45309');
  // TV cooking-show marquee banner frame
  addBox(solid, 8.6, 1.35, 0.25, 0, 5.2, -4.92, '#be123c');
  addBox(glow, 8.1, 0.95, 0.28, 0, 5.2, -4.90, '#fde047');

  // Side decorative kitchen shelving & jars
  for (const sx of [-7.6, 7.6]) {
    addBox(solid, 3.2, 0.14, 0.7, sx, 2.9, -4.75, '#78350f');
    addBox(solid, 3.2, 0.14, 0.7, sx, 4.2, -4.75, '#78350f');
    addCyl(solid, 0.22, 0.22, 0.55, 10, sx - 0.9, 3.25, -4.72, '#ef4444');
    addCyl(solid, 0.22, 0.22, 0.45, 10, sx, 3.20, -4.72, '#22c55e');
    addCyl(solid, 0.22, 0.22, 0.62, 10, sx + 0.9, 3.28, -4.72, '#38bdf8');
    addCyl(solid, 0.26, 0.20, 0.5, 10, sx - 0.5, 4.52, -4.72, '#facc15');
    addCyl(solid, 0.24, 0.24, 0.58, 10, sx + 0.6, 4.56, -4.72, '#f97316');
  }

  // Main long chef island counter (supports up to 4 stations cleanly)
  addBox(solid, 10.6, 1.15, 2.0, 0, 0.575, 0.95, '#e2e8f0'); // front body
  addBox(solid, 10.9, 0.12, 2.25, 0, 1.21, 0.95, '#475569'); // dark slate/steel top
  addBox(solid, 10.7, 0.14, 0.12, 0, 0.12, 1.96, '#94a3b8'); // kickplate

  // 4 Stove burners with glowing blue/orange ring flames
  const burnerXs = [-3.3, -1.1, 1.1, 3.3];
  for (const bx of burnerXs) {
    addCyl(solid, 0.52, 0.56, 0.06, 16, bx, 1.30, 0.95, '#1e293b');
    addCyl(glow, 0.42, 0.42, 0.03, 16, bx, 1.335, 0.95, '#f97316');
    addCyl(solid, 0.28, 0.28, 0.04, 14, bx, 1.345, 0.95, '#334155');
  }

  // Overhead stainless range hood & studio spotlights
  addBox(solid, 10.8, 0.55, 1.85, 0, 5.85, 0.95, '#94a3b8');
  addBox(solid, 3.2, 2.4, 1.0, 0, 7.1, 0.95, '#cbd5e1');
  for (const lx of [-3.6, -1.2, 1.2, 3.6]) {
    addCyl(glow, 0.26, 0.26, 0.06, 12, lx, 5.55, 0.95, '#fef9c3');
  }

  // Curved wood bleachers in the back corners for food audience cheering
  for (const sx of [-7.5, 7.5]) {
    addBox(solid, 3.8, 0.6, 2.0, sx, 0.3, -2.5, '#92400e');
    addBox(solid, 3.8, 1.1, 1.2, sx, 0.55, -3.7, '#78350f');
  }

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.48,
    metalness: 0.16,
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
