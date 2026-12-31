# AirSports — Engineering & Design Guidelines for Agents

This document captures the product, art-direction, camera, gameplay, UX, performance, asset-pipeline, and workflow conventions established across AirSports. **Read this before making changes** so new sports, refactors, and polish passes stay consistent with the rest of the platform.

For system topology and wire protocols, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 1. Product Identity & Naming Rules

- **No third-party brand references in source code:** Zero occurrences of `"Wii"` (case-insensitive) anywhere in `apps/*/src` or `packages/*/src` (`NO_WII_IN_SRC`).
- **Clean titles (no emojis in names):**
  - Game channel titles in the Party Hub and HUDs must **not** contain emojis.
  - Character names in the mobile 3D selector must **not** contain emojis (small emoji dots below the preview are fine for quick selection).
- **Exact naming:** Golf is named **`Mini-Golf`** (not `Golf`).
- **Minimal TV HUD:** Never display unnecessary instruction boxes, corner control hints, or keyboard test-control overlays in the production UI. Keep the 3D scene unobstructed.

---

## 2. Art Direction, Characters & Environments

- **Food-themed characters (14 total):** Smooth-sculpted, friendly low-to-mid-poly Blender `.glb` models (`pizza`, `burger`, `nigiri`, `gyoza`, `carrot`, `hotdog`, `broccoli`, `onigiri`, `fries`, `soda`, `bacon`, `tomato`, `toast`, `strawberry`).
  - Solid black cylindrical stylized arms and legs, large expressive eyes (with blink where supported).
  - **Character uniqueness per room:** A character already claimed by another player cannot be selected.
  - **Theme color tinting:** Each player picks a theme color that tints their equipment (bowling ball, wrist badge, pointer outline, paddles/stones/etc.).
  - **Leader crown:** The `#1` player on the Party Hub leaderboard wears a golden crown both in the bottom HUD dock and on their 3D character in-game.
- **Rich, living environments — never bare arenas:** Every sport must feel like a complete venue filled with scenery, lighting, signage, props, and ambient NPCs/spectators (e.g., neighboring bowling lanes and cheering booths, arena stands watching Chambara duels, sunny island props in Mini-Golf, pub decor in Darts).
- **Distinct animations:** Characters should visibly swing, throw, release, guard, wave, celebrate (strike, double, turkey, spare, split spare, swish), or react sadly (gutter, miss, split).

---

## 3. Camera, Perspective & Gameplay Feel

- **Behind-the-back translucent hero POV (standard for close 3D action sports):**
  - Position the camera **behind the player's back**, rendering the hero character **slightly translucent** so the player's tool/aim/action (sword, basketball shot, paddle, shotgun) has maximum visual focus while the character stays clearly visible.
  - Applied in **Chambara**, **Basketball**, **Ping Pong**, and **Clay Shooting**.
- **Choreographed cameras where appropriate:**
  - **Darts:** Start each player's turn wide on the character preparing to throw → zoom onto the dartboard (with readable numbers and realistic aim wobble/spread) while aiming → dezoom to show character reactions/celebrations after hits.
  - **Mini-Golf:** Keep the character **stationary** while the ball rolls (never move the character with the ball), orient the pre-putt camera toward the cup, and keep the aim guide line visible on **every** putt (not only the first).
  - **Curling:** Show the character **from behind releasing/skating** the stone as well as the sweeper animation.
  - **Clay Shooting:** Decouple camera movement from tiny hand/network jitter (deadzone + smooth damping) to eliminate stutter; **no artificial aiming tremor** and crisp pinpoint aim with animated trap-house launches.
  - **Air Hockey:** Top-down table view where overhead food characters visibly drive their mallets.
  - **Tennis 2v2:** Single shared camera (**no split-screen**), top-down 4-box team/side picker before play, bot autofill for empty slots, strict **4-human cap**.
