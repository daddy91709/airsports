# AirSports Architecture

AirSports is a zero-install motion party-sports web platform where a Smart TV or desktop browser acts as the **Host** (3D renderer + authoritative physics + audio + TV HUD) and smartphones act as wireless **Motion Controllers** paired via QR code.

---

## 1. System Topology

```text
+-----------------------------------+       WebRTC DataChannels (primary)
|  SMARTPHONE CONTROLLER            | <=======================================> +------------------------------------+
|  apps/controller (<45 KB gz)      |   - `imu` (unordered, maxRetransmits: 0)  |  TV / DESKTOP HOST                 |
|                                   |   - `ctrl` (ordered, reliable)            |  apps/host (Three.js + Preact)     |
|  - Raw WebGL2 3D Char Carousel    |                                           |                                    |
|  - iOS/Android Sensor Permissions |       WSS / WS Signaling + Fallback       |  - 21 Lazy-Loaded Sport Scenes     |
|  - Fullscreen + Portrait Lock     | <----------------> [ apps/signaling ] <--->  - @airsports/game-core (Rapier3D) |
|  - iOS Shake-to-Undo Prevention   |      Room codes (4-char), ICE/SDP,        |  - Instanced 60fps Renderer (<35dc)|
|  - @airsports/motion DSP & FSM    |      non-destructive 2.5s WS fallback     |  - DRS & Fire Stick/Silk Profile   |
|  - WakeLock & HapticsService      |      (15s late ICE auto-upgrade to P2P)   |  - Procedural Web Audio Engine     |
+-----------------------------------+                                           |  - Silk-safe SVG Hub & Briefings   |
                                                                                +------------------------------------+
```

---

## 2. Monorepo Layout

| Package / App | Responsibility | Key Dependencies |
|---|---|---|
| `packages/protocol` | Wire schemas for **21 sports** & **14 characters**, room codes, dual-channel message types, `SequenceGuard` for monotonic IMU ordering | Zero runtime deps |
| `packages/motion` | Cross-platform IMU axis normalization (iOS/Android), 0.6s calibration, EMA + complementary filter, sport-specific motion DSP & anti-fumble FSMs | `@airsports/protocol` |
| `packages/game-core` | Headless `SportModule` contract for all **21 sports**, single-elimination tournament brackets, party leaderboard, lazy Rapier3D 120Hz bowling physics | `@dimforge/rapier3d-compat` (lazy) |
| `apps/signaling` | Lightweight WebSocket room broker, WebRTC SDP/ICE relay, and transparent WS fallback relay (Render auto-deploy) | `ws`, `@airsports/protocol` |
| `apps/host` | Shared `WebGLRenderer`, dynamic `sceneRegistry.ts` code-splitting, procedural audio, Preact + Tailwind TV HUD, Silk-safe SVG artwork & 21 custom animated briefings | `three`, `preact`, `qrcode`, `@airsports/game-core`, `@airsports/protocol` |
| `apps/controller` | Ultra-lightweight (**< 45 KB gzipped**, zero Three.js) mobile controller with raw WebGL2 3D `.glb` turntable, QR auto-join, fullscreen/portrait lock, iOS Shake-to-Undo workaround, WakeLock, haptics, touch fallback | `@airsports/motion`, `@airsports/protocol` |
| `assets/pipeline` | Headless Blender (`bpy`) generator script for 14 food characters & sport props, `gltf-transform` optimizer, sync into controller `public/characters/`, and automated budget validator | `@gltf-transform/core`, `@gltf-transform/functions` |
| `tests/e2e` | Playwright E2E suite (**33 tests**) verifying 0 console/page errors, `< 35` draw calls per scene, `< 45 KB` controller budget, pairing, briefings, and visual screenshots | `@playwright/test` |

### Host structure (`apps/host/src`)

The host runtime does not know any sport by name. Each sport is described by one adapter.

| File | Role |
|---|---|
| `main.tsx`, `debugHook.ts` | Start-up; `__AIRSPORTS_DEBUG__` (dev builds or `?debug=1`) |
| `HostApp.tsx` | Screens (lobby → hub → briefing → game), phone messages, permissions, frame loop |
| `game/PartyState.ts` | Players, votes, wins, leaderboard, hub messages |
| `game/SportMatch.ts` | One match: roster, inputs, absent players, bracket, winners |
| `game/records.ts` | Best result per sport and who made it (`localStorage`, on this TV) |
| `game/sports/<sport>.ts` | `SportAdapter`: phone messages → inputs, turn state, events → sound/haptics, `hudKey`, winners |
| `scene/SportStage.ts` | Loads, retries, resizes and disposes the current 3D scene |
| `scene/{geometryKit,sceneKit,sceneryKit,characterAssets}.ts` | Shared building blocks of the 21 scenes |
| `audio/{AudioEngine,MusicPlayer,tracks}.ts` | Synthesized effects; music and crowd rendered once to loops |
| `ui/{hudKit,PointerHandLayer,TournamentBracketOverlay}.tsx` | Shared building blocks of the HUDs |

