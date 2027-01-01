import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const SCREENSHOT_DIR = path.join(ROOT, 'tests/e2e/screenshots');

const VITE_BIN = path.join(ROOT, 'node_modules/vite/bin/vite.js');

const SIGNALING_PORT = 18787;
const HOST_PORT = 15173;
const CONTROLLER_PORT = 15174;

const processes: ChildProcess[] = [];

async function waitForHttp(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/**
 * Repeats a player action until it has the expected effect. One attempt may legitimately fail
 * (cooldown, parry, moving target), and does so more often at the low FPS of CI runners.
 */
async function actUntil(
  act: (attempt: number) => Promise<void>,
  done: () => Promise<boolean>,
  { everyMs = 600, timeoutMs = 25000 } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; Date.now() < deadline; attempt++) {
    await act(attempt);
    const nextAttempt = Date.now() + everyMs;
    do {
      if (await done()) return;
      await new Promise((r) => setTimeout(r, 40));
    } while (Date.now() < nextAttempt);
  }
  throw new Error('Player action never had the expected effect');
}

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  // Start signaling server (built dist)
  const sig = spawn(process.execPath, ['apps/signaling/dist/index.js'], {
    cwd: ROOT,
    env: { ...process.env, SIGNALING_PORT: String(SIGNALING_PORT) },
    stdio: 'pipe',
  });
  processes.push(sig);

  // Start Host preview server (built dist)
  const host = spawn(
    process.execPath,
    [VITE_BIN, 'preview', '--host', '127.0.0.1', '--port', String(HOST_PORT), '--strictPort'],
    {
      cwd: path.join(ROOT, 'apps/host'),
      stdio: 'pipe',
    },
  );
  processes.push(host);

  // Start Controller preview server (built dist)
  const ctrl = spawn(
    process.execPath,
    [VITE_BIN, 'preview', '--host', '127.0.0.1', '--port', String(CONTROLLER_PORT), '--strictPort'],
    {
      cwd: path.join(ROOT, 'apps/controller'),
      stdio: 'pipe',
    },
  );
  processes.push(ctrl);

  await Promise.all([
    waitForHttp(`http://127.0.0.1:${SIGNALING_PORT}/health`),
    waitForHttp(`http://127.0.0.1:${HOST_PORT}/`),
    waitForHttp(`http://127.0.0.1:${CONTROLLER_PORT}/`),
  ]);
});

test.afterAll(() => {
  for (const p of processes) {
    p.kill('SIGTERM');
  }
});

test('Controller production bundle stays < 45 KB gzipped with zero Three.js', () => {
  const distAssets = path.join(ROOT, 'apps/controller/dist/assets');
  expect(fs.existsSync(distAssets)).toBe(true);

  let totalGzipBytes = 0;
  for (const file of fs.readdirSync(distAssets)) {
    const raw = fs.readFileSync(path.join(distAssets, file));
    const gz = zlib.gzipSync(raw, { level: 9 });
    totalGzipBytes += gz.byteLength;
    expect(raw.toString('utf8')).not.toContain('THREE.WebGLRenderer');
  }

  const kb = totalGzipBytes / 1024;
  console.log(`[e2e] Controller total gzipped assets: ${kb.toFixed(2)} KB (budget < 45 KB)`);
  expect(kb).toBeLessThan(45);
});