- **Motion control authenticity:**
  - **Chambara:** Continuous 3D sword direction tracking from the phone (not snapped to fixed poses), forward-projected swing detection (avoid false swings), clear swing & guard animations, subtle **white-grey air slash trails** (no loud colors, no glow on guard), parry staggers the opponent for ~1s, shrinking arena rings over time.
  - **Basketball:** Direct motion-driven direction & power (no locked aiming arc), pre-match top-down money-rack placement using the pointer hand, visible golden money balls on racks before pickup, full rim/backboard bounce physics, remove balls after touching the floor to conserve resources.
  - **Ping Pong:** Full-size table, free paddle movement where impact truly drives ball trajectory, left-/right-handed setup toggle on the phone, flip paddle color on backhand so orientation is immediately clear, smash/spin require proper swing + button timing (can go long or hit the net), matches to 11.
- **Multiplayer formats:**
  - **1v1-oriented sports** (**Chambara**, **Ping Pong**, **Boxing**, **Air Hockey**) automatically organize into a **single-elimination tournament bracket** when more than 2 players join (Best of 3 for Chambara). Show the bracket at the start and updated after every match.
  - **Chambara local 2-player:** Supports split-screen when needed.
  - Support mid-match disconnect & seamless reconnect on the player's own turn (reset monotonic `SequenceGuard` on rejoin).

---

## 4. TV UI, Callouts & Pointer Hands ("Manine")

- **Stylized borderless callouts (`ArcadeCallout`):** Use bold, clean, stylized typography **with no rounded box containers** around callouts. Show them selectively for big moments (e.g., Bowling callouts, Basketball swish only — never spam text on every shot).
- **Unified gloved pointer hand ("manina"):**
  - Reuse the exact same white SVG gloved pointing hand with player-color outline, inline lightweight SVG shadow path (no CSS `drop-shadow` filter), and `P<slot>` + food icon wrist badge across **Party Hub**, **Basketball** money-rack picker, and **Tennis** 2v2 slot picker.
  - Position hands exclusively via GPU-composited `transform: translate3d(x, y, 0) rotate(r)` updated directly on the DOM (`overlayHandElMap` / `applyOverlayPointerTransforms`) — never animate `left`/`top` or trigger Preact re-renders on pointer movement.
- **No OS emojis in TV menus (Amazon Silk safe):** Party Hub and Lobby channel previews, food character avatars, mini sport win chips, crown, trophy, and pointer icons use custom flat inline SVGs from [`HubArtwork.tsx`](apps/host/src/ui/HubArtwork.tsx) (no `<filter>`, no CSS animations).
- **Standard party flow:**
  1. **Party Lobby:** Connect phones first via QR code / 4-char room code.
  2. **Party Hub:** Paginated `4×2` game channel grid with left/right arrows, live gloved pointer hands for voting, bottom Top-4 leaderboard dock showing per-minigame wins and the golden crown on `#1`.
     - Clicking a game you already voted for **toggles off your vote**.
     - Always **clear stale votes** when returning to the Party Hub.
     - Majority with all votes cast triggers a 5s auto-launch countdown; Party Host can override and launch anytime from the phone.
  3. **Game Briefing (`GameBriefing`):** Every sport **must** have its own custom 3-step animated inline SVG infographics in [`GameBriefing.tsx`](apps/host/src/ui/GameBriefing.tsx) (enforced via `Record<MinigameId, BriefingGameSpec>` — never reuse Bowling or generic fallback artwork; keep flat Silk-safe SVGs with zero `<filter>`). Preload the sport's 3D scene (and Rapier WASM if needed) while players read it.
  4. **In-game Exit Vote:** Host can return to menu; non-host players vote to exit (unanimous exit returns to menu and match is not counted).
  5. **Post-game Split Vote:** Center button on phones splits into **Play Again** vs **Main Menu**. Majority decides when everyone votes; Party Host can override.

---

## 5. Mobile Controller Rules

