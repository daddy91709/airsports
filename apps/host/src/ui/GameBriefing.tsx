import {
  type MinigameId,
  type PlayerSummary,
  getCharacterById,
  getMinigameById,
  getThemeColorById,
} from '@airsports/protocol';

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

function AimIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      {/* Mini stylized lane */}
      <polygon points="82,12 138,12 178,120 42,120" fill="#fef08a" opacity="0.92" />
      <polygon points="90,12 130,12 162,120 58,120" fill="#f59e0b" opacity="0.32" />
      <line x1="110" y1="12" x2="110" y2="114" stroke="#0ea5e9" stroke-width="3" stroke-dasharray="6 5" />
      {/* Mini pins */}
      {[100, 110, 120].map((cx) => (
        <rect key={cx} x={cx - 2.5} y="16" width="5" height="12" rx="2.5" fill="#ffffff" />
      ))}
      {/* Side arrow cues */}
      <path d="M40 84 L24 84 L32 76 M24 84 L32 92" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M180 84 L196 84 L188 76 M196 84 L188 92" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      {/* Sweeping smartphone */}
      <g class="anim-aim-sweep">
        <rect x="92" y="54" width="36" height="58" rx="8" fill="#0f172a" stroke="#38bdf8" stroke-width="3.5" />
        <rect x="97" y="61" width="26" height="40" rx="4" fill="#1e293b" />
        <circle cx="110" cy="79" r="5" fill="#38bdf8" />
        <line x1="110" y1="54" x2="110" y2="30" stroke="#0ea5e9" stroke-width="3" stroke-dasharray="4 3" />
      </g>
    </svg>
  );
}

function HoldLockIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      {/* Background guide lines */}
      <line x1="110" y1="8" x2="110" y2="124" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="5 5" opacity="0.45" />
      {/* Phone body */}
      <rect x="78" y="18" width="64" height="100" rx="14" fill="#0f172a" stroke="#facc15" stroke-width="3.5" />
      <rect x="85" y="28" width="50" height="78" rx="8" fill="#1e293b" />
      {/* Pulsing thumb-hold ring */}
      <circle cx="110" cy="70" r="21" fill="#f97316" opacity="0.28" class="anim-hold-pulse" />
      <circle cx="110" cy="70" r="13" fill="#fb923c" class="anim-hold-pulse" />
      <circle cx="110" cy="70" r="6" fill="#fef08a" />
      {/* Lock badge floating above */}
      <g>
        <rect x="82" y="4" width="56" height="22" rx="11" fill="#facc15" stroke="#ffffff" stroke-width="2" />
        <text x="110" y="18.5" text-anchor="middle" font-size="10.5" font-weight="900" fill="#0f172a">
          LOCKED
        </text>
      </g>
    </svg>
  );
}

function SwingIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      {/* Lane floor */}
      <rect x="12" y="106" width="196" height="12" rx="6" fill="#d97706" opacity="0.7" />
      <line x1="12" y1="106" x2="208" y2="106" stroke="#fde68a" stroke-width="3" />
      {/* Curved pendulum motion guide */}
      <path d="M36 68 Q68 118 110 72" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 5" opacity="0.7" />
      {/* Target pins on the right */}
      {[178, 188, 198].map((px) => (
        <g key={px}>
          <rect x={px - 3} y="76" width="6" height="30" rx="3" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" />
          <rect x={px - 3} y="84" width="6" height="3.5" fill="#ef4444" />
        </g>
      ))}
      {/* Cute silhouette bowler */}
      <circle cx="62" cy="36" r="14" fill="#0f172a" />
      <rect x="52" y="51" width="20" height="34" rx="10" fill="#0f172a" />
      <line x1="58" y1="84" x2="52" y2="106" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
      <line x1="66" y1="84" x2="74" y2="106" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
      {/* Swinging arm holding phone */}
      <g class="anim-arm-swing">
        <line x1="62" y1="54" x2="62" y2="86" stroke="#0f172a" stroke-width="7" stroke-linecap="round" />
        <rect x="54" y="80" width="16" height="22" rx="4" fill="#38bdf8" stroke="#ffffff" stroke-width="2" />
      </g>
      {/* Rolling ball flying out at release */}
      <g class="anim-ball-roll">
        <circle cx="96" cy="96" r="11" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.5" />
        <circle cx="93" cy="92" r="1.7" fill="#0f172a" />
        <circle cx="99" cy="93" r="1.7" fill="#0f172a" />
      </g>
    </svg>
  );
}