test('Host 3D Bowling renders with 0 console errors, < 35 draw calls, and pairs end-to-end with Controller', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&autostart=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  // Wait for room code & WebGL scene to initialize
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getTelemetry().drawCalls > 0);
  });

  const roomCode = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getRoomCode: () => string }>)['__AIRSPORTS_DEBUG__']!.getRoomCode();
  });
  expect(roomCode).toHaveLength(4);

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Host render telemetry: ${telemetry.drawCalls} draw calls, ${telemetry.triangles} triangles`);
  expect(telemetry.drawCalls).toBeGreaterThan(0);
  expect(telemetry.drawCalls).toBeLessThan(35);

  // Screenshot 1: Host QR modal overlay inside Bowling
  await hostPage.click('button:has-text("+ Add Player (QR)")');
  await hostPage.waitForTimeout(150);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-lobby.png') });
  await hostPage.click('button:has-text("Done")');

  // Open mobile Controller in a second browser context using the exact paired QR URL
  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrlContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (msg) => {
    if (msg.type() === 'error') ctrlErrors.push(msg.text());
  });
  ctrlPage.on('pageerror', (err) => ctrlErrors.push(err.message));

  await ctrlPage.goto(controllerUrl);
  await expect(ctrlPage.locator('#room-input')).toHaveValue(roomCode);

  // Connect in Touch-Swipe Mode (verifies pairing + transport + calibration)
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#hold-pad');

  // Wait for Host to register connected player and dismiss lobby after calibration
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__'];
    return dbg && dbg.getConnectedPlayers().length === 1;
  });

  // Screenshot 2: Mobile Controller paired & ready
  await ctrlPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-mobile.png') });

  // Screenshot 3: Host clean 3D lane aiming view
  await hostPage.waitForTimeout(300);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-lane-aiming.png') });

  // Throw from Controller -> Host receives BOWL_RELEASE over WebRTC or WS fallback
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateTouchThrow: () => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow();
  });

  // Wait until Host enters 'rolling' and ball advances down the lane
  await hostPage.waitForFunction(() => {
    const snap = (window as unknown as Record<string, { getSnapshot: () => { phase: string; ball: { position: { z: number } } } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
    return snap.phase === 'rolling' && snap.ball.position.z < -6;
  });

  // Screenshot 4: Mid-roll follow cam with hook trail
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-mid-roll.png') });

  // Wait for roll to settle, score, and advance scoreboard
  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return (snap.players[0]?.frames[0]?.rolls.length ?? 0) >= 1;
    },
    { timeout: 15000 },
  );

  const postStats = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ frames: Array<{ rolls: number[] }> }> }; getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!;
    return {
      firstRollPins: dbg.getSnapshot().players[0]?.frames[0]?.rolls[0] ?? -1,
      drawCalls: dbg.getTelemetry().drawCalls,
    };
  });

  console.log(`[e2e] Post-roll pins knocked: ${postStats.firstRollPins}, draw calls: ${postStats.drawCalls}`);
  expect(postStats.firstRollPins).toBeGreaterThanOrEqual(7);
  expect(postStats.drawCalls).toBeLessThan(35);

  // Screenshot 5: Post-roll pin impact / scoreboard update
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-after-roll.png') });

  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('Controller recovers from invalid room code retry and falls back to WS relay when WebRTC fails', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&autostart=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4);
  });

  const roomCode = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getRoomCode: () => string }>)['__AIRSPORTS_DEBUG__']!.getRoomCode();
  });

  const ctrlContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  // Simulate NAT/firewall blocking WebRTC ICE candidates so the 2.5s automatic WS fallback must activate
  await ctrlContext.addInitScript(() => {
    const OrigPC = window.RTCPeerConnection;
    class BlockedRTCPeerConnection extends OrigPC {
      override createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
        return new Promise(() => {
          // Never resolves -> simulates stalled ICE / blocked WebRTC until 2.5s fallback timer fires
        });
      }
    }
    window.RTCPeerConnection = BlockedRTCPeerConnection as typeof RTCPeerConnection;
  });

  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (msg) => {
    if (msg.type() === 'error') ctrlErrors.push(msg.text());
  });
  ctrlPage.on('pageerror', (err) => ctrlErrors.push(err.message));

  // 1. Open Controller with an invalid room code first and verify clean error + retry recovery
  await ctrlPage.goto(`${ctrlOrigin}/?room=ZZZZ&sig=${encodeURIComponent(sigUrl)}`);
  await ctrlPage.click('#connect-touch-btn');
  await expect(ctrlPage.locator('.error')).toContainText('not found');

  // 2. Fix room code and reconnect (must NOT be kicked back to join screen by stale WS close!)
  await ctrlPage.fill('#room-input', roomCode);
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#hold-pad');

  // 3. Wait for automatic 2.5s WebSocket fallback on both Controller and Host
  await ctrlPage.waitForFunction(
    () => {
      const st = (window as unknown as Record<string, { getState: () => { transport: string; screen: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
      return st?.screen === 'play' && st?.transport === 'ws-fallback';
    },
    { timeout: 6000 },
  );

  await hostPage.waitForFunction(
    () => {
      const players = (window as unknown as Record<string, { getConnectedPlayers: () => Array<{ transport: string }> }>)['__AIRSPORTS_DEBUG__']?.getConnectedPlayers() ?? [];
      return players.length === 1 && players[0]?.transport === 'ws-fallback';
    },
    { timeout: 6000 },
  );

  // 4. Throw via WS fallback relay and verify Host scores the roll cleanly
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateTouchThrow: (r?: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow({
      speedMps: 8.8,
      aimAngleRad: -0.015,
      lateralOffsetM: -0.08,
      spinRpm: 120,
    });
  });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return (snap.players[0]?.frames[0]?.rolls.length ?? 0) >= 1;
    },
    { timeout: 15000 },
  );

  // 5. Verify Controller UI_ACTION RESET_GAME resets Host match cleanly over WS fallback
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { sendUiAction: (a: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendUiAction('RESET_GAME');
  });

  await hostPage.waitForFunction(() => {
    const snap = (window as unknown as Record<string, { getSnapshot: () => { phase: string; throwLog: unknown[]; players: Array<{ totalScore: number; frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
    return snap.phase === 'aiming' && snap.throwLog.length === 0 && (snap.players[0]?.frames[0]?.rolls.length ?? 0) === 0;
  });

  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('2-player local multiplayer gates turns strictly and rotates between two controllers', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];
  const ctrl2Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&autostart=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => {
    if (msg.type() === 'error') ctrl1Errors.push(msg.text());
  });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  const ctrl2Context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const ctrl2Page = await ctrl2Context.newPage();
  ctrl2Page.on('console', (msg) => {
    if (msg.type() === 'error') ctrl2Errors.push(msg.text());
  });
  ctrl2Page.on('pageerror', (err) => ctrl2Errors.push(err.message));

  // Connect P1
  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#hold-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__'];
    return dbg && dbg.getConnectedPlayers().length === 1;
  });

  // Connect P2 to the same room
  await ctrl2Page.goto(controllerUrl);
  await ctrl2Page.click('#connect-touch-btn');
  await ctrl2Page.waitForSelector('#hold-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[]; getSnapshot: () => { players: unknown[] } }>)['__AIRSPORTS_DEBUG__'];
    return dbg && dbg.getConnectedPlayers().length === 2 && dbg.getSnapshot().players.length === 2;
  });

  // Verify tailored TURN_STATE gating: P1 canThrow=true, P2 canThrow=false
  await ctrl1Page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean; playerId: string; activePlayerId: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
    return Boolean(st && st.canThrow && st.activePlayerId === st.playerId);
  });
  await ctrl2Page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean; playerId: string; activePlayerId: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
    return Boolean(st && !st.canThrow && st.activePlayerId !== st.playerId && st.activePlayerId.length > 0);
  });

  // Out-of-turn throw from P2 must be ignored by Host
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { simulateTouchThrow: () => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow();
  });
  await hostPage.waitForTimeout(350);
  const afterIllegalThrow = await hostPage.evaluate(() => {
    const snap = (window as unknown as Record<string, { getSnapshot: () => { phase: string; throwLog: unknown[] } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
    return { phase: snap.phase, throws: snap.throwLog.length };
  });
  expect(afterIllegalThrow.phase).toBe('aiming');
  expect(afterIllegalThrow.throws).toBe(0);

  // Start match & P1 bowls a strike -> turn rotates to P2
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendUiAction: (a: string) => void; simulateTouchThrow: () => void }>)['__AIRSPORTS_CONTROLLER__']!.sendUiAction('START_GAME');
    (window as unknown as Record<string, { simulateTouchThrow: () => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow();
  });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { activePlayerIndex: number; phase: string; players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return snap.activePlayerIndex === 1 && snap.phase === 'aiming' && (snap.players[0]?.frames[0]?.rolls.length ?? 0) >= 1;
    },
    { timeout: 15000 },
  );

  // Verify P2 now has canThrow=true and P1 has canThrow=false
  await ctrl2Page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
    return Boolean(st && st.canThrow);
  });
  await ctrl1Page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
    return Boolean(st && !st.canThrow);
  });

  // P2 throws cleanly
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { simulateTouchThrow: (r?: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow({
      speedMps: 9.2,
      aimAngleRad: 0.01,
      lateralOffsetM: 0.12,
      spinRpm: -240,
    });
  });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return (snap.players[1]?.frames[0]?.rolls.length ?? 0) >= 1;
    },
    { timeout: 15000 },
  );

  const mpTelemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  expect(mpTelemetry.drawCalls).toBeLessThan(35);

  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-multiplayer.png') });

  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);
  expect(ctrl2Errors).toEqual([]);

  await ctrl1Context.close();
  await ctrl2Context.close();
  await hostContext.close();
});


test('Character uniqueness, theme color selection, and mid-match reconnect on own turn', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];
  const ctrl2Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&autostart=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => {
    if (msg.type() === 'error') ctrl1Errors.push(msg.text());
  });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  // P1 picks Nigiri + Violet theme color
  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Marco');
  await ctrl1Page.click('[data-char-id="nigiri"]');
  await ctrl1Page.click('[data-theme-color="violet"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#hold-pad');

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => Array<{ characterId: string; themeColor: string }> }>)['__AIRSPORTS_DEBUG__'];
    const list = dbg?.getConnectedPlayers() ?? [];
    return list.length === 1 && list[0]?.characterId === 'nigiri' && list[0]?.themeColor === 'violet';
  });

  // P2 opens Controller: Nigiri must be disabled & marked TAKEN via /room/:code inspection
  const ctrl2Context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const ctrl2Page = await ctrl2Context.newPage();
  ctrl2Page.on('console', (msg) => {
    if (msg.type() === 'error') ctrl2Errors.push(msg.text());
  });
  ctrl2Page.on('pageerror', (err) => ctrl2Errors.push(err.message));

  await ctrl2Page.goto(controllerUrl);
  await expect(ctrl2Page.locator('[data-char-id="nigiri"]')).toBeDisabled();
  await expect(ctrl2Page.locator('[data-char-id="nigiri"] .taken-tag')).toHaveText('TAKEN');

  // P2 selects Gyoza + Emerald theme color
  await ctrl2Page.fill('#name-input', 'Sofia');
  await ctrl2Page.click('[data-char-id="gyoza"]');
  await ctrl2Page.click('[data-theme-color="emerald"]');

  // Screenshot: Controller join screen with character picker (Nigiri taken, Gyoza selected) + color swatches
  await ctrl2Page.waitForTimeout(160);
  await ctrl2Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-join-picker.png') });

  await ctrl2Page.click('#connect-touch-btn');
  await ctrl2Page.waitForSelector('#hold-pad');

  await hostPage.waitForFunction(() => {
    const snap = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ characterId: string; themeColor: string }> } }>)['__AIRSPORTS_DEBUG__']?.getSnapshot();
    return Boolean(
      snap &&
        snap.players.length === 2 &&
        snap.players[0]?.characterId === 'nigiri' &&
        snap.players[0]?.themeColor === 'violet' &&
        snap.players[1]?.characterId === 'gyoza' &&
        snap.players[1]?.themeColor === 'emerald',
    );
  });

  const p2InitialId = await ctrl2Page.evaluate(() => {
    return (window as unknown as Record<string, { getState: () => { playerId: string } }>)['__AIRSPORTS_CONTROLLER__']!.getState().playerId;
  });

  // P1 starts game and throws a strike -> during 'resetting', P1 (nigiri) MUST celebrate their own strike
  // (NOT P2 / gyoza!), and then once 'aiming' resumes, turn rotates to P2 (gyoza)!
  await ctrl1Page.evaluate(() => {
    const api = (window as unknown as Record<string, { sendUiAction: (a: string) => void; simulateTouchThrow: () => void }>)['__AIRSPORTS_CONTROLLER__']!;
    api.sendUiAction('START_GAME');
    api.simulateTouchThrow();
  });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return snap.phase === 'resetting';
    },
    { timeout: 15000 },
  );

  // Wait 2 animation frames so BowlingScene.update() processes the resetting phase
  await hostPage.waitForTimeout(80);
  const celebratingChar = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getDisplayedHeroCharacter: () => string }>)['__AIRSPORTS_DEBUG__']!.getDisplayedHeroCharacter();
  });
  expect(celebratingChar).toBe('nigiri');

  // Capture Pinsetter Table lowering a fresh 10-pin rack after clearing the strike!
  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { phase: string; sweepProgress: number } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return snap.phase === 'resetting' && snap.sweepProgress >= 0.66 && snap.sweepProgress <= 0.84;
    },
    { timeout: 10000 },
  );
  await hostPage.waitForTimeout(60);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-pinsetter-reset.png') });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { activePlayerIndex: number; phase: string; players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return snap.activePlayerIndex === 1 && snap.phase === 'aiming' && (snap.players[0]?.frames[0]?.rolls.length ?? 0) >= 1;
    },
    { timeout: 15000 },
  );

  await hostPage.waitForTimeout(80);
  const nextTurnChar = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getDisplayedHeroCharacter: () => string }>)['__AIRSPORTS_DEBUG__']!.getDisplayedHeroCharacter();
  });
  expect(nextTurnChar).toBe('gyoza');

  // Confirm it is P2's turn now
  await ctrl2Page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean; activePlayerId: string; playerId: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
    return Boolean(st && st.canThrow && st.activePlayerId === st.playerId);
  });

  // Simulate abrupt mid-match disconnect on P2 right during P2's own turn!
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { forceDisconnect: () => void }>)['__AIRSPORTS_CONTROLLER__']!.forceDisconnect();
  });

  // Wait for automatic seamless reconnect -> P2 reclaims EXACT playerId & immediately gets canThrow=true!
  await ctrl2Page.waitForFunction(
    (expectedId) => {
      const st = (window as unknown as Record<string, { getState: () => { screen: string; reconnecting: boolean; canThrow: boolean; playerId: string; activePlayerId: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
      return Boolean(
        st &&
          st.screen === 'play' &&
          !st.reconnecting &&
          st.playerId === expectedId &&
          st.activePlayerId === expectedId &&
          st.canThrow,
      );
    },
    p2InitialId,
    { timeout: 8000 },
  );

  // Also test full page reload reconnect (like reopening Safari/Chrome on phone) on P2's turn!
  await ctrl2Page.reload();
  await ctrl2Page.waitForSelector('#hold-pad');

  await ctrl2Page.waitForFunction(
    (expectedId) => {
      const st = (window as unknown as Record<string, { getState: () => { canThrow: boolean; playerId: string; activePlayerId: string; characterId: string; themeColor: string } }>)['__AIRSPORTS_CONTROLLER__']?.getState();
      return Boolean(
        st &&
          st.playerId === expectedId &&
          st.activePlayerId === expectedId &&
          st.canThrow &&
          st.characterId === 'gyoza' &&
          st.themeColor === 'emerald',
      );
    },
    p2InitialId,
    { timeout: 8000 },
  );

  // P2 throws after reconnecting -> Host MUST accept throw & preserve P1's existing score!
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { simulateTouchThrow: (r?: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTouchThrow({
      speedMps: 9.4,
      aimAngleRad: 0.006,
      lateralOffsetM: 0.14,
      spinRpm: -260,
    });
  });

  await hostPage.waitForFunction(
    () => {
      const snap = (window as unknown as Record<string, { getSnapshot: () => { players: Array<{ frames: Array<{ rolls: number[] }> }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot();
      return (
        (snap.players[0]?.frames[0]?.rolls.length ?? 0) >= 1 &&
        (snap.players[1]?.frames[0]?.rolls.length ?? 0) >= 1
      );
    },
    { timeout: 15000 },
  );

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Reconnect + Food Alley telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);

  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);
  expect(ctrl2Errors).toEqual([]);

  await ctrl1Context.close();
  await ctrl2Context.close();
  await hostContext.close();
});


test('All 8 food characters and distinct reaction animations render cleanly with zero errors', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&autostart=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  await hostPage.waitForFunction(
    () => {
      const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
      return Boolean(dbg && dbg.getTelemetry().drawCalls > 0 && dbg.getLoadedCharacterGlbs().length === 14);
    },
    { timeout: 10000 },
  );
  const loadedGlbs = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__']!.getLoadedCharacterGlbs();
  });
  console.log(`[e2e] Loaded Blender GLB characters (${loadedGlbs.length}/14): ${loadedGlbs.sort().join(', ')}`);
  expect(loadedGlbs).toHaveLength(14);

  const showcases = [
    { file: 'showcase-carrot-split.png', characterId: 'carrot', themeColor: 'tangerine', reaction: 'split', reactionTime: 0.4 },
    { file: 'showcase-hotdog-gutter.png', characterId: 'hotdog', themeColor: 'coral', reaction: 'gutter', reactionTime: 0.55 },
    { file: 'showcase-broccoli-turkey.png', characterId: 'broccoli', themeColor: 'emerald', reaction: 'turkey', reactionTime: 0.45 },
    { file: 'showcase-onigiri-split-spare.png', characterId: 'onigiri', themeColor: 'violet', reaction: 'split_spare', reactionTime: 0.8 },
    { file: 'showcase-gyoza-spare.png', characterId: 'gyoza', themeColor: 'amber', reaction: 'spare', reactionTime: 0.5 },
    { file: 'showcase-nigiri-strike.png', characterId: 'nigiri', themeColor: 'magenta', reaction: 'strike', reactionTime: 0.55 },
    { file: 'showcase-fries.png', characterId: 'fries', themeColor: 'amber', reaction: 'watching', reactionTime: 0.2 },
    { file: 'showcase-soda.png', characterId: 'soda', themeColor: 'coral', reaction: 'spare', reactionTime: 0.45 },
    { file: 'showcase-bacon.png', characterId: 'bacon', themeColor: 'tangerine', reaction: 'double', reactionTime: 0.45 },
    { file: 'showcase-tomato.png', characterId: 'tomato', themeColor: 'emerald', reaction: 'turkey', reactionTime: 0.45 },
    { file: 'showcase-toast.png', characterId: 'toast', themeColor: 'amber', reaction: 'spare', reactionTime: 0.45 },
    { file: 'showcase-strawberry.png', characterId: 'strawberry', themeColor: 'magenta', reaction: 'strike', reactionTime: 0.5 },
  ] as const;

  for (const s of showcases) {
    await hostPage.evaluate((opts) => {
      const dbg = (window as unknown as Record<string, { setShowcaseOverride: (o: unknown) => void }>)['__AIRSPORTS_DEBUG__']!;
      dbg.setShowcaseOverride({ ...opts, faceCamera: true });
    }, s);
    await hostPage.waitForTimeout(140);
    await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, s.file) });
  }

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);

  await hostContext.close();
});

test('Party Hub: Lobby -> Page Arrows -> Pointer Hands -> Briefing -> Vote-to-Exit & Host Override + Crown', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];
  const ctrl2Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getMode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getMode() === 'lobby' && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  // Connect P1 (Party Host) and P2
  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  const ctrl2Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl2Page = await ctrl2Context.newPage();
  ctrl2Page.on('console', (msg) => { if (msg.type() === 'error') ctrl2Errors.push(msg.text()); });
  ctrl2Page.on('pageerror', (err) => ctrl2Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Luca');
  await ctrl1Page.click('[data-char-id="pizza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  // Verify user preferences persist in localStorage across reload before joining
  await ctrl1Page.reload();
  await expect(ctrl1Page.locator('#name-input')).toHaveValue('Luca');
  await expect(ctrl1Page.locator('[data-char-id="pizza"]')).toHaveClass(/selected/);
  await expect(ctrl1Page.locator('[data-theme-color="sky"]')).toHaveClass(/selected/);
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl2Page.goto(controllerUrl);
  await ctrl2Page.fill('#name-input', 'Elena');
  await ctrl2Page.click('[data-char-id="burger"]');
  await ctrl2Page.click('[data-theme-color="coral"]');
  await ctrl2Page.click('#connect-touch-btn');

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getConnectedPlayers().length === 2);
  });

  // Screenshot: Party Connection Lobby with 2 players & QR code
  await hostPage.waitForTimeout(160);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-party-lobby.png') });

  // Award wins so leaderboard shows per-minigame wins AND Crown on #1 leader (Elena = 2 wins, Luca = 1 win)
  const playerIds = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => Array<{ playerId: string }> }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().map((p) => p.playerId);
  });
  await hostPage.evaluate(([p1, p2]) => {
    const dbg = (window as unknown as Record<string, { awardTestWin: (id: string, g: string) => void }>)['__AIRSPORTS_DEBUG__']!;
    dbg.awardTestWin(p1!, 'bowling');
    dbg.awardTestWin(p2!, 'bowling');
    dbg.awardTestWin(p2!, 'bowling');
  }, playerIds);

  // Party Host opens Wii Game Menu from smartphone!
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub';
  });
  await ctrl1Page.waitForSelector('#host-launch-btn');

  // Move both players' Wii pointer hands ("manine") over the TV channels!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendPointerPose: (x: number, y: number, t: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendPointerPose(0.22, 0.34, -0.14);
  });
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { sendPointerPose: (x: number, y: number, t: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendPointerPose(0.42, 0.36, 0.16);
  });

  // P1 votes Bowling -> countdown must NOT start yet (1/2 voted)
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHubVote: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHubVote('bowling');
  });
  await hostPage.waitForTimeout(220);
  const partialState = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getHubState: () => { votedCount: number; totalVoters: number; countdownSec: number | null; leaderPlayerId: string | null } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
  });
  expect(partialState.votedCount).toBe(1);
  expect(partialState.totalVoters).toBe(2);
  expect(partialState.countdownSec).toBeNull();
  expect(partialState.leaderPlayerId).toBe(playerIds[1]);

  // Screenshots: Party Hub Page 1 (with live pointer hands, crown leaderboard, 1/2 vote) + Host Phone Controller!
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-party-hub-page1.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-hub-host.png') });

  // Test Page Arrows: Page 1 -> Page 2 -> Page 1
  await hostPage.click('[data-hub-target="next-page"]');
  await hostPage.waitForTimeout(160);
  const page2State = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getHubState: () => { page: number } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
  });
  expect(page2State.page).toBe(1);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-party-hub-page2.png') });
  await hostPage.click('[data-hub-target="prev-page"]');
  await hostPage.waitForTimeout(120);

  // Party Host Override: launches into animated pre-game Briefing infographic immediately!
  await ctrl1Page.click('#host-launch-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing';
  });
  await ctrl1Page.waitForSelector('#briefing-ready-btn');
  await ctrl2Page.waitForSelector('#briefing-ready-btn');

  // Screenshots: Pre-game animated infographic on TV + Ready screen on Host phone
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-game-briefing.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-briefing.png') });

  // Both players tap Ready -> automatically starts Bowling!
  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForTimeout(120);
  await ctrl2Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game';
  });

  // Test Host direct Menu Exit (2 players): exits immediately without counting match!
  await ctrl1Page.waitForSelector('#exit-menu-btn');
  await ctrl2Page.waitForSelector('#exit-menu-btn');
  await ctrl1Page.click('#exit-menu-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub';
  });
  const afterHostExit = await hostPage.evaluate(() => {
    const hs = (window as unknown as Record<string, { getHubState: () => { leaderboard: Array<{ playerId: string; totalWins: number }> } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
    return hs.leaderboard.map((r) => ({ id: r.playerId, wins: r.totalWins }));
  });
  // Wins MUST remain unchanged (Elena=2, Luca=1) because match was exited early!
  expect(afterHostExit.find((r) => r.id === playerIds[1])?.wins).toBe(2);
  expect(afterHostExit.find((r) => r.id === playerIds[0])?.wins).toBe(1);

  // Test Unanimous Voting -> 5s Auto-Countdown -> Briefing -> Host Start
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHubVote: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHubVote('bowling');
  });
  await ctrl2Page.evaluate(() => {
    (window as unknown as Record<string, { sendHubVote: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHubVote('bowling');
  });
  await hostPage.waitForFunction(() => {
    const hs = (window as unknown as Record<string, { getHubState: () => { countdownSec: number | null; countdownGameId: string | null } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
    return hs.countdownSec !== null && hs.countdownGameId === 'bowling';
  });
  await hostPage.waitForFunction(
    () => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing',
    { timeout: 8000 },
  );
  await ctrl1Page.click('#briefing-start-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game';
  });

  // Connect P3 to test non-Host Vote-to-Exit (3 players: P2 + P3 both vote exit -> exits automatically!)
  const ctrl3Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl3Page = await ctrl3Context.newPage();
  await ctrl3Page.goto(controllerUrl);
  await ctrl3Page.fill('#name-input', 'Marco');
  await ctrl3Page.click('[data-char-id="carrot"]');
  await ctrl3Page.click('[data-theme-color="emerald"]');
  await ctrl3Page.click('#connect-touch-btn');
  await ctrl3Page.waitForSelector('#exit-menu-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!.getConnectedPlayers().length === 3;
  });

  // P2 votes to exit (1/3) -> stays in game & TV displays Exit Vote badge
  await ctrl2Page.click('#exit-menu-btn');
  await expect(hostPage.locator('[data-exit-vote-banner]')).toContainText('1/3');
  await ctrl2Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-game-exit-vote.png') });

  // P3 also votes to exit -> all non-Host players voted -> auto-exits to Main Menu (match not counted!)
  await ctrl3Page.click('#exit-menu-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub';
  });
  const afterVoteExit = await hostPage.evaluate(() => {
    const hs = (window as unknown as Record<string, { getHubState: () => { leaderboard: Array<{ playerId: string; totalWins: number }> } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
    return hs.leaderboard.map((r) => ({ id: r.playerId, wins: r.totalWins }));
  });
  expect(afterVoteExit.find((r) => r.id === playerIds[1])?.wins).toBe(2);
  expect(afterVoteExit.find((r) => r.id === playerIds[0])?.wins).toBe(1);

  await ctrl3Context.close();

  // Screenshot: 3D Golden Crown perched atop #1 Champion food character!
  await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { launchGame: (g: string, skip?: boolean) => void; setShowcaseOverride: (o: unknown) => void }>)['__AIRSPORTS_DEBUG__']!;
    dbg.launchGame('bowling', true);
    dbg.setShowcaseOverride({ characterId: 'burger', themeColor: 'coral', reaction: 'strike', reactionTime: 0.45, faceCamera: true, showCrown: true });
  });
  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-crown-character.png') });

  const finalTelemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Party Hub + Briefing + Exit Vote + Crown telemetry: ${finalTelemetry.drawCalls} DC`);
  expect(finalTelemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);
  expect(ctrl2Errors).toEqual([]);

  await ctrl1Context.close();
  await ctrl2Context.close();
  await hostContext.close();
});