Data flows one way: phone message → adapter → `SportModule.applyInput` → `step` → snapshot → scene, HUD and `TURN_STATE`. The coding rules are in [AGENTS.md §8](../AGENTS.md).

---

## 3. Networking & Low-Latency P2P Resilience

1. **Room Pairing**: Host connects to `apps/signaling` and requests `CREATE_ROOM`, receiving a 4-character unambiguous code (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). Host renders a QR code encoding `<controller-origin>/?room=XXXX&sig=<ws-url>`.
2. **Dual-Channel WebRTC + 3 STUN Servers**:
   - Both `HostTransport` and `ControllerTransport` configure **3 STUN servers** (Google ×2 + Cloudflare) for reliable LAN/NAT traversal.
   - **`imu` DataChannel**: `{ ordered: false, maxRetransmits: 0 }`, streaming 30–60Hz live pose/aim packets with strictly monotonic `seq` numbers. `SequenceGuard` drops stale/out-of-order packets so visual aim never jitters backward.
   - **`ctrl` DataChannel**: `{ ordered: true }`, carrying reliable gameplay/lifecycle events (`CALIBRATED`, `BOWL_RELEASE`, `HUB_*`, `TURN_STATE`, `HAPTIC`, `PING`/`PONG`).
3. **Non-Destructive 2.5s WebSocket Fallback**:
   - Both peers race WebRTC DataChannel open against a 2500ms timer. If ICE stalls on restrictive Wi-Fi, traffic transparently falls back to signaling WS relay (`RELAY_CTRL` / `RELAY_IMU`).
   - Crucially, **`RTCPeerConnection` stays alive for 15 seconds** after fallback triggers so late ICE completion automatically upgrades the session back to direct low-latency `P2P` (`2–6 ms` over LAN).
4. **Mid-Match Disconnect & Seamless Rejoin**:
   - Persistent `guestId` binds returning phones back to their original seat (`P1..P4`), resets the monotonic `SequenceGuard` so fresh IMU frames are accepted immediately, and resyncs turn/hub state.
   - **Signaling drops do not end the party**: the server keeps a room for 60 s without its Host and a seat for 120 s without its phone. Host and phones reconnect on their own and reclaim the same room code and seats, even after a server restart. Phones already on P2P keep playing meanwhile.
   - **Page reloads resume the party**: the TV tab keeps room token, seats and wins in `sessionStorage` (`apps/host/src/network/partySession.ts`, valid 10 min) and reopens in the Hub; a match in progress is not restored. The phone tab keeps its room code and rejoins by itself, unless the browser wants a tap before granting motion access (iOS). After a deliberate close of the TV page the server waits 20 s before ending the room, because it cannot tell a reload from a close.
   - **One owner per seat and per room**: when a newer socket takes over, the old one is closed with `WS_CLOSE_REPLACED` (4001) and must not reconnect. Otherwise two tabs would steal the seat from each other forever. A phone tab that was already offline never sees that code, so each tab also records itself in `localStorage` (`airsports_tab`) when it connects, and the automatic reconnect stops if a newer tab has done so.
   - Roster changes rebuild a match only if a connected player is missing from it and it has not really begun (`SportMatch.shouldRestartFor` in `apps/host/src/game/SportMatch.ts`). In turn-based sports the Host plays for an absent player after 15 s.
5. **Party Voting & Override Rules**:
   - Clicking an already-voted channel in the Party Hub toggles the vote off; returning to the Hub clears stale votes.
   - **Host Launch Override priority**: `myVote ?? hoveredGameId ?? lastHoveredGameId ?? 'bowling'` (same server-side order in `HUB_HOST_START`). Once the Party Host casts a vote, **HOST LAUNCH** locks to that voted game; when unvoted, it tracks the pointed card and retains `lastHoveredGameId` so tilting the phone down to tap the button never drops the selection.
   - Post-game split vote (**Play Again** vs **Main Menu**) with Host override, plus in-game non-host unanimous **Exit Vote** (uncounted match).
