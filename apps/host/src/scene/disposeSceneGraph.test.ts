import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeSceneGraph } from './disposeSceneGraph.js';

describe('disposeSceneGraph', () => {
  it('frees nested meshes, instance buffers and textures but keeps shared geometries', () => {
    const freed = vi.fn();
    const track = <T extends { addEventListener(type: 'dispose', cb: () => void): void }>(r: T, name: string) => {
      r.addEventListener('dispose', () => freed(name));
      return r;
    };
    const map = track(new THREE.Texture(), 'map');
    const shared = track(new THREE.BufferGeometry(), 'shared');
    const own = track(new THREE.BufferGeometry(), 'own');
    const mat = track(new THREE.MeshBasicMaterial({ map }), 'material');
    const instanced = track(new THREE.InstancedMesh(shared, mat, 2), 'instances');
    const scene = new THREE.Scene();
    scene.background = track(new THREE.Texture(), 'background');
    const group = new THREE.Group();
    group.add(new THREE.Mesh(own, [mat]), instanced);
    scene.add(group);

    disposeSceneGraph(scene, new Set([shared]));

    const names = new Set(freed.mock.calls.map(([n]) => n as string));
    expect(names).toEqual(new Set(['map', 'own', 'material', 'instances', 'background']));
  });
});