test('Darts: Snack Pub arena, briefing, aiming & dart throws, scoring, turn rotation, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];
  const ctrl2Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  const ctrl2Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl2Page = await ctrl2Context.newPage();
  ctrl2Page.on('console', (msg) => { if (msg.type() === 'error') ctrl2Errors.push(msg.text()); });
  ctrl2Page.on('pageerror', (err) => ctrl2Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Luca');
  await ctrl1Page.click('[data-char-id="pizza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl2Page.goto(controllerUrl);
  await ctrl2Page.fill('#name-input', 'Sofia');
  await ctrl2Page.click('[data-char-id="gyoza"]');
  await ctrl2Page.click('[data-theme-color="emerald"]');
  await ctrl2Page.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!.getConnectedPlayers().length === 2;
  });

  // Enter Party Hub -> launch Darts via Host override -> Briefing infographic!
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('darts');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-darts-briefing.png') });

  // Both ready -> enter Darts pub!
  await ctrl1Page.click('#briefing-ready-btn');
  await ctrl2Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#dart-pad');

  // Capture wide turn-intro view showing hero character preparing to throw
  await hostPage.waitForTimeout(280);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-darts-intro.png') });

  // Wait for turn intro to finish and camera to zoom onto the dartboard
  await hostPage.waitForTimeout(1350);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-darts-aiming.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-darts.png') });

  // P1 throws Bullseye (50) and Triple 20 (60) from phone controller!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateDartThrow: (r: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateDartThrow({ aimX: 0, aimY: 0, power: 0.74 });
  });
  await hostPage.waitForFunction(() => {
    const ds = (window as unknown as Record<string, { getSnapshot: (sport: string) => { stuckDarts: unknown[]; players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('darts');
    return ds.stuckDarts.length === 1 && ds.players[0]!.totalScore === 50;
  }, { timeout: 6000 });
  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-darts-impact.png') });

  // Wait into the extended bullseye reaction hold so camera dezooms to hero + pub NPCs
  await hostPage.waitForTimeout(700);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-darts-reaction.png') });

  // Wait for impact pause -> throw T20 (60) & single 20 (20) -> rotates to P2!
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('darts').phase === 'aiming');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateDartThrow: (r: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateDartThrow({ aimX: 0, aimY: 0.101, power: 0.74 });
  });
  await hostPage.waitForFunction(() => {
    const ds = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('darts');
    return ds.phase === 'aiming' && ds.players[0]!.totalScore === 110;
  }, { timeout: 6000 });
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateDartThrow: (r: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateDartThrow({ aimX: 0, aimY: 0.06, power: 0.74 });
  });
  await hostPage.waitForFunction(() => {
    const ds = (window as unknown as Record<string, { getSnapshot: (sport: string) => { activePlayerIndex: number; players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('darts');
    return ds.activePlayerIndex === 1 && ds.players[0]!.totalScore === 130;
  }, { timeout: 8000 });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Darts Pub telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);
  expect(ctrl2Errors).toEqual([]);

  await ctrl1Context.close();
  await ctrl2Context.close();
  await hostContext.close();
});


