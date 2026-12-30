import type RAPIER_TYPES from '@dimforge/rapier3d-compat';
import { clamp } from '@airsports/protocol';
import { BOWLING_CONSTANTS, getStandardPinRack } from './constants.js';

type RapierModule = typeof import('@dimforge/rapier3d-compat');
let RAPIER!: RapierModule;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface PinPhysicsSnapshot {
  pinNumber: number; // 1..10
  active: boolean;
  fallen: boolean;
  position: Vec3;
  rotation: Quat;
}

export interface BallPhysicsSnapshot {
  active: boolean;
  inGutter: boolean;
  inPit: boolean;
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  speed: number;
  spinRpm: number;
}

export interface PhysicsImpactEvent {
  kind: 'ball_pin' | 'pin_pin' | 'gutter';
  impulse: number;
  position: Vec3;
  pinNumber?: number;
}

export interface LaunchParams {
  speedMps: number;
  aimAngleRad: number;
  lateralOffsetM: number;
  spinRpm: number;
  loft: number;
}

let rapierInitPromise: Promise<void> | null = null;

export async function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = import('@dimforge/rapier3d-compat').then(async (mod) => {
      const rapier = ((mod as unknown as { default?: RapierModule }).default ?? mod) as RapierModule;
      await rapier.init();
      RAPIER = rapier;
    });
  }
  await rapierInitPromise;
}

export function getRapierModule(): RapierModule {
  return RAPIER;
}

interface PinBodyEntry {
  pinNumber: number;
  body: RAPIER_TYPES.RigidBody;
  colliderHandles: number[];
  active: boolean;
  fallen: boolean;
  homeX: number;
  homeZ: number;
}

/**
 * Headless 120Hz Rapier3D physics world for USBC bowling.
 */
export class BowlingPhysicsWorld {
  private world!: RAPIER_TYPES.World;
  private eventQueue!: RAPIER_TYPES.EventQueue;
  private ballBody!: RAPIER_TYPES.RigidBody;
  private ballColliderHandle = -1;
  private pins: PinBodyEntry[] = [];
  private colliderToPin = new Map<number, number>();
  private initialized = false;

  private ballActive = false;
  private ballInGutter = false;
  private ballInPit = false;
  private currentSpinRpm = 0;
  private rollElapsed = 0;
  private settledTimer = 0;
  private pendingImpacts: PhysicsImpactEvent[] = [];

  public async init(): Promise<void> {
    await ensureRapierInitialized();
    this.rebuildWorld();
    this.initialized = true;
  }

  public dispose(): void {
    if (this.initialized) {
      this.eventQueue.free();
      this.world.free();
      this.initialized = false;
    }
  }

  private rebuildWorld(): void {
    if (this.initialized) {
      this.eventQueue.free();
      this.world.free();
    }

    this.world = new RAPIER.World({ x: 0, y: BOWLING_CONSTANTS.GRAVITY, z: 0 });
    this.world.integrationParameters.dt = BOWLING_CONSTANTS.FIXED_DT;
    this.world.integrationParameters.numSolverIterations = 8;
    this.eventQueue = new RAPIER.EventQueue(true);

    this.buildStaticLaneGeometry();
    this.buildBall();
    this.buildPins();
  }

  private buildStaticLaneGeometry(): void {
    const C = BOWLING_CONSTANTS;
    const staticBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // 1. Main lane deck (top surface exactly at y = 0)
    // Near-zero Rapier surface friction so our piecewise oil/dry hook model is authoritative
    const laneLength = C.APPROACH_START_Z - C.LANE_DECK_END_Z;
    const laneCenterZ = (C.APPROACH_START_Z + C.LANE_DECK_END_Z) / 2;
    const laneDesc = RAPIER.ColliderDesc.cuboid(C.LANE_HALF_WIDTH, 0.1, laneLength / 2)
      .setTranslation(0, -0.1, laneCenterZ)
      .setFriction(0.004)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.06);
    this.world.createCollider(laneDesc, staticBody);

