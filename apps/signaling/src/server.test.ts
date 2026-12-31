import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION, WS_CLOSE_REPLACED, type SignalingMessage } from '@airsports/protocol';
import {
  type RunningSignalingServer,
  type SignalingServerOptions,
  createSignalingServer,
} from './server.js';

function waitForMessage<T extends SignalingMessage['type']>(
  ws: WebSocket,
  expectedType: T,
  timeoutMs = 3000,
): Promise<Extract<SignalingMessage, { type: T }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${expectedType}`));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString('utf8')) as SignalingMessage;
      if (parsed.type === expectedType) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed as Extract<SignalingMessage, { type: T }>);
      }
    };
    ws.on('message', onMsg);
  });
}

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('@airsports/signaling server', () => {
  let server: RunningSignalingServer | null = null;
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const s of sockets) s.terminate();
    sockets.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('creates rooms, joins controllers, forwards WebRTC offers, and relays WS fallback payloads', async () => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${server.port}`;

    const hostWs = await connectWs(url);
    const ctrlWs = await connectWs(url);
    sockets.push(hostWs, ctrlWs);

    const createdP = waitForMessage(hostWs, 'ROOM_CREATED');
    hostWs.send(JSON.stringify({ type: 'CREATE_ROOM', v: PROTOCOL_VERSION }));
    const created = await createdP;
    expect(created.roomCode).toHaveLength(4);

    const joinedHostP = waitForMessage(hostWs, 'PLAYER_JOINED');
    const joinedCtrlP = waitForMessage(ctrlWs, 'ROOM_JOINED');
    ctrlWs.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Davide',
      }),
    );
    const [joinedHost, joinedCtrl] = await Promise.all([joinedHostP, joinedCtrlP]);
    expect(joinedCtrl.slot).toBe(1);
    expect(joinedHost.player.name).toBe('Davide');

    // WebRTC offer forwarding (controller -> host)
    const offerP = waitForMessage(hostWs, 'RTC_OFFER');
    ctrlWs.send(
      JSON.stringify({
        type: 'RTC_OFFER',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        fromId: joinedCtrl.playerId,
        targetId: joinedCtrl.hostId,
        sdp: { type: 'offer', sdp: 'v=0-fake-sdp' },
      }),
    );
    const offer = await offerP;
    expect(offer.fromId).toBe(joinedCtrl.playerId);
    expect(offer.sdp.sdp).toBe('v=0-fake-sdp');

    // Transparent WS fallback relay (controller -> host BOWL_RELEASE)
    const relayP = waitForMessage(hostWs, 'RELAY_CTRL');
    ctrlWs.send(
      JSON.stringify({
        type: 'RELAY_CTRL',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        payload: {
          type: 'BOWL_RELEASE',
          v: PROTOCOL_VERSION,
          release: {
            speedMps: 9.1,
            aimAngleRad: 0.02,
            lateralOffsetM: 0.1,
            spinRpm: -210,
            loft: 0.05,
            source: 'imu',
            clientTimestampMs: 1234,
          },
        },
      }),
    );
    const relayed = await relayP;
    expect(relayed.fromId).toBe(joinedCtrl.playerId);
    expect(relayed.payload.type).toBe('BOWL_RELEASE');
  });

  it('rejects joining an unknown room code cleanly', async () => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1' });
    const ctrlWs = await connectWs(`ws://127.0.0.1:${server.port}`);
    sockets.push(ctrlWs);

    const errP = waitForMessage(ctrlWs, 'ROOM_ERROR');
    ctrlWs.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: 'ZZZZ',
        playerName: 'Guest',
      }),
    );
    const err = await errP;
    expect(err.code).toBe('INVALID_ROOM');
  });

  it('handles malformed non-string fields without crashing and enforces max 4 players', async () => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${server.port}`;

    const badWs = await connectWs(url);
    sockets.push(badWs);
    const badErrP = waitForMessage(badWs, 'ROOM_ERROR');
    badWs.send(JSON.stringify({ type: 'JOIN_ROOM', roomCode: 1234, playerName: { bad: true } }));
    const badErr = await badErrP;
    expect(badErr.code).toBe('INVALID_ROOM');

    const hostWs = await connectWs(url);
    sockets.push(hostWs);
    const createdP = waitForMessage(hostWs, 'ROOM_CREATED');
    hostWs.send(JSON.stringify({ type: 'CREATE_ROOM', v: PROTOCOL_VERSION, preferredCode: 9999 }));
    const created = await createdP;
    expect(created.roomCode).toHaveLength(4);

    // Fill all 4 slots
    for (let i = 1; i <= 4; i++) {
      const cWs = await connectWs(url);
      sockets.push(cWs);
      const joinedP = waitForMessage(cWs, 'ROOM_JOINED');
      cWs.send(
        JSON.stringify({
          type: 'JOIN_ROOM',
          v: PROTOCOL_VERSION,
          roomCode: created.roomCode,
          playerName: `P${i}`,
        }),
      );
      const joined = await joinedP;
      expect(joined.slot).toBe(i);
    }

    // 5th controller must receive ROOM_FULL
    const extraWs = await connectWs(url);
    sockets.push(extraWs);
    const fullP = waitForMessage(extraWs, 'ROOM_ERROR');
    extraWs.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Overflow',
      }),
    );
    const fullErr = await fullP;
    expect(fullErr.code).toBe('ROOM_FULL');
  });

  it('preserves player seats across disconnects and reclaims exact playerId/slot by guestId or offline name', async () => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1', nameReclaimDelayMs: 0 });
    const url = `ws://127.0.0.1:${server.port}`;

    const hostWs = await connectWs(url);
    sockets.push(hostWs);
    const createdP = waitForMessage(hostWs, 'ROOM_CREATED');
    hostWs.send(JSON.stringify({ type: 'CREATE_ROOM', v: PROTOCOL_VERSION }));
    const created = await createdP;

    // P1 joins with guestId, character 'nigiri', themeColor 'violet'
    const c1 = await connectWs(url);
    sockets.push(c1);
    const hostJoin1 = waitForMessage(hostWs, 'PLAYER_JOINED');
    const c1Join = waitForMessage(c1, 'ROOM_JOINED');
    c1.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Marco',
        guestId: 'guest_marco_123',
        characterId: 'nigiri',
        themeColor: 'violet',
      }),
    );
    const [hj1, cj1] = await Promise.all([hostJoin1, c1Join]);
    expect(cj1.reconnected).toBe(false);
    expect(cj1.characterId).toBe('nigiri');
    expect(cj1.themeColor).toBe('violet');
    expect(hj1.player.characterId).toBe('nigiri');
    expect(hj1.player.themeColor).toBe('violet');

    // P1 disconnects
    const leftP = waitForMessage(hostWs, 'PLAYER_LEFT');
    c1.close();
    const left = await leftP;
    expect(left.playerId).toBe(cj1.playerId);

    // While P1 is momentarily disconnected, P2 CANNOT steal 'nigiri'
    const c2 = await connectWs(url);
    sockets.push(c2);
    const takenP = waitForMessage(c2, 'ROOM_ERROR');
    c2.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Sofia',
        guestId: 'guest_sofia_456',
        characterId: 'nigiri',
        themeColor: 'coral',
      }),
    );
    const takenErr = await takenP;
    expect(takenErr.code).toBe('CHARACTER_TAKEN');
    expect(takenErr.takenCharacters).toContain('nigiri');

    // HTTP inspection shows nigiri taken and returns Marco's reserved seat for his guestId
    const inspectRes = await fetch(
      `http://127.0.0.1:${server.port}/room/${created.roomCode}?guestId=guest_marco_123`,
    );
    expect(inspectRes.status).toBe(200);
    const inspectBody = (await inspectRes.json()) as {
      exists: boolean;
      takenCharacters: string[];
      mySeat: { playerId: string; slot: number; characterId: string; themeColor: string; connected: boolean } | null;
    };
    expect(inspectBody.exists).toBe(true);
    expect(inspectBody.takenCharacters).toContain('nigiri');
    expect(inspectBody.mySeat).toMatchObject({
      playerId: cj1.playerId,
      slot: 1,
      characterId: 'nigiri',
      themeColor: 'violet',
      connected: false,
    });

    // Unknown room returns 200 JSON with exists:false cleanly (zero browser 404 console errors)
    const missingRes = await fetch(`http://127.0.0.1:${server.port}/room/ZZZZ`);
    expect(missingRes.status).toBe(200);
    const missingBody = (await missingRes.json()) as { exists: boolean; takenCharacters: string[] };
    expect(missingBody.exists).toBe(false);
    expect(missingBody.takenCharacters).toEqual([]);

    // P2 picks a free character ('gyoza') and gets slot 2
    const c2JoinP = waitForMessage(c2, 'ROOM_JOINED');
    c2.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Sofia',
        guestId: 'guest_sofia_456',
        characterId: 'gyoza',
        themeColor: 'coral',
      }),
    );
    const c2Join = await c2JoinP;
    expect(c2Join.slot).toBe(2);
    expect(c2Join.characterId).toBe('gyoza');

    // P1 reconnects with same guestId -> reclaims EXACT playerId & slot 1!
    const c1Reconnect = await connectWs(url);
    sockets.push(c1Reconnect);
    const hostRejoinP = waitForMessage(hostWs, 'PLAYER_JOINED');
    const c1RejoinP = waitForMessage(c1Reconnect, 'ROOM_JOINED');
    c1Reconnect.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'Marco',
        guestId: 'guest_marco_123',
        characterId: 'nigiri',
        themeColor: 'violet',
      }),
    );
    const [hostRejoin, c1Rejoin] = await Promise.all([hostRejoinP, c1RejoinP]);
    expect(c1Rejoin.reconnected).toBe(true);
    expect(c1Rejoin.playerId).toBe(cj1.playerId);
    expect(c1Rejoin.slot).toBe(1);
    expect(c1Rejoin.characterId).toBe('nigiri');
    expect(hostRejoin.player.playerId).toBe(cj1.playerId);
    expect(hostRejoin.player.connected).toBe(true);

    // Reclaim by offline name with a NEW guestId (e.g. reopened in incognito/new storage)
    // must restore exact seat AND update seat guestId for subsequent lookups/reconnects
    const left2P = waitForMessage(hostWs, 'PLAYER_LEFT');
    c2.close();
    await left2P;

    const c2ByName = await connectWs(url);
    sockets.push(c2ByName);
    const c2RejoinP = waitForMessage(c2ByName, 'ROOM_JOINED');
    c2ByName.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'sofia',
        guestId: 'guest_sofia_new_tab',
      }),
    );
    const c2Rejoin = await c2RejoinP;
    expect(c2Rejoin.reconnected).toBe(true);
    expect(c2Rejoin.playerId).toBe(c2Join.playerId);
    expect(c2Rejoin.slot).toBe(2);
    expect(c2Rejoin.characterId).toBe('gyoza');
    expect(c2Rejoin.themeColor).toBe('coral');

    // Verify new guestId is now associated with Sofia's seat
    const inspectNewGuest = await fetch(
      `http://127.0.0.1:${server.port}/room/${created.roomCode}?guestId=guest_sofia_new_tab`,
    );
    const inspectNewBody = (await inspectNewGuest.json()) as {
      mySeat: { playerId: string; slot: number } | null;
    };
    expect(inspectNewBody.mySeat).toMatchObject({
      playerId: c2Join.playerId,
      slot: 2,
    });
  });

  it('resolves two controllers racing for the same character deterministically', async () => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${server.port}`;

    const hostWs = await connectWs(url);
    const racerA = await connectWs(url);
    const racerB = await connectWs(url);
    sockets.push(hostWs, racerA, racerB);

    const createdP = waitForMessage(hostWs, 'ROOM_CREATED');
    hostWs.send(JSON.stringify({ type: 'CREATE_ROOM', v: PROTOCOL_VERSION }));
    const created = await createdP;

    const waitEither = (ws: WebSocket) =>
      new Promise<SignalingMessage>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 3000);
        const onMsg = (raw: WebSocket.RawData) => {
          const parsed = JSON.parse(raw.toString('utf8')) as SignalingMessage;
          if (parsed.type === 'ROOM_JOINED' || parsed.type === 'ROOM_ERROR') {
            clearTimeout(timer);
            ws.off('message', onMsg);
            resolve(parsed);
          }
        };
        ws.on('message', onMsg);
      });

    const pA = waitEither(racerA);
    const pB = waitEither(racerB);

    // Both fire JOIN_ROOM for 'hotdog' simultaneously
    racerA.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'RacerA',
        guestId: 'guest_racer_a',
        characterId: 'hotdog',
        themeColor: 'amber',
      }),
    );
    racerB.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'RacerB',
        guestId: 'guest_racer_b',
        characterId: 'hotdog',
        themeColor: 'mint',
      }),
    );

    const [resA, resB] = await Promise.all([pA, pB]);
    const joined = [resA, resB].filter((r) => r.type === 'ROOM_JOINED');
    const errored = [resA, resB].filter((r) => r.type === 'ROOM_ERROR');
    expect(joined).toHaveLength(1);
    expect(errored).toHaveLength(1);
    const err = errored[0] as Extract<SignalingMessage, { type: 'ROOM_ERROR' }>;
    expect(err.code).toBe('CHARACTER_TAKEN');
    expect(err.takenCharacters).toContain('hotdog');

    // Loser retries with an available character and succeeds cleanly
    const loserWs = resA.type === 'ROOM_ERROR' ? racerA : racerB;
    const retryP = waitForMessage(loserWs, 'ROOM_JOINED');
    loserWs.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        v: PROTOCOL_VERSION,
        roomCode: created.roomCode,
        playerName: 'LoserRetry',
        guestId: 'guest_loser_retry',
        characterId: 'onigiri',
        themeColor: 'mint',
      }),
    );
    const retried = await retryP;
    expect(retried.slot).toBe(2);
    expect(retried.characterId).toBe('onigiri');
  });

  const start = async (options: SignalingServerOptions = {}) => {
    server = await createSignalingServer({ port: 0, host: '127.0.0.1', ...options });
    return server;
  };
  const open = async () => {
    const ws = await connectWs(`ws://127.0.0.1:${server!.port}`);
    sockets.push(ws);
    return ws;
  };
  const request = <T extends SignalingMessage['type']>(ws: WebSocket, msg: object, reply: T) => {
    const p = waitForMessage(ws, reply);
    ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ...msg }));
    return p;
  };
  const join = (ws: WebSocket, roomCode: string, id: string, extra: object = {}) =>
    request(ws, { type: 'JOIN_ROOM', roomCode, playerName: id, guestId: `guest_${id}`, ...extra }, 'ROOM_JOINED');

  it('lets a host that lost its link resume the room with every seat intact', async () => {
    await start();
    const host = await open();
    const phone = await open();
    const room = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const seat = await join(phone, room.roomCode, 'ada');
    host.terminate();
    await new Promise((r) => setTimeout(r, 50));

    const thief = await open();
    const stolen = await request(
      thief,
      { type: 'CREATE_ROOM', preferredCode: room.roomCode, resumeToken: 'x'.repeat(32) },
      'ROOM_CREATED',
    );
    expect(stolen.roomCode).not.toBe(room.roomCode);

    const back = await open();
    const resumed = await request(
      back,
      { type: 'CREATE_ROOM', preferredCode: room.roomCode, resumeToken: room.resumeToken },
      'ROOM_CREATED',
    );
    expect(resumed.roomCode).toBe(room.roomCode);
    expect(resumed.hostId).toBe(room.hostId);
    expect(resumed.players).toMatchObject([{ playerId: seat.playerId, connected: true }]);
  });

  it('closes the room when the TV never returns, whether it was closed or lost its link', async () => {
    await start({ hostGraceMs: 80, hostReloadGraceMs: 80 });
    for (const [close, reason] of [
      [(ws: WebSocket) => ws.close(1001), 'ended'],
      [(ws: WebSocket) => ws.terminate(), 'timeout'],
    ] as const) {
      const host = await open();
      const phone = await open();
      const room = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
      await join(phone, room.roomCode, 'ada');
      const gone = waitForMessage(phone, 'HOST_DISCONNECTED');
      close(host);
      expect((await gone).reason).toBe(reason);
      expect(server!.getRoomCount()).toBe(0);
    }
  });

  it('keeps the room and its phones through a TV page reload', async () => {
    await start({ hostReloadGraceMs: 80 });
    const host = await open();
    const phone = await open();
    const room = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const seat = await join(phone, room.roomCode, 'ada');
    host.close(1001);
    await new Promise((r) => setTimeout(r, 30));
    const resumed = await request(
      await open(),
      { type: 'CREATE_ROOM', preferredCode: room.roomCode, resumeToken: room.resumeToken },
      'ROOM_CREATED',
    );
    expect(resumed.players).toMatchObject([{ playerId: seat.playerId, connected: true }]);
    await new Promise((r) => setTimeout(r, 100));
    expect(server!.getRoomCount()).toBe(1);
    expect(phone.readyState).toBe(WebSocket.OPEN);
  });

  it('tells a replaced TV window or phone tab not to come back', async () => {
    await start();
    const closeCode = (ws: WebSocket) => new Promise<number>((r) => ws.once('close', r));
    const host = await open();
    const room = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const phone = await open();
    await join(phone, room.roomCode, 'ada');

    const phoneClosed = closeCode(phone);
    await join(await open(), room.roomCode, 'ada');
    expect(await phoneClosed).toBe(WS_CLOSE_REPLACED);

    const hostClosed = closeCode(host);
    const { roomCode: preferredCode, resumeToken } = room;
    await request(await open(), { type: 'CREATE_ROOM', preferredCode, resumeToken }, 'ROOM_CREATED');
    expect(await hostClosed).toBe(WS_CLOSE_REPLACED);
  });

  it('restores player identities after a server restart from the seats held by the host', async () => {
    await start();
    const host = await open();
    const seat = {
      playerId: 'p2_abc123',
      guestId: 'guest_ada',
      name: 'ada',
      slot: 2,
      characterId: 'gyoza',
      themeColor: 'coral',
    };
    const room = await request(
      host,
      { type: 'CREATE_ROOM', preferredCode: 'QRST', seats: [seat, { ...seat, playerId: '<bad>' }, null] },
      'ROOM_CREATED',
    );
    expect(room.roomCode).toBe('QRST');
    const back = await join(await open(), 'QRST', 'ada');
    expect(back).toMatchObject({ playerId: 'p2_abc123', slot: 2, characterId: 'gyoza', reconnected: true });
    expect((await join(await open(), 'QRST', 'bob')).slot).toBe(1);
  });

  it('gives an abandoned seat to a new player only when the room is full', async () => {
    await start({ seatReserveMs: 60 });
    const host = await open();
    const { roomCode } = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const phones: WebSocket[] = [];
    const seats = [];
    for (const id of ['a', 'b', 'c', 'd']) {
      phones.push(await open());
      seats.push(await join(phones.at(-1)!, roomCode, id));
    }
    const left = waitForMessage(host, 'PLAYER_LEFT');
    phones[1]!.close();
    expect((await left).reason).toBe('left');
    const late = await open();
    const full = await request(late, { type: 'JOIN_ROOM', roomCode, playerName: 'e' }, 'ROOM_ERROR');
    expect(full.code).toBe('ROOM_FULL');
    await new Promise((r) => setTimeout(r, 80));
    const expired = waitForMessage(host, 'PLAYER_LEFT');
    expect((await join(late, roomCode, 'e')).slot).toBe(2);
    expect(await expired).toMatchObject({ playerId: seats[1]!.playerId, reason: 'expired' });
  });

  it('does not hand a seat that just dropped to a namesake', async () => {
    await start();
    const host = await open();
    const { roomCode } = await request(host, { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const first = await open();
    const seat = await join(first, roomCode, 'marco');
    const left = waitForMessage(host, 'PLAYER_LEFT');
    first.terminate();
    expect((await left).reason).toBe('disconnected');
    const namesake = await join(await open(), roomCode, 'marco', { guestId: 'guest_other' });
    expect(namesake.playerId).not.toBe(seat.playerId);
    expect((await join(await open(), roomCode, 'marco')).playerId).toBe(seat.playerId);
  });

  it('caps rooms, message rate and message size', async () => {
    await start({ maxRooms: 1 });
    await request(await open(), { type: 'CREATE_ROOM' }, 'ROOM_CREATED');
    const second = await request(await open(), { type: 'CREATE_ROOM' }, 'ROOM_ERROR');
    expect(second.code).toBe('SERVER_BUSY');

    const closeCode = (ws: WebSocket) => new Promise<number>((r) => ws.once('close', r));
    const big = await open();
    const bigClosed = closeCode(big);
    big.send('x'.repeat(100_000));
    expect(await bigClosed).toBe(1009);

    const flood = await open();
    const floodClosed = closeCode(flood);
    for (let i = 0; i < 3000; i++) flood.send('{"type":"RELAY_IMU"}');
    expect(await floodClosed).toBe(1008);
  });
});
