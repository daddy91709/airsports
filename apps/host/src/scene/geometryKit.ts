import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Building blocks for vertex-coloured scenery that is merged into a single draw call.
 *
 * - `colored` / `box` / `cyl` / `sphere` RETURN a part, support rotation and recompute flat normals.
 * - `colorize` / `addBox` / `addCyl` / `addCone` / `addSphere` PUSH a part and keep smooth normals.
 *
 * The two families shade differently, so do not swap one for the other in an existing scene.
 */

export function setVertexColor(geo: THREE.BufferGeometry, hex: string): void {
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** Merges the parts into one geometry and disposes them. */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge geometry parts');
  return merged;
}

/** Flat-shaded, coloured and placed copy of `raw`, which is disposed. */
export function colored(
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
  g.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1),
    ),
  );
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  setVertexColor(g, hex);
  return g;
}

export function box(
  w: number,
  h: number,
  d: number,
  hex: string,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return colored(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz);
}

export function cyl(
  rt: number,
  rb: number,
  h: number,
  segs: number,
  hex: string,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(rt, rb, h, segs), hex, x, y, z, rx, ry, rz);
}

export function sphere(
  r: number,
  hex: string,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  const raw = new THREE.SphereGeometry(r, 12, 8);
  raw.scale(sx, sy, sz);
  return colored(raw, hex, x, y, z);
}

/** Coloured copy of `geo` that keeps its normals; the caller still owns `geo`. */
export function colorize(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  setVertexColor(g, hex);
  g.deleteAttribute('uv');
  return g;
}

function push(list: THREE.BufferGeometry[], raw: THREE.BufferGeometry, hex: string): void {
  list.push(colorize(raw, hex));
  raw.dispose();
}

export function addBox(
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
  rz = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  push(list, g, hex);
}

export function addCyl(
  list: THREE.BufferGeometry[],
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rx = 0,
  ry = 0,
): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  push(list, g, hex);
}

export function addCone(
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
  push(list, g, hex);
}

export function addSphere(
  list: THREE.BufferGeometry[],
  r: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  widthSegs = 8,
  heightSegs = 6,
): void {
  const g = new THREE.SphereGeometry(r, widthSegs, heightSegs);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  push(list, g, hex);
}
