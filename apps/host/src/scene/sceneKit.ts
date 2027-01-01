import * as THREE from 'three';
import type { CharacterId } from '@airsports/protocol';
import {
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterAnimParams,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { createContactShadowTexture } from './textures.js';

/** Building blocks shared by every sport scene. Sport-specific looks stay in the scene as parameters. */

export interface RenderTelemetry {
  drawCalls: number;
  triangles: number;
  fps: number;
  cameraMode: 'aiming' | 'follow' | 'impact' | 'reset' | 'celebration';
}

/** Draw-call, triangle and FPS counters. Call `endFrame` right after the last `renderer.render`. */
export class RenderStats {
  private drawCalls = 0;
  private triangles = 0;
  private elapsed = 0;
  private samples = 0;
  private fps = 60;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** `earlier` holds the counters of the passes already rendered this frame (split-screen). */
  public endFrame(dt: number, earlier = { calls: 0, triangles: 0 }): void {
    this.drawCalls = earlier.calls + this.renderer.info.render.calls;
    this.triangles = earlier.triangles + this.renderer.info.render.triangles;
    this.elapsed += dt;
    this.samples++;
    if (this.elapsed >= 0.4) {
      this.fps = Math.round(this.samples / this.elapsed);
      this.elapsed = 0;
      this.samples = 0;
    }
  }

  public telemetry(cameraMode: RenderTelemetry['cameraMode']): RenderTelemetry {
    return { drawCalls: this.drawCalls, triangles: this.triangles, fps: this.fps, cameraMode };
  }
}

export function resizeCamera(camera: THREE.PerspectiveCamera, w: number, h: number): void {
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}

const LIMBS = 8;
const EXTREMITIES = 4;
const EYES = 2;

const mat = new THREE.Matrix4();
const offset = new THREE.Vector3();
const euler = new THREE.Euler();
const quat = new THREE.Quaternion();
const size = new THREE.Vector3();
const footSole = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

export interface PartGeometries {
  limb: THREE.BufferGeometry;
  extremity: THREE.BufferGeometry;
  eye: THREE.BufferGeometry;
}

export function createPartGeometries(
  limbSides = 12,
  sphereWidth = 12,
  sphereHeight = 10,
  eye = createSharedEyeballGeometry(),
): PartGeometries {
  return {
    limb: new THREE.CylinderGeometry(1, 1, 1, limbSides),
    extremity: new THREE.SphereGeometry(1, sphereWidth, sphereHeight),
    eye,
  };
}

/** Keeps the decals off the floor they lie on. */
const SHADOW_GAP = 0.012;
const SHADOW_CAPACITY = 128;

/**
 * Soft shadows on the ground under characters, balls and other props: flat decals, all drawn with
 * one instanced draw call per scene. The higher the object, the smaller its shadow.
 */
export class ContactShadows {
  private readonly mesh: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(plane, material, SHADOW_CAPACITY);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    // Under every other translucent object: water, aim guides, ghost heroes
    this.mesh.renderOrder = -1;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** Books `count` shadows, hidden until they are placed, and returns the slot of the first. */
  public reserve(count: number): number {
    const first = this.mesh.count;
    if (first + count > SHADOW_CAPACITY) throw new Error('Too many contact shadows in one scene');
    this.mesh.count += count;
    for (let slot = first; slot < first + count; slot++) this.hide(slot);
    return first;
  }

  /** Shadow of something `width` x `depth` whose lowest point is at `at.y`. */
  public place(
    slot: number,
    at: { x: number; y: number; z: number },
    floorY: number,
    width: number,
    depth = width,
    yaw = 0,
  ): void {
    const shrink = 1 / (1 + Math.max(0, at.y - floorY) * 0.6);
    quat.setFromAxisAngle(up, yaw);
    offset.set(at.x, floorY + SHADOW_GAP, at.z);
    mat.compose(offset, quat, size.set(width * shrink, 1, depth * shrink));
    this.mesh.setMatrixAt(slot, mat);
  }

  public hide(slot: number): void {
    this.mesh.setMatrixAt(slot, mat.makeScale(0, 0, 0));
  }

  public commit(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const SHADOWS_PER_CHARACTER = 3;

export interface CharacterPartsOptions {
  /** Without it the characters cast no shadow (vehicles, water). */
  shadows?: ContactShadows;
  geometries?: PartGeometries;
  limb?: THREE.MeshStandardMaterialParameters;
  eye?: THREE.MeshStandardMaterialParameters;
}

/** Limbs, hands/feet and eyes of `count` characters, drawn with 3 instanced draw calls. */
export class CharacterParts {
  public readonly limbs: THREE.InstancedMesh;
  public readonly extremities: THREE.InstancedMesh;
  public readonly eyes: THREE.InstancedMesh;
  private readonly shadows: ContactShadows | undefined;
  private readonly firstShadow: number;

  constructor(scene: THREE.Scene, count: number, options: CharacterPartsOptions = {}) {
    const geo = options.geometries ?? createPartGeometries();
    const limbMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      ...(options.limb ?? { roughness: 0.46, metalness: 0.08 }),
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      ...(options.eye ?? { roughness: 0.16, metalness: 0.06 }),
    });
    this.limbs = new THREE.InstancedMesh(geo.limb, limbMat, count * LIMBS);
    this.extremities = new THREE.InstancedMesh(geo.extremity, limbMat, count * EXTREMITIES);
    this.eyes = new THREE.InstancedMesh(geo.eye, eyeMat, count * EYES);
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    this.shadows = options.shadows;
    this.firstShadow = this.shadows?.reserve(count * SHADOWS_PER_CHARACTER) ?? 0;
  }

  private get meshes(): THREE.InstancedMesh[] {
    return [this.limbs, this.extremities, this.eyes];
  }

  /** `hideEyes` collapses the eyes of characters seen from behind. */
  public write(slot: number, pose: CharacterFrameOutput, hideEyes = false): void {
    for (let i = 0; i < LIMBS; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, mat);
      this.limbs.setMatrixAt(slot * LIMBS + i, mat);
    }
    for (let i = 0; i < EXTREMITIES; i++) {
      const e = pose.extremities[i]!;
      this.extremities.setMatrixAt(slot * EXTREMITIES + i, mat.compose(e.pos, pose.bodyQuat, e.scale));
    }
    this.writeShadows(slot, pose);
    const eye = slot * EYES;
    if (hideEyes) {
      mat.makeScale(0, 0, 0);
      this.eyes.setMatrixAt(eye, mat);
      this.eyes.setMatrixAt(eye + 1, mat);
      return;
    }
    this.eyes.setMatrixAt(eye, mat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale));
    this.eyes.setMatrixAt(
      eye + 1,
      mat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale),
    );
  }

  /** One wide shadow for the body and a tighter one under each foot. */
  private writeShadows(slot: number, pose: CharacterFrameOutput): void {
    const { shadows } = this;
    if (!shadows) return;
    const { floorY, bodyQuat: q, bodyScale } = pose;
    if (floorY === null) {
      this.hideShadows(slot);
      return;
    }
    const first = this.firstShadow + slot * SHADOWS_PER_CHARACTER;
    const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x ** 2 + q.y ** 2));
    let lowest = Infinity;
    for (let i = 0; i < 2; i++) {
      const foot = pose.extremities[2 + i]!;
      footSole.copy(foot.pos);
      footSole.y -= foot.scale.y;
      lowest = Math.min(lowest, footSole.y);
      shadows.place(first + 1 + i, footSole, floorY, foot.scale.x * 4.4, foot.scale.z * 4, yaw);
    }
    footSole.copy(pose.bodyPos).setY(lowest);
    shadows.place(first, footSole, floorY, 0.86 * bodyScale.x, 0.66 * bodyScale.z, yaw);
  }

  private hideShadows(slot: number): void {
    const first = this.firstShadow + slot * SHADOWS_PER_CHARACTER;
    for (let i = 0; i < SHADOWS_PER_CHARACTER; i++) this.shadows?.hide(first + i);
  }

  /** Collapses an empty slot. */
  public hide(slot: number): void {
    this.hideShadows(slot);
    mat.makeScale(0, 0, 0);
    for (const [mesh, perSlot] of [
      [this.limbs, LIMBS],
      [this.extremities, EXTREMITIES],
      [this.eyes, EYES],
    ] as const) {
      for (let i = 0; i < perSlot; i++) mesh.setMatrixAt(slot * perSlot + i, mat);
    }
  }

  /** Uploads the matrices written this frame. */
  public commit(): void {
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
    this.shadows?.commit();
  }

  public setRenderOrder(order: number): void {
    for (const mesh of this.meshes) mesh.renderOrder = order;
  }
}

