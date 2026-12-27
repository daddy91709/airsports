import type {
  MotionPlatform,
  NormalizedImuSample,
  RawImuSample,
  RotationRateOrder,
} from './types.js';

const DEG_TO_RAD = Math.PI / 180;

/**
 * Detects mobile platform from navigator.userAgent string.
 */
export function detectMotionPlatform(userAgent: string): MotionPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && ua.includes('mobile'))) {
    return 'ios';
  }
  if (ua.includes('android')) {
    return 'android';
  }
  return 'generic';
}

/**
 * Detects browser `DeviceMotionEvent.rotationRate` axis ordering.
 *
 * - Blink/Chromium on Android (Chrome, Edge, Samsung Internet, Brave, Opera, WebView)
 *   emits cyclic `(alpha = X, beta = Y, gamma = Z)`.
 * - W3C spec / iOS Safari / Firefox Android emit `(beta = X, gamma = Y, alpha = Z)`.
 */
export function detectRotationRateOrder(userAgent: string): RotationRateOrder {
  if (/android/i.test(userAgent) && !/firefox/i.test(userAgent)) {
    return 'chromium-xyz';
  }
  return 'w3c';
}

/**
 * Normalizes raw browser DeviceMotionEvent values across iOS Safari and Android Chrome.
 *
 * Key cross-platform differences handled:
 * 1. iOS Safari negates `accelerationIncludingGravity` relative to the W3C / Android convention.
 * 2. Browser `rotationRate` axis ordering differs between Chromium on Android (`chromium-xyz`)
 *    and W3C / iOS Safari / Firefox (`w3c`), converted to right-handed rad/s `{ x, y, z }`.
 */
export function normalizeImuSample(
  raw: RawImuSample,
  platform: MotionPlatform,
  rotationRateOrder?: RotationRateOrder,
): NormalizedImuSample {
  const accelSign = platform === 'ios' ? -1 : 1;

  const ax = sanitize(raw.accelIncludingGravity.x) * accelSign;
  const ay = sanitize(raw.accelIncludingGravity.y) * accelSign;
  const az = sanitize(raw.accelIncludingGravity.z) * accelSign;

  const order = rotationRateOrder ?? (platform === 'android' ? 'chromium-xyz' : 'w3c');
  let gx: number;
  let gy: number;
  let gz: number;

  if (order === 'chromium-xyz') {
    // Chromium Android: alpha = X (pitch, tip up/down), beta = Y (roll, wrist twist), gamma = Z (yaw, flat left/right)
    gx = sanitize(raw.rotationRateDegPerSec.alpha) * DEG_TO_RAD;
    gy = sanitize(raw.rotationRateDegPerSec.beta) * DEG_TO_RAD;
    gz = sanitize(raw.rotationRateDegPerSec.gamma) * DEG_TO_RAD;
  } else {
    // W3C / iOS Safari / Firefox: beta = X (pitch), gamma = Y (roll), alpha = Z (yaw)
    gx = sanitize(raw.rotationRateDegPerSec.beta) * DEG_TO_RAD;
    gy = sanitize(raw.rotationRateDegPerSec.gamma) * DEG_TO_RAD;
    gz = sanitize(raw.rotationRateDegPerSec.alpha) * DEG_TO_RAD;
  }

  const ori = raw.orientationDeg;
  const orientationRad =
    ori && Number.isFinite(ori.alpha) && Number.isFinite(ori.beta) && Number.isFinite(ori.gamma)
      ? {
          alpha: ori.alpha * DEG_TO_RAD,
          beta: ori.beta * DEG_TO_RAD,
          gamma: ori.gamma * DEG_TO_RAD,
        }
      : null;

  return {
    timestampMs: raw.timestampMs,
    accel: { x: ax, y: ay, z: az },
    gyroRad: { x: gx, y: gy, z: gz },
    orientationRad,
    holdButton: raw.holdButton,
  };
}

function sanitize(n: number): number {
  return Number.isFinite(n) ? n : 0;
}
