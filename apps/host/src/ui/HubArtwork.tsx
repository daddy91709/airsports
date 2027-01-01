import type { CharacterId, MinigameId } from '@airsports/protocol';

/**
 * Ultra-lightweight static inline SVG artwork for Party Hub & Lobby.
 * Zero CSS filters, zero animations, zero OS emoji dependencies (Amazon Silk safe).
 */
export function ChannelPreviewArt({ id }: { id: MinigameId }) {
  switch (id) {
    case 'bowling':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <defs>
            <linearGradient id="laneWood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#fef08a" />
              <stop offset="55%" stop-color="#f59e0b" />
              <stop offset="100%" stop-color="#b45309" />
            </linearGradient>
          </defs>
          <polygon points="88,18 152,18 228,120 12,120" fill="url(#laneWood)" />
          <line x1="120" y1="18" x2="120" y2="120" stroke="#fef3c7" stroke-width="2" stroke-dasharray="6 6" opacity="0.65" />
          {[
            [120, 26], [112, 32], [128, 32], [104, 38], [120, 38], [136, 38],
          ].map(([cx, cy], i) => (
            <g key={i}>
              <rect x={cx! - 3} y={cy! - 10} width="6" height="14" rx="3" fill="#ffffff" />
              <rect x={cx! - 3} y={cy! - 5} width="6" height="2.2" fill="#ef4444" />
            </g>
          ))}
          <circle cx="120" cy="86" r="18" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.5" />
          <circle cx="115" cy="79" r="2.2" fill="#0f172a" />
          <circle cx="122" cy="78" r="2.2" fill="#0f172a" />
          <circle cx="119" cy="84" r="2.4" fill="#0f172a" />
        </svg>
      );
    case 'chambara':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <ellipse cx="120" cy="96" rx="74" ry="18" fill="#b45309" stroke="#dc2626" stroke-width="5" />
          <line x1="78" y1="84" x2="154" y2="24" stroke="#38bdf8" stroke-width="9" stroke-linecap="round" />
          <line x1="162" y1="84" x2="86" y2="24" stroke="#fb7185" stroke-width="9" stroke-linecap="round" />
          <circle cx="120" cy="54" r="10" fill="#fef08a" />
        </svg>
      );
    case 'darts':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <circle cx="120" cy="60" r="44" fill="#1e293b" stroke="#f8fafc" stroke-width="4" />
          <circle cx="120" cy="60" r="32" fill="#e11d48" />
          <circle cx="120" cy="60" r="21" fill="#f8fafc" />
          <circle cx="120" cy="60" r="11" fill="#16a34a" />
          <circle cx="120" cy="60" r="5" fill="#fbbf24" />
          <line x1="176" y1="22" x2="124" y2="57" stroke="#f8fafc" stroke-width="4" stroke-linecap="round" />
          <polygon points="172,18 186,16 178,29" fill="#38bdf8" />
        </svg>
      );
    case 'pingpong':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <polygon points="48,36 192,36 222,102 18,102" fill="#0369a1" stroke="#f8fafc" stroke-width="3" />
          <line x1="120" y1="36" x2="120" y2="102" stroke="#ffffff" stroke-width="2.5" opacity="0.85" />
          <line x1="34" y1="68" x2="206" y2="68" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="4 2" />
          <circle cx="92" cy="48" r="7" fill="#fef08a" />
          <ellipse cx="164" cy="76" rx="18" ry="14" transform="rotate(-22 164 76)" fill="#ef4444" stroke="#f8fafc" stroke-width="2" />
        </svg>
      );
    case 'tennis':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <polygon points="48,22 192,22 224,108 16,108" fill="#0284c7" stroke="#f8fafc" stroke-width="3" />
          <line x1="32" y1="65" x2="208" y2="65" stroke="#ffffff" stroke-width="4" />
          <line x1="120" y1="22" x2="120" y2="108" stroke="#bae6fd" stroke-width="2" />
          <circle cx="88" cy="46" r="8" fill="#a3e635" stroke="#ffffff" stroke-width="2" />
          <circle cx="152" cy="84" r="9" fill="#bef264" stroke="#ffffff" stroke-width="2" />
        </svg>
      );
    case 'airhockey':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="44" y="16" width="152" height="88" rx="14" fill="#0c4a6e" stroke="#22d3ee" stroke-width="4" />
          <line x1="120" y1="16" x2="120" y2="104" stroke="#22d3ee" stroke-width="3" />
          <circle cx="120" cy="60" r="16" fill="none" stroke="#f472b6" stroke-width="3" />
          <circle cx="82" cy="60" r="11" fill="#38bdf8" stroke="#f8fafc" stroke-width="2.5" />
          <circle cx="158" cy="60" r="11" fill="#fb7185" stroke="#f8fafc" stroke-width="2.5" />
          <circle cx="120" cy="46" r="7" fill="#fde047" />
        </svg>
      );
    case 'clayshooting':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="82" fill="#38bdf8" />
          <rect x="0" y="82" width="240" height="38" fill="#4d7c0f" />
          <ellipse cx="90" cy="40" rx="22" ry="7" fill="#fb923c" stroke="#fef08a" stroke-width="2.5" />
          <ellipse cx="164" cy="30" rx="18" ry="6" fill="#facc15" stroke="#ffffff" stroke-width="2" />
          <circle cx="120" cy="46" r="16" fill="none" stroke="#ffffff" stroke-width="2.5" />
          <line x1="100" y1="46" x2="140" y2="46" stroke="#ffffff" stroke-width="2" />
          <line x1="120" y1="26" x2="120" y2="66" stroke="#ffffff" stroke-width="2" />
          <circle cx="120" cy="46" r="3" fill="#f97316" />
        </svg>
      );
    case 'archery':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="76" fill="#34d399" opacity="0.28" />
          <rect x="0" y="76" width="240" height="44" fill="#065f46" />
          {/* Wooden easel legs */}
          <line x1="138" y1="74" x2="126" y2="112" stroke="#92400e" stroke-width="6" stroke-linecap="round" />
          <line x1="168" y1="74" x2="180" y2="112" stroke="#92400e" stroke-width="6" stroke-linecap="round" />
          {/* 10-ring target */}
          <circle cx="153" cy="52" r="34" fill="#f8fafc" stroke="#d97706" stroke-width="3" />
          <circle cx="153" cy="52" r="26" fill="#1e293b" />
          <circle cx="153" cy="52" r="19" fill="#0ea5e9" />
          <circle cx="153" cy="52" r="12" fill="#ef4444" />
          <circle cx="153" cy="52" r="5.5" fill="#facc15" />
          {/* Bow silhouette */}
          <path d="M48 22 C84 42, 84 78, 48 98" fill="none" stroke="#fef3c7" stroke-width="5" stroke-linecap="round" />
          <line x1="48" y1="22" x2="48" y2="98" stroke="#f8fafc" stroke-width="2" />
          {/* Arrow flying straight into bullseye */}
          <line x1="48" y1="60" x2="148" y2="52" stroke="#fef08a" stroke-width="3.5" stroke-linecap="round" />
          <polygon points="153,52 142,47 143,57" fill="#f8fafc" />
          <polygon points="48,60 40,54 44,60 40,66" fill="#fb7185" />
        </svg>
      );
    case 'golf':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="62" fill="#38bdf8" />
          <rect x="0" y="62" width="240" height="58" fill="#0284c7" />
          {/* Sun */}
          <circle cx="44" cy="28" r="14" fill="#fde047" />
          {/* Island green */}
          <ellipse cx="122" cy="84" rx="92" ry="28" fill="#22c55e" stroke="#fef08a" stroke-width="5" />
          {/* Sand bunker */}
          <ellipse cx="66" cy="88" rx="18" ry="8" fill="#fde68a" />
          {/* Mini windmill */}
          <rect x="176" y="34" width="16" height="34" rx="2" fill="#fef3c7" />
          <polygon points="174,34 184,22 194,34" fill="#ef4444" />
          <line x1="171" y1="28" x2="197" y2="52" stroke="#78350f" stroke-width="3.5" stroke-linecap="round" />
          <line x1="197" y1="28" x2="171" y2="52" stroke="#78350f" stroke-width="3.5" stroke-linecap="round" />
          {/* Flag & cup */}
          <ellipse cx="124" cy="80" rx="8" ry="3.5" fill="#0f172a" />
          <line x1="124" y1="80" x2="124" y2="30" stroke="#f8fafc" stroke-width="3" />
          <polygon points="124,30 156,39 124,48" fill="#ef4444" />
          {/* Golf ball */}
          <circle cx="92" cy="88" r="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" />
        </svg>
      );
    case 'boxing':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="76" width="240" height="44" fill="#3b0764" />
          <line x1="0" y1="32" x2="240" y2="32" stroke="#f87171" stroke-width="4" />
          <line x1="0" y1="54" x2="240" y2="54" stroke="#f8fafc" stroke-width="3" opacity="0.7" />
          <line x1="0" y1="74" x2="240" y2="74" stroke="#38bdf8" stroke-width="4" />
          {/* Impact burst */}
          <polygon points="120,24 128,44 148,40 132,56 146,72 126,64 120,84 114,64 94,72 108,56 92,40 112,44" fill="#fde047" />
          {/* Left glove (sky) */}
          <circle cx="80" cy="58" r="24" fill="#38bdf8" stroke="#f8fafc" stroke-width="3" />
          <rect x="44" y="48" width="22" height="24" rx="6" fill="#0284c7" stroke="#f8fafc" stroke-width="2.5" />
          {/* Right glove (coral) */}
          <circle cx="160" cy="58" r="24" fill="#f43f5e" stroke="#f8fafc" stroke-width="3" />
          <rect x="174" y="48" width="22" height="24" rx="6" fill="#be123c" stroke="#f8fafc" stroke-width="2.5" />
        </svg>
      );
    case 'frisbee':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="58" fill="#38bdf8" />
          <rect x="0" y="58" width="240" height="62" fill="#0284c7" />
          {/* Sandbar target */}
          <ellipse cx="166" cy="86" rx="52" ry="18" fill="#fde68a" />
          <ellipse cx="166" cy="86" rx="34" ry="11" fill="#f97316" />
          <ellipse cx="166" cy="86" rx="18" ry="6" fill="#f8fafc" />
          <ellipse cx="166" cy="86" rx="7" ry="2.6" fill="#ef4444" />
          {/* Glide arc */}
          <path d="M24 58 Q96 14 166 78" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-dasharray="6 5" />
          {/* Flying disc */}
          <ellipse cx="90" cy="40" rx="28" ry="9" transform="rotate(-14 90 40)" fill="#22d3ee" stroke="#ffffff" stroke-width="3" />
          <ellipse cx="90" cy="37" rx="16" ry="4" transform="rotate(-14 90 37)" fill="#fef08a" />
        </svg>
      );
    case 'baseball':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="68" fill="#1e1b4b" />
          <rect x="0" y="68" width="240" height="52" fill="#15803d" />
          <polygon points="120,70 176,120 64,120" fill="#d97706" />
          {/* Stadium stars */}
          <circle cx="42" cy="24" r="2.2" fill="#fef08a" />
          <circle cx="96" cy="18" r="1.8" fill="#f8fafc" />
          <circle cx="198" cy="22" r="2.4" fill="#fde047" />
          {/* Wooden bat */}
          <line x1="48" y1="98" x2="118" y2="38" stroke="#fbbf24" stroke-width="11" stroke-linecap="round" />
          <line x1="46" y1="100" x2="72" y2="78" stroke="#92400e" stroke-width="9" stroke-linecap="round" />
          {/* Baseball with red stitching */}
          <circle cx="162" cy="44" r="24" fill="#ffffff" stroke="#e2e8f0" stroke-width="2" />
          <path d="M148 25 C158 38, 158 50, 148 63" fill="none" stroke="#ef4444" stroke-width="3" stroke-dasharray="4 3" />
          <path d="M176 25 C166 38, 166 50, 176 63" fill="none" stroke="#ef4444" stroke-width="3" stroke-dasharray="4 3" />
        </svg>
      );
    case 'basketball':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="72" fill="#7c2d12" opacity="0.5" />
          <rect x="0" y="72" width="240" height="48" fill="#b45309" />
          <path d="M36 120 A84 42 0 0 1 204 120" fill="none" stroke="#fef3c7" stroke-width="3" />
          {/* Backboard */}
          <rect x="86" y="14" width="68" height="44" rx="4" fill="#f8fafc" stroke="#ef4444" stroke-width="3.5" />
          <rect x="106" y="34" width="28" height="20" fill="none" stroke="#ef4444" stroke-width="2.5" />
          {/* Rim & net */}
          <line x1="102" y1="58" x2="138" y2="58" stroke="#f97316" stroke-width="5" stroke-linecap="round" />
          <path d="M104 60 L110 80 L130 80 L136 60 M112 60 L116 80 M128 60 L124 80 M107 70 L133 70" fill="none" stroke="#f8fafc" stroke-width="2" />
          {/* Standard basketball */}
          <circle cx="64" cy="80" r="19" fill="#f97316" stroke="#7c2d12" stroke-width="2.5" />
          <path d="M45 80 H83 M64 61 V99" fill="none" stroke="#7c2d12" stroke-width="2" />
          {/* Golden money ball */}
          <circle cx="176" cy="76" r="19" fill="#facc15" stroke="#b45309" stroke-width="2.5" />
          <path d="M157 76 H195 M176 57 V95" fill="none" stroke="#b45309" stroke-width="2" />
        </svg>
      );
    case 'curling':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="120" fill="#e0f2fe" />
          {/* Target house */}
          <circle cx="144" cy="60" r="46" fill="#0284c7" />
          <circle cx="144" cy="60" r="32" fill="#f8fafc" />
          <circle cx="144" cy="60" r="18" fill="#ef4444" />
          <circle cx="144" cy="60" r="6" fill="#f8fafc" />
          {/* Curling stone */}
          <ellipse cx="90" cy="70" rx="22" ry="15" fill="#475569" stroke="#f8fafc" stroke-width="3" />
          <ellipse cx="90" cy="65" rx="18" ry="10" fill="#94a3b8" />
          <rect x="81" y="54" width="18" height="7" rx="3.5" fill="#ef4444" />
          {/* Broom */}
          <line x1="34" y1="22" x2="66" y2="86" stroke="#0f172a" stroke-width="4" stroke-linecap="round" />
          <rect x="52" y="84" width="28" height="10" rx="4" transform="rotate(-14 66 89)" fill="#facc15" stroke="#b45309" stroke-width="2" />
        </svg>
      );
    case 'shuffleboard':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="120" fill="#92400e" />
          <polygon points="84,12 156,12 204,112 36,112" fill="#fde68a" stroke="#f8fafc" stroke-width="3" />
          {/* Scoring bands */}
          <polygon points="94,24 146,24 166,54 74,54" fill="#a855f7" />
          <line x1="60" y1="74" x2="180" y2="74" stroke="#581c87" stroke-width="3" />
          <line x1="48" y1="94" x2="192" y2="94" stroke="#581c87" stroke-width="3" />
          <text x="120" y="45" text-anchor="middle" fill="#ffffff" font-size="16" font-weight="900">10</text>
          <text x="120" y="69" text-anchor="middle" fill="#581c87" font-size="13" font-weight="900">8</text>
          {/* Gliding pucks */}
          <ellipse cx="96" cy="84" rx="16" ry="8" fill="#38bdf8" stroke="#f8fafc" stroke-width="2.5" />
          <ellipse cx="146" cy="96" rx="16" ry="8" fill="#fb7185" stroke="#f8fafc" stroke-width="2.5" />
        </svg>
      );
    case 'cornhole':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="58" fill="#1e3a5f" />
          <rect x="0" y="58" width="240" height="62" fill="#15803d" />
          {/* Warm string lights */}
          <path d="M0 24 Q60 36 120 22 T240 26" fill="none" stroke="#cbd5e1" stroke-width="1.6" />
          <circle cx="42" cy="29" r="4.5" fill="#fde047" />
          <circle cx="96" cy="26" r="4.5" fill="#fbbf24" />
          <circle cx="152" cy="22" r="4.5" fill="#fde047" />
          <circle cx="206" cy="26" r="4.5" fill="#fbbf24" />
          {/* Sloped wooden board */}
          <polygon points="88,42 152,42 178,108 62,108" fill="#d97706" stroke="#fef3c7" stroke-width="3" />
          <ellipse cx="120" cy="60" rx="16" ry="9" fill="#0f172a" stroke="#fef3c7" stroke-width="2.5" />
          {/* Resting + flying beanbags */}
          <rect x="86" y="82" width="22" height="14" rx="5" fill="#fb7185" stroke="#ffffff" stroke-width="2" />
          <path d="M40 94 Q78 24 120 56" fill="none" stroke="#e0f2fe" stroke-width="2.5" stroke-dasharray="5 4" />
          <rect x="64" y="42" width="22" height="14" rx="5" transform="rotate(-22 75 49)" fill="#38bdf8" stroke="#ffffff" stroke-width="2" />
        </svg>
      );
    case 'dogfight':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="72" fill="#0ea5e9" />
          <rect x="0" y="72" width="240" height="48" fill="#0369a1" />
          {/* Tropical island & faceted volcano */}
          <ellipse cx="128" cy="92" rx="82" ry="17" fill="#fde68a" />
          <polygon points="90,88 128,58 166,88" fill="#16a34a" />
          <polygon points="128,58 166,88 144,88" fill="#15803d" />
          <polygon points="118,66 128,58 138,66" fill="#78350f" />
          {/* Low-poly faceted clouds */}
          <polygon points="16,28 32,16 52,18 64,28" fill="#ffffff" opacity="0.9" />
          <polygon points="184,28 198,17 216,19 228,28" fill="#ffffff" opacity="0.88" />
          {/* Low-poly 3/4 faceted biplane banking gracefully up-right */}
          <g transform="translate(122,49) rotate(-11)">
            {/* Trailing balloons anchored directly to the tail tip (-44, 1) */}
            <line x1="-44" y1="1" x2="-68" y2="-16" stroke="#f8fafc" stroke-width="1.4" />
            <line x1="-44" y1="1" x2="-82" y2="2" stroke="#f8fafc" stroke-width="1.4" />
            <line x1="-44" y1="1" x2="-66" y2="18" stroke="#f8fafc" stroke-width="1.4" />
            <circle cx="-71" cy="-18" r="7.5" fill="#f43f5e" stroke="#ffffff" stroke-width="1.7" />
            <circle cx="-85" cy="2" r="7.5" fill="#facc15" stroke="#ffffff" stroke-width="1.7" />
            <circle cx="-68" cy="20" r="6.5" fill="#34d399" stroke="#ffffff" stroke-width="1.7" />
            {/* Horizontal tailplane */}
            <polygon points="-46,-2 -34,-8 -24,-2 -36,3" fill="#cbd5e1" stroke="#475569" stroke-width="0.7" />
            {/* Vertical tail fin & rudder */}
            <polygon points="-44,1 -35,-18 -25,-16 -22,-1" fill="#f43f5e" stroke="#ffffff" stroke-width="1" />
            <polygon points="-44,1 -35,-18 -32,0" fill="#e11d48" />
            {/* Far-side lower wing */}
            <polygon points="-10,9 12,7 36,16 14,19" fill="#7dd3fc" stroke="#0369a1" stroke-width="0.8" />
            {/* Landing gear struts & wheel */}
            <line x1="11" y1="9" x2="9" y2="23" stroke="#1e293b" stroke-width="2" />
            <line x1="19" y1="8" x2="11" y2="23" stroke="#1e293b" stroke-width="1.8" />
            <circle cx="9" cy="23" r="4.2" fill="#1e293b" />
            <circle cx="9" cy="23" r="1.6" fill="#e2e8f0" />
            {/* Faceted tapered fuselage */}
            <polygon points="-44,1 4,-9 28,-7 28,2 -32,7" fill="#38bdf8" stroke="#0284c7" stroke-width="0.8" />
            <polygon points="-44,1 28,2 28,9 -34,9" fill="#0284c7" />
            {/* Open cockpit cutout */}
            <polygon points="-14,-7 -2,-8 0,-2 -12,-2" fill="#1e293b" />
            {/* Interplane struts (connecting upper & lower wings cleanly behind cowl) */}
            <line x1="-2" y1="-16" x2="-1" y2="10" stroke="#1e293b" stroke-width="1.8" />
            <line x1="13" y1="-14" x2="14" y2="10" stroke="#1e293b" stroke-width="1.8" />
            {/* Swept upper wing — sits cleanly above fuselage, clear of red nose cowl */}
            <polygon points="-22,-17 6,-26 24,-14 -4,-6" fill="#f8fafc" stroke="#0284c7" stroke-width="1" />
            <polygon points="-22,-17 -4,-6 -8,-3 -25,-14" fill="#e2e8f0" />
            <polygon points="-6,-22 6,-26 14,-20 2,-17" fill="#f43f5e" />
            {/* Distinct radial red nose cowling, golden spinner & dark 2-blade prop */}
            <polygon points="27,-9 37,-7 37,8 27,10" fill="#f43f5e" stroke="#be123c" stroke-width="0.9" />
            <polygon points="37,-4 46,0.5 37,5" fill="#facc15" />
            <polygon points="37,-17 40,0 37,18 34,0" fill="#1e293b" />
          </g>
          {/* Target ring ahead of nose */}
          <circle cx="198" cy="39" r="12" fill="none" stroke="#fef08a" stroke-width="2.4" stroke-dasharray="5 4" />
          <line x1="198" y1="23" x2="198" y2="29" stroke="#fef08a" stroke-width="2" />
          <line x1="198" y1="49" x2="198" y2="55" stroke="#fef08a" stroke-width="2" />
        </svg>
      );
    case 'chefflip':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="84" fill="#fef3c7" />
          <rect x="0" y="84" width="240" height="36" fill="#475569" />
          {/* Stove flame glow */}
          <ellipse cx="110" cy="86" rx="34" ry="7" fill="#f97316" />
          {/* Frying pan */}
          <rect x="64" y="68" width="88" height="16" rx="6" fill="#334155" stroke="#cbd5e1" stroke-width="2.5" />
          <rect x="148" y="66" width="52" height="9" rx="4" transform="rotate(-12 174 70)" fill="#92400e" />
          {/* Flipping golden pancake & motion arcs */}
          <ellipse cx="108" cy="34" rx="28" ry="10" transform="rotate(-18 108 34)" fill="#f59e0b" stroke="#fde68a" stroke-width="3" />
          <path d="M76 58 Q74 36 86 24" fill="none" stroke="#ea580c" stroke-width="2.5" stroke-dasharray="4 3" />
          <path d="M138 22 Q148 40 140 58" fill="none" stroke="#ea580c" stroke-width="2.5" stroke-dasharray="4 3" />
          {/* Sparkles */}
          <circle cx="64" cy="28" r="4" fill="#facc15" />
          <circle cx="156" cy="24" r="3.5" fill="#fb7185" />
          <circle cx="176" cy="40" r="3" fill="#facc15" />
        </svg>
      );
    case 'rafting':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          {/* Sky & snow peaks */}
          <rect x="0" y="0" width="240" height="58" fill="#7dd3fc" />
          <polygon points="10,60 56,18 102,60" fill="#64748b" />
          <polygon points="40,33 56,18 72,33" fill="#f8fafc" />
          <polygon points="136,60 184,14 232,60" fill="#475569" />
          <polygon points="168,30 184,14 200,30" fill="#f8fafc" />
          {/* Canyon banks & curving whitewater river */}
          <rect x="0" y="56" width="240" height="64" fill="#4d7c0f" />
          <path d="M88 56 Q116 84 62 120 L182 120 Q152 84 152 56 Z" fill="#0284c7" />
          <path d="M98 64 Q118 86 84 114" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-dasharray="7 5" />
          <path d="M142 64 Q134 86 156 114" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-dasharray="7 5" />
          {/* Overhead wooden footbridge */}
          <rect x="52" y="48" width="136" height="8" rx="2" fill="#92400e" />
          <rect x="52" y="42" width="136" height="3" fill="#b45309" />
          {/* Slalom gate poles */}
          <line x1="90" y1="68" x2="90" y2="44" stroke="#22c55e" stroke-width="3.5" stroke-linecap="round" />
          <line x1="150" y1="68" x2="150" y2="44" stroke="#facc15" stroke-width="3.5" stroke-linecap="round" />
          {/* River kayak & double paddle */}
          <g transform="translate(120,88) rotate(-8)">
            <ellipse cx="0" cy="0" rx="14" ry="26" fill="#2dd4bf" stroke="#f8fafc" stroke-width="2.5" />
            <ellipse cx="0" cy="0" rx="7" ry="11" fill="#0f172a" />
            <line x1="-28" y1="-4" x2="28" y2="4" stroke="#1e293b" stroke-width="3" stroke-linecap="round" />
            <ellipse cx="-29" cy="-4" rx="7" ry="3.5" fill="#facc15" />
            <ellipse cx="29" cy="4" rx="7" ry="3.5" fill="#f97316" />
          </g>
        </svg>
      );
    case 'sumo':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          {/* Dojo backdrop & koi moat */}
          <rect x="0" y="0" width="240" height="62" fill="#fed7aa" />
          <rect x="0" y="62" width="240" height="58" fill="#0369a1" />
          {/* Back shrine beam & glowing lanterns */}
          <rect x="24" y="16" width="192" height="8" rx="2" fill="#b91c1c" />
          <circle cx="52" cy="30" r="7" fill="#fef08a" stroke="#b91c1c" stroke-width="2" />
          <circle cx="120" cy="30" r="7" fill="#fef08a" stroke="#b91c1c" stroke-width="2" />
          <circle cx="188" cy="30" r="7" fill="#fef08a" stroke="#b91c1c" stroke-width="2" />
          {/* Tilting floating Smash Plate */}
          <g transform="translate(120,82) rotate(-6)">
            <ellipse cx="0" cy="7" rx="76" ry="24" fill="#7c2d12" />
            <ellipse cx="0" cy="0" rx="76" ry="24" fill="#fde68a" stroke="#dc2626" stroke-width="5" />
            <ellipse cx="0" cy="0" rx="20" ry="7" fill="#f97316" />
            {/* Clashing food sumo wrestlers */}
            <circle cx="-26" cy="-12" r="15" fill="#38bdf8" stroke="#f8fafc" stroke-width="2.5" />
            <rect x="-38" y="-8" width="24" height="6" rx="3" fill="#f8fafc" />
            <circle cx="26" cy="-12" r="15" fill="#fb7185" stroke="#f8fafc" stroke-width="2.5" />
            <rect x="14" y="-8" width="24" height="6" rx="3" fill="#f8fafc" />
            {/* Impact starburst */}
            <polygon points="0,-28 4,-18 14,-20 6,-12 13,-4 3,-7 0,2 -3,-7 -13,-4 -6,-12 -14,-20 -4,-18" fill="#fde047" />
          </g>
        </svg>
      );
    case 'jetski':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          {/* Tropical sky & bright sun */}
          <rect x="0" y="0" width="240" height="58" fill="#38bdf8" />
          <circle cx="196" cy="24" r="13" fill="#fef08a" />
          {/* Distant island & lighthouse */}
          <ellipse cx="44" cy="60" rx="38" ry="12" fill="#22c55e" />
          <rect x="28" y="28" width="9" height="26" fill="#f8fafc" />
          <rect x="28" y="34" width="9" height="7" fill="#dc2626" />
          <polygon points="26,28 32.5,20 39,28" fill="#dc2626" />
          {/* Rolling turquoise ocean waves */}
          <rect x="0" y="58" width="240" height="62" fill="#0284c7" />
          <path d="M0 78 Q40 66 80 78 T160 78 T240 78" fill="none" stroke="#bae6fd" stroke-width="3" />
          <path d="M0 100 Q45 88 90 100 T180 100 T240 100" fill="none" stroke="#7dd3fc" stroke-width="2.5" />
          {/* Floating slalom buoys & wave ramp */}
          <polygon points="54,74 62,56 70,74" fill="#ef4444" stroke="#ffffff" stroke-width="1.5" />
          <polygon points="184,74 192,56 200,74" fill="#22c55e" stroke="#ffffff" stroke-width="1.5" />
          <polygon points="86,90 120,76 126,90" fill="#facc15" stroke="#b45309" stroke-width="2" />
          {/* Leaping Jet Ski + splash wake */}
          <g transform="translate(132,62) rotate(-18)">
            <path d="M-28 8 L22 8 L34 -2 L8 -8 L-24 -4 Z" fill="#f8fafc" stroke="#0369a1" stroke-width="2.2" />
            <rect x="-14" y="-8" width="22" height="7" rx="3" fill="#1e293b" />
            <line x1="12" y1="-8" x2="18" y2="-16" stroke="#facc15" stroke-width="3.5" stroke-linecap="round" />
            <circle cx="-4" cy="-16" r="7" fill="#fb7185" stroke="#ffffff" stroke-width="2" />
          </g>
          <path d="M84 96 Q98 86 112 76" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-dasharray="5 4" />
        </svg>
      );
  }
}