/** Spectator bodies: one InstancedMesh per food species, whatever the crowd size. */
export class CrowdBodies {
  private readonly groups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();

  constructor(
    scene: THREE.Scene,
    characterIds: readonly CharacterId[],
    material: THREE.Material,
    geometryOf: (id: CharacterId) => THREE.BufferGeometry,
  ) {
    const slotsById = new Map<CharacterId, number[]>();
    characterIds.forEach((id, slot) => {
      const slots = slotsById.get(id);
      if (slots) slots.push(slot);
      else slotsById.set(id, [slot]);
    });
    for (const [id, slots] of slotsById) {
      const mesh = new THREE.InstancedMesh(geometryOf(id), material, slots.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.groups.set(id, { mesh, slots });
    }
  }

  public setGeometry(id: CharacterId, geometry: THREE.BufferGeometry): void {
    const group = this.groups.get(id);
    if (group) group.mesh.geometry = geometry;
  }

  /** `poses` follows the order of the `characterIds` given to the constructor. */
  public write(poses: readonly CharacterFrameOutput[]): void {
    for (const { mesh, slots } of this.groups.values()) {
      slots.forEach((slot, i) => {
        const pose = poses[slot]!;
        mesh.setMatrixAt(i, mat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

export interface NpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Phase offset so that neighbours do not move in sync. */
  seed: number;
}

/** Pose parameters of a spectator that stays on its spot. */
export function npcPose(npc: NpcSpec, reaction: CharacterReaction, clock: number): CharacterAnimParams {
  return {
    characterId: npc.characterId,
    rootX: npc.x,
    rootY: npc.y,
    rootZ: npc.z,
    baseYaw: npc.yaw,
    reaction,
    reactionTime: clock,
    clock,
    swingProgress: 0,
    seedOffset: npc.seed,
  };
}

/** Moves a non-instanced body mesh to its solved pose. */
export function applyPose(mesh: THREE.Object3D, pose: CharacterFrameOutput): void {
  mesh.position.copy(pose.bodyPos);
  mesh.quaternion.copy(pose.bodyQuat);
  mesh.scale.copy(pose.bodyScale);
}

/**
 * Scales a freshly solved pose in place. With `origin` the whole character grows around that
 * point; without it only the thickness of its parts changes.
 */
export function scalePose(
  pose: CharacterFrameOutput,
  scale: number,
  origin?: { x: number; y: number; z: number },
): void {
  const move = (v: THREE.Vector3): void => {
    if (!origin) return;
    v.set(
      origin.x + (v.x - origin.x) * scale,
      origin.y + (v.y - origin.y) * scale,
      origin.z + (v.z - origin.z) * scale,
    );
  };
  move(pose.bodyPos);
  move(pose.leftEyePos);
  move(pose.rightEyePos);
  pose.bodyScale.multiplyScalar(scale);
  pose.leftEyeScale.multiplyScalar(scale);
  pose.rightEyeScale.multiplyScalar(scale);
  for (const s of pose.segments) {
    move(s.start);
    move(s.end);
    s.radius *= scale;
  }
  for (const e of pose.extremities) {
    move(e.pos);
    e.scale.multiplyScalar(scale);
  }
}

/** Golden crown of the party leader, hidden until someone wears it. */
export function createCrown(
  scene: THREE.Scene,
  look: { roughness: number; metalness: number } = { roughness: 0.25, metalness: 0.68 },
): THREE.Mesh {
  const crown = new THREE.Mesh(
    createGoldenCrownGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, ...look }),
  );
  crown.visible = false;
  scene.add(crown);
  return crown;
}

/** Rests the crown on the head of a posed character, with a slow spin and bob. */
export function placeCrown(
  crown: THREE.Mesh,
  pose: CharacterFrameOutput,
  characterId: CharacterId,
  clock: number,
): void {
  const bob = Math.sin(clock * 4.2) * 0.012;
  offset
    .set(0, (getCharacterAnchor(characterId).crownY + bob) * pose.bodyScale.y, 0)
    .applyQuaternion(pose.bodyQuat);
  crown.position.copy(pose.bodyPos).add(offset);
  quat.setFromEuler(euler.set(0.06, clock * 0.45, -0.05));
  crown.quaternion.copy(pose.bodyQuat).multiply(quat);
}

/** Depth-only pass that stops a translucent hero from showing its own inner faces. */
export function createDepthPrepassMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: 0.5,
    polygonOffsetUnits: 1,
  });
}

/** Switches a hero between solid and see-through, for cameras placed behind its back. */
export function setGhostMode(
  body: THREE.Mesh,
  parts: CharacterParts,
  translucent: boolean,
  ghostOpacity: number,
): void {
  for (const material of [body.material, parts.limbs.material, parts.eyes.material].flat()) {
    material.transparent = translucent;
    material.opacity = translucent ? ghostOpacity : 1;
    material.depthWrite = !translucent;
    material.needsUpdate = true;
  }
  const order = translucent ? 5 : 0;
  body.renderOrder = order;
  parts.setRenderOrder(order);
  parts.eyes.visible = !translucent;
}

export interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

/**
 * Advances a one-shot particle burst and parks dead particles at `hiddenY`.
 * Returns whether any is still alive; when none is, the points are hidden.
 */
export function stepBurst(
  points: THREE.Points,
  particles: readonly BurstParticle[],
  dt: number,
  gravity: number,
  { floor = -Infinity, hiddenY = -10 } = {},
): boolean {
  const position = points.geometry.attributes['position'] as THREE.BufferAttribute;
  let alive = false;
  particles.forEach((p, i) => {
    if (p.life <= 0) {
      position.setY(i, hiddenY);
      return;
    }
    alive = true;
    p.life -= dt;
    p.vy -= gravity * dt;
    p.x += p.vx * dt;
    p.y = Math.max(floor, p.y + p.vy * dt);
    p.z += p.vz * dt;
    position.setXYZ(i, p.x, p.y, p.z);
  });
  position.needsUpdate = true;
  if (!alive) points.visible = false;
  return alive;
}

/** Same as `stepBurst` for bursts whose positions live only in the geometry; dead ones stay put. */
export function stepDrift(
  points: THREE.Points,
  velocities: ReadonlyArray<{ x: number; y: number; z: number; life: number }>,
  dt: number,
  gravity: number,
  floor = -Infinity,
): void {
  if (!points.visible) return;
  const position = points.geometry.attributes['position'] as THREE.BufferAttribute;
  let alive = false;
  velocities.forEach((v, i) => {
    if (v.life <= 0) return;
    v.life -= dt;
    v.y -= gravity * dt;
    position.setXYZ(
      i,
      position.getX(i) + v.x * dt,
      Math.max(floor, position.getY(i) + v.y * dt),
      position.getZ(i) + v.z * dt,
    );
    if (v.life > 0) alive = true;
  });
  position.needsUpdate = true;
  if (!alive) points.visible = false;
}