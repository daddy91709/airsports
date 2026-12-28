# AirSports

Zero-install motion party-sports platform for **Smart TVs / desktop browsers (Host)** and **smartphones (wireless motion controllers via QR code)**.

Open the site on your TV, scan the QR code with up to 4 phones, pick your 3D sculpted food character, and jump straight into **15 playable 3D sports** with real-time WebRTC P2P motion controls, Touch-Swipe fallback, local multiplayer, single-elimination tournaments, and 60fps stylized graphics.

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
| <img src="docs/screenshots/basketball.png" alt="Basketball swish with Money Ball racks" width="100%" /> | <img src="docs/screenshots/minigolf.png" alt="Mini-Golf windmill hole" width="100%" /> |
| **Air Hockey — Neon Top-Down Table** | **Tennis — 2v2 Doubles** |
| <img src="docs/screenshots/airhockey.png" alt="Neon top-down Air Hockey table" width="100%" /> | <img src="docs/screenshots/tennis.png" alt="Single-camera Tennis 2v2 doubles court" width="100%" /> |
| **Clay Shooting — Countryside Skeet** | **Curling — Alpine Ice Hall** |
| <img src="docs/screenshots/clayshooting.png" alt="Clay pigeon shatter with steady pinpoint reticle" width="100%" /> | <img src="docs/screenshots/curling.png" alt="Curling stone release and sweeper" width="100%" /> |

### Wireless 3D Mobile Controller

Before joining, players spin their real **Blender `.glb` food character** in 3D directly on the phone screen (zero Three.js — pure WebGL2 keeping the entire controller bundle **< 45 KB gzipped**), cycle with arrows, watch it wave hello, and pick their theme color.

<p align="center">
  <img src="docs/screenshots/controller-3d.png" alt="Mobile controller with frameless 3D character turntable" width="260" />
</p>

---

## 15 Playable Sports

| Sport | Players | Highlights |
| --- | --- | --- |
| **Bowling** | 1–4P | 120Hz Rapier3D physics, oil/hook curve, animated pinsetter, neighbor NPC lanes |
| **Chambara** | 1–4P | Continuous 3D katana aim, parry/stun, shrinking rings, split-screen & BO3 bracket |
| **Darts** | 1–4P | Regulation board, turn-intro/reaction camera, zoom aiming & hand-tremor sway |
| **Ping Pong** | 1–4P | Forehand/backhand rubber flip, right/left-handed setup, spin/smash, 11-pt bracket |
| **Tennis (2v2)** | 1–4P | Single shared camera, overhead 4-box team/side picker, bot autofill, classic scoring |
| **Air Hockey** | 1–4P | 240Hz neon top-down rink, overhead food drivers, first to 7, 3–4P bracket |
| **Clay Shooting** | 1–4P | Behind-player translucent POV, 3 animated trap arms, steady zero-spread aim |
| **Archery** | 1–4P | Royal orchard wind physics, progressive 12–24m rounds, draw steadiness |
| **Mini-Golf** | 1–4P | 5 tropical island holes with banks, water hazards, windmill & cup-oriented camera |
| **Boxing** | 1–4P | Jabs, hooks, uppercuts, weave/counter windows, 3–4P single-elimination bracket |
| **Frisbee** | 1–4P | Beach cove aerodynamic hyzer/anhyzer bank glide & floating sandbar targets |
| **Baseball** | 1–4P | Home run derby with fastballs, curveballs & sweet-spot timing ring |
| **Basketball** | 1–4P | Overhead Money Rack pick, real ball/rim physics, behind-shooter translucent POV |
| **Curling** | 1–4P | Alpine sheet with skating thrower, teammate sweeper & live shake-to-sweep |
| **Shuffleboard** | 1–4P | Maple cruise deck with puck clacks, knock-offs & 15pt Gold Hanger lip |

## 12 Sculpted Food Characters

Generated via **headless Blender (`bpy`)**, vertex-colored (`COLOR_0`), optimized with `gltf-transform`, and budget-validated:

`Pizza` 🍕 · `Burger` 🍔 · `Nigiri` 🍣 · `Gyoza` 🥟 · `Carrot` 🥕 · `Hot Dog` 🌭 · `Broccoli` 🥦 · `Onigiri` 🍙 · `Fries` 🍟 · `Soda` 🥤 · `Bacon` 🥓 · `Tomato` 🍅

---

## Architecture & Performance

- **TV Host (`apps/host`)**: Preact + Tailwind + Three.js shared `WebGLRenderer` across all 15 sports, instanced crowds/limbs, **< 35 draw calls** per scene.
- **Mobile Controller (`apps/controller`)**: Zero-framework TypeScript + raw **WebGL2 3D character carousel**, **< 45 KB gzipped** (zero Three.js).
- **Hybrid Transport**: Dual-channel **WebRTC DataChannels** (`imu` unordered 40–60Hz + `ctrl` reliable) with automatic **2.5s WebSocket fallback** through `apps/signaling`.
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
- **`main`**: automatically deploys **Host + Controller** to **GitHub Pages** ([.github/workflows/deploy-pages.yml](./.github/workflows/deploy-pages.yml)) and **Signaling** to **Render** ([render.yaml](./render.yaml)).

## Verification Scripts

```bash
npm run typecheck       # Strict TypeScript check across all 6 workspaces
npm test                # Vitest suite (21 files, 116 tests)
npm run build           # Production build of all packages and apps
npm run assets:validate # GLB size, triangle, COLOR_0 & bounding-box budgets
npm run test:e2e        # Playwright E2E suite (0 console errors, <35 DC, <45 KB controller)
```