- **Strict bundle budget:** Total production JS + CSS in `apps/controller/dist/assets` must stay **`< 45 KB` gzipped** with **zero Three.js** (currently `~44.87 KB` gz — budget headroom is very tight). Keep additions ultra-lean.
- **3D character preview carousel (`characterPreview3d.ts`):**
  - Native WebGL2 rendering the actual Blender `.glb` characters synced to `apps/controller/public/characters/`.
  - **Frameless design:** Render directly on the main background (no enclosing card/box) with bare `◀` / `▶` arrows, plain character name below (no emoji), **7×2** quick-select emoji dots (14 characters total), Y-axis drag rotation, and a greeting wave on selection.
- **Fullscreen & portrait lock:** Automatically request fullscreen + lock portrait orientation (`screen.orientation.lock('portrait-primary')` with `manifest.webmanifest`, `100dvh`, manual `#fs-btn` toggle in topbar, and CSS landscape guard fallback for iOS Safari tabs).
- **Persistence:** Save user preferences (name, character, theme color, Ping Pong handedness, etc.) in `localStorage`.
- **Clean controls:** Do not re-add removed clutter (e.g., no quick-vote Bowling button on controllers).

---

## 6. Performance & Smart TV / Fire Stick Rules

Every architectural choice below is measured and enforced so AirSports runs smoothly on low-end TV hardware (Fire Stick, Android TV) while staying crisp on desktop and 4K displays:

1. **Draw-call budget:** Every 3D scene must stay strictly **`< 35` draw calls** (verified by Playwright E2E across all 21 sports).
2. **Zero `backdrop-blur-*` anywhere in `apps/host/src/ui/`:** Real-time `backdrop-filter: blur()` over a 60 FPS WebGL canvas kills TV GPUs. Use crisp semi-opaque backgrounds (`bg-slate-950/90`–`/92`, `bg-white/95`) instead. Avoid giant `blur-3xl` blobs and full-screen alpha-blend stripes.
3. **Mandatory lazy-loading & code-splitting:**
   - **Never statically import** any `*Scene.ts` file into `apps/host/src/main.tsx`. Always load via [`sceneRegistry.ts`](apps/host/src/scene/sceneRegistry.ts) (`createSportScene`) and dispose cleanly on `enterHub()` or sport switch.
   - **Never statically import** `@dimforge/rapier3d-compat` in game modules. Always use `ensureRapierInitialized()` / `getRapierModule()` from `packages/game-core/src/bowling-physics.ts` so `rapier-vendor` (`~2 MB` raw WASM) stays out of the Lobby/Hub initial download.
   - Shared resources (`sharedRenderer`, `charCache` geometries) must **never** be disposed by an individual scene's `dispose()` method (always check ownership flags and unsubscribe from `charCache`).
4. **Pause WebGL in opaque UI modes:** Do not call `scene.update()` while in `lobby` or `hub` modes.
5. **Cached hit-testing & direct DOM hands:** Cache `[data-hub-target]` / `[data-hub-game]` rectangles (`invalidateHubHitRects` on resize/page/render) instead of calling `getBoundingClientRect()` at 60 Hz. Drive Hub, Basketball, and Tennis pointer hands directly via `translate3d`.
6. **Event/signature-driven HUD rendering:** Do **not** force periodic `render(<App />)` timers (e.g., every 250 ms) during gameplay. Use `renderGameHudIfNeeded(dt, telemetry, liveSig, pickerHands)` so Preact only re-renders when a visible HUD value changes (or every `0.5s` when `showTelemetry` is enabled).
7. **Dynamic Resolution Scaling (DRS) & TV profile ([`performanceProfile.ts`](apps/host/src/scene/performanceProfile.ts)):**
   - Auto-detects Fire Stick / Android TV / Smart TV (`Silk`, `AFT*`, `Android TV`, `Tizen`, `Web0S`, etc.; override via `?perf=low` / `?perf=high`).
   - Current behavior: TV profile disables MSAA and starts at DPR `1.0` (`[1.0, 0.85, 0.72]`). **Open quality note for 4K TVs:** consider keeping `antialias: true` and clamping the DRS floor to avoid dropping below `~1280×720` effective pixels on large 4K screens.
