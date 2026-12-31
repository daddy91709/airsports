import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHARACTER_CATALOG, type CharacterId } from '@airsports/protocol';

export type CharacterReaction =
  | 'aiming'
  | 'follow_through'
  | 'watching'
  | 'strike'
  | 'double'
  | 'turkey'
  | 'spare'
  | 'split_spare'
  | 'split'
  | 'gutter'
  | 'open'
  | 'seated_idle'
  | 'seated_cheer'
  | 'standing_cheer'
  | 'dart_aim'
  | 'dart_throw'
  | 'golf_aim'
  | 'golf_swing'
  | 'archery_aim'
  | 'archery_shoot'
  | 'basketball_ready'
  | 'basketball_grab'
  | 'basketball_aim'
  | 'basketball_shoot'
  | 'chambara_idle'
  | 'chambara_guard'
  | 'chambara_slash'
  | 'chambara_stun'
  | 'chambara_fall'
  | 'baseball_ready'
  | 'baseball_swing'
  | 'curling_slide'
  | 'curling_sweep'
  | 'frisbee_aim'
  | 'frisbee_throw'
  | 'boxing_guard'
  | 'boxing_punch_l'
  | 'boxing_punch_r'
  | 'boxing_hit';

export interface CharacterAnchorSpec {
  /** Y offset from hip base (y=0 in body space) to eyes. */
  eyeY: number;
  /** Z protrusion to sit snugly on the front of the food body (+Z face). */
  eyeZ: number;
  /** Half-distance between left and right eyes. */
  eyeSpacing: number;
  /** Rosy cheek Y in body space. */
  cheekY: number;
  /** Rosy cheek half-width X in body space. */
  cheekX: number;
  /** Rosy cheek Z flush with the body front surface. */
  cheekZ: number;
  /** Shoulder attachment Y in body space. */
  shoulderY: number;
  /** Half-width between left & right shoulders (embedded flush into body sides). */
  shoulderX: number;
  /** Hip attachment Y in body space (bottom of food body). */
  hipY: number;
  /** Half-width between left & right hips. */
  hipX: number;
  /** Resting height of body hip base above ground (leg length). */
  legLength: number;
  /** Y offset from hip base (y=0 in body space) to sit the golden champion crown on top of the head. */
  crownY: number;
}

const CHARACTER_ANCHORS: Readonly<Record<CharacterId, CharacterAnchorSpec>> = {
  pizza: {
    eyeY: 0.36,
    eyeZ: 0.118,
    eyeSpacing: 0.088,
    cheekY: 0.295,
    cheekX: 0.115,
    cheekZ: 0.100,
    shoulderY: 0.32,
    shoulderX: 0.155,
    hipY: 0.07,
    hipX: 0.075,
    legLength: 0.34,
    crownY: 0.64,
  },
  burger: {
    eyeY: 0.37,
    eyeZ: 0.286,
    eyeSpacing: 0.105,
    cheekY: 0.305,
    cheekX: 0.145,
    cheekZ: 0.258,
    shoulderY: 0.22,
    shoulderX: 0.27,
    hipY: 0.03,
    hipX: 0.115,
    legLength: 0.33,
    crownY: 0.56,
  },
  nigiri: {
    eyeY: 0.22,
    eyeZ: 0.200,
    eyeSpacing: 0.115,
    cheekY: 0.16,
    cheekX: 0.165,
    cheekZ: 0.180,
    shoulderY: 0.18,
    shoulderX: 0.29,
    hipY: 0.03,
    hipX: 0.13,
    legLength: 0.33,
    crownY: 0.42,
  },
  gyoza: {
    eyeY: 0.25,
    eyeZ: 0.194,
    eyeSpacing: 0.10,
    cheekY: 0.185,
    cheekX: 0.15,
    cheekZ: 0.168,
    shoulderY: 0.21,
    shoulderX: 0.295,
    hipY: 0.03,
    hipX: 0.115,
    legLength: 0.33,
    crownY: 0.50,
  },
  carrot: {
    eyeY: 0.41,
    eyeZ: 0.155,
    eyeSpacing: 0.082,
    cheekY: 0.345,
    cheekX: 0.108,
    cheekZ: 0.108,
    shoulderY: 0.32,
    shoulderX: 0.135,
    hipY: 0.05,
    hipX: 0.068,
    legLength: 0.34,
    crownY: 0.80,
  },
  hotdog: {
    eyeY: 0.42,
    eyeZ: 0.128,
    eyeSpacing: 0.076,
    cheekY: 0.35,
    cheekX: 0.115,
    cheekZ: 0.086,
    shoulderY: 0.30,
    shoulderX: 0.195,
    hipY: 0.04,
    hipX: 0.095,
    legLength: 0.34,
    crownY: 0.63,
  },
  broccoli: {
    eyeY: 0.20,
    eyeZ: 0.132,
    eyeSpacing: 0.072,
    cheekY: 0.138,
    cheekX: 0.095,
    cheekZ: 0.090,
    shoulderY: 0.22,
    shoulderX: 0.13,
    hipY: 0.03,
    hipX: 0.075,
    legLength: 0.33,
    crownY: 0.70,
  },
  onigiri: {
    eyeY: 0.33,
    eyeZ: 0.175,
    eyeSpacing: 0.088,
    cheekY: 0.265,
    cheekX: 0.132,
    cheekZ: 0.159,
    shoulderY: 0.23,
    shoulderX: 0.225,
    hipY: 0.03,
    hipX: 0.105,
    legLength: 0.33,
    crownY: 0.54,
  },
  fries: {
    eyeY: 0.21,
    eyeZ: 0.130,
    eyeSpacing: 0.082,
    cheekY: 0.15,
    cheekX: 0.118,
    cheekZ: 0.130,
    shoulderY: 0.21,
    shoulderX: 0.185,
    hipY: 0.03,
    hipX: 0.085,
    legLength: 0.33,
    crownY: 0.68,
  },
  soda: {
    eyeY: 0.27,
    eyeZ: 0.198,
    eyeSpacing: 0.078,
    cheekY: 0.21,
    cheekX: 0.116,
    cheekZ: 0.155,
    shoulderY: 0.24,
    shoulderX: 0.185,
    hipY: 0.03,
    hipX: 0.09,
    legLength: 0.33,
    crownY: 0.56,
  },
  bacon: {
    eyeY: 0.34,
    eyeZ: 0.088,
    eyeSpacing: 0.072,
    cheekY: 0.28,
    cheekX: 0.105,
    cheekZ: 0.072,
    shoulderY: 0.29,
    shoulderX: 0.148,
    hipY: 0.04,
    hipX: 0.078,
    legLength: 0.34,
    crownY: 0.61,
  },
  tomato: {
    eyeY: 0.24,
    eyeZ: 0.258,
    eyeSpacing: 0.088,
    cheekY: 0.18,
    cheekX: 0.125,
    cheekZ: 0.228,
    shoulderY: 0.20,
    shoulderX: 0.255,
    hipY: 0.03,
    hipX: 0.105,
    legLength: 0.33,
    crownY: 0.48,
  },
  toast: {
    eyeY: 0.30,
    eyeZ: 0.100,
    eyeSpacing: 0.088,
    cheekY: 0.235,
    cheekX: 0.115,
    cheekZ: 0.088,
    shoulderY: 0.23,
    shoulderX: 0.228,
    hipY: 0.04,
    hipX: 0.10,
    legLength: 0.33,
    crownY: 0.50,
  },
  strawberry: {
    eyeY: 0.285,
    eyeZ: 0.228,
    eyeSpacing: 0.084,
    cheekY: 0.220,
    cheekX: 0.112,
    cheekZ: 0.182,
    shoulderY: 0.23,
    shoulderX: 0.216,
    hipY: 0.05,
    hipX: 0.082,
    legLength: 0.33,
    crownY: 0.52,
  },
};

export function getCharacterAnchor(id: CharacterId): CharacterAnchorSpec {
  return CHARACTER_ANCHORS[id] ?? CHARACTER_ANCHORS.pizza;
}

/**
 * Prepares a geometry for vertex-colored merging: non-indexed, normalized attributes
 * (position + normal + color), with optional transform baked in.
 */
