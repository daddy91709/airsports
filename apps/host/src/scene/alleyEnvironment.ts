import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOWLING_CONSTANTS, getStandardPinRack } from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import type { CharacterReaction } from './characters.js';
import { createAlleySignageAtlasTexture } from './textures.js';

export const LANE_PITCH_X = 2.15;
export const ALL_LANE_X = [-LANE_PITCH_X * 2, -LANE_PITCH_X, 0, LANE_PITCH_X, LANE_PITCH_X * 2] as const;
export const NEIGHBOR_LANE_X = [-LANE_PITCH_X * 2, -LANE_PITCH_X, LANE_PITCH_X, LANE_PITCH_X * 2] as const;

export interface AlleyStaticBuild {
  laneInstanced: THREE.InstancedMesh;
  staticMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh;
  signageMesh: THREE.Mesh;
  rackBallPositions: Array<{ x: number; y: number; z: number; color: string }>;
  disposables: Array<{ dispose: () => void }>;
}

function makeColoredBox(
  w: number,
  h: number,
  d: number,
  hexColor: string,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  return makeColoredGeo(new THREE.BoxGeometry(w, h, d), hexColor, x, y, z, rotX, rotY, rotZ);
}

function makeColoredGeo(
  raw: THREE.BufferGeometry,
  hexColor: string,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();

  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeUvPanel(
  w: number,
  h: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
): THREE.BufferGeometry {
  const raw = new THREE.PlaneGeometry(w, h);
  const uv = raw.getAttribute('uv');
  // PlaneGeometry default UVs: (0,1), (1,1), (0,0), (1,0)
  uv.setXY(0, u0, v1);
  uv.setXY(1, u1, v1);
  uv.setXY(2, u0, v0);
  uv.setXY(3, u1, v0);
  uv.needsUpdate = true;

  const geo = raw.toNonIndexed();
  raw.dispose();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, 0));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the entire 5-lane stylized real bowling alley environment in only 4 draw calls:
 * 1) 5 instanced maple lanes,
 * 2) 1 merged vertex-colored static architectural mesh (gutters, walls, ceiling beams, ball returns, benches, tables),
 * 3) 1 merged vertex-colored emissive neon & warm lamp accents mesh,
 * 4) 1 merged textured signage mesh (wide 5-lane masking banner + overhead hanging TV score monitors).
 */