    // 2. Left & Right Gutter troughs (end at LANE_DECK_END_Z so balls drop cleanly into the sunken pit)
    const gutterLen = C.APPROACH_START_Z - C.LANE_DECK_END_Z;
    const gutterCenterZ = (C.APPROACH_START_Z + C.LANE_DECK_END_Z) / 2;
    const wallLen = C.APPROACH_START_Z - C.PIT_BACK_Z;
    const wallCenterZ = (C.APPROACH_START_Z + C.PIT_BACK_Z) / 2;
    for (const side of [-1, 1] as const) {
      const gutterCenterX = side * (C.LANE_HALF_WIDTH + C.GUTTER_WIDTH / 2);
      // Gutter floor
      const floorDesc = RAPIER.ColliderDesc.cuboid(C.GUTTER_WIDTH / 2 + 0.04, 0.05, gutterLen / 2)
        .setTranslation(gutterCenterX, C.GUTTER_FLOOR_Y - 0.05, gutterCenterZ)
        .setFriction(0.04)
        .setRestitution(0.04);
      this.world.createCollider(floorDesc, staticBody);

      // Outer gutter wall / kickback panel
      const outerWallX = side * (C.LANE_HALF_WIDTH + C.GUTTER_WIDTH + 0.04);
      const wallDesc = RAPIER.ColliderDesc.cuboid(0.04, 0.45, wallLen / 2)
        .setTranslation(outerWallX, 0.25, wallCenterZ)
        .setFriction(0.15)
        .setRestitution(0.42);
      this.world.createCollider(wallDesc, staticBody);
    }

    // 3. Pit floor behind the pin deck
    const pitLen = C.LANE_DECK_END_Z - C.PIT_BACK_Z;
    const pitCenterZ = (C.LANE_DECK_END_Z + C.PIT_BACK_Z) / 2;
    const pitFloor = RAPIER.ColliderDesc.cuboid(
      C.LANE_HALF_WIDTH + C.GUTTER_WIDTH + 0.08,
      0.08,
      pitLen / 2,
    )
      .setTranslation(0, C.PIT_FLOOR_Y - 0.08, pitCenterZ)
      .setFriction(0.8)
      .setRestitution(0.05);
    this.world.createCollider(pitFloor, staticBody);