function makeColoredPart(
  rawGeo: THREE.BufferGeometry,
  hexColor: string,
  transform?: {
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: [number, number, number];
  },
  preserveSmoothNormals = false,
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  if (transform) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(
      transform.scale?.[0] ?? 1,
      transform.scale?.[1] ?? 1,
      transform.scale?.[2] ?? 1,
    );
    const p = new THREE.Vector3(
      transform.pos?.[0] ?? 0,
      transform.pos?.[1] ?? 0,
      transform.pos?.[2] ?? 0,
    );
    if (transform.rot) {
      q.setFromEuler(new THREE.Euler(transform.rot[0], transform.rot[1], transform.rot[2]));
    }
    m.compose(p, q, s);
    geo.applyMatrix4(m);
  }

  geo.deleteAttribute('uv');
  if (!preserveSmoothNormals || !geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }

  const posAttr = geo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < posAttr.count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge low-poly character parts');
  }
  merged.computeBoundingSphere();
  return merged;
}

function addRosyCheeks(parts: THREE.BufferGeometry[], spec: CharacterAnchorSpec): void {
  for (const side of [-1, 1] as const) {
    parts.push(
      makeColoredPart(new THREE.SphereGeometry(0.03, 7, 5), '#fb7185', {
        pos: [side * spec.cheekX, spec.cheekY, spec.cheekZ],
        scale: [1.15, 0.65, 0.42],
      }),
    );
  }
}

/**
 * Creates a single merged vertex-colored eyeball (white sclera + large dark pupil + cute shine dots)
 * facing local +Z so ALL characters' big eyes render in 1 InstancedMesh draw call.
 */
export function createSharedEyeballGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Glossy white sclera (big expressive cute smooth eyes!)
    makeColoredPart(
      new THREE.SphereGeometry(0.072, 20, 14),
      '#ffffff',
      { scale: [1.0, 1.08, 0.85] },
      true,
    ),
    // Big cute dark pupil
    makeColoredPart(
      new THREE.SphereGeometry(0.048, 20, 14),
      '#0f172a',
      { pos: [0, 0.002, 0.036], scale: [1.0, 1.08, 0.72] },
      true,
    ),
    // Upper-right bright catchlight sparkle
    makeColoredPart(
      new THREE.SphereGeometry(0.017, 10, 8),
      '#ffffff',
      { pos: [0.019, 0.025, 0.063], scale: [1, 1, 0.6] },
      true,
    ),
    // Lower-left secondary tiny sparkle
    makeColoredPart(
      new THREE.SphereGeometry(0.009, 10, 8),
      '#e0f2fe',
      { pos: [-0.016, -0.018, 0.064], scale: [1, 1, 0.6] },
      true,
    ),
  ];
  return mergeParts(parts);
}

/**
 * Creates a smooth stylized royal Golden Crown with 5 prongs and colorful jewel tips
 * to perch on top of the #1 party champion's food character.
 */
export function createGoldenCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Plump gold base ring
    makeColoredPart(
      new THREE.CylinderGeometry(0.112, 0.098, 0.052, 20),
      '#f59e0b',
      { pos: [0, 0.026, 0] },
      true,
    ),
    // Shiny upper gold rim
    makeColoredPart(
      new THREE.TorusGeometry(0.104, 0.014, 10, 22),
      '#facc15',
      { pos: [0, 0.008, 0], rot: [Math.PI / 2, 0, 0] },
      true,
    ),
    // Soft inner velvet cap
    makeColoredPart(
      new THREE.SphereGeometry(0.086, 16, 10),
      '#b91c1c',
      { pos: [0, 0.032, 0], scale: [1, 0.55, 1] },
      true,
    ),
  ];

  const gemColors = ['#ef4444', '#38bdf8', '#22c55e', '#f472b6', '#a78bfa'];
  const prongCount = 5;
  for (let i = 0; i < prongCount; i++) {
    const ang = (i / prongCount) * Math.PI * 2;
    const x = Math.cos(ang) * 0.102;
    const z = Math.sin(ang) * 0.102;
    parts.push(
      makeColoredPart(
        new THREE.ConeGeometry(0.032, 0.085, 12),
        '#facc15',
        { pos: [x, 0.086, z], rot: [Math.sin(ang) * 0.22, 0, -Math.cos(ang) * 0.22] },
        true,
      ),
      makeColoredPart(
        new THREE.SphereGeometry(0.019, 12, 10),
        '#fde047',
        { pos: [x * 1.15, 0.128, z * 1.15] },
        true,
      ),
      // Band jewel
      makeColoredPart(
        new THREE.SphereGeometry(0.014, 10, 8),
        gemColors[i % gemColors.length]!,
        { pos: [Math.cos(ang) * 0.112, 0.028, Math.sin(ang) * 0.112] },
        true,
      ),
    );
  }

  return mergeParts(parts);
}

/**
 * Builds the 12 distinct cute low-poly food character body geometries.
 */
