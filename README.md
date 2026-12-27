# AirSports

Zero-install, Wii Sports-style motion party game platform built for Smart TVs/desktop browsers (**Host**) and smartphones (**Wireless Motion Controller** via QR code).

Includes the **Single-Player Bowling MVP** (multiplayer-ready) powered by 120Hz Rapier3D physics, stylized 60fps Three.js rendering (`< 35` draw calls), procedural Web Audio, dual-channel WebRTC DataChannels (`imu` unordered + `ctrl` reliable) with automatic 2.5s WebSocket fallback, and cross-platform iOS/Android motion DSP + Touch-Swipe fallback.

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for full technical architecture.

## Quick Start

```bash
# 1. Install all workspace dependencies
npm install

# 2. Generate, optimize, and validate the USBC bowling pin GLB asset
npm run assets:all

# 3. Start Signaling (:8787), TV Host (:5173), and Controller (:5174)
npm run dev
```

Open `http://localhost:5173` on your desktop/TV browser to play immediately with keyboard/mouse or pair a phone!

## Playing with a Smartphone Motion Controller over LAN (HTTPS Required)

iOS Safari and Android Chrome require **HTTPS (`SecureContext`)** to access `DeviceMotionEvent` / `DeviceOrientationEvent` on LAN IP addresses:

```bash
# Generate a local self-signed SAN certificate for localhost + your LAN IP
npm run certs

# Launch Host, Controller, and Signaling over HTTPS / WSS
npm run dev:https
```

1. Open `https://<YOUR-LAN-IP>:5173` on your TV / PC browser (accept the self-signed certificate once).
2. Scan the on-screen QR code with your smartphone (accept the self-signed cert once for controller `:5174` and signaling `:8787`, or open `https://<YOUR-LAN-IP>:8787/health` once to trust WSS).
3. Tap **Enable Motion & Connect**, hold still for `0.6s` calibration, then **Hold to Bowl** and swing!
4. If motion sensors are unavailable or denied, **Touch-Swipe Mode** activates automatically so you can swipe up with curve to bowl.

## Keyboard / Debug Controls (Host)

| Key | Action |
|---|---|
| `A` / `D` or `←` / `→` | Move ball left / right across lane |
| `Q` / `E` | Adjust aim angle |
| `Z` / `C` | Adjust hook spin (RPM) |
| Hold & release `Space` | Charge throw power & bowl |
| `R` | Reset 10-frame match |
| `M` | Toggle procedural audio mute |
| `F` | Toggle FPS / Draw Calls overlay |

## Scripts & Verification

```bash
npm run typecheck       # Strict TypeScript check across all workspaces
npm test                # Vitest suite: protocol, motion DSP replay, 10-frame scoring, Rapier3D physics, signaling
npm run build           # Production build of all packages and apps
npm run assets:all      # Generate, gltf-transform optimize, and budget-validate USBC bowling_pin.glb
npm run test:e2e        # Playwright visual + runtime E2E tests (0 console errors, <35 draw calls, pairing flow)
```
