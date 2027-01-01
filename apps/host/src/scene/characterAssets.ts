import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHARACTER_CATALOG, type CharacterId } from '@airsports/protocol';
import { createAllFoodGeometries } from './characters.js';
import { shadeCharacterBody } from './sceneryKit.js';

export type CharacterAssetListener = (id: CharacterId, geo: THREE.BufferGeometry) => void;

export function resolvePublicAssetUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = url.startsWith('/') ? url.slice(1) : url;
  return `${cleanBase}${cleanPath}`;
}

/**
 * Shared singleton cache of all 12 smooth Blender `.glb` food character body geometries
 * so switching between Bowling, Darts, and Mini Golf is instant with zero duplicate fetches.
 */
export class CharacterAssetCache {
  private geos: Record<CharacterId, THREE.BufferGeometry>;
  private loaded = new Set<CharacterId>();
  private listeners = new Set<CharacterAssetListener>();
  private started = false;

  constructor() {
    this.geos = createAllFoodGeometries();
  }

  public getGeometries(): Record<CharacterId, THREE.BufferGeometry> {
    return this.geos;
  }

  public getGeometry(id: CharacterId): THREE.BufferGeometry {
    return this.geos[id];
  }

  public getLoadedIds(): CharacterId[] {
    return Array.from(this.loaded);
  }

  public subscribe(listener: CharacterAssetListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public loadAllBlenderGlbs(): void {
    if (this.started) return;
    this.started = true;
    const loader = new GLTFLoader();

    void Promise.all(
      CHARACTER_CATALOG.map(async (spec) => {
        const url = resolvePublicAssetUrl(`/assets/characters/${spec.id}.glb`);
        try {
          const gltf = await loader.loadAsync(url);
          const parts: THREE.BufferGeometry[] = [];
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).geometry) {
              const mesh = obj as THREE.Mesh;
              const g = mesh.geometry.clone();
              if (!g.getAttribute('color')) {
                g.dispose();
                return;
              }
              g.deleteAttribute('uv');
              if (!g.getAttribute('normal')) {
                g.computeVertexNormals();
              }
              parts.push(g);
            }
          });
          if (parts.length === 0) return;

          let finalGeo: THREE.BufferGeometry | null;
          if (parts.length === 1) {
            finalGeo = parts[0]!;
          } else {
            const mergeInputs = parts.map((p) => {
              if (!p.index) return p;
              const ni = p.toNonIndexed();
              p.dispose();
              return ni;
            });
            finalGeo = mergeGeometries(mergeInputs, false);
            for (const p of mergeInputs) p.dispose();
          }
          if (!finalGeo) return;
          shadeCharacterBody(finalGeo);
          finalGeo.computeBoundingSphere();

          const oldGeo = this.geos[spec.id];
          this.geos[spec.id] = finalGeo;
          this.loaded.add(spec.id);
          for (const listener of this.listeners) {
            listener(spec.id, finalGeo);
          }
          oldGeo.dispose();
        } catch {
          // Keep procedural fallback geometry active if GLB is unavailable
        }
      }),
    );
  }
}

/**
 * Helper to load a single vertex-colored GLB mesh preserving smooth normals & COLOR_0.
 */
export async function loadSingleGlbGeometry(url: string): Promise<THREE.BufferGeometry | null> {
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(resolvePublicAssetUrl(url));
    const parts: THREE.BufferGeometry[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).geometry) {
        const g = (obj as THREE.Mesh).geometry.clone();
        g.deleteAttribute('uv');
        if (!g.getAttribute('normal')) {
          g.computeVertexNormals();
        }
        parts.push(g);
      }
    });
    if (parts.length === 0) return null;
    if (parts.length === 1) {
      parts[0]!.computeBoundingSphere();
      return parts[0]!;
    }
    const ni = parts.map((p) => {
      if (!p.index) return p;
      const out = p.toNonIndexed();
      p.dispose();
      return out;
    });
    const merged = mergeGeometries(ni, false);
    for (const p of ni) p.dispose();
    if (!merged) return null;
    merged.computeBoundingSphere();
    return merged;
  } catch {
    return null;
  }
}

/** Swaps the placeholder shape of `meshes` for the GLB one; without the file they keep it. */
export async function replaceGeometryWithGlb(
  url: string,
  meshes: readonly THREE.Mesh[],
  prepare?: (geometry: THREE.BufferGeometry) => void,
): Promise<void> {
  const loaded = await loadSingleGlbGeometry(url);
  if (!loaded) return;
  prepare?.(loaded);
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.geometry = loaded.clone();
  }
  loaded.dispose();
}
