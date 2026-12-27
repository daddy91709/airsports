# AirSports Architecture

AirSports is a zero-install, Wii Sports-style party/sports web platform where a Smart TV or desktop browser acts as the **Host** (3D renderer + authoritative physics + audio + TV HUD) and smartphones act as wireless **Motion Controllers** paired via QR code.

## 1. System Topology

```text
+-----------------------------------+       WebRTC DataChannels (primary)
|  SMARTPHONE CONTROLLER            | <=======================================> +------------------------------------+
|  apps/controller (<45 KB gz)      |   - `imu` (unordered, maxRetransmits: 0)  |  TV / DESKTOP HOST                 |
|                                   |   - `ctrl` (ordered, reliable)            |  apps/host (Three.js + Preact)     |
|  - iOS/Android Sensor Permissions |                                           |                                    |
|  - @airsports/motion DSP & FSM    |       WSS / WS Signaling + Fallback       |  - @airsports/game-core (Rapier3D) |
|  - WakeLock & HapticsService      | <----------------> [ apps/signaling ] <--->  - Instanced 60fps Renderer (<35dc)|
|  - Touch-Swipe Fallback           |      Room codes (4-char), ICE/SDP,        |  - Procedural Web Audio Engine     |
+-----------------------------------+      automatic 2.5s WS relay fallback     |  - TV Scoreboard & QR Lobby HUD    |
                                                                                +------------------------------------+
```

## 2. Monorepo Layout

| Package / App | Responsibility | Key Dependencies |
|---|---|---|
| `packages/protocol` | Wire schemas, room codes, dual-channel message types, `SequenceGuard` for monotonic IMU ordering | Zero runtime deps |
| `packages/motion` | Cross-platform IMU axis normalization (iOS/Android), 0.6s calibration, EMA + complementary filter, Hold-to-Bowl anti-fumble FSM, throw parameter extraction | `@airsports/protocol` |
| `packages/game-core` | Headless `SportModule` contract + Rapier3D 120Hz bowling physics + USBC dimensions + piecewise oil/dry hook model + 10-frame scoring | `@dimforge/rapier3d-compat` |
| `apps/signaling` | Lightweight WebSocket room broker, WebRTC SDP/ICE relay, and transparent WS fallback relay | `ws`, `@airsports/protocol` |
| `apps/host` | WebGL2-first Three.js 60fps stylized alley renderer, procedural audio, Preact + Tailwind TV HUD & QR lobby, keyboard/mouse debug controls | `three`, `preact`, `qrcode`, `@airsports/game-core`, `@airsports/protocol` |
| `apps/controller` | Ultra-lightweight (<45 KB gzipped, zero Three.js) mobile web controller with QR auto-join, iOS permission flow, calibration, Hold-to-Bowl, WakeLock, haptics, touch fallback | `@airsports/motion`, `@airsports/protocol` |
| `assets/pipeline` | Headless Blender (`bpy`) generator script, procedural GLB generator, `gltf-transform` optimizer, and automated geometry/budget validator | `@gltf-transform/core`, `@gltf-transform/functions` |
| `tests/e2e` | Playwright end-to-end tests verifying 0 console errors, `<35` draw calls, visual screenshots, and Host <-> Controller pairing + throw flow | `@playwright/test` |

## 3. Networking & Dual-Channel Transport

1. **Room Pairing**: Host connects to `apps/signaling` and requests `CREATE_ROOM`, receiving a 4-character unambiguous code (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). Host renders a QR code encoding `<controller-origin>/?room=XXXX&sig=<ws-url>`.
2. **Dual-Channel WebRTC**:
   - **`imu` DataChannel**: `{ ordered: false, maxRetransmits: 0 }`, streaming 30–60Hz live pose/aim packets with strictly monotonic `seq` numbers. `SequenceGuard` drops stale/out-of-order packets so visual aim never jitters backward.
   - **`ctrl` DataChannel**: `{ ordered: true }`, carrying reliable gameplay/lifecycle events (`CALIBRATED`, `BOWL_RELEASE`, `UI_ACTION`, `TURN_STATE`, `HAPTIC`, `PING`/`PONG`).
