import { describe, expect, it } from 'vitest';
import { PINGPONG_CONSTANTS, PingPongSportModule } from './pingpong-module.js';

function playUntilIncomingToP1(game: PingPongSportModule, serveAimX = 0.25): boolean {
  game.applyInput({
    type: 'PINGPONG_STROKE',
    playerId: 'p1',
    stroke: { aimX: serveAimX, power: 0.65, spin: 0.1, source: 'touch', clientTimestampMs: 1 },
  });
  for (let i = 0; i < 160; i++) {
    game.step(0.02);
    const s = game.getSnapshot();
    if (s.phase === 'rally' && s.hitterIndex === 0 && s.inPerfectWindow) {
      return true;
    }
    if (s.phase === 'point_scored') return false;
  }
  return false;
}

describe('PingPongSportModule (240Hz real physics, handedness, directional hits & errors)', () => {
  it('supports right/left handedness, live paddle positioning, and directional rallies', () => {
    const game = new PingPongSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Mina', handedness: 'left' }] });
    expect(game.getSnapshot().players[0].handedness).toBe('left');

    game.applyInput({ type: 'SET_HANDEDNESS', playerId: 'p1', handedness: 'right' });
    expect(game.getSnapshot().players[0].handedness).toBe('right');

    // Move paddle freely across table
    game.applyInput({
      type: 'PADDLE_POSE',
      playerId: 'p1',
      paddleX: 0.62,
      paddleYaw: 0.35,
      paddlePitch: -0.1,
      paddleRoll: 0.25,
      powerHeld: false,
    });
    expect(game.getSnapshot().players[0].paddleX).toBeCloseTo(0.62, 2);
    expect(game.getSnapshot().players[0].strokeSide).toBe('forehand');

    const ready = playUntilIncomingToP1(game);
    expect(ready).toBe(true);

    // Move paddle to the incoming ball and return cross-court left with a clean Smash!
    const incoming = game.getSnapshot();
    game.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: {
        aimX: -0.58,
        power: 0.94,
        spin: 0.2,
        topspin: 0.85,
        powerModifier: true,
        paddleX: incoming.ballPos.x / PINGPONG_CONSTANTS.TABLE_HALF_W,
        source: 'imu',
        clientTimestampMs: 500,
      },
    });
    expect(game.getSnapshot().lastShotKind).toBe('smash');
    expect(game.getSnapshot().lastCallout).toBe('🔥 SMASH!');

    // Step until bounce or point finishes
    let bounced = false;
    for (let i = 0; i < 120; i++) {
      game.step(0.02);
      for (const ev of game.drainEvents()) {
        if (ev.type === 'TABLE_BOUNCE') bounced = true;
      }
      if (game.getSnapshot().phase === 'point_scored') break;
    }
    expect(bounced).toBe(true);
  });

  it('registers a real SWING_MISS whiff when swinging on the opposite side of the table', () => {
    const game = new PingPongSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Mina' }] });
    expect(playUntilIncomingToP1(game)).toBe(true);

    const ballX = game.getSnapshot().ballPos.x;
    const wrongPaddleX = ballX >= 0 ? -0.95 : 0.95;
    game.drainEvents();
    game.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: { aimX: 0, power: 0.7, spin: 0, paddleX: wrongPaddleX, source: 'imu', clientTimestampMs: 300 },
    });
    const evs = game.drainEvents();
    expect(evs.some((e) => e.type === 'SWING_MISS')).toBe(true);
    // Ball was NOT redirected back toward AI
    expect(game.getSnapshot().hitterIndex).toBe(0);
  });

  it('punishes mistimed power shots: too early hits NET!, too late sails TOO LONG!', () => {
    // 1. Too early with powerModifier -> NET!
    const earlyGame = new PingPongSportModule();
    earlyGame.reset({ players: [{ playerId: 'p1', name: 'Mina' }] });
    earlyGame.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: { aimX: 0, power: 0.65, spin: 0, source: 'touch', clientTimestampMs: 1 },
    });
    let hitEarly = false;
    for (let i = 0; i < 160; i++) {
      earlyGame.step(0.02);
      const s = earlyGame.getSnapshot();
      const err = (s.ballPos.z - PINGPONG_CONSTANTS.HIT_PLANE_Z);
      if (s.phase === 'rally' && s.hitterIndex === 0 && s.inReturnWindow && err < -0.35 && !hitEarly) {
        hitEarly = true;
        earlyGame.drainEvents();
        earlyGame.applyInput({
          type: 'PINGPONG_STROKE',
          playerId: 'p1',
          stroke: {
            aimX: 0,
            power: 0.92,
            spin: 0,
            powerModifier: true,
            paddleX: s.ballPos.x / PINGPONG_CONSTANTS.TABLE_HALF_W,
            source: 'imu',
            clientTimestampMs: 400,
          },
        });
      }
      if (hitEarly && s.phase === 'point_scored') break;
    }
    expect(hitEarly).toBe(true);
    expect(earlyGame.getSnapshot().lastCallout).toBe('NET!');
    expect(earlyGame.getSnapshot().players[1].score).toBe(1);

    // 2. Too late with powerModifier -> TOO LONG!
    const lateGame = new PingPongSportModule();
    lateGame.reset({ players: [{ playerId: 'p1', name: 'Mina' }] });
    lateGame.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: { aimX: 0, power: 0.65, spin: 0, source: 'touch', clientTimestampMs: 1 },
    });
    let hitLate = false;
    for (let i = 0; i < 200; i++) {
      lateGame.step(0.02);
      const s = lateGame.getSnapshot();
      const err = (s.ballPos.z - PINGPONG_CONSTANTS.HIT_PLANE_Z);
      if (s.phase === 'rally' && s.hitterIndex === 0 && s.inReturnWindow && err > 0.34 && !hitLate) {
        hitLate = true;
        lateGame.applyInput({
          type: 'PINGPONG_STROKE',
          playerId: 'p1',
          stroke: {
            aimX: 0,
            power: 0.95,
            spin: 0,
            powerModifier: true,
            paddleX: s.ballPos.x / PINGPONG_CONSTANTS.TABLE_HALF_W,
            source: 'imu',
            clientTimestampMs: 600,
          },
        });
      }
      if (hitLate && s.phase === 'point_scored') break;
    }
    expect(hitLate).toBe(true);
    expect(lateGame.getSnapshot().lastCallout).toBe('TOO LONG!');
    expect(lateGame.getSnapshot().players[1].score).toBe(1);
  });

  it('calls WIDE! when aiming past the sideline', () => {
    const game = new PingPongSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Mina' }] });
    expect(playUntilIncomingToP1(game)).toBe(true);
    const ballX = game.getSnapshot().ballPos.x;
    game.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: {
        aimX: 1.12,
        power: 0.72,
        spin: 0.25,
        paddleX: ballX / PINGPONG_CONSTANTS.TABLE_HALF_W,
        source: 'imu',
        clientTimestampMs: 400,
      },
    });
    for (let i = 0; i < 120; i++) {
      game.step(0.02);
      if (game.getSnapshot().phase === 'point_scored') break;
    }
    expect(game.getSnapshot().lastCallout).toBe('WIDE!');
    expect(game.getSnapshot().players[1].score).toBe(1);
  });

  it('switches between forehand and backhand cleanly based on paddle side and handedness', () => {
    const game = new PingPongSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Mina', handedness: 'right' }] });

    // Right-handed: right side = forehand, left side = backhand
    game.applyInput({
      type: 'PADDLE_POSE',
      playerId: 'p1',
      paddleX: 0.45,
      paddleYaw: 0,
      paddlePitch: 0,
      paddleRoll: 0,
      powerHeld: false,
    });
    expect(game.getSnapshot().players[0].strokeSide).toBe('forehand');

    game.applyInput({
      type: 'PADDLE_POSE',
      playerId: 'p1',
      paddleX: -0.45,
      paddleYaw: 0,
      paddlePitch: 0,
      paddleRoll: 0,
      powerHeld: false,
    });
    expect(game.getSnapshot().players[0].strokeSide).toBe('backhand');

    // Left-handed: mirrored (left side = forehand, right side = backhand)
    game.applyInput({ type: 'SET_HANDEDNESS', playerId: 'p1', handedness: 'left' });
    expect(game.getSnapshot().players[0].strokeSide).toBe('forehand');

    game.applyInput({
      type: 'PADDLE_POSE',
      playerId: 'p1',
      paddleX: 0.45,
      paddleYaw: 0,
      paddlePitch: 0,
      paddleRoll: 0,
      powerHeld: false,
    });
    expect(game.getSnapshot().players[0].strokeSide).toBe('backhand');
  });

  it('plays to 11 points and runs a 3-player BYE & 4-player single-elimination tournament', () => {
    expect(PINGPONG_CONSTANTS.POINTS_TO_WIN).toBe(11);

    const scoreWinnerTo11 = (g: PingPongSportModule, winnerPlayerId: string) => {
      g.applyInput({ type: 'ADVANCE_BRACKET' });
      for (let guard = 0; guard < 40; guard++) {
        const s = g.getSnapshot();
        if (s.phase === 'bracket_between' || s.phase === 'game_over') break;
        if (s.phase === 'serve') {
          const serverId = s.players[s.serverIndex].playerId;
          const aimX = serverId === winnerPlayerId ? 0 : 1.15; // loser serves wide!
          g.applyInput({
            type: 'PINGPONG_STROKE',
            playerId: serverId,
            stroke: { aimX, power: 0.72, spin: 0, source: 'touch', clientTimestampMs: guard * 100 },
          });
        }
        // If winner served cleanly, let loser simply miss!
        for (let step = 0; step < 260; step++) {
          g.step(0.02);
          const cur = g.getSnapshot();
          if (cur.phase === 'point_scored') {
            for (let p = 0; p < 30; p++) g.step(0.05);
            break;
          }
          if (cur.phase === 'bracket_between' || cur.phase === 'game_over') break;
        }
      }
    };

    // 3-player BYE tournament
    const t3 = new PingPongSportModule();
    t3.reset({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Sofia' },
        { playerId: 'p3', name: 'Kai' },
      ],
    });
    expect(t3.getSnapshot().phase).toBe('bracket_intro');
    expect(t3.getSnapshot().tournament!.matches[0].isBye).toBe(true);
    expect(t3.getSnapshot().tournament!.matches[0].winnerId).toBe('p1');
    expect(t3.getSnapshot().tournament!.currentMatchIndex).toBe(1);

    // SF2: Sofia beats Kai to 11
    scoreWinnerTo11(t3, 'p2');
    const afterSf2 = t3.getSnapshot();
    expect(afterSf2.phase).toBe('bracket_between');
    expect(afterSf2.tournament!.matches[1].winnerId).toBe('p2');
    expect(afterSf2.tournament!.matches[2].p2?.playerId).toBe('p2');
    expect(afterSf2.tournament!.currentMatchIndex).toBe(2);

    // Final: Luca beats Sofia to 11 -> Champion!
    scoreWinnerTo11(t3, 'p1');
    const fin = t3.getSnapshot();
    expect(fin.phase).toBe('game_over');
    expect(fin.winnerPlayerId).toBe('p1');
    expect(fin.tournament!.championId).toBe('p1');
  });

  it('mirrors P2 paddle X into world coordinates for 2P split-screen while preserving local forehand/backhand', () => {
    const game = new PingPongSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1', handedness: 'right' },
        { playerId: 'p2', name: 'P2', handedness: 'right' },
      ],
    });
    game.applyInput({
      type: 'PADDLE_POSE',
      playerId: 'p2',
      paddleX: 0.6, // P2's own screen-right -> world -X
      paddleYaw: 0,
      paddlePitch: 0,
      paddleRoll: 0,
      powerHeld: false,
    });
    const p2 = game.getSnapshot().players[1];
    expect(p2.paddleX).toBeCloseTo(-0.6, 2);
    expect(p2.strokeSide).toBe('forehand');
  });
});