/** Crisp flat food character icons (replaces OS emojis across Party Hub & Lobby). */
export function FoodIcon({ id, className = 'w-6 h-6' }: { id: CharacterId; className?: string }) {
  switch (id) {
    case 'pizza':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M16 4 L28 24 C22 28, 10 28, 4 24 Z" fill="#facc15" stroke="#d97706" stroke-width="1.5" stroke-linejoin="round" />
          <path d="M4 23 C10 28, 22 28, 28 23 L26 27 C20 30, 12 30, 6 27 Z" fill="#d97706" />
          <circle cx="16" cy="14" r="2.6" fill="#ef4444" />
          <circle cx="12" cy="21" r="2.4" fill="#ef4444" />
          <circle cx="20" cy="20" r="2.4" fill="#ef4444" />
        </svg>
      );
    case 'burger':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M6 15 C6 7, 26 7, 26 15 Z" fill="#f59e0b" />
          <rect x="4" y="15" width="24" height="3.5" rx="1.5" fill="#22c55e" />
          <rect x="5" y="18.5" width="22" height="4" rx="1.8" fill="#78350f" />
          <path d="M6 22.5 H26 C26 26, 23 27, 16 27 C9 27, 6 26, 6 22.5 Z" fill="#f59e0b" />
          <circle cx="12" cy="11" r="1" fill="#fef3c7" />
          <circle cx="16" cy="9.5" r="1" fill="#fef3c7" />
          <circle cx="20" cy="11" r="1" fill="#fef3c7" />
        </svg>
      );
    case 'nigiri':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <rect x="6" y="14" width="20" height="11" rx="5.5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.4" />
          <path d="M5 16 C5 9, 27 9, 27 16 L25 18 C19 15, 13 15, 7 18 Z" fill="#fb7185" />
          <line x1="10" y1="12" x2="13" y2="16" stroke="#fecdd3" stroke-width="1.4" stroke-linecap="round" />
          <line x1="16" y1="11" x2="19" y2="15" stroke="#fecdd3" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      );
    case 'gyoza':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M4 21 C4 10, 28 10, 28 21 C24 25, 8 25, 4 21 Z" fill="#fde68a" stroke="#d97706" stroke-width="1.6" />
          <path d="M9 14 Q11 10 13 13 Q16 9 19 13 Q21 10 23 14" fill="none" stroke="#d97706" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      );
    case 'carrot':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M16 11 L11 4 M16 11 L16 3 M16 11 L21 4" stroke="#16a34a" stroke-width="3" stroke-linecap="round" />
          <path d="M9 12 C12 9, 20 9, 23 12 L16 29 Z" fill="#f97316" stroke="#c2410c" stroke-width="1.4" stroke-linejoin="round" />
          <line x1="13" y1="16" x2="18" y2="16" stroke="#fdba74" stroke-width="1.5" stroke-linecap="round" />
          <line x1="14" y1="21" x2="17" y2="21" stroke="#fdba74" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      );
    case 'hotdog':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <rect x="4" y="11" width="24" height="12" rx="6" fill="#f59e0b" />
          <rect x="3" y="13.5" width="26" height="7" rx="3.5" fill="#dc2626" />
          <path d="M7 17 Q10 13 13 17 T19 17 T25 17" fill="none" stroke="#fde047" stroke-width="2" stroke-linecap="round" />
        </svg>
      );
    case 'broccoli':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <rect x="13" y="16" width="6" height="12" rx="2" fill="#86efac" stroke="#15803d" stroke-width="1.4" />
          <circle cx="10.5" cy="14" r="5.5" fill="#16a34a" />
          <circle cx="21.5" cy="14" r="5.5" fill="#16a34a" />
          <circle cx="16" cy="9.5" r="6" fill="#22c55e" />
        </svg>
      );
    case 'onigiri':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M16 4 C19 4, 28 20, 27 25 C26 27, 6 27, 5 25 C4 20, 13 4, 16 4 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.6" />
          <rect x="10.5" y="17.5" width="11" height="9" rx="1.5" fill="#1e293b" />
        </svg>
      );
    case 'fries':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <rect x="8.5" y="6" width="3.2" height="12" rx="1" fill="#facc15" stroke="#ca8a04" stroke-width="0.9" />
          <rect x="13" y="4" width="3.2" height="14" rx="1" fill="#fde047" stroke="#ca8a04" stroke-width="0.9" />
          <rect x="17.5" y="6" width="3.2" height="12" rx="1" fill="#facc15" stroke="#ca8a04" stroke-width="0.9" />
          <rect x="21" y="9" width="3" height="9" rx="1" fill="#fde047" stroke="#ca8a04" stroke-width="0.9" />
          <polygon points="6,14 26,14 23,28 9,28" fill="#ef4444" stroke="#b91c1c" stroke-width="1.3" stroke-linejoin="round" />
          <path d="M12 20 Q16 24 20 20" fill="none" stroke="#facc15" stroke-width="2" stroke-linecap="round" />
        </svg>
      );
    case 'soda':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M18 10 L21 4 L25 4" fill="none" stroke="#f43f5e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          <polygon points="9,12 23,12 20.5,28 11.5,28" fill="#ef4444" stroke="#b91c1c" stroke-width="1.2" />
          <rect x="10.5" y="17" width="11" height="4.5" fill="#ffffff" />
          <rect x="7.5" y="9.5" width="17" height="3.2" rx="1.6" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2" />
        </svg>
      );
    case 'bacon':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M6 23 C8 16, 12 20, 15 12 C18 4, 22 9, 26 6 L28 11 C24 14, 20 9, 17 17 C14 25, 10 21, 8 28 Z" fill="#dc2626" />
          <path d="M7 25.5 C9 18.5, 13 22.5, 16 14.5 C19 6.5, 23 11.5, 27 8.5" fill="none" stroke="#fecdd3" stroke-width="2.6" stroke-linecap="round" />
        </svg>
      );
    case 'tomato':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <circle cx="16" cy="18" r="10.5" fill="#ef4444" stroke="#b91c1c" stroke-width="1.4" />
          <path d="M16 7 L13 11 L16 10 L19 11 Z" fill="#16a34a" />
          <line x1="16" y1="7" x2="16" y2="4" stroke="#15803d" stroke-width="2" stroke-linecap="round" />
          <circle cx="12" cy="15" r="2.2" fill="#fca5a5" opacity="0.7" />
        </svg>
      );
    case 'toast':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <rect x="4" y="6" width="24" height="21" rx="5" fill="#b45309" />
          <rect x="7" y="9" width="18" height="15" rx="3" fill="#f5deb3" />
          <rect x="3" y="13" width="26" height="4.5" rx="2" fill="#fb7185" />
          <polygon points="4,17 28,16 26,22 22,19 8,21" fill="#facc15" />
        </svg>
      );
    case 'strawberry':
      return (
        <svg viewBox="0 0 32 32" class={className}>
          <path d="M16 28 C8 25, 6 15, 9 11 C12 8, 20 8, 23 11 C26 15, 24 25, 16 28 Z" fill="#ef4444" stroke="#b91c1c" stroke-width="1.3" />
          <path d="M16 10 L10 6 L13 10 L16 5 L19 10 L22 6 Z" fill="#22c55e" />
          <circle cx="12" cy="15" r="1.2" fill="#fde047" />
          <circle cx="16" cy="17" r="1.2" fill="#fde047" />
          <circle cx="20" cy="15" r="1.2" fill="#fde047" />
          <circle cx="14" cy="21" r="1.2" fill="#fde047" />
          <circle cx="18" cy="21" r="1.2" fill="#fde047" />
        </svg>
      );
  }
}

