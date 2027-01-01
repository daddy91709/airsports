import * as THREE from 'three';
import { mergeParts } from './geometryKit.js';

/**
 * Surface detail for the venues, paid once when the scene is built: shading is baked in the vertex
 * colours, and a single small tiling texture breaks up the flat areas. At render time it costs one
 * texture read per pixel, with no extra draw calls, lights or passes.
 */

const TILE = 128;
/** Metres covered by one repeat of the texture. */
const GRAIN_METRES = 3.4;
const WATER_METRES = 5.5;

type Paint = (u: number, v: number) => number;

/** Repeatable 0..1 noise, so a venue looks the same every time. */
function noise(i: number): number {
  const s = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth noise whose left/right and top/bottom edges match. */
function tilingNoise(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const at = (cx: number, cy: number): number =>
    noise((cx % cells) + (cy % cells) * cells + seed * 1000);
  const fx = THREE.MathUtils.smoothstep(x - x0, 0, 1);
  const fy = THREE.MathUtils.smoothstep(y - y0, 0, 1);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(at(x0, y0), at(x0 + 1, y0), fx),
    THREE.MathUtils.lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx),
    fy,
  );
}

const paintGrain: Paint = (u, v) =>
  0.8 +
  0.1 * tilingNoise(u, v, 4, 1) +
  0.06 * tilingNoise(u, v, 13, 2) +
  0.04 * tilingNoise(u, v, 64, 3);

const paintRipples: Paint = (u, v) => {
  const bend = tilingNoise(u, v, 4, 4) * 1.6;
  const crest = Math.sin((v * 5 + bend) * Math.PI * 2) * 0.5 + 0.5;
  return 0.74 + 0.22 * crest ** 6 * tilingNoise(u, v, 7, 5) + 0.05 * tilingNoise(u, v, 24, 6);
};

const painted = new Map<Paint, HTMLCanvasElement>();

/** The canvas is painted once; each scene gets its own texture, disposed with the scene. */
function tilingTexture(paint: Paint): THREE.CanvasTexture {
  let canvas = painted.get(paint);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(TILE, TILE);
    for (let i = 0; i < TILE * TILE; i++) {
      const value = paint((i % TILE) / TILE, Math.floor(i / TILE) / TILE);
      image.data.fill(Math.round(value * 255), i * 4, i * 4 + 3);
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    painted.set(paint, canvas);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Projects the texture along the main direction of every vertex normal. */
function addPlanarUv(geometry: THREE.BufferGeometry, metres: number): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const isTop = ny >= nx && ny >= nz;
    const isSide = !isTop && nx >= nz;
    uv[i * 2] = (isSide ? position.getZ(i) : position.getX(i)) / metres;
    uv[i * 2 + 1] = (isTop ? position.getZ(i) : position.getY(i)) / metres;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const SCENERY_BASE_SHADE = 0.66;
const CHARACTER_BASE_SHADE = 0.74;
/** Slabs thinner than this (floors, painted lines) stay evenly lit. */
const FLAT_HEIGHT = 0.12;

/** Darkens the colours towards the base, where little light would reach. */
function bakeGroundShade(geometry: THREE.BufferGeometry, atBase: number, tint = 1): void {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const height = max.y - min.y;
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  for (let i = 0; i < color.count; i++) {
    const rise = height < FLAT_HEIGHT ? 1 : (position.getY(i) - min.y) / height;
    const shade = tint * THREE.MathUtils.lerp(atBase, 1, Math.min(1, rise * 1.25));
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
  }
}

export function shadeCharacterBody(geometry: THREE.BufferGeometry): void {
  bakeGroundShade(geometry, CHARACTER_BASE_SHADE);
}

/** `mergeParts` for solid scenery: every part gets base shading and a slightly different tone. */
export function mergeScenery(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  parts.forEach((part, i) => bakeGroundShade(part, SCENERY_BASE_SHADE, 0.95 + noise(i) * 0.1));
  const merged = mergeParts(parts);
  addPlanarUv(merged, GRAIN_METRES);
  return merged;
}

/** Material for `mergeScenery` geometry. */
export function createSceneryMaterial(
  look: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: tilingTexture(paintGrain),
    ...look,
  });
  // The texture darkens on average: this keeps the venue as bright as its palette
  material.color.setScalar(1.25);
  return material;
}

/** Turns `mesh` into water with drifting ripples. */
export function addRipples(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>): void {
  addPlanarUv(mesh.geometry, WATER_METRES);
  const ripples = tilingTexture(paintRipples);
  mesh.material.map = ripples;
  mesh.material.color.multiplyScalar(1.5);
  mesh.onBeforeRender = () => {
    const t = performance.now() / 1000;
    ripples.offset.set((t * 0.018) % 1, (t * 0.05) % 1);
  };
}

/**
 * Sky that fades from the zenith to the fog colour at the horizon. It is drawn after the solid
 * scenery, so only the pixels left empty are shaded, and it stays centred on the camera.
 */
export function addSky(scene: THREE.Scene, zenith: string): void {
  const top = new THREE.Color(zenith);
  const horizon = scene.fog?.color ?? top;
  const dome = new THREE.SphereGeometry(1, 16, 12);
  const position = dome.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    c.lerpColors(horizon, top, THREE.MathUtils.smoothstep(position.getY(i), 0, 0.4));
    c.toArray(colors, i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(
    dome,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = 1;
  sky.onBeforeRender = (_renderer, _scene, camera) => {
    const radius = (camera as THREE.PerspectiveCamera).far * 0.9;
    sky.matrixWorld.makeScale(radius, radius, radius).copyPosition(camera.matrixWorld);
  };
  scene.add(sky);
}