6. **Untrusted Input**: the Host validates every field of every phone message, on both P2P and relay paths (`packages/protocol/src/controller-messages.ts`), and drops Host-only message types. When adding a message type, add its validator there. The signaling server caps rooms (500), payload size (64 KB) and message rate (400/s, burst 800).
7. **HTTPS for Mobile Sensors**: iOS Safari and Android Chrome require secure contexts for `DeviceMotionEvent` / `DeviceOrientationEvent`. `scripts/gen-certs.sh` generates SAN self-signed certificates for `localhost` and LAN IP so `npm run dev:https` runs all three services over HTTPS/WSS.

---

## 4. Smart TV / Fire Stick / Amazon Silk Optimizations

AirSports is specifically engineered to run smoothly on low-end TV browsers (Amazon Fire Stick / Silk, Android TV, Tizen, Web0S) while staying sharp on desktop:

1. **Strict `< 35` Draw-Call Budget Across All 21 Sports**:
   - Static & emissive venue geometries are merged via `mergeGeometries` into 2–3 meshes per arena (e.g., **Jet Ski**'s full 840m coastal island + village + castle + lighthouse + volcano renders in 3 DC; **Air Hockey**'s neon table + integrated 3D side-rail arcade scoreboard bezel merges into the arena with 0 extra DC, using a single dirty-checked `CanvasTexture` plane for crisp live scores).
   - Characters' cylindrical limbs, spherical extremities, and eyeballs share `THREE.InstancedMesh` buffers across heroes and crowds; props (buoys, detailed multi-part floating Jet Ski ramps, beanbags, boulders, slalom gates, pucks) are instanced into 1 DC each.
2. **Zero `backdrop-blur-*` in TV UI (`apps/host/src/ui/`)**:
   - Real-time CSS `backdrop-filter: blur()` over a 60 FPS WebGL canvas severely throttles Fire Stick GPUs. All HUD overlays use the solid or nearly opaque classes of `index.css` (`board`, `ticket`, `tag`, …) and borderless `ArcadeCallout` typography.
3. **Amazon Silk-Safe Flat Inline SVGs & Exhaustive Briefings**:
   - Fire Stick's Silk browser lacks glyphs for several modern OS emojis. Party Hub channel cards, food avatars (`FoodIcon`), mini win chips, crown, trophy, and navigation arrows use flat inline SVGs in `HubArtwork.tsx` with **zero `<filter>`** primitives.
   - `GameBriefing.tsx` enforces a **compile-time exhaustive `Record<MinigameId, BriefingGameSpec>`**, guaranteeing every single one of the **21 sports** has its own custom 3-step animated flat inline SVG infographic (zero Bowling/generic fallback).
4. **Mandatory Lazy-Loading, Code-Splitting & Safe Disposal**:
   - Zero static imports of `*Scene.ts` files outside `apps/host/src/scene/`. Scenes load dynamically via `sceneRegistry.ts` during briefing/launch and dispose cleanly on `enterHub()` or sport switch.
   - `@dimforge/rapier3d-compat` (`~2 MB` raw WASM) is never statically imported; `ensureRapierInitialized()` keeps it completely out of the initial Lobby/Hub download.
   - Shared resources (`sharedRenderer`, `charCache` geometries) are never disposed by individual scenes; scenes unsubscribe from `charCache` in `dispose()`. `disposeSceneGraph.ts` frees everything else.
   - A failed scene load is retried after 0.5/1/2/4 s, then the party returns to the Hub. The Hub is also the fallback after 60 consecutive frame errors.
   - Contact shadows are instanced decals (`ContactShadows`, 1 DC per scene) and venue shading is baked into vertex colors with one shared tiling texture (`sceneryKit.ts`): no shadow maps, no extra passes.
5. **Paused WebGL in Opaque UI Modes**:
   - `scene.update()` is completely skipped behind opaque Lobby and Party Hub UIs (`0` draw calls, `0` loaded scenes).
6. **Cached Hit-Testing & Direct DOM Pointer Hands**:
   - `[data-hub-target]` and `[data-hub-game]` rectangles are cached in `ui/PointerHands.ts` (invalidated only on resize, page flip, or Hub render) — never calling `getBoundingClientRect()` at 60Hz.
   - Gloved pointer hands ("manine") across Party Hub, Basketball rack picker, and Tennis 2v2 slot picker update exclusively via GPU-composited `transform: translate3d(x, y, 0) rotate(r)` directly on DOM nodes, bypassing Preact re-renders.
7. **Event/Signature-Driven HUD Rendering**:
   - `HostApp.renderGameHud` triggers Preact renders only when the sport adapter's `hudKey` actually changes (no fixed periodic re-render timers during gameplay).
