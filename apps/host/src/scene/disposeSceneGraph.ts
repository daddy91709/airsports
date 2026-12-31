import * as THREE from 'three';

function disposeMaterial(material: THREE.Material): void {
  const uniforms = (material as THREE.ShaderMaterial).uniforms as
    | Record<string, THREE.IUniform>
    | undefined;
  const candidates: unknown[] = [
    ...Object.values(material),
    ...Object.values(uniforms ?? {}).map((u) => u.value as unknown),
  ];
  for (const value of candidates) {
    if (value instanceof THREE.Texture) value.dispose();
  }
  material.dispose();
}

/**
 * Frees every GPU resource reachable from a scene, so a new sport cannot leak what its own
 * `dispose()` forgot. `shared` geometries (the character cache) stay alive for the next sport.
 */
export function disposeSceneGraph(
  scene: THREE.Scene,
  shared: ReadonlySet<THREE.BufferGeometry>,
): void {
  scene.traverse((obj) => {
    const { geometry, material, customDepthMaterial } = obj as THREE.Mesh;
    if (geometry && !shared.has(geometry)) geometry.dispose();
    for (const m of [material, customDepthMaterial].flat()) {
      if (m) disposeMaterial(m);
    }
    if (obj instanceof THREE.InstancedMesh || obj instanceof THREE.Light) obj.dispose();
  });
  for (const tex of [scene.background, scene.environment]) {
    if (tex instanceof THREE.Texture) tex.dispose();
  }
  scene.clear();
}
