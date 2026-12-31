import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RAFTING_COURSE_LENGTH, RAFTING_HALF_WIDTH, raftingRiverCenterX } from '@airsports/game-core';

export interface RaftingEnvBuild {
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  waterwheelMesh: THREE.Mesh;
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
 * Alpine River Canyon Environment for River Rafting (4 draw calls total).
 * Features curving turquoise river channel, granite canyon cliffs, pine forest,
 * 3 overhead wooden bridges, riverside timber watermill with animated wheel,
 * spectator bleachers, snow-dusted peaks, and festive finish arch!
 */
export function buildRaftingEnvironment(): RaftingEnvBuild {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const waterGeos: THREE.BufferGeometry[] = [];

  // River ribbon + terraced rocky canyon walls following raftingRiverCenterX(z)
  const stepZ = 8;
  for (let z = -24; z <= RAFTING_COURSE_LENGTH + 48; z += stepZ) {
    const cx0 = raftingRiverCenterX(z);
    const cx1 = raftingRiverCenterX(z + stepZ);
    const midX = (cx0 + cx1) * 0.5;
    const midZ = z + stepZ * 0.5;
    const yaw = Math.atan2(cx1 - cx0, stepZ);

    // Water strip & whitewater shoreline foam
    addBox(waterGeos, RAFTING_HALF_WIDTH * 2 + 2.4, 0.25, stepZ + 0.9, midX, -0.14, midZ, '#0284c7', yaw);
    addBox(glow, 0.55, 0.08, stepZ + 0.5, midX - RAFTING_HALF_WIDTH - 0.15, 0.02, midZ, '#e0f2fe', yaw);
    addBox(glow, 0.55, 0.08, stepZ + 0.5, midX + RAFTING_HALF_WIDTH + 0.15, 0.02, midZ, '#e0f2fe', yaw);

    // Rocky grassy banks + rising canyon cliffs on left & right
    for (const side of [-1, 1] as const) {
      const bankX = midX + side * (RAFTING_HALF_WIDTH + 3.2);
      const cliffX = midX + side * (RAFTING_HALF_WIDTH + 10.5);
      const hVar = 6.5 + Math.sin(z * 0.07 + side) * 2.5;
      addBox(solid, 6.2, 2.2, stepZ + 1.2, bankX, 0.9, midZ, '#4d7c0f', yaw);
      addBox(solid, 9.8, hVar, stepZ + 1.8, cliffX, hVar * 0.5 + 0.6, midZ, side < 0 ? '#78716c' : '#6b7280', yaw);

      // Alpine pine trees along canyon ledges
      if (Math.abs(z) % 16 === 0) {
        const tx = midX + side * (RAFTING_HALF_WIDTH + 3.8 + ((z * 7) % 3));
        const tz = midZ + side * 1.4;
        addCyl(solid, 0.24, 0.34, 2.2, 6, tx, 2.8, tz, '#78350f');
        addCone(solid, 1.55, 3.8, 6, tx, 5.2, tz, '#15803d');
        addCone(solid, 1.15, 3.0, 6, tx, 7.1, tz, '#166534');
      }
    }
  }

  // 3 Scenic Wooden Footbridges arching over the canyon river
  for (const bz of [78, 188, 286]) {
    const cx = raftingRiverCenterX(bz);
    const span = RAFTING_HALF_WIDTH * 2 + 5.5;
    addBox(solid, span, 0.45, 2.8, cx, 4.6, bz, '#92400e');
    addBox(solid, span, 0.35, 0.25, cx, 5.5, bz - 1.25, '#b45309');
    addBox(solid, span, 0.35, 0.25, cx, 5.5, bz + 1.25, '#b45309');
    // Bridge support timber trestles
    for (const sx of [-RAFTING_HALF_WIDTH - 1.6, RAFTING_HALF_WIDTH + 1.6]) {
      addBox(solid, 0.65, 5.2, 2.4, cx + sx, 2.4, bz, '#78350f');
    }
    // Colorful festival pennants hanging under the bridge
    const flagColors = ['#f43f5e', '#facc15', '#38bdf8', '#34d399'];
    for (let f = -4; f <= 4; f++) {
      addBox(glow, 0.75, 0.55, 0.12, cx + f * 1.35, 4.05, bz - 1.35, flagColors[Math.abs(f) % 4]!);
    }
  }

  // Charming Alpine Timber Watermill on right bank at z = 132
  const millZ = 132;
  const millX = raftingRiverCenterX(millZ) + RAFTING_HALF_WIDTH + 4.4;
  addBox(solid, 5.6, 5.2, 6.4, millX, 3.6, millZ, '#d6d3d1'); // stone base
  addBox(solid, 5.9, 3.2, 6.7, millX, 7.2, millZ, '#fef3c7'); // timber upper floor
  addCone(solid, 4.9, 3.4, 4, millX, 10.4, millZ, '#b91c1c'); // pitched red roof
  addBox(glow, 1.3, 1.2, 0.2, millX - 2.95, 7.2, millZ - 1.4, '#fef08a');
  addBox(glow, 1.3, 1.2, 0.2, millX - 2.95, 7.2, millZ + 1.4, '#fef08a');

  // Riverside cheering spectator bleachers near Start & Finish
  for (const sz of [14, 344]) {
    const cx = raftingRiverCenterX(sz);
    for (const side of [-1, 1] as const) {
      const bx = cx + side * (RAFTING_HALF_WIDTH + 3.4);
      addBox(solid, 2.8, 0.7, 10.0, bx, 2.2, sz, '#b45309');
      addBox(solid, 2.2, 1.4, 10.0, bx + side * 1.1, 2.9, sz, '#92400e');
      // Colorful seated spectator dots
      const spColors = ['#fb7185', '#38bdf8', '#facc15', '#34d399', '#a78bfa'];
      for (let k = -3; k <= 3; k++) {
        addCyl(solid, 0.34, 0.34, 0.85, 7, bx + side * 0.2, 3.1, sz + k * 1.25, spColors[Math.abs(k) % 5]!);
      }
    }
  }

  // Distant snow-capped Alpine peaks framing the finish horizon
  const endCx = raftingRiverCenterX(RAFTING_COURSE_LENGTH);
  const peaks: Array<[number, number, number, number]> = [
    [-26, 425, 22, 42],
    [2, 445, 28, 52],
    [32, 420, 24, 46],
    [-46, 360, 20, 34],
    [48, 355, 20, 36],
  ];
  for (const [px, pz, pr, ph] of peaks) {
    addCone(solid, pr, ph, 7, endCx + px, ph * 0.5 - 2, pz, '#475569');
    addCone(glow, pr * 0.36, ph * 0.34, 7, endCx + px, ph * 0.83 - 2, pz, '#f8fafc');
  }

  // Grand Red & Gold Finish Arch Banner at z = RAFTING_COURSE_LENGTH
  const fx = raftingRiverCenterX(RAFTING_COURSE_LENGTH);
  addCyl(solid, 0.45, 0.55, 8.2, 10, fx - RAFTING_HALF_WIDTH - 0.5, 4.1, RAFTING_COURSE_LENGTH, '#dc2626');
  addCyl(solid, 0.45, 0.55, 8.2, 10, fx + RAFTING_HALF_WIDTH + 0.5, 4.1, RAFTING_COURSE_LENGTH, '#dc2626');
  addBox(glow, RAFTING_HALF_WIDTH * 2 + 2.0, 1.35, 0.65, fx, 7.6, RAFTING_COURSE_LENGTH, '#facc15');
  addBox(solid, RAFTING_HALF_WIDTH * 2 + 2.2, 0.32, 0.72, fx, 8.35, RAFTING_COURSE_LENGTH, '#dc2626');

  // Animated Wooden Waterwheel Mesh (mounted on river-facing wall of the Watermill)
  const wheelParts: THREE.BufferGeometry[] = [];
  const wheelR = 2.4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.95, 0.22, wheelR * 2);
    g.rotateX(a);
    wheelParts.push(colorize(g, i % 2 === 0 ? '#92400e' : '#b45309'));
    g.dispose();
  }
  const rim = new THREE.TorusGeometry(wheelR * 0.88, 0.16, 6, 16);
  rim.rotateY(Math.PI / 2);
  wheelParts.push(colorize(rim, '#78350f'));
  rim.dispose();
  const waterwheelGeo = mergeGeometries(wheelParts, false)!;
  for (const g of wheelParts) g.dispose();

  const staticGeo = mergeGeometries(solid, false)!;
  const emissiveGeo = mergeGeometries(glow, false)!;
  const waterGeo = mergeGeometries(waterGeos, false)!;
  for (const g of solid) g.dispose();
  for (const g of glow) g.dispose();
  for (const g of waterGeos) g.dispose();

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const emissiveMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const waterMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.18,
    metalness: 0.15,
  });

  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  const waterwheelMesh = new THREE.Mesh(waterwheelGeo, staticMat);
  waterwheelMesh.position.set(millX - 3.35, 2.35, millZ);

  return {
    staticMesh,
    emissiveMesh,
    waterMesh,
    waterwheelMesh,
    disposables: [staticGeo, emissiveGeo, waterGeo, waterwheelGeo, staticMat, emissiveMat, waterMat],
  };
}
