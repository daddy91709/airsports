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
const hostSrc = path.join(ROOT, 'apps/host/src');
const inHost = (...names) => names.map((name) => path.join(hostSrc, name));
const except = (...names) => sources.filter((file) => !names.some((name) => file.endsWith(path.normalize(name))));

forbid(
  filesUnder(hostSrc).filter((file) => !file.startsWith(path.join(hostSrc, 'scene'))),
  /^import\s+(?!type\b)[^;]*?from\s+['"][^'"]*Scene(?:\.js)?['"]/gm,
  'statically imports a scene (use sceneRegistry.ts)',
);
forbid(
  sources,
  /^import\s+(?!type\b)[^;]*?['"]@dimforge\/rapier3d-compat['"]/gm,
  'statically imports Rapier (use ensureRapierInitialized)',
);

forbid(
  except('scene/characterAssets.ts'),
  /new GLTFLoader\b/g,
  'loads a GLB by hand (use the helpers in characterAssets.ts)',
);
forbid(
  except('motion/src/filters.ts', 'game-core/src/random.ts', 'game-core/src/tournament.ts'),
  /\b(?:function|const)\s+(?:wrapAngle|mulberry32|isBracketPhase)\b/g,
  'copies a shared helper (import it from motion or game-core)',
);

const catalog = fs.readFileSync(path.join(ROOT, 'packages/protocol/src/catalog.ts'), 'utf8');
const sportIds = [...catalog.matchAll(/^\s+id: '(\w+)'/gm)].map((match) => match[1]);
if (sportIds.length === 0) failures.push('no sport ids found in packages/protocol/src/catalog.ts');
forbid(
  inHost('main.tsx', 'HostApp.tsx', 'game/SportMatch.ts', 'game/PartyState.ts', 'scene/SportStage.ts'),
  new RegExp(`(?:[!=]==\\s*|\\bcase\\s+)'(?:${sportIds.join('|')})'`, 'g'),
  'branches on a sport id (add a field to its SportAdapter)',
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
