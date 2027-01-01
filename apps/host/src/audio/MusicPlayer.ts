import { TRACKS, type Track, type TrackId } from './tracks.js';

/** Half the usual rate: enough for background music, at half the memory. */
const SAMPLE_RATE = 22050;
const STEPS_PER_BAR = 16;
/** Notes still ringing at the end of the loop are mixed into its beginning. */
const TAIL_SEC = 1.2;
const PEAK = 0.9;
const MUSIC_VOLUME = 0.2;
const CROWD_VOLUME = 0.035;
const CROWD_LOOP_SEC = 7;
const FADE_SEC = 0.35;

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] } as const;
const PENTATONIC = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] } as const;

const midiToHz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

const degreeToSemitones = (scale: readonly number[], degree: number): number =>
  scale[degree % scale.length]! + 12 * Math.floor(degree / scale.length);

function createNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Schedules the notes of a tune on an offline context. */
class TuneWriter {
  private readonly noise: AudioBuffer;

  constructor(private readonly ctx: OfflineAudioContext) {
    this.noise = createNoise(ctx, 0.3);
  }

  private envelope(at: number, volume: number, length: number): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0005, at + length);
    return gain;
  }

  private tone(
    wave: OscillatorType,
    note: number,
    at: number,
    length: number,
    volume: number,
    cutoffHz: number,
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = midiToHz(note);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;
    osc.connect(filter).connect(this.envelope(at, volume, length)).connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + length);
  }

  private hiss(at: number, length: number, volume: number, hz: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = hz;
    source.connect(filter).connect(this.envelope(at, volume, length)).connect(this.ctx.destination);
    source.start(at, 0, length);
  }

  private kick(at: number): void {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(130, at);
    osc.frequency.exponentialRampToValueAtTime(44, at + 0.12);
    osc.connect(this.envelope(at, 0.6, 0.2)).connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + 0.2);
  }

  public write(track: Track, stepSec: number): void {
    const scale = SCALES[track.mode];
    const pentatonic = PENTATONIC[track.mode];
    track.chords.forEach((chord, bar) => {
      for (let step = 0; step < STEPS_PER_BAR; step++) {
        const at = (bar * STEPS_PER_BAR + step) * stepSec;
        const root = track.tonic - 12 + degreeToSemitones(scale, chord);
        const bass = { r: root, f: track.tonic - 12 + degreeToSemitones(scale, chord + 4), o: root + 12 }[
          track.bass[step]!
        ];
        if (bass !== undefined) this.tone('triangle', bass, at, stepSec * 2.4, 0.42, 900);
        if (track.comp[step] === 'x') {
          for (const third of [0, 2, 4]) {
            const note = track.tonic + degreeToSemitones(scale, chord + third);
            this.tone('sawtooth', note, at, 0.28, 0.07, 1500);
          }
        }
        const lead = track.lead[bar % track.lead.length]![step]!;
        if (lead !== '.') {
          const note = track.tonic + 12 + degreeToSemitones(pentatonic, Number(lead));
          const volume = track.leadWave === 'square' ? 0.09 : 0.24;
          this.tone(track.leadWave, note, at, stepSec * 3.6, volume, 2600);
        }
        if (track.kick[step] === 'x') this.kick(at);
        if (track.snare[step] === 'x') this.hiss(at, 0.13, 0.2, 1400);
        if (track.hat[step] === 'x') this.hiss(at, 0.045, 0.08, 6500);
      }
    });
  }
}

/** Folds the tail over the start and evens out the volume, so the buffer loops without a gap. */
function closeLoop(rendered: AudioBuffer, loopSamples: number): AudioBuffer {
  const data = rendered.getChannelData(0);
  for (let i = loopSamples; i < data.length; i++) data[i - loopSamples]! += data[i]!;
  let peak = 0;
  for (let i = 0; i < loopSamples; i++) peak = Math.max(peak, Math.abs(data[i]!));
  const loop = new AudioBuffer({ length: loopSamples, sampleRate: rendered.sampleRate });
  const out = loop.getChannelData(0);
  const scale = peak > 0 ? PEAK / peak : 0;
  for (let i = 0; i < loopSamples; i++) out[i] = data[i]! * scale;
  return loop;
}

