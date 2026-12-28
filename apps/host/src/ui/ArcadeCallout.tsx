export type CalloutTheme = 'gold' | 'sunset' | 'emerald' | 'sky' | 'rose' | 'violet' | 'slate';

export interface ArcadeCalloutProps {
  text: string;
  accent?: string;
  subtitle?: string;
  theme?: CalloutTheme;
  size?: 'md' | 'lg';
  className?: string;
}

interface ThemePalette {
  gradient: string;
  accent: string;
  dropShadow: string;
  streak: string;
}

const CALLOUT_THEMES: Record<CalloutTheme, ThemePalette> = {
  gold: {
    gradient: 'bg-gradient-to-b from-white via-yellow-200 to-amber-400',
    accent: 'text-yellow-300',
    dropShadow: 'drop-shadow(0 4px 0 rgba(120,53,15,0.92)) drop-shadow(0 0 26px rgba(250,204,21,0.75))',
    streak: 'bg-gradient-to-r from-transparent via-yellow-300 to-transparent shadow-[0_0_14px_rgba(250,204,21,0.9)]',
  },
  sunset: {
    gradient: 'bg-gradient-to-b from-white via-amber-100 to-orange-400',
    accent: 'text-amber-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(15,23,42,0.88)) drop-shadow(0 0 22px rgba(251,146,60,0.68))',
    streak: 'bg-gradient-to-r from-transparent via-orange-300 to-transparent shadow-[0_0_12px_rgba(251,146,60,0.8)]',
  },
  emerald: {
    gradient: 'bg-gradient-to-b from-white via-emerald-200 to-teal-400',
    accent: 'text-emerald-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(6,78,59,0.92)) drop-shadow(0 0 24px rgba(52,211,153,0.72))',
    streak: 'bg-gradient-to-r from-transparent via-emerald-300 to-transparent shadow-[0_0_14px_rgba(52,211,153,0.85)]',
  },
  sky: {
    gradient: 'bg-gradient-to-b from-white via-sky-200 to-cyan-400',
    accent: 'text-sky-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(12,74,110,0.92)) drop-shadow(0 0 24px rgba(56,189,248,0.72))',
    streak: 'bg-gradient-to-r from-transparent via-sky-300 to-transparent shadow-[0_0_14px_rgba(56,189,248,0.85)]',
  },
  rose: {
    gradient: 'bg-gradient-to-b from-white via-rose-200 to-pink-500',
    accent: 'text-rose-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(76,5,25,0.92)) drop-shadow(0 0 24px rgba(244,63,94,0.75))',
    streak: 'bg-gradient-to-r from-transparent via-rose-400 to-transparent shadow-[0_0_14px_rgba(244,63,94,0.85)]',
  },
  violet: {
    gradient: 'bg-gradient-to-b from-white via-fuchsia-200 to-purple-400',
    accent: 'text-fuchsia-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(59,7,100,0.92)) drop-shadow(0 0 24px rgba(192,132,252,0.75))',
    streak: 'bg-gradient-to-r from-transparent via-fuchsia-300 to-transparent shadow-[0_0_14px_rgba(192,132,252,0.85)]',
  },
  slate: {
    gradient: 'bg-gradient-to-b from-white via-slate-200 to-slate-400',
    accent: 'text-slate-200',
    dropShadow: 'drop-shadow(0 4px 0 rgba(15,23,42,0.92)) drop-shadow(0 0 18px rgba(148,163,184,0.55))',
    streak: 'bg-gradient-to-r from-transparent via-slate-300 to-transparent shadow-[0_0_10px_rgba(148,163,184,0.7)]',
  },
};

/**
 * Shared boxless arcade-sports floating typography used across all 12 sport HUDs.
 * No rounded box, border, or backdrop fill — pure glowing gradient text with sharp shadow & streak.
 */
export function ArcadeCallout(props: ArcadeCalloutProps) {
  const {
    text,
    accent,
    subtitle,
    theme = 'sunset',
    size = 'lg',
    className = 'self-center mt-3 mb-auto',
  } = props;
  const pal = CALLOUT_THEMES[theme];
  const textSize = size === 'lg' ? 'text-4xl sm:text-6xl' : 'text-3xl sm:text-5xl';
  const accentSize = size === 'lg' ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl';
  const streakWidth = size === 'lg' ? 'w-40' : 'w-32';

  return (
    <div
      key={text}
      class={`pointer-events-none select-none animate-swish-callout flex flex-col items-center text-center ${className}`}
    >
      <div class="flex flex-wrap items-baseline justify-center gap-2.5 max-w-3xl leading-none">
        <span
          class={`${textSize} font-black uppercase tracking-tight bg-clip-text text-transparent ${pal.gradient}`}
          style={{ filter: pal.dropShadow }}
        >
          {text}
        </span>
        {accent && (
          <span
            class={`${accentSize} font-black ${pal.accent}`}
            style={{ filter: 'drop-shadow(0 3px 0 rgba(15,23,42,0.88))' }}
          >
            {accent}
          </span>
        )}
      </div>
      <div class={`mt-1.5 h-[3px] ${streakWidth} rounded-full ${pal.streak}`} />
      {subtitle && (
        <div
          class="mt-1 text-xs sm:text-sm font-black uppercase tracking-[0.22em] text-white"
          style={{ textShadow: '0 2px 6px rgba(15,23,42,0.95), 0 1px 0 rgba(15,23,42,0.95)' }}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
}
