import type { MinigameId } from '@airsports/protocol';

export type TrackId = 'lobby' | 'hub' | 'sunny' | 'night' | 'dojo' | 'race' | 'victory';

/**
 * A short looping tune. Patterns have one character per sixteenth note, 16 per bar, and repeat
 * until the end of the tune; `.` is a rest.
 */
export interface Track {
  bpm: number;
  /** MIDI note of the tonic, around the third octave. */
  tonic: number;
  mode: 'major' | 'minor';
  /** Scale degree of the chord in each bar, 0 = tonic. The tune lasts as many bars. */
  chords: readonly number[];
  /** `r` root, `f` fifth, `o` octave. */
  bass: string;
  /** `x` strikes the chord. */
  comp: string;
  /** Digits are steps of the pentatonic scale from the tonic, 5 = one octave up. */
  lead: readonly string[];
  leadWave: OscillatorType;
  kick: string;
  snare: string;
  hat: string;
}

export const TRACKS: Record<TrackId, Track> = {
  // Relaxed bossa while phones connect
  lobby: {
    bpm: 108,
    tonic: 53,
    mode: 'major',
    chords: [0, 5, 1, 4, 0, 5, 3, 4],
    bass: 'r.....f.r.....f.',
    comp: '..x..x....x..x..',
    lead: [
      '4...5...6..5....',
      '........4..3.4..',
      '3...4...3..1....',
      '................',
      '4...5...7..6....',
      '....5...4..5....',
      '6..5..4...3.....',
      '................',
    ],
    leadWave: 'triangle',
    kick: 'x.......x.......',
    snare: '...x..x....x....',
    hat: 'x.x.x.x.x.x.x.x.',
  },
  // Market-stall funk for choosing games
  hub: {
    bpm: 112,
    tonic: 48,
    mode: 'major',
    chords: [0, 0, 3, 3, 5, 4, 0, 4],
    bass: 'r..r..o.r..f..o.',
    comp: '....x..x....x...',
    lead: [
      '5.5...4.5.......',
      '......7.6.5.4...',
      '6.6...5.6.......',
      '......4.3.4.....',
      '7.7...6.5.......',
      '......4.5.6.....',
      '5.......4.5.....',
      '................',
    ],
    leadWave: 'square',
    kick: 'x.....x.x.......',
    snare: '....x.......x...',
    hat: 'x.xxx.x.x.xxx.x.',
  },
  sunny: {
    bpm: 118,
    tonic: 55,
    mode: 'major',
    chords: [0, 4, 5, 3, 0, 4, 3, 4],
    bass: 'r...f...r...f...',
    comp: '..x...x...x...x.',
    lead: [
      '5...6.7...6.5...',
      '4.......3.4.....',
      '5...6.7...8.7...',
      '6...............',
      '7...6.5...6.5...',
      '4.......5.6.....',
      '5...4.3...4.....',
      '................',
    ],
    leadWave: 'triangle',
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
  },
  night: {
    bpm: 122,
    tonic: 45,
    mode: 'minor',
    chords: [0, 0, 5, 6, 0, 0, 3, 4],
    bass: 'r.r.o.r.r.r.o.f.',
    comp: '...x..x....x....',
    lead: [
      '5.....7...6.....',
      '................',
      '7.....8...7.6...',
      '5...............',
      '5.....7...6.....',
      '........5.6.7...',
      '8...7...6...5...',
      '................',
    ],
    leadWave: 'square',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
  },
  // Sparse drums and a plucked line
  dojo: {
    bpm: 96,
    tonic: 50,
    mode: 'minor',
    chords: [0, 0, 6, 6, 0, 0, 5, 6],
    bass: 'r.......r.....f.',
    comp: 'x...............',
    lead: [
      '5...6.7.........',
      '......8.7.6.....',
      '5.......6.......',
      '................',
      '7...6.5.........',
      '......4.5.......',
      '6.......4.......',
      '................',
    ],
    leadWave: 'triangle',
    kick: 'x..x....x.x.....',
    snare: '............x...',
    hat: '....x.......x...',
  },
  race: {
    bpm: 144,
    tonic: 52,
    mode: 'minor',
    chords: [0, 5, 2, 6, 0, 5, 3, 4],
    bass: 'r.rrr.rrr.rrr.f.',
    comp: 'x.....x.....x...',
    lead: [
      '5.5.7...6.5.....',
      '7.......6.......',
      '5.5.7...8.7.....',
      '6...............',
      '5.5.7...6.5.....',
      '7.......8.......',
      '7...6...5...6...',
      '................',
    ],
    leadWave: 'square',
    kick: 'x.....x.x.....x.',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
  },
  victory: {
    bpm: 126,
    tonic: 53,
    mode: 'major',
    chords: [0, 3, 4, 0],
    bass: 'r...o...r...o...',
    comp: 'x..x..x...x.x...',
    lead: ['5.5.5...7...8...', '9.......8.7.....', '7.7.7...8...9...', '9...7...5.......'],
    leadWave: 'square',
    kick: 'x...x...x...x...',
    snare: '....x.......x.xx',
    hat: '..x...x...x...x.',
  },
};

export const SPORT_TRACK: Record<MinigameId, TrackId> = {
  bowling: 'night',
  chambara: 'dojo',
  darts: 'night',
  pingpong: 'night',
  tennis: 'sunny',
  airhockey: 'night',
  clayshooting: 'sunny',
  archery: 'dojo',
  golf: 'sunny',
  boxing: 'night',
  frisbee: 'sunny',
  baseball: 'hub',
  basketball: 'hub',
  curling: 'lobby',
  shuffleboard: 'lobby',
  cornhole: 'hub',
  dogfight: 'race',
  chefflip: 'race',
  rafting: 'race',
  sumo: 'dojo',
  jetski: 'race',
};