test('Mini Golf: 5-hole Sunny Snack Island, briefing, putt & cup sink, windmill hole, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Marco');
  await ctrl1Page.click('[data-char-id="burger"]');
  await ctrl1Page.click('[data-theme-color="emerald"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  // Launch Mini Golf briefing via Party Hub
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('golf');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(260);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-golf-briefing.png') });

  // Ready up -> first hole of a random course
  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#golf-pad');
  await hostPage.waitForTimeout(550);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-golf-hole1.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-golf.png') });

  // Straight putt on Breezy Straight -> HOLE IN ONE!
  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { loadGolfHole: (i: number) => void }>)['__AIRSPORTS_DEBUG__']!.loadGolfHole(0);
  });
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateGolfPutt: (p: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateGolfPutt({ aimAngleRad: 0, power: 0.45 });
  });
  await hostPage.waitForFunction(() => {
    const gs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; lastCallout: string | null } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('golf');
    return gs.phase === 'cup_drop' && gs.lastCallout === 'HOLE IN ONE!';
  }, { timeout: 10000 });

  // Jump to Windmill Bridge and screenshot
  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { loadGolfHole: (i: number) => void }>)['__AIRSPORTS_DEBUG__']!.loadGolfHole(2);
  });
  await hostPage.waitForTimeout(650);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-golf-windmill.png') });

  // Hit a short off-angle Stroke 1 putt -> verify Stroke 2 guide line, cup camera & planted golfer
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateGolfPutt: (p: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateGolfPutt({ aimAngleRad: 0.18, power: 0.16 });
  });
  await hostPage.waitForFunction(() => {
    const gs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; players: Array<{ currentHoleStrokes: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('golf');
    return gs.phase === 'aiming' && gs.players[0]!.currentHoleStrokes === 1;
  }, { timeout: 10000 });
  await hostPage.waitForTimeout(750);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-golf-stroke2.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Mini Golf Island telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Archery: Royal Orchard Festival, wind & 10-ring scoring, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Elena');
  await ctrl1Page.click('[data-char-id="carrot"]');
  await ctrl1Page.click('[data-theme-color="tangerine"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  // Launch Archery briefing via Party Hub
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('archery');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(260);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-archery-briefing.png') });

  // Ready up -> Royal Orchard aiming view
  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#archery-pad');
  await hostPage.waitForTimeout(550);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-archery-aiming.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-archery.png') });

  // Fire Bullseye X from controller compensating for the live 2D diagonal wind gust!
  const aimComp = await hostPage.evaluate(() => {
    const as = (window as unknown as Record<string, { getSnapshot: (sport: string) => { distanceM: number; windX: number; windY: number } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('archery');
    const df = as.distanceM / 20;
    const scale = df * df * 0.095;
    return { aimX: -as.windX * scale, aimY: -as.windY * scale };
  });
  await ctrl1Page.evaluate((comp) => {
    (window as unknown as Record<string, { simulateArrowShot: (r: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateArrowShot({ aimX: comp.aimX, aimY: comp.aimY, drawPower: 0.85 });
  }, aimComp);
  await hostPage.waitForFunction(() => {
    const as = (window as unknown as Record<string, { getSnapshot: (sport: string) => { stuckArrows: unknown[]; players: Array<{ totalScore: number; xCount: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('archery');
    return as.stuckArrows.length === 1 && as.players[0]!.totalScore === 10 && as.players[0]!.xCount === 1;
  }, { timeout: 8000 });
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-archery-impact.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Archery Orchard telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Basketball: Sunset Rooftop Shootout, swish & Money Ball, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Sofia');
  await ctrl1Page.click('[data-char-id="hotdog"]');
  await ctrl1Page.click('[data-theme-color="amber"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  // Launch Basketball briefing via Party Hub
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('basketball');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(260);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-briefing.png') });

  // Ready up -> Overhead top-down court view to pick the Golden Money Ball Rack with pointer hand!
  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#bb-pick-pad');
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('basketball');
    return bs.phase === 'pick_money_rack';
  });
  await hostPage.waitForTimeout(700);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-pick-rack.png') });

  // Place Golden Money Ball Rack at Spot 2 (Left Wing = index 1) so Spot 1 (Left Corner) is a
  // REGULAR rack where Balls 1 & 2 are orange and Ball 3 gleams GOLD right on the cart!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBasketballSelectRack: (idx: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBasketballSelectRack(1);
  });
  await ctrl1Page.waitForSelector('#bball-pad');
  await hostPage.waitForTimeout(650);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-aiming.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-basketball.png') });

  // Grab orange Ball 1 from the cart (Golden Ball 3 stays visible on the cart!) & capture pickup animation
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBasketballGrab: (h: boolean) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBasketballGrab(true);
  });
  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-grab.png') });

  // Shoot a RIM OUT (aimAngleRad: 0.068, power: 0.70) -> verify ball bounces off iron rim & disappears on floor!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBasketballShot: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBasketballShot({ aimAngleRad: 0.068, power: 0.7 });
  });
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; lastCallout: string | null } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('basketball');
    return bs.phase === 'result' && bs.lastCallout === 'RIM OUT!';
  }, undefined, { timeout: 8000 });
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-rimout.png') });
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; ballVisible: boolean; ballInRack: number } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('basketball');
    return (bs.phase === 'ready' && bs.ballInRack === 2) || (!bs.ballVisible && bs.phase === 'result');
  }, undefined, { timeout: 6000 });
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; ballInRack: number } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('basketball');
    return bs.phase === 'ready' && bs.ballInRack === 2;
  }, undefined, { timeout: 6000 });

  // Swish Ball 2 (+1 pt)
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBasketballShot: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBasketballShot({ aimAngleRad: 0, power: 0.72 });
  });
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('basketball');
    return bs.phase === 'result' && bs.players[0]!.totalScore === 1;
  }, undefined, { timeout: 8000 });
  await hostPage.waitForTimeout(160);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-basketball-swish.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Basketball Rooftop telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Chambara: Sunset Pagoda Floating Duel Arena, slashes & knockback, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Kenji');
  await ctrl1Page.click('[data-char-id="pizza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('chambara');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(240);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#chambara-pad');
  await hostPage.waitForTimeout(500);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-duel.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-chambara.png') });

  // Raise horizontal Guard and verify energy shield stays within draw-call budget
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateChambaraAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateChambaraAction({ kind: 'guard', guardAngle: 'horizontal' });
  });
  await hostPage.waitForFunction(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ guardAngle: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
    return cs.fighters[0]!.guardAngle === 'horizontal';
  }, undefined, { timeout: 6000 });
  await hostPage.waitForTimeout(260);
  const guardTelemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Chambara Guard telemetry: ${guardTelemetry.drawCalls} DC, ${guardTelemetry.triangles} TRIS`);
  expect(guardTelemetry.drawCalls).toBeLessThan(35);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-guard.png') });

  // Release guard, then slash opponent from mobile controller and capture mid-cleave crescent trail!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateChambaraAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateChambaraAction({ kind: 'guard', guardAngle: 'none' });
  });
  await hostPage.waitForTimeout(140);
  await actUntil(
    () => ctrl1Page.evaluate(() => {
      (window as unknown as Record<string, { simulateChambaraAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateChambaraAction({ kind: 'slash', slashDir: 'right', power: 0.95 });
    }),
    () => hostPage.evaluate(() => {
      const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ hitsLanded: number; x: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
      return cs.fighters[0]!.hitsLanded >= 1 || cs.fighters[1]!.x > 1.25;
    }),
  );
  await hostPage.waitForTimeout(95);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-slash.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Chambara Pagoda Arena telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Baseball: Starlight Snack Stadium Home Run Derby, sweet-spot HR, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Marco');
  await ctrl1Page.click('[data-char-id="burger"]');
  await ctrl1Page.click('[data-theme-color="amber"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('baseball');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-baseball-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#baseball-pad');
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('baseball');
    return bs.phase === 'batter_ready';
  }, undefined, { timeout: 6000 });
  await hostPage.waitForTimeout(550);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-baseball-stadium.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-baseball.png') });

  // Tap pad to confirm Batter Ready -> starts pitch windup!
  await ctrl1Page.click('#baseball-pad');
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('baseball');
    return bs.phase === 'windup' || bs.phase === 'pitching';
  }, undefined, { timeout: 6000 });

  // Wait for pitch to enter home-plate zone, then swing!
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; ballPos: { z: number } } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('baseball');
    return bs.phase === 'pitching' && bs.ballPos.z >= -1.8 && bs.ballPos.z <= 0.6;
  }, undefined, { timeout: 8000 });
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBaseballSwing: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBaseballSwing({ power: 0.96, elevation: 0.25 });
  });
  await hostPage.waitForFunction(() => {
    const bs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; lastCallout: string | null } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('baseball');
    return (bs.phase === 'ball_flight' || bs.phase === 'result') && Boolean(bs.lastCallout);
  }, undefined, { timeout: 6000 });
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-baseball-hit.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Baseball Stadium telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Curling: Alpine Cozy Ice Hall, slide & live broom sweep, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Freya');
  await ctrl1Page.click('[data-char-id="gyoza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('curling');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-curling-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#curling-pad');
  await hostPage.waitForTimeout(450);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-curling-rink.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-curling.png') });

  // Slide stone & capture behind-the-back skating release before teammate sweeping!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateCurlingThrow: (t: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateCurlingThrow({ aimAngleRad: 0, power: 0.65, curlSpin: 0.2 });
  });
  await hostPage.waitForFunction(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; stones: Array<{ z: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('curling');
    return cs.phase === 'sliding' && cs.stones.length === 1 && cs.stones[0]!.z < 6.4;
  }, undefined, { timeout: 6000 });
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-curling-release.png') });
  await hostPage.waitForFunction(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; stones: Array<{ z: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('curling');
    return cs.phase === 'sliding' && cs.stones.length === 1 && cs.stones[0]!.z < 4.5;
  }, undefined, { timeout: 6000 });
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateCurlingSweep: () => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateCurlingSweep();
  });
  await hostPage.waitForTimeout(250);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-curling-sweep.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Curling Alpine Hall telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Frisbee: Tropical Beach Cove disc glide & floating sandbar target, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Kai');
  await ctrl1Page.click('[data-char-id="nigiri"]');
  await ctrl1Page.click('[data-theme-color="mint"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('frisbee');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-frisbee-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#frisbee-pad');
  await hostPage.waitForTimeout(450);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-frisbee-cove.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-frisbee.png') });

  // Throw disc toward Lagoon Sandbar and verify landing score!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateFrisbeeThrow: (t: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateFrisbeeThrow({ aimAngleRad: 0, power: 0.52, tiltRad: 0 });
  });
  await hostPage.waitForFunction(() => {
    const fs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('frisbee');
    return fs.phase === 'result' && fs.players[0]!.totalScore >= 30;
  }, undefined, { timeout: 8000 });
  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-frisbee-landed.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Frisbee Beach Cove telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Boxing: Neon Candy Boxing Arena, gloves, punches & HP damage, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Rocky');
  await ctrl1Page.click('[data-char-id="pizza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('boxing');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-boxing-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#boxing-pad');
  await hostPage.waitForTimeout(450);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-boxing-ring.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-boxing.png') });

  // Throw uppercut from mobile controller and verify HP drops!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateBoxingAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateBoxingAction({ kind: 'uppercut', power: 0.96 });
  });
  await hostPage.waitForFunction(() => {
    const bx = (window as unknown as Record<string, { getSnapshot: (sport: string) => { boxers: Array<{ hp: number; punchesLanded: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('boxing');
    return bx.boxers[1]!.hp < 100;
  }, undefined, { timeout: 6000 });
  await hostPage.waitForTimeout(140);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-boxing-punch.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Boxing Neon Arena telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Ping Pong: Arcade Neon Loft rally, paddle GLB & scoring, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Mina');
  await ctrl1Page.click('[data-char-id="broccoli"]');
  await ctrl1Page.click('[data-theme-color="emerald"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('pingpong');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await expect(hostPage.locator('body')).toContainText('Watch the Green Halo!');
  await expect(hostPage.locator('body')).not.toContainText('hook spin');
  await expect(ctrl1Page.locator('.briefing-steps')).toContainText('Green Return Halo');
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-pingpong-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#pingpong-pad');
  await ctrl1Page.waitForSelector('#pp-hand-left');
  await hostPage.waitForTimeout(450);

  // Verify Left/Right handedness setup syncs directly from phone to Host!
  await ctrl1Page.click('#pp-hand-left');
  await hostPage.waitForFunction(() => {
    const pp = (window as unknown as Record<string, { getSnapshot: (sport: string) => { players: Array<{ handedness: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('pingpong');
    return pp.players[0]!.handedness === 'left';
  }, undefined, { timeout: 4000 });
  await ctrl1Page.click('#pp-hand-right');
  await hostPage.waitForFunction(() => {
    const pp = (window as unknown as Record<string, { getSnapshot: (sport: string) => { players: Array<{ handedness: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('pingpong');
    return pp.players[0]!.handedness === 'right';
  }, undefined, { timeout: 4000 });

  // Move 3D paddle freely before serving
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulatePingPongPose: (p: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulatePingPongPose({ paddleX: 0.45, paddleYaw: 0.25, paddleRoll: 0.2 });
  });
  await hostPage.waitForFunction(() => {
    const pp = (window as unknown as Record<string, { getSnapshot: (sport: string) => { players: Array<{ paddleX: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('pingpong');
    return pp.players[0]!.paddleX > 0.3;
  }, undefined, { timeout: 4000 });

  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-pingpong-loft.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-pingpong.png') });

  // Move right-handed player's paddle to the LEFT side -> switches to backhand & flips rubber color!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulatePingPongPose: (p: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulatePingPongPose({ paddleX: -0.55, paddleYaw: -0.25, paddleRoll: -0.2 });
  });
  await hostPage.waitForFunction(() => {
    const pp = (window as unknown as Record<string, { getSnapshot: (sport: string) => { players: Array<{ paddleX: number; strokeSide: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('pingpong');
    return pp.players[0]!.paddleX < -0.4 && pp.players[0]!.strokeSide === 'backhand';
  }, undefined, { timeout: 4000 });
  await hostPage.waitForTimeout(280);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-pingpong-backhand.png') });

  // Serve & verify live rally!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulatePingPongStroke: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulatePingPongStroke({ aimX: 0.35, power: 0.72, spin: 0.25 });
  });
  await hostPage.waitForFunction(() => {
    const pp = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; rallyCount: number } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('pingpong');
    return pp.phase === 'rally' && pp.rallyCount >= 1;
  }, undefined, { timeout: 6000 });
  await hostPage.waitForTimeout(260);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-pingpong-rally.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Ping Pong Neon Loft telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('Shuffleboard: Sunset Cruise Lido Deck, puck GLB & 10-zone glide, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Leo');
  await ctrl1Page.click('[data-char-id="onigiri"]');
  await ctrl1Page.click('[data-theme-color="violet"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('shuffleboard');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(220);
  await expect(hostPage.locator('body')).toContainText('15pt Hanger');
  await expect(hostPage.locator('body')).not.toContainText('hook spin');
  await expect(ctrl1Page.locator('.briefing-steps')).toContainText('Maple Cruise Deck');
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-shuffleboard-briefing.png') });

  await ctrl1Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#shuffle-pad');
  await hostPage.waitForTimeout(450);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-shuffleboard-deck.png') });
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-shuffleboard.png') });

  // Slide puck cleanly into the 10-zone!
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { simulateShuffleboardSlide: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateShuffleboardSlide({ aimAngleRad: 0, power: 0.69 });
  });
  await hostPage.waitForFunction(() => {
    const ss = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; pucks: Array<{ z: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('shuffleboard');
    return ss.phase === 'aiming' && ss.pucks.length === 1 && ss.pucks[0]!.z < -4.0;
  }, undefined, { timeout: 9000 });
  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-shuffleboard-10zone.png') });

  const telemetry = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry();
  });
  console.log(`[e2e] Shuffleboard Cruise Deck telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);

  await ctrl1Context.close();
  await hostContext.close();
});

