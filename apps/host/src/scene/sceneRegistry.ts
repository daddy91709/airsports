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

/**
 * Dynamically imports and instantiates a single sport's 3D scene on demand.
 * Enables Vite code-splitting so the Lobby and Party Hub load zero sport scenes.
 */
export async function createSportScene<K extends MinigameId>(
  sport: K,
  renderer: THREE.WebGLRenderer,
  container: HTMLElement,
  charCache: CharacterAssetCache,
): Promise<SportSceneMap[K]> {
  switch (sport) {
    case 'bowling': {
      const { BowlingScene } = await import('./BowlingScene.js');
      return new BowlingScene(container, renderer, charCache) as SportSceneMap[K];
    }
    case 'darts': {
      const { DartsScene } = await import('./DartsScene.js');
      return new DartsScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'golf': {
      const { GolfScene } = await import('./GolfScene.js');
      return new GolfScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'archery': {
      const { ArcheryScene } = await import('./ArcheryScene.js');
      return new ArcheryScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'basketball': {
      const { BasketballScene } = await import('./BasketballScene.js');
      return new BasketballScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'chambara': {
      const { ChambaraScene } = await import('./ChambaraScene.js');
      return new ChambaraScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'baseball': {
      const { BaseballScene } = await import('./BaseballScene.js');
      return new BaseballScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'curling': {
      const { CurlingScene } = await import('./CurlingScene.js');
      return new CurlingScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'frisbee': {
      const { FrisbeeScene } = await import('./FrisbeeScene.js');
      return new FrisbeeScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'boxing': {
      const { BoxingScene } = await import('./BoxingScene.js');
      return new BoxingScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'pingpong': {
      const { PingPongScene } = await import('./PingPongScene.js');
      return new PingPongScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'shuffleboard': {
      const { ShuffleboardScene } = await import('./ShuffleboardScene.js');
      return new ShuffleboardScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'airhockey': {
      const { AirHockeyScene } = await import('./AirHockeyScene.js');
      return new AirHockeyScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'tennis': {
      const { TennisScene } = await import('./TennisScene.js');
      return new TennisScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'clayshooting': {
      const { ClayShootingScene } = await import('./ClayShootingScene.js');
      return new ClayShootingScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'cornhole': {
      const { CornholeScene } = await import('./CornholeScene.js');
      return new CornholeScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'dogfight': {
      const { DogfightScene } = await import('./DogfightScene.js');
      return new DogfightScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'chefflip': {
      const { ChefFlipScene } = await import('./ChefFlipScene.js');
      return new ChefFlipScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'rafting': {
      const { RaftingScene } = await import('./RaftingScene.js');
      return new RaftingScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'sumo': {
      const { SumoScene } = await import('./SumoScene.js');
      return new SumoScene(renderer, container, charCache) as SportSceneMap[K];
    }
    case 'jetski': {
      const { JetSkiScene } = await import('./JetSkiScene.js');
      return new JetSkiScene(renderer, container, charCache) as SportSceneMap[K];
    }
  }
}

/** Tears down a sport: its own cleanup first, then every GPU resource still left in its scene. */
export function disposeSportScene(scene: AnySportScene, charCache: CharacterAssetCache): void {
  scene.dispose();
  disposeSceneGraph(scene.scene, new Set(Object.values(charCache.getGeometries())));
}