async function renderTrack(track: Track): Promise<AudioBuffer> {
  const stepSec = 60 / track.bpm / 4;
  const loopSamples = Math.round(track.chords.length * STEPS_PER_BAR * stepSec * SAMPLE_RATE);
  const ctx = new OfflineAudioContext(1, loopSamples + TAIL_SEC * SAMPLE_RATE, SAMPLE_RATE);
  new TuneWriter(ctx).write(track, stepSec);
  return closeLoop(await ctx.startRendering(), loopSamples);
}

/** Distant voices: noise in the range of speech, swelling at random. */
async function renderCrowd(): Promise<AudioBuffer> {
  const loopSamples = CROWD_LOOP_SEC * SAMPLE_RATE;
  const ctx = new OfflineAudioContext(1, loopSamples + SAMPLE_RATE, SAMPLE_RATE);
  const noise = createNoise(ctx, 2);
  for (let i = 0; i < 60; i++) {
    const at = Math.random() * CROWD_LOOP_SEC;
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const voice = ctx.createBiquadFilter();
    voice.type = 'bandpass';
    voice.frequency.value = 260 + Math.random() * 900;
    voice.Q.value = 5;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.4 + Math.random() * 0.5, at + 0.3);
    gain.gain.linearRampToValueAtTime(0, at + 0.95);
    source.connect(voice).connect(gain).connect(ctx.destination);
    source.start(at, Math.random(), 1);
  }
  return closeLoop(await ctx.startRendering(), loopSamples);
}

/**
 * Background music and crowd. Every loop is synthesized once, off the main thread, and then costs
 * no more than playing a sound file.
 */
export class MusicPlayer {
  private readonly loops = new Map<TrackId | 'crowd', Promise<AudioBuffer>>();
  private readonly crowdGain: GainNode;
  private playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wanted: TrackId | null = null;
  private crowdWanted = false;
  private crowdSource: AudioBufferSourceNode | null = null;

  constructor(private readonly ctx: AudioContext) {
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    this.crowdGain.connect(ctx.destination);
  }

  public prepare(id: TrackId | 'crowd'): Promise<AudioBuffer> {
    let loop = this.loops.get(id);
    if (!loop) {
      loop = id === 'crowd' ? renderCrowd() : renderTrack(TRACKS[id]);
      this.loops.set(id, loop);
    }
    return loop;
  }

  private startLoop(buffer: AudioBuffer, output: AudioNode): AudioBufferSourceNode {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(output);
    source.start();
    return source;
  }

  /** Cross-fades to `track`; `null` stops the music. A track already playing goes on. */
  public async play(track: TrackId | null): Promise<void> {
    if (track === this.wanted) return;
    this.wanted = track;
    this.fadeOut();
    if (track === null) return;
    const buffer = await this.prepare(track);
    // Another track was asked for while this one was being rendered
    if (this.wanted !== track || this.playing) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(MUSIC_VOLUME, this.ctx.currentTime, FADE_SEC / 2);
    gain.connect(this.ctx.destination);
    this.playing = { source: this.startLoop(buffer, gain), gain };
  }

  private fadeOut(): void {
    if (!this.playing) return;
    const { source, gain } = this.playing;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, FADE_SEC / 3);
    source.onended = () => gain.disconnect();
    source.stop(this.ctx.currentTime + FADE_SEC * 2);
    this.playing = null;
  }

  public async setCrowd(present: boolean): Promise<void> {
    if (present === this.crowdWanted) return;
    this.crowdWanted = present;
    if (!present) {
      this.crowdSource?.stop();
      this.crowdSource = null;
      return;
    }
    const buffer = await this.prepare('crowd');
    if (!this.crowdWanted || this.crowdSource) return;
    this.crowdGain.gain.setValueAtTime(CROWD_VOLUME, this.ctx.currentTime);
    this.crowdSource = this.startLoop(buffer, this.crowdGain);
  }

  /** The crowd roars for a couple of seconds. */
  public cheer(): void {
    const { gain } = this.crowdGain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(CROWD_VOLUME * 7, now, 0.15);
    gain.setTargetAtTime(CROWD_VOLUME, now + 1.6, 0.7);
  }
}