test('2P Simultaneous Chambara Duel -> Full Match Completion -> Party Hub Win Crown & Non-Host Return', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrl1Errors: string[] = [];
  const ctrl2Errors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => { if (msg.type() === 'error') hostErrors.push(msg.text()); });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });
  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrl1Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl1Page = await ctrl1Context.newPage();
  ctrl1Page.on('console', (msg) => { if (msg.type() === 'error') ctrl1Errors.push(msg.text()); });
  ctrl1Page.on('pageerror', (err) => ctrl1Errors.push(err.message));

  const ctrl2Context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrl2Page = await ctrl2Context.newPage();
  ctrl2Page.on('console', (msg) => { if (msg.type() === 'error') ctrl2Errors.push(msg.text()); });
  ctrl2Page.on('pageerror', (err) => ctrl2Errors.push(err.message));

  await ctrl1Page.goto(controllerUrl);
  await ctrl1Page.fill('#name-input', 'Kenji');
  await ctrl1Page.click('[data-char-id="pizza"]');
  await ctrl1Page.click('[data-theme-color="sky"]');
  await ctrl1Page.click('#connect-touch-btn');
  await ctrl1Page.waitForSelector('#open-hub-btn');

  await ctrl2Page.goto(controllerUrl);
  await ctrl2Page.fill('#name-input', 'Yuki');
  await ctrl2Page.click('[data-char-id="onigiri"]');
  await ctrl2Page.click('[data-theme-color="coral"]');
  await ctrl2Page.click('#connect-touch-btn');

  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getConnectedPlayers().length === 2);
  });

  // Launch Chambara directly into briefing -> verify sport-specific phone instructions
  await ctrl1Page.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('chambara');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await expect(ctrl1Page.locator('.briefing-steps')).toContainText('Parry');
  await expect(ctrl2Page.locator('.briefing-steps')).toContainText('Ring-Out');

  // Both phones ready up -> 2P live Chambara duel (isAi === false!)
  await ctrl1Page.click('#briefing-ready-btn');
  await ctrl2Page.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrl1Page.waitForSelector('#chambara-pad');
  await ctrl2Page.waitForSelector('#chambara-pad');

  // Capture local 2P Split-Screen behind-the-player duel view!
  await hostPage.waitForTimeout(450);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-splitscreen.png') });

  const is2pHuman = await hostPage.evaluate(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ isAi: boolean; name: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
    return !cs.fighters[0]!.isAi && !cs.fighters[1]!.isAi && cs.fighters[0]!.name === 'Kenji' && cs.fighters[1]!.name === 'Yuki';
  });
  expect(is2pHuman).toBe(true);

  // Rapid simultaneous slashes from P2 to push P1 off the floating ring across 2 rounds!
  for (let round = 1; round <= 2; round++) {
    await hostPage.waitForFunction(() => {
      const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
      return cs.phase === 'fighting';
    }, undefined, { timeout: 6000 });

    for (let s = 0; s < 12; s++) {
      const done = await hostPage.evaluate(() => {
        const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
        return cs.phase !== 'fighting';
      });
      if (done) break;
      await ctrl2Page.evaluate(() => {
        (window as unknown as Record<string, { simulateChambaraAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateChambaraAction({ kind: 'slash', slashDir: 'down', power: 1.0 });
      });
      await hostPage.waitForTimeout(420);
    }
  }

  // Verify game_over and Yuki awarded Chambara win + Party Crown!
  await hostPage.waitForFunction(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; winnerPlayerId: string | null } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
    return cs.phase === 'game_over' && Boolean(cs.winnerPlayerId);
  }, undefined, { timeout: 10000 });

  const hubAfterWin = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getHubState: () => { leaderPlayerId: string | null; leaderboard: Array<{ name: string; totalWins: number; winsByGame: Record<string, number> }> } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
  });
  expect(hubAfterWin.leaderboard[0]?.name).toBe('Yuki');
  expect(hubAfterWin.leaderboard[0]?.totalWins).toBe(1);
  expect(hubAfterWin.leaderboard[0]?.winsByGame['chambara']).toBe(1);
  expect(hubAfterWin.leaderPlayerId).toBeTruthy();

  // Verify UI golden crown renders on Yuki inside Chambara HUD!
  await expect(
    hostPage.locator(`[data-leader-crown="${hubAfterWin.leaderPlayerId}"]`).first(),
  ).toBeVisible();
  await expect(hostPage.locator('body')).toContainText('NEW RECORD!');
  await expect(hostPage.locator('body')).toContainText('by Yuki');
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-new-record.png') });

  // Both phones automatically switch to split Play Again / Main Menu post-game vote pad!
  await ctrl1Page.waitForSelector('#pg-play-btn');
  await ctrl1Page.waitForSelector('#pg-menu-btn');
  await ctrl2Page.waitForSelector('#pg-play-btn');
  await ctrl2Page.waitForSelector('#pg-menu-btn');

  // Create a 1-1 tie (Host votes Play Again, Guest votes Main Menu) -> stays on game_over!
  await ctrl1Page.click('#pg-play-btn');
  await ctrl2Page.click('#pg-menu-btn');
  await expect(ctrl1Page.locator('#pg-status')).toContainText('Tie');
  await ctrl1Page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-postgame-split.png') });
  await expect(hostPage.locator('body')).toContainText('Tie — Host decides!');

  // Host overrides tie via "Force Menu" -> returns cleanly to Party Hub WITHOUT "match not counted"!
  await ctrl1Page.click('#pg-host-menu');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub', undefined, { timeout: 6000 });
  await expect(hostPage.locator('body')).not.toContainText('match not counted');

  // Verify returning to Main Menu cleared old hub votes & stopped any auto-relaunch countdown
  const hubCleared = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getHubState: () => { votes: Record<string, string>; countdownSec: number | null } }>)['__AIRSPORTS_DEBUG__']!.getHubState();
  });
  expect(Object.keys(hubCleared.votes)).toHaveLength(0);
  expect(hubCleared.countdownSec).toBeNull();

  // Verify voting for a game twice toggles (removes) the player's vote
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHubVote: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHubVote('bowling');
  });
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getHubState: () => { votedCount: number } }>)['__AIRSPORTS_DEBUG__']!.getHubState().votedCount === 1;
  }, undefined, { timeout: 4000 });
  await ctrl1Page.evaluate(() => {
    (window as unknown as Record<string, { sendHubVote: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHubVote('bowling');
  });
  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getHubState: () => { votedCount: number } }>)['__AIRSPORTS_DEBUG__']!.getHubState().votedCount === 0;
  }, undefined, { timeout: 4000 });

  expect(hostErrors).toEqual([]);
  expect(ctrl1Errors).toEqual([]);
  expect(ctrl2Errors).toEqual([]);

  await ctrl1Context.close();
  await ctrl2Context.close();
  await hostContext.close();
});

test('Chambara 4P Tournament: Single-Elimination Bracket (Best of 3), Shrinking Rings & Champion', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });
  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const roster = [
    { name: 'Kenji', char: 'pizza', color: 'sky' },
    { name: 'Yuki', char: 'onigiri', color: 'coral' },
    { name: 'Marco', char: 'burger', color: 'emerald' },
    { name: 'Sofia', char: 'carrot', color: 'amber' },
  ] as const;

  const contexts: Array<Awaited<ReturnType<typeof browser.newContext>>> = [];
  const pages: Array<Awaited<ReturnType<typeof hostContext.newPage>>> = [];
  for (const pl of roster) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pg = await ctx.newPage();
    pg.on('console', (msg) => { if (msg.type() === 'error') hostErrors.push(`[${pl.name}] ${msg.text()}`); });
    pg.on('pageerror', (err) => hostErrors.push(`[${pl.name}] ${err.message}`));
    await pg.goto(controllerUrl);
    await pg.fill('#name-input', pl.name);
    await pg.click(`[data-char-id="${pl.char}"]`);
    await pg.click(`[data-theme-color="${pl.color}"]`);
    await pg.click('#connect-touch-btn');
    contexts.push(ctx);
    pages.push(pg);
  }

  await hostPage.waitForFunction(() => {
    return (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!.getConnectedPlayers().length === 4;
  }, undefined, { timeout: 15000 });

  // Host launches Chambara directly into 4-player single-elimination bracket!
  await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { launchGame: (g: string, skip?: boolean) => void }>)['__AIRSPORTS_DEBUG__']!;
    dbg.launchGame('chambara', true);
  });
  await hostPage.waitForFunction(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; tournament: unknown } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
    return cs.phase === 'bracket_intro' && Boolean(cs.tournament);
  });
  await hostPage.waitForTimeout(350);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-bracket-start.png') });

  const playMatch = async (winnerSlot: number, expectedNextPhase: string) => {
    await hostPage.evaluate(() => {
      (window as unknown as Record<string, { applyInput: (sport: string, input: object) => void }>)['__AIRSPORTS_DEBUG__']!.applyInput('chambara', { type: 'ADVANCE_BRACKET' });
    });
    for (let r = 0; r < 2; r++) {
      await hostPage.waitForFunction(() => {
        const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
        return cs.phase === 'fighting';
      }, undefined, { timeout: 8000 });
      for (let s = 0; s < 12; s++) {
        const st = await hostPage.evaluate(() => {
          return (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara').phase;
        });
        if (st !== 'fighting') break;
        await pages[winnerSlot]!.evaluate(() => {
          (window as unknown as Record<string, { simulateChambaraAction: (a: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateChambaraAction({ kind: 'slash', slashDir: 'down', power: 1.0 });
        });
        await hostPage.waitForTimeout(420);
      }
    }
    await hostPage.waitForFunction(
      (exp) => {
        const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chambara');
        return cs.phase === exp;
      },
      expectedNextPhase,
      { timeout: 10000 },
    );
  };

  // SF1: Kenji (slot 0) wins Best-of-3 vs Yuki (slot 1)
  await playMatch(0, 'bracket_between');
  await hostPage.waitForTimeout(300);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-bracket-after-sf1.png') });

  // SF2: Sofia (slot 3) wins Best-of-3 vs Marco (slot 2)
  await playMatch(3, 'bracket_between');

  // Grand Final: Sofia (slot 3) defeats Kenji (slot 0) -> Champion!
  await playMatch(3, 'game_over');
  await hostPage.waitForTimeout(300);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chambara-bracket-final.png') });

  const finalState = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getSnapshot: (sport: string) => { tournament: { championId: string | null } | null }; getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!;
    return { championId: dbg.getSnapshot('chambara').tournament?.championId, drawCalls: dbg.getTelemetry().drawCalls };
  });
  expect(finalState.championId).toBeTruthy();
  expect(finalState.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);

  for (const ctx of contexts) await ctx.close();
  await hostContext.close();
});

