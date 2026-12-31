import {
  type MinigameId,
  type PlayerSummary,
  getCharacterById,
  getMinigameById,
  getThemeColorById,
} from '@airsports/protocol';
import type { JSX } from 'preact';

export interface GameBriefingProps {
  gameId: MinigameId;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  readyMap: Readonly<Record<string, boolean>>;
  readyCount: number;
  totalPlayers: number;
  muted: boolean;
  onStartMatch: () => void;
  onReturnToHub: () => void;
  onToggleMute: () => void;
}

interface BriefingStepSpec {
  badge: string;
  title: string;
  desc: string;
  illustration: () => JSX.Element;
}

interface BriefingGameSpec {
  steps: readonly [BriefingStepSpec, BriefingStepSpec, BriefingStepSpec];
  touchHint: string;
}

// ---------------------------------------------------------------------------
// Bowling
// ---------------------------------------------------------------------------
function BowlingAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="82,12 138,12 178,120 42,120" fill="#fef08a" opacity="0.92" />
      <polygon points="90,12 130,12 162,120 58,120" fill="#f59e0b" opacity="0.32" />
      <line x1="110" y1="12" x2="110" y2="114" stroke="#0ea5e9" stroke-width="3" stroke-dasharray="6 5" />
      {[100, 110, 120].map((cx) => (
        <rect key={cx} x={cx - 2.5} y="16" width="5" height="12" rx="2.5" fill="#ffffff" />
      ))}
      <path d="M40 84 L24 84 L32 76 M24 84 L32 92" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M180 84 L196 84 L188 76 M196 84 L188 92" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <g class="anim-aim-sweep">
        <rect x="92" y="54" width="36" height="58" rx="8" fill="#0f172a" stroke="#38bdf8" stroke-width="3.5" />
        <rect x="97" y="61" width="26" height="40" rx="4" fill="#1e293b" />
        <circle cx="110" cy="79" r="5" fill="#38bdf8" />
        <line x1="110" y1="54" x2="110" y2="30" stroke="#0ea5e9" stroke-width="3" stroke-dasharray="4 3" />
      </g>
    </svg>
  );
}

function BowlingLockSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <line x1="110" y1="8" x2="110" y2="124" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="5 5" opacity="0.45" />
      <rect x="78" y="18" width="64" height="100" rx="14" fill="#0f172a" stroke="#facc15" stroke-width="3.5" />
      <rect x="85" y="28" width="50" height="78" rx="8" fill="#1e293b" />
      <circle cx="110" cy="70" r="21" fill="#f97316" opacity="0.28" class="anim-hold-pulse" />
      <circle cx="110" cy="70" r="13" fill="#fb923c" class="anim-hold-pulse" />
      <circle cx="110" cy="70" r="6" fill="#fef08a" />
      <rect x="82" y="4" width="56" height="22" rx="11" fill="#facc15" stroke="#ffffff" stroke-width="2" />
      <text x="110" y="18.5" text-anchor="middle" font-size="10.5" font-weight="900" fill="#0f172a">LOCKED</text>
    </svg>
  );
}

function BowlingSwingSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="12" y="106" width="196" height="12" rx="6" fill="#d97706" opacity="0.7" />
      <line x1="12" y1="106" x2="208" y2="106" stroke="#fde68a" stroke-width="3" />
      <path d="M36 68 Q68 118 110 72" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 5" opacity="0.7" />
      {[178, 188, 198].map((px) => (
        <g key={px}>
          <rect x={px - 3} y="76" width="6" height="30" rx="3" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" />
          <rect x={px - 3} y="84" width="6" height="3.5" fill="#ef4444" />
        </g>
      ))}
      <circle cx="62" cy="36" r="14" fill="#0f172a" />
      <rect x="52" y="51" width="20" height="34" rx="10" fill="#0f172a" />
      <line x1="58" y1="84" x2="52" y2="106" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
      <line x1="66" y1="84" x2="74" y2="106" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
      <g class="anim-arm-swing">
        <line x1="62" y1="54" x2="62" y2="86" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
        <rect x="54" y="80" width="16" height="22" rx="4" fill="#38bdf8" stroke="#ffffff" stroke-width="2" />
      </g>
      <g class="anim-ball-roll">
        <circle cx="96" cy="96" r="11" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.5" />
        <circle cx="93" cy="92" r="1.7" fill="#0f172a" />
        <circle cx="99" cy="93" r="1.7" fill="#0f172a" />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Chambara
// ---------------------------------------------------------------------------
function ChambaraAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="110" cy="108" rx="76" ry="13" fill="#d97706" stroke="#dc2626" stroke-width="4" />
      <circle cx="74" cy="54" r="13" fill="#0f172a" />
      <rect x="64" y="68" width="20" height="30" rx="8" fill="#0f172a" />
      <circle cx="150" cy="54" r="13" fill="#475569" />
      <rect x="140" y="68" width="20" height="30" rx="8" fill="#475569" />
      <g class="anim-arm-swing">
        <line x1="84" y1="74" x2="132" y2="30" stroke="#e2e8f0" stroke-width="7" stroke-linecap="round" />
        <line x1="82" y1="76" x2="94" y2="66" stroke="#f59e0b" stroke-width="9" stroke-linecap="round" />
      </g>
      <path d="M118 22 Q142 36 140 62" fill="none" stroke="#f8fafc" stroke-width="4" stroke-linecap="round" opacity="0.7" />
    </svg>
  );
}

function ChambaraGuardSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="78" y="22" width="64" height="90" rx="14" fill="#0f172a" stroke="#facc15" stroke-width="3.5" />
      <line x1="48" y1="68" x2="172" y2="54" stroke="#cbd5e1" stroke-width="9" stroke-linecap="round" />
      <line x1="94" y1="64" x2="98" y2="82" stroke="#f59e0b" stroke-width="8" stroke-linecap="round" />
      <circle cx="112" cy="60" r="15" fill="#facc15" opacity="0.45" class="anim-hold-pulse" />
      <text x="110" y="16" text-anchor="middle" font-size="11" font-weight="900" fill="#0f172a">PARRY = 1s STUN!</text>
    </svg>
  );
}

function ChambaraRingOutSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="110" cy="100" rx="92" ry="18" fill="#0284c7" opacity="0.85" />
      <ellipse cx="110" cy="98" rx="68" ry="13" fill="#dc2626" opacity="0.8" />
      <ellipse cx="110" cy="96" rx="46" ry="9" fill="#d97706" class="anim-hold-pulse" />
      <g class="anim-ball-roll">
        <circle cx="118" cy="58" r="11" fill="#e11d48" stroke="#fecdd3" stroke-width="2" />
        <line x1="118" y1="69" x2="118" y2="86" stroke="#0f172a" stroke-width="5" stroke-linecap="round" />
      </g>
      <text x="110" y="24" text-anchor="middle" font-size="13" font-weight="900" fill="#be123c">SHRINKING RING!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Darts
// ---------------------------------------------------------------------------
function DartAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="66" r="50" fill="#1e293b" stroke="#cbd5e1" stroke-width="3" />
      <circle cx="110" cy="66" r="38" fill="#dc2626" />
      <circle cx="110" cy="66" r="26" fill="#f5ebd6" />
      <circle cx="110" cy="66" r="14" fill="#16a34a" />
      <circle cx="110" cy="66" r="6" fill="#dc2626" />
      <g class="anim-aim-sweep">
        <circle cx="110" cy="54" r="12" fill="none" stroke="#38bdf8" stroke-width="3.5" />
        <line x1="110" y1="38" x2="110" y2="70" stroke="#38bdf8" stroke-width="2.5" />
        <line x1="94" y1="54" x2="126" y2="54" stroke="#38bdf8" stroke-width="2.5" />
      </g>
    </svg>
  );
}

function DartSteadySvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="68" r="46" fill="#1e293b" stroke="#facc15" stroke-width="3" />
      <circle cx="110" cy="68" r="30" fill="#f5ebd6" />
      <circle cx="110" cy="68" r="16" fill="#16a34a" />
      <circle cx="110" cy="68" r="7" fill="#dc2626" />
      <circle cx="110" cy="68" r="26" fill="none" stroke="#facc15" stroke-width="3.5" stroke-dasharray="6 4" class="anim-hold-pulse" />
      <rect x="74" y="4" width="72" height="20" rx="10" fill="#facc15" />
      <text x="110" y="18" text-anchor="middle" font-size="10" font-weight="900" fill="#0f172a">HOLD TO LOCK</text>
    </svg>
  );
}

function DartFlickSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="106" width="192" height="10" rx="5" fill="#7c2d12" opacity="0.7" />
      <circle cx="188" cy="56" r="28" fill="#1e293b" stroke="#e2e8f0" stroke-width="2.5" />
      <circle cx="188" cy="56" r="17" fill="#dc2626" />
      <circle cx="188" cy="56" r="7" fill="#facc15" />
      <path d="M74 62 Q128 32 178 56" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 5" />
      <circle cx="54" cy="38" r="13" fill="#0f172a" />
      <rect x="44" y="52" width="20" height="34" rx="10" fill="#0f172a" />
      <line x1="50" y1="84" x2="46" y2="106" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <line x1="58" y1="84" x2="64" y2="106" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <g class="anim-arm-swing">
        <line x1="58" y1="56" x2="58" y2="82" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
        <rect x="52" y="76" width="13" height="19" rx="3" fill="#38bdf8" stroke="#ffffff" stroke-width="1.5" />
      </g>
      <g class="anim-ball-roll">
        <line x1="90" y1="68" x2="114" y2="61" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" />
        <polygon points="116,60 106,56 108,65" fill="#e2e8f0" />
        <polygon points="90,68 82,63 84,72" fill="#ef4444" />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Ping Pong
