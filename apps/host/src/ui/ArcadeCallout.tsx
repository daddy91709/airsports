export type CalloutTheme = 'gold' | 'sunset' | 'emerald' | 'sky' | 'rose' | 'violet' | 'slate';

export interface ArcadeCalloutProps {
  text: string;
  accent?: string;
  subtitle?: string;
  theme?: CalloutTheme;
  size?: 'md' | 'lg';
  className?: string;
}

const CALLOUT_THEMES: Record<CalloutTheme, { text: string; streak: string }> = {
  gold: { text: 'text-mustard', streak: 'bg-mustard' },
  sunset: { text: 'text-orange-300', streak: 'bg-orange-400' },
  emerald: { text: 'text-emerald-300', streak: 'bg-emerald-400' },
  sky: { text: 'text-sky-300', streak: 'bg-sky-400' },
  rose: { text: 'text-rose-400', streak: 'bg-rose-500' },
  violet: { text: 'text-fuchsia-300', streak: 'bg-fuchsia-400' },
  slate: { text: 'text-slate-200', streak: 'bg-slate-300' },
};

/** Boxless floating lettering shared by every sport HUD: solid colour, inked outline and a streak. */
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
        <span class={`callout-ink font-display uppercase ${textSize} ${pal.text}`}>{text}</span>
        {accent && <span class={`callout-ink font-display text-white ${accentSize}`}>{accent}</span>}
      </div>
      <div class={`mt-2.5 h-1.5 border-2 border-ink box-content ${streakWidth} ${pal.streak}`} />
      {subtitle && (
        <div class="callout-ink mt-2 font-display text-sm sm:text-base uppercase tracking-wider text-white">
          {subtitle}
        </div>
      )}
    </div>
  );
}
