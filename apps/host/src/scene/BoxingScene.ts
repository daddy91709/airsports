import * as THREE from 'three';
import type { BoxingSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { buildBoxingEnvironment } from './boxingEnvironment.js';
import type { RenderTelemetry } from './BowlingScene.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';

interface CrowdNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const CROWD_NPCS: readonly CrowdNpcSpec[] = [
  { characterId: 'nigiri', x: -3.2, y: 0.12, z: -4.9, yaw: 0.25, seed: 0.3 },
  { characterId: 'gyoza', x: -1.1, y: 0.12, z: -4.9, yaw: 0.08, seed: 1.1 },
  { characterId: 'carrot', x: 1.1, y: 0.12, z: -4.9, yaw: -0.08, seed: 2.0 },
  { characterId: 'onigiri', x: 3.2, y: 0.12, z: -4.9, yaw: -0.25, seed: 2.9 },
  { characterId: 'hotdog', x: -4.9, y: 0.12, z: -1.2, yaw: 1.4, seed: 3.8 },
  { characterId: 'broccoli', x: 4.9, y: 0.12, z: -1.2, yaw: -1.4, seed: 4.6 },
];

const TOTAL_CHARS = 2 + CROWD_NPCS.length;
const PARTICLE_COUNT = 84;

/**
 * Stylized 3D Boxing Arena set in "Neon Candy Boxing Arena".
 * Renders both food boxers wearing Blender `boxing_glove.glb` gloves on both hands,
 * punch impact star bursts, knockdown drama, cheering arena crowd, and < 28 draw calls!
 */
export class BoxingScene {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildBoxingEnvironment>;

  private foodMat: THREE.MeshStandardMaterial;
  private boxerMeshes: [THREE.Mesh, THREE.Mesh];
  private boxerCharIds: [CharacterId, CharacterId] = ['pizza', 'burger'];
  // 4 gloves: [b0_L, b0_R, b1_L, b1_R]
  private gloveMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private gloveMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private boxerPoses: [CharacterFrameOutput, CharacterFrameOutput];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private shakeTimer = 0;
  private camCurrentLook = new THREE.Vector3(0, 0.95, 0);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.boxerPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = CROWD_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090d1f');
    this.scene.fog = new THREE.Fog('#0f172a', 18, 46);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 80);
    this.camera.position.set(0, 2.35, 5.45);
    this.camera.lookAt(this.camCurrentLook);

    this.scene.add(new THREE.HemisphereLight('#e0f2fe', '#3b0764', 1.25));
    const spot = new THREE.DirectionalLight('#fef9c3', 1.75);
    spot.position.set(2, 9, 5);
    this.scene.add(spot);

    // 1. Neon Candy Boxing Arena
    this.envBuild = buildBoxingEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.signageMesh);

    // 2. Boxers & 4 Blender boxing_glove.glb mitts!
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.boxerMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('burger'), this.foodMat),
    ];
    this.scene.add(this.boxerMeshes[0], this.boxerMeshes[1]);

    this.gloveMats = [
      new THREE.MeshStandardMaterial({ color: '#38bdf8', vertexColors: true, roughness: 0.24, metalness: 0.1 }),
      new THREE.MeshStandardMaterial({ color: '#fb7185', vertexColors: true, roughness: 0.24, metalness: 0.1 }),
    ];
    const fallbackGlove = new THREE.SphereGeometry(0.11, 12, 10);
    this.gloveMeshes = [
      new THREE.Mesh(fallbackGlove, this.gloveMats[0]),
      new THREE.Mesh(fallbackGlove, this.gloveMats[0]),
      new THREE.Mesh(fallbackGlove, this.gloveMats[1]),
      new THREE.Mesh(fallbackGlove, this.gloveMats[1]),
    ];
    this.scene.add(...this.gloveMeshes);

    void loadSingleGlbGeometry('/assets/boxing_glove.glb').then((g) => {
      if (!g) return;
      fallbackGlove.dispose();
      for (const gm of this.gloveMeshes) gm.geometry = g;
    });

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    // 3. Cheering Arena Crowd
    const byChar = new Map<CharacterId, number[]>();
    CROWD_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.boxerCharIds[0] === cid) this.boxerMeshes[0].geometry = geo;
      if (this.boxerCharIds[1] === cid) this.boxerMeshes[1].geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 4. Comic star punch impact burst!
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#facc15', '#ffffff', '#f43f5e', '#38bdf8'].map((h) => new THREE.Color(h));
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = pal[i % pal.length]!;
      pCols[i * 3] = c.r;
      pCols[i * 3 + 1] = c.g;
      pCols[i * 3 + 2] = c.b;
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.18, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerPunchSparks(defenderIdx: 0 | 1, heavy: boolean): void {
    this.shakeTimer = heavy ? 0.22 : 0.12;
    if (heavy) this.cheerTimer = 1.6;
    const x = defenderIdx === 0 ? -0.75 : 0.75;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = (heavy ? 2.6 : 1.6) + Math.random() * 2.8;
      p.x = x;
      p.y = 0.85;
      p.z = (Math.random() - 0.5) * 0.3;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.6 + Math.random() * 2.5;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.38 + Math.random() * 0.38;
    }
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeShared(slot: number, pose: CharacterFrameOutput): void {
    const lb = slot * 8;
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.sharedLimbs.setMatrixAt(lb + i, this.tmpMat);
    }
    const eb = slot * 4;
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.sharedExtremities.setMatrixAt(eb + i, this.tmpMat);
    }
    const yb = slot * 2;
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.sharedEyes.setMatrixAt(yb, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.sharedEyes.setMatrixAt(yb + 1, this.tmpMat);
  }

  public update(snap: BoxingSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    let crownIdx: number | null = null;

    for (let idx = 0; idx < 2; idx++) {
      const b = snap.boxers[idx]!;
      if (b.characterId !== this.boxerCharIds[idx]) {
        this.boxerCharIds[idx] = b.characterId;
        this.boxerMeshes[idx]!.geometry = this.charCache.getGeometry(b.characterId);
      }
      this.gloveMats[idx]!.color.set(getThemeColorById(b.themeColor).hex);

      if (this.leaderPlayerId && b.playerId === this.leaderPlayerId) crownIdx = idx;

      let react: CharacterReaction = 'boxing_guard';
      let rTime = this.clock;
      if (snap.isGameFinished && snap.winnerPlayerId === b.playerId) {
        react = 'strike';
      } else if (b.knockedDown) {
        react = 'chambara_fall';
      } else if (b.hitTimer > 0) {
        react = 'boxing_hit';
      } else if (b.punchTimer > 0) {
        react = b.punchKind === 'jab_left' ? 'boxing_punch_l' : 'boxing_punch_r';
        rTime = 0.26 - b.punchTimer;
      }

      const baseX = idx === 0 ? -0.78 : 0.78;
      const weaveZ = b.dodgeDir * 0.45 * (b.dodgeTimer > 0 ? 1 : 0);
      const kdDrop = b.knockedDown ? -0.32 : 0;
      const faceYaw = idx === 0 ? Math.PI / 2 : -Math.PI / 2;

      const pose = this.boxerPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: b.characterId,
          rootX: baseX + (b.hitTimer > 0 ? (idx === 0 ? -0.18 : 0.18) : 0),
          rootY: 0.06 + kdDrop,
          rootZ: weaveZ,
          baseYaw: faceYaw,
          reaction: react,
          reactionTime: rTime,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: idx * 2.2,
        },
        pose,
      );
      this.boxerMeshes[idx]!.position.copy(pose.bodyPos);
      this.boxerMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.boxerMeshes[idx]!.scale.copy(pose.bodyScale);

      // Attach plump Blender boxing gloves directly to Left & Right hands,
      // stretching the punching forearm seamlessly into the glove cuff & hiding the bare black mittens!
      const glL = this.gloveMeshes[idx * 2]!;
      const glR = this.gloveMeshes[idx * 2 + 1]!;
      const punchReach = b.punchTimer > 0 ? Math.sin((1 - b.punchTimer / 0.26) * Math.PI) * 0.38 : 0;
      const sign = idx === 0 ? 1 : -1;
      glL.position.copy(pose.extremities[0]!.pos);
      glR.position.copy(pose.extremities[1]!.pos);
      if (b.punchKind === 'jab_left') {
        glL.position.x += sign * punchReach;
        pose.segments[1]!.end.copy(glL.position);
      }
      if (b.punchKind === 'hook_right' || b.punchKind === 'uppercut') {
        glR.position.x += sign * punchReach;
        if (b.punchKind === 'uppercut') glR.position.y += punchReach * 0.42;
        pose.segments[3]!.end.copy(glR.position);
      }
      // Hide bare black mitten spheres inside the boxing gloves
      pose.extremities[0]!.scale.set(0.0001, 0.0001, 0.0001);
      pose.extremities[1]!.scale.set(0.0001, 0.0001, 0.0001);
      glL.rotation.set(0, faceYaw, 0);
      glR.rotation.set(0, faceYaw, 0);

      this.writeShared(idx, pose);
    }

    // 3D Golden Crown
    this.crownMesh.visible = crownIdx !== null;
    if (crownIdx !== null) {
      const b = snap.boxers[crownIdx]!;
      const pose = this.boxerPoses[crownIdx]!;
      const anchor = getCharacterAnchor(b.characterId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * pose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(pose.bodyQuat);
      this.crownMesh.position.copy(pose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(pose.bodyQuat).multiply(this.tmpQuat);
    }

    // Cheering Arena Crowd
    const excited = this.cheerTimer > 0 || snap.phase !== 'fighting';
    CROWD_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? 'standing_cheer' : 'seated_idle',
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: n.seed,
        },
        pose,
      );
      this.writeShared(2 + idx, pose);
    });
    for (const grp of this.npcBodyGroups.values()) {
      for (let i = 0; i < grp.slots.length; i++) {
        const pose = this.npcPoses[grp.slots[i]!]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        grp.mesh.setMatrixAt(i, this.tmpMat);
      }
      grp.mesh.instanceMatrix.needsUpdate = true;
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExtremities.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    // Sparks
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 6.5 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          this.particlePositions[i * 3] = p.x;
          this.particlePositions[i * 3 + 1] = p.y;
          this.particlePositions[i * 3 + 2] = p.z;
        } else {
          this.particlePositions[i * 3 + 1] = -10;
        }
      }
      this.particlesPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.particlesActive = false;
        this.particlesPoints.visible = false;
      }
    }

    const shakeX = this.shakeTimer > 0 ? Math.sin(this.clock * 70) * 0.14 : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.clock * 58) * 0.1 : 0;
    this.camera.position.set(shakeX, 2.35 + shakeY, 5.45);
    this.camera.lookAt(this.camCurrentLook);

    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls = this.renderer.info.render.calls;
    this.lastTriangles = this.renderer.info.render.triangles;
    this.fpsAccum += dt;
    this.fpsSamples++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsSamples = 0;
    }
  }

  public getTelemetry(): RenderTelemetry {
    return {
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      fps: this.currentFps,
      cameraMode: 'aiming',
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
  }
}