/** Tiny flat vector sport badge icons for leaderboard per-game win chips. */
export function SportMiniIcon({ id, className = 'w-3 h-3' }: { id: MinigameId; className?: string }) {
  switch (id) {
    case 'bowling':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#0ea5e9" />
          <circle cx="8" cy="7" r="1.2" fill="#0f172a" />
          <circle cx="12" cy="7" r="1.2" fill="#0f172a" />
          <circle cx="10" cy="10.2" r="1.2" fill="#0f172a" />
        </svg>
      );
    case 'chambara':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <line x1="3" y1="17" x2="17" y2="3" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
          <line x1="17" y1="17" x2="3" y2="3" stroke="#e11d48" stroke-width="3" stroke-linecap="round" />
        </svg>
      );
    case 'darts':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#e11d48" />
          <circle cx="10" cy="10" r="5" fill="#f8fafc" />
          <circle cx="10" cy="10" r="2.5" fill="#16a34a" />
        </svg>
      );
    case 'pingpong':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="9" cy="8" r="6" fill="#ef4444" />
          <rect x="11" y="12" width="3.5" height="6" rx="1.5" transform="rotate(-35 12.7 15)" fill="#b45309" />
          <circle cx="15.5" cy="6" r="2.4" fill="#facc15" />
        </svg>
      );
    case 'tennis':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#84cc16" stroke="#3f6212" stroke-width="1" />
          <path d="M4 5 A7 7 0 0 1 4 15 M16 5 A7 7 0 0 0 16 15" fill="none" stroke="#ffffff" stroke-width="1.6" />
        </svg>
      );
    case 'airhockey':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <rect x="2" y="4" width="16" height="12" rx="3" fill="#0891b2" />
          <circle cx="7" cy="10" r="2.6" fill="#f8fafc" />
          <circle cx="13" cy="10" r="2.4" fill="#fde047" />
        </svg>
      );
    case 'clayshooting':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="10" rx="8" ry="4" fill="#f97316" />
          <circle cx="10" cy="10" r="5" fill="none" stroke="#0f172a" stroke-width="1.4" />
        </svg>
      );
    case 'archery':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#0ea5e9" />
          <circle cx="10" cy="10" r="5" fill="#ef4444" />
          <circle cx="10" cy="10" r="2.4" fill="#facc15" />
        </svg>
      );
    case 'golf':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="15.5" rx="7" ry="2.6" fill="#22c55e" />
          <line x1="9" y1="15" x2="9" y2="3" stroke="#475569" stroke-width="2" />
          <polygon points="9,3 17,6.5 9,10" fill="#ef4444" />
        </svg>
      );
    case 'boxing':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="9" r="6.5" fill="#ef4444" />
          <rect x="6" y="13.5" width="8" height="4" rx="1.5" fill="#991b1b" />
        </svg>
      );
    case 'frisbee':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="10" rx="8.5" ry="4" transform="rotate(-18 10 10)" fill="#06b6d4" />
          <ellipse cx="10" cy="9" rx="4.5" ry="1.8" transform="rotate(-18 10 9)" fill="#fde047" />
        </svg>
      );
    case 'baseball':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2" />
          <path d="M5 4 C8 8, 8 12, 5 16 M15 4 C12 8, 12 12, 15 16" fill="none" stroke="#ef4444" stroke-width="1.5" />
        </svg>
      );
    case 'basketball':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="10" r="8" fill="#f97316" stroke="#9a3412" stroke-width="1.2" />
          <path d="M2 10 H18 M10 2 V18" stroke="#9a3412" stroke-width="1.4" />
        </svg>
      );
    case 'curling':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="12" rx="8" ry="5" fill="#64748b" />
          <rect x="6.5" y="5" width="7" height="3.5" rx="1.6" fill="#ef4444" />
        </svg>
      );
    case 'shuffleboard':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="11" rx="8" ry="5" fill="#9333ea" />
          <ellipse cx="10" cy="9.5" rx="5.5" ry="3" fill="#c084fc" />
        </svg>
      );
    case 'cornhole':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <polygon points="5,3 15,3 18,17 2,17" fill="#d97706" />
          <circle cx="10" cy="7.5" r="2.6" fill="#0f172a" />
          <rect x="6" y="12" width="5.5" height="3.5" rx="1.2" fill="#38bdf8" />
        </svg>
      );
    case 'dogfight':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <g transform="translate(10,10.5) rotate(-32)">
            <polygon points="0,-8 2,-2 1.6,7 -1.6,7 -2,-2" fill="#0284c7" />
            <polygon points="-8,0 0,-3 8,0 7,2.4 -7,2.4" fill="#38bdf8" />
            <polygon points="-3.6,6 0,4.5 3.6,6 3,7.5 -3,7.5" fill="#f43f5e" />
          </g>
          <circle cx="3.8" cy="14.5" r="2.1" fill="#facc15" />
        </svg>
      );
    case 'chefflip':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <rect x="2" y="11" width="11" height="4" rx="2" fill="#334155" />
          <line x1="12" y1="12.5" x2="18.5" y2="10.5" stroke="#92400e" stroke-width="2.4" stroke-linecap="round" />
          <ellipse cx="7.5" cy="6.5" rx="5" ry="2.2" transform="rotate(-16 7.5 6.5)" fill="#f59e0b" />
        </svg>
      );
    case 'rafting':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <ellipse cx="10" cy="10" rx="4" ry="8" fill="#14b8a6" />
          <line x1="2" y1="8" x2="18" y2="12" stroke="#1e293b" stroke-width="2" stroke-linecap="round" />
          <circle cx="2.5" cy="8" r="2" fill="#facc15" />
          <circle cx="17.5" cy="12" r="2" fill="#f97316" />
        </svg>
      );
    case 'sumo':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <circle cx="10" cy="11" r="7.5" fill="#fde68a" stroke="#dc2626" stroke-width="2.2" />
          <circle cx="7.2" cy="10" r="2.6" fill="#38bdf8" />
          <circle cx="12.8" cy="10" r="2.6" fill="#fb7185" />
        </svg>
      );
    case 'jetski':
      return (
        <svg viewBox="0 0 20 20" class={className}>
          <path d="M2 13 L15 13 L18 8 L10 6 L3 9 Z" fill="#38bdf8" />
          <path d="M2 16 Q6 14 10 16 T18 16" fill="none" stroke="#bae6fd" stroke-width="1.8" />
        </svg>
      );
  }
}