3. **Automatic 2.5s WebSocket Fallback**: Both peers race WebRTC DataChannel open against a 2500ms timer. If NAT/firewall/corporate Wi-Fi prevents P2P ICE completion, both peers transparently route `ctrl` and `imu` payloads over the existing signaling WebSocket (`RELAY_CTRL` / `RELAY_IMU`) with zero user intervention.
4. **HTTPS for Mobile Sensors**: iOS Safari and Android Chrome restrict `DeviceMotionEvent` / `DeviceOrientationEvent` to secure contexts. `scripts/gen-certs.sh` generates SAN self-signed certificates for `localhost` and the host's LAN IP so `npm run dev:https` runs all three services over HTTPS/WSS.

## 4. Physics & `SportModule` Extensibility

`packages/game-core` defines a generic `SportModule<TConfig, TInput, TState, TEvent>` interface completely decoupled from Three.js, DOM, and networking:

- `init(config)` / `reset()`
- `applyInput(input)`
- `step(dtSeconds)` (runs internal fixed-timestep accumulator at 120Hz)
- `getSnapshot()` (immutable renderable snapshot for any view layer)
- `drainEvents()` (typed gameplay/audio/haptic events such as `PIN_IMPACT`, `BALL_GUTTER`, `FRAME_SCORED`)

Future sports (Tennis, Golf, Darts, Archery) implement `SportModule` and plug into the same Host lobby, Controller transport, and multi-player turn manager.

### Bowling Physics Model (USBC Fidelity + Arcade Playability)
- **Lane**: `18.29m` (foul line `z = 0` to headpin `z = -18.29m`) × `1.05m` (`x ∈ [-0.525, +0.525]`), bounded by recessed parabolic/channeled gutters (`0.235m` wide) preventing unrealistic gutter bounce-outs.
- **Ball**: `0.1085m` radius, `6.8kg`, Rapier CCD enabled to prevent tunneling at high throw speeds.
- **Pins**: `0.381m` height, `0.1206m` max diameter, `1.53kg`, compound collider (weighted base + belly + neck) with lowered center of mass for rock-solid resting stability and authentic domino scatter.
- **Piecewise Oil / Dry Hook**:
  - `0m` to `12.2m` (oiled heads/midlane): low kinetic friction; ball skids while conserving side-spin (`spinRpm`).
  - `12.2m` to `18.29m` (dry backend): elevated lateral grip converts `spinRpm` into a smooth lateral hook force ("skid → hook → roll").

## 5. Motion DSP Pipeline (`packages/motion`)

1. **Axis Normalization**: Aligns iOS Safari inverted `accelerationIncludingGravity` signs and `rotationRate` units with Android Chrome into a unified controller coordinate frame (`+X` right, `+Y` top of phone, `+Z` out of screen).
2. **Calibration (0.6s)**: Samples stationary gyro bias `(bx, by, bz)` and gravity vector; validates low motion variance before locking reference orientation.
3. **Filtering**: Exponential Moving Average (EMA) on accelerometer/gyro + complementary filter fusing gyro rate with gravity tilt for drift-free pitch/roll and smooth aim yaw.
4. **Hold-to-Bowl Anti-Fumble FSM**:
   - Holding the Bowling button enters `AIMING`.
   - Backward pendulum arc enters `BACKSWING`; forward acceleration spike enters `DOWNSWING`.
   - Releasing during/after `DOWNSWING` (with sufficient swing energy) emits `BOWL_RELEASE` with extracted `speedMps`, `aimAngleRad`, `lateralOffsetM`, `spinRpm`, and `loft`.
   - Releasing accidentally without a genuine swing cancels harmlessly back to `IDLE`.

## 6. Performance Budgets

| Metric | Target | Enforcement |
|---|---|---|
| Host Frame Rate | 60 FPS on Smart TVs / integrated GPUs | `pixelRatio <= 1.5`, instanced pins, merged static lane meshes |
| Host Draw Calls | `< 35` draw calls per frame | Checked in Playwright E2E via `renderer.info.render.calls` |
| Controller Bundle Size | `< 45 KB` gzipped, zero Three.js | Verified in build output & automated checks |
| Physics Step | Fixed `120 Hz` (`8.333ms`) | Deterministic Vitest suite |