export function buildAlleyEnvironment(laneTexture: THREE.CanvasTexture): AlleyStaticBuild {
  const C = BOWLING_CONSTANTS;
  const laneLen = C.APPROACH_START_Z - C.LANE_DECK_END_Z;
  const laneCenterZ = (C.APPROACH_START_Z + C.LANE_DECK_END_Z) / 2;
  const gutterLen = C.APPROACH_START_Z - C.PIT_BACK_Z;
  const gutterCenterZ = (C.APPROACH_START_Z + C.PIT_BACK_Z) / 2;

  // 1. All 5 maple bowling lanes (1 draw call via InstancedMesh!)
  const laneGeo = new THREE.BoxGeometry(C.LANE_WIDTH, 0.12, laneLen);
  const laneMat = new THREE.MeshStandardMaterial({
    map: laneTexture,
    roughness: 0.24,
    metalness: 0.06,
  });
  const laneInstanced = new THREE.InstancedMesh(laneGeo, laneMat, ALL_LANE_X.length);
  const tmpM = new THREE.Matrix4();
  ALL_LANE_X.forEach((lx, idx) => {
    tmpM.makeTranslation(lx, -0.06, laneCenterZ);
    laneInstanced.setMatrixAt(idx, tmpM);
  });
  laneInstanced.instanceMatrix.needsUpdate = true;

  // 2. Merged static architecture + props
  const staticParts: THREE.BufferGeometry[] = [];
  const emissiveParts: THREE.BufferGeometry[] = [];
  const rackBallPositions: Array<{ x: number; y: number; z: number; color: string }> = [];

  // Main sub-floor & wooden approach concourse behind foul line
  staticParts.push(makeColoredBox(16, 0.16, 28, '#17233b', 0, -0.22, -9.0));
  // Warm hardwood approach extension behind lanes (z = +1.8 .. +3.6)
  staticParts.push(makeColoredBox(13.2, 0.12, 2.0, '#c89258', 0, -0.06, 2.8));
  // Retro bowling carpet concourse behind approach (z = +3.8 .. +9.0)
  staticParts.push(makeColoredBox(15.2, 0.12, 5.4, '#1e2c4f', 0, -0.065, 6.4));
  // Carpet accent stripe separator
  staticParts.push(makeColoredBox(13.2, 0.13, 0.16, '#fb923c', 0, -0.058, 3.82));

  // Gutters & divider curbs for all 5 lanes
  for (const lx of ALL_LANE_X) {
    for (const side of [-1, 1] as const) {
      const gx = lx + side * (C.LANE_HALF_WIDTH + C.GUTTER_WIDTH * 0.5);
      staticParts.push(
        makeColoredBox(C.GUTTER_WIDTH, 0.06, gutterLen, '#1e293b', gx, C.GUTTER_FLOOR_Y - 0.03, gutterCenterZ),
      );
    }
    // Pin pit backdrop dark alcove behind each lane
    staticParts.push(makeColoredBox(1.85, 1.5, 0.25, '#090f1d', lx, 0.35, C.PIT_BACK_Z - 0.12));
  }

  // Inter-lane ball-return tracks & neon accent rails between lane pairs
  const dividerXs = [-LANE_PITCH_X * 2.5, -LANE_PITCH_X * 1.5, -LANE_PITCH_X * 0.5, LANE_PITCH_X * 0.5, LANE_PITCH_X * 1.5, LANE_PITCH_X * 2.5];
  for (let i = 0; i < dividerXs.length; i++) {
    const dx = dividerXs[i]!;
    const isHeroRail = Math.abs(dx) < 1.2;
    // Sleek dark divider body
    staticParts.push(makeColoredBox(0.32, 0.16, gutterLen, '#1e293b', dx, 0.01, gutterCenterZ));
    // Glowing neon trim strip along top of divider
    emissiveParts.push(
      makeColoredBox(
        isHeroRail ? 0.08 : 0.055,
        0.035,
        gutterLen - 0.4,
        isHeroRail ? '#38bdf8' : i % 2 === 0 ? '#fb7185' : '#fbbf24',
        dx,
        0.105,
        gutterCenterZ,
      ),
    );
  }

  // 4 Authentic Ball-Return Stations + Ball Racks between lane pairs
  const returnXs = [-LANE_PITCH_X * 1.5, -LANE_PITCH_X * 0.5, LANE_PITCH_X * 0.5, LANE_PITCH_X * 1.5];
  const rackColors = [
    ['#ef4444', '#38bdf8', '#facc15'],
    ['#a78bfa', '#34d399', '#fb923c'],
    ['#f472b6', '#2dd4bf', '#f59e0b'],
    ['#38bdf8', '#fb7185', '#4ade80'],
  ];
  returnXs.forEach((rx, rIdx) => {
    // Hooded front return cap
    staticParts.push(makeColoredBox(0.34, 0.42, 0.52, '#0f172a', rx, 0.21, 1.05));
    // Metallic hood accent stripe
    emissiveParts.push(
      makeColoredBox(0.35, 0.05, 0.46, Math.abs(rx) < 1.2 ? '#38bdf8' : '#f97316', rx, 0.36, 1.05),
    );
    // Twin ball-rack rails extending back to z = +2.35
    for (const s of [-0.08, 0.08]) {
      staticParts.push(makeColoredBox(0.035, 0.04, 1.15, '#94a3b8', rx + s, 0.32, 1.85));
    }
    // Support post at rear of rack
    staticParts.push(makeColoredBox(0.24, 0.36, 0.14, '#1e293b', rx, 0.18, 2.38));

    // Register 3 resting decorative house balls per rack
    const palette = rackColors[rIdx % rackColors.length]!;
    for (let b = 0; b < 3; b++) {
      rackBallPositions.push({
        x: rx,
        y: 0.44,
        z: 1.48 + b * 0.28,
        color: palette[b]!,
      });
    }
  });

  // Wide Masking Unit Housing spanning all 5 lanes (z = -18.25)
  staticParts.push(makeColoredBox(11.6, 1.55, 0.55, '#0f172a', 0, 1.72, -18.28));
  // Pin-deck under-glow light bar illuminating all 5 pin racks
  emissiveParts.push(makeColoredBox(10.8, 0.06, 0.14, '#fff7ed', 0, 0.94, -18.08));

  // Side pillars flanking the pin deck (outside the 5 lanes)
  for (const side of [-1, 1] as const) {
    staticParts.push(makeColoredBox(0.65, 4.4, 2.4, '#1e293b', side * 6.0, 2.0, -19.2));
  }

  // Left & Right Architectural Alley Side Walls with warm wood wainscoting & neon chevrons
  for (const side of [-1, 1] as const) {
    const wx = side * 6.45;
    // Upper acoustic dark-blue wall
    staticParts.push(makeColoredBox(0.3, 4.8, 30.0, '#162038', wx, 2.4, -7.5));
    // Lower warm wood wainscoting
    staticParts.push(makeColoredBox(0.36, 1.35, 30.0, '#6e4527', wx - side * 0.04, 0.65, -7.5));
    // Warm wood molding trim
    staticParts.push(makeColoredBox(0.42, 0.1, 30.0, '#b97a45', wx - side * 0.06, 1.35, -7.5));

    // Vertical wall pilasters + glowing neon sconce bars along the hall
    for (let z = 3; z >= -17; z -= 4.0) {
      staticParts.push(makeColoredBox(0.28, 4.6, 0.34, '#243452', wx - side * 0.16, 2.3, z));
      emissiveParts.push(
        makeColoredBox(
          0.06,
          1.45,
          0.08,
          (Math.abs(z) % 8 < 4) ? '#38bdf8' : '#fb923c',
          wx - side * 0.31,
          2.5,
          z,
        ),
      );
    }
  }

  // Ceiling rafters & warm glowing pendant lamps spanning the hall
  for (let z = 2.5; z >= -16.5; z -= 4.75) {
    // Structural ceiling crossbeam
    staticParts.push(makeColoredBox(13.2, 0.24, 0.28, '#1e293b', 0, 4.45, z));
    // 3 warm pendant lamps hanging from each beam
    for (const px of [-3.6, 0, 3.6]) {
      staticParts.push(makeColoredBox(0.04, 0.55, 0.04, '#334155', px, 4.1, z));
      staticParts.push(
        makeColoredGeo(new THREE.ConeGeometry(0.24, 0.18, 8), '#334155', px, 3.78, z),
      );
      emissiveParts.push(
        makeColoredGeo(new THREE.SphereGeometry(0.11, 7, 6), '#fef3c7', px, 3.7, z),
      );
    }
  }

  // Overhead Hanging TV Scoreboard Monitor Housings (flanking lanes cleanly, never blocking center pins)
  const monitorPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [
    { x: -3.225, y: 2.75, z: -4.6, rotY: 0.12 },
    { x: 3.225, y: 2.75, z: -4.6, rotY: -0.12 },
    { x: -2.15, y: 2.85, z: -12.0, rotY: 0.06 },
    { x: 2.15, y: 2.85, z: -12.0, rotY: -0.06 },
  ];
  for (const mon of monitorPlacements) {
    // Hanging rods
    staticParts.push(makeColoredBox(0.05, 1.5, 0.05, '#475569', mon.x - 0.55, mon.y + 1.05, mon.z));
    staticParts.push(makeColoredBox(0.05, 1.5, 0.05, '#475569', mon.x + 0.55, mon.y + 1.05, mon.z));
    // Sleek dark TV bezel housing
    staticParts.push(makeColoredBox(1.88, 0.88, 0.14, '#0f172a', mon.x, mon.y, mon.z, 0.14, mon.rotY, 0));
    // Subtle glowing top trim
    emissiveParts.push(makeColoredBox(1.82, 0.04, 0.15, '#38bdf8', mon.x, mon.y + 0.43, mon.z + 0.02, 0.14, mon.rotY, 0));
  }

  // Cozy Retro Bowling Booths / Benches & Round Café Tables in Concourse + Visible Sideline Gallery
  const seatingGroups = [
    { x: -4.4, z: 3.55, color: '#e11d48', rotY: 0 },
    { x: -1.65, z: 4.35, color: '#0284c7', rotY: 0 },
    { x: 1.65, z: 4.35, color: '#0284c7', rotY: 0 },
    { x: 4.4, z: 3.55, color: '#e11d48', rotY: 0 },
  ];
  for (const seat of seatingGroups) {
    staticParts.push(makeColoredBox(1.75, 0.14, 0.54, seat.color, seat.x, 0.42, seat.z));
    staticParts.push(makeColoredBox(1.75, 0.52, 0.14, seat.color, seat.x, 0.72, seat.z + 0.24));
    staticParts.push(makeColoredBox(1.55, 0.36, 0.42, '#1e293b', seat.x, 0.18, seat.z));
  }

  // Visible left & right sideline spectator booths lining the outer walls (clearly visible on TV!)
  const sideBooths = [
    { x: -5.85, z: -2.0, side: -1 as const, color: '#e11d48' },
    { x: -5.85, z: -5.6, side: -1 as const, color: '#0284c7' },
    { x: 5.85, z: -2.0, side: 1 as const, color: '#e11d48' },
    { x: 5.85, z: -5.6, side: 1 as const, color: '#0284c7' },
  ];
  for (const b of sideBooths) {
    // Bench seat & backrest along outer wall facing inward toward the lanes
    staticParts.push(makeColoredBox(0.56, 0.14, 1.9, b.color, b.x, 0.42, b.z));
    staticParts.push(makeColoredBox(0.14, 0.56, 1.9, b.color, b.x + b.side * 0.24, 0.74, b.z));
    staticParts.push(makeColoredBox(0.46, 0.36, 1.72, '#1e293b', b.x, 0.18, b.z));
    // Small snack table beside each sideline booth
    const tz = b.z + 1.25;
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 8), '#e2e8f0', b.x, 0.68, tz));
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.66, 6), '#475569', b.x, 0.34, tz));
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.036, 0.028, 0.12, 6), '#facc15', b.x - b.side * 0.08, 0.76, tz));
  }

  // Round café tables with soda cups near benches
  const tableXs = [-3.1, 3.1];
  for (const tx of tableXs) {
    const tz = 3.55;
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 10), '#e2e8f0', tx, 0.72, tz));
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), '#475569', tx, 0.36, tz));
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 8), '#334155', tx, 0.02, tz));
    // Cute soda cups on table
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.042, 0.032, 0.14, 7), '#ef4444', tx - 0.12, 0.82, tz + 0.05));
    staticParts.push(makeColoredGeo(new THREE.CylinderGeometry(0.042, 0.032, 0.14, 7), '#38bdf8', tx + 0.11, 0.82, tz - 0.06));
  }

  const staticGeo = mergeGeometries(staticParts, false);
  for (const g of staticParts) g.dispose();
  if (!staticGeo) throw new Error('Failed to merge static alley geometry');

  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.14,
  });
  const staticMesh = new THREE.Mesh(staticGeo, staticMat);

  const emissiveGeo = mergeGeometries(emissiveParts, false);
  for (const g of emissiveParts) g.dispose();
  if (!emissiveGeo) throw new Error('Failed to merge emissive alley geometry');

  const emissiveMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
  });
  const emissiveMesh = new THREE.Mesh(emissiveGeo, emissiveMat);

  // 4. Merged signage & overhead TV screens (1 atlas texture, 1 draw call!)
  const signageParts: THREE.BufferGeometry[] = [];
  // Wide 5-lane masking banner (top half of atlas: v in [0.5 .. 1.0])
  signageParts.push(makeUvPanel(10.85, 1.32, 0, 0.5, 1, 1.0, 0, 1.66, -17.99, 0, 0));

  // Overhead TV screens (bottom half of atlas: left tile u 0..0.5, right tile u 0.5..1.0)
  monitorPlacements.forEach((mon, idx) => {
    const u0 = idx % 2 === 0 ? 0 : 0.5;
    const u1 = idx % 2 === 0 ? 0.5 : 1.0;
    signageParts.push(
      makeUvPanel(1.76, 0.76, u0, 0.0, u1, 0.49, mon.x, mon.y, mon.z + 0.08, 0.14, mon.rotY),
    );
  });

  const signageGeo = mergeGeometries(signageParts, false);
  for (const g of signageParts) g.dispose();
  if (!signageGeo) throw new Error('Failed to merge signage geometry');

  const signageTex = createAlleySignageAtlasTexture();
  const signageMat = new THREE.MeshStandardMaterial({
    map: signageTex,
    roughness: 0.32,
    emissive: '#ffffff',
    emissiveMap: signageTex,
    emissiveIntensity: 0.38,
  });
  const signageMesh = new THREE.Mesh(signageGeo, signageMat);

  return {
    laneInstanced,
    staticMesh,
    emissiveMesh,
    signageMesh,
    rackBallPositions,
    disposables: [
      laneGeo,
      laneMat,
      staticGeo,
      staticMat,
      emissiveGeo,
      emissiveMat,
      signageGeo,
      signageTex,
      signageMat,
    ],
  };
}