export const Logo = () => (
  <span class="sticker px-3 py-1 bg-ketchup text-paper font-display text-xl leading-none">AirSports</span>
);

export function CrownIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" class={className}>
      <path
        d="M2 15 L4 6 L8.5 10.5 L10 4 L11.5 10.5 L16 6 L18 15 Z"
        fill="#facc15"
        stroke="#b45309"
        stroke-width="1.3"
        stroke-linejoin="round"
      />
      <rect x="3" y="14.5" width="14" height="2.6" rx="1" fill="#eab308" stroke="#b45309" stroke-width="1.1" />
    </svg>
  );
}

export function TrophyIcon({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" class={className}>
      <path d="M5 3 H15 V8 C15 11.5, 12.8 13.5, 10 13.5 C7.2 13.5, 5 11.5, 5 8 Z" fill="#f59e0b" />
      <rect x="8.5" y="13" width="3" height="3.2" fill="#d97706" />
      <rect x="6" y="15.8" width="8" height="2.2" rx="1" fill="#b45309" />
    </svg>
  );
}

export function PointerIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" class={className}>
      <path
        d="M8 10 V3.5 C8 2.4, 9.8 2.4, 9.8 3.5 V8.5 H11.5 C12.4 8.5, 13.1 9.1, 13.3 9.9 H14.5 C15.4 9.9, 16.2 10.6, 16.2 11.6 V13.5 C16.2 16, 14.3 18, 11.8 18 H9.5 C7.5 18, 6.2 17, 5.4 15.2 L3.5 11.5 C3.1 10.6, 4.1 9.7, 5 10.3 L8 12.2 Z"
        fill="#ffffff"
        stroke="#0284c7"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function ChevronLeftIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" class={className}>
      <path
        d="M12.8 4.2 L6.5 10 L12.8 15.8"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function ChevronRightIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" class={className}>
      <path
        d="M7.2 4.2 L13.5 10 L7.2 15.8"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}