// ---------------------------------------------------------------------------
function PingPongSetupSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="28" y="34" width="66" height="72" rx="14" fill="#ef4444" opacity="0.9" stroke="#f8fafc" stroke-width="3" />
      <rect x="54" y="102" width="14" height="24" rx="6" fill="#b45309" />
      <text x="61" y="75" text-anchor="middle" font-size="14" font-weight="900" fill="#ffffff">FH</text>
      <rect x="126" y="34" width="66" height="72" rx="14" fill="#0f172a" stroke="#38bdf8" stroke-width="3" />
      <rect x="152" y="102" width="14" height="24" rx="6" fill="#b45309" />
      <text x="159" y="75" text-anchor="middle" font-size="14" font-weight="900" fill="#7dd3fc">BH</text>
      <text x="110" y="20" text-anchor="middle" font-size="11" font-weight="900" fill="#0f172a">LEFT OR RIGHT HAND</text>
    </svg>
  );
}

function PingPongHaloSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="44,32 176,32 204,114 16,114" fill="#0369a1" stroke="#f8fafc" stroke-width="3" />
      <line x1="110" y1="32" x2="110" y2="114" stroke="#ffffff" stroke-width="2" opacity="0.8" />
      <line x1="30" y1="70" x2="190" y2="70" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="4 2" />
      <circle cx="82" cy="54" r="16" fill="none" stroke="#4ade80" stroke-width="4" class="anim-hold-pulse" />
      <circle cx="82" cy="54" r="7" fill="#fb923c" />
      <text x="110" y="20" text-anchor="middle" font-size="11" font-weight="900" fill="#15803d">HIT THE GREEN HALO!</text>
    </svg>
  );
}

function PingPongSmashSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 52 96 Q 112 24 184 54" fill="none" stroke="#fbbf24" stroke-width="3.5" stroke-dasharray="5 4" />
      <g class="anim-arm-swing">
        <rect x="66" y="76" width="9" height="28" rx="4" fill="#b45309" />
        <ellipse cx="70" cy="60" rx="22" ry="20" fill="#ef4444" stroke="#f8fafc" stroke-width="2.5" />
      </g>
      <g class="anim-ball-roll">
        <circle cx="102" cy="50" r="8" fill="#fb923c" stroke="#fef08a" stroke-width="2" />
      </g>
      <text x="164" y="102" text-anchor="middle" font-size="14" font-weight="900" fill="#ea580c">SMASH!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Tennis 2v2
// ---------------------------------------------------------------------------
function TennisPickSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="34" y="10" width="152" height="112" rx="8" fill="#0284c7" stroke="#f8fafc" stroke-width="3" />
      <line x1="34" y1="66" x2="186" y2="66" stroke="#f8fafc" stroke-width="4" />
      <line x1="110" y1="10" x2="110" y2="122" stroke="#f8fafc" stroke-width="2" />
      <rect x="48" y="20" width="54" height="36" rx="6" fill="#94a3b8" opacity="0.7" stroke="#e2e8f0" stroke-width="2" />
      <rect x="118" y="20" width="54" height="36" rx="6" fill="#94a3b8" opacity="0.7" stroke="#e2e8f0" stroke-width="2" />
      <rect x="48" y="76" width="54" height="36" rx="6" fill="#84cc16" opacity="0.85" stroke="#ffffff" stroke-width="2.5" />
      <rect x="118" y="76" width="54" height="36" rx="6" fill="#94a3b8" opacity="0.7" stroke="#e2e8f0" stroke-width="2" />
      <g class="anim-aim-sweep">
        <circle cx="75" cy="94" r="10" fill="#ffffff" stroke="#0f172a" stroke-width="2.5" />
        <text x="75" y="98" text-anchor="middle" font-size="9" font-weight="900" fill="#0f172a">P1</text>
      </g>
    </svg>
  );
}

function TennisSwingSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <line x1="110" y1="14" x2="110" y2="118" stroke="#cbd5e1" stroke-width="3" stroke-dasharray="4 4" />
      <g class="anim-arm-swing">
        <line x1="68" y1="106" x2="68" y2="70" stroke="#78350f" stroke-width="7" stroke-linecap="round" />
        <ellipse cx="68" cy="48" rx="18" ry="24" fill="none" stroke="#84cc16" stroke-width="5" />
        <line x1="54" y1="48" x2="82" y2="48" stroke="#e2e8f0" stroke-width="1.5" />
        <line x1="68" y1="26" x2="68" y2="70" stroke="#e2e8f0" stroke-width="1.5" />
      </g>
      <path d="M126 90 L126 30 L118 40 M126 30 L134 40" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" />
      <text x="158" y="42" font-size="11" font-weight="900" fill="#0369a1">LOB ↑</text>
      <path d="M126 52 L172 92 L160 92 M172 92 L170 80" fill="none" stroke="#ef4444" stroke-width="3.5" stroke-linecap="round" />
      <text x="172" y="114" text-anchor="middle" font-size="11" font-weight="900" fill="#b91c1c">SMASH ↓</text>
    </svg>
  );
}

function TennisRallySvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="48,30 172,30 198,112 22,112" fill="#0284c7" stroke="#f8fafc" stroke-width="3" />
      <line x1="110" y1="30" x2="110" y2="112" stroke="#ffffff" stroke-width="2" />
      <rect x="28" y="64" width="164" height="10" fill="#1e293b" opacity="0.85" />
      <line x1="28" y1="64" x2="192" y2="64" stroke="#f8fafc" stroke-width="3" />
      <path d="M62 96 Q110 18 158 46" fill="none" stroke="#fef08a" stroke-width="3" stroke-dasharray="5 4" />
      <g class="anim-ball-roll">
        <circle cx="72" cy="70" r="9" fill="#bef264" stroke="#3f6212" stroke-width="2" />
      </g>
      <rect x="64" y="4" width="92" height="20" rx="10" fill="#0f172a" />
      <text x="110" y="18" text-anchor="middle" font-size="10" font-weight="900" fill="#bef264">0 • 15 • 30 • 40</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Air Hockey
// ---------------------------------------------------------------------------
function AirHockeyMalletSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="14" width="172" height="104" rx="14" fill="#0f172a" stroke="#22d3ee" stroke-width="4" />
      <line x1="110" y1="18" x2="110" y2="114" stroke="#22d3ee" stroke-width="2.5" stroke-dasharray="6 4" />
      <circle cx="110" cy="66" r="18" fill="none" stroke="#f472b6" stroke-width="2.5" />
      <g class="anim-aim-sweep">
        <circle cx="68" cy="66" r="16" fill="#0284c7" stroke="#bae6fd" stroke-width="3" />
        <circle cx="68" cy="66" r="6" fill="#ffffff" />
      </g>
      <circle cx="156" cy="66" r="16" fill="#e11d48" stroke="#fecdd3" stroke-width="3" />
      <circle cx="156" cy="66" r="6" fill="#ffffff" />
    </svg>
  );
}

function AirHockeyBankSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="14" width="172" height="104" rx="14" fill="#0f172a" stroke="#f472b6" stroke-width="4" />
      <path d="M52 84 L110 22 L180 68" fill="none" stroke="#fde047" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <circle cx="64" cy="70" r="10" fill="#facc15" stroke="#0f172a" stroke-width="3" />
        <circle cx="64" cy="70" r="4" fill="#0f172a" />
      </g>
      <text x="110" y="106" text-anchor="middle" font-size="11" font-weight="900" fill="#7dd3fc">BANK OFF RAILS!</text>
    </svg>
  );
}

function AirHockeyGoalSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="18" width="172" height="96" rx="14" fill="#0f172a" stroke="#22d3ee" stroke-width="4" />
      <rect x="184" y="42" width="16" height="48" rx="4" fill="#facc15" class="anim-hold-pulse" />
      <circle cx="110" cy="66" r="30" fill="#22d3ee" opacity="0.22" class="anim-hold-pulse" />
      <text x="104" y="64" text-anchor="middle" font-size="22" font-weight="900" fill="#facc15">7</text>
      <text x="104" y="84" text-anchor="middle" font-size="11" font-weight="900" fill="#7dd3fc">FIRST TO 7</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Clay Shooting
// ---------------------------------------------------------------------------
function ClayLaunchSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="96" width="192" height="22" rx="6" fill="#15803d" />
      <rect x="26" y="72" width="38" height="28" rx="4" fill="#475569" stroke="#e2e8f0" stroke-width="2" />
      <path d="M58 76 Q116 14 186 42" fill="none" stroke="#fdba74" stroke-width="3" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <ellipse cx="86" cy="54" rx="14" ry="5.5" fill="#f97316" stroke="#fef08a" stroke-width="2" />
      </g>
      <text x="140" y="112" text-anchor="middle" font-size="10" font-weight="900" fill="#fef08a">TRAP HOUSE LAUNCH</text>
    </svg>
  );
}

function ClayAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="12" width="192" height="108" rx="14" fill="#0ea5e9" opacity="0.22" />
      <ellipse cx="110" cy="64" rx="20" ry="8" fill="#f97316" stroke="#fff7ed" stroke-width="2" />
      <g class="anim-aim-sweep">
        <circle cx="110" cy="64" r="24" fill="none" stroke="#0f172a" stroke-width="3.5" />
        <line x1="80" y1="64" x2="140" y2="64" stroke="#ef4444" stroke-width="2.5" />
        <line x1="110" y1="34" x2="110" y2="94" stroke="#ef4444" stroke-width="2.5" />
        <circle cx="110" cy="64" r="3" fill="#ef4444" />
      </g>
      <text x="110" y="114" text-anchor="middle" font-size="11" font-weight="900" fill="#0f172a">ZERO SPREAD AIM</text>
    </svg>
  );
}

function ClayShatterSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <g class="anim-hold-pulse">
        <polygon points="104,48 118,32 126,52" fill="#f97316" />
        <polygon points="90,56 72,44 82,66" fill="#fb923c" />
        <polygon points="130,62 152,58 140,76" fill="#facc15" />
        <polygon points="102,76 92,98 116,88" fill="#ea580c" />
        <circle cx="112" cy="62" r="10" fill="#fef08a" />
      </g>
      <rect x="30" y="96" width="16" height="24" rx="3" fill="#dc2626" />
      <rect x="30" y="112" width="16" height="8" rx="1" fill="#facc15" />
      <rect x="52" y="96" width="16" height="24" rx="3" fill="#dc2626" />
      <rect x="52" y="112" width="16" height="8" rx="1" fill="#facc15" />
      <text x="150" y="114" text-anchor="middle" font-size="11" font-weight="900" fill="#9a3412">2 SHELLS / CLAY</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Archery
// ---------------------------------------------------------------------------
function ArcheryAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="66" r="50" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2" />
      <circle cx="110" cy="66" r="40" fill="#1e293b" />
      <circle cx="110" cy="66" r="30" fill="#0284c7" />
      <circle cx="110" cy="66" r="20" fill="#dc2626" />
      <circle cx="110" cy="66" r="10" fill="#facc15" />
      <g class="anim-aim-sweep">
        <circle cx="110" cy="66" r="14" fill="none" stroke="#fef08a" stroke-width="3" stroke-dasharray="5 3" />
        <line x1="90" y1="66" x2="130" y2="66" stroke="#fef08a" stroke-width="2" />
        <line x1="110" y1="46" x2="110" y2="86" stroke="#fef08a" stroke-width="2" />
      </g>
      <path d="M18 28 Q34 20 50 28 T82 28" fill="none" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}

function ArcheryTensionSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 110 14 Q 148 66 110 118" fill="none" stroke="#0f766e" stroke-width="7" stroke-linecap="round" />
      <line x1="110" y1="14" x2="54" y2="66" stroke="#94a3b8" stroke-width="2.5" />
      <line x1="110" y1="118" x2="54" y2="66" stroke="#94a3b8" stroke-width="2.5" />
      <line x1="54" y1="66" x2="146" y2="66" stroke="#a16207" stroke-width="4" />
      <polygon points="154,66 142,60 142,72" fill="#cbd5e1" />
      <circle cx="54" cy="66" r="14" fill="#f59e0b" opacity="0.4" class="anim-hold-pulse" />
      <text x="176" y="68" text-anchor="middle" font-size="11" font-weight="900" fill="#0f766e">1s DRAW</text>
    </svg>
  );
}

function ArcheryReleaseSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 60 18 Q 92 66 60 114" fill="none" stroke="#0f766e" stroke-width="6" stroke-linecap="round" />
      <line x1="60" y1="18" x2="60" y2="114" stroke="#cbd5e1" stroke-width="2" />
      <g class="anim-ball-roll">
        <line x1="54" y1="66" x2="128" y2="66" stroke="#a16207" stroke-width="4" stroke-linecap="round" />
        <polygon points="134,66 122,60 122,72" fill="#cbd5e1" />
        <polygon points="56,66 46,60 48,72" fill="#ef4444" />
      </g>
      <circle cx="188" cy="66" r="22" fill="#dc2626" />
      <circle cx="188" cy="66" r="11" fill="#facc15" />
      <text x="188" y="70" text-anchor="middle" font-size="10" font-weight="900" fill="#0f172a">10</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Mini-Golf
// ---------------------------------------------------------------------------
function GolfAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="44" y="14" width="132" height="106" rx="14" fill="#16a34a" stroke="#92400e" stroke-width="5" />
      <circle cx="110" cy="30" r="8" fill="#0f172a" />
      <line x1="110" y1="30" x2="110" y2="8" stroke="#f8fafc" stroke-width="2.5" />
      <rect x="110" y="8" width="16" height="11" fill="#ef4444" />
      <g class="anim-aim-sweep">
        <line x1="110" y1="100" x2="110" y2="42" stroke="#fef08a" stroke-width="3.5" stroke-dasharray="6 5" />
        <polygon points="110,36 103,48 117,48" fill="#fef08a" />
      </g>
      <circle cx="110" cy="100" r="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" />
    </svg>
  );
}

function GolfLockSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="88" width="172" height="26" rx="8" fill="#16a34a" stroke="#92400e" stroke-width="3" />
      <rect x="86" y="34" width="12" height="58" rx="4" fill="#64748b" />
      <rect x="80" y="86" width="32" height="12" rx="4" fill="#f97316" />
      <circle cx="128" cy="91" r="10" fill="#ffffff" stroke="#0ea5e9" stroke-width="3" class="anim-hold-pulse" />
      <rect x="64" y="10" width="92" height="20" rx="10" fill="#facc15" />
      <text x="110" y="24" text-anchor="middle" font-size="10" font-weight="900" fill="#0f172a">PUTT LINE LOCKED</text>
    </svg>
  );
}

function GolfPuttSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="12" y="106" width="196" height="12" rx="6" fill="#16a34a" />
      <rect x="166" y="104" width="22" height="10" rx="2" fill="#0f172a" />
      <line x1="177" y1="104" x2="177" y2="52" stroke="#f8fafc" stroke-width="3" />
      <rect x="177" y="52" width="20" height="14" fill="#ef4444" />
      <circle cx="62" cy="38" r="12" fill="#0f172a" />
      <rect x="52" y="51" width="20" height="34" rx="10" fill="#0f172a" />
      <line x1="58" y1="84" x2="54" y2="106" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <line x1="66" y1="84" x2="72" y2="106" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <g class="anim-arm-swing">
        <line x1="62" y1="54" x2="62" y2="96" stroke="#64748b" stroke-width="4" stroke-linecap="round" />
        <rect x="56" y="95" width="14" height="7" rx="2" fill="#f97316" />
      </g>
      <g class="anim-ball-roll">
        <circle cx="96" cy="99" r="7" fill="#ffffff" stroke="#38bdf8" stroke-width="2" />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Boxing
// ---------------------------------------------------------------------------
function BoxingBeatPunchSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <line x1="20" y1="108" x2="200" y2="108" stroke="#ef4444" stroke-width="5" />
      <rect x="34" y="16" width="152" height="14" rx="7" fill="#1e293b" />
      <rect x="34" y="16" width="96" height="14" rx="7" fill="#facc15" class="anim-hold-pulse" />
      <circle cx="76" cy="64" r="18" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <g class="anim-ball-roll">
        <circle cx="116" cy="62" r="16" fill="#f43f5e" stroke="#fef08a" stroke-width="3" />
      </g>
      <text x="166" y="50" text-anchor="middle" font-size="13" font-weight="900" fill="#ef4444">92 BPM</text>
    </svg>
  );
}

function BoxingGuardSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="88" cy="66" r="21" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <circle cx="132" cy="66" r="21" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <circle cx="110" cy="66" r="35" fill="none" stroke="#facc15" stroke-width="4" stroke-dasharray="6 4" class="anim-hold-pulse" />
      <path d="M40 66 L22 66 L32 56 M22 66 L32 76" fill="none" stroke="#0ea5e9" stroke-width="4" stroke-linecap="round" />
      <path d="M180 66 L198 66 L188 56 M198 66 L188 76" fill="none" stroke="#0ea5e9" stroke-width="4" stroke-linecap="round" />
      <text x="110" y="18" text-anchor="middle" font-size="10.5" font-weight="900" fill="#0f172a">SLIP OR GUARD</text>
    </svg>
  );
}

function BoxingRushKoSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="66" r="42" fill="#f97316" opacity="0.24" class="anim-hold-pulse" />
      <polygon points="110,18 124,48 156,42 134,68 154,96 120,88 106,114 96,84 62,92 84,66 64,40 96,48" fill="#facc15" stroke="#dc2626" stroke-width="3" />
      <text x="110" y="72" text-anchor="middle" font-size="18" font-weight="900" fill="#991b1b">RUSH!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Frisbee
// ---------------------------------------------------------------------------
function FrisbeeWindSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="84" width="192" height="36" rx="8" fill="#0284c7" opacity="0.7" />
      <path d="M24 34 Q54 22 84 34 T144 34 T196 34" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" />
      <path d="M36 52 Q66 40 96 52 T156 52" fill="none" stroke="#7dd3fc" stroke-width="3" stroke-linecap="round" />
      <g class="anim-aim-sweep">
        <ellipse cx="110" cy="86" rx="26" ry="9" fill="#facc15" stroke="#ffffff" stroke-width="2.5" />
      </g>
    </svg>
  );
}

function FrisbeeBankSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="74" y="20" width="72" height="94" rx="14" fill="#0f172a" stroke="#22d3ee" stroke-width="3" />
      <g class="anim-aim-sweep">
        <ellipse cx="110" cy="64" rx="26" ry="8" fill="#38bdf8" stroke="#fef08a" stroke-width="2.5" />
      </g>
      <path d="M40 86 Q110 26 180 86" fill="none" stroke="#22d3ee" stroke-width="2.5" stroke-dasharray="5 4" />
      <text x="110" y="14" text-anchor="middle" font-size="10.5" font-weight="900" fill="#0e7490">TILT WRIST TO BANK</text>
    </svg>
  );
}

function FrisbeeGlideSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="164" cy="96" rx="40" ry="15" fill="#fde68a" stroke="#fb923c" stroke-width="4" />
      <ellipse cx="164" cy="96" rx="16" ry="6" fill="#f43f5e" />
      <path d="M 32 62 Q 108 14 164 88" fill="none" stroke="#06b6d4" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <ellipse cx="70" cy="48" rx="18" ry="6" fill="#38bdf8" stroke="#fef08a" stroke-width="2" />
      </g>
      <text x="164" y="72" text-anchor="middle" font-size="11" font-weight="900" fill="#be123c">100 PTS</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Baseball
// ---------------------------------------------------------------------------
function BaseballWatchSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="84,108 136,108 146,120 110,128 74,120" fill="#f8fafc" stroke="#94a3b8" stroke-width="2" />
      <circle cx="110" cy="56" r="28" fill="none" stroke="#f59e0b" stroke-width="4" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <circle cx="72" cy="56" r="10" fill="#ffffff" stroke="#dc2626" stroke-width="2" />
      </g>
      <text x="110" y="18" text-anchor="middle" font-size="10.5" font-weight="900" fill="#b45309">TRACK THE PITCH</text>
    </svg>
  );
}

function BaseballGreenRingSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="90,108 130,108 140,120 110,128 80,120" fill="#f8fafc" stroke="#94a3b8" stroke-width="2" />
      <circle cx="110" cy="64" r="30" fill="#4ade80" opacity="0.22" class="anim-hold-pulse" />
      <circle cx="110" cy="64" r="26" fill="none" stroke="#16a34a" stroke-width="5" class="anim-hold-pulse" />
      <circle cx="110" cy="64" r="11" fill="#ffffff" stroke="#dc2626" stroke-width="2" />
      <text x="110" y="20" text-anchor="middle" font-size="11" font-weight="900" fill="#15803d">GREEN = SWEET SPOT!</text>
    </svg>
  );
}

function BaseballSwingSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 52 96 Q 124 22 198 28" fill="none" stroke="#facc15" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-arm-swing">
        <line x1="48" y1="88" x2="96" y2="52" stroke="#d97706" stroke-width="9" stroke-linecap="round" />
      </g>
      <circle cx="176" cy="30" r="9" fill="#facc15" stroke="#ea580c" stroke-width="2" />
      <text x="160" y="80" text-anchor="middle" font-size="16" font-weight="900" fill="#ea580c">HOME RUN!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Basketball
// ---------------------------------------------------------------------------
function BasketballAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="34" y="12" width="152" height="108" rx="10" fill="#0d9488" stroke="#f8fafc" stroke-width="3" />
      <rect x="86" y="12" width="48" height="42" fill="#f97316" stroke="#f8fafc" stroke-width="2" />
      <path d="M 52 38 Q 110 106 168 38" fill="none" stroke="#f8fafc" stroke-width="2.5" />
      <circle cx="54" cy="40" r="8" fill="#facc15" stroke="#ffffff" stroke-width="2.5" />
      <circle cx="72" cy="74" r="6" fill="#f97316" stroke="#ffffff" stroke-width="1.5" />
      <circle cx="110" cy="88" r="6" fill="#f97316" stroke="#ffffff" stroke-width="1.5" />
      <circle cx="148" cy="74" r="6" fill="#f97316" stroke="#ffffff" stroke-width="1.5" />
      <circle cx="166" cy="40" r="6" fill="#f97316" stroke="#ffffff" stroke-width="1.5" />
      <g class="anim-aim-sweep">
        <polygon points="54,48 48,66 60,66" fill="#fde047" stroke="#0f172a" stroke-width="1.5" />
        <text x="54" y="28" text-anchor="middle" font-size="10" font-weight="900" fill="#fde047">x2</text>
      </g>
    </svg>
  );
}

function BasketballGrabSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="34" y="72" width="58" height="10" rx="4" fill="#334155" />
      <line x1="42" y1="82" x2="42" y2="108" stroke="#1e293b" stroke-width="4" />
      <line x1="84" y1="82" x2="84" y2="108" stroke="#1e293b" stroke-width="4" />
      <circle cx="42" cy="110" r="5" fill="#0f172a" />
      <circle cx="84" cy="110" r="5" fill="#0f172a" />
      <circle cx="48" cy="64" r="9" fill="#f97316" stroke="#7c2d12" stroke-width="1.5" />
      <circle cx="66" cy="64" r="9" fill="#f97316" stroke="#7c2d12" stroke-width="1.5" />
      <g class="anim-arm-swing">
        <circle cx="84" cy="48" r="10" fill="#facc15" stroke="#a16207" stroke-width="2" />
      </g>
      <rect x="134" y="28" width="44" height="76" rx="10" fill="#0f172a" stroke="#f59e0b" stroke-width="3" />
      <circle cx="156" cy="66" r="14" fill="#f59e0b" opacity="0.3" class="anim-hold-pulse" />
      <circle cx="156" cy="66" r="8" fill="#fbbf24" />
      <text x="156" y="120" text-anchor="middle" font-size="10" font-weight="900" fill="#92400e">HOLD</text>
    </svg>
  );
}

function BasketballShootSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="72" cy="40" r="12" fill="#0f172a" />
      <rect x="62" y="54" width="20" height="34" rx="10" fill="#0f172a" />
      <line x1="68" y1="88" x2="64" y2="112" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <line x1="76" y1="88" x2="80" y2="112" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
      <g class="anim-arm-swing">
        <line x1="72" y1="58" x2="98" y2="26" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
        <circle cx="104" cy="20" r="9" fill="#facc15" stroke="#a16207" stroke-width="2" />
      </g>
      <text x="164" y="68" text-anchor="middle" font-size="18" font-weight="900" fill="#ea580c">+2</text>
      <text x="164" y="86" text-anchor="middle" font-size="10" font-weight="800" fill="#64748b">MONEY</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Curling
// ---------------------------------------------------------------------------
function CurlingHouseSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="66" r="48" fill="#0284c7" />
      <circle cx="110" cy="66" r="35" fill="#f8fafc" />
      <circle cx="110" cy="66" r="22" fill="#dc2626" />
      <circle cx="110" cy="66" r="9" fill="#ffffff" />
      <g class="anim-ball-roll">
        <circle cx="72" cy="94" r="11" fill="#475569" stroke="#facc15" stroke-width="3" />
      </g>
    </svg>
  );
}

function CurlingSlideSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="92" width="192" height="18" rx="8" fill="#bae6fd" />
      <path d="M40 84 Q112 72 178 86" fill="none" stroke="#0284c7" stroke-width="3" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <ellipse cx="64" cy="84" rx="16" ry="8" fill="#475569" stroke="#0f172a" stroke-width="2" />
        <rect x="57" y="72" width="14" height="6" rx="3" fill="#ef4444" />
      </g>
      <text x="110" y="34" text-anchor="middle" font-size="11.5" font-weight="900" fill="#0369a1">PUSH &amp; RELEASE STONE</text>
    </svg>
  );
}

function CurlingSweepSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="96" width="192" height="16" rx="8" fill="#bae6fd" />
      <g class="anim-aim-sweep">
        <line x1="110" y1="22" x2="110" y2="90" stroke="#1e293b" stroke-width="6" stroke-linecap="round" />
        <rect x="88" y="88" width="44" height="12" rx="4" fill="#ef4444" />
      </g>
      <text x="110" y="18" text-anchor="middle" font-size="11" font-weight="900" fill="#0284c7">SWEEP TO GLIDE FURTHER!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Shuffleboard
// ---------------------------------------------------------------------------
function ShuffleDeckSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="72,14 148,14 176,120 44,120" fill="#fef3c7" stroke="#6b21a8" stroke-width="4" />
      <rect x="74" y="16" width="72" height="12" fill="#facc15" />
      <rect x="70" y="28" width="80" height="16" fill="#f43f5e" />
      <rect x="65" y="44" width="90" height="16" fill="#c084fc" />
      <rect x="60" y="60" width="100" height="16" fill="#38bdf8" />
      <text x="110" y="25" text-anchor="middle" font-size="9" font-weight="900" fill="#0f172a">15 HANGER</text>
      <text x="110" y="39" text-anchor="middle" font-size="9" font-weight="900" fill="#ffffff">10</text>
      <g class="anim-aim-sweep">
        <circle cx="110" cy="100" r="10" fill="#a855f7" stroke="#ffffff" stroke-width="2.5" />
      </g>
    </svg>
  );
}

function ShuffleWeightSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="34" y="48" width="152" height="22" rx="11" fill="#1e293b" />
      <rect x="34" y="48" width="38" height="22" rx="11" fill="#38bdf8" />
      <rect x="72" y="48" width="44" height="22" fill="#c084fc" />
      <rect x="116" y="48" width="42" height="22" fill="#f43f5e" />
      <rect x="158" y="48" width="28" height="22" rx="11" fill="#facc15" />
      <g class="anim-aim-sweep">
        <polygon points="140,42 132,26 148,26" fill="#0f172a" />
      </g>
      <text x="110" y="96" text-anchor="middle" font-size="11.5" font-weight="900" fill="#7e22ce">LOCK LINE &amp; WEIGHT</text>
    </svg>
  );
}

function ShuffleSlideSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="92" width="192" height="18" rx="6" fill="#fef3c7" stroke="#6b21a8" stroke-width="3" />
      <rect x="148" y="94" width="38" height="14" fill="#f43f5e" />
      <rect x="186" y="94" width="18" height="14" fill="#facc15" />
      <g class="anim-ball-roll">
        <ellipse cx="76" cy="88" rx="14" ry="7" fill="#a855f7" stroke="#ffffff" stroke-width="2" />
      </g>
      <text x="110" y="36" text-anchor="middle" font-size="14" font-weight="900" fill="#7e22ce">GLIDE &amp; KNOCK OFF!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Cornhole
// ---------------------------------------------------------------------------
function CornholeAimSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="74,16 146,16 164,116 56,116" fill="#d97706" stroke="#78350f" stroke-width="4" />
      <ellipse cx="110" cy="40" rx="16" ry="12" fill="#0f172a" stroke="#fef3c7" stroke-width="2.5" />
      <g class="anim-aim-sweep">
        <circle cx="110" cy="40" r="22" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 4" />
        <line x1="84" y1="40" x2="136" y2="40" stroke="#38bdf8" stroke-width="2" />
        <line x1="110" y1="14" x2="110" y2="66" stroke="#38bdf8" stroke-width="2" />
      </g>
    </svg>
  );
}

function CornholeTossSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="146,104 202,80 202,114 146,114" fill="#d97706" stroke="#78350f" stroke-width="3" />
      <path d="M52 88 Q112 10 182 78" fill="none" stroke="#facc15" stroke-width="3" stroke-dasharray="6 4" />
      <circle cx="48" cy="44" r="12" fill="#0f172a" />
      <rect x="38" y="56" width="20" height="34" rx="10" fill="#0f172a" />
      <g class="anim-arm-swing">
        <line x1="50" y1="62" x2="72" y2="90" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
        <rect x="64" y="84" width="16" height="12" rx="4" fill="#ef4444" stroke="#fef08a" stroke-width="2" />
      </g>
    </svg>
  );
}

function CornholeScoreSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="40,104 196,62 196,112 40,112" fill="#b45309" stroke="#78350f" stroke-width="3" />
      <ellipse cx="152" cy="74" rx="18" ry="6" fill="#0f172a" />
      <rect x="78" y="84" width="24" height="14" rx="5" fill="#38bdf8" stroke="#ffffff" stroke-width="2" />
      <text x="90" y="76" text-anchor="middle" font-size="13" font-weight="900" fill="#0369a1">+1</text>
      <g class="anim-ball-roll">
        <rect x="116" y="42" width="24" height="14" rx="5" fill="#ef4444" stroke="#fef08a" stroke-width="2" />
      </g>
      <text x="152" y="44" text-anchor="middle" font-size="18" font-weight="900" fill="#15803d">+3</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Sky Dogfight
// ---------------------------------------------------------------------------
function DogfightFlySvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="86" width="192" height="32" rx="8" fill="#0284c7" opacity="0.7" />
      <ellipse cx="110" cy="96" rx="68" ry="18" fill="#22c55e" />
      <polygon points="104,76 116,76 110,60" fill="#15803d" />
      <g class="anim-aim-sweep">
        <polygon points="110,24 148,52 110,46 72,52" fill="#ef4444" stroke="#f8fafc" stroke-width="2.5" />
        <rect x="103" y="28" width="14" height="36" rx="6" fill="#dc2626" stroke="#ffffff" stroke-width="2" />
        <rect x="82" y="38" width="56" height="8" rx="4" fill="#facc15" />
      </g>
    </svg>
  );
}

function DogfightFireSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="66" r="42" fill="none" stroke="#334155" stroke-width="10" />
      <circle cx="110" cy="66" r="42" fill="none" stroke="#f59e0b" stroke-width="10" stroke-dasharray="190 90" stroke-linecap="round" class="anim-hold-pulse" />
      <circle cx="110" cy="66" r="24" fill="#ef4444" />
      <text x="110" y="70" text-anchor="middle" font-size="11" font-weight="900" fill="#ffffff">FIRE</text>
      <text x="110" y="124" text-anchor="middle" font-size="10" font-weight="900" fill="#b45309">HOLD • WATCH RELOAD</text>
    </svg>
  );
}

function DogfightBalloonSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="30" y="54" width="56" height="18" rx="8" fill="#0284c7" stroke="#f8fafc" stroke-width="2" />
      <line x1="86" y1="63" x2="112" y2="63" stroke="#94a3b8" stroke-width="2" />
      <circle cx="122" cy="63" r="10" fill="#f43f5e" stroke="#ffffff" stroke-width="2" />
      <circle cx="144" cy="54" r="10" fill="#facc15" stroke="#ffffff" stroke-width="2" />
      <circle cx="144" cy="74" r="10" fill="#22c55e" stroke="#ffffff" stroke-width="2" />
      <circle cx="58" cy="63" r="34" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 4" class="anim-hold-pulse" />
      <text x="180" y="68" text-anchor="middle" font-size="15" font-weight="900" fill="#dc2626">POP!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Chef Flip
// ---------------------------------------------------------------------------
function ChefPanFlatSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="90" cy="96" rx="34" ry="8" fill="#f97316" opacity="0.55" class="anim-hold-pulse" />
      <g class="anim-aim-sweep">
        <rect x="40" y="72" width="96" height="16" rx="6" fill="#1e293b" />
        <rect x="132" y="76" width="58" height="9" rx="4" fill="#92400e" />
        <ellipse cx="88" cy="66" rx="28" ry="9" fill="#facc15" stroke="#b45309" stroke-width="2" />
      </g>
      <text x="110" y="26" text-anchor="middle" font-size="11.5" font-weight="900" fill="#b45309">HOLD FLAT LIKE A PAN</text>
    </svg>
  );
}

function ChefFlickSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <g class="anim-arm-swing">
        <rect x="46" y="88" width="84" height="14" rx="6" fill="#1e293b" />
        <rect x="128" y="92" width="50" height="8" rx="4" fill="#92400e" />
      </g>
      <path d="M88 80 L88 26 L80 38 M88 26 L96 38" fill="none" stroke="#f97316" stroke-width="4" stroke-linecap="round" />
      <g class="anim-ball-roll">
        <ellipse cx="88" cy="52" rx="24" ry="8" fill="#fbbf24" stroke="#b45309" stroke-width="2" />
      </g>
      <text x="158" y="42" text-anchor="middle" font-size="14" font-weight="900" fill="#ea580c">1x 2x 3x!</text>
    </svg>
  );
}

function ChefCatchSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="70" r="36" fill="#f8fafc" stroke="#f59e0b" stroke-width="4" />
      <circle cx="110" cy="70" r="22" fill="#fef08a" stroke="#d97706" stroke-width="2" />
      <circle cx="110" cy="70" r="44" fill="none" stroke="#10b981" stroke-width="3.5" stroke-dasharray="6 4" class="anim-hold-pulse" />
      <text x="110" y="18" text-anchor="middle" font-size="12" font-weight="900" fill="#047857">CATCH &amp; SERVE!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// River Rafting
// ---------------------------------------------------------------------------
function RaftingPaddleSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="12" width="172" height="108" rx="14" fill="#0d9488" opacity="0.88" />
      <path d="M110 24 Q134 66 110 108 Q86 66 110 24 Z" fill="#f97316" stroke="#fef08a" stroke-width="3" />
      <g class="anim-aim-sweep">
        <line x1="48" y1="66" x2="172" y2="66" stroke="#0f172a" stroke-width="6" stroke-linecap="round" />
        <ellipse cx="46" cy="66" rx="14" ry="8" fill="#facc15" />
        <ellipse cx="174" cy="66" rx="14" ry="8" fill="#facc15" />
      </g>
      <circle cx="110" cy="66" r="11" fill="#f8fafc" stroke="#0f172a" stroke-width="2" />
      <text x="50" y="34" text-anchor="middle" font-size="11" font-weight="900" fill="#fef08a">L</text>
      <text x="170" y="34" text-anchor="middle" font-size="11" font-weight="900" fill="#fef08a">R</text>
    </svg>
  );
}

function RaftingDodgeSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="12" width="172" height="108" rx="14" fill="#0284c7" opacity="0.85" />
      <circle cx="70" cy="52" r="18" fill="#475569" stroke="#cbd5e1" stroke-width="3" />
      <circle cx="154" cy="82" r="18" fill="none" stroke="#e0f2fe" stroke-width="4" stroke-dasharray="10 6" class="anim-hold-pulse" />
      <circle cx="154" cy="82" r="8" fill="none" stroke="#bae6fd" stroke-width="3" />
      <path d="M110 112 Q108 66 122 24" fill="none" stroke="#fef08a" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <ellipse cx="108" cy="96" rx="9" ry="18" fill="#f97316" stroke="#ffffff" stroke-width="2" />
      </g>
    </svg>
  );
}

function RaftingGateSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="12" width="172" height="108" rx="14" fill="#0891b2" opacity="0.85" />
      <rect x="64" y="24" width="12" height="72" rx="6" fill="#facc15" stroke="#ffffff" stroke-width="2" />
      <rect x="144" y="24" width="12" height="72" rx="6" fill="#4ade80" stroke="#ffffff" stroke-width="2" />
      <line x1="70" y1="36" x2="150" y2="36" stroke="#fef08a" stroke-width="4" stroke-dasharray="6 4" />
      <g class="anim-hold-pulse">
        <polygon points="110,44 128,84 110,74 92,84" fill="#fef08a" />
      </g>
      <text x="110" y="108" text-anchor="middle" font-size="11" font-weight="900" fill="#fef08a">GATE BOOST!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Bumper Sumo
// ---------------------------------------------------------------------------
function SumoTiltSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <g class="anim-aim-sweep">
        <ellipse cx="110" cy="84" rx="80" ry="18" fill="#f97316" stroke="#fef08a" stroke-width="4" />
        <ellipse cx="110" cy="84" rx="48" ry="10" fill="#fb923c" />
        <circle cx="110" cy="52" r="18" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      </g>
      <text x="110" y="20" text-anchor="middle" font-size="11" font-weight="900" fill="#c2410c">TILT TO STAY CENTER</text>
    </svg>
  );
}

function SumoShoveSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="110" cy="96" rx="82" ry="16" fill="#ea580c" stroke="#fef08a" stroke-width="3" />
      <circle cx="72" cy="68" r="19" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <g class="anim-ball-roll">
        <circle cx="112" cy="68" r="19" fill="#f43f5e" stroke="#facc15" stroke-width="3" />
      </g>
      <circle cx="164" cy="40" r="11" fill="#facc15" stroke="#ffffff" stroke-width="2" class="anim-hold-pulse" />
      <text x="164" y="22" text-anchor="middle" font-size="9.5" font-weight="900" fill="#b45309">ORB</text>
    </svg>
  );
}

function SumoRingOutSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="110" cy="92" rx="88" ry="18" fill="#0284c7" opacity="0.7" />
      <ellipse cx="100" cy="86" rx="56" ry="12" fill="#f97316" stroke="#dc2626" stroke-width="4" class="anim-hold-pulse" />
      <g class="anim-ball-roll">
        <circle cx="148" cy="52" r="14" fill="#e11d48" stroke="#ffffff" stroke-width="2.5" />
      </g>
      <text x="110" y="22" text-anchor="middle" font-size="13" font-weight="900" fill="#b91c1c">RING OUT!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Jet Ski
// ---------------------------------------------------------------------------
function JetSkiBuoysSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="12" width="172" height="108" rx="14" fill="#0284c7" opacity="0.88" />
      <circle cx="56" cy="52" r="10" fill="#ef4444" stroke="#ffffff" stroke-width="2.5" />
      <circle cx="164" cy="52" r="10" fill="#22c55e" stroke="#ffffff" stroke-width="2.5" />
      <g class="anim-aim-sweep">
        <polygon points="110,48 130,96 110,86 90,96" fill="#facc15" stroke="#0f172a" stroke-width="2.5" />
        <line x1="86" y1="68" x2="134" y2="68" stroke="#0f172a" stroke-width="5" stroke-linecap="round" />
      </g>
    </svg>
  );
}

function JetSkiJumpSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="14" y="92" width="192" height="26" rx="6" fill="#0369a1" />
      <polygon points="48,96 112,68 112,96" fill="#facc15" stroke="#b45309" stroke-width="2" />
      <path d="M56 88 Q128 12 184 82" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-dasharray="5 4" />
      <g class="anim-arm-swing">
        <polygon points="112,42 142,36 130,54" fill="#38bdf8" stroke="#ffffff" stroke-width="2" />
      </g>
      <text x="158" y="26" text-anchor="middle" font-size="11" font-weight="900" fill="#0369a1">TRICK!</text>
    </svg>
  );
}

function JetSkiTurboSvg() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="24" y="12" width="172" height="108" rx="14" fill="#0284c7" opacity="0.88" />
      <rect x="34" y="48" width="152" height="10" rx="5" fill="#facc15" />
      <rect x="38" y="58" width="10" height="46" rx="3" fill="#ffffff" />
      <rect x="172" y="58" width="10" height="46" rx="3" fill="#ffffff" />
      <g class="anim-ball-roll">
        <polygon points="74,82 110,72 100,92" fill="#38bdf8" stroke="#fef08a" stroke-width="2.5" />
        <line x1="42" y1="84" x2="72" y2="82" stroke="#fef08a" stroke-width="5" stroke-linecap="round" />
      </g>
      <text x="110" y="34" text-anchor="middle" font-size="11.5" font-weight="900" fill="#fef08a">TURBO FINISH!</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Exhaustive per-sport briefing map (compile-time guarantee: all 21 sports!)
