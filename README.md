# AirSports

Zero-install motion party-sports platform for **Smart TVs / desktop browsers (Host)** and **smartphones (wireless motion controllers via QR code)**.

Open the site on your TV, scan the QR code with up to 4 phones, pick your 3D sculpted food character, and jump straight into **21 playable 3D sports** with real-time WebRTC P2P motion controls, Touch-Swipe fallback, local multiplayer, single-elimination tournaments, and 60fps stylized graphics.

> **Play Live (HTTPS):**
> - **TV / Desktop Host:** [daddy91709.github.io/airsports](https://daddy91709.github.io/airsports/)
> - **Mobile Controller:** [daddy91709.github.io/airsports/controller](https://daddy91709.github.io/airsports/controller/)
> - **Signaling Server (Render):** [airsports-signaling.onrender.com/health](https://airsports-signaling.onrender.com/health) *(first wake-up may take ~25s on free tier)*

<p align="center">
  <img src="docs/screenshots/party-hub.png" alt="AirSports Party Hub with live gloved pointer hands" width="90%" />
</p>

---

## Showcase

### Gameplay Across Sports

| Bowling — Snack Bowl Club | Chambara — Sunset Pagoda Duel |
| :---: | :---: |
| <img src="docs/screenshots/bowling.png" alt="Bowling alley with food characters" width="100%" /> | <img src="docs/screenshots/chambara.png" alt="Chambara sword duel with translucent behind-player POV" width="100%" /> |
| **Basketball — Rooftop 3-Point Contest** | **Mini-Golf — Sunny Snack Island** |
| <img src="docs/screenshots/basketball.png" alt="Basketball swish with vertical side score bar" width="100%" /> | <img src="docs/screenshots/minigolf.png" alt="Mini-Golf windmill hole" width="100%" /> |
| **Air Hockey — Neon Top-Down Table** | **Tennis — 2v2 Doubles** |
| <img src="docs/screenshots/airhockey.png" alt="Neon top-down Air Hockey table with 3D side scoreboard" width="100%" /> | <img src="docs/screenshots/tennis.png" alt="Single-camera Tennis 2v2 doubles court" width="100%" /> |
| **Clay Shooting — Countryside Skeet** | **Curling — Alpine Ice Hall** |
| <img src="docs/screenshots/clayshooting.png" alt="Clay pigeon shatter with steady pinpoint reticle" width="100%" /> | <img src="docs/screenshots/curling.png" alt="Curling stone release and sweeper" width="100%" /> |
| **Sky Dogfight — Tropical Island Biplanes** | **Boxing — Rhythm Flow & RUSH TIME!** |
| <img src="docs/screenshots/dogfight.png" alt="Sky Dogfight 2P split-screen over tropical island" width="100%" /> | <img src="docs/screenshots/boxing.png" alt="Rhythm Flow Boxing behind-the-back translucent POV" width="100%" /> |
| **Cornhole — Backyard Toss** | **Chef Flip — Pan Toss Kitchen** |
| <img src="docs/screenshots/cornhole.png" alt="Cornhole translucent behind-the-back POV and board reticle" width="100%" /> | <img src="docs/screenshots/chefflip.png" alt="Chef Flip frying pan toss challenge" width="100%" /> |
| **River Rafting — Alpine Canyon Race** | **Bumper Sumo — Tilting Smash Plate** |
| <img src="docs/screenshots/rafting.png" alt="River Rafting kayak race through alpine canyon" width="100%" /> | <img src="docs/screenshots/sumo.png" alt="Bumper Sumo tilting arena with food wrestlers" width="100%" /> |
| **Jet Ski — Tropical Island Bay (840m)** | **Shuffleboard — Sunset Cruise Lido Deck** |
| <img src="docs/screenshots/jetski.png" alt="Jet Ski wave slalom along coastal island with sculpted ramps" width="100%" /> | <img src="docs/screenshots/shuffleboard.png" alt="Shuffleboard translucent hero push-slide behind table" width="100%" /> |

### Wireless 3D Mobile Controller

Before joining, players spin their real **Blender `.glb` food character** in 3D directly on the phone screen (zero Three.js — pure WebGL2 keeping the entire controller bundle **< 45 KB gzipped**), cycle with arrows, watch it wave hello, pick their theme color from the **7×2** quick-select grid, and enter **fullscreen portrait-locked** play automatically.

<p align="center">
  <img src="docs/screenshots/controller-3d.png" alt="Mobile controller with frameless 3D character turntable and 7x2 quick-select grid" width="260" />
</p>

---

## 21 Playable Sports

| Sport | Players | Highlights |
| --- | --- | --- |
| **Bowling** | 1–4P | 120Hz Rapier3D physics, oil/hook curve, animated pinsetter, neighbor NPC lanes |
| **Chambara** | 1–4P | Continuous 3D katana aim, parry/stun, shrinking rings, split-screen & BO3 bracket |
| **Darts** | 1–4P | Regulation board, turn-intro/reaction camera, zoom aiming & hand-tremor sway |
| **Ping Pong** | 1–4P | **2P local split-screen**, forehand/backhand rubber flip, L/R-handed setup, spin/smash, 11-pt bracket |
| **Tennis (2v2)** | 1–4P | Single shared camera, overhead 4-box team/side picker, rebalanced AI bots, classic scoring |
| **Air Hockey** | 1–4P | 240Hz neon top-down rink, **3D side-rail arcade scoreboard**, anti-stall corner-escape AI, first to 7 & bracket |
| **Clay Shooting** | 1–4P | Behind-player translucent POV, 3 animated trap arms, steady zero-spread aim |
| **Archery** | 1–4P | Randomized per-arrow 2D diagonal gusts, curved drift, SVG wind compass, tilted flags & 12–24m rounds |
| **Mini-Golf** | 1–4P | 5 holes drawn from 12 every match, with banks, water hazards, windmill & cup-oriented camera |
| **Boxing** | 1–4P | Behind-the-back translucent POV, 2P split-screen, 92/106 BPM Groove & guard-breaking RUSH TIME!, tilt-to-slip, rhythmic knockdown get-up & 3–4P bracket |
| **Frisbee** | 1–4P | Beach cove aerodynamic hyzer/anhyzer bank glide & floating sandbar targets |
| **Baseball** | 1–4P | **Batter step-up ready confirmation**, tightened HR timing window, **surprise turbo heaters & late-breaking sliders/splitters/knuckleballs**, Golden Ball 2x |
| **Basketball** | 1–4P | Overhead Money Rack pick, **overlapping vertical side score bar with avatars**, real ball/rim physics, behind-shooter translucent POV |
| **Curling** | 1–4P | Alpine sheet with skating thrower, teammate sweeper & live shake-to-sweep |
| **Shuffleboard** | 1–4P | Maple cruise deck, **translucent hero push-slide animation**, puck clacks, knock-offs & 15pt Gold Hanger lip |
| **Cornhole** | 1–4P | Sloped cedar board, **behind-the-back translucent POV**, board spread reticle (no arc line), grippy beanbags & multi-bag push chains |
| **Sky Dogfight** | 1–4P | Detailed biplanes over a living tropical island, tilt-to-fly, overheat reload ring, 3-balloon shield & 2P split-screen |
| **Chef Flip** | 1–4P | Pure motion-driven directional pan tosses, spin combos & plate serving challenge |
| **River Rafting** | 1–4P | Alpine canyon kayak sprint, alternating L/R rhythm paddling, slalom gates, whirlpools, whitewater chutes & anti-trap rock ghost-through |
| **Bumper Sumo** | 1–4P | Tilting shrinking Smash Plate, forward SHOVE dash, Golden Orb knockback & best-of-3 ring-out arena |
| **Jet Ski** | 1–4P | **840m tropical island coastline** (pastel village, castle, lighthouse, volcano, waterfalls), **multi-part floating wave ramps**, buoy slalom, aerial tricks, turbo jet & balanced AI |

## 14 Sculpted Food Characters

Generated via **headless Blender (`bpy`)**, vertex-colored (`COLOR_0`), optimized with `gltf-transform`, and budget-validated:

`Pizza` 🍕 · `Burger` 🍔 · `Nigiri` 🍣 · `Gyoza` 🥟 · `Carrot` 🥕 · `Hot Dog` 🌭 · `Broccoli` 🥦 · `Onigiri` 🍙 · `Fries` 🍟 · `Soda` 🥤 · `Bacon` 🥓 · `Tomato` 🍅 · `Toast` 🥪 · `Strawberry` 🍓

---

## Architecture & Performance

- **TV Host (`apps/host`)**: Preact + Tailwind + Three.js shared `WebGLRenderer` with lazy-loaded code-split 3D scenes & lazy Rapier3D WASM (paused WebGL in Lobby/Hub, instanced crowds/limbs, **< 35 draw calls** across all 21 sports).
- **Custom Briefings & Party Hub**: Paginated 3-page `4×2` Party Hub with Amazon Silk-safe flat inline SVG artwork, direct GPU-composited (`translate3d`) gloved pointer hands, Host Launch vote-locking override, and **unique 3-step animated SVG briefings for all 21 sports** (enforced at compile time via `Record<MinigameId, BriefingGameSpec>`).
- **Smart TV / Fire Stick Optimizations**: Dynamic Resolution Scaling (DRS), zero `backdrop-blur-*`, cached hit-testing rectangles, event/signature-driven HUD rendering, and zero `<filter>` SVG artwork.
- **Mobile Controller (`apps/controller`)**: Zero-framework TypeScript + raw **WebGL2 3D character carousel**, **< 45 KB gzipped** (zero Three.js), **fullscreen + portrait orientation lock** (`manifest.webmanifest`, `100dvh`, CSS landscape fallback for iOS tabs), and **iOS Safari Shake-to-Undo prevention** (`readonly` prompt-backed inputs).
- **Hybrid Transport**: Dual-channel **WebRTC DataChannels** (`imu` unordered 40–60Hz + `ctrl` reliable) with **3 STUN servers** and non-destructive **2.5s WebSocket fallback** (late ICE auto-upgrades to P2P) through `apps/signaling`.
- **Shared Core (`packages/`)**: Typed `@airsports/protocol`, cross-platform iOS/Android DSP in `@airsports/motion`, and deterministic sport engines + tournaments in `@airsports/game-core`.
- **Asset Pipeline (`assets/pipeline`)**: Automated headless Blender scripts (`bpy`), optimization, and strict GLB size/triangle/dimension checks.

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full technical blueprint.

---

## Local Development (`develop` branch)

```bash
# 1. Install all workspace dependencies
npm install

# 2. Generate/optimize/validate assets (optional — GLBs are already committed)
npm run assets:validate

# 3. Start Signaling (:8787), TV Host (:5173), and Controller (:5174)
npm run dev
```

### Testing Real Smartphones over LAN (HTTPS Required for IMU)

iOS Safari and Android Chrome require **HTTPS (`SecureContext`)** for `DeviceMotionEvent` / `DeviceOrientationEvent`:

```bash
npm run certs
npm run dev:https
```

1. Open `https://<YOUR-LAN-IP>:5173` on desktop/TV and accept the self-signed cert once.
2. Scan the QR code with your phone (accept the cert once for `:5174` and `:8787`).
3. Tap **Enable Motion & Connect** (or use **Touch-Swipe Mode** anytime).

## CI/CD Deployment (`main` branch)

- **`develop`**: active development and local testing.
- Every push to `develop` and every pull request runs the full [CI](./.github/workflows/ci.yml): build, types, unit tests, project rules, asset budgets and Playwright E2E. The same checks must pass before `main` deploys.
- **`main`**: automatically deploys **Host + Controller** to **GitHub Pages** ([.github/workflows/deploy-pages.yml](./.github/workflows/deploy-pages.yml)) and **Signaling** to **Render** ([render.yaml](./render.yaml)).

## Verification Scripts

```bash
npm run typecheck       # Strict TypeScript check across all 6 workspaces
npm test                # Vitest suite (31 files, 190 tests)
npm run build           # Production build of all packages and apps
npm run assets:validate # GLB size, triangle, COLOR_0 & bounding-box budgets
npm run check:rules     # Project rules (naming, blur, lazy imports, controller < 45 KB)
npm run test:e2e        # Playwright E2E suite (33 tests, 0 errors, <35 DC, <45 KB controller)
```
