import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, type PlayerSummary, type SignalingMessage } from '@airsports/protocol';
import { HostTransport } from './HostTransport.js';

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: SignalingMessage[] = [];
  constructor() {
    super();
    FakeSocket.all.push(this);
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw) as SignalingMessage);
  }
  close() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
  receive(msg: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ v: PROTOCOL_VERSION, ...msg }) }));
  }
}

const ada = {
  playerId: 'p1_aaaaaa',
  name: 'Ada',
  slot: 1,
  connected: true,
  characterId: 'pizza',
  themeColor: 'sky',
} as PlayerSummary;

describe('HostTransport session recovery', () => {
  let players: PlayerSummary[] = [];
  let received: string[] = [];
  let transport: HostTransport;
  const socket = () => FakeSocket.all.at(-1)!;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('WebSocket', FakeSocket);
    FakeSocket.all = [];
    received = [];
    transport = new HostTransport({
      onRoomCreated: () => undefined,
      onPlayersChange: (p) => (players = p),
      onImuPose: () => undefined,
      onCtrlMessage: (_id, msg) => received.push(msg.type),
      onStatusChange: () => undefined,
    });
    transport.connect('ws://test');
    socket().dispatchEvent(new Event('open'));
    socket().receive({ type: 'ROOM_CREATED', roomCode: 'ABCD', hostId: 'h', resumeToken: 'secret' });
    socket().receive({ type: 'PLAYER_JOINED', roomCode: 'ABCD', player: ada, guestId: 'guest_ada' });
  });

  afterEach(() => {
    transport.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const reconnect = () => {
    socket().close();
    expect(players).toMatchObject([{ playerId: ada.playerId, connected: false }]);
    vi.advanceTimersByTime(2500);
    socket().dispatchEvent(new Event('open'));
  };

  it('keeps players across a drop and asks for the same room back', () => {
    reconnect();
    expect(socket().sent[0]).toMatchObject({
      type: 'CREATE_ROOM',
      preferredCode: 'ABCD',
      resumeToken: 'secret',
      seats: [{ playerId: ada.playerId, guestId: 'guest_ada', slot: 1 }],
    });
  });

  it('brings phones the server still holds back online', () => {
    reconnect();
    socket().receive({ type: 'ROOM_CREATED', roomCode: 'ABCD', hostId: 'h', resumeToken: 'secret', players: [ada] });
    expect(players).toMatchObject([{ playerId: ada.playerId, connected: true }]);
  });

  it('forgets a player only when the seat was given away', () => {
    socket().receive({ type: 'PLAYER_LEFT', roomCode: 'ABCD', playerId: ada.playerId, reason: 'disconnected' });
    expect(players).toMatchObject([{ connected: false }]);
    socket().receive({ type: 'PLAYER_LEFT', roomCode: 'ABCD', playerId: ada.playerId, reason: 'expired' });
    expect(players).toEqual([]);
  });

  it('drops malformed messages that arrive through the relay', () => {
    const relay = (payload: unknown) =>
      socket().receive({ type: 'RELAY_CTRL', roomCode: 'ABCD', fromId: ada.playerId, payload });
    relay({ type: 'GOLF_PUTT' });
    relay({ type: 'GOLF_PUTT', putt: { aimAngleRad: null, power: 0.5 } });
    relay(null);
    expect(received).toEqual([]);
    relay({ type: 'GOLF_PUTT', putt: { aimAngleRad: 0, power: 0.5 } });
    expect(received).toEqual(['GOLF_PUTT']);
  });
});
