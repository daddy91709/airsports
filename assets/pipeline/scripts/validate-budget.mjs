import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../../../apps/host/public/assets');

const PIN_BUDGET = {
  maxFileSizeBytes: 120 * 1024,
  maxTriangles: 1200,
  maxMaterials: 2,
  maxPrimitives: 2,
  expectedPinHeightM: 0.381,
  expectedPinDiameterM: 0.1206,
  dimensionToleranceM: 0.012,
};

const CHAR_BUDGET = {
  maxFileSizeBytes: 400 * 1024,
  maxTriangles: 9000,
  minHeightM: 0.25,
  maxHeightM: 0.90,
  minWidthM: 0.25,
  maxWidthM: 0.90,
};

const REQUIRED_CHARACTERS = [
  'pizza',
  'burger',
  'nigiri',
  'gyoza',
  'carrot',
  'hotdog',
  'broccoli',
  'onigiri',
  'fries',
  'soda',
  'bacon',
  'tomato',
  'toast',
  'strawberry',
];

async function inspectGlb(io, filePath) {
  const stat = fs.statSync(filePath);
  const doc = await io.read(filePath);
  const root = doc.getRoot();

  let triangles = 0;
  let primitives = 0;
  let hasColor0 = false;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      primitives++;
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (prim.getAttribute('COLOR_0')) hasColor0 = true;
      if (idx) {
        triangles += idx.getCount() / 3;
      } else if (pos) {
        triangles += pos.getCount() / 3;
      }
      if (pos) {
        for (let i = 0; i < pos.getCount(); i++) {
          const v = pos.getElement(i, [0, 0, 0]);
          for (let k = 0; k < 3; k++) {
            if (v[k] < min[k]) min[k] = v[k];
            if (v[k] > max[k]) max[k] = v[k];
          }
        }
      }
    }
  }

  return {
    sizeBytes: stat.size,
    triangles: Math.round(triangles),
    materials: root.listMaterials().length,
    primitives,
    hasColor0,
    min,
    max,
    widthX: max[0] - min[0],
    heightY: max[1] - min[1],
    depthZ: max[2] - min[2],
  };
}