8. **Low-latency P2P networking:**
   - Gameplay traffic uses **WebRTC DataChannels** (`imu` unordered + `ctrl` reliable) directly over LAN; signaling server is only for room discovery & SDP/ICE relay.
   - Both `HostTransport.ts` and `apps/controller/src/services/transport.ts` use **3 STUN servers** (Google ×2 + Cloudflare) and **non-destructive WS fallback** (keep `RTCPeerConnection` alive for 15s after the 2.5s timeout so late ICE completion still auto-upgrades to `P2P`).

---

## 7. Asset Pipeline & Adding a New Sport Checklist

- **Blender headless:** Runs in a dedicated Python venv (no GUI required). Output `.glb` files go through `assets/pipeline/scripts/optimize.mjs`, which also syncs character GLBs into `apps/controller/public/characters/` for the mobile 3D carousel.
- **Asset URL safety (GitHub Pages subpath):** Always route public asset URLs through `resolvePublicAssetUrl()` (honors `import.meta.env.BASE_URL`, e.g., `/airsports/` and `/airsports/controller/`). Never double-prefix a URL.
- **When adding a new sport:**
  1. Add catalog metadata in `packages/protocol/src/catalog.ts` (no emoji in `name`).
  2. Implement a headless `SportModule` in `packages/game-core/src/` (lazy-load Rapier3D if used) + unit tests.
  3. Add motion engine in `packages/motion/src/` + unit tests.
  4. Build 3D scene + rich living environment in `apps/host/src/scene/` (`< 35` DC, behind-the-back translucent POV if close 3D action, safe `dispose()` that unsubscribes from `charCache`).
  5. Register the dynamic loader in `apps/host/src/scene/sceneRegistry.ts` (no static import in `main.tsx`).
  6. Build HUD in `apps/host/src/ui/` (zero `backdrop-blur-*`, borderless `ArcadeCallout`, minimal clutter) and wire into `renderGameHudIfNeeded` with an accurate `liveSig`.
  7. Add a custom 3-step animated inline SVG infographic entry for the new sport in `GameBriefing.tsx` (`BRIEFING_SPECS`, no Bowling/fallback art) and compact mobile controls in `apps/controller/src/` (verify `< 45 KB` gz budget).
  8. Validate `.glb` budgets (`npm run assets:validate`) and add a Playwright E2E test in `tests/e2e/bowling.spec.ts`.

---

## 8. Git Branching, CI/CD & Verification Gates

- **Branching workflow:**
  - Do all local development and testing on **`develop`**.
  - Merge/push to **`main`** **only when publishing to production** (or explicitly requested by the user). Always leave the local workspace checked out on `develop` afterward.
  - **Mandatory release docs update on every merge to `main`:** Whenever merging/publishing to `main`, **always update [`README.md`](README.md)** (sport count, characters, feature highlights, showcase screenshots, test counts) and **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** (new architectural changes, TV/Fire Stick optimizations, mobile/iOS workarounds) **before** merging.
- **CI (`.github/workflows/ci.yml`):** Runs every check below on pushes to `develop`, on pull requests, and before each `main` deploy. A red check blocks both deploys.
- **Automatic CI/CD on `main`:**
  - **GitHub Pages** (`.github/workflows/deploy-pages.yml`): Builds and deploys TV Host (`/airsports/`) and Controller (`/airsports/controller/`), injecting `VITE_SIGNALING_URL`.
  - **Render (`airsports-signaling`)** (`render.yaml`): Auto-deploys signaling WebSocket server from `main` once all GitHub checks pass (`autoDeployTrigger: checksPass`). Note: requires `npm ci --include=dev` because `NODE_ENV=production` skips `@types/node` / `@types/ws`.
- **Pre-commit / pre-merge checks:**
  ```bash
  npm run build            # first: workspaces resolve each other through dist
  npm run typecheck
  npm test
  npm run assets:validate
  npm run check:rules      # no "wii", no backdrop-blur, no static scene/Rapier imports, controller < 45 KB gz
  npx playwright test                              # 33/33 E2E, < 35 DC, 0 errors (open the host with ?debug=1)
  ```
