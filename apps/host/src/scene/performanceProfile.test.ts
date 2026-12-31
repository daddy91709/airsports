import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DynamicResolutionController } from './performanceProfile.js';

describe('DynamicResolutionController', () => {
  const create = () =>
    new DynamicResolutionController({ setPixelRatio: () => undefined } as unknown as THREE.WebGLRenderer, true);
  const run = (drs: DynamicResolutionController, fps: number, seconds: number) => {
    for (let i = 0; i < fps * seconds + 1; i++) drs.recordFrame(1 / fps);
  };

  it('returns to full resolution on a 50 Hz display', () => {
    const drs = create();
    run(drs, 30, 2);
    expect(drs.getCurrentPixelRatio()).toBe(0.85);
    run(drs, 50, 5);
    expect(drs.getCurrentPixelRatio()).toBe(1);
  });

  it('waits longer after a step up that did not hold', () => {
    const drs = create();
    run(drs, 30, 2);
    run(drs, 60, 5);
    expect(drs.getCurrentPixelRatio()).toBe(1);
    run(drs, 30, 4);
    const low = drs.getCurrentPixelRatio();
    run(drs, 60, 5);
    expect(drs.getCurrentPixelRatio()).toBe(low);
  });
});