export interface NeighborPinState {
  x: number;
  y: number;
  z: number;
  tiltX: number;
  tiltZ: number;
  visible: boolean;
}

export interface NeighborLaneState {
  laneX: number;
  characterId: CharacterId;
  ballColor: string;
  phase: 'aiming' | 'rolling' | 'celebrate' | 'sweeping';
  phaseTime: number;
  ballX: number;
  ballY: number;
  ballZ: number;
  ballVisible: boolean;
  sweeperY: number;
  sweeperZ: number;
  tableY: number;
  npcReaction: CharacterReaction;
  npcReactionTime: number;
  npcSwingProgress: number;
  pins: NeighborPinState[];
  // Per-roll seeded parameters
  aimOffset: number;
  hookDir: number;
  knockCount: number;
  isStrike: boolean;
}

/**
 * Lightweight, zero-physics-overhead kinematic bowling simulator for the 4 neighboring lanes
 * so the bowling hall feels genuinely bustling and alive at 60fps.
 */
export class NeighborLaneSimulator {
  private readonly rack = getStandardPinRack();
  public readonly lanes: NeighborLaneState[];

  constructor() {
    const configs: Array<{
      laneX: number;
      characterId: CharacterId;
      ballColor: string;
      initialPhase: NeighborLaneState['phase'];
      initialTime: number;
    }> = [
      { laneX: NEIGHBOR_LANE_X[0], characterId: 'burger', ballColor: '#fb7185', initialPhase: 'rolling', initialTime: 0.7 },
      { laneX: NEIGHBOR_LANE_X[1], characterId: 'nigiri', ballColor: '#34d399', initialPhase: 'aiming', initialTime: 0.4 },
      { laneX: NEIGHBOR_LANE_X[2], characterId: 'carrot', ballColor: '#a78bfa', initialPhase: 'rolling', initialTime: 1.45 },
      { laneX: NEIGHBOR_LANE_X[3], characterId: 'broccoli', ballColor: '#fbbf24', initialPhase: 'celebrate', initialTime: 0.3 },
    ];

    this.lanes = configs.map((cfg, idx) => {
      const pins: NeighborPinState[] = this.rack.map((p) => ({
        x: cfg.laneX + p.x,
        y: 0,
        z: p.z,
        tiltX: 0,
        tiltZ: 0,
        visible: true,
      }));
      return {
        laneX: cfg.laneX,
        characterId: cfg.characterId,
        ballColor: cfg.ballColor,
        phase: cfg.initialPhase,
        phaseTime: cfg.initialTime,
        ballX: cfg.laneX,
        ballY: BOWLING_CONSTANTS.BALL_RADIUS,
        ballZ: 0.1,
        ballVisible: true,
        sweeperY: 0.92,
        sweeperZ: -17.55,
        tableY: 0.96,
        npcReaction: cfg.initialPhase === 'aiming' ? 'aiming' : 'watching',
        npcReactionTime: 0,
        npcSwingProgress: 0,
        pins,
        aimOffset: ((idx % 2 === 0 ? 1 : -1) * 0.12),
        hookDir: idx % 2 === 0 ? -1 : 1,
        knockCount: idx % 2 === 0 ? 10 : 8,
        isStrike: idx % 2 === 0,
      };
    });
  }