    // 4. Damped rear cushion wall
    const backWall = RAPIER.ColliderDesc.cuboid(
      C.LANE_HALF_WIDTH + C.GUTTER_WIDTH + 0.1,
      0.6,
      0.08,
    )
      .setTranslation(0, 0.15, C.PIT_BACK_Z - 0.08)
      .setFriction(0.9)
      .setRestitution(0.12);
    this.world.createCollider(backWall, staticBody);
  }

  private buildBall(): void {
    const C = BOWLING_CONSTANTS;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, C.BALL_RADIUS, C.BALL_START_Z)
      .setCcdEnabled(true)
      .setLinearDamping(0.015)
      .setAngularDamping(0.06)
      .setCanSleep(false);

    this.ballBody = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.ball(C.BALL_RADIUS)
      .setMass(C.BALL_MASS)
      .setFriction(0.06)
      .setRestitution(0.32)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1.5);

    const collider = this.world.createCollider(colliderDesc, this.ballBody);
    this.ballColliderHandle = collider.handle;
    this.parkBall(0);
  }

  private buildPins(): void {
    const C = BOWLING_CONSTANTS;
    const rack = getStandardPinRack();
    this.pins = [];
    this.colliderToPin.clear();

    for (const placement of rack) {
      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(placement.x, 0.0005, placement.z)
        .setLinearDamping(0.04)
        .setAngularDamping(0.08)
        .setCanSleep(true);

      const body = this.world.createRigidBody(bodyDesc);

      // Compound USBC pin collider with lowered center of mass (~0.125m from base):
      // 1) Weighted flat-bottom base cylinder (y: 0.000 .. 0.100m)
      const baseDesc = RAPIER.ColliderDesc.cylinder(0.05, C.PIN_BASE_RADIUS)
        .setTranslation(0, 0.05, 0)
        .setMass(0.72)
        .setFriction(0.36)
        .setRestitution(0.4)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(0.8);

      // 2) Full USBC belly cylinder (y: 0.095 .. 0.195m, radius 0.0603m)
      const bellyDesc = RAPIER.ColliderDesc.cylinder(0.05, C.PIN_MAX_RADIUS)
        .setTranslation(0, 0.145, 0)
        .setMass(0.56)
        .setFriction(0.22)
        .setRestitution(0.56)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(0.8);

      // 3) Tapered neck cylinder (y: 0.195 .. 0.295m)
      const neckDesc = RAPIER.ColliderDesc.cylinder(0.05, 0.029)
        .setTranslation(0, 0.245, 0)
        .setMass(0.14)
        .setFriction(0.22)
        .setRestitution(0.52);

      // 4) Pin head cylinder (y: 0.295 .. 0.381m)
      const headDesc = RAPIER.ColliderDesc.cylinder(0.043, 0.032)
        .setTranslation(0, 0.338, 0)
        .setMass(0.11)
        .setFriction(0.22)
        .setRestitution(0.5);

      const c1 = this.world.createCollider(baseDesc, body);
      const c2 = this.world.createCollider(bellyDesc, body);
      const c3 = this.world.createCollider(neckDesc, body);
      const c4 = this.world.createCollider(headDesc, body);

      const handles = [c1.handle, c2.handle, c3.handle, c4.handle];
      for (const h of handles) {
        this.colliderToPin.set(h, placement.pinNumber);
      }

      this.pins.push({
        pinNumber: placement.pinNumber,
        body,
        colliderHandles: handles,
        active: true,
        fallen: false,
        homeX: placement.x,
        homeZ: placement.z,
      });
    }
  }

  public resetFullRack(): void {
    for (const pin of this.pins) {
      pin.active = true;
      pin.fallen = false;
      pin.body.setEnabled(true);
      pin.body.setTranslation({ x: pin.homeX, y: 0.0005, z: pin.homeZ }, true);
      pin.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      pin.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      pin.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      pin.body.wakeUp();
    }
  }

  /**
   * Clears knocked-down pins after roll 1 and re-stabilizes remaining standing pins.
   */
  public clearFallenPins(): void {
    for (const pin of this.pins) {
      if (!pin.active || pin.fallen) {
        pin.active = false;
        pin.fallen = true;
        pin.body.setEnabled(false);
        pin.body.setTranslation({ x: pin.homeX, y: -3.0, z: pin.homeZ }, false);
      } else {
        // Keep standing pin upright at its current position (clamped to pin deck)
        const p = pin.body.translation();
        pin.body.setTranslation(
          {
            x: clamp(p.x, -BOWLING_CONSTANTS.LANE_HALF_WIDTH + 0.04, BOWLING_CONSTANTS.LANE_HALF_WIDTH - 0.04),
            y: 0.0005,
            z: clamp(p.z, BOWLING_CONSTANTS.LANE_DECK_END_Z + 0.08, -BOWLING_CONSTANTS.LANE_LENGTH + 0.15),
          },
          true,
        );
        pin.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        pin.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        pin.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
  }

  public parkBall(lateralOffsetM: number): void {
    const C = BOWLING_CONSTANTS;
    const clampedX = clamp(lateralOffsetM, -C.BALL_MAX_LATERAL_OFFSET, C.BALL_MAX_LATERAL_OFFSET);
    this.ballActive = false;
    this.ballInGutter = false;
    this.ballInPit = false;
    this.currentSpinRpm = 0;
    this.rollElapsed = 0;
    this.settledTimer = 0;

    this.ballBody.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    this.ballBody.setTranslation({ x: clampedX, y: C.BALL_RADIUS, z: C.BALL_START_Z }, true);
    this.ballBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  public launchBall(params: LaunchParams): void {
    const C = BOWLING_CONSTANTS;
    const speed = clamp(params.speedMps, C.BALL_MIN_SPEED, C.BALL_MAX_SPEED);
    const aimRad = clamp(params.aimAngleRad, -C.BALL_MAX_AIM_RAD, C.BALL_MAX_AIM_RAD);
    const lateralX = clamp(params.lateralOffsetM, -C.BALL_MAX_LATERAL_OFFSET, C.BALL_MAX_LATERAL_OFFSET);
    const spinRpm = clamp(params.spinRpm, -C.BALL_MAX_SPIN_RPM, C.BALL_MAX_SPIN_RPM);
    const loft = clamp(params.loft, 0, 1);

    this.ballActive = true;
    this.ballInGutter = false;
    this.ballInPit = false;
    this.currentSpinRpm = spinRpm;
    this.rollElapsed = 0;
    this.settledTimer = 0;
    this.pendingImpacts = [];

    this.ballBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.ballBody.setTranslation(
      { x: lateralX, y: C.BALL_RADIUS + loft * 0.04, z: C.BALL_START_Z },
      true,
    );
    this.ballBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);

    const vx = Math.sin(aimRad) * speed;
    const vz = -Math.cos(aimRad) * speed;
    const vy = loft * 0.65;
    this.ballBody.setLinvel({ x: vx, y: vy, z: vz }, true);

    // Visual + physical initial angular velocity (forward roll around X + side spin around Z/Y)
    const rollOmegaX = vz / C.BALL_RADIUS;
    const sideOmegaZ = -(spinRpm * 2 * Math.PI) / 60;
    this.ballBody.setAngvel({ x: rollOmegaX, y: sideOmegaZ * 0.35, z: sideOmegaZ * 0.75 }, true);
    this.ballBody.wakeUp();
  }

  /**
   * Advances physics by exactly one fixed step (1/120s).
   */
  public stepFixed(): void {
    const C = BOWLING_CONSTANTS;
    const dt = C.FIXED_DT;

    if (this.ballActive) {
      this.rollElapsed += dt;
      this.applyLaneHookAndGutterForces(dt);
    }

    this.world.step(this.eventQueue);
    this.processContactForceEvents();
    this.updatePinFallenStates();

    if (this.ballActive) {
      this.updateSettleTimer(dt);
    }
  }

  private applyLaneHookAndGutterForces(dt: number): void {
    const C = BOWLING_CONSTANTS;
    const pos = this.ballBody.translation();
    const vel = this.ballBody.linvel();

    // Detect pit entry
    if (pos.z < C.LANE_DECK_END_Z - 0.1) {
      this.ballInPit = true;
    }

    // Detect gutter entry
    if (!this.ballInGutter && Math.abs(pos.x) > C.LANE_HALF_WIDTH + 0.025 && pos.z > C.LANE_DECK_END_Z) {
      this.ballInGutter = true;
      this.currentSpinRpm *= 0.15;
      this.pendingImpacts.push({
        kind: 'gutter',
        impulse: Math.hypot(vel.x, vel.z) * 1.4,
        position: { x: pos.x, y: pos.y, z: pos.z },
      });
    }

    // In gutter: gently guide ball straight along the gutter channel toward the pit
    if (this.ballInGutter && !this.ballInPit) {
      const side = pos.x >= 0 ? 1 : -1;
      const gutterCenterX = side * (C.LANE_HALF_WIDTH + C.GUTTER_WIDTH * 0.5);
      const centeringAccel = (gutterCenterX - pos.x) * 28 - vel.x * 6;
      this.ballBody.applyImpulse(
        {
          x: centeringAccel * C.BALL_MASS * dt,
          y: 0,
          z: vel.z > -2.5 ? -2.2 * C.BALL_MASS * dt : 0,
        },
        true,
      );
      return;
    }

    // On lane surface: piecewise oil/dry friction + explicit lateral hook model
    const onLaneSurface =
      Math.abs(pos.x) <= C.LANE_HALF_WIDTH &&
      pos.y <= C.BALL_RADIUS + 0.045 &&
      pos.z <= 0.3 &&
      pos.z >= C.LANE_DECK_END_Z;

    if (!onLaneSurface) return;

    const distance = Math.max(0, -pos.z);
    const transitionT = clamp(
      (distance - C.OIL_END_DISTANCE) / C.OIL_TRANSITION_LENGTH,
      0,
      1,
    );
    // Smoothstep transition from oiled heads/midlane to dry backend
    const smoothT = transitionT * transitionT * (3 - 2 * transitionT);
    const mu = C.OIL_FRICTION + (C.DRY_FRICTION - C.OIL_FRICTION) * smoothT;

    const forwardSpeed = Math.abs(vel.z);
    if (forwardSpeed > 0.35 && Math.abs(this.currentSpinRpm) > 2) {
      const omegaSide = (this.currentSpinRpm * 2 * Math.PI) / 60;
      const speedFactor = clamp(forwardSpeed / 7.5, 0.35, 1.25);
      // Explicit tangential hook acceleration: negative spinRpm hooks left (-X), positive hooks right (+X)
      const hookAccelX = mu * C.HOOK_GRIP_GAIN * Math.tanh(omegaSide / 30) * speedFactor;

      this.ballBody.applyImpulse(
        {
          x: hookAccelX * C.BALL_MASS * dt,
          y: 0,
          z: Math.sign(vel.z) * -mu * 0.22 * C.BALL_MASS * dt,
        },
        true,
      );

      // Spin converts into hook momentum on dry boards (skid -> hook -> roll)
      const spinDecayRate = 0.04 + mu * 1.1;
      this.currentSpinRpm *= Math.exp(-spinDecayRate * dt);
    }

    // Keep visual angular velocity aligned with rolling speed + remaining side spin
    const rollOmegaX = vel.z / C.BALL_RADIUS;
    const rollOmegaZ = -vel.x / C.BALL_RADIUS - ((this.currentSpinRpm * 2 * Math.PI) / 60) * 0.65;
    const curAng = this.ballBody.angvel();
    const blend = clamp(10 * dt, 0, 1);
    this.ballBody.setAngvel(
      {
        x: curAng.x + (rollOmegaX - curAng.x) * blend,
        y: curAng.y * (1 - 2 * dt),
        z: curAng.z + (rollOmegaZ - curAng.z) * blend,
      },
      true,
    );
  }

  private processContactForceEvents(): void {
    this.eventQueue.drainContactForceEvents((event) => {
      const h1 = event.collider1();
      const h2 = event.collider2();
      const forceMag = event.totalForceMagnitude();
      if (forceMag < 6) return;

      const isBall1 = h1 === this.ballColliderHandle;
      const isBall2 = h2 === this.ballColliderHandle;
      const pin1 = this.colliderToPin.get(h1);
      const pin2 = this.colliderToPin.get(h2);

      if ((isBall1 && pin2 !== undefined) || (isBall2 && pin1 !== undefined)) {
        const pinNum = pin1 ?? pin2!;
        const pinEntry = this.pins[pinNum - 1];
        const pos = pinEntry ? pinEntry.body.translation() : { x: 0, y: 0.15, z: -18.29 };
        this.pendingImpacts.push({
          kind: 'ball_pin',
          impulse: forceMag * BOWLING_CONSTANTS.FIXED_DT,
          position: { x: pos.x, y: pos.y, z: pos.z },
          pinNumber: pinNum,
        });
      } else if (pin1 !== undefined && pin2 !== undefined && pin1 !== pin2) {
        const pinEntry = this.pins[pin1 - 1];
        const pos = pinEntry ? pinEntry.body.translation() : { x: 0, y: 0.15, z: -18.29 };
        this.pendingImpacts.push({
          kind: 'pin_pin',
          impulse: forceMag * BOWLING_CONSTANTS.FIXED_DT,
          position: { x: pos.x, y: pos.y, z: pos.z },
          pinNumber: pin1,
        });
      }
    });
  }

  private updatePinFallenStates(): void {
    const C = BOWLING_CONSTANTS;
    const cosThreshold = Math.cos(C.PIN_FALLEN_TILT_RAD);

    for (const pin of this.pins) {
      if (!pin.active || pin.fallen) continue;

      const pos = pin.body.translation();
      const rot = pin.body.rotation();

      // Local +Y axis rotated by quaternion (x, y, z, w):
      // up.y = 1 - 2*(x*x + z*z)
      const upY = 1 - 2 * (rot.x * rot.x + rot.z * rot.z);

      if (upY < cosThreshold || pos.y < C.PIN_FALLEN_Y_THRESHOLD) {
        pin.fallen = true;
      }
    }
  }

  private updateSettleTimer(dt: number): void {
    const C = BOWLING_CONSTANTS;
    const ballPos = this.ballBody.translation();
    const ballVel = this.ballBody.linvel();
    const ballSpeed = Math.hypot(ballVel.x, ballVel.y, ballVel.z);

    const ballPassedPins = ballPos.z < C.LANE_DECK_END_Z + 0.15 || ballSpeed < 0.25;
    if (!ballPassedPins && this.rollElapsed < C.MAX_ROLL_SECONDS) {
      this.settledTimer = 0;
      return;
    }

    // Check if standing pins have stabilized and no fallen pin is flying swiftly across the deck
    let allPinsCalm = true;
    for (const pin of this.pins) {
      if (!pin.active) continue;
      const pos = pin.body.translation();
      const lv = pin.body.linvel();
      const av = pin.body.angvel();
      const linSpeed = Math.hypot(lv.x, lv.y, lv.z);
      const angSpeed = Math.hypot(av.x, av.y, av.z);

      if (!pin.fallen) {
        if (linSpeed > C.SETTLE_VELOCITY_THRESHOLD || angSpeed > C.SETTLE_ANGULAR_THRESHOLD) {
          allPinsCalm = false;
          break;
        }
      } else if (pos.z > C.LANE_DECK_END_Z && linSpeed > 0.65) {
        // Still a fast-moving messenger pin on the deck that could knock down a standing pin
        allPinsCalm = false;
        break;
      }
    }

    if (allPinsCalm || this.rollElapsed >= C.MAX_ROLL_SECONDS) {
      this.settledTimer += dt;
    } else {
      this.settledTimer = Math.max(0, this.settledTimer - dt * 0.5);
    }
  }

  public isRollSettled(): boolean {
    if (!this.ballActive) return false;
    return (
      this.settledTimer >= BOWLING_CONSTANTS.SETTLE_HOLD_SECONDS ||
      this.rollElapsed >= BOWLING_CONSTANTS.MAX_ROLL_SECONDS + 0.5
    );
  }

  public getStandingPinCount(): number {
    let count = 0;
    for (const pin of this.pins) {
      if (pin.active && !pin.fallen) count++;
    }
    return count;
  }

  public getStandingPinNumbers(): number[] {
    const out: number[] = [];
    for (const pin of this.pins) {
      if (pin.active && !pin.fallen) out.push(pin.pinNumber);
    }
    return out;
  }

  public getFallenThisRollCount(): number {
    let count = 0;
    for (const pin of this.pins) {
      if (pin.active && pin.fallen) count++;
    }
    return count;
  }

  public drainImpacts(): PhysicsImpactEvent[] {
    if (this.pendingImpacts.length === 0) return [];
    const out = this.pendingImpacts;
    this.pendingImpacts = [];
    return out;
  }

  public getBallSnapshot(): BallPhysicsSnapshot {
    const p = this.ballBody.translation();
    const r = this.ballBody.rotation();
    const v = this.ballBody.linvel();
    return {
      active: this.ballActive,
      inGutter: this.ballInGutter,
      inPit: this.ballInPit,
      position: { x: p.x, y: p.y, z: p.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      velocity: { x: v.x, y: v.y, z: v.z },
      speed: Math.hypot(v.x, v.y, v.z),
      spinRpm: this.currentSpinRpm,
    };
  }

  public getPinSnapshots(): PinPhysicsSnapshot[] {
    return this.pins.map((pin) => {
      const p = pin.body.translation();
      const r = pin.body.rotation();
      return {
        pinNumber: pin.pinNumber,
        active: pin.active,
        fallen: pin.fallen,
        position: { x: p.x, y: p.y, z: p.z },
        rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      };
    });
  }
}
