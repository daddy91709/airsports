import * as THREE from 'three';
import { getThemeColorById, type ThemeColorId } from '@airsports/protocol';

/**
 * Generates crisp procedural canvas textures so the Host renders cleanly at 60fps
 * with zero external texture downloads and stylized arcade / low-poly aesthetic.
 */
export function createLaneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;

  // 39 classic warm maple boards across lane width
  const boardCount = 39;
  const boardW = canvas.width / boardCount;
  for (let i = 0; i < boardCount; i++) {
    const shade = ((i * 17) % 5) * 4 - 8;
    const r = 228 + shade;
    const g = 180 + shade;
    const b = 118 + shade;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(i * boardW, 0, boardW + 0.5, canvas.height);

    // Subtle wood plank seam
    ctx.fillStyle = 'rgba(110, 68, 28, 0.22)';
    ctx.fillRect(i * boardW, 0, 1, canvas.height);

    // Subtle wood grain variation along lane
    ctx.fillStyle = 'rgba(255, 240, 210, 0.09)';
    const grainOffset = (i * 193) % 400;
    ctx.fillRect(i * boardW + 2, grainOffset, boardW * 0.45, 700);
    ctx.fillRect(i * boardW + 3, grainOffset + 920, boardW * 0.4, 650);
  }

  // Oil-pattern sheen subtle gradient (heads/midlane glossy -> backend warmer)
  const oilGrad = ctx.createLinearGradient(0, canvas.height, 0, 0);
  oilGrad.addColorStop(0.0, 'rgba(255,255,255,0.18)');
  oilGrad.addColorStop(0.62, 'rgba(255,255,255,0.11)');
  oilGrad.addColorStop(0.72, 'rgba(255,255,255,0.0)');
  oilGrad.addColorStop(1.0, 'rgba(180,120,60,0.05)');
  ctx.fillStyle = oilGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Canvas Y mapping: bottom (y = 2048) is near approach (+1.8m), top (y = 0) is pin deck (-19.35m)
  const zToY = (z: number) => {
    const t = (z - -19.35) / (1.8 - -19.35);
    return t * canvas.height;
  };

  // Foul line at z = 0
  const foulY = zToY(0);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, foulY - 6, canvas.width, 12);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, foulY - 2, canvas.width, 4);

  // Approach guide dots (z = +0.18m)
  const dotY = zToY(0.18);
  const dotBoards = [5, 10, 15, 20, 25, 30, 35];
  ctx.fillStyle = '#3b2412';
  for (const b of dotBoards) {
    const x = (b - 0.5) * boardW;
    ctx.beginPath();
    ctx.arc(x, dotY, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // USBC 7 targeting arrows around 15ft (z = -4.57m), chevron formation
  const arrowConfigs = [
    { board: 5, z: -4.1 },
    { board: 10, z: -4.35 },
    { board: 15, z: -4.6 },
    { board: 20, z: -4.85 },
    { board: 25, z: -4.6 },
    { board: 30, z: -4.35 },
    { board: 35, z: -4.1 },
  ];
  ctx.fillStyle = '#29170a';
  for (const arr of arrowConfigs) {
    const cx = (arr.board - 0.5) * boardW;
    const cy = zToY(arr.z);
    ctx.beginPath();
    ctx.moveTo(cx, cy - 28);
    ctx.lineTo(cx - 8, cy + 16);
    ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx + 8, cy + 16);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle pin deck spot markers
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  const pinZ0 = -18.29;
  const s = 0.3048;
  const r = s * (Math.sqrt(3) / 2);
  const spots = [
    [0, pinZ0],
    [-0.5 * s, pinZ0 - r],
    [0.5 * s, pinZ0 - r],
    [-s, pinZ0 - 2 * r],
    [0, pinZ0 - 2 * r],
    [s, pinZ0 - 2 * r],
    [-1.5 * s, pinZ0 - 3 * r],
    [-0.5 * s, pinZ0 - 3 * r],
    [0.5 * s, pinZ0 - 3 * r],
    [1.5 * s, pinZ0 - 3 * r],
  ];
  for (const [px, pz] of spots) {
    const x = ((px! + 0.525) / 1.05) * canvas.width;
    const y = zToY(pz!);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createBallTextureForTheme(themeColor: ThemeColorId): THREE.CanvasTexture {
  const palette = getThemeColorById(themeColor);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, palette.ballC0);
  grad.addColorStop(0.48, palette.ballC1);
  grad.addColorStop(1, palette.ballC2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Stylized bright swirl ribbons so spin/hook rotation reads clearly at 60fps
  ctx.strokeStyle = palette.swirl;
  ctx.lineWidth = 18;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    const baseY = 30 + i * 62;
    ctx.moveTo(0, baseY);
    ctx.bezierCurveTo(140, baseY - 36, 340, baseY + 36, 512, baseY);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.bezierCurveTo(170, 52, 340, 204, 512, 128);
  ctx.stroke();

  // Subtle pearl sheen dots
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  for (let i = 0; i < 16; i++) {
    const x = ((i * 97) % 480) + 16;
    const y = ((i * 53) % 220) + 18;
    ctx.beginPath();
    ctx.arc(x, y, 4 + (i % 3) * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Three classic bowling finger holes
  ctx.fillStyle = '#090d16';
  const holes: Array<[number, number, number]> = [
    [244, 92, 10],
    [270, 92, 10],
    [257, 134, 13],
  ];
  for (const [x, y, r] of holes) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPinTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Glossy ivory-white body
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 256);

  // Subtle shading near bottom base
  const baseGrad = ctx.createLinearGradient(0, 220, 0, 256);
  baseGrad.addColorStop(0, 'rgba(148,163,184,0)');
  baseGrad.addColorStop(1, 'rgba(148,163,184,0.28)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 220, 128, 36);

  // Classic twin red neck stripes
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 66, 128, 12);
  ctx.fillRect(0, 86, 128, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.22)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Combined 2-panel texture atlas (1 draw call for both the wide 5-lane masking fascia
 * and the hanging overhead bowling TV monitors).
 * UV V in [0.5 .. 1.0] -> Top half (Wide 5-lane masking banner)
 * UV V in [0.0 .. 0.5] -> Bottom half (Overhead TV scoreboard screen)
 */
export function createAlleySignageAtlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // === TOP HALF (y: 0..256): Wide 5-lane masking unit banner ===
  const topGrad = ctx.createLinearGradient(0, 0, 2048, 256);
  topGrad.addColorStop(0, '#172554');
  topGrad.addColorStop(0.25, '#1e3a8a');
  topGrad.addColorStop(0.5, '#0f2964');
  topGrad.addColorStop(0.75, '#1e3a8a');
  topGrad.addColorStop(1, '#172554');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, 2048, 256);

  // Subtle retro chevron stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let i = 0; i < 16; i++) {
    ctx.fillRect(i * 140, 0, 48, 256);
  }

  // Bottom neon ribbons
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 224, 2048, 10);
  ctx.fillStyle = '#fb923c';
  ctx.fillRect(0, 238, 2048, 10);

  // 5 lane panels across width
  const laneLabels = ['LANE 01', 'LANE 02', 'LANE 03', 'LANE 04', 'LANE 05'];
  const laneW = 2048 / 5;
  for (let i = 0; i < 5; i++) {
    const cx = (i + 0.5) * laneW;
    if (i > 0) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(i * laneW - 2, 16, 4, 198);
    }

    if (i === 2) {
      // Hero center lane badge
      ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
      ctx.fillRect(i * laneW + 14, 18, laneW - 28, 194);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4;
      ctx.strokeRect(i * laneW + 14, 18, laneW - 28, 194);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('AIRSPORTS', cx, 82);

      ctx.fillStyle = '#fbbf24';
      ctx.font = '900 32px system-ui, sans-serif';
      ctx.fillText('BOWL ARENA', cx, 132);

      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText('★  LANE 03  ★', cx, 180);
    } else {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 48px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(laneLabels[i]!, cx, 98);

      ctx.fillStyle = i % 2 === 0 ? '#7dd3fc' : '#fda4af';
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.fillText('SNACK BOWL CLUB', cx, 164);
    }
  }

  // === BOTTOM HALF (y: 256..512): Overhead Hanging TV Scoreboard Screen ===
  const tvGrad = ctx.createLinearGradient(0, 256, 0, 512);
  tvGrad.addColorStop(0, '#0f172a');
  tvGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = tvGrad;
  ctx.fillRect(0, 256, 2048, 256);

  // Draw two crisp monitor tiles side-by-side in the bottom half
  for (let m = 0; m < 2; m++) {
    const ox = m * 1024;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(ox + 20, 274, 984, 220);

    // Header bar
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(ox + 24, 278, 976, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(m === 0 ? 'AIRSPORTS • LIVE SCORE' : 'SNACK BOWL • LEAGUE NIGHT', ox + 46, 302);

    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'right';
    ctx.fillText('FRAME 06', ox + 976, 302);

    // Simulated frame cells
    const names = m === 0 ? ['PIZZA', 'NIGIRI'] : ['BURGER', 'GYOZA'];
    const scores = m === 0 ? ['148', '162'] : ['134', '175'];
    const rowColors = m === 0 ? ['#fb923c', '#38bdf8'] : ['#34d399', '#f472b6'];
    const cellMarks =
      m === 0
        ? [
            ['X', '9/', 'X', '81', 'X', '7/'],
            ['8/', 'X', 'X', '9/', 'X', 'X'],
          ]
        : [
            ['7/', '81', 'X', '9-', '8/', 'X'],
            ['X', 'X', '9/', 'X', 'X', '9/'],
          ];

    for (let r = 0; r < 2; r++) {
      const ry = 338 + r * 74;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(ox + 34, ry, 956, 62);

      ctx.fillStyle = rowColors[r]!;
      ctx.fillRect(ox + 34, ry, 10, 62);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(names[r]!, ox + 58, ry + 32);

      for (let f = 0; f < 6; f++) {
        const fx = ox + 240 + f * 96;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(fx, ry + 6, 86, 50);
        ctx.fillStyle = cellMarks[r]![f] === 'X' ? '#fbbf24' : '#e2e8f0';
        ctx.font = '800 24px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(cellMarks[r]![f]!, fx + 43, ry + 33);
      }

      ctx.fillStyle = '#fbbf24';
      ctx.font = '900 32px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(scores[r]!, ox + 968, ry + 34);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