8. **Dynamic Resolution Scaling (DRS) & Device Profile (`performanceProfile.ts`)**:
   - Auto-detects Fire Stick / Android TV / Smart TV (`Silk`, `AFT*`, `Android TV`, `Tizen`, `Web0S`; manual override via `?perf=low` / `?perf=high`).
   - Low-power TV profile disables MSAA and steps DPR cleanly through `[1.0, 0.85, 0.72]` to sustain playable frame rates, stepping back up when there is headroom.

---

## 5. Mobile Controller Architecture & iOS / Android Workarounds

1. **Strict `< 45 KB` Gzipped Bundle Budget (Zero Three.js)**:
   - Production JS + CSS in `apps/controller/dist/assets` totals **`~44.3 KB` gzipped** (`level: 9`), verified automatically by Playwright E2E.
   - The frameless 3D character turntable (`characterPreview3d.ts`) uses a custom raw **WebGL2** `.glb` loader/renderer sharing the exact same Blender-exported characters synced to `apps/controller/public/characters/`, complete with Y-axis drag spin, greeting wave on selection, and a **7×2** quick-select emoji dot grid (14 characters).
   - Lean DOM updates (`setTxt` / targeted node edits instead of innerHTML thrashing on buttons like `#host-launch-lbl`) prevent swallowed touch events during live broadcasts.
2. **Fullscreen & Portrait Orientation Lock**:
   - Ships [`apps/controller/public/manifest.webmanifest`](../apps/controller/public/manifest.webmanifest) (`display: "fullscreen"`, `orientation: "portrait"`), `mobile-web-app-capable`, `apple-mobile-web-app-capable`, and `height: 100dvh` so mobile browser bars never clip controls.
   - Clicking **Connect** triggers a **non-blocking** `enterFsLock()` (`requestFullscreen({ navigationUI: 'hide' })` with `webkitRequestFullscreen` fallback + `screen.orientation.lock('portrait-primary')` fallback to `'portrait'`). Running it non-blocking preserves iOS Safari's direct user-gesture stack for `DeviceMotionEvent.requestPermission()`.
   - A delegated `#fs-btn` toggle in the topbar lets players re-enter or exit fullscreen manually across every screen without duplicating listeners.
   - For browsers where programmatic orientation locking is unsupported (e.g., iOS Safari browser tabs), a zero-JS CSS guard (`@media (orientation: landscape) and (max-height: 460px) and (pointer: coarse)`) displays a portrait-rotate overlay via `#app::after`.
3. **iOS Safari "Shake to Undo" (`NSUndoManager`) Workaround**:
   - iOS Safari has no Web API to disable the system **"Undo Typing / Annulla inserimento"** dialog: once a user types into any DOM `<input>` via the iOS software keyboard, shaking the phone during motion games triggers that blocking alert for the lifetime of the page session.
   - On `platform === 'ios'`, `#room-input` and `#name-input` are rendered with the `readonly` attribute and edited via native `window.prompt(...)`, which lives outside the DOM `NSUndoManager` and never arms Shake-to-Undo. Android and desktop keep standard editable `<input>` elements.
   - `doConnect()` also calls `document.activeElement?.blur()` and `window.getSelection()?.removeAllRanges()` as an extra safeguard.
4. **Cross-Platform IMU Normalization, WakeLock & Persistence**:
   - Aligns iOS Safari inverted acceleration/gyro signs and rotation-rate ordering with Android Chrome into one unified frame (`+X` right, `+Y` top, `+Z` out of screen).
   - `WakeLockService` keeps screens awake during play and re-acquires automatically on `visibilitychange`.
   - User preferences (name, character, theme color, Ping Pong handedness, input mode) persist in `localStorage`.

---

## 6. Physics, `SportModule` Contract & Gameplay Design

`packages/game-core` defines a generic headless `SportModule<TConfig, TInput, TState, TEvent>` completely decoupled from Three.js, DOM, and networking (`init`/`reset`, `applyInput`, `step(dt)`, `getSnapshot`, `drainEvents`).