function DartAimIllustration() {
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

function DartFlickIllustration() {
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
        <line x1="90" y1="68" x2="112" y2="62" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" />
        <polygon points="112,62 104,58 106,66" fill="#e2e8f0" />
      </g>
    </svg>
  );
}

function GolfAimIllustration() {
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

function GolfPuttIllustration() {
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

function ArcheryAimIllustration() {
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
    </svg>
  );
}

function ArcheryDrawIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 80 18 Q 116 66 80 114" fill="none" stroke="#0f766e" stroke-width="6" stroke-linecap="round" />
      <line x1="80" y1="18" x2="54" y2="66" stroke="#cbd5e1" stroke-width="2" />
      <line x1="80" y1="114" x2="54" y2="66" stroke="#cbd5e1" stroke-width="2" />
      <g class="anim-ball-roll">
        <line x1="54" y1="66" x2="148" y2="66" stroke="#a16207" stroke-width="4" stroke-linecap="round" />
        <polygon points="154,66 142,60 142,72" fill="#cbd5e1" />
        <polygon points="56,66 46,60 48,72" fill="#ef4444" />
      </g>
      <circle cx="192" cy="66" r="16" fill="#dc2626" />
      <circle cx="192" cy="66" r="8" fill="#facc15" />
    </svg>
  );
}

function BasketballAimIllustration() {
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

function BasketballGrabIllustration() {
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
      <circle cx="156" cy="66" r="14" fill="#f59e0b" opacity="0.3" />
      <circle cx="156" cy="66" r="8" fill="#fbbf24" />
      <text x="156" y="120" text-anchor="middle" font-size="10" font-weight="900" fill="#92400e">HOLD</text>
    </svg>
  );
}

function BasketballShootIllustration() {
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

function ChambaraSlashIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="110" cy="106" rx="76" ry="14" fill="#d97706" stroke="#dc2626" stroke-width="4" />
      <circle cx="76" cy="54" r="14" fill="#0f172a" />
      <circle cx="148" cy="54" r="14" fill="#334155" />
      <g class="anim-arm-swing">
        <line x1="88" y1="68" x2="132" y2="30" stroke="#38bdf8" stroke-width="8" stroke-linecap="round" />
      </g>
      <circle cx="132" cy="46" r="10" fill="#facc15" class="anim-hold-pulse" />
    </svg>
  );
}

function ChambaraGuardIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <rect x="78" y="20" width="64" height="92" rx="14" fill="#0f172a" stroke="#facc15" stroke-width="3.5" />
      <line x1="52" y1="64" x2="168" y2="64" stroke="#38bdf8" stroke-width="8" stroke-linecap="round" />
      <circle cx="110" cy="64" r="14" fill="#facc15" opacity="0.55" class="anim-hold-pulse" />
      <text x="110" y="18" text-anchor="middle" font-size="11" font-weight="900" fill="#0f172a">PARRY = STUN!</text>
    </svg>
  );
}

function BaseballPitchIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="90,108 130,108 140,120 110,128 80,120" fill="#f8fafc" stroke="#94a3b8" stroke-width="2" />
      <circle cx="110" cy="64" r="30" fill="none" stroke="#4ade80" stroke-width="4" stroke-dasharray="6 4" class="anim-hold-pulse" />
      <circle cx="110" cy="64" r="11" fill="#ffffff" stroke="#dc2626" stroke-width="2" />
      <text x="110" y="20" text-anchor="middle" font-size="11" font-weight="900" fill="#15803d">GREEN = SWEET SPOT!</text>
    </svg>
  );
}

function BaseballSwingIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 52 96 Q 124 22 198 28" fill="none" stroke="#facc15" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-arm-swing">
        <line x1="48" y1="88" x2="96" y2="52" stroke="#d97706" stroke-width="9" stroke-linecap="round" />
      </g>
      <circle cx="176" cy="30" r="9" fill="#facc15" stroke="#ea580c" stroke-width="2" />
      <text x="166" y="76" text-anchor="middle" font-size="18" font-weight="900" fill="#ea580c">HOME RUN!</text>
    </svg>
  );
}

function CurlingHouseIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="110" cy="64" r="46" fill="#0284c7" />
      <circle cx="110" cy="64" r="34" fill="#f8fafc" />
      <circle cx="110" cy="64" r="22" fill="#dc2626" />
      <circle cx="110" cy="64" r="10" fill="#ffffff" />
      <g class="anim-ball-roll">
        <circle cx="72" cy="94" r="11" fill="#475569" stroke="#facc15" stroke-width="3" />
      </g>
    </svg>
  );
}

function CurlingSweepIllustration() {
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

function FrisbeeGlideIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <ellipse cx="164" cy="96" rx="38" ry="14" fill="#fde68a" stroke="#fb923c" stroke-width="4" />
      <ellipse cx="164" cy="96" rx="16" ry="6" fill="#f43f5e" />
      <path d="M 38 68 Q 108 18 164 88" fill="none" stroke="#06b6d4" stroke-width="3.5" stroke-dasharray="6 4" />
      <g class="anim-ball-roll">
        <ellipse cx="78" cy="54" rx="18" ry="6" fill="#38bdf8" stroke="#fef08a" stroke-width="2" />
      </g>
    </svg>
  );
}

function BoxingPunchIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <line x1="20" y1="108" x2="200" y2="108" stroke="#ef4444" stroke-width="5" />
      <circle cx="78" cy="58" r="18" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <g class="anim-ball-roll">
        <circle cx="122" cy="56" r="15" fill="#f43f5e" stroke="#fef08a" stroke-width="3" />
      </g>
      <text x="166" y="42" text-anchor="middle" font-size="16" font-weight="900" fill="#ef4444">POW!</text>
    </svg>
  );
}

function BoxingGuardIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <circle cx="88" cy="64" r="22" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <circle cx="132" cy="64" r="22" fill="#38bdf8" stroke="#0f172a" stroke-width="3" />
      <circle cx="110" cy="64" r="36" fill="none" stroke="#facc15" stroke-width="4" stroke-dasharray="6 4" class="anim-hold-pulse" />
      <text x="110" y="18" text-anchor="middle" font-size="11" font-weight="900" fill="#0f172a">HOLD TO GUARD • WEAVE!</text>
    </svg>
  );
}

function PingPongTableIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <polygon points="44,32 176,32 204,114 16,114" fill="#0369a1" stroke="#f8fafc" stroke-width="3" />
      <line x1="110" y1="32" x2="110" y2="114" stroke="#ffffff" stroke-width="2" opacity="0.8" />
      <line x1="30" y1="70" x2="190" y2="70" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="4 2" />
      <g class="anim-ball-roll">
        <circle cx="82" cy="54" r="10" fill="none" stroke="#4ade80" stroke-width="3" />
        <circle cx="82" cy="54" r="6" fill="#fb923c" />
      </g>
    </svg>
  );
}

function PingPongPaddleIllustration() {
  return (
    <svg viewBox="0 0 220 132" class="w-full h-36">
      <path d="M 52 96 Q 112 24 184 54" fill="none" stroke="#fbbf24" stroke-width="3" stroke-dasharray="5 4" />
      <g class="anim-arm-swing">
        <rect x="66" y="76" width="9" height="28" rx="4" fill="#b45309" />
        <ellipse cx="70" cy="60" rx="22" ry="20" fill="#ef4444" stroke="#f8fafc" stroke-width="2.5" />
      </g>
      <circle cx="174" cy="50" r="8" fill="#fb923c" stroke="#fef08a" stroke-width="2" />
      <text x="160" y="96" text-anchor="middle" font-size="14" font-weight="900" fill="#ea580c">SMASH!</text>
    </svg>
  );
}

