import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune, weld } from '@gltf-transform/functions';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.resolve(__dirname, '../raw');
const OUT_DIR = path.resolve(__dirname, '../../../apps/host/public/assets');
const CTRL_CHAR_DIR = path.resolve(__dirname, '../../../apps/controller/public/characters');

async function optimizeDir(io, srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return 0;
  fs.mkdirSync(dstDir, { recursive: true });
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.glb')).sort();
  for (const file of files) {
    const srcPath = path.join(srcDir, file);
    const dstPath = path.join(dstDir, file);
    const doc = await io.read(srcPath);
    await doc.transform(dedup(), weld({ tolerance: 0.0001 }), prune());
    await io.write(dstPath, doc);

    const rawKb = (fs.statSync(srcPath).size / 1024).toFixed(1);
    const optKb = (fs.statSync(dstPath).size / 1024).toFixed(1);
    console.log(`[optimize] ${path.relative(RAW_DIR, srcPath)}: ${rawKb} KB -> ${optKb} KB`);
  }
  return files.length;
}

async function main() {
  if (!fs.existsSync(RAW_DIR)) {
    console.error(`[optimize] Raw directory not found: ${RAW_DIR}. Run 'npm run assets:generate' first.`);
    process.exit(1);
  }

  const io = new NodeIO();
  const rootCount = await optimizeDir(io, RAW_DIR, OUT_DIR);
  const charCount = await optimizeDir(
    io,
    path.join(RAW_DIR, 'characters'),
    path.join(OUT_DIR, 'characters'),
  );
  // Also mirror optimized character GLBs for controller's lightweight WebGL2 3D carousel!
  fs.mkdirSync(CTRL_CHAR_DIR, { recursive: true });
  for (const file of fs.readdirSync(path.join(OUT_DIR, 'characters')).filter((f) => f.endsWith('.glb'))) {
    fs.copyFileSync(path.join(OUT_DIR, 'characters', file), path.join(CTRL_CHAR_DIR, file));
  }

  if (rootCount + charCount === 0) {
    console.error(`[optimize] No .glb files found in ${RAW_DIR}`);
    process.exit(1);
  }
  console.log(`[optimize] Done! Optimized ${rootCount} root + ${charCount} character GLB assets.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