  public update(dt: number): void {
    const C = BOWLING_CONSTANTS;
    for (let li = 0; li < this.lanes.length; li++) {
      const lane = this.lanes[li]!;
      lane.phaseTime += dt;
      lane.npcReactionTime += dt;

      if (lane.phase === 'aiming') {
        const dur = 1.9;
        const u = Math.min(1, lane.phaseTime / dur);
        // Smooth backswing curve: idle -> wind back -> forward swing
        lane.npcSwingProgress = u < 0.72 ? Math.sin((u / 0.72) * Math.PI * 0.5) : 1 - (u - 0.72) / 0.28;
        lane.npcReaction = 'aiming';
        lane.ballVisible = true;
        lane.ballX = lane.laneX + lane.aimOffset * 0.6;
        lane.ballY = 0.32 + lane.npcSwingProgress * 0.22;
        lane.ballZ = 0.25 + lane.npcSwingProgress * 0.32;
        lane.sweeperY = 0.92;
        lane.sweeperZ = -17.55;
        lane.tableY = 0.96;

        if (lane.phaseTime >= dur) {
          lane.phase = 'rolling';
          lane.phaseTime = 0;
          lane.npcReaction = 'follow_through';
          lane.npcReactionTime = 0;
        }
      } else if (lane.phase === 'rolling') {
        const dur = 2.35;
        const u = Math.min(1, lane.phaseTime / dur);
        lane.ballVisible = u < 0.96;
        // Graceful curved bowling trajectory down the neighbor maple lane
        const z = -0.1 - u * 19.6;
        const hook = Math.pow(Math.max(0, (u - 0.45) / 0.55), 2) * 0.19 * lane.hookDir;
        lane.ballX = lane.laneX + lane.aimOffset * (1 - u * 0.5) + hook;
        lane.ballY = u > 0.92 ? C.BALL_RADIUS - (u - 0.92) * 4.0 : C.BALL_RADIUS;
        lane.ballZ = z;

        if (lane.phaseTime > 0.45 && lane.npcReaction === 'follow_through') {
          lane.npcReaction = 'watching';
          lane.npcReactionTime = 0;
        }

        // Scatter pins once ball hits the headpin around z = -18.1
        if (z <= -17.95) {
          const hitT = Math.min(1, (-17.95 - z) / 1.5);
          this.scatterPins(lane, hitT, li);
        }

        if (lane.phaseTime >= dur) {
          lane.phase = 'celebrate';
          lane.phaseTime = 0;
          lane.ballVisible = false;
          lane.npcReaction = lane.isStrike ? 'strike' : lane.knockCount >= 8 ? 'spare' : 'open';
          lane.npcReactionTime = 0;
        }
      } else if (lane.phase === 'celebrate') {
        const dur = 1.9;
        lane.ballVisible = false;
        this.scatterPins(lane, 1, li);
        if (lane.phaseTime >= dur) {
          lane.phase = 'sweeping';
          lane.phaseTime = 0;
        }
      } else if (lane.phase === 'sweeping') {
        const dur = 2.2;
        const sp = Math.min(1, lane.phaseTime / dur);
        lane.ballVisible = false;
        if (sp < 0.18) {
          const t = sp / 0.18;
          lane.sweeperY = 0.92 - t * 0.81;
          lane.sweeperZ = -17.55;
          lane.tableY = 0.96;
        } else if (sp < 0.50) {
          const t = (sp - 0.18) / 0.32;
          lane.sweeperY = 0.11;
          lane.sweeperZ = -17.55 - t * 2.2;
          lane.tableY = 0.96;
          // Push scattered pins smoothly into the pit
          for (let i = 0; i < lane.pins.length; i++) {
            const np = lane.pins[i]!;
            if (np.z > lane.sweeperZ - 0.11) {
              np.z = lane.sweeperZ - 0.11;
              np.tiltX = -1.42;
            }
            if (np.z < -19.32) {
              np.y = Math.max(-0.45, np.y - dt * 2.6);
              if (np.y <= -0.42) np.visible = false;
            }
          }
        } else if (sp < 0.62) {
          const t = (sp - 0.50) / 0.12;
          lane.sweeperY = 0.11 + t * 0.81;
          lane.sweeperZ = -19.75 + t * 2.2;
          lane.tableY = 0.96;
          for (const np of lane.pins) np.visible = false;
        } else if (sp < 0.84) {
          const t = (sp - 0.62) / 0.22;
          const ease = 1 - Math.pow(1 - t, 2);
          lane.sweeperY = 0.92;
          lane.sweeperZ = -17.55;
          lane.tableY = 0.96 - ease * 0.58;
          const pinLift = Math.max(0, lane.tableY - 0.38);
          for (let i = 0; i < this.rack.length; i++) {
            const p = this.rack[i]!;
            const st = lane.pins[i]!;
            st.x = lane.laneX + p.x;
            st.y = pinLift;
            st.z = p.z;
            st.tiltX = 0;
            st.tiltZ = 0;
            st.visible = true;
          }
        } else {
          const t = (sp - 0.84) / 0.16;
          lane.sweeperY = 0.92;
          lane.sweeperZ = -17.55;
          lane.tableY = 0.38 + t * 0.58;
          this.resetPins(lane);
        }

        if (lane.phaseTime >= dur) {
          lane.phase = 'aiming';
          lane.phaseTime = 0;
          lane.tableY = 0.96;
          lane.npcReaction = 'aiming';
          lane.npcReactionTime = 0;
          const seed = Math.floor(performance.now() * 0.01) + li * 17;
          lane.isStrike = seed % 3 !== 0;
          lane.knockCount = lane.isStrike ? 10 : 7 + (seed % 3);
          lane.aimOffset = ((seed % 5) - 2) * 0.06;
          lane.hookDir = seed % 2 === 0 ? -1 : 1;
          this.resetPins(lane);
        }
      }
    }
  }