All **21 sports** plug into the shared lobby, Hub voting, briefing preloader, tournament bracket helper (`tournament.ts`), and post-game split-vote lifecycle:
- **Turn-based & precision:** Bowling (120Hz Rapier3D + oil/dry hook), Darts, Archery (randomized 2D diagonal wind gusts), Mini-Golf, Curling, Shuffleboard, Cornhole (grippy beanbags + board spread reticle), Baseball (`batter_ready` step-up confirmation + randomized turbo heaters / late-breaking sliders / splitters / knuckleballs), Basketball (overhead Money Rack pick + vertical side score bar), Frisbee, Clay Shooting (zero artificial spread + smoothed camera).
- **1v1 / 2v2 / Simultaneous action:** Chambara (continuous 3D sword + parry stun + split-screen + BO3 bracket), Ping Pong (**2P local split-screen** + L/R handedness + rubber color flip + 11-pt bracket), Boxing (rhythm 92/106 BPM Groove + RUSH TIME!), Air Hockey (240Hz + 3D side scoreboard + anti-stall corner-escape AI), Tennis (2v2 shared camera + 4-box picker + balanced AI), Sky Dogfight (tilt flight + manual fire/reload ring + 3-balloon shield + 2P split-screen), Chef Flip (motion-driven pan flips), River Rafting (rhythm L/R paddle + anti-trap boulder ghost-through), Bumper Sumo (tilting shrinking plate + SHOVE), Jet Ski (840m island bay + sculpted floating wave ramps + wave tricks + balanced AI).
- **Behind-the-back translucent hero POV:** Standardized across Chambara, Basketball, Ping Pong, Clay Shooting, Boxing, Cornhole, Shuffleboard, and 1P Jet Ski so players keep clear sightlines to their tools and targets while seeing their food character react.

---

## 7. Performance Budgets

| Metric | Target | Enforcement |
|---|---|---|
| Host Frame Rate | 60 FPS desktop / smooth on Fire Stick | DRS `[1.0, 0.85, 0.72]`, zero `backdrop-blur-*`, paused WebGL in Lobby/Hub |
| Host Draw Calls | `< 35` draw calls per frame (all 21 sports) | Checked in Playwright E2E via `renderer.info.render.calls` |
| Controller Bundle Size | `< 45 KB` gzipped (`level: 9`), zero Three.js | Verified in build output & Playwright E2E (`~44.3 KB` gz) |
| Unit & Motion Tests | 100% pass (31 files, 192 tests) | Deterministic Vitest suite (`npm test`) |
| E2E Verification | 33/33 Playwright E2E, 0 console/page errors | `npx playwright test` (Host opened with `?debug=1`, which exposes `__AIRSPORTS_DEBUG__` in production builds) |
| GLB Asset Budgets | Strict size, tri count, `COLOR_0`, bbox checks | `npm run assets:validate` (14 characters + sport props) |

---

## 8. Future-Proofing: Accounts, Friends & Remote Online Multiplayer

AirSports ships as a zero-friction, guest-first local MVP, while embedding lightweight seams so Accounts, Friends, Ghost Replays, and Remote Online Multiplayer can be layered in later without rewriting physics, motion DSP, or controller pairing.

### 8.1 Phone-as-Identity (Guest-First Authentication)
- **Zero Login on TV**: Smart TVs never prompt for passwords or remote-control keyboard typing. Players can always jump in immediately with an ephemeral `guestId` / `sessionId`.
- **Smartphone Authentication**: Users optionally sign in on their smartphone (Passkey, Apple, Google, or Magic Link), passing a short-lived `authToken?: string` alongside `guestId?: string` during `JOIN_ROOM`.
- **Session vs. Account Separation**: Protocol and game-state records strictly separate ephemeral session identifiers (`playerId` / `sessionId`) from persistent identity (`accountId?: string | null`).

### 8.2 Remote Online Multiplayer Topology

```text
Household A                                                  Household B
+-------------------+   WebRTC LAN (2-6ms)   +----------+    +----------+   WebRTC LAN (2-6ms)   +-------------------+
| Phone A (Motion)  | <====================> | TV Host A|    | TV Host B| <====================> | Phone B (Motion)  |
+-------------------+                        +----+-----+    +-----+----+                        +-------------------+
                                                  |                |
                                                  +-------+--------+
                                                          | WSS (Match Sync)
                                                          v
                                          +-------------------------------+
                                          | Central Match Room            |
                                          | (Cloudflare Durable Object)   |
                                          +-------------------------------+
```

- **Local Motion Loop Preserved**: Each household keeps its ultra-low-latency `Smartphone ↔ Local TV Host` WebRTC LAN link (`2–6 ms`).
- **Turn-Based Sports & Ghost Replays**: Deterministic `{ BOWL_RELEASE, seed }` turn logs enable both remote TV simulation and compact asynchronous Ghost Replays (`match_replays`).
- **Real-Time Remote Sports**: Client-side prediction plus server-authoritative reconciliation backed by Rapier3D snapshots (`world.takeSnapshot()` / `world.restoreSnapshot()`).
- **`RoomTransport` Abstraction**: Host networking sits behind a minimal `RoomTransport` interface (`connect`, `broadcastCtrl`, `sendCtrlToPeer`, `getRoomCode`, `getPlayers`, `dispose`), keeping local signaling cleanly composable with a future `RemoteMatchTransport`.
