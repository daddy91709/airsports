import { clamp, type MinigameId } from '@airsports/protocol';
import { MusicPlayer } from './MusicPlayer.js';
import { SPORT_TRACK, type TrackId } from './tracks.js';

/** `effects` silences the music and keeps the sounds of the game. */
export type AudioLevel = 'all' | 'effects' | 'off';

const NEXT_LEVEL: Record<AudioLevel, AudioLevel> = { all: 'effects', effects: 'off', off: 'all' };
const STORAGE_KEY = 'airsports_audio';

function savedLevel(): AudioLevel {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'effects' || saved === 'off') return saved;
  } catch {
    // Storage disabled: start with everything on
  }
  return 'all';
}

function saveLevel(level: AudioLevel): void {
  try {
    localStorage.setItem(STORAGE_KEY, level);
  } catch {
    // Storage disabled: the choice lasts until the page is closed
  }
}

/**
 * Procedural Web Audio API engine for AirSports Bowling.
 * Zero external audio files required: synthesizes rolling wood rumble,
 * impulse-driven maple pin clatter, gutter thuds, and celebratory chords.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private level: AudioLevel = savedLevel();
  private music: MusicPlayer | null = null;
  private soundtrack: { track: TrackId; crowd: boolean } = { track: 'lobby', crowd: false };
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous rolling sound nodes
  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private lastPinSoundTime = 0;

  private get muted(): boolean {
    return this.level === 'off';
  }

  public get audioLevel(): AudioLevel {
    return this.level;
  }

  /** Everything on, then effects only, then silence. */
  public cycleLevel(): AudioLevel {
    this.level = NEXT_LEVEL[this.level];
    saveLevel(this.level);
    this.syncMusic();
    if (this.rollGain && this.ctx) {
      this.rollGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    return this.level;
  }

  /** Music and crowd of the lobby, the hub or the end of a match. */
  public playSoundtrack(track: TrackId, crowd = false): void {
    this.soundtrack = { track, crowd };
    this.syncMusic();
  }

  public playSportSoundtrack(sport: MinigameId): void {
    this.playSoundtrack(SPORT_TRACK[sport], true);
  }

  /** Renders in advance what the match will need. */
  public prepareSportSoundtrack(sport: MinigameId): void {
    if (this.level !== 'all') return;
    for (const loop of [SPORT_TRACK[sport], 'victory', 'crowd'] as const) {
      void this.music?.prepare(loop);
    }
  }

  public playVictory(): void {
    this.playSoundtrack('victory', true);
    if (this.level === 'all') this.music?.cheer();
  }

  private syncMusic(): void {
    const on = this.level === 'all';
    void this.music?.play(on ? this.soundtrack.track : null);
    void this.music?.setCrowd(on && this.soundtrack.crowd);
  }

  public unlock(): void {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      try {
        this.ctx = new Ctx();
        this.buildNoiseBuffer();
        this.initRollingLoop();
        this.music = new MusicPlayer(this.ctx);
        this.syncMusic();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
      void this.ctx.resume();
    }
  }

  /** The TV home screen or another tab must not keep hearing the game. */
  public setPaused(paused: boolean): void {
    void (paused ? this.ctx?.suspend() : this.ctx?.resume());
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm pink/brown-ish filtered noise for wood lane rolling
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.06 * white) / 1.06;
      data[i] = clamp(last * 3.2, -1, 1);
    }
    this.noiseBuffer = buffer;
  }

  private initRollingLoop(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 110;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.rollSource = src;
    this.rollFilter = filter;
    this.rollGain = gain;
  }

  public updateRollSound(speedMps: number, onLane: boolean, inGutter: boolean): void {
    if (!this.ctx || !this.rollGain || !this.rollFilter || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (this.muted || (!onLane && !inGutter) || speedMps < 0.4) {
      this.rollGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const norm = clamp(speedMps / 10.5, 0, 1);
    const targetGain = inGutter ? norm * 0.14 : norm * 0.22;
    const targetFreq = inGutter ? 75 + norm * 65 : 95 + norm * 165;
    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.04);
    this.rollFilter.frequency.setTargetAtTime(targetFreq, now, 0.05);
  }

  public playLaunch(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.12);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playPinImpact(impulse: number, isBallHit: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Voice throttle so 10-pin explosion stays crisp without clipping
    if (now - this.lastPinSoundTime < 0.018) return;
    this.lastPinSoundTime = now;

    const intensity = clamp(impulse / 9, 0.12, 1);
    const baseFreq = isBallHit ? 620 + Math.random() * 260 : 880 + Math.random() * 440;

    // 1. Woody maple crack transient (two detuned triangle harmonics)
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, now + 0.09);
    osc2.frequency.setValueAtTime(baseFreq * 1.48, now);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 0.95, now + 0.07);

    const vol = (isBallHit ? 0.24 : 0.16) * intensity;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.ctx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.12);
    osc2.stop(now + 0.12);

    // 2. Short noise click for hard plastic-coated wood slap
    if (this.noiseBuffer) {
      const click = this.ctx.createBufferSource();
      click.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800 + Math.random() * 800;
      hp.Q.value = 2.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.7, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
      click.connect(hp);
      hp.connect(ng);
      ng.connect(this.ctx.destination);
      click.start(now, Math.random() * 1.2, 0.05);
    }
  }

  public playGutter(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [260, 220, 175];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.12;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, t0 + 0.11);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.13);
    });
  }

  public playStrike(streakLevel = 1): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const chord =
      streakLevel >= 3
        ? [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51, 1567.98] // Turkey extra sparkle
        : streakLevel === 2
          ? [523.25, 659.25, 783.99, 1046.5, 1318.51] // Double strike lift
          : [523.25, 659.25, 783.99, 1046.5, 1174.66]; // C5 E5 G5 C6 D6
    chord.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      const t0 = now + i * 0.05;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.12, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.58);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
  }

  public playSpare(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + i * 0.06;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.38);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    });
  }

  public playSplit(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Playful suspenseful tritone sting (E4 -> Bb3)
    const tones = [
      { freq: 329.63, delay: 0, dur: 0.18 },
      { freq: 233.08, delay: 0.14, dur: 0.32 },
    ];
    for (const tone of tones) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      const t0 = now + tone.delay;
      osc.frequency.setValueAtTime(tone.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(tone.freq * 0.94, t0 + tone.dur);
      gain.gain.setValueAtTime(0.09, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + tone.dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + tone.dur + 0.02);
    }
  }

  public playSplitSpare(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Heroic triumphant rising fanfare for converting a split
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i >= 4 ? 'triangle' : 'sine';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.13, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.62);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.65);
    });
  }

  public playPinsetterSweep(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Soft mechanical servo hum + rake sweep whoosh
    const servo = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    servo.type = 'triangle';
    servo.frequency.setValueAtTime(118, now);
    servo.frequency.linearRampToValueAtTime(92, now + 0.55);
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.045, now + 0.08);
    sGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.62);
    servo.connect(sGain);
    sGain.connect(this.ctx.destination);
    servo.start(now);
    servo.stop(now + 0.65);

    if (this.noiseBuffer) {
      const whoosh = this.ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(620, now + 0.25);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.6);
      bp.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.06, now + 0.14);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.64);
      whoosh.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.ctx.destination);
      whoosh.start(now, 0.1, 0.65);
    }
  }

  public playPinsetterSet(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Crisp wooden pin-rack set-down double clack
    const hits = [
      { delay: 0, freq: 240, vol: 0.09 },
      { delay: 0.035, freq: 310, vol: 0.065 },
    ];
    for (const h of hits) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + h.delay;
      osc.frequency.setValueAtTime(h.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(h.freq * 0.48, t0 + 0.09);
      gain.gain.setValueAtTime(h.vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.1);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.12);
    }
  }

  public playUiHover(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.045);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playUiVote(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 crisp selection chime
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.09, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.17);
    });
  }

  public playCountdownTick(sec: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(sec <= 1 ? 1046.5 : 523.25 + (5 - sec) * 55, now);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playGameLaunch(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5]; // Bright C major fanfare
    chord.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.085, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  public playDartThrow(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(2400, now + 0.09);
      bp.Q.value = 1.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, 0.2, 0.14);
    }
  }

  public playDartThud(isBullseye: boolean, isTriple: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.075);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    if (isBullseye) {
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      chord.forEach((f, i) => {
        if (!this.ctx) return;
        const o = this.ctx.createOscillator();
        const gn = this.ctx.createGain();
        o.type = 'triangle';
        const t0 = now + 0.04 + i * 0.055;
        o.frequency.setValueAtTime(f, t0);
        gn.gain.setValueAtTime(0.09, t0);
        gn.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
        o.connect(gn);
        gn.connect(this.ctx.destination);
        o.start(t0);
        o.stop(t0 + 0.36);
      });
    } else if (isTriple) {
      [587.33, 880, 1174.66].forEach((f, i) => {
        if (!this.ctx) return;
        const o = this.ctx.createOscillator();
        const gn = this.ctx.createGain();
        o.type = 'sine';
        const t0 = now + 0.03 + i * 0.05;
        o.frequency.setValueAtTime(f, t0);
        gn.gain.setValueAtTime(0.075, t0);
        gn.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.2);
        o.connect(gn);
        gn.connect(this.ctx.destination);
        o.start(t0);
        o.stop(t0 + 0.22);
      });
    }
  }

  public playGolfPutt(power: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const p = clamp(power, 0.15, 1);
    osc.frequency.setValueAtTime(240 + p * 180, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
    g.gain.setValueAtTime(0.14 + p * 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.07);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playGolfBounce(speed: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const vol = clamp(speed / 6, 0.06, 0.18);
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.05);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playGolfCup(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Crisp plastic-cup rattle + happy victory chime
    [190, 250, 210].forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const gn = this.ctx.createGain();
      o.type = 'triangle';
      const t0 = now + i * 0.055;
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.6, t0 + 0.05);
      gn.gain.setValueAtTime(0.12, t0);
      gn.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.06);
      o.connect(gn);
      gn.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.07);
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const gn = this.ctx.createGain();
      o.type = 'sine';
      const t0 = now + 0.14 + i * 0.06;
      o.frequency.setValueAtTime(f, t0);
      gn.gain.setValueAtTime(0.085, t0);
      gn.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.3);
      o.connect(gn);
      gn.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.32);
    });
  }

  public playWaterSplash(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(650, now);
      lp.frequency.exponentialRampToValueAtTime(180, now + 0.32);
      lp.Q.value = 1.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, 0.1, 0.38);
    }
  }

  public playBowDraw(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(95, now);
    o.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0008, now);
    g.gain.linearRampToValueAtTime(0.07, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.22);
  }

  public playArrowLoose(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(210, now);
    o.frequency.exponentialRampToValueAtTime(68, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.18);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.frequency.exponentialRampToValueAtTime(750, now + 0.2);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.11, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, 0.05, 0.24);
    }
  }

  public playArrowThud(score: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(score >= 9 ? 165 : 120, now);
    o.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.12);

    if (score >= 9) {
      const notes = score === 10 ? [587.33, 880, 1174.66] : [523.25, 783.99];
      notes.forEach((freq, i) => {
        const ch = this.ctx!.createOscillator();
        ch.type = 'triangle';
        ch.frequency.value = freq;
        const cg = this.ctx!.createGain();
        const t0 = now + 0.04 + i * 0.055;
        cg.gain.setValueAtTime(0.0008, t0);
        cg.gain.linearRampToValueAtTime(0.11, t0 + 0.015);
        cg.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
        ch.connect(cg);
        cg.connect(this.ctx!.destination);
        ch.start(t0);
        ch.stop(t0 + 0.36);
      });
    }
  }

  public playBasketballShoot(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, now);
    o.frequency.exponentialRampToValueAtTime(320, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.18);
  }

  public playRimClank(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [320, 485].forEach((freq) => {
      const o = this.ctx!.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, now);
      o.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.18);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
      o.connect(g);
      g.connect(this.ctx!.destination);
      o.start(now);
      o.stop(now + 0.22);
    });
  }

  public playSwish(isMoney: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, now);
      bp.frequency.exponentialRampToValueAtTime(1100, now + 0.24);
      bp.Q.value = 1.4;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, 0.04, 0.28);
    }
    const notes = isMoney ? [587.33, 739.99, 880, 1174.66] : [523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      const t0 = now + 0.05 + i * 0.055;
      g.gain.setValueAtTime(0.0008, t0);
      g.gain.linearRampToValueAtTime(0.12, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
      o.connect(g);
      g.connect(this.ctx!.destination);
      o.start(t0);
      o.stop(t0 + 0.36);
    });
  }

  public playSwordWhoosh(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.14);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.16, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, 0.02, 0.18);
    }
  }

  public playSwordHit(isCounter: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(isCounter ? 290 : 210, now);
    o.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    g.gain.setValueAtTime(isCounter ? 0.3 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.19);
  }

  public playSwordClash(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [820, 1290, 1980].forEach((f, idx) => {
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = idx === 0 ? 'square' : 'triangle';
      o.frequency.setValueAtTime(f, now);
      o.frequency.exponentialRampToValueAtTime(f * 0.85, now + 0.18);
      g.gain.setValueAtTime(0.085, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
      o.connect(g);
      g.connect(this.ctx!.destination);
      o.start(now);
      o.stop(now + 0.22);
    });
  }

  public playChambaraSplash(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(320, now + 0.52);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.56);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, 0.05, 0.58);
    }
    const drum = this.ctx.createOscillator();
    const dg = this.ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(118, now + 0.06);
    drum.frequency.exponentialRampToValueAtTime(48, now + 0.34);
    dg.gain.setValueAtTime(0.26, now + 0.06);
    dg.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);
    drum.connect(dg);
    dg.connect(this.ctx.destination);
    drum.start(now + 0.06);
    drum.stop(now + 0.4);
  }

  public playBatCrack(isHomeRun: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(isHomeRun ? 620 : 420, now);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.09);
    g.gain.setValueAtTime(isHomeRun ? 0.34 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.12);
    if (isHomeRun) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        const osc = this.ctx!.createOscillator();
        const gn = this.ctx!.createGain();
        osc.type = 'triangle';
        const t0 = now + 0.08 + i * 0.065;
        osc.frequency.setValueAtTime(f, t0);
        gn.gain.setValueAtTime(0.1, t0);
        gn.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.38);
        osc.connect(gn);
        gn.connect(this.ctx!.destination);
        osc.start(t0);
        osc.stop(t0 + 0.4);
      });
    }
  }

  public playStoneClack(impulse = 1): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1180, now);
    o.frequency.exponentialRampToValueAtTime(340, now + 0.06);
    g.gain.setValueAtTime(Math.min(0.28, 0.1 + impulse * 0.07), now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.09);
  }

  public playIceSweep(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, 0.02, 0.14);
  }

  public playBellDing(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [987.77, 1975.5, 2960].forEach((f, idx) => {
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(idx === 0 ? 0.16 : 0.06, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
      o.connect(g);
      g.connect(this.ctx!.destination);
      o.start(now);
      o.stop(now + 0.68);
    });
  }

  public playPunchImpact(isHeavy: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(isHeavy ? 175 : 135, now);
    o.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    g.gain.setValueAtTime(isHeavy ? 0.34 : 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.18);
  }

  public playPingPongPop(isBounce: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(isBounce ? 1120 : 780, now);
    o.frequency.exponentialRampToValueAtTime(isBounce ? 520 : 320, now + 0.045);
    g.gain.setValueAtTime(isBounce ? 0.14 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.06);
  }

  public playRingShrink(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(115, now);
    o.frequency.exponentialRampToValueAtTime(42, now + 0.42);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.46);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.48);
  }

  public playAirHockeyClack(heavy: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(heavy ? 640 : 480, now);
    o.frequency.exponentialRampToValueAtTime(140, now + 0.055);
    g.gain.setValueAtTime(heavy ? 0.28 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.07);
  }

  public playGoalHorn(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const freq of [196, 246.94, 293.66]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.56);
    }
  }

  public playTennisHit(kind: 'forehand' | 'backhand' | 'lob' | 'smash'): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = kind === 'smash' ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(kind === 'smash' ? 420 : kind === 'lob' ? 290 : 340, now);
    o.frequency.exponentialRampToValueAtTime(95, now + (kind === 'smash' ? 0.11 : 0.08));
    g.gain.setValueAtTime(kind === 'smash' ? 0.28 : 0.20, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.13);
  }

  public playTrapLaunch(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, now);
    o.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.10);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.11);
  }

  public playShotgunBlast(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(260, now + 0.22);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, 0, 0.28);
    }
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(155, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    tg.gain.setValueAtTime(0.28, now);
    tg.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    thump.connect(tg);
    tg.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.18);
  }

  public playClayShatter(isGold: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = isGold ? [784, 1046.5, 1318.5] : [587.33, 880];
    notes.forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = isGold ? 'triangle' : 'sine';
      const t0 = now + i * 0.04;
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.85, t0 + 0.14);
      g.gain.setValueAtTime(isGold ? 0.12 : 0.09, t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.16);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.18);
    });
  }

  public playBagThud(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, now);
    o.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.12);
  }

  public playCornholeSink(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t0 = now + i * 0.06;
      o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.2);
    });
  }

  public playPlaneLaser(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(760, now);
    o.frequency.exponentialRampToValueAtTime(220, now + 0.07);
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.08);
  }

  public playBalloonPop(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, now);
    o.frequency.exponentialRampToValueAtTime(60, now + 0.14);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.17);
  }

  public playPanFlip(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(260, now);
    o.frequency.exponentialRampToValueAtTime(520, now + 0.12);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.14);
  }

  public playPanCatch(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(587.33, now);
    o.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    g.gain.setValueAtTime(0.10, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.13);
  }

  public playDishServed(): void {
    this.playCornholeSink();
  }

  public playBoxingBeat(beatIndex: number, rushActive: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const step = beatIndex % 4;
    const bassFreqs = [65.41, 77.78, 87.31, 98.0]; // C2, Eb2, F2, G2

    if (step === 0 || step === 2) {
      // Punchy kick drum
      const kick = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(rushActive ? 155 : 132, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      kg.gain.setValueAtTime(rushActive ? 0.24 : 0.18, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      kick.connect(kg);
      kg.connect(this.ctx.destination);
      kick.start(now);
      kick.stop(now + 0.14);

      // Funky C-minor synth bass pulse
      const bass = this.ctx.createOscillator();
      const bf = this.ctx.createBiquadFilter();
      const bg = this.ctx.createGain();
      bass.type = 'sawtooth';
      bass.frequency.setValueAtTime(bassFreqs[Math.floor(beatIndex / 2) % bassFreqs.length]!, now);
      bf.type = 'lowpass';
      bf.frequency.setValueAtTime(rushActive ? 520 : 320, now);
      bg.gain.setValueAtTime(0.065, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      bass.connect(bf);
      bf.connect(bg);
      bg.connect(this.ctx.destination);
      bass.start(now);
      bass.stop(now + 0.19);
    } else if (this.noiseBuffer) {
      // Crisp snare snap on backbeats 1 & 3
      const sn = this.ctx.createBufferSource();
      sn.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = rushActive ? 2100 : 1650;
      bp.Q.value = 1.1;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(rushActive ? 0.14 : 0.1, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      sn.connect(bp);
      bp.connect(sg);
      sg.connect(this.ctx.destination);
      sn.start(now, Math.random(), 0.09);
    }

    if (rushActive && this.noiseBuffer) {
      // Driving off-beat hi-hat shimmer during RUSH TIME!
      const hh = this.ctx.createBufferSource();
      hh.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6200;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.055, now);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      hh.connect(hp);
      hp.connect(hg);
      hg.connect(this.ctx.destination);
      hh.start(now, Math.random(), 0.05);
    }
  }

  public playBoxingRushStart(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t0 = now + idx * 0.055;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.14, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.25);
    });
  }

  public playBoxingSlip(perfect: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 0.12);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.11, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, Math.random(), 0.14);
    }
    if (perfect) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, now);
      o.frequency.exponentialRampToValueAtTime(1318.5, now + 0.12);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.17);
    }
  }

  public playPaddleSplash(rhythmBonus = false): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(rhythmBonus ? 1200 : 880, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, Math.random(), 0.18);
    }
    if (rhythmBonus) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(520, now);
      o.frequency.exponentialRampToValueAtTime(780, now + 0.09);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.12);
    }
  }

  public playWaterBoost(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [440, 587.33, 880].forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t0 = now + i * 0.045;
      o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.2);
    });
  }

  public playSumoBump(heavy: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(heavy ? 145 : 108, now);
    o.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.18 : 0.11));
    g.gain.setValueAtTime(heavy ? 0.32 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.21);
  }

  public playWaveJump(trick: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, now);
    o.frequency.exponentialRampToValueAtTime(trick ? 820 : 540, now + 0.18);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.23);
  }

  public dispose(): void {
    try {
      this.rollSource?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