// ---------------------------------------------------------------------------
const BRIEFING_SPECS: Record<MinigameId, BriefingGameSpec> = {
  bowling: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Point & Adjust Lane', desc: 'Point your phone at the pins to aim left/right. Use ◀ Left / Right ▶ to slide on the lane.', illustration: BowlingAimSvg },
      { badge: 'Step 2 • Lock', title: 'Press & Hold Thumb', desc: 'Hold your thumb on the big pad before throwing. Your aim locks automatically so every throw stays dead-on!', illustration: BowlingLockSvg },
      { badge: 'Step 3 • Swing', title: 'Swing & Release', desc: 'Swing your arm back, then forward toward the TV and lift your thumb to release! Twist wrist slightly for hook spin.', illustration: BowlingSwingSvg },
    ],
    touchHint: '👆 Touch Mode: Swipe UP fast for power • Curve left/right for spin',
  },
  chambara: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Swing to Slash!', desc: 'Point your phone tip to steer your 3D katana! Swing freely along any angle (including diagonals!) to knock your rival back.', illustration: ChambaraAimSvg },
      { badge: 'Step 2 • Lock', title: 'Hold to Guard & Parry', desc: "Press & hold the pad to GUARD along your phone's angle. Parry a strike to leave your rival off-balance for 1 second!", illustration: ChambaraGuardSvg },
      { badge: 'Step 3 • Ring Out', title: 'Splash for Victory!', desc: 'Watch out — the concentric arena rings shrink over time! Local 2P uses split-screen; 3–4P runs a Best-of-3 elimination tournament!', illustration: ChambaraRingOutSvg },
    ],
    touchHint: '👆 Touch Mode: Swipe any angle (incl. diagonal) to Slash • Hold Guard to Parry!',
  },
  darts: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Aim the Crosshair', desc: 'Point your phone directly at the dartboard (or drag on Touch Pad) to place your reticle on Bullseye or Triple 20!', illustration: DartAimSvg },
      { badge: 'Step 2 • Lock', title: 'Press & Hold Thumb', desc: 'Hold your thumb on the big pad before throwing to lock your line steady against the dartboard wobble!', illustration: DartSteadySvg },
      { badge: 'Step 3 • Flick', title: 'Wrist Flick & Release', desc: 'Give a crisp forward flick toward the board and lift your thumb! 3 darts per turn across 5 high-score rounds.', illustration: DartFlickSvg },
    ],
    touchHint: '👆 Touch Mode: Drag crosshair • Tap or Swipe UP to throw',
  },
  pingpong: {
    steps: [
      { badge: 'Step 1 • Setup', title: 'Forehand & Backhand', desc: 'Pick Right/Left handedness on your phone! Move your paddle freely across the table — it flips color on backhand.', illustration: PingPongSetupSvg },
      { badge: 'Step 2 • Timing', title: 'Watch the Green Halo!', desc: "Wait for the orange ball to bounce on your side and light up with a GREEN HALO — that's your sweet spot to strike!", illustration: PingPongHaloSvg },
      { badge: 'Step 3 • Rally', title: 'Spin Shots & Smashes!', desc: 'First to 11! HOLD + SWING on the green halo for Spin & Smashes (watch out for long or net shots!). 2P uses split-screen; 3–4P = Tournament!', illustration: PingPongSmashSvg },
    ],
    touchHint: '👆 Touch Mode: Tap or Swipe Left/Right to place forehand & smash winners!',
  },
  tennis: {
    steps: [
      { badge: 'Step 1 • Pick', title: 'Pick Team & Position!', desc: 'From the overhead court view, point your gloved hand at one of the 4 grey boxes to pick your team & side (AI Bots fill empty slots)!', illustration: TennisPickSvg },
      { badge: 'Step 2 • Shot', title: 'Drive, Lob & Smash!', desc: 'Swipe Left/Right for crisp volleys, UP for high Lobs over net players, or DOWN for blistering Smashes!', illustration: TennisSwingSvg },
      { badge: 'Step 3 • Rally', title: '2v2 Doubles • First to 2!', desc: 'Classic 0-15-30-40-DEUCE-AD-GAME scoring on a shared full-court camera! Max 4 human players.', illustration: TennisRallySvg },
    ],
    touchHint: '👆 Touch Mode: Point & tap a grey box • Swipe L/R = Shot, UP = Lob, DOWN = Smash!',
  },
  airhockey: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Steer Your Mallet!', desc: 'Slide your phone or drag your finger across the pad to steer your glowing mallet smoothly across your half of the neon table!', illustration: AirHockeyMalletSvg },
      { badge: 'Step 2 • Bank', title: 'Fast Bank Shots!', desc: 'Angle deflections off the neon side rails to surprise your opponent and defend your crease!', illustration: AirHockeyBankSvg },
      { badge: 'Step 3 • Score', title: 'First to 7 Wins!', desc: 'Track live scores on the 3D side rail arcade board! First to 7 goals wins (3–4P runs an elimination tournament!).', illustration: AirHockeyGoalSvg },
    ],
    touchHint: '👆 Touch Mode: Drag directly across the neon pad to block & strike the puck!',
  },
  clayshooting: {
    steps: [
      { badge: 'Step 1 • Track', title: 'Watch the Trap Houses!', desc: 'Orange and gold clays launch in high arcs from 3 animated trap houses across the sunny range!', illustration: ClayLaunchSvg },
      { badge: 'Step 2 • Aim', title: 'Pinpoint Zero Spread!', desc: 'Track each clay with a smooth, steady reticle — zero artificial tremor and crisp pinpoint accuracy!', illustration: ClayAimSvg },
      { badge: 'Step 3 • Fire', title: '2 Shells • Shatter Clays!', desc: 'Tap to fire up to 2 shotgun shells per clay! Shatter gold bonus clays cleanly for high-score combos.', illustration: ClayShatterSvg },
    ],
    touchHint: '👆 Touch Mode: Drag reticle smoothly onto the clay • Tap to fire!',
  },
  archery: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Check Wind & Aim', desc: 'Point your phone at the Olympic rings and check the diagonal wind gusts & fluttering orchard flags to lead your shot!', illustration: ArcheryAimSvg },
      { badge: 'Step 2 • Draw', title: 'Hold to Draw Bow', desc: 'Press & hold to pull back the bowstring to full power (~1s). You can still fine-tune aim while drawing!', illustration: ArcheryTensionSvg },
      { badge: 'Step 3 • Loose', title: 'Release for Gold 10!', desc: 'Lift your thumb near full draw to loose your arrow across 4 rounds from 12m to 24m!', illustration: ArcheryReleaseSvg },
    ],
    touchHint: '👆 Touch Mode: Drag to aim • Hold pad to draw & lift to loose',
  },
  golf: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Line Up Your Putt', desc: 'Point your phone or tap ◀ Aim / Aim ▶ to line up the dotted trajectory — bank shots off wooden rails work great!', illustration: GolfAimSvg },
      { badge: 'Step 2 • Lock', title: 'Press & Hold Thumb', desc: 'Hold your thumb on the big pad before putting. Your aim locks automatically so every putt stays dead-on!', illustration: GolfLockSvg },
      { badge: 'Step 3 • Putt', title: 'Gentle Pendulum Putt', desc: 'Pendulum swing gently for soft taps or faster for long drives across 5 tropical island holes. Lowest strokes wins!', illustration: GolfPuttSvg },
    ],
    touchHint: '👆 Touch Mode: Swipe UP for putt power • ◀/▶ to aim',
  },
  boxing: {
    steps: [
      { badge: 'Step 1 • Beat', title: 'Jab, Hook & Uppercut!', desc: 'Punch on the live 92 BPM beat to charge your Groove bar! Forward = Jab, Sideways = Hook, Up = Uppercut.', illustration: BoxingBeatPunchSvg },
      { badge: 'Step 2 • Defend', title: 'Guard & Weave!', desc: 'Tilt your phone left/right to slip incoming telegraphed punches for a Counter Window + huge Groove, or hold Guard to block!', illustration: BoxingGuardSvg },
      { badge: 'Step 3 • KO!', title: 'Fill Groove → RUSH TIME!', desc: 'Hit 100% Groove for 4s of RUSH TIME: glowing gloves smash straight through Guard! Knocked down? Punch on the beat (3x) to get up!', illustration: BoxingRushKoSvg },
    ],
    touchHint: '👆 Touch Mode: Tap/Swipe pad to punch on-beat • Slip button to dodge • Hold Guard to block!',
  },
  frisbee: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Read the Sea Breeze', desc: 'Aim toward the floating tropical target sandbar and watch the beachside breeze direction before throwing!', illustration: FrisbeeWindSvg },
      { badge: 'Step 2 • Bank', title: 'Tilt Wrist to Curve', desc: 'Tilt your wrist slightly left or right to bank your frisbee smoothly against the sea breeze!', illustration: FrisbeeBankSvg },
      { badge: 'Step 3 • Glide', title: 'Backhand Flick to Bullseye!', desc: 'Flick your wrist smoothly like a real backhand frisbee throw and release to land inside the 100pt Red Bullseye!', illustration: FrisbeeGlideSvg },
    ],
    touchHint: '👆 Touch Mode: Drag left/right to aim & set distance, lift to glide!',
  },
  baseball: {
    steps: [
      { badge: 'Step 1 • Watch', title: 'Watch the Pitch!', desc: 'Keep your eyes on the pitcher! Track fastballs, curveballs, and changeups flying toward home plate!', illustration: BaseballWatchSvg },
      { badge: 'Step 2 • Timing', title: 'Green Ring = Timing!', desc: 'Hold your phone like a bat! The instant the strike-zone ring turns BRIGHT GREEN, unleash your swing!', illustration: BaseballGreenRingSvg },
      { badge: 'Step 3 • Smash', title: 'Crush Outta the Park!', desc: 'Swing across your body for towering 120m+ Home Runs! Pitch #5 is a Golden Fireball worth DOUBLE points!', illustration: BaseballSwingSvg },
    ],
    touchHint: '👆 Touch Mode: Tap or Swipe the Bat Pad right when the pitch crosses home plate!',
  },
  basketball: {
    steps: [
      { badge: 'Step 1 • Money Rack', title: 'Place Your Money Rack', desc: 'From the top-down court view, point your gloved hand at any of the 5 rolling carts to turn all 3 balls into Golden Money Balls (+2 each)!', illustration: BasketballAimSvg },
      { badge: 'Step 2 • Grab', title: 'Hold to Grab Ball', desc: 'Press & hold the pad to pick up a ball from the cart beside you. No locked arc — your motion steers the shot!', illustration: BasketballGrabSvg },
      { badge: 'Step 3 • Shoot', title: 'Jump-Shot & Money Ball', desc: 'Swing upward smoothly toward the hoop and release! Your live swing drives both direction and power. Golden Money Balls count +2!', illustration: BasketballShootSvg },
    ],
    touchHint: '👆 Touch Mode: Point & tap a cart • Hold & swipe UP toward hoop to shoot (Golden = +2!)',
  },
  curling: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Aim & Add Curl', desc: 'Line up the glowing curve toward the center Button! Twist your wrist slightly to add curling break around guards!', illustration: CurlingHouseSvg },
      { badge: 'Step 2 • Slide', title: 'Slide the Stone', desc: 'Push forward smoothly to glide the granite stone down the icy sheet toward the painted rings!', illustration: CurlingSlideSvg },
      { badge: 'Step 3 • Sweep!', title: 'Shake / Tap to Sweep!', desc: 'Furiously shake your phone (or tap SWEEP!) to melt the ice and glide dead onto the center Button!', illustration: CurlingSweepSvg },
    ],
    touchHint: '👆 Touch Mode: Pull & lift to slide stone • Rapidly tap SWEEP! while sliding!',
  },
  shuffleboard: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Glide to the 10-Zone!', desc: 'Slide your weighted puck down the maple cruise deck into the 7, 8, 10, or 15pt Gold Hanger lip!', illustration: ShuffleDeckSvg },
      { badge: 'Step 2 • Weight', title: 'Lock Line & Weight', desc: 'Hold your thumb on the slide pad to lock your line down the waxed maple cruise deck before pushing forward!', illustration: ShuffleWeightSvg },
      { badge: 'Step 3 • Slide', title: 'Score 10 or 15pt Hanger!', desc: 'Stop right on the far gold lip for a 15pt Hanger, or bump rival pucks cleanly off the edge!', illustration: ShuffleSlideSvg },
    ],
    touchHint: '👆 Touch Mode: Drag left/right to aim & set slide weight, lift to glide!',
  },
  cornhole: {
    steps: [
      { badge: 'Step 1 • Aim', title: 'Aim at the Board!', desc: 'Steady your crosshair on the sloped wooden cornhole board — account for slight aim wobble & spread!', illustration: CornholeAimSvg },
      { badge: 'Step 2 • Toss', title: 'Hold & Underhand Toss', desc: 'Hold your thumb on the pad, swing underhand smoothly toward the hole and release!', illustration: CornholeTossSvg },
      { badge: 'Step 3 • Score', title: 'Sink for +3 or Slide +1!', desc: 'Sink a bag straight in for +3 or slide onto the deck for +1 — knock piled bags right into the hole!', illustration: CornholeScoreSvg },
    ],
    touchHint: '👆 Touch Mode: Hold & swipe UP for tossing power and loft!',
  },
  dogfight: {
    steps: [
      { badge: 'Step 1 • Fly', title: 'Tilt to Bank & Dive!', desc: 'Tilt your phone to steer your biplane smoothly around the rich tropical island & lighthouse!', illustration: DogfightFlySvg },
      { badge: 'Step 2 • Fire', title: 'Hold Fire • Watch Reload', desc: 'Press & hold to fire manually (never auto-fire!). Release briefly when the reload ring empties!', illustration: DogfightFireSvg },
      { badge: 'Step 3 • Pop', title: 'Pop All 3 Balloons!', desc: 'Shoot rival tail balloons to pop them — popping gives a brief protective shield bubble!', illustration: DogfightBalloonSvg },
    ],
    touchHint: '👆 Touch Mode: Drag to steer & bank • Hold pad to fire!',
  },
  chefflip: {
    steps: [
      { badge: 'Step 1 • Hold', title: 'Hold Like a Pan!', desc: 'Hold your phone flat like a sizzling frying pan and tilt gently to balance the dish inside!', illustration: ChefPanFlatSvg },
      { badge: 'Step 2 • Flip', title: 'Flick Up to Spin!', desc: 'Drive real upward pan motion to flip your dish for 1x, 2x, or 3x air spins — control force & direction!', illustration: ChefFlickSvg },
      { badge: 'Step 3 • Catch', title: 'Keep Pan Level to Catch!', desc: 'Catch cleanly with a flat pan to stack combos and serve as many hot plates as possible in 60s!', illustration: ChefCatchSvg },
    ],
    touchHint: '👆 Touch Mode: Swipe UP to flip with power • Drag gently to level & catch!',
  },
  rafting: {
    steps: [
      { badge: 'Step 1 • Paddle', title: 'Paddle Left & Right!', desc: 'Dip & row your phone on the left and right sides to sprint downstream! Alternate L-R-L strokes for a rhythm speed bonus.', illustration: RaftingPaddleSvg },
      { badge: 'Step 2 • Dodge', title: 'Dodge Rocks & Eddies!', desc: 'Paddle on one side to steer away from canyon boulders & swirling vortices — if bumped, you glide cleanly past!', illustration: RaftingDodgeSvg },
      { badge: 'Step 3 • Boost', title: 'Race to the Finish Arch!', desc: 'Ride foaming whitewater chutes and clear green-gold gates for huge speed bursts! First kayak across the 360m canyon arch wins!', illustration: RaftingGateSvg },
    ],
    touchHint: '👆 Touch Mode: Tap Left & Right Paddle pads alternately to sprint • Tap one side to steer!',
  },
  sumo: {
    steps: [
      { badge: 'Step 1 • Tilt', title: 'Tilt to Scurry!', desc: 'Tilt your phone in any direction to steer your food wrestler across the tilting Smash Plate — fight the slope to stay centered!', illustration: SumoTiltSvg },
      { badge: 'Step 2 • Shove', title: 'Thrust Forward to Shove!', desc: 'Flick your phone forward (or tap SHOVE) to charge into rivals! Grab the Golden Orb for massive knockback!', illustration: SumoShoveSvg },
      { badge: 'Step 3 • Ring Out', title: 'Last Food Standing Wins!', desc: "The floating Smash Plate tilts under everyone's weight and shrinks over time! Win 2 of 3 rounds to become Yokozuna Champion!", illustration: SumoRingOutSvg },
    ],
    touchHint: '👆 Touch Mode: Drag stick pad to move across the tilting plate • Tap SHOVE to knock rivals off!',
  },
  jetski: {
    steps: [
      { badge: 'Step 1 • Carve', title: 'Lean & Carve Buoys!', desc: 'Tilt your phone like handlebars to carve cleanly through red & green buoy gates and build your Turbo Boost gauge!', illustration: JetSkiBuoysSvg },
      { badge: 'Step 2 • Jump', title: 'Flick Up on Wave Crests!', desc: 'Hit floating yellow wave ramps or flick your phone upward on wave crests to pull off aerial Tricks!', illustration: JetSkiJumpSvg },
      { badge: 'Step 3 • Turbo', title: 'Land Tricks for Wave Boost!', desc: 'Stick your wave-crest landings for an instant Wave Boost and fire Turbo Jet when charged to cross the 840m island bay finish arch first!', illustration: JetSkiTurboSvg },
    ],
    touchHint: '👆 Touch Mode: Drag Left/Right to carve buoys • Tap JUMP on waves & BOOST for Turbo Jet!',
  },
};

