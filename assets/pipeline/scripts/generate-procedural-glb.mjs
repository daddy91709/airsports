import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../raw/bowling_pin.glb');

// Exact USBC bowling pin profile (radius, height in meters)
const PROFILE = [
  [0.0, 0.0],
  [0.0286, 0.0],
  [0.032, 0.015],
  [0.044, 0.055],
  [0.057, 0.1],
  [0.0603, 0.125],
  [0.056, 0.16],
  [0.045, 0.195],
  [0.031, 0.235],
  [0.0228, 0.265],
  [0.0245, 0.295],
  [0.0318, 0.335],
  [0.0305, 0.358],
  [0.021, 0.374],
  [0.0, 0.381],
];

const SEGMENTS = 18;

function buildLatheBuffers() {
  const ringCount = PROFILE.length;
  const cols = SEGMENTS + 1;
  const vertCount = ringCount * cols;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  // Approximate radial profile normals (dr, dy) -> outward normal = (dy, -dr)
  const profileNormals = PROFILE.map((pt, i) => {
    const prev = PROFILE[Math.max(0, i - 1)];
    const next = PROFILE[Math.min(ringCount - 1, i + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    let nr = dy;
    let ny = -dr;
    if (i === 0) {
      nr = 0;
      ny = -1;
    } else if (i === ringCount - 1) {
      nr = 0;
      ny = 1;
    }
    const len = Math.hypot(nr, ny) || 1;
    return [nr / len, ny / len];
  });

  let vp = 0;
  let uvP = 0;
  for (let i = 0; i < ringCount; i++) {
    const [r, y] = PROFILE[i];
    const [nr, ny] = profileNormals[i];
    const vCoord = y / 0.381;

    for (let s = 0; s < cols; s++) {
      const uCoord = s / SEGMENTS;
      const theta = uCoord * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      positions[vp] = r * ct;
      positions[vp + 1] = y;
      positions[vp + 2] = r * st;

      normals[vp] = nr * ct;
      normals[vp + 1] = ny;
      normals[vp + 2] = nr * st;
      vp += 3;

      uvs[uvP] = uCoord;
      uvs[uvP + 1] = vCoord;
      uvP += 2;
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let s = 0; s < SEGMENTS; s++) {
      const a = i * cols + s;
      const b = a + 1;
      const c = (i + 1) * cols + s;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: new Uint16Array(indices),
  };
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const doc = new Document();
  const buffer = doc.createBuffer('PinBuffer');
  const { positions, normals, uvs, indices } = buildLatheBuffers();

  const posAcc = doc.createAccessor('POSITION').setType('VEC3').setArray(positions).setBuffer(buffer);
  const normAcc = doc.createAccessor('NORMAL').setType('VEC3').setArray(normals).setBuffer(buffer);
  const uvAcc = doc.createAccessor('TEXCOORD_0').setType('VEC2').setArray(uvs).setBuffer(buffer);
  const idxAcc = doc.createAccessor('INDICES').setType('SCALAR').setArray(indices).setBuffer(buffer);

  const mat = doc
    .createMaterial('PinGlossWhite')
    .setBaseColorFactor([0.97, 0.98, 0.99, 1.0])
    .setRoughnessFactor(0.22)
    .setMetallicFactor(0.05);

  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setAttribute('NORMAL', normAcc)
    .setAttribute('TEXCOORD_0', uvAcc)
    .setIndices(idxAcc)
    .setMaterial(mat);

  const mesh = doc.createMesh('BowlingPin').addPrimitive(prim);
  const node = doc.createNode('BowlingPin').setMesh(mesh);
  doc.createScene('Scene').addChild(node);

  const io = new NodeIO();
  await io.write(OUT_PATH, doc);
  console.log(`[asset-pipeline] Generated raw USBC GLB -> ${OUT_PATH} (${indices.length / 3} tris)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