function ShuffleboardDeckIllustration() {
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

function ShuffleboardSlideIllustration() {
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
  const onlinePlayers = connectedPlayers.filter((p) => p.connected);
  const isDarts = gameId === 'darts';
  const isGolf = gameId === 'golf';
  const isArchery = gameId === 'archery';
  const isBasketball = gameId === 'basketball';
  const isChambara = gameId === 'chambara';
  const isBaseball = gameId === 'baseball';
  const isCurling = gameId === 'curling';
  const isFrisbee = gameId === 'frisbee';
  const isBoxing = gameId === 'boxing';
  const isPingPong = gameId === 'pingpong';
  const isShuffle = gameId === 'shuffleboard';
  const isAirHockey = gameId === 'airhockey';
  const isTennis = gameId === 'tennis';
  const isClay = gameId === 'clayshooting';
  const isCornhole = gameId === 'cornhole';
  const isDogfight = gameId === 'dogfight';
  const isChefFlip = gameId === 'chefflip';
  const isRafting = gameId === 'rafting';
  const isSumo = gameId === 'sumo';
  const isJetSki = gameId === 'jetski';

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
          {/* Step 1 */}
          <div class="rounded-3xl bg-white/95 border-2 border-sky-300 shadow-[0_16px_45px_rgba(14,165,233,0.22)] p-5 flex flex-col items-center text-center">
            <span class="px-3 py-0.5 rounded-full bg-sky-100 text-sky-700 font-black text-[11px] uppercase tracking-widest mb-2">
              {isBasketball ? 'Step 1 • Money Rack' : 'Step 1 • Aim'}
            </span>
            <div class="w-full rounded-2xl bg-gradient-to-b from-sky-50 to-slate-100 border border-slate-200 p-2">
              {isDarts ? <DartAimIllustration /> : isGolf ? <GolfAimIllustration /> : isArchery ? <ArcheryAimIllustration /> : isBasketball ? <BasketballAimIllustration /> : isChambara ? <ChambaraSlashIllustration /> : isBaseball ? <BaseballPitchIllustration /> : isCurling ? <CurlingHouseIllustration /> : isFrisbee ? <FrisbeeGlideIllustration /> : isBoxing ? <BoxingPunchIllustration /> : isPingPong ? <PingPongTableIllustration /> : isShuffle ? <ShuffleboardDeckIllustration /> : <AimIllustration />}
            </div>
            <h3 class="text-lg font-black text-slate-900 mt-3">
              {isDarts ? 'Aim the Crosshair' : isGolf ? 'Line Up Your Putt' : isArchery ? 'Check Wind & Aim' : isBasketball ? 'Place Your Money Rack' : isChambara ? 'Swing to Slash!' : isBaseball ? 'Watch the Pitch!' : isCurling ? 'Aim & Add Curl' : isFrisbee ? 'Read the Sea Breeze' : isBoxing ? 'Jab, Hook & Uppercut!' : isPingPong ? 'Serve & Rally!' : isAirHockey ? 'Steer Your Mallet!' : isTennis ? 'Pick Team & Position!' : isClay ? 'Track the Flying Clays!' : isCornhole ? 'Aim at the Board!' : isDogfight ? 'Tilt to Fly!' : isChefFlip ? 'Hold Like a Pan!' : isRafting ? 'Paddle Left & Right!' : isSumo ? 'Tilt to Scurry!' : isJetSki ? 'Lean & Carve Buoys!' : isShuffle ? 'Glide to the 10-Zone!' : 'Point & Adjust Lane'}
            </h3>
            <p class="text-xs text-slate-600 font-semibold mt-1 leading-relaxed">
              {isRafting
                ? 'Dip & row your phone on the left and right sides to sprint downstream! Alternate L-R-L strokes for a rhythm speed bonus.'
                : isSumo
                  ? 'Tilt your phone in any direction to steer your food wrestler across the tilting Smash Plate — fight the slope to stay centered!'
                  : isJetSki
                    ? 'Tilt your phone like handlebars to carve cleanly through red & green buoy gates and build your Turbo Boost gauge!'
                    : isCornhole
                ? 'Hold your thumb, aim at the hole, swing underhand and release! Sink it for +3 or slide onto the wood deck for +1.'
                : isDogfight
                  ? 'Tilt your phone to bank and dive around the tropical island! Hold Fire to pop enemy tail balloons (watch the reload ring!).'
                  : isChefFlip
                    ? 'Flick upward to spin your dish (1x/2x/3x), then keep your phone flat to catch, build combos & serve plates in 60s!'
                    : isDarts
                ? 'Point your phone directly at the dartboard (or drag on Touch Pad) to place your reticle on Bullseye or Triple 20!'
                : isGolf
                  ? 'Point your phone or tap ◀ Aim / Aim ▶ to line up the dotted trajectory — bank shots off wooden rails work great!'
                  : isArchery
                    ? 'Point your phone at the Olympic rings and check the live wind banner & fluttering orchard flags to lead your shot!'
                    : isBasketball
                      ? 'From the top-down court view, point your gloved hand at any of the 5 rolling carts to turn all 3 balls into Golden Money Balls (+2 each)!'
                      : isChambara
                        ? 'Point your phone tip to steer your 3D katana! Swing freely along any angle (including diagonals!) to knock your rival back.'
                        : isBaseball
                          ? 'Keep your eyes on the pitcher! Wait for fastballs, curveballs, and changeups to reach the glowing ring over home plate!'
                          : isCurling
                            ? 'Line up the glowing curve toward the center Button! Twist your wrist slightly to add curling break around guards!'
                            : isFrisbee
                              ? 'Aim toward the floating tropical target sandbar and tilt your wrist to bank your frisbee smoothly against the sea breeze!'
                              : isBoxing
                                ? 'Punch on the live 92 BPM beat to charge your Groove bar! Forward = Jab, Sideways = Hook, Up = Uppercut.'
                                : isPingPong
                                  ? 'Swing your phone like a table tennis paddle when the green return halo lights up to send spin shots & smashes!'
                                  : isAirHockey
                                    ? 'Slide your phone or drag your finger across the pad to steer your glowing mallet smoothly across your half of the neon table!'
                                    : isTennis
                                      ? 'From the overhead court view, point your gloved hand at one of the 4 grey boxes to pick your team & side (AI Bots fill empty slots)!'
                                      : isClay
                                        ? 'Track the orange and gold clays launched from 3 animated trap houses using a steady, pinpoint reticle!'
                                        : isShuffle
                                        ? 'Slide your weighted puck down the maple cruise deck into the 7, 8, 10, or 15pt Gold Hanger lip — knock rivals off!'
                                        : 'Point your phone at the pins to aim left/right. Use ◀ Left / Right ▶ to slide on the lane.'}
            </p>
          </div>

          {/* Step 2 */}
          <div class="rounded-3xl bg-white/95 border-2 border-amber-300 shadow-[0_16px_45px_rgba(245,158,11,0.22)] p-5 flex flex-col items-center text-center">
            <span class="px-3 py-0.5 rounded-full bg-amber-100 text-amber-800 font-black text-[11px] uppercase tracking-widest mb-2">
              {isBoxing ? 'Step 2 • Defend' : isPingPong ? 'Step 2 • Timing' : isBasketball ? 'Step 2 • Grab' : 'Step 2 • Lock'}
            </span>
            <div class="w-full rounded-2xl bg-gradient-to-b from-amber-50 to-slate-100 border border-slate-200 p-2">
              {isBasketball ? <BasketballGrabIllustration /> : isChambara ? <ChambaraGuardIllustration /> : isBaseball ? <BaseballPitchIllustration /> : isBoxing ? <BoxingGuardIllustration /> : isPingPong ? <PingPongTableIllustration /> : <HoldLockIllustration />}
            </div>
            <h3 class="text-lg font-black text-slate-900 mt-3">{isArchery ? 'Hold to Draw Bow' : isBasketball ? 'Hold to Grab Ball' : isChambara ? 'Hold to Guard & Parry' : isBaseball ? 'Green Ring = Timing!' : isBoxing ? 'Guard & Weave!' : isPingPong ? 'Watch the Green Halo!' : isRafting ? 'Dodge Rocks & Eddies!' : isSumo ? 'Thrust Forward to Shove!' : isJetSki ? 'Flick Up on Wave Crests!' : 'Press & Hold Thumb'}</h3>
            <p class="text-xs text-slate-600 font-semibold mt-1 leading-relaxed">
              {isRafting ? (
                <>
                  Paddle on one side to steer away from <strong>canyon boulders</strong> &amp; swirling <strong>vortices</strong>, and aim through glowing slalom gates!
                </>
              ) : isSumo ? (
                <>
                  Flick your phone forward (or tap <strong>SHOVE</strong>) to charge into rivals! Grab the <strong>Golden Orb</strong> for massive knockback!
                </>
              ) : isJetSki ? (
                <>
                  Hit floating yellow <strong>wave ramps</strong> or flick your phone upward on wave crests to pull off aerial <strong>Tricks</strong>!
                </>
              ) : isGolf ? (
                <>
                  Hold your thumb on the big pad before putting. Your <strong>aim locks automatically</strong> so every putt stays dead-on!
                </>
              ) : isArchery ? (
                <>
                  Press &amp; hold to <strong>pull back the bowstring</strong> to full power (~1s). You can still fine-tune aim while drawing!
                </>
              ) : isBasketball ? (
                <>
                  Press &amp; hold the pad to <strong>pick up a ball from the cart</strong> beside you. No locked arc — your motion steers the shot!
                </>
              ) : isChambara ? (
                <>
                  Press &amp; hold the pad to <strong>GUARD</strong> along your phone&apos;s angle. Parry a strike to leave your rival <strong>off-balance for 1 second</strong>!
                </>
              ) : isBaseball ? (
                <>
                  Hold your phone like a bat! The instant the strike-zone ring turns <strong>BRIGHT GREEN</strong>, unleash your swing!
                </>
              ) : isBoxing ? (
                <>
                  <strong>Tilt your phone left/right</strong> to slip incoming telegraphed punches for a <strong>Counter Window + huge Groove</strong>, or hold Guard to block!
                </>
              ) : isPingPong ? (
                <>
                  Wait for the orange ball to bounce on your side and light up with a <strong>GREEN HALO</strong> — that&apos;s your sweet spot to strike!
                </>
              ) : isShuffle ? (
                <>
                  Hold your thumb on the slide pad to <strong>lock your line</strong> down the waxed maple cruise deck before pushing forward!
                </>
              ) : (
                <>
                  Hold your thumb on the big pad before throwing. Your <strong>aim locks automatically</strong> so every throw stays dead-on!
                </>
              )}
            </p>
          </div>

          {/* Step 3 */}
          <div class="rounded-3xl bg-white/95 border-2 border-emerald-300 shadow-[0_16px_45px_rgba(16,185,129,0.22)] p-5 flex flex-col items-center text-center">
            <span class="px-3 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[11px] uppercase tracking-widest mb-2">
              {isDarts ? 'Step 3 • Flick' : isGolf ? 'Step 3 • Putt' : isArchery ? 'Step 3 • Loose' : isBasketball ? 'Step 3 • Shoot' : isChambara ? 'Step 3 • Ring Out' : isBaseball ? 'Step 3 • Smash' : isCurling ? 'Step 3 • Sweep!' : isFrisbee ? 'Step 3 • Glide' : isBoxing ? 'Step 3 • KO!' : isPingPong ? 'Step 3 • Rally' : isShuffle ? 'Step 3 • Slide' : 'Step 3 • Swing'}
            </span>
            <div class="w-full rounded-2xl bg-gradient-to-b from-emerald-50 to-slate-100 border border-slate-200 p-2">
              {isDarts ? <DartFlickIllustration /> : isGolf ? <GolfPuttIllustration /> : isArchery ? <ArcheryDrawIllustration /> : isBasketball ? <BasketballShootIllustration /> : isChambara ? <ChambaraSlashIllustration /> : isBaseball ? <BaseballSwingIllustration /> : isCurling ? <CurlingSweepIllustration /> : isFrisbee ? <FrisbeeGlideIllustration /> : isBoxing ? <BoxingPunchIllustration /> : isPingPong ? <PingPongPaddleIllustration /> : isShuffle ? <ShuffleboardSlideIllustration /> : <SwingIllustration />}
            </div>
            <h3 class="text-lg font-black text-slate-900 mt-3">
              {isDarts ? 'Wrist Flick & Release' : isGolf ? 'Gentle Pendulum Putt' : isArchery ? 'Release for Gold 10!' : isBasketball ? 'Jump-Shot & Money Ball' : isChambara ? 'Splash for Victory!' : isBaseball ? 'Crush Outta the Park!' : isCurling ? 'Shake / Tap to Sweep!' : isFrisbee ? 'Backhand Flick to Bullseye!' : isBoxing ? 'Fill Groove -> RUSH TIME!' : isPingPong ? 'Spin Shots & Smashes!' : isAirHockey ? 'First to 7 Wins!' : isTennis ? '2v2 Doubles • First to 2!' : isClay ? '2 Shells • Zero Spread!' : isCornhole ? 'Toss & Sink for +3!' : isDogfight ? 'Pop All 3 Balloons!' : isChefFlip ? 'Keep Pan Level to Catch!' : isRafting ? 'Race to the Finish Arch!' : isSumo ? 'Last Food Standing Wins!' : isJetSki ? 'Land Tricks for Wave Boost!' : isShuffle ? 'Score 10 or 15pt Hanger!' : 'Swing & Release'}
            </h3>
            <p class="text-xs text-slate-600 font-semibold mt-1 leading-relaxed">
              {isRafting
                ? 'Ride foaming whitewater chutes and clear green-gold gates for huge speed bursts! First kayak across the 360m alpine canyon arch wins!'
                : isSumo
                  ? "The floating Smash Plate tilts under everyone's weight and shrinks over time! Win 2 of 3 rounds to become Yokozuna Champion!"
                  : isJetSki
                    ? 'Stick your wave-crest landings for an instant Wave Boost and fire Turbo Jet when charged to cross the 420m bay finish arch first!'
                    : isCornhole
                ? 'Hold your thumb, aim at the hole, swing underhand and release! Sink it for +3 or slide onto the wood deck for +1.'
                : isDogfight
                  ? 'Tilt your phone to bank and dive around the tropical island! Hold Fire to pop enemy tail balloons (watch the reload ring!).'
                  : isChefFlip
                    ? 'Flick upward to spin your dish (1x/2x/3x), then keep your phone flat to catch, build combos & serve plates in 60s!'
                    : isDarts
                ? 'Give a crisp forward flick toward the board and lift your thumb! 3 darts per turn across 5 high-score rounds.'
                : isGolf
                  ? 'Pendulum swing gently for soft taps or faster for long drives across 5 tropical island holes. Lowest strokes wins!'
                  : isArchery
                    ? 'Lift your thumb near full draw to loose your arrow across 4 rounds from 12m to 24m!'
                    : isBasketball
                      ? 'Swing upward smoothly toward the hoop and release! Your live swing drives both direction and power. Golden Money Balls count +2!'
                      : isChambara
                        ? 'Watch out — the concentric arena rings shrink over time! Local 2P uses split-screen; 3–4P runs a Best-of-3 elimination tournament!'
                        : isBaseball
                          ? 'Swing across your body for towering 120m+ Home Runs! Pitch #5 is a Golden Fireball worth DOUBLE points!'
                          : isCurling
                            ? 'Slide the stone forward, then furiously shake your phone (or tap SWEEP!) to melt the ice and glide dead onto the Button!'
                            : isFrisbee
                              ? 'Flick your wrist smoothly like a real backhand frisbee throw and release to land inside the 100pt Red Bullseye!'
                              : isBoxing
                                ? 'Hit 100% Groove for 4s of RUSH TIME: glowing gloves smash straight through Guard! Knocked down? Punch on the beat (3x) to get up!'
                                : isPingPong
                                  ? 'First to 11! Pick Right/Left hand on your phone, move your paddle freely for forehand & backhand, and HOLD + SWING on the green halo for Spin & Smashes! 3–4P = Elimination Tournament!'
                                  : isAirHockey
                                    ? 'Bank shots off the neon side rails and blast past your rival to reach 7 goals! 3–4P = Elimination Tournament!'
                                    : isTennis
                                      ? 'Classic 0-15-30-40-DEUCE-AD-GAME scoring! Swipe Up for Lob, Down/Tap for Smash, or Left/Right for crisp volleys (max 4P)!'
                                      : isShuffle
                                        ? 'Glide smoothly onto the 7, 8, or 10 zone — stop right on the far gold lip for a 15pt Hanger, or bump rival pucks off the edge!'
                                        : 'Swing your arm back, then forward toward the TV and lift your thumb to release! Twist wrist slightly for hook spin.'}
            </p>
          </div>
        </div>

        {/* Touch Fallback & Keyboard Tip Strip */}
        <div class="flex flex-wrap items-center justify-center gap-3 text-xs font-extrabold">
          <span class="px-4 py-1.5 rounded-full bg-slate-900/85 border border-slate-700 text-sky-200">
            {isRafting
              ? '👆 Touch Mode: Tap Left & Right Paddle pads alternately to sprint • Tap one side to steer!'
              : isSumo
                ? '👆 Touch Mode: Drag stick pad to move across the tilting plate • Tap SHOVE to knock rivals off!'
                : isJetSki
                  ? '👆 Touch Mode: Drag Left/Right to carve buoys • Tap JUMP on waves & BOOST for Turbo Jet!'
                  : isDarts
              ? '👆 Touch Mode: Drag crosshair • Tap or Swipe UP to throw'
              : isGolf
                ? '👆 Touch Mode: Swipe UP for putt power • ◀/▶ to aim'
                : isArchery
                  ? '👆 Touch Mode: Drag to aim • Hold pad to draw & lift to loose'
                  : isBasketball
                    ? '👆 Touch Mode: Point & tap a cart • Hold & swipe UP toward hoop to shoot (Golden = +2!)'
                    : isChambara
                      ? '👆 Touch Mode: Swipe any angle (incl. diagonal) to Slash • Hold Guard to Parry!'
                      : isBaseball
                        ? '👆 Touch Mode: Tap or Swipe the Bat Pad right when the pitch crosses home plate!'
                        : isCurling
                          ? '👆 Touch Mode: Pull & lift to slide stone • Rapidly tap SWEEP! while sliding!'
                          : isFrisbee
                            ? '👆 Touch Mode: Drag left/right to aim & set distance, lift to glide!'
                            : isBoxing
                              ? '👆 Touch Mode: Tap/Swipe pad to punch on-beat • Slip button to dodge • Hold Guard to block!'
                              : isPingPong
                                ? '👆 Touch Mode: Tap or Swipe Left/Right to place forehand & smash winners!'
                                : isAirHockey
                                  ? '👆 Touch Mode: Drag directly across the neon pad to block & strike the puck!'
                                  : isTennis
                                    ? '👆 Touch Mode: Point & tap a grey box • Swipe L/R = Shot, UP = Lob, DOWN = Smash!'
                                    : isShuffle
                                  ? '👆 Touch Mode: Drag left/right to aim & set slide weight, lift to glide!'
                                  : '👆 Touch Mode: Swipe UP fast for power • Curve left/right for spin'}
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