test('Air Hockey: Neon top-down table, overhead food players & mallets, puck strike, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrlContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (msg) => { if (msg.type() === 'error') ctrlErrors.push(msg.text()); });
  ctrlPage.on('pageerror', (err) => ctrlErrors.push(err.message));

  await ctrlPage.goto(controllerUrl);
  await ctrlPage.fill('#name-input', 'Luca');
  await ctrlPage.click('[data-char-id="pizza"]');
  await ctrlPage.click('[data-theme-color="sky"]');
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#open-hub-btn');

  await ctrlPage.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('airhockey');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(240);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-airhockey-briefing.png') });

  await ctrlPage.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await ctrlPage.waitForSelector('#airhockey-pad');
  await hostPage.waitForTimeout(420);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-airhockey-table.png') });
  await ctrlPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-airhockey.png') });

  // Drive mallet forward into the puck from the controller
  await ctrlPage.evaluate(() => {
    const c = (window as unknown as Record<string, { simulateAirHockeyPose: (x: number, y: number) => void }>)['__AIRSPORTS_CONTROLLER__']!;
    c.simulateAirHockeyPose(0, -0.4);
  });
  await hostPage.waitForTimeout(160);
  await ctrlPage.evaluate(() => {
    const c = (window as unknown as Record<string, { simulateAirHockeyPose: (x: number, y: number) => void }>)['__AIRSPORTS_CONTROLLER__']!;
    c.simulateAirHockeyPose(0.05, 0.95);
  });
  await hostPage.waitForTimeout(260);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-airhockey-action.png') });

  const telemetry = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number }; getSnapshot: (sport: string) => { players: Array<{ malletZ: number }>; puckPos: { z: number } } }>)['__AIRSPORTS_DEBUG__']!;
    return { ...dbg.getTelemetry(), snap: dbg.getSnapshot('airhockey') };
  });
  console.log(`[e2e] Air Hockey telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(telemetry.snap.players[0]!.malletZ).toBeLessThan(1.3);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('Tennis 2v2: overhead 4-box pointer pick with bot autofill, single-camera doubles rally, briefing, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrlContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (msg) => { if (msg.type() === 'error') ctrlErrors.push(msg.text()); });
  ctrlPage.on('pageerror', (err) => ctrlErrors.push(err.message));

  await ctrlPage.goto(controllerUrl);
  await ctrlPage.fill('#name-input', 'Sara');
  await ctrlPage.click('[data-char-id="burger"]');
  await ctrlPage.click('[data-theme-color="emerald"]');
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#open-hub-btn');

  await ctrlPage.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('tennis');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(240);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-tennis-briefing.png') });

  await ctrlPage.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getMode: () => string; getSnapshot: (sport: string) => { phase: string } }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getMode() === 'game' && dbg.getSnapshot('tennis').phase === 'pick_slots';
  });
  await hostPage.waitForTimeout(420);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-tennis-pick.png') });

  // Select Team A Right (slot 1), leave remaining 3 boxes for bot autofill, and start match!
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateTennisSelectSlot: (idx: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTennisSelectSlot(1);
  });
  await hostPage.waitForFunction(() => {
    const ts = (window as unknown as Record<string, { getSnapshot: (sport: string) => { pickAssignments: Array<{ name: string } | null> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('tennis');
    return ts.pickAssignments[1]?.name === 'Sara';
  });
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateTennisStartMatch: () => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTennisStartMatch();
  });
  await hostPage.waitForFunction(() => {
    const ts = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; slots: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('tennis');
    return ts.phase === 'serve' || ts.phase === 'rally';
  });
  await ctrlPage.waitForSelector('#tennis-pad');
  await hostPage.waitForTimeout(550);
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateTennisSwing: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateTennisSwing({ aimX: 0.25, power: 0.78, shotType: 'forehand' });
  });
  await hostPage.waitForTimeout(250);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-tennis-court.png') });
  await ctrlPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-tennis.png') });

  const telemetry = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number }; getSnapshot: (sport: string) => { slots: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    return { ...dbg.getTelemetry(), aiCount: dbg.getSnapshot('tennis').slots.filter((s) => s.isAi).length };
  });
  console.log(`[e2e] Tennis 2v2 telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS, bots=${telemetry.aiCount}`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(telemetry.aiCount).toBe(3);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('Clay Shooting: behind-the-back translucent POV, animated trap launch, pinpoint aim & shatter, < 35 DC', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (msg) => {
    if (msg.type() === 'error') hostErrors.push(msg.text());
  });
  hostPage.on('pageerror', (err) => hostErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode: () => string; getLoadedCharacterGlbs: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg && dbg.getRoomCode().length === 4 && dbg.getLoadedCharacterGlbs().length === 14);
  });

  const controllerUrl = await hostPage.evaluate(() => {
    return (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl();
  });

  const ctrlContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (msg) => { if (msg.type() === 'error') ctrlErrors.push(msg.text()); });
  ctrlPage.on('pageerror', (err) => ctrlErrors.push(err.message));

  await ctrlPage.goto(controllerUrl);
  await ctrlPage.fill('#name-input', 'Elena');
  await ctrlPage.click('[data-char-id="carrot"]');
  await ctrlPage.click('[data-theme-color="tangerine"]');
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#open-hub-btn');

  await ctrlPage.click('#open-hub-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('clayshooting');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await hostPage.waitForTimeout(240);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-clay-briefing.png') });

  await ctrlPage.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getMode: () => string; getSnapshot: (sport: string) => { phase: string; clays: Array<{ alive: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const cs = dbg.getSnapshot('clayshooting');
    return dbg.getMode() === 'game' && cs.phase === 'flying' && cs.clays.some((c) => c.alive);
  }, undefined, { timeout: 8000 });
  await ctrlPage.waitForSelector('#clay-pad');

  // Aim at the live clay position and capture the behind-the-back POV + pinpoint reticle!
  const aim = await hostPage.evaluate(() => {
    const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { clays: Array<{ alive: boolean; pos: { x: number; y: number; z: number } }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('clayshooting');
    const c = cs.clays.find((t) => t.alive)!;
    const dx = c.pos.x - 0;
    const dy = c.pos.y - 1.48;
    const dz = c.pos.z - 3.6;
    const horiz = Math.max(0.001, Math.hypot(dx, dz));
    const yawRight = Math.atan2(dx, -dz);
    const pitch = Math.atan2(dy, horiz);
    return {
      aimX: Math.max(-1, Math.min(1, yawRight / 0.56)),
      aimY: Math.max(-1, Math.min(1, (pitch - 0.16) / 0.34)),
    };
  });
  await ctrlPage.evaluate(({ aimX, aimY }) => {
    (window as unknown as Record<string, { simulateClayAim: (x: number, y: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateClayAim(aimX, aimY);
  }, aim);
  await hostPage.waitForTimeout(160);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-clay-aim.png') });
  await ctrlPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-clay.png') });

  // Re-compute exact clay coord right before firing (zero spread!) and shatter it!
  // The shot reaches the Host a little later, so further attempts lead the target.
  await actUntil(
    async (attempt) => {
      const shotAim = await hostPage.evaluate((leadSec) => {
        const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; shellsLeft: number; clays: Array<{ alive: boolean; pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number } }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('clayshooting');
        const c = cs.clays.find((t) => t.alive);
        if (!c || cs.phase !== 'flying' || cs.shellsLeft <= 0) return null;
        const dx = c.pos.x + c.vel.x * leadSec;
        const dy = c.pos.y + c.vel.y * leadSec - 1.48;
        const dz = c.pos.z + c.vel.z * leadSec - 3.6;
        const horiz = Math.max(0.001, Math.hypot(dx, dz));
        return {
          aimX: Math.max(-1, Math.min(1, Math.atan2(dx, -dz) / 0.56)),
          aimY: Math.max(-1, Math.min(1, (Math.atan2(dy, horiz) - 0.16) / 0.34)),
        };
      }, (attempt % 4) * 0.06);
      if (!shotAim) return;
      await ctrlPage.evaluate((sa) => {
        (window as unknown as Record<string, { simulateClayShot: (s: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateClayShot({ ...sa, source: 'keyboard' });
      }, shotAim);
    },
    () => hostPage.evaluate(() => {
      const cs = (window as unknown as Record<string, { getSnapshot: (sport: string) => { players: Array<{ totalScore: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('clayshooting');
      return cs.players[0]!.totalScore >= 100;
    }),
    { everyMs: 350 },
  );
  await hostPage.waitForTimeout(100);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-clay-shatter.png') });

  const telemetry = await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getTelemetry();
  });
  console.log(`[e2e] Clay Shooting telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('Controller 3D character preview carousel: GLB renders, arrows cycle with wave, drag spins Y axis', async ({
  browser,
}) => {
  const ctrlErrors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') ctrlErrors.push(msg.text());
  });
  page.on('pageerror', (err) => ctrlErrors.push(err.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  await page.goto(`http://127.0.0.1:${CONTROLLER_PORT}/?room=ABCD&sig=${encodeURIComponent(sigUrl)}`);
  await page.waitForSelector('#char-preview-canvas');
  await page.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getCharPreviewState: () => { meshLoaded: boolean } | null }>)['__AIRSPORTS_CONTROLLER__'];
    return Boolean(dbg?.getCharPreviewState()?.meshLoaded);
  }, undefined, { timeout: 10000 });

  // Jump to Fries, wait for GLB load & greeting wave mid-frame, capture!
  await page.click('[data-char-id="fries"]');
  await page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getCharPreviewState: () => { characterId: string; meshLoaded: boolean; greetingActive: boolean } | null }>)['__AIRSPORTS_CONTROLLER__']!.getCharPreviewState();
    return st?.characterId === 'fries' && st.meshLoaded;
  });
  await page.waitForTimeout(260);
  const labelFries = await page.textContent('#selected-char-label');
  expect(labelFries).toContain('Fries');
  const greetState = await page.evaluate(() => {
    return (window as unknown as Record<string, { getCharPreviewState: () => { greetingActive: boolean } | null }>)['__AIRSPORTS_CONTROLLER__']!.getCharPreviewState();
  });
  expect(greetState?.greetingActive).toBe(true);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-join-3d.png') });

  // Next arrow -> Soda, Prev arrow -> back to Fries
  await page.click('#char-next-btn');
  await page.waitForFunction(() => {
    const st = (window as unknown as Record<string, { getCharPreviewState: () => { characterId: string; meshLoaded: boolean } | null }>)['__AIRSPORTS_CONTROLLER__']!.getCharPreviewState();
    return st?.characterId === 'soda' && st.meshLoaded;
  });
  expect(await page.textContent('#selected-char-label')).toContain('Soda');
  await page.click('#char-prev-btn');
  await page.waitForFunction(() => {
    return (window as unknown as Record<string, { getCharPreviewState: () => { characterId: string } | null }>)['__AIRSPORTS_CONTROLLER__']!.getCharPreviewState()?.characterId === 'fries';
  });

  // Switch to Soda & drag horizontally across canvas to spin around vertical Y axis!
  await page.click('#char-next-btn');
  await page.waitForTimeout(250);
  const box = (await page.locator('#char-preview-canvas').boundingBox())!;
  const cy = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.25, cy);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.72, cy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const rotState = await page.evaluate(() => {
    return (window as unknown as Record<string, { getCharPreviewState: () => { yaw: number; characterId: string } | null }>)['__AIRSPORTS_CONTROLLER__']!.getCharPreviewState();
  });
  expect(Math.abs(rotState?.yaw ?? 0)).toBeGreaterThan(0.3);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'controller-join-3d-rotated.png') });

  expect(ctrlErrors).toEqual([]);
  await ctx.close();
});

