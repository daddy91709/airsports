# AirSports Asset Pipeline

This pipeline produces optimized, USBC-accurate low-poly `.glb` assets ready for instanced 60fps rendering in `apps/host`.

## Workflows

### Option A: Zero-Blender Procedural GLB (works everywhere)
```bash
npm run assets:all
```
Runs:
1. `scripts/generate-procedural-glb.mjs` → generates `raw/bowling_pin.glb` (USBC `0.381m` height, `0.1206m` max diameter, grounded at `y = 0`).
2. `scripts/optimize.mjs` → runs `gltf-transform` (`dedup`, `weld`, `prune`) and outputs `apps/host/public/assets/bowling_pin.glb`.
3. `scripts/validate-budget.mjs` → asserts file size (`<= 120 KB`), triangle count (`<= 1200`), materials/primitives (`<= 2`), and exact USBC bounding box dimensions.

### Option B: Headless Blender (`bpy`) Generator (when Blender is installed)
```bash
blender -b --python assets/pipeline/scripts/bowling_pin.py
npm run assets:optimize
npm run assets:validate
```
Note: `apps/host` also renders an identical procedural USBC `LatheGeometry` pin seamlessly if `/assets/bowling_pin.glb` is absent, so Blender is never required at runtime.