export function createFoodBodyGeometry(id: CharacterId): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const spec = getCharacterAnchor(id);

  switch (id) {
    case 'pizza': {
      // Triangular slice (pointing downward slightly with chunky puffy crust across the top)
      const sliceShape = new THREE.Shape();
      sliceShape.moveTo(0, 0.0);
      sliceShape.lineTo(0.28, 0.54);
      sliceShape.lineTo(-0.28, 0.54);
      sliceShape.closePath();

      // Tomato sauce rim slightly wider at perimeter, thinner in Z so cheese dominates front & back!
      parts.push(
        makeColoredPart(
          new THREE.ExtrudeGeometry(sliceShape, {
            depth: 0.11,
            bevelEnabled: true,
            bevelThickness: 0.012,
            bevelSize: 0.016,
            bevelSegments: 1,
          }),
          '#dc2626',
          { pos: [0, 0.01, -0.055] },
        ),
      );
      // Warm golden melted cheese proud on BOTH front & back faces!
      parts.push(
        makeColoredPart(
          new THREE.ExtrudeGeometry(sliceShape, {
            depth: 0.16,
            bevelEnabled: true,
            bevelThickness: 0.016,
            bevelSize: 0.006,
            bevelSegments: 1,
          }),
          '#facc15',
          { pos: [0, 0.02, -0.08], scale: [0.96, 0.96, 1.0] },
        ),
      );
      // Puffy golden crust across top
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.086, 0.086, 0.62, 8), '#e09a4b', {
          pos: [0, 0.56, 0],
          rot: [0, 0, Math.PI / 2],
        }),
      );
      for (const side of [-1, 1] as const) {
        parts.push(
          makeColoredPart(new THREE.SphereGeometry(0.086, 7, 6), '#d9883b', {
            pos: [side * 0.31, 0.56, 0],
          }),
        );
      }
      // Pepperoni discs proud on BOTH front & back faces (framed cleanly around eyes)
      const peps: Array<[number, number, number]> = [
        [-0.12, 0.46, 0.103],
        [0.12, 0.46, 0.103],
        [0.0, 0.16, 0.103],
        [-0.08, 0.42, -0.103],
        [0.09, 0.32, -0.103],
        [-0.02, 0.18, -0.103],
      ];
      for (const [px, py, pz] of peps) {
        parts.push(
          makeColoredPart(new THREE.CylinderGeometry(0.046, 0.046, 0.022, 8), '#b91c1c', {
            pos: [px, py, pz],
            rot: [Math.PI / 2, 0, 0],
          }),
        );
      }
      // Cute basil leaf accent
      parts.push(
        makeColoredPart(new THREE.OctahedronGeometry(0.036, 0), '#22c55e', {
          pos: [0.09, 0.24, 0.095],
          scale: [1.3, 0.65, 0.35],
          rot: [0, 0, 0.4],
        }),
      );
      break;
    }

    case 'burger': {
      // Bottom bun
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.28, 0.25, 0.11, 10), '#d9843b', {
          pos: [0, 0.06, 0],
        }),
      );
      // Juicy dark grilled patty
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.30, 0.30, 0.11, 10), '#5c2b14', {
          pos: [0, 0.16, 0],
        }),
      );
      // Melted cheddar cheese square peeking out at corners
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.47, 0.032, 0.47), '#facc15', {
          pos: [0, 0.225, 0],
          rot: [0, Math.PI / 4, 0],
        }),
      );
      // Bright green wavy lettuce ring (low-poly ruffled discs)
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        parts.push(
          makeColoredPart(new THREE.DodecahedronGeometry(0.085, 0), '#4ade80', {
            pos: [Math.cos(ang) * 0.24, 0.265, Math.sin(ang) * 0.24],
            scale: [1.15, 0.48, 1.15],
          }),
        );
      }
      // Tomato slice
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 10), '#ef4444', {
          pos: [0, 0.30, 0],
        }),
      );
      // Fluffy domed top bun
      parts.push(
        makeColoredPart(
          new THREE.SphereGeometry(0.295, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
          '#e59849',
          { pos: [0, 0.31, 0], scale: [1.0, 0.85, 1.0] },
        ),
      );
      // Cream sesame seeds on top bun
      const seeds: Array<[number, number, number]> = [
        [-0.1, 0.53, 0.09],
        [0.09, 0.53, 0.10],
        [0.0, 0.555, 0.02],
        [-0.12, 0.51, -0.08],
        [0.11, 0.51, -0.09],
        [0.0, 0.52, -0.14],
      ];
      for (const [sx, sy, sz] of seeds) {
        parts.push(
          makeColoredPart(new THREE.SphereGeometry(0.018, 6, 5), '#fef3c7', {
            pos: [sx, sy, sz],
            scale: [1.4, 0.55, 0.85],
          }),
        );
      }
      break;
    }

    case 'nigiri': {
      // Plump rounded sushi rice pillow
      parts.push(
        makeColoredPart(new THREE.SphereGeometry(0.24, 10, 8), '#f8fafc', {
          pos: [0, 0.16, 0],
          scale: [1.35, 0.72, 0.86],
        }),
      );
      // Draped salmon fillet slab on top
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.68, 0.12, 0.34), '#fb7155', {
          pos: [0, 0.32, 0],
        }),
      );
      // Rounded salmon ends draping gently down the sides
      for (const side of [-1, 1] as const) {
        parts.push(
          makeColoredPart(new THREE.BoxGeometry(0.14, 0.13, 0.33), '#f97358', {
            pos: [side * 0.34, 0.285, 0],
            rot: [0, 0, -side * 0.42],
          }),
        );
      }
      // Subtle pale cream salmon marbling stripes
      for (const sx of [-0.22, 0.0, 0.22]) {
        parts.push(
          makeColoredPart(new THREE.BoxGeometry(0.032, 0.022, 0.355), '#fed7aa', {
            pos: [sx, 0.382, 0],
            rot: [0, 0.25, 0],
          }),
        );
      }
      // Dark green-black nori seaweed band wrapped around the middle
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.14, 0.37, 0.405), '#172e22', {
          pos: [0, 0.205, 0],
        }),
      );
      break;
    }

    case 'gyoza': {
      // Plump half-moon crescent dumpling body
      parts.push(
        makeColoredPart(new THREE.SphereGeometry(0.28, 10, 8), '#fde6c4', {
          pos: [0, 0.21, 0],
          scale: [1.22, 0.86, 0.66],
        }),
      );
      // Golden pan-seared crisp flat base
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.24, 0.26, 0.07, 10), '#d4883b', {
          pos: [0, 0.04, 0],
          scale: [1.2, 1.0, 0.62],
        }),
      );
      // 7 cute crimped pleats arching along the top crest
      for (let i = 0; i < 7; i++) {
        const u = (i / 6) * 2 - 1; // -1..1
        const px = u * 0.27;
        const py = 0.425 - u * u * 0.14;
        const rz = -u * 0.65;
        parts.push(
          makeColoredPart(new THREE.BoxGeometry(0.075, 0.09, 0.055), '#fef3dc', {
            pos: [px, py, (i % 2 === 0 ? 1 : -1) * 0.015],
            rot: [0, (i % 2 === 0 ? 1 : -1) * 0.25, rz],
          }),
        );
      }
      break;
    }

    case 'carrot': {
      // Chunky tapered orange carrot (wider at top, tapered at bottom)
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.19, 0.085, 0.56, 8), '#f97316', {
          pos: [0, 0.29, 0],
        }),
      );
      // Rounded carrot shoulder cap
      parts.push(
        makeColoredPart(new THREE.SphereGeometry(0.19, 8, 6), '#fb923c', {
          pos: [0, 0.56, 0],
          scale: [1.0, 0.45, 1.0],
        }),
      );
      // Darker orange subtle horizontal carrot crease rings
      for (const [cy, cr] of [
        [0.18, 0.125],
        [0.31, 0.155],
        [0.46, 0.182],
      ] as const) {
        parts.push(
          makeColoredPart(new THREE.CylinderGeometry(cr, cr, 0.018, 8), '#ea580c', {
            pos: [0, cy, 0],
          }),
        );
      }
      // Fluffy leafy green stem tuft on top
      const leaves: Array<[number, number, number, number, string]> = [
        [0, 0.72, 0, 0, '#22c55e'],
        [-0.08, 0.69, 0.03, 0.42, '#16a34a'],
        [0.08, 0.69, 0.03, -0.42, '#22c55e'],
        [-0.05, 0.68, -0.06, 0.28, '#15803d'],
        [0.05, 0.68, -0.06, -0.28, '#16a34a'],
      ];
      for (const [lx, ly, lz, rz, col] of leaves) {
        parts.push(
          makeColoredPart(new THREE.ConeGeometry(0.052, 0.22, 5), col, {
            pos: [lx, ly, lz],
            rot: [0, 0, rz],
          }),
        );
      }
      break;
    }

    case 'hotdog': {
      // Left & right soft warm split bun halves
      for (const side of [-1, 1] as const) {
        parts.push(
          makeColoredPart(new THREE.CapsuleGeometry(0.105, 0.36, 4, 8), '#e6a15c', {
            pos: [side * 0.115, 0.31, -0.02],
          }),
        );
      }
      // Bun back connector
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.22, 0.44, 0.12), '#d9914b', {
          pos: [0, 0.31, -0.08],
        }),
      );
      // Plump glossy reddish-brown sausage nestled cleanly in the center
      parts.push(
        makeColoredPart(new THREE.CapsuleGeometry(0.092, 0.44, 5, 10), '#c24136', {
          pos: [0, 0.33, 0.055],
        }),
      );
      // Cheerful zig-zag yellow mustard squiggle down the lower front (below eyes)
      for (let i = 0; i < 4; i++) {
        const y = 0.11 + i * 0.068;
        const x = (i % 2 === 0 ? -1 : 1) * 0.026;
        parts.push(
          makeColoredPart(new THREE.BoxGeometry(0.072, 0.022, 0.026), '#facc15', {
            pos: [x, y, 0.146],
            rot: [0, 0, (i % 2 === 0 ? 1 : -1) * 0.45],
          }),
        );
      }
      break;
    }

    case 'broccoli': {
      // Sturdy pale-green low-poly broccoli stalk
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.145, 0.115, 0.32, 8), '#86efac', {
          pos: [0, 0.17, 0],
        }),
      );
      // Subtle stalk branches
      for (const side of [-1, 1] as const) {
        parts.push(
          makeColoredPart(new THREE.CylinderGeometry(0.06, 0.075, 0.15, 6), '#4ade80', {
            pos: [side * 0.11, 0.29, 0],
            rot: [0, 0, -side * 0.48],
          }),
        );
      }
      // Lush fluffy low-poly crown of broccoli florets (faceted icosahedrons)
      const florets: Array<[number, number, number, number, string]> = [
        [0, 0.46, 0, 0.18, '#16a34a'],
        [-0.17, 0.41, 0.05, 0.145, '#22c55e'],
        [0.17, 0.41, 0.05, 0.145, '#15803d'],
        [-0.12, 0.44, -0.11, 0.135, '#15803d'],
        [0.12, 0.44, -0.11, 0.135, '#22c55e'],
        [0, 0.56, 0.04, 0.14, '#22c55e'],
        [0, 0.41, 0.13, 0.125, '#16a34a'],
        [0, 0.40, -0.14, 0.13, '#166534'],
      ];
      for (const [fx, fy, fz, fr, col] of florets) {
        parts.push(
          makeColoredPart(new THREE.IcosahedronGeometry(fr, 0), col, {
            pos: [fx, fy, fz],
          }),
        );
      }
      break;
    }

    case 'onigiri': {
      // Chunky rounded triangle sushi rice ball
      const tri = new THREE.Shape();
      tri.moveTo(-0.26, 0.02);
      tri.quadraticCurveTo(0, -0.02, 0.26, 0.02);
      tri.quadraticCurveTo(0.30, 0.08, 0.24, 0.20);
      tri.lineTo(0.06, 0.50);
      tri.quadraticCurveTo(0, 0.58, -0.06, 0.50);
      tri.lineTo(-0.24, 0.20);
      tri.quadraticCurveTo(-0.30, 0.08, -0.26, 0.02);

      parts.push(
        makeColoredPart(
          new THREE.ExtrudeGeometry(tri, {
            depth: 0.22,
            bevelEnabled: true,
            bevelThickness: 0.045,
            bevelSize: 0.032,
            bevelSegments: 2,
          }),
          '#f8fafc',
          { pos: [0, 0.02, -0.11] },
        ),
      );
      // Crisp dark-green nori seaweed wrapper at bottom center
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.24, 0.20, 0.325), '#152e22', {
          pos: [0, 0.105, 0],
        }),
      );
      break;
    }

    case 'fries': {
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.32, 0.36, 0.22), '#dc2626', {
          pos: [0, 0.19, 0],
        }),
      );
      for (const fx of [-0.11, -0.04, 0.03, 0.10]) {
        parts.push(
          makeColoredPart(new THREE.BoxGeometry(0.05, 0.28, 0.05), '#facc15', {
            pos: [fx, 0.44, 0],
            rot: [0, 0, -fx * 1.1],
          }),
        );
      }
      break;
    }

    case 'soda': {
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.21, 0.155, 0.46, 14), '#f8fafc', {
          pos: [0, 0.235, 0],
        }),
      );
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.228, 0.228, 0.038, 14), '#e2e8f0', {
          pos: [0, 0.475, 0],
        }),
      );
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.02, 0.02, 0.20, 8), '#ef4444', {
          pos: [0.03, 0.57, 0],
          rot: [0, 0, -0.25],
        }),
      );
      break;
    }

    case 'bacon': {
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.30, 0.58, 0.075), '#b91c1c', {
          pos: [0, 0.30, 0.02],
        }),
      );
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.06, 0.54, 0.082), '#fef3c7', {
          pos: [-0.06, 0.30, 0.02],
        }),
      );
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.055, 0.54, 0.082), '#fde68a', {
          pos: [0.07, 0.30, 0.02],
        }),
      );
      break;
    }

    case 'tomato': {
      parts.push(
        makeColoredPart(new THREE.SphereGeometry(0.25, 14, 10), '#ef4444', {
          pos: [0, 0.21, 0],
          scale: [1.06, 0.84, 1.06],
        }),
      );
      parts.push(
        makeColoredPart(new THREE.CylinderGeometry(0.02, 0.025, 0.12, 8), '#15803d', {
          pos: [0, 0.45, 0],
        }),
      );
      break;
    }

    case 'toast': {
      parts.push(
        makeColoredPart(new THREE.BoxGeometry(0.42, 0.42, 0.16), '#b45309', { pos: [0, 0.24, 0] }),
        makeColoredPart(new THREE.BoxGeometry(0.35, 0.35, 0.175), '#f5deb3', { pos: [0, 0.24, 0] }),
        makeColoredPart(new THREE.BoxGeometry(0.46, 0.34, 0.04), '#fb7185', { pos: [0, 0.25, 0.008] }),
        makeColoredPart(new THREE.BoxGeometry(0.44, 0.32, 0.035), '#facc15', {
          pos: [0, 0.22, -0.008],
          rot: [0, 0, 0.14],
        }),
      );
      break;
    }

    case 'strawberry': {
      parts.push(
        makeColoredPart(new THREE.ConeGeometry(0.23, 0.44, 14), '#ef4444', {
          pos: [0, 0.23, 0],
          rot: [Math.PI, 0, 0],
        }),
        makeColoredPart(new THREE.CylinderGeometry(0.14, 0.03, 0.06, 7), '#22c55e', { pos: [0, 0.45, 0] }),
      );
      break;
    }
  }

  addRosyCheeks(parts, spec);
  return mergeParts(parts);
}

