import * as THREE from 'three';
import type { MinigameId } from '@airsports/protocol';
import { CharacterAssetCache } from './characterAssets.js';
import { DynamicResolutionController, detectLowPowerTvDevice } from './performanceProfile.js';
import {
  type AnySportScene,
  type SportSceneMap,
  createSportScene,
  disposeSportScene,
} from './sceneRegistry.js';

const MAX_LOAD_FAILURES = 5;

/**
 * Owns the one WebGL context and character cache shared by all sports, and the single scene that
 * may be loaded at a time.
 */
export class SportStage {
  public readonly charCache = new CharacterAssetCache();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly drs: DynamicResolutionController;
  private active: { id: MinigameId; scene: AnySportScene } | null = null;
  private loading: { id: MinigameId; done: Promise<void> } | null = null;
  private failures = 0;
  private retryAtMs = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly onSceneReady: (scene: AnySportScene) => void,
  ) {
    const isLowPowerTv = detectLowPowerTvDevice();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !isLowPowerTv,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.drs = new DynamicResolutionController(this.renderer, isLowPowerTv);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.resize();
    container.appendChild(this.renderer.domElement);
    window.addEventListener('resize', () => this.resize());
    this.charCache.loadAllBlenderGlbs();
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.active?.scene.resize(w, h);
  }

  public get activeScene(): AnySportScene | null {
    return this.active?.scene ?? null;
  }

  public sceneOf<K extends MinigameId>(sport: K): SportSceneMap[K] | null {
    return this.active?.id === sport ? (this.active.scene as SportSceneMap[K]) : null;
  }

  public isLoading(sport: MinigameId): boolean {
    return this.loading?.id === sport;
  }

  /** Never rejects: failures are counted and retried by the frame loop. */
  public load(sport: MinigameId): Promise<void> {
    if (this.active?.id === sport) return Promise.resolve();
    if (this.loading?.id === sport) return this.loading.done;
    this.clear();
    const request = { id: sport, done: Promise.resolve() };
    this.loading = request;
    request.done = createSportScene(sport, this.renderer, this.container, this.charCache).then(
      (scene) => {
        if (this.loading !== request) {
          disposeSportScene(scene, this.charCache);
          return;
        }
        this.loading = null;
        this.active = { id: sport, scene };
        this.resize();
        this.drs.resetWindow();
        this.onSceneReady(scene);
      },
      (err: unknown) => {
        if (this.loading === request) {
          this.loading = null;
          this.noteFailure();
        }
        console.error(`[host] failed to load scene "${sport}":`, err);
      },
    );
    return request.done;
  }

  public clear(): void {
    this.loading = null;
    if (!this.active) return;
    const { scene } = this.active;
    this.active = null;
    disposeSportScene(scene, this.charCache);
  }

  // -------------------------------------------------------------- load failures

  /** Scene and physics chunks usually fail together: failures within one backoff window count once. */
  public noteFailure(): void {
    const now = performance.now();
    if (now < this.retryAtMs) return;
    this.failures += 1;
    this.retryAtMs = now + 500 * 2 ** (this.failures - 1);
  }

  public resetFailures(): void {
    this.failures = 0;
    this.retryAtMs = 0;
  }

  public get hasGivenUp(): boolean {
    return this.failures >= MAX_LOAD_FAILURES;
  }

  public get mayRetryNow(): boolean {
    return performance.now() >= this.retryAtMs;
  }

  // -------------------------------------------------------------- dynamic resolution

  public recordFrame(elapsed: number): void {
    this.drs.recordFrame(elapsed);
  }

  public resetFrameStats(): void {
    this.drs.resetWindow();
  }
}
