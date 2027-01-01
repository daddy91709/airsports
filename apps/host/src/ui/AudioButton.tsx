import type { AudioLevel } from '../audio/AudioEngine.js';

const LABELS: Record<AudioLevel, string> = {
  all: 'Audio: ON',
  effects: 'Audio: No music',
  off: 'Audio: OFF',
};

/** Cycles through music and effects, effects only, silence. */
export function AudioButton(props: { level: AudioLevel; onClick: () => void; class: string }) {
  return (
    <button type="button" onClick={props.onClick} class={props.class}>
      {LABELS[props.level]}
    </button>
  );
}