export interface LimbSegmentPose {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
}

export interface CharacterFrameOutput {
  bodyPos: THREE.Vector3;
  bodyQuat: THREE.Quaternion;
  bodyScale: THREE.Vector3;
  leftEyePos: THREE.Vector3;
  leftEyeQuat: THREE.Quaternion;
  leftEyeScale: THREE.Vector3;
  rightEyePos: THREE.Vector3;
  rightEyeQuat: THREE.Quaternion;
  rightEyeScale: THREE.Vector3;
  /** 8 stylized black limb segments: L/R upper+lower arm, L/R upper+lower leg. */
  segments: LimbSegmentPose[];
  /** 4 black extremities: L hand, R hand, L foot, R foot. */
  extremities: Array<{ pos: THREE.Vector3; scale: THREE.Vector3 }>;
  /** Exact world position of the right hand (used to hold the bowling ball during aiming). */
  rightHandWorld: THREE.Vector3;
}

export interface CharacterAnimParams {
  characterId: CharacterId;
  rootX: number;
  rootY: number;
  rootZ: number;
  /** Base facing yaw in radians (0 = +Z toward camera, Math.PI = -Z toward pins). */
  baseYaw: number;
  reaction: CharacterReaction;
  /** Seconds elapsed in the current reaction. */
  reactionTime: number;
  /** Continuous global clock for idle breathing & blinks. */
  clock: number;
  /** 0..1 backswing progress while aiming. */
  swingProgress: number;
  /** Deterministic phase offset per NPC so they don't move identically. */
  seedOffset: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpVec = new THREE.Vector3();

function allocOutput(): CharacterFrameOutput {
  const segments: LimbSegmentPose[] = [];
  for (let i = 0; i < 8; i++) {
    segments.push({
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      radius: 0.026,
    });
  }
  const extremities: Array<{ pos: THREE.Vector3; scale: THREE.Vector3 }> = [];
  for (let i = 0; i < 4; i++) {
    extremities.push({ pos: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1) });
  }
  return {
    bodyPos: new THREE.Vector3(),
    bodyQuat: new THREE.Quaternion(),
    bodyScale: new THREE.Vector3(1, 1, 1),
    leftEyePos: new THREE.Vector3(),
    leftEyeQuat: new THREE.Quaternion(),
    leftEyeScale: new THREE.Vector3(1, 1, 1),
    rightEyePos: new THREE.Vector3(),
    rightEyeQuat: new THREE.Quaternion(),
    rightEyeScale: new THREE.Vector3(1, 1, 1),
    segments,
    extremities,
    rightHandWorld: new THREE.Vector3(),
  };
}

/**
 * Computes full procedural pose (body, expressive eyes, 8 articulated black limb segments,
 * 4 black hands/feet) with zero per-frame allocations when reusing `out`.
 */
export class CharacterPoseSolver {
  private readonly lShoulder = new THREE.Vector3();
  private readonly rShoulder = new THREE.Vector3();
  private readonly lElbow = new THREE.Vector3();
  private readonly rElbow = new THREE.Vector3();
  private readonly lHand = new THREE.Vector3();
  private readonly rHand = new THREE.Vector3();
  private readonly lHip = new THREE.Vector3();
  private readonly rHip = new THREE.Vector3();
  private readonly lKnee = new THREE.Vector3();
  private readonly rKnee = new THREE.Vector3();
  private readonly lFoot = new THREE.Vector3();
  private readonly rFoot = new THREE.Vector3();

  public createOutput(): CharacterFrameOutput {
    return allocOutput();
  }

