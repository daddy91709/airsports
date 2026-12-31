import './index.css';
import { isValidMinigameId } from '@airsports/protocol';
import { createDebugHook } from './debugHook.js';
import { HostApp } from './HostApp.js';

async function bootstrap(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const sport = params.get('sport');
  const app = new HostApp(
    document.getElementById('canvas-root')!,
    document.getElementById('hud-root')!,
    sport && isValidMinigameId(sport) ? sport : 'bowling',
  );
  if (import.meta.env.DEV || params.has('debug')) {
    Object.assign(window, { __AIRSPORTS_DEBUG__: createDebugHook(app) });
  }
  await app.start(params.get('autostart') === '1');
}

bootstrap().catch((err) => {
  console.error('[host] bootstrap error:', err);
});