test('Cornhole: twilight backyard, behind-the-back POV, toss scores on board/hole (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const ctrlContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ctrlPage = await ctrlContext.newPage();
  ctrlPage.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  ctrlPage.on('pageerror', (e) => ctrlErrors.push(e.message));
  await ctrlPage.goto(controllerUrl);
  await ctrlPage.fill('#name-input', 'Marco');
  await ctrlPage.click('[data-char-id="burger"]');
  await ctrlPage.click('#connect-touch-btn');
  await ctrlPage.waitForSelector('#open-hub-btn');

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('cornhole', true);
  });
  await ctrlPage.waitForSelector('#ch-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number } }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getTelemetry().drawCalls > 0;
  }, undefined, { timeout: 10000 });
  await hostPage.waitForTimeout(350);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-cornhole-aim.png') });

  // Trigger a center toss aimed onto the board / hole
  await ctrlPage.evaluate(() => {
    (window as unknown as Record<string, { simulateCornholeToss: (t: Record<string, unknown>) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateCornholeToss({
      power: 0.62,
      loft: 0.62,
      aimAngleRad: 0,
      lateralOffset: 0,
      source: 'keyboard',
    });
  });

  await hostPage.waitForFunction(() => {
    const ch = (window as unknown as Record<string, { getSnapshot: (sport: string) => { phase: string; bags: Array<{ state: string; scoredPts: number }>; players: Array<{ totalScore: number; bagsRemaining: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('cornhole');
    return ch.phase === 'aiming' && ch.bags.length >= 1 && ch.players[0]!.bagsRemaining < 4;
  }, undefined, { timeout: 8000 });

  const chSnap = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { bags: Array<{ state: string; scoredPts: number }>; players: Array<{ totalScore: number; bagsRemaining: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('cornhole'),
  );
  console.log('[e2e] Cornhole bag result:', chSnap.bags[0]);
  expect(chSnap.bags[0]!.state).toBe('hole');
  expect(chSnap.bags[0]!.scoredPts).toBe(3);

  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-cornhole.png') });
  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] Cornhole telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await ctrlContext.close();
  await hostContext.close();
});

test('Sky Dogfight: 2P split-screen, overheat reload ring, balloon pop & shield block (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Luca');
  await c1.click('[data-char-id="pizza"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');

  const c2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c2 = await c2Ctx.newPage();
  c2.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c2.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c2.goto(controllerUrl);
  await c2.fill('#name-input', 'Giulia');
  await c2.click('[data-char-id="nigiri"]');
  await c2.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().length === 2;
  });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('dogfight', true);
  });
  await c1.waitForSelector('#df-pad');
  await c2.waitForSelector('#df-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getSnapshot: (sport: string) => { phase: string; fighters: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const df = dbg.getSnapshot('dogfight');
    return dbg.getTelemetry().drawCalls > 0 && df.phase === 'fighting' && !df.fighters[1]!.isAi;
  }, undefined, { timeout: 10000 });

  // Hold fire on P1 until weapon overheats & reload ring activates
  await hostPage.evaluate(() => {
    const dbg = (window as unknown as Record<string, { applyInput: (sport: string, input: object) => void; getSnapshot: (sport: string) => { fighters: Array<{ playerId: string }> } }>)['__AIRSPORTS_DEBUG__']!;
    const { playerId } = dbg.getSnapshot('dogfight').fighters[0]!;
    dbg.applyInput('dogfight', { type: 'FLIGHT_INPUT', playerId, roll: 0.15, pitch: 0.1, firing: true });
  });
  await hostPage.waitForFunction(() => {
    const f0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ overheated: boolean; reloadProgress: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('dogfight').fighters[0]!;
    return f0.overheated && f0.reloadProgress > 0;
  }, undefined, { timeout: 12000 });

  // Pop one balloon on P2 -> activates 3.2s shield & blocks immediate follow-up pop
  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { applyInput: (sport: string, input: object) => void }>)['__AIRSPORTS_DEBUG__']!.applyInput('dogfight', { type: 'DEBUG_HIT', targetIndex: 1 });
  });
  const afterHit1 = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ balloons: number; shieldTimer: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('dogfight').fighters[1]!,
  );
  expect(afterHit1.balloons).toBe(2);
  expect(afterHit1.shieldTimer).toBeGreaterThan(0);

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { applyInput: (sport: string, input: object) => void }>)['__AIRSPORTS_DEBUG__']!.applyInput('dogfight', { type: 'DEBUG_HIT', targetIndex: 1 });
  });
  const afterHit2 = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ balloons: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('dogfight').fighters[1]!,
  );
  expect(afterHit2.balloons).toBe(2);

  await hostPage.waitForTimeout(180);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-dogfight.png') });

  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] Sky Dogfight 2P split-screen telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await c2Ctx.close();
  await hostContext.close();
});

test('Chef Flip: 2P simultaneous flipping, 3 level catches serve dish, tilted drop resets combo (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Sofia');
  await c1.click('[data-char-id="tomato"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');

  const c2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c2 = await c2Ctx.newPage();
  c2.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c2.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c2.goto(controllerUrl);
  await c2.fill('#name-input', 'Matteo');
  await c2.click('[data-char-id="bacon"]');
  await c2.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().length === 2;
  });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('chefflip', true);
  });
  await c1.waitForSelector('#cf-pad');
  await c2.waitForSelector('#cf-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getSnapshot: (sport: string) => { chefs: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const cf = dbg.getSnapshot('chefflip');
    return dbg.getTelemetry().drawCalls > 0 && cf.chefs.length === 2 && !cf.chefs[1]!.isAi;
  }, undefined, { timeout: 10000 });

  // Perform 3 level flips on P1 to catch & serve a dish!
  const flipPan = (tiltX: number) =>
    hostPage.evaluate((tx) => {
      const dbg = (window as unknown as Record<string, { applyInput: (sport: string, input: object) => void; getSnapshot: (sport: string) => { chefs: Array<{ playerId: string }> } }>)['__AIRSPORTS_DEBUG__']!;
      const { playerId } = dbg.getSnapshot('chefflip').chefs[0]!;
      const flip = { power: 0.56, spinBoost: 1, source: 'keyboard', clientTimestampMs: 0 };
      dbg.applyInput('chefflip', { type: 'PAN_TILT', playerId, tiltX: tx, tiltY: 0 });
      dbg.applyInput('chefflip', { type: 'PAN_FLIP', playerId, flip });
    }, tiltX);
  const readChef = () =>
    hostPage.evaluate(() =>
      (window as unknown as Record<string, { getSnapshot: (sport: string) => { chefs: Array<{ combo: number; foodState: string }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chefflip').chefs[0]!,
    );
  // Flips sent while the food is airborne or during the 0.32s cooldown are ignored by the game
  for (let i = 0; i < 3; i++) {
    let shotTaken = i !== 1;
    await actUntil(
      () => flipPan(0),
      async () => {
        const chef = await readChef();
        if (!shotTaken && chef.foodState === 'airborne') {
          shotTaken = true;
          await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-chefflip.png') });
        }
        return chef.combo >= i + 1 && chef.foodState === 'cooking';
      },
      { everyMs: 200 },
    );
  }

  const servedSnap = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { chefs: Array<{ score: number; combo: number; dishesServed: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('chefflip').chefs[0]!,
  );
  console.log('[e2e] Chef Flip after 3 level catches:', servedSnap);
  expect(servedSnap.score).toBeGreaterThan(0);
  expect(servedSnap.dishesServed).toBeGreaterThanOrEqual(1);

  // Tilted flip drops food and resets combo to 0
  await actUntil(
    () => flipPan(0.9),
    async () => (await readChef()).combo === 0,
    { everyMs: 200 },
  );

  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] Chef Flip 2P telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await c2Ctx.close();
  await hostContext.close();
});

test('River Rafting: 2P alpine canyon kayak race, alternating L/R paddling advances racer (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Elena');
  await c1.click('[data-char-id="carrot"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');

  const c2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c2 = await c2Ctx.newPage();
  c2.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c2.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c2.goto(controllerUrl);
  await c2.fill('#name-input', 'Paolo');
  await c2.click('[data-char-id="hotdog"]');
  await c2.click('[data-theme-color="coral"]');
  await c2.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().length === 2;
  });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('rafting', true);
  });
  await c1.waitForSelector('#rf-pad');
  await c2.waitForSelector('#rf-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getSnapshot: (sport: string) => { phase: string; boats: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const rf = dbg.getSnapshot('rafting');
    return dbg.getTelemetry().drawCalls > 0 && rf.phase === 'racing' && rf.boats.length >= 2 && !rf.boats[1]!.isAi;
  }, undefined, { timeout: 10000 });

  // Alternating L/R paddle strokes from P1 controller drive kayak forward
  for (const side of ['left', 'right', 'left', 'right', 'left'] as const) {
    await c1.evaluate((s) => {
      (window as unknown as Record<string, { simulateRaftingStroke: (side: string, power?: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateRaftingStroke(s, 0.95);
    }, side);
    await hostPage.waitForTimeout(280);
  }

  await hostPage.waitForFunction(() => {
    const b0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { boats: Array<{ z: number; vz: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('rafting').boats[0]!;
    return b0.z > 8 && b0.vz > 4;
  }, undefined, { timeout: 6000 });

  const rfSnap = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { boats: Array<{ z: number; vz: number; rhythmCombo: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('rafting'),
  );
  console.log('[e2e] River Rafting P1 state:', rfSnap.boats[0]);
  expect(rfSnap.boats[0]!.z).toBeGreaterThan(8);
  expect(rfSnap.boats[0]!.vz).toBeGreaterThan(4);

  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-rafting.png') });
  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] River Rafting 2P telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await c2Ctx.close();
  await hostContext.close();
});

test('Bumper Sumo: 2P+2AI tilting Smash Plate, shove dash & arena shrink (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Kenji');
  await c1.click('[data-char-id="onigiri"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');

  const c2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c2 = await c2Ctx.newPage();
  c2.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c2.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c2.goto(controllerUrl);
  await c2.fill('#name-input', 'Yuki');
  await c2.click('[data-char-id="gyoza"]');
  await c2.click('[data-theme-color="coral"]');
  await c2.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().length === 2;
  });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('sumo', true);
  });
  await c1.waitForSelector('#sm-pad');
  await c2.waitForSelector('#sm-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getSnapshot: (sport: string) => { phase: string; fighters: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const sm = dbg.getSnapshot('sumo');
    return dbg.getTelemetry().drawCalls > 0 && sm.phase === 'fighting' && sm.fighters.length === 4 && !sm.fighters[1]!.isAi && sm.fighters[2]!.isAi;
  }, undefined, { timeout: 10000 });

  // Trigger a shove from P1 controller and verify dash/cooldown engages
  await c1.evaluate(() => {
    (window as unknown as Record<string, { simulateSumoShove: (dx?: number, dz?: number, power?: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateSumoShove(0.6, -0.8, 0.95);
  });
  await hostPage.waitForFunction(() => {
    const f0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ dashCooldown: number; dashTimer: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('sumo').fighters[0]!;
    return f0.dashCooldown > 0 || f0.dashTimer > 0;
  }, undefined, { timeout: 5000 });

  await hostPage.waitForTimeout(350);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-sumo.png') });

  const smSnap = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { plateRadius: number; plateTiltX: number; plateTiltZ: number; fighters: Array<{ dashCooldown: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('sumo'),
  );
  console.log('[e2e] Bumper Sumo snapshot:', { plateRadius: smSnap.plateRadius, plateTiltX: smSnap.plateTiltX, plateTiltZ: smSnap.plateTiltZ });
  expect(smSnap.plateRadius).toBeGreaterThan(0);

  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] Bumper Sumo 4-fighter telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await c2Ctx.close();
  await hostContext.close();
});

test('Jet Ski: 2P tropical bay wave slalom, wave jump & turbo boost (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Chiara');
  await c1.click('[data-char-id="soda"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');

  const c2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c2 = await c2Ctx.newPage();
  c2.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c2.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c2.goto(controllerUrl);
  await c2.fill('#name-input', 'Diego');
  await c2.click('[data-char-id="fries"]');
  await c2.click('[data-theme-color="amber"]');
  await c2.click('#connect-touch-btn');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getConnectedPlayers: () => unknown[] }>)['__AIRSPORTS_DEBUG__']!;
    return dbg.getConnectedPlayers().length === 2;
  });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('jetski', true);
  });
  await c1.waitForSelector('#js-pad');
  await c2.waitForSelector('#js-pad');
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number }; getSnapshot: (sport: string) => { phase: string; riders: Array<{ isAi: boolean }> } }>)['__AIRSPORTS_DEBUG__']!;
    const js = dbg.getSnapshot('jetski');
    return dbg.getTelemetry().drawCalls > 0 && js.phase === 'racing' && js.riders.length >= 2 && !js.riders[1]!.isAi;
  }, undefined, { timeout: 10000 });

  // Trigger wave jump and turbo boost from P1 controller
  await c1.evaluate(() => {
    (window as unknown as Record<string, { simulateJetSkiAction: (k: 'jump' | 'boost', p?: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateJetSkiAction('jump', 0.95);
  });
  await hostPage.waitForFunction(() => {
    const r0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { riders: Array<{ airborne: boolean; y: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('jetski').riders[0]!;
    return r0.airborne || r0.y > 0.6;
  }, undefined, { timeout: 5000 });

  await hostPage.waitForTimeout(220);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-jetski.png') });

  await c1.evaluate(() => {
    (window as unknown as Record<string, { simulateJetSkiAction: (k: 'jump' | 'boost', p?: number) => void }>)['__AIRSPORTS_CONTROLLER__']!.simulateJetSkiAction('boost', 0.95);
  });
  await hostPage.waitForTimeout(400);

  const jsSnap = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getSnapshot: (sport: string) => { riders: Array<{ z: number; vz: number; boostTimer: number; boostGauge: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('jetski'),
  );
  console.log('[e2e] Jet Ski P1 state:', jsSnap.riders[0]);
  expect(jsSnap.riders[0]!.z).toBeGreaterThan(10);
  expect(jsSnap.riders[0]!.vz).toBeGreaterThan(10);

  const telemetry = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getTelemetry: () => { drawCalls: number; triangles: number } }>)['__AIRSPORTS_DEBUG__']!.getTelemetry(),
  );
  console.log(`[e2e] Jet Ski 2P telemetry: ${telemetry.drawCalls} DC, ${telemetry.triangles} TRIS`);
  expect(telemetry.drawCalls).toBeLessThan(35);
  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await c2Ctx.close();
  await hostContext.close();
});

test('Wave 3 Hub Page 3 voting, 1P Jet Ski translucent POV & clean sport-switch disposal (< 35 DC)', async ({
  browser,
}) => {
  const hostErrors: string[] = [];
  const ctrlErrors: string[] = [];
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const hostPage = await hostContext.newPage();
  hostPage.on('console', (m) => { if (m.type() === 'error') hostErrors.push(m.text()); });
  hostPage.on('pageerror', (e) => hostErrors.push(e.message));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await hostPage.waitForFunction(() => {
    const dbg = (window as unknown as Record<string, { getRoomCode?: () => string; getLoadedCharacterGlbs?: () => string[] }>)['__AIRSPORTS_DEBUG__'];
    return Boolean(dbg?.getRoomCode?.()?.length === 4 && (dbg.getLoadedCharacterGlbs?.().length ?? 0) === 14);
  });
  const controllerUrl = await hostPage.evaluate(() =>
    (window as unknown as Record<string, { getControllerUrl: () => string }>)['__AIRSPORTS_DEBUG__']!.getControllerUrl(),
  );

  const c1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const c1 = await c1Ctx.newPage();
  c1.on('console', (m) => { if (m.type() === 'error') ctrlErrors.push(m.text()); });
  c1.on('pageerror', (e) => ctrlErrors.push(e.message));
  await c1.goto(controllerUrl);
  await c1.fill('#name-input', 'Solo');
  await c1.click('[data-char-id="pizza"]');
  await c1.click('[data-theme-color="sky"]');
  await c1.click('#connect-touch-btn');
  await c1.waitForSelector('#open-hub-btn');
  await c1.click('#open-hub-btn');

  // Navigate to Party Hub Page 3 and verify all 3 Wave 3 game tiles render cleanly
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');
  await c1.click('#hub-next-btn');
  await hostPage.waitForTimeout(150);
  await c1.click('#hub-next-btn');
  await hostPage.waitForSelector('[data-hub-game="rafting"]');
  await hostPage.waitForSelector('[data-hub-game="sumo"]');
  await hostPage.waitForSelector('[data-hub-game="jetski"]');
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-party-hub-page3.png') });

  // Launch 1P Jet Ski via briefing, verify translucent behind-the-back POV & real touch button tap
  await c1.evaluate(() => {
    (window as unknown as Record<string, { sendHostForceStart: (g: string) => void }>)['__AIRSPORTS_CONTROLLER__']!.sendHostForceStart('jetski');
  });
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'briefing');
  await c1.click('#briefing-ready-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'game');
  await c1.waitForSelector('#js-jmp');
  await hostPage.waitForTimeout(350);
  await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'host-jetski-1p.png') });

  // Tap real DOM touch jump button on controller
  await c1.dispatchEvent('#js-jmp', 'pointerdown');
  await hostPage.waitForFunction(() => {
    const r0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { riders: Array<{ airborne: boolean; y: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('jetski').riders[0]!;
    return r0.airborne || r0.y > 0.6;
  }, undefined, { timeout: 5000 });

  // Verify clean scene dispose & switch: jetski -> sumo -> rafting -> hub with 0 errors
  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('sumo', true);
  });
  await c1.waitForSelector('#sm-shove');
  await c1.dispatchEvent('#sm-shove', 'pointerdown');
  await hostPage.waitForFunction(() => {
    const f0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { fighters: Array<{ dashCooldown: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('sumo').fighters[0]!;
    return f0.dashCooldown > 0;
  }, undefined, { timeout: 5000 });

  await hostPage.evaluate(() => {
    (window as unknown as Record<string, { launchGame: (g: string, skip: boolean) => void }>)['__AIRSPORTS_DEBUG__']!.launchGame('rafting', true);
  });
  await c1.waitForSelector('#rf-l');
  await c1.dispatchEvent('#rf-l', 'pointerdown');
  await hostPage.waitForFunction(() => {
    const b0 = (window as unknown as Record<string, { getSnapshot: (sport: string) => { boats: Array<{ rhythmCombo: number }> } }>)['__AIRSPORTS_DEBUG__']!.getSnapshot('rafting').boats[0]!;
    return b0.rhythmCombo >= 1;
  }, undefined, { timeout: 5000 });

  await c1.click('#exit-menu-btn');
  await hostPage.waitForFunction(() => (window as unknown as Record<string, { getMode: () => string }>)['__AIRSPORTS_DEBUG__']!.getMode() === 'hub');

  expect(hostErrors).toEqual([]);
  expect(ctrlErrors).toEqual([]);

  await c1Ctx.close();
  await hostContext.close();
});