  private resetPins(lane: NeighborLaneState): void {
    for (let i = 0; i < this.rack.length; i++) {
      const p = this.rack[i]!;
      const st = lane.pins[i]!;
      st.x = lane.laneX + p.x;
      st.y = 0;
      st.z = p.z;
      st.tiltX = 0;
      st.tiltZ = 0;
      st.visible = true;
    }
  }

  private scatterPins(lane: NeighborLaneState, progress: number, laneIdx: number): void {
    const ease = 1 - (1 - progress) * (1 - progress);
    for (let i = 0; i < this.rack.length; i++) {
      const p = this.rack[i]!;
      const st = lane.pins[i]!;
      if (i >= lane.knockCount) {
        // Remaining standing pin gently wobbles
        st.x = lane.laneX + p.x;
        st.y = 0;
        st.z = p.z;
        st.tiltX = 0;
        st.tiltZ = 0;
        st.visible = true;
        continue;
      }
      const dirX = ((i % 2 === 0 ? 1 : -1) * (0.28 + ((i + laneIdx) % 3) * 0.14));
      const dirZ = -0.35 - (i % 4) * 0.22;
      st.x = lane.laneX + p.x + dirX * ease;
      st.y = Math.max(0.05, Math.sin(ease * Math.PI) * 0.18 + 0.05);
      st.z = p.z + dirZ * ease;
      st.tiltX = -1.42 * ease;
      st.tiltZ = (i % 2 === 0 ? 1 : -1) * 1.15 * ease;
      st.visible = st.z > BOWLING_CONSTANTS.PIT_BACK_Z;
    }
  }
}