const STEP_STYLES = [
  { card: 'border-sky-300 shadow-[0_16px_45px_rgba(14,165,233,0.22)]', badge: 'bg-sky-100 text-sky-700', box: 'from-sky-50 to-slate-100' },
  { card: 'border-amber-300 shadow-[0_16px_45px_rgba(245,158,11,0.22)]', badge: 'bg-amber-100 text-amber-800', box: 'from-amber-50 to-slate-100' },
  { card: 'border-emerald-300 shadow-[0_16px_45px_rgba(16,185,129,0.22)]', badge: 'bg-emerald-100 text-emerald-800', box: 'from-emerald-50 to-slate-100' },
] as const;

export function GameBriefing(props: GameBriefingProps) {
  const {
    gameId,
    roomCode,
    connectedPlayers,
    partyHostId,
    readyMap,
    readyCount,
    totalPlayers,
    muted,
    onStartMatch,
    onReturnToHub,
    onToggleMute,
  } = props;

  const spec = getMinigameById(gameId);
  const briefing = BRIEFING_SPECS[gameId];
  const onlinePlayers = connectedPlayers.filter((p) => p.connected);

  return (
    <div class="fixed inset-0 flex flex-col justify-between bg-slate-950/84 p-5 sm:p-8 pointer-events-auto z-30 select-none overflow-hidden">
      {/* Top Bar */}
      <div class="w-full max-w-6xl mx-auto flex items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <span class="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-sky-400 to-cyan-400 text-slate-950 font-black tracking-wider text-sm shadow-lg">
            {spec.emoji} {spec.name.toUpperCase()}
          </span>
          <span class="text-xs sm:text-sm font-black uppercase tracking-[0.18em] text-sky-200">
            How to Play &amp; Controls
          </span>
          {roomCode && (
            <span class="px-3 py-1 rounded-full bg-white/10 border border-white/20 text-white text-xs font-bold tracking-widest">
              ROOM {roomCode}
            </span>
          )}
        </div>

        <div class="flex items-center gap-2">
          <button
            onClick={onReturnToHub}
            class="px-3.5 py-1.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-extrabold text-xs shadow-sm cursor-pointer"
          >
            ← Back to Menu
          </button>
          <button
            onClick={onToggleMute}
            class="px-3.5 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer"
          >
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
        </div>
      </div>

      {/* Main 3-Step Animated Infographic */}
      <div class="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col justify-center gap-4 my-2">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {briefing.steps.map((step, idx) => {
            const st = STEP_STYLES[idx]!;
            const Illustration = step.illustration;
            return (
              <div
                key={step.badge}
                class={`rounded-3xl bg-white/95 border-2 p-5 flex flex-col items-center text-center ${st.card}`}
              >
                <span class={`px-3 py-0.5 rounded-full font-black text-[11px] uppercase tracking-widest mb-2 ${st.badge}`}>
                  {step.badge}
                </span>
                <div class={`w-full rounded-2xl bg-gradient-to-b border border-slate-200 p-2 ${st.box}`}>
                  <Illustration />
                </div>
                <h3 class="text-lg font-black text-slate-900 mt-3">{step.title}</h3>
                <p class="text-xs text-slate-600 font-semibold mt-1 leading-relaxed">{step.desc}</p>
              </div>
            );
          })}
        </div>

        {/* Touch Fallback & Exit Tip Strip */}
        <div class="flex flex-wrap items-center justify-center gap-3 text-xs font-extrabold">
          <span class="px-4 py-1.5 rounded-full bg-slate-900/85 border border-slate-700 text-sky-200">
            {briefing.touchHint}
          </span>
          <span class="px-4 py-1.5 rounded-full bg-slate-900/85 border border-slate-700 text-amber-200">
            🚪 Need to leave? Host has Menu • Guests can Vote Exit (uncounted match)
          </span>
        </div>
      </div>

      {/* Bottom Readiness Bar */}
      <div class="w-full max-w-6xl mx-auto rounded-3xl bg-white/95 border-2 border-white shadow-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center flex-wrap gap-2.5">
          <div class="text-xs font-black uppercase tracking-wider text-slate-500 mr-1">
            Ready {readyCount}/{totalPlayers}
          </div>
          {onlinePlayers.length === 0 ? (
            <span class="text-xs font-bold text-slate-500">Connect a smartphone to play!</span>
          ) : (
            onlinePlayers.map((p) => {
              const c = getCharacterById(p.characterId);
              const t = getThemeColorById(p.themeColor);
              const isReady = Boolean(readyMap[p.playerId]);
              const isHost = p.playerId === partyHostId;
              return (
                <div
                  key={p.playerId}
                  class={`flex items-center gap-2 px-3 py-1.5 rounded-full border-2 text-xs font-black transition-all ${
                    isReady
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900 shadow-sm'
                      : 'bg-slate-100 border-slate-300 text-slate-600'
                  }`}
                >
                  <span class="text-base leading-none">{c.emoji}</span>
                  <span style={{ color: t.hex }}>P{p.slot}</span>
                  <span>{p.name}</span>
                  {isHost && <span class="text-[10px]">👑</span>}
                  <span
                    class={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                      isReady ? 'bg-emerald-500 text-white' : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {isReady ? '✓ READY' : 'READING...'}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <button
          data-briefing-start="true"
          onClick={onStartMatch}
          class="px-7 py-3 rounded-2xl bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:brightness-105 text-white font-black text-sm sm:text-base shadow-[0_8px_24px_rgba(14,165,233,0.4)] cursor-pointer transition-transform active:scale-[0.98]"
        >
          Start {spec.name} Now →
        </button>
      </div>
    </div>
  );
}