test('Sessions: TV and phone reloads resume the party, a second window or tab takes over cleanly', async ({
  browser,
}) => {
  type Debug = {
    getRoomCode: () => string;
    getControllerUrl: () => string;
    getConnectedPlayers: () => Array<{ playerId: string; connected: boolean }>;
    getHubState: () => { mode: string; leaderboard: Array<{ playerId: string; totalWins: number }> };
    awardTestWin: (playerId: string) => void;
    enterHub: () => void;
    launchGame: (id: string, skipBriefing?: boolean) => void;
  };
  type Phone = { getState: () => { screen: string; playerId: string; reconnecting: boolean; hub: { mode: string } } };
  const tv = <T,>(page: Page, fn: (d: Debug) => T) =>
    page.evaluate(`(${fn.toString()})(window.__AIRSPORTS_DEBUG__)`) as Promise<T>;
  const phoneState = (page: Page) =>
    page.evaluate(() => (window as unknown as Record<string, Phone>)['__AIRSPORTS_CONTROLLER__']!.getState());

  const hostContext = await browser.newContext();
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const hostPage = await hostContext.newPage();
  const phone = await phoneContext.newPage();
  const errors: string[] = [];
  for (const page of [hostPage, phone]) page.on('pageerror', (e) => errors.push(String(e)));

  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const ctrlOrigin = `http://127.0.0.1:${CONTROLLER_PORT}`;
  await hostPage.goto(
    `http://127.0.0.1:${HOST_PORT}/?debug=1&sig=${encodeURIComponent(sigUrl)}&controller=${encodeURIComponent(ctrlOrigin)}`,
  );
  await expect.poll(() => tv(hostPage, (d) => d?.getRoomCode() ?? '')).toHaveLength(4);
  const roomCode = await tv(hostPage, (d) => d.getRoomCode());
  await phone.goto(await tv(hostPage, (d) => d.getControllerUrl()));
  await phone.fill('#name-input', 'Ada');
  await phone.click('#connect-touch-btn');
  await expect.poll(async () => (await phoneState(phone)).screen).toBe('play');
  const { playerId } = await phoneState(phone);
  await expect.poll(() => tv(hostPage, (d) => d.getConnectedPlayers().length)).toBe(1);
  await tv(hostPage, (d) => {
    d.enterHub();
    d.awardTestWin(d.getConnectedPlayers()[0]!.playerId);
    d.launchGame('darts', true);
  });

  const expectPartyOn = async (page: Page) => {
    await expect
      .poll(() => tv(page, (d) => d && [d.getRoomCode(), ...d.getConnectedPlayers().map((p) => `${p.playerId}:${p.connected}`)]), {
        timeout: 15000,
      })
      .toEqual([roomCode, `${playerId}:true`]);
    const hub = await tv(page, (d) => d.getHubState());
    expect(hub.mode).toBe('hub');
    expect(hub.leaderboard).toMatchObject([{ playerId, totalWins: 1 }]);
  };

  // TV reload mid-match: same room, player and wins, straight to the Hub
  await hostPage.reload();
  await expect(hostPage.getByText('Match interrupted')).toBeVisible();
  await expectPartyOn(hostPage);
  await expect.poll(async () => (await phoneState(phone)).hub.mode, { timeout: 15000 }).toBe('hub');

  // Phone reload: back on the same seat without a tap
  await phone.reload();
  await expect.poll(async () => phoneState(phone), { timeout: 15000 }).toMatchObject({ screen: 'play', playerId });
  await expectPartyOn(hostPage);

  // The QR code scanned twice: the newest tab plays, the older one steps aside
  const secondTab = await phoneContext.newPage();
  await secondTab.goto(phone.url());
  await secondTab.click('#connect-touch-btn');
  await expect.poll(async () => phoneState(secondTab), { timeout: 15000 }).toMatchObject({ screen: 'play', playerId });
  await expect.poll(async () => (await phoneState(phone)).screen, { timeout: 15000 }).toBe('join');
  await expect(phone.getByText('Playing in another tab')).toBeVisible();
  await phone.waitForTimeout(4000);
  expect(await phoneState(secondTab)).toMatchObject({ screen: 'play', playerId, reconnecting: false });

  // TV window duplicated: the new one owns the party, the old one says so and can take it back
  const popup = hostContext.waitForEvent('page');
  await hostPage.evaluate(() => void window.open(location.href));
  const secondTv = await popup;
  await expectPartyOn(secondTv);
  await expect(hostPage.getByText('Party open in another window')).toBeVisible();
  await hostPage.waitForTimeout(3500);
  await expectPartyOn(secondTv);
  await hostPage.click('text=Play here instead');
  await expectPartyOn(hostPage);
  await expect(secondTv.getByText('Party open in another window')).toBeVisible();

  expect(errors).toEqual([]);
  await phoneContext.close();
  await hostContext.close();
});

test('Sessions: a tab that was reconnecting does not take the seat back from a newer tab', async ({ browser }) => {
  type Phone = {
    getState: () => { screen: string; playerId: string; roomCode: string };
    forceDisconnect: () => void;
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const sigUrl = `ws://127.0.0.1:${SIGNALING_PORT}`;
  const onPhone = <T,>(page: Page, fn: (c: Phone) => T) =>
    page.evaluate(`(${fn.toString()})(window.__AIRSPORTS_CONTROLLER__)`) as Promise<T>;

  // A bare socket stands in for the TV: rendering it would slow the tabs past the reconnect delay
  const tvPage = await context.newPage();
  await tvPage.goto(`http://127.0.0.1:${CONTROLLER_PORT}/`);
  const roomCode = await tvPage.evaluate(
    (url) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(url);
        ws.onopen = () => ws.send(JSON.stringify({ type: 'CREATE_ROOM', v: 1 }));
        ws.onmessage = (e) => {
          const msg = JSON.parse(String(e.data));
          if (msg.type === 'ROOM_CREATED') resolve(msg.roomCode);
        };
      }),
    sigUrl,
  );

  const openTab = async () => {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${CONTROLLER_PORT}/?room=${roomCode}&sig=${encodeURIComponent(sigUrl)}`);
    return page;
  };
  const older = await openTab();
  const newer = await openTab();
  await older.click('#connect-touch-btn');
  await expect.poll(() => onPhone(older, (c) => c.getState().screen)).toBe('play');
  const playerId = await onPhone(older, (c) => c.getState().playerId);

  await onPhone(older, (c) => c.forceDisconnect());
  await newer.evaluate(() => document.getElementById('connect-touch-btn')!.click());

  await expect(older.getByText('Playing in another tab')).toBeVisible();
  await newer.waitForTimeout(1500);
  expect(await onPhone(newer, (c) => c.getState())).toMatchObject({ screen: 'play', playerId });
  await context.close();
});
