import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface SumoEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  plateMesh: THREE.Mesh;
  dangerRingMesh: THREE.Mesh;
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

/**
 * Festive Grand Sumo Dojo Pond & Floating Smash Plate Environment (4 draw calls total).
 * Features shimmering koi pond & lily pads, traditional tiered spectator pavilion,
 * cherry blossom trees, glowing paper lanterns, overhead tsuriyane shrine pillars,
 * and a dynamically tilting lacquer Smash Plate with concentric ring markings!
 */
export function buildSumoEnvironment(): SumoEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // Shimmering turquoise koi moat & wooden dojo deck border
  addCyl(solid, 42, 42, 0.3, 28, 0, -2.55, 0, '#0369a1');
  addCyl(glow, 11.5, 11.5, 0.08, 28, 0, -2.35, 0, '#0ea5e9');

  // Floating lily pads & koi accents in the pond
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.25;
    const r = 8.4 + (i % 3) * 1.1;
    addCyl(solid, 0.65, 0.65, 0.08, 10, Math.cos(a) * r, -2.28, Math.sin(a) * r, '#16a34a');
    if (i % 3 === 0) {
      addCyl(glow, 0.22, 0.16, 0.18, 7, Math.cos(a) * r, -2.18, Math.sin(a) * r, '#fb7185');
    }
  }

  // Central stone pedestal submerged beneath the floating Smash Plate
  addCyl(solid, 1.35, 2.1, 2.4, 14, 0, -1.65, 0, '#44403c');

  // Surrounding circular wooden Dojo promenade & tiered spectator stands
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ry = -a;
    const rDeck = 13.8;
    addBox(solid, 5.8, 1.6, 4.6, Math.cos(a) * rDeck, -1.6, Math.sin(a) * rDeck, '#92400e', ry);
    // Raised spectator risers (leave slight opening in front camera direction +Z)
    if (Math.sin(a) < 0.72) {
      addBox(solid, 6.2, 1.2, 3.0, Math.cos(a) * 16.4, -0.3, Math.sin(a) * 16.4, '#78350f', ry);
      addBox(solid, 6.6, 1.6, 2.8, Math.cos(a) * 18.8, 0.8, Math.sin(a) * 18.8, '#57534e', ry);
      // Cheering crowd silhouettes in festive festival colors
      const colors = ['#f43f5e', '#facc15', '#38bdf8', '#34d399', '#fb923c', '#a78bfa'];
      for (let k = -1; k <= 1; k++) {
        const ang = a + k * 0.08;
        addCyl(solid, 0.42, 0.45, 1.2, 7, Math.cos(ang) * 16.2, 0.9, Math.sin(ang) * 16.2, colors[(i + k + 6) % 6]!);
      }
    }
  }

  // 4 Vermilion Dojo Shrine Corner Pillars with hanging paper lanterns & colored tassels
  const tasselColors = ['#16a34a', '#ef4444', '#f8fafc', '#1e293b'];
  const corners: Array<[number, number]> = [
    [-9.2, -9.2],
    [9.2, -9.2],
    [9.2, 9.2],
    [-9.2, 9.2],
  ];
  corners.forEach(([cx, cz], idx) => {
    addCyl(solid, 0.55, 0.65, 12.5, 10, cx, 3.8, cz, '#b91c1c');
    addBox(solid, 1.5, 0.6, 1.5, cx, -2.0, cz, '#44403c');
    // Traditional colored sumo tassel hanging from beam
    addCyl(glow, 0.32, 0.45, 1.6, 8, cx * 0.82, 8.2, cz * 0.82, tasselColors[idx]!);
    // Warm glowing paper lantern halfway up each corner pillar
    addCyl(glow, 0.52, 0.52, 1.05, 10, cx * 0.92, 4.5, cz * 0.92, '#fef08a');
  });

  // Back shrine torii & festive lantern arch behind the arena (-Z)
  addBox(solid, 19.5, 0.75, 0.85, 0, 9.5, -9.2, '#b91c1c');
  addBox(solid, 21.0, 0.55, 1.15, 0, 10.3, -9.2, '#1e293b');
  for (let lx = -7; lx <= 7; lx += 2.33) {
    addCyl(glow, 0.42, 0.42, 0.75, 8, lx, 8.4, -9.2, '#fde047');
  }

  // Cherry Blossom Trees framing the dojo pavilion
  for (const [tx, tz] of [[-13.5, -10.5], [13.5, -10.5], [-15.2, 2.5], [15.2, 2.5]] as const) {
    addCyl(solid, 0.38, 0.55, 5.2, 8, tx, 1.4, tz, '#57534e');
    const canopy = new THREE.SphereGeometry(2.6, 10, 8);
    canopy.scale(1.25, 0.75, 1.25);
    canopy.translate(tx, 4.6, tz);
    solid.push(colorize(canopy, '#fda4af'));
    canopy.dispose();
  }

  // Dynamic Floating Smash Plate (unit radius = 1.0, scaled live to snapshot.plateRadius!)
  const plateParts: THREE.BufferGeometry[] = [];
  // Warm golden straw dohyo deck (top at y = 0)
  const deck = new THREE.CylinderGeometry(1.0, 0.94, 0.48, 32);
  deck.translate(0, -0.24, 0);
  plateParts.push(colorize(deck, '#fde68a'));
  deck.dispose();
  // Dark lacquered underside bowl
  const under = new THREE.CylinderGeometry(0.92, 0.55, 0.45, 24);
  under.translate(0, -0.68, 0);
  plateParts.push(colorize(under, '#7c2d12'));
  under.dispose();
  // Crimson outer sumo tawara ring border
  const rim = new THREE.TorusGeometry(0.96, 0.055, 8, 32);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 0.02, 0);
  plateParts.push(colorize(rim, '#dc2626'));
  rim.dispose();
  // Inner shikiri starting lines & center emblem
  const centerDisc = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 20);
  centerDisc.translate(0, 0.012, 0);
  plateParts.push(colorize(centerDisc, '#f97316'));
  centerDisc.dispose();
  for (const sx of [-0.28, 0.28]) {
    const line = new THREE.BoxGeometry(0.04, 0.02, 0.34);
    line.translate(sx, 0.014, 0);
    plateParts.push(colorize(line, '#f8fafc'));
    line.dispose();
  }

  const plateGeo = mergeGeometries(plateParts, false)!;
  for (const g of plateParts) g.dispose();

  const dangerGeo = new THREE.TorusGeometry(1.02, 0.032, 8, 36);
  dangerGeo.rotateX(Math.PI / 2);

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const plateMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.08,
  });
  const dangerMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.85,
  });

  return {
    staticMesh: new THREE.Mesh(staticGeo, staticMat),
    emissiveMesh: new THREE.Mesh(emissiveGeo, emissiveMat),
    plateMesh: new THREE.Mesh(plateGeo, plateMat),
    dangerRingMesh: new THREE.Mesh(dangerGeo, dangerMat),
    disposables: [
      staticGeo,
      emissiveGeo,
      plateGeo,
      dangerGeo,
      staticMat,
      emissiveMat,
      plateMat,
      dangerMat,
    ],
  };
}