async function main() {
  const io = new NodeIO();
  const failures = [];

  // 1. Validate USBC Bowling Pin
  const pinPath = path.join(ASSETS_DIR, 'bowling_pin.glb');
  if (!fs.existsSync(pinPath)) {
    failures.push(`Missing asset: ${pinPath}`);
  } else {
    const info = await inspectGlb(io, pinPath);
    if (info.sizeBytes > PIN_BUDGET.maxFileSizeBytes) {
      failures.push(`bowling_pin.glb size ${info.sizeBytes}B > ${PIN_BUDGET.maxFileSizeBytes}B`);
    }
    if (info.triangles > PIN_BUDGET.maxTriangles) {
      failures.push(`bowling_pin.glb tris ${info.triangles} > ${PIN_BUDGET.maxTriangles}`);
    }
    if (info.materials > PIN_BUDGET.maxMaterials) {
      failures.push(`bowling_pin.glb materials ${info.materials} > ${PIN_BUDGET.maxMaterials}`);
    }
    if (info.primitives > PIN_BUDGET.maxPrimitives) {
      failures.push(`bowling_pin.glb primitives ${info.primitives} > ${PIN_BUDGET.maxPrimitives}`);
    }
    if (Math.abs(info.heightY - PIN_BUDGET.expectedPinHeightM) > PIN_BUDGET.dimensionToleranceM) {
      failures.push(`bowling_pin.glb height ${info.heightY.toFixed(4)}m outside USBC`);
    }
    if (Math.abs(Math.max(info.widthX, info.depthZ) - PIN_BUDGET.expectedPinDiameterM) > PIN_BUDGET.dimensionToleranceM) {
      failures.push(`bowling_pin.glb diameter outside USBC`);
    }
    if (Math.abs(info.min[1]) > 0.005) {
      failures.push(`bowling_pin.glb min.y=${info.min[1].toFixed(4)}m not grounded at y=0`);
    }
    console.log(
      `[validate-budget] bowling_pin.glb -> ${(info.sizeBytes / 1024).toFixed(1)} KB, ${info.triangles} tris, ${info.materials} mat, ${info.primitives} prim, bbox=(${info.widthX.toFixed(3)} x ${info.heightY.toFixed(3)} x ${info.depthZ.toFixed(3)} m)`,
    );
  }

  // 2. Validate Darts, Golf & Archery GLBs (optional until generated)
  for (const [fname, maxBytes, maxTris] of [
    ['dartboard.glb', 260 * 1024, 6500],
    ['dart.glb', 80 * 1024, 1500],
    ['golf_putter.glb', 80 * 1024, 1500],
    ['windmill_prop.glb', 160 * 1024, 3000],
    ['palm_tree.glb', 160 * 1024, 4000],
    ['archery_target.glb', 220 * 1024, 3500],
    ['archery_bow.glb', 80 * 1024, 1200],
    ['arrow.glb', 60 * 1024, 600],
    ['basketball_hoop.glb', 160 * 1024, 3000],
    ['chambara_sword.glb', 80 * 1024, 1500],
    ['torii_gate.glb', 80 * 1024, 1500],
    ['baseball_bat.glb', 80 * 1024, 1500],
    ['curling_stone.glb', 80 * 1024, 1500],
    ['curling_broom.glb', 80 * 1024, 1200],
    ['frisbee_disc.glb', 60 * 1024, 800],
    ['boxing_glove.glb', 80 * 1024, 1500],
    ['pingpong_paddle.glb', 60 * 1024, 1000],
    ['shuffleboard_puck.glb', 60 * 1024, 800],
    ['airhockey_mallet.glb', 60 * 1024, 1000],
    ['airhockey_puck.glb', 40 * 1024, 600],
    ['tennis_racket.glb', 80 * 1024, 1400],
    ['clay_pigeon.glb', 40 * 1024, 500],
    ['clay_launcher.glb', 40 * 1024, 600],
    ['sport_shotgun.glb', 60 * 1024, 800],
    ['cornhole_board.glb', 90 * 1024, 1500],
    ['cornhole_bag.glb', 60 * 1024, 900],
    ['biplane.glb', 120 * 1024, 2200],
    ['frying_pan.glb', 60 * 1024, 900],
    ['kayak_boat.glb', 90 * 1024, 1500],
    ['kayak_paddle.glb', 60 * 1024, 900],
    ['sumo_belt.glb', 90 * 1024, 1500],
    ['jetski.glb', 100 * 1024, 1600],
  ]) {
    const fpath = path.join(ASSETS_DIR, fname);
    if (!fs.existsSync(fpath)) continue;
    const info = await inspectGlb(io, fpath);
    if (info.sizeBytes > maxBytes) {
      failures.push(`${fname} size ${(info.sizeBytes / 1024).toFixed(1)} KB > ${maxBytes / 1024} KB`);
    }
    if (info.triangles > maxTris) {
      failures.push(`${fname} tris ${info.triangles} > ${maxTris}`);
    }
    if (!info.hasColor0) {
      failures.push(`${fname} missing COLOR_0 vertex colors`);
    }
    console.log(
      `[validate-budget] ${fname} -> ${(info.sizeBytes / 1024).toFixed(1)} KB, ${info.triangles} tris, color0=${info.hasColor0}, bbox=(${info.widthX.toFixed(3)} x ${info.heightY.toFixed(3)} x ${info.depthZ.toFixed(3)} m)`,
    );
  }

  // 3. Validate all 8 sculpted Blender food characters (if directory exists)
  const charDir = path.join(ASSETS_DIR, 'characters');
  if (fs.existsSync(charDir)) {
    for (const id of REQUIRED_CHARACTERS) {
      const charPath = path.join(charDir, `${id}.glb`);
      if (!fs.existsSync(charPath)) {
        failures.push(`Missing character asset: ${charPath}`);
        continue;
      }
      const info = await inspectGlb(io, charPath);
      if (info.sizeBytes > CHAR_BUDGET.maxFileSizeBytes) {
        failures.push(`${id}.glb size ${(info.sizeBytes / 1024).toFixed(1)} KB > ${CHAR_BUDGET.maxFileSizeBytes / 1024} KB`);
      }
      if (info.triangles > CHAR_BUDGET.maxTriangles) {
        failures.push(`${id}.glb tris ${info.triangles} > ${CHAR_BUDGET.maxTriangles}`);
      }
      if (!info.hasColor0) {
        failures.push(`${id}.glb missing COLOR_0 vertex colors`);
      }
      if (info.heightY < CHAR_BUDGET.minHeightM || info.heightY > CHAR_BUDGET.maxHeightM) {
        failures.push(`${id}.glb height ${info.heightY.toFixed(3)}m out of range`);
      }
      if (info.widthX < CHAR_BUDGET.minWidthM || info.widthX > CHAR_BUDGET.maxWidthM) {
        failures.push(`${id}.glb width ${info.widthX.toFixed(3)}m out of range`);
      }
      if (info.min[1] < -0.08 || info.min[1] > 0.08) {
        failures.push(`${id}.glb base min.y=${info.min[1].toFixed(3)}m far from y=0`);
      }
      console.log(
        `[validate-budget] characters/${id}.glb -> ${(info.sizeBytes / 1024).toFixed(1)} KB, ${info.triangles} tris, color0=${info.hasColor0}, bbox=(${info.widthX.toFixed(3)} x ${info.heightY.toFixed(3)} x ${info.depthZ.toFixed(3)} m) minY=${info.min[1].toFixed(3)}`,
      );
    }
  } else {
    console.warn(`[validate-budget] Optional characters/ dir not generated yet.`);
  }

  if (failures.length > 0) {
    console.error('[validate-budget] FAILED:\n - ' + failures.join('\n - '));
    process.exit(1);
  }

  console.log('[validate-budget] PASSED all geometry, file size, vertex-color, and dimension budgets.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
