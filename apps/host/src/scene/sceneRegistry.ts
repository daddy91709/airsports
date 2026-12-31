import type * as THREE from 'three';
import type { MinigameId } from '@airsports/protocol';
import type { CharacterAssetCache } from './characterAssets.js';
import { disposeSceneGraph } from './disposeSceneGraph.js';
import type { AirHockeyScene } from './AirHockeyScene.js';
import type { ArcheryScene } from './ArcheryScene.js';
import type { BaseballScene } from './BaseballScene.js';
import type { BasketballScene } from './BasketballScene.js';
import type { BowlingScene } from './BowlingScene.js';
import type { BoxingScene } from './BoxingScene.js';
import type { ChambaraScene } from './ChambaraScene.js';
import type { ClayShootingScene } from './ClayShootingScene.js';
import type { CurlingScene } from './CurlingScene.js';
import type { DartsScene } from './DartsScene.js';
import type { FrisbeeScene } from './FrisbeeScene.js';
import type { GolfScene } from './GolfScene.js';
import type { PingPongScene } from './PingPongScene.js';
import type { ShuffleboardScene } from './ShuffleboardScene.js';
import type { TennisScene } from './TennisScene.js';
import type { CornholeScene } from './CornholeScene.js';
import type { DogfightScene } from './DogfightScene.js';
import type { ChefFlipScene } from './ChefFlipScene.js';
import type { RaftingScene } from './RaftingScene.js';
import type { SumoScene } from './SumoScene.js';
import type { JetSkiScene } from './JetSkiScene.js';

export interface SportSceneMap {
  bowling: BowlingScene;
  darts: DartsScene;
  golf: GolfScene;
  archery: ArcheryScene;
  basketball: BasketballScene;
  chambara: ChambaraScene;
  baseball: BaseballScene;
  curling: CurlingScene;
  frisbee: FrisbeeScene;
  boxing: BoxingScene;
  pingpong: PingPongScene;
  shuffleboard: ShuffleboardScene;
  airhockey: AirHockeyScene;
  tennis: TennisScene;
  clayshooting: ClayShootingScene;
  cornhole: CornholeScene;
  dogfight: DogfightScene;
  chefflip: ChefFlipScene;
  rafting: RaftingScene;
  sumo: SumoScene;
  jetski: JetSkiScene;
}

export type AnySportScene = SportSceneMap[MinigameId];

type SceneConstructor<T> = new (
  renderer: THREE.WebGLRenderer,
  container: HTMLElement,
  charCache: CharacterAssetCache,
) => T;

/** Literal dynamic imports, so Vite emits one chunk per sport and the Lobby and Hub load none. */
const SCENE_LOADERS: { [K in MinigameId]: () => Promise<SceneConstructor<SportSceneMap[K]>> } = {
  bowling: async () => (await import('./BowlingScene.js')).BowlingScene,
  darts: async () => (await import('./DartsScene.js')).DartsScene,
  golf: async () => (await import('./GolfScene.js')).GolfScene,
  archery: async () => (await import('./ArcheryScene.js')).ArcheryScene,
  basketball: async () => (await import('./BasketballScene.js')).BasketballScene,
  chambara: async () => (await import('./ChambaraScene.js')).ChambaraScene,
  baseball: async () => (await import('./BaseballScene.js')).BaseballScene,
  curling: async () => (await import('./CurlingScene.js')).CurlingScene,
  frisbee: async () => (await import('./FrisbeeScene.js')).FrisbeeScene,
  boxing: async () => (await import('./BoxingScene.js')).BoxingScene,
  pingpong: async () => (await import('./PingPongScene.js')).PingPongScene,
  shuffleboard: async () => (await import('./ShuffleboardScene.js')).ShuffleboardScene,
  airhockey: async () => (await import('./AirHockeyScene.js')).AirHockeyScene,
  tennis: async () => (await import('./TennisScene.js')).TennisScene,
  clayshooting: async () => (await import('./ClayShootingScene.js')).ClayShootingScene,
  cornhole: async () => (await import('./CornholeScene.js')).CornholeScene,
  dogfight: async () => (await import('./DogfightScene.js')).DogfightScene,
  chefflip: async () => (await import('./ChefFlipScene.js')).ChefFlipScene,
  rafting: async () => (await import('./RaftingScene.js')).RaftingScene,
  sumo: async () => (await import('./SumoScene.js')).SumoScene,
  jetski: async () => (await import('./JetSkiScene.js')).JetSkiScene,
};

/** Downloads (once) and builds the 3D scene of a sport. */
export async function createSportScene<K extends MinigameId>(
  sport: K,
  renderer: THREE.WebGLRenderer,
  container: HTMLElement,
  charCache: CharacterAssetCache,
): Promise<SportSceneMap[K]> {
  const Scene = await SCENE_LOADERS[sport]();
  return new Scene(renderer, container, charCache);
}

/** Tears down a sport: its own cleanup first, then every GPU resource still left in its scene. */
export function disposeSportScene(scene: AnySportScene, charCache: CharacterAssetCache): void {
  scene.dispose();
  disposeSceneGraph(scene.scene, new Set(Object.values(charCache.getGeometries())));
}
