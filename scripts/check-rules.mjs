// Enforces the AGENTS.md rules that no compiler or test covers. Run after `npm run build`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTROLLER_ASSETS = path.join(ROOT, 'apps/controller/dist/assets');
const CONTROLLER_BUDGET_KB = 45;

const failures = [];

const filesUnder = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));

const sourceDirs = ['apps', 'packages'].flatMap((group) =>
  fs
    .readdirSync(path.join(ROOT, group))
    .map((name) => path.join(ROOT, group, name, 'src'))
    .filter((dir) => fs.existsSync(dir)),
);
const sources = sourceDirs.flatMap(filesUnder);

function forbid(files, pattern, rule) {
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(pattern)) {
      const line = text.slice(0, match.index).split('\n').length;
      failures.push(`${path.relative(ROOT, file)}:${line} ${rule}`);
    }
  }
}

forbid(sources, /wii/gi, 'mentions a third-party console brand');
forbid(filesUnder(path.join(ROOT, 'apps/host/src/ui')), /backdrop-blur/g, 'uses backdrop-blur');
forbid(
  [path.join(ROOT, 'apps/host/src/main.tsx')],
  /^import\s+(?!type\b)[^;]*?from\s+['"][^'"]*Scene(?:\.js)?['"]/gm,
  'statically imports a scene (use sceneRegistry.ts)',
);
forbid(
  sources,
  /^import\s+(?!type\b)[^;]*?['"]@dimforge\/rapier3d-compat['"]/gm,
  'statically imports Rapier (use ensureRapierInitialized)',
);

if (fs.existsSync(CONTROLLER_ASSETS)) {
  const kb =
    filesUnder(CONTROLLER_ASSETS)
      .filter((file) => /\.(js|css)$/.test(file))
      .reduce((sum, file) => sum + zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length, 0) / 1024;
  console.log(`Controller bundle: ${kb.toFixed(2)} KB gzipped (limit ${CONTROLLER_BUDGET_KB} KB)`);
  if (kb >= CONTROLLER_BUDGET_KB) failures.push('apps/controller bundle is over budget');
} else {
  failures.push('apps/controller/dist is missing: run `npm run build` first');
}

if (failures.length > 0) {
  console.error(`Project rules broken:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`Project rules OK (${sources.length} source files)`);