## 7. Future-Proofing: Accounts, Friends & Remote Online Multiplayer

AirSports ships as a zero-friction, guest-first local MVP, while embedding lightweight seams so Accounts, Friends, Ghost Replays, and Remote Online Multiplayer can be layered in later without rewriting physics, motion DSP, or controller pairing.

### 7.1 Phone-as-Identity (Guest-First Authentication)
- **Zero Login on TV**: Smart TVs never prompt for passwords or remote-control keyboard typing. Players can always jump in immediately with an ephemeral `guestId` / `sessionId`.
- **Smartphone Authentication**: Users optionally sign in on their smartphone (Passkey, Apple, Google, or Magic Link). During the existing QR `JOIN_ROOM` handshake, the controller passes a short-lived `authToken?: string` (alongside `guestId?: string`).
- **Session vs. Account Separation**: Protocol and game-state records strictly separate ephemeral session identifiers (`playerId` / `sessionId`) from persistent identity (`accountId?: string | null`), allowing seamless upgrade from guest play to authenticated profiles, career stats, and cross-living-room friend invites.

### 7.2 Remote Online Multiplayer Topology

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

- **Local Motion Loop Preserved**: Each household keeps its ultra-low-latency `Smartphone ↔ Local TV Host` WebRTC LAN link (2–6ms) so swing responsiveness and visual aim feedback never suffer WAN jitter.
- **Turn-Based Sports (Bowling, Darts, Golf)**: Remote TV Hosts connect to a lightweight central Match Room (e.g., Cloudflare Durable Object) and replicate compact, deterministic `{ BOWL_RELEASE, seed }` turn events. Because `@airsports/game-core` runs headless fixed-timestep 120Hz Rapier3D physics decoupled from Three.js/DOM, both TVs simulate the exact same throw locally.
- **Asynchronous Ghost Replays**: The same clean `BOWL_RELEASE` + `seed` throw log doubles as a compact replay artifact (`match_replays`), enabling asynchronous friend challenges ("beat Davide's 214 game ghost") with minimal bandwidth and storage.
- **Future Real-Time Remote Sports (Tennis, Table Tennis)**: Will use client-side prediction plus server-authoritative reconciliation backed by Rapier3D `world.takeSnapshot()` / `world.restoreSnapshot()` rollback on the fixed 120Hz timeline.

### 7.3 Future Social Backend Layer
When online social features are introduced, a thin backend layer adds:
- **Minimal Relational Schema**: `users`, `friendships`, `matches`, and `match_replays`.
- **Mobile Presence & Invite Channel**: Smartphones receive friend online presence and push/deep-link room invites, then pair with any nearby TV via QR to launch a remote match.

### 7.4 Concrete Future-Proofing Hooks Embedded in the MVP
1. **Identity Separation (`@airsports/protocol`)**: `PlayerSummary` separates ephemeral `playerId` / `sessionId` from optional `accountId?: string | null`; `JOIN_ROOM` accepts optional `guestId?: string` and `authToken?: string`.
2. **Deterministic Seed & Throw Log (`@airsports/protocol` + `@airsports/game-core`)**: `BowlReleasePayload` carries optional `seed?: number` and `matchId?: string`; `BowlingSportModule` stores a deterministic `matchSeed` and appends every throw to a clean, serializable `throwLog` (`BowlReleaseLogEntry[]`) ready for Ghost Replays and remote turn sync.
3. **`RoomTransport` Abstraction (`@airsports/protocol`)**: Host networking sits behind a minimal `RoomTransport` interface (`connect`, `broadcastCtrl`, `sendCtrlToPeer`, `getRoomCode`, `getPlayers`, `dispose`), implemented today by `HostTransport` (local signaling + WebRTC/WS) and replaceable/composable with a future `RemoteMatchTransport`.