  public solve(p: CharacterAnimParams, out: CharacterFrameOutput): void {
    const spec = getCharacterAnchor(p.characterId);
    const t = p.reactionTime;
    const clk = p.clock + p.seedOffset;

    // Defaults in character-local space (+Z = character front, +Y = up, +X = character's left)
    let bodyY = spec.legLength;
    let bodyOffsetX = 0;
    let bodyOffsetZ = 0;
    let pitch = 0;
    let yaw = p.baseYaw;
    let roll = 0;
    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;

    // Eye expression modifiers
    let eyeScaleX = 1;
    let eyeScaleY = 1;
    // Periodic cute blink
    const blinkCycle = (clk * 0.42) % 1;
    if (blinkCycle > 0.965 && p.reaction !== 'split') {
      eyeScaleY = 0.14;
    }

    // Arm angles in character-local space:
    // shoulder pitch: 0 = down, +PI/2 = forward (+Z), -PI/2 = backward (-Z), +PI = straight up
    // flare: outward splay in X
    let lArmPitch = 0.18;
    let lArmFlare = 0.35;
    let lElbowBend = 0.25;

    let rArmPitch = 0.22;
    let rArmFlare = 0.35;
    let rElbowBend = 0.25;

    // Leg angles & seated flag
    let lLegPitch = 0;
    let rLegPitch = 0;
    let lKneeBend = 0.08;
    let rKneeBend = 0.08;
    let seated = false;

    switch (p.reaction) {
      case 'aiming': {
        const breathe = Math.sin(clk * 3.1) * 0.015;
        const sw = p.swingProgress; // 0..1
        bodyY = spec.legLength - 0.03 * sw + breathe;
        pitch = 0.12 + sw * 0.24; // Lean forward slightly as backswing builds
        roll = -0.05 - sw * 0.06;

        // Right arm (local -X side of character) holds and swings the bowling ball!
        // When facing down lane (-Z), character's +Z is down lane.
        // At sw=0: ball held gently forward (+Z). As sw->1: arm swings smoothly backward (-Z)!
        rArmPitch = 0.72 - sw * 1.65;
        rArmFlare = 0.18;
        rElbowBend = 0.15 + (1 - sw) * 0.22;

        // Left arm out to the side for cute bowling balance
        lArmPitch = -0.15 - sw * 0.35;
        lArmFlare = 0.75 + sw * 0.3;
        lElbowBend = 0.2;

        // Slight athletic bowling stance
        lLegPitch = 0.16;
        rLegPitch = -0.18;
        lKneeBend = 0.22;
        rKneeBend = 0.2;
        break;
      }

      case 'follow_through': {
        const f = Math.min(1, t / 0.35);
        const ease = 1 - (1 - f) * (1 - f);
        bodyY = spec.legLength - 0.05 * ease;
        bodyOffsetZ = 0.24 * ease; // Step forward in local +Z (toward foul line)
        pitch = 0.26 * ease;
        roll = 0.08 * ease;

        // Right arm sweeps high forward-up in classic bowling follow-through!
        rArmPitch = -0.5 + ease * 2.45;
        rArmFlare = 0.15;
        rElbowBend = 0.15;

        // Left arm trails back for counterbalance
        lArmPitch = -0.85 * ease;
        lArmFlare = 0.85;
        lElbowBend = 0.15;

        // Front knee bends, back leg kicks gracefully behind
        lLegPitch = 0.35 * ease;
        lKneeBend = 0.45 * ease;
        rLegPitch = -0.62 * ease;
        rKneeBend = 0.35 * ease;
        break;
      }

      case 'watching': {
        // Eagerly leaning forward watching the ball curve toward the pins
        const bob = Math.sin(clk * 7.5) * 0.025;
        bodyY = spec.legLength - 0.03 + bob;
        bodyOffsetZ = 0.20;
        pitch = 0.22;
        roll = Math.sin(clk * 4.2) * 0.14; // Body-english leaning with the ball!
        lArmPitch = 0.55;
        lArmFlare = 0.55;
        lElbowBend = 0.65;
        rArmPitch = 0.55;
        rArmFlare = 0.55;
        rElbowBend = 0.65;
        lLegPitch = 0.18;
        rLegPitch = -0.18;
        lKneeBend = 0.28;
        rKneeBend = 0.25;
        break;
      }

      case 'strike': {
        // Joyful front-facing jump + celebratory 360 spin + both black arms pumped high!
        const jumpPhase = (t * 2.2) % 1;
        const hop = Math.sin(jumpPhase * Math.PI);
        bodyY = spec.legLength + hop * 0.24;
        // Brief joyful front-facing beat first so camera cut immediately catches the smiling face, then 360 spin!
        const spinFrac = Math.max(0, Math.min(1, (t - 0.35) / 0.45));
        yaw = p.baseYaw + spinFrac * Math.PI * 2;
        scaleY = 1 + hop * 0.1 - (1 - hop) * 0.05;
        scaleX = 1 / Math.sqrt(scaleY);
        scaleZ = scaleX;
        roll = Math.sin(t * 10) * 0.1;

        // Victory V-arms pumping skyward!
        const pump = Math.sin(t * 14) * 0.22;
        lArmPitch = 2.75 + pump;
        rArmPitch = 2.75 - pump;
        lArmFlare = 0.55;
        rArmFlare = 0.55;
        lElbowBend = 0.2;
        rElbowBend = 0.2;

        // Happy tucked legs in air
        lLegPitch = -hop * 0.35;
        rLegPitch = hop * 0.25;
        lKneeBend = 0.15 + hop * 0.5;
        rKneeBend = 0.15 + hop * 0.5;

        eyeScaleX = 1.15;
        eyeScaleY = 0.55; // Happy squint eyes!
        break;
      }

      case 'double':
      case 'turkey': {
        // Super hype rapid double-jump + alternating disco fist-pumps + shimmy!
        const speed = p.reaction === 'turkey' ? 3.0 : 2.5;
        const hop = Math.abs(Math.sin(t * Math.PI * speed));
        bodyY = spec.legLength + hop * (p.reaction === 'turkey' ? 0.28 : 0.24);
        yaw = p.baseYaw + Math.sin(t * 7.5) * 0.35;
        roll = Math.sin(t * 12) * 0.18;
        scaleY = 1 + hop * 0.12;
        scaleX = 1 / Math.sqrt(scaleY);
        scaleZ = scaleX;

        const disco = Math.sin(t * 14);
        lArmPitch = disco > 0 ? 2.85 : 0.65;
        rArmPitch = disco > 0 ? 0.65 : 2.85;
        lArmFlare = 0.62;
        rArmFlare = 0.62;
        lElbowBend = disco > 0 ? 0.15 : 0.75;
        rElbowBend = disco > 0 ? 0.75 : 0.15;

        lLegPitch = Math.sin(t * 14) * 0.35;
        rLegPitch = -Math.sin(t * 14) * 0.35;
        lKneeBend = 0.3 + hop * 0.4;
        rKneeBend = 0.3 + hop * 0.4;

        eyeScaleX = 1.22;
        eyeScaleY = 0.58;
        break;
      }

      case 'spare': {
        // Confident double fist-pump & happy side-to-side victory wiggle
        const beat = Math.abs(Math.sin(t * 6.5));
        bodyY = spec.legLength + beat * 0.14;
        roll = Math.sin(t * 8.0) * 0.15;
        pitch = -0.08 * beat;

        lArmPitch = 2.05 + beat * 0.65;
        rArmPitch = 2.05 + beat * 0.65;
        lArmFlare = 0.48;
        rArmFlare = 0.48;
        lElbowBend = 0.75 - beat * 0.45;
        rElbowBend = 0.75 - beat * 0.45;

        lLegPitch = Math.sin(t * 8.0) * 0.18;
        rLegPitch = -Math.sin(t * 8.0) * 0.18;
        lKneeBend = 0.18;
        rKneeBend = 0.18;

        eyeScaleX = 1.12;
        eyeScaleY = 0.62;
        break;
      }

      case 'split_spare': {
        // Epic leap + triumphant backflip + windmill celebration arms!
        const hop = Math.abs(Math.sin(t * Math.PI * 2.1));
        bodyY = spec.legLength + hop * 0.34;
        const flipFrac = Math.min(1, t / 0.62);
        pitch = -flipFrac * Math.PI * 2; // Full celebratory backflip!
        yaw = p.baseYaw + Math.sin(t * 8) * 0.25;
        scaleY = 1 + hop * 0.12;
        scaleX = 1 / Math.sqrt(scaleY);
        scaleZ = scaleX;

        // Windmill arms
        lArmPitch = t * 12;
        rArmPitch = t * 12 + Math.PI;
        lArmFlare = 0.7;
        rArmFlare = 0.7;
        lElbowBend = 0.15;
        rElbowBend = 0.15;

        lKneeBend = 0.55 * hop;
        rKneeBend = 0.55 * hop;

        eyeScaleX = 1.25;
        eyeScaleY = 0.52;
        break;
      }

      case 'split': {
        // Comical shocked freeze! Both black hands gripping head, nervous shiver, huge wide eyes!
        const shiver = Math.sin(t * 36) * 0.025;
        bodyOffsetX = shiver;
        bodyY = spec.legLength - 0.04;
        pitch = -0.08;
        roll = Math.sin(t * 28) * 0.06;

        // Hands up to sides of head ("Home Alone" shock!)
        lArmPitch = 1.95;
        rArmPitch = 1.95;
        lArmFlare = 0.55;
        rArmFlare = 0.55;
        lElbowBend = 1.35;
        rElbowBend = 1.35;

        lKneeBend = 0.25;
        rKneeBend = 0.25;

        // Huge shocked eyes!
        eyeScaleX = 1.35;
        eyeScaleY = 1.35;
        break;
      }

      case 'gutter': {
        // Dramatic slump forward, hands covering face (facepalm!), slow sad head shake
        const slump = Math.min(1, t / 0.35);
        bodyY = spec.legLength - 0.08 * slump;
        pitch = 0.38 * slump;
        yaw = p.baseYaw + Math.sin(t * 5.2) * 0.26 * slump;
        roll = Math.sin(t * 3.5) * 0.08;

        // Hands slapped up to face (double facepalm!)
        lArmPitch = 1.65 * slump;
        rArmPitch = 1.65 * slump;
        lArmFlare = -0.18;
        rArmFlare = -0.18;
        lElbowBend = 1.42 * slump;
        rElbowBend = 1.42 * slump;

        lKneeBend = 0.32 * slump;
        rKneeBend = 0.32 * slump;

        eyeScaleX = 0.92;
        eyeScaleY = 0.42; // Sad droopy eyes
        break;
      }

      case 'open': {
        // Friendly polite bounce & cute little clap
        const bounce = Math.abs(Math.sin(t * 6.0));
        bodyY = spec.legLength + bounce * 0.08;
        const clap = Math.sin(t * 14) * 0.28;
        lArmPitch = 1.15;
        rArmPitch = 1.15;
        lArmFlare = -0.25 + clap;
        rArmFlare = -0.25 + clap;
        lElbowBend = 0.75;
        rElbowBend = 0.75;
        break;
      }

      case 'seated_idle': {
        seated = true;
        bodyY = 0.46 + Math.sin(clk * 2.4) * 0.014;
        roll = Math.sin(clk * 1.4) * 0.06;
        yaw = p.baseYaw + Math.sin(clk * 0.9) * 0.22;
        lArmPitch = 0.35;
        rArmPitch = 0.35 + Math.sin(clk * 2.8) * 0.25;
        lArmFlare = 0.25;
        rArmFlare = 0.25;
        lElbowBend = 0.55;
        rElbowBend = 0.55;
        // Seated dangling/resting legs
        lLegPitch = 1.38;
        rLegPitch = 1.38;
        lKneeBend = 1.25 + Math.sin(clk * 3.2) * 0.14;
        rKneeBend = 1.25 - Math.sin(clk * 3.2) * 0.14;
        break;
      }

      case 'seated_cheer': {
        seated = true;
        const hop = Math.abs(Math.sin(clk * 8.5));
        bodyY = 0.48 + hop * 0.11;
        roll = Math.sin(clk * 9) * 0.14;
        lArmPitch = 2.65 + Math.sin(clk * 14) * 0.25;
        rArmPitch = 2.65 - Math.sin(clk * 14) * 0.25;
        lArmFlare = 0.55;
        rArmFlare = 0.55;
        lElbowBend = 0.2;
        rElbowBend = 0.2;
        lLegPitch = 1.42;
        rLegPitch = 1.42;
        lKneeBend = 1.05 + hop * 0.3;
        rKneeBend = 1.05 + hop * 0.3;
        eyeScaleX = 1.15;
        eyeScaleY = 0.58;
        break;
      }

      case 'dart_aim': {
        // Steady focused stance holding dart near eye level ready to flick
        const breath = Math.sin(clk * 2.2) * 0.012;
        bodyY = spec.legLength + breath;
        pitch = 0.06;
        rArmPitch = 1.68 + breath * 0.8;
        rArmFlare = 0.08;
        rElbowBend = 1.15;
        lArmPitch = 0.25;
        lArmFlare = 0.32;
        lElbowBend = 0.55;
        lLegPitch = 0.14;
        rLegPitch = -0.14;
        lKneeBend = 0.18;
        rKneeBend = 0.18;
        eyeScaleX = 1.08;
        eyeScaleY = 0.94;
        break;
      }

      case 'dart_throw': {
        // Crisp wrist flick release extending right arm straight toward the board!
        const f = Math.min(1, t / 0.22);
        const ease = 1 - Math.pow(1 - f, 2);
        bodyY = spec.legLength - 0.02 * ease;
        bodyOffsetZ = 0.12 * ease;
        pitch = 0.14 * ease;
        rArmPitch = 1.68 + 0.08 * ease;
        rArmFlare = 0.05;
        rElbowBend = 1.15 - 1.05 * ease;
        lArmPitch = -0.35 * ease;
        lArmFlare = 0.5;
        lElbowBend = 0.35;
        lLegPitch = 0.22 * ease;
        rLegPitch = -0.26 * ease;
        lKneeBend = 0.28 * ease;
        rKneeBend = 0.2 * ease;
        break;
      }

      case 'golf_aim': {
        // Athletic bent-over putting stance, both hands gripping putter in front
        const sw = Math.max(0, Math.min(1, p.swingProgress));
        bodyY = spec.legLength - 0.05;
        pitch = 0.26;
        const puttSwing = sw > 0.01 ? -0.45 * sw : Math.sin(clk * 2.0) * 0.04;
        lArmPitch = 0.88 + puttSwing;
        rArmPitch = 0.88 + puttSwing;
        lArmFlare = -0.26;
        rArmFlare = -0.26;
        lElbowBend = 0.22;
        rElbowBend = 0.22;
        lLegPitch = 0.14;
        rLegPitch = 0.14;
        lKneeBend = 0.30;
        rKneeBend = 0.30;
        break;
      }

      case 'golf_swing': {
        // Pendulum follow-through lifting putter forward toward the cup
        const f = Math.min(1, t / 0.32);
        const ease = 1 - Math.pow(1 - f, 2);
        bodyY = spec.legLength - 0.04;
        pitch = 0.20;
        const arc = -0.45 + 1.15 * ease;
        lArmPitch = 0.88 + arc;
        rArmPitch = 0.88 + arc;
        lArmFlare = -0.22;
        rArmFlare = -0.22;
        lElbowBend = 0.18;
        rElbowBend = 0.18;
        lLegPitch = 0.12;
        rLegPitch = 0.12;
        lKneeBend = 0.26;
        rKneeBend = 0.26;
        break;
      }

      case 'archery_aim': {
        // Side-facing archer stance: left arm holds bow extended forward, right arm draws string back
        const draw = Math.max(0, Math.min(1, p.swingProgress));
        bodyY = spec.legLength - 0.02;
        yaw = p.baseYaw + 0.28;
        pitch = -0.02;
        lArmPitch = 1.48;
        lArmFlare = -0.08;
        lElbowBend = 0.08;
        rArmPitch = 1.42 - draw * 0.16;
        rArmFlare = 0.22 + draw * 0.32;
        rElbowBend = 0.65 + draw * 0.85;
        lLegPitch = 0.06;
        rLegPitch = -0.06;
        lKneeBend = 0.12;
        rKneeBend = 0.12;
        break;
      }

      case 'archery_shoot': {
        // Clean release follow-through: drawing hand snaps gently back by cheek
        const f = Math.min(1, t / 0.35);
        bodyY = spec.legLength - 0.01;
        yaw = p.baseYaw + 0.32;
        lArmPitch = 1.50;
        lArmFlare = -0.06;
        lElbowBend = 0.08;
        rArmPitch = 1.24 - f * 0.25;
        rArmFlare = 0.58 + f * 0.18;
        rElbowBend = 1.25;
        lLegPitch = 0.05;
        rLegPitch = -0.05;
        break;
      }

      case 'basketball_ready': {
        const bounce = Math.sin(clk * 3.8) * 0.02;
        bodyY = spec.legLength - 0.02 + bounce;
        pitch = 0.04;
        lArmPitch = 0.35;
        rArmPitch = 0.35;
        lArmFlare = 0.22;
        rArmFlare = 0.22;
        lElbowBend = 0.42;
        rElbowBend = 0.42;
        lKneeBend = 0.16;
        rKneeBend = 0.16;
        break;
      }

      case 'basketball_grab': {
        const u = Math.max(0, Math.min(1, t / 0.28));
        const reach = Math.sin(u * Math.PI);
        bodyY = spec.legLength - reach * 0.12;
        pitch = reach * 0.28;
        yaw = p.baseYaw - reach * 0.82;
        lArmPitch = u < 0.45 ? 1.15 - reach * 0.2 : 1.15 + ((u - 0.45) / 0.55) * 0.7;
        rArmPitch = u < 0.45 ? 1.1 - reach * 0.28 : 1.1 + ((u - 0.45) / 0.55) * 0.75;
        lArmFlare = -0.18;
        rArmFlare = -0.05;
        lElbowBend = 0.35 + u * 0.2;
        rElbowBend = 0.28 + u * 0.26;
        lKneeBend = 0.18 + reach * 0.26;
        rKneeBend = 0.18 + reach * 0.26;
        break;
      }

      case 'basketball_aim': {
        const ch = Math.max(0, Math.min(1, p.swingProgress));
        bodyY = spec.legLength - ch * 0.08;
        pitch = 0.06 - ch * 0.08;
        lArmPitch = 1.65 + ch * 0.65;
        rArmPitch = 1.65 + ch * 0.65;
        lArmFlare = -0.22;
        rArmFlare = -0.22;
        lElbowBend = 0.55;
        rElbowBend = 0.55;
        lKneeBend = 0.14 + ch * 0.35;
        rKneeBend = 0.14 + ch * 0.35;
        break;
      }

      case 'basketball_shoot': {
        const f = Math.min(1, t / 0.32);
        const hop = Math.sin(Math.min(1, t / 0.45) * Math.PI) * 0.22;
        bodyY = spec.legLength + hop;
        pitch = -0.06;
        lArmPitch = 2.45 + f * 0.25;
        rArmPitch = 2.55 + f * 0.25;
        lArmFlare = -0.14;
        rArmFlare = -0.14;
        lElbowBend = 0.12;
        rElbowBend = 0.08;
        break;
      }

      case 'chambara_idle': {
        const bounce = Math.sin(clk * 4.5 + p.seedOffset) * 0.025;
        bodyY = spec.legLength - 0.04 + bounce;
        pitch = 0.08;
        yaw = p.baseYaw - 0.18;
        rArmPitch = 1.25 + Math.sin(clk * 3.8) * 0.08;
        rArmFlare = -0.12;
        rElbowBend = 0.42;
        lArmPitch = 0.7;
        lArmFlare = 0.35;
        lElbowBend = 0.55;
        lKneeBend = 0.22;
        rKneeBend = 0.22;
        break;
      }

      case 'chambara_guard': {
        bodyY = spec.legLength - 0.07;
        pitch = 0.14;
        yaw = p.baseYaw - 0.25;
        rArmPitch = 1.75;
        rArmFlare = -0.45;
        rElbowBend = 0.85;
        lArmPitch = 1.35;
        lArmFlare = -0.28;
        lElbowBend = 0.72;
        lKneeBend = 0.32;
        rKneeBend = 0.32;
        break;
      }

      case 'chambara_slash': {
        const f = Math.min(1, t / 0.22);
        bodyY = spec.legLength - 0.03 + Math.sin(f * Math.PI) * 0.08;
        pitch = 0.22 * f;
        yaw = p.baseYaw - 0.35 + f * 0.85;
        rArmPitch = 2.15 - f * 1.35;
        rArmFlare = -0.1 + f * 0.48;
        rElbowBend = 0.22;
        lArmPitch = 0.55;
        lArmFlare = 0.52;
        lElbowBend = 0.35;
        lKneeBend = 0.28;
        rKneeBend = 0.15;
        break;
      }

      case 'chambara_stun': {
        const wob = Math.sin(clk * 18) * 0.24;
        bodyY = spec.legLength - 0.04;
        pitch = -0.26;
        roll = wob;
        lArmPitch = 1.9 + wob * 0.4;
        rArmPitch = 1.9 - wob * 0.4;
        lArmFlare = 0.65;
        rArmFlare = 0.65;
        lElbowBend = 0.2;
        rElbowBend = 0.2;
        break;
      }

      case 'chambara_fall': {
        bodyY = spec.legLength;
        pitch = -0.75;
        roll = Math.sin(clk * 16) * 0.55;
        lArmPitch = 2.6 + Math.sin(clk * 22) * 0.35;
        rArmPitch = 2.6 - Math.sin(clk * 22) * 0.35;
        lArmFlare = 0.7;
        rArmFlare = 0.7;
        lLegPitch = 0.55;
        rLegPitch = -0.45;
        break;
      }

      case 'baseball_ready': {
        const waggle = Math.sin(clk * 5.2) * 0.1;
        bodyY = spec.legLength - 0.05;
        pitch = 0.08;
        yaw = p.baseYaw - 0.55;
        rArmPitch = 1.95 + waggle;
        rArmFlare = -0.25;
        rElbowBend = 0.85;
        lArmPitch = 1.7 + waggle;
        lArmFlare = -0.35;
        lElbowBend = 0.75;
        lKneeBend = 0.25;
        rKneeBend = 0.25;
        break;
      }

      case 'baseball_swing': {
        const f = Math.min(1, t / 0.24);
        bodyY = spec.legLength - 0.03;
        pitch = 0.12;
        yaw = p.baseYaw - 0.55 + f * 1.45;
        rArmPitch = 1.65 - f * 0.35;
        rArmFlare = 0.45 * f;
        rElbowBend = 0.22;
        lArmPitch = 1.55;
        lArmFlare = -0.15;
        lElbowBend = 0.3;
        break;
      }

      case 'curling_slide': {
        const ch = Math.max(0, Math.min(1, p.swingProgress));
        bodyY = spec.legLength - 0.12 - ch * 0.04;
        pitch = 0.26;
        rArmPitch = 0.95 + ch * 0.3;
        rArmFlare = -0.12;
        rElbowBend = 0.15;
        lArmPitch = 0.35;
        lArmFlare = 0.45;
        lKneeBend = 0.55;
        rKneeBend = 0.32;
        lLegPitch = 0.42;
        rLegPitch = -0.52;
        break;
      }

      case 'curling_sweep': {
        const scrub = Math.sin(clk * 26) * 0.38;
        bodyY = spec.legLength - 0.06;
        pitch = 0.22;
        yaw = p.baseYaw + scrub * 0.35;
        rArmPitch = 1.15 + scrub * 0.25;
        lArmPitch = 1.15 - scrub * 0.25;
        rArmFlare = -0.18 + scrub * 0.2;
        lArmFlare = -0.18 - scrub * 0.2;
        rElbowBend = 0.45;
        lElbowBend = 0.45;
        lKneeBend = 0.24;
        rKneeBend = 0.24;
        break;
      }

      case 'frisbee_aim': {
        const ch = Math.max(0, Math.min(1, p.swingProgress));
        bodyY = spec.legLength - 0.03;
        yaw = p.baseYaw + 0.55 + ch * 0.45;
        rArmPitch = 1.45;
        rArmFlare = -0.45;
        rElbowBend = 0.72 + ch * 0.25;
        lArmPitch = 0.6;
        lArmFlare = 0.4;
        lKneeBend = 0.2;
        rKneeBend = 0.2;
        break;
      }

      case 'frisbee_throw': {
        const f = Math.min(1, t / 0.28);
        bodyY = spec.legLength + Math.sin(f * Math.PI) * 0.08;
        yaw = p.baseYaw + 0.85 - f * 1.35;
        rArmPitch = 1.55;
        rArmFlare = 0.35 + f * 0.45;
        rElbowBend = 0.1;
        lArmPitch = 0.45;
        lArmFlare = 0.6;
        break;
      }

      case 'boxing_guard': {
        const bob = Math.sin(clk * 7.2 + p.seedOffset) * 0.03;
        bodyY = spec.legLength - 0.04 + bob;
        pitch = 0.1;
        lArmPitch = 1.75;
        rArmPitch = 1.75;
        lArmFlare = -0.35;
        rArmFlare = -0.35;
        lElbowBend = 1.25;
        rElbowBend = 1.25;
        lKneeBend = 0.22;
        rKneeBend = 0.22;
        break;
      }

      case 'boxing_punch_l': {
        const f = Math.sin(Math.min(1, t / 0.24) * Math.PI);
        bodyY = spec.legLength - 0.02;
        pitch = 0.16 * f;
        yaw = p.baseYaw - 0.38 * f;
        lArmPitch = 1.65;
        lArmFlare = -0.05;
        lElbowBend = 1.15 - f * 1.05;
        rArmPitch = 1.7;
        rArmFlare = -0.3;
        rElbowBend = 1.2;
        break;
      }

      case 'boxing_punch_r': {
        const f = Math.sin(Math.min(1, t / 0.24) * Math.PI);
        bodyY = spec.legLength - 0.02;
        pitch = 0.18 * f;
        yaw = p.baseYaw + 0.42 * f;
        rArmPitch = 1.68;
        rArmFlare = -0.05;
        rElbowBend = 1.15 - f * 1.05;
        lArmPitch = 1.7;
        lArmFlare = -0.3;
        lElbowBend = 1.2;
        break;
      }

      case 'boxing_hit': {
        bodyY = spec.legLength - 0.05;
        pitch = -0.34;
        roll = Math.sin(clk * 22) * 0.22;
        lArmPitch = 1.3;
        rArmPitch = 1.3;
        lArmFlare = 0.55;
        rArmFlare = 0.55;
        break;
      }

      case 'standing_cheer': {
        const hop = Math.abs(Math.sin(clk * 7.5));
        bodyY = spec.legLength + hop * 0.18;
        roll = Math.sin(clk * 8) * 0.12;
        lArmPitch = 2.6 + Math.sin(clk * 13) * 0.28;
        rArmPitch = 2.6 - Math.sin(clk * 13) * 0.28;
        lArmFlare = 0.52;
        rArmFlare = 0.52;
        lElbowBend = 0.22;
        rElbowBend = 0.22;
        lKneeBend = 0.2 + hop * 0.3;
        rKneeBend = 0.2 + hop * 0.3;
        eyeScaleX = 1.12;
        eyeScaleY = 0.6;
        break;
      }
    }

    // Build body world transform
    _tmpEuler.set(pitch, yaw, roll, 'YXZ');
    out.bodyQuat.setFromEuler(_tmpEuler);

    // Offset in character's facing yaw
    const sinY = Math.sin(p.baseYaw);
    const cosY = Math.cos(p.baseYaw);
    const wx = p.rootX + bodyOffsetX * cosY + bodyOffsetZ * sinY;
    const wy = p.rootY + bodyY;
    const wz = p.rootZ - bodyOffsetX * sinY + bodyOffsetZ * cosY;

    out.bodyPos.set(wx, wy, wz);
    out.bodyScale.set(scaleX, scaleY, scaleZ);

    const toWorld = (lx: number, ly: number, lz: number, target: THREE.Vector3): THREE.Vector3 => {
      target.set(lx * scaleX, ly * scaleY, lz * scaleZ).applyQuaternion(out.bodyQuat).add(out.bodyPos);
      return target;
    };

    // Expressive big eyes attached to front face (+Z)
    toWorld(spec.eyeSpacing, spec.eyeY, spec.eyeZ, out.leftEyePos);
    toWorld(-spec.eyeSpacing, spec.eyeY, spec.eyeZ, out.rightEyePos);
    out.leftEyeQuat.copy(out.bodyQuat);
    out.rightEyeQuat.copy(out.bodyQuat);
    out.leftEyeScale.set(eyeScaleX, eyeScaleY, 1);
    out.rightEyeScale.set(eyeScaleX, eyeScaleY, 1);

    // Stylized black articulated arms
    const upperArmLen = 0.175;
    const lowerArmLen = 0.175;

    const computeArm = (
      side: 1 | -1, // +1 = character's left (+X), -1 = character's right (-X)
      armPitch: number,
      armFlare: number,
      elbowBend: number,
      shoulderOut: THREE.Vector3,
      elbowOut: THREE.Vector3,
      handOut: THREE.Vector3,
    ) => {
      const sx = side * spec.shoulderX;
      const sy = spec.shoulderY;
      const sz = 0.0;
      toWorld(sx, sy, sz, shoulderOut);

      // Upper arm direction in body-local space
      const uDirY = -Math.cos(armPitch);
      const uDirZ = Math.sin(armPitch);
      const uDirX = side * Math.sin(armFlare);
      const uLen = Math.hypot(uDirX, uDirY, uDirZ) || 1;
      const ex = sx + (uDirX / uLen) * upperArmLen;
      const ey = sy + (uDirY / uLen) * upperArmLen;
      const ez = sz + (uDirZ / uLen) * upperArmLen;
      toWorld(ex, ey, ez, elbowOut);

      // Forearm bends forward/inward relative to upper arm
      const forePitch = armPitch + elbowBend;
      const fDirY = -Math.cos(forePitch);
      const fDirZ = Math.sin(forePitch);
      const fDirX = side * Math.sin(armFlare * 0.45);
      const fLen = Math.hypot(fDirX, fDirY, fDirZ) || 1;
      const hx = ex + (fDirX / fLen) * lowerArmLen;
      const hy = ey + (fDirY / fLen) * lowerArmLen;
      const hz = ez + (fDirZ / fLen) * lowerArmLen;
      toWorld(hx, hy, hz, handOut);
    };

    computeArm(1, lArmPitch, lArmFlare, lElbowBend, this.lShoulder, this.lElbow, this.lHand);
    computeArm(-1, rArmPitch, rArmFlare, rElbowBend, this.rShoulder, this.rElbow, this.rHand);

    // Stylized black articulated legs
    const thighLen = spec.legLength * 0.52;
    const shinLen = spec.legLength * 0.50;

    const computeLeg = (
      side: 1 | -1,
      legPitch: number,
      kneeBend: number,
      hipOut: THREE.Vector3,
      kneeOut: THREE.Vector3,
      footOut: THREE.Vector3,
    ) => {
      const hx = side * spec.hipX;
      const hy = spec.hipY;
      toWorld(hx, hy, 0, hipOut);

      const tY = -Math.cos(legPitch);
      const tZ = Math.sin(legPitch);
      const kx = hx + side * 0.012;
      const ky = hy + tY * thighLen;
      const kz = tZ * thighLen;
      toWorld(kx, ky, kz, kneeOut);

      const shinPitch = legPitch - kneeBend;
      const sY = -Math.cos(shinPitch);
      const sZ = Math.sin(shinPitch);
      const fx = kx;
      const fy = ky + sY * shinLen;
      const fz = kz + sZ * shinLen;
      toWorld(fx, fy, fz, footOut);

      // Keep standing feet cleanly above the lane floor (never clip underground)
      if (!seated && footOut.y < p.rootY + 0.032) {
        footOut.y = p.rootY + 0.032;
      }
    };

    computeLeg(1, lLegPitch, lKneeBend, this.lHip, this.lKnee, this.lFoot);
    computeLeg(-1, rLegPitch, rKneeBend, this.rHip, this.rKnee, this.rFoot);

    // Pack the 8 limb segments (radius 0.025m crisp stylized black noodles)
    const segs = out.segments;
    segs[0]!.start.copy(this.lShoulder);
    segs[0]!.end.copy(this.lElbow);
    segs[0]!.radius = 0.024;
    segs[1]!.start.copy(this.lElbow);
    segs[1]!.end.copy(this.lHand);
    segs[1]!.radius = 0.023;

    segs[2]!.start.copy(this.rShoulder);
    segs[2]!.end.copy(this.rElbow);
    segs[2]!.radius = 0.024;
    segs[3]!.start.copy(this.rElbow);
    segs[3]!.end.copy(this.rHand);
    segs[3]!.radius = 0.023;

    segs[4]!.start.copy(this.lHip);
    segs[4]!.end.copy(this.lKnee);
    segs[4]!.radius = 0.028;
    segs[5]!.start.copy(this.lKnee);
    segs[5]!.end.copy(this.lFoot);
    segs[5]!.radius = 0.026;

    segs[6]!.start.copy(this.rHip);
    segs[6]!.end.copy(this.rKnee);
    segs[6]!.radius = 0.028;
    segs[7]!.start.copy(this.rKnee);
    segs[7]!.end.copy(this.rFoot);
    segs[7]!.radius = 0.026;

    // 4 cute black mitten hands & rounded stubby feet
    out.extremities[0]!.pos.copy(this.lHand);
    out.extremities[0]!.scale.set(0.044, 0.044, 0.044);
    out.extremities[1]!.pos.copy(this.rHand);
    out.extremities[1]!.scale.set(0.046, 0.046, 0.046);
    out.extremities[2]!.pos.copy(this.lFoot);
    out.extremities[2]!.scale.set(0.048, 0.036, 0.068);
    out.extremities[3]!.pos.copy(this.rFoot);
    out.extremities[3]!.scale.set(0.048, 0.036, 0.068);

    out.rightHandWorld.copy(this.rHand);
  }
}

/**
 * Helper to write a unit-Y cylinder/capsule instance matrix connecting `start -> end`.
 */
export function composeLimbSegmentMatrix(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  targetMat: THREE.Matrix4,
): void {
  _tmpVec.subVectors(end, start);
  const len = _tmpVec.length();
  if (len < 0.0001) {
    targetMat.makeScale(0.0001, 0.0001, 0.0001);
    return;
  }
  const midX = (start.x + end.x) * 0.5;
  const midY = (start.y + end.y) * 0.5;
  const midZ = (start.z + end.z) * 0.5;
  _tmpVec.divideScalar(len);
  _tmpQuat.setFromUnitVectors(_up, _tmpVec);
  targetMat.compose(
    _tmpVec.set(midX, midY, midZ),
    _tmpQuat,
    new THREE.Vector3(radius, len, radius),
  );
}

/**
 * Builds and caches all 12 low-poly food body geometries once at startup.
 */
export function createAllFoodGeometries(): Record<CharacterId, THREE.BufferGeometry> {
  const map = {} as Record<CharacterId, THREE.BufferGeometry>;
  for (const spec of CHARACTER_CATALOG) {
    map[spec.id] = createFoodBodyGeometry(spec.id);
  }
  return map;
}
