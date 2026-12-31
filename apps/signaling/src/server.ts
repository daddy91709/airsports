import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CHARACTER_CATALOG,
  DEFAULT_SLOT_THEME_COLORS,
  MAX_PLAYERS_PER_ROOM,
  PROTOCOL_VERSION,
  WS_CLOSE_REPLACED,
  type CharacterId,
  type PlayerSummary,
  type ResumeSeat,
  type SignalingMessage,
  type ThemeColorId,
  generateRoomCode,
  isValidCharacterId,
  isValidRoomCode,
  isRecord,
  isValidThemeColorId,
  normalizeRoomCode,
  safeJsonParse,
} from '@airsports/protocol';

interface PlayerSeat {
  id: string;
  guestId: string | null;
  name: string;
  slot: number;
  ws: WebSocket | null;
  connected: boolean;
  calibrated: boolean;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  disconnectedAt: number | null;
}

interface RoomState {
  code: string;
  hostId: string;
  hostWs: WebSocket | null;
  resumeToken: string;
  /** Pending teardown while the host's signaling link is down. */
  hostGraceTimer: NodeJS.Timeout | null;
  seats: Map<string, PlayerSeat>;
  createdAt: number;
}

export interface SignalingServerOptions {
  port?: number;
  host?: string;
  tls?: { key: Buffer; cert: Buffer } | null;
  /** How long a room survives without its host before it is closed. */
  hostGraceMs?: number;
  /** Same, when the TV page was closed on purpose: just enough to come back from a page reload. */
  hostReloadGraceMs?: number;
  /** How long an offline player's seat and character stay reserved when someone else needs them. */
  seatReserveMs?: number;
  /** How long a seat must be offline before it can be reclaimed by name from another browser. */
  nameReclaimDelayMs?: number;
  maxRooms?: number;
}

/** Largest legitimate message is an SDP offer (a few KB). */
const MAX_PAYLOAD_BYTES = 64 * 1024;
/** Token bucket per socket; a phone streams IMU at 60 Hz and the host fans out to 4 phones. */
const MAX_MESSAGES_PER_SEC = 400;
const MAX_MESSAGE_BURST = 800;
/** 1000 normal, 1001 tab closed, 1005 `ws.close()` without a code. Anything else is a lost link. */
const DELIBERATE_CLOSE_CODES: ReadonlySet<number> = new Set([1000, 1001, 1005]);

function tokensMatch(a: string, b: unknown): boolean {
  if (typeof b !== 'string' || b.length !== a.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'latin1'), Buffer.from(b, 'latin1'));
}

function parseResumeSeats(value: unknown): ResumeSeat[] {
  if (!Array.isArray(value)) return [];
  const seats: ResumeSeat[] = [];
  for (const raw of value.slice(0, MAX_PLAYERS_PER_ROOM) as unknown[]) {
    if (!isRecord(raw)) continue;
    const { playerId, guestId, name, slot, characterId, themeColor } = raw;
    if (typeof playerId !== 'string' || !/^p\d_[0-9a-f]{6}$/.test(playerId)) continue;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > MAX_PLAYERS_PER_ROOM) continue;
    if (!isValidCharacterId(characterId) || !isValidThemeColorId(themeColor)) continue;
    if (seats.some((s) => s.playerId === playerId || s.slot === slot || s.characterId === characterId)) continue;
    seats.push({
      playerId,
      guestId: typeof guestId === 'string' && guestId ? guestId.slice(0, 64) : null,
      name: (typeof name === 'string' && name.trim().slice(0, 18)) || `Player ${slot}`,
      slot,
      characterId,
      themeColor,
    });
  }
  return seats;
}

export interface RunningSignalingServer {
  port: number;
  protocol: 'ws' | 'wss';
  close: () => Promise<void>;
  getRoomCount: () => number;
}

function sendJson(ws: WebSocket | null | undefined, msg: SignalingMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export async function createSignalingServer(
  options: SignalingServerOptions = {},
): Promise<RunningSignalingServer> {
  const hostGraceMs = options.hostGraceMs ?? 60_000;
  const hostReloadGraceMs = options.hostReloadGraceMs ?? 20_000;
  const seatReserveMs = options.seatReserveMs ?? 120_000;
  const nameReclaimDelayMs = options.nameReclaimDelayMs ?? 8_000;
  const maxRooms = options.maxRooms ?? 500;
  const rooms = new Map<string, RoomState>();
  const socketMeta = new Map<
    WebSocket,
    { role: 'host' | 'controller'; roomCode: string; peerId: string }
  >();

  const isSeatAbandoned = (seat: PlayerSeat): boolean =>
    !seat.connected && seat.disconnectedAt !== null && Date.now() - seat.disconnectedAt >= seatReserveMs;

  const releaseSeat = (room: RoomState, seat: PlayerSeat): void => {
    room.seats.delete(seat.id);
    sendJson(room.hostWs, {
      type: 'PLAYER_LEFT',
      v: PROTOCOL_VERSION,
      roomCode: room.code,
      playerId: seat.id,
      reason: 'expired',
    });
  };

  const getTakenCharacters = (room: RoomState, excludePlayerId?: string): CharacterId[] => {
    const taken: CharacterId[] = [];
    for (const seat of room.seats.values()) {
      if ((excludePlayerId && seat.id === excludePlayerId) || isSeatAbandoned(seat)) continue;
      if (!taken.includes(seat.characterId)) {
        taken.push(seat.characterId);
      }
    }
    return taken;
  };

  const pickFirstAvailableCharacter = (taken: readonly CharacterId[]): CharacterId => {
    const takenSet = new Set<CharacterId>(taken);
    for (const spec of CHARACTER_CATALOG) {
      if (!takenSet.has(spec.id)) return spec.id;
    }
    return CHARACTER_CATALOG[0]!.id;
  };

  const requestHandler: http.RequestListener = (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          uptimeSec: Math.round(process.uptime()),
        }),
      );
      return;
    }

    const roomMatch = /^\/room\/([^/]+)$/.exec(pathname);
    if (roomMatch && req.method === 'GET') {
      let rawParam = roomMatch[1] ?? '';
      try {
        rawParam = decodeURIComponent(rawParam);
      } catch {
        // keep rawParam
      }
      const code = normalizeRoomCode(rawParam);
      const room = rooms.get(code);
      if (!room) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            exists: false,
            roomCode: code,
            playerCount: 0,
            maxPlayers: MAX_PLAYERS_PER_ROOM,
            takenCharacters: [],
            mySeat: null,
          }),
        );
        return;
      }

      const guestIdParam = (url.searchParams.get('guestId') ?? '').trim();
      let mySeat: PlayerSeat | null = null;
      if (guestIdParam) {
        for (const seat of room.seats.values()) {
          if (seat.guestId && seat.guestId === guestIdParam) {
            mySeat = seat;
            break;
          }
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          exists: true,
          roomCode: room.code,
          playerCount: Array.from(room.seats.values()).filter((s) => !isSeatAbandoned(s)).length,
          maxPlayers: MAX_PLAYERS_PER_ROOM,
          takenCharacters: getTakenCharacters(room),
          mySeat: mySeat
            ? {
                playerId: mySeat.id,
                slot: mySeat.slot,
                name: mySeat.name,
                characterId: mySeat.characterId,
                themeColor: mySeat.themeColor,
                connected: mySeat.connected,
              }
            : null,
        }),
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('AirSports Signaling Server');
  };

  const server = options.tls
    ? https.createServer({ key: options.tls.key, cert: options.tls.cert }, requestHandler)
    : http.createServer(requestHandler);

  const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD_BYTES });
  const aliveSockets = new WeakSet<WebSocket>();

  // Periodic WebSocket keepalive so half-open mobile sockets are cleaned up promptly
  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (!aliveSockets.has(client)) {
        client.terminate();
        continue;
      }
      aliveSockets.delete(client);
      try {
        client.ping();
      } catch {
        client.terminate();
      }
    }
  }, 20000);
  heartbeatInterval.unref?.();

  const makeSummary = (seat: PlayerSeat): PlayerSummary => ({
    playerId: seat.id,
    sessionId: seat.id,
    accountId: null,
    name: seat.name,
    slot: seat.slot,
    connected: seat.connected && seat.ws?.readyState === WebSocket.OPEN,
    calibrated: seat.calibrated,
    transport: seat.connected && seat.ws?.readyState === WebSocket.OPEN ? 'connecting' : 'disconnected',
    characterId: seat.characterId,
    themeColor: seat.themeColor,
  });

  const makePlayerSummaries = (room: RoomState): PlayerSummary[] =>
    Array.from(room.seats.values())
      .sort((a, b) => a.slot - b.slot)
      .map(makeSummary);

  const allocateRoomCode = (preferred?: string): string | null => {
    if (rooms.size >= maxRooms) return null;
    if (preferred) {
      const norm = normalizeRoomCode(preferred);
      if (isValidRoomCode(norm) && !rooms.has(norm)) return norm;
    }
    for (let i = 0; i < 64; i++) {
      const code = generateRoomCode();
      if (!rooms.has(code)) return code;
    }
    return null;
  };

  const allocateSlot = (room: RoomState): number => {
    const used = new Set(Array.from(room.seats.values()).map((s) => s.slot));
    for (let s = 1; s <= MAX_PLAYERS_PER_ROOM; s++) {
      if (!used.has(s)) return s;
    }
    return -1;
  };

  const closeRoom = (room: RoomState, reason: 'ended' | 'timeout'): void => {
    if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
    rooms.delete(room.code);
    for (const seat of room.seats.values()) {
      if (!seat.ws) continue;
      sendJson(seat.ws, {
        type: 'HOST_DISCONNECTED',
        v: PROTOCOL_VERSION,
        roomCode: room.code,
        reason,
      });
      socketMeta.delete(seat.ws);
      // Phones still linked over WebRTC notice the close and rejoin once the host is back
      if (reason === 'timeout') seat.ws.close(1012);
    }
  };

  /** `switched`: the socket stays open but moves to another room. */
  const cleanupSocket = (ws: WebSocket, why: 'switched' | 'closed' | 'lost'): void => {
    const meta = socketMeta.get(ws);
    if (!meta) return;
    socketMeta.delete(ws);

    const room = rooms.get(meta.roomCode);
    if (!room) return;

    if (meta.role === 'host') {
      if (room.hostWs !== ws) return;
      if (why === 'switched') {
        closeRoom(room, 'ended');
        return;
      }
      room.hostWs = null;
      room.hostGraceTimer =
        why === 'closed'
          ? setTimeout(() => closeRoom(room, 'ended'), hostReloadGraceMs)
          : setTimeout(() => closeRoom(room, 'timeout'), hostGraceMs);
      room.hostGraceTimer.unref();
    } else {
      const seat = room.seats.get(meta.peerId);
      // Guard: if the player already reclaimed this seat with a newer socket, do not clobber it
      if (!seat || seat.ws !== ws) return;
      seat.ws = null;
      seat.connected = false;
      seat.disconnectedAt = Date.now();
      sendJson(room.hostWs, {
        type: 'PLAYER_LEFT',
        v: PROTOCOL_VERSION,
        roomCode: room.code,
        playerId: seat.id,
        reason: why === 'lost' ? 'disconnected' : 'left',
      });
    }
  };

  /** Hands a room back to the host that created it. Returns false if the token does not match. */
  const resumeRoom = (ws: WebSocket, code: string, token: unknown): boolean => {
    const room = rooms.get(code);
    if (!room || !tokensMatch(room.resumeToken, token)) return false;
    const staleWs = room.hostWs;
    if (staleWs && staleWs !== ws) {
      socketMeta.delete(staleWs);
      staleWs.close(WS_CLOSE_REPLACED);
    }
    if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
    room.hostGraceTimer = null;
    room.hostWs = ws;
    socketMeta.set(ws, { role: 'host', roomCode: code, peerId: room.hostId });
    sendJson(ws, {
      type: 'ROOM_CREATED',
      v: PROTOCOL_VERSION,
      roomCode: code,
      hostId: room.hostId,
      resumeToken: room.resumeToken,
      players: makePlayerSummaries(room),
    });
    return true;
  };

  wss.on('connection', (ws) => {
    aliveSockets.add(ws);
    let tokens = MAX_MESSAGE_BURST;
    let lastRefillMs = Date.now();
    ws.on('pong', () => {
      aliveSockets.add(ws);
    });
    ws.on('message', (rawData) => {
      aliveSockets.add(ws);
      const now = Date.now();
      tokens = Math.min(MAX_MESSAGE_BURST, tokens + ((now - lastRefillMs) / 1000) * MAX_MESSAGES_PER_SEC);
      lastRefillMs = now;
      if (tokens < 1) {
        ws.close(1008, 'Rate limit exceeded');
        return;
      }
      tokens -= 1;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        const parsed = safeJsonParse(text) as SignalingMessage | null;
        if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            v: PROTOCOL_VERSION,
            code: 'BAD_MESSAGE',
            message: 'Invalid JSON signaling message',
          });
          return;
        }

        switch (parsed.type) {
          case 'CREATE_ROOM': {
            cleanupSocket(ws, 'switched');
            const preferred =
              typeof parsed.preferredCode === 'string' ? parsed.preferredCode : undefined;
            if (preferred && resumeRoom(ws, normalizeRoomCode(preferred), parsed.resumeToken)) return;
            const roomCode = allocateRoomCode(preferred);
            if (!roomCode) {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'SERVER_BUSY',
                message: 'Too many active rooms, try again shortly',
              });
              return;
            }
            const resumeToken = crypto.randomBytes(16).toString('hex');
            const seats = new Map<string, PlayerSeat>();
            for (const { playerId, ...rest } of parseResumeSeats(parsed.seats)) {
              seats.set(playerId, {
                ...rest,
                id: playerId,
                ws: null,
                connected: false,
                calibrated: true,
                disconnectedAt: Date.now(),
              });
            }
            const hostId = `host_${crypto.randomBytes(4).toString('hex')}`;
            rooms.set(roomCode, {
              code: roomCode,
              hostId,
              hostWs: ws,
              resumeToken,
              hostGraceTimer: null,
              seats,
              createdAt: Date.now(),
            });
            socketMeta.set(ws, { role: 'host', roomCode, peerId: hostId });
            sendJson(ws, {
              type: 'ROOM_CREATED',
              v: PROTOCOL_VERSION,
              roomCode,
              hostId,
              resumeToken,
            });
            return;
          }

          case 'JOIN_ROOM': {
            cleanupSocket(ws, 'switched');
            const rawCode = typeof parsed.roomCode === 'string' ? parsed.roomCode : '';
            const code = normalizeRoomCode(rawCode);
            const room = rooms.get(code);
            if (!room) {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'INVALID_ROOM',
                message: `Room ${code || '(empty)'} not found`,
              });
              return;
            }

            const rawName = typeof parsed.playerName === 'string' ? parsed.playerName : '';
            const cleanName = rawName.trim().slice(0, 18);
            const guestId =
              typeof parsed.guestId === 'string' && parsed.guestId.trim().length > 0
                ? parsed.guestId.trim().slice(0, 64)
                : null;
            const requestedChar = isValidCharacterId(parsed.characterId)
              ? parsed.characterId
              : undefined;
            const requestedColor = isValidThemeColorId(parsed.themeColor)
              ? parsed.themeColor
              : undefined;

            // 1. Attempt to reclaim an existing seat by guestId, or offline seat by matching name
            let reclaimSeat: PlayerSeat | null = null;
            if (guestId) {
              for (const seat of room.seats.values()) {
                if (seat.guestId && seat.guestId === guestId) {
                  reclaimSeat = seat;
                  break;
                }
              }
            }
            if (!reclaimSeat && cleanName) {
              const lower = cleanName.toLowerCase();
              for (const seat of room.seats.values()) {
                const offlineMs = seat.disconnectedAt === null ? 0 : Date.now() - seat.disconnectedAt;
                if (
                  !seat.connected &&
                  offlineMs >= nameReclaimDelayMs &&
                  seat.name.toLowerCase() === lower
                ) {
                  reclaimSeat = seat;
                  break;
                }
              }
            }

            if (reclaimSeat) {
              const takenByOthers = getTakenCharacters(room, reclaimSeat.id);
              // A returning player whose character was reassigned meanwhile gets a free one
              if (!requestedChar && takenByOthers.includes(reclaimSeat.characterId)) {
                reclaimSeat.characterId = pickFirstAvailableCharacter(takenByOthers);
              }
              if (requestedChar && takenByOthers.includes(requestedChar)) {
                sendJson(ws, {
                  type: 'ROOM_ERROR',
                  v: PROTOCOL_VERSION,
                  code: 'CHARACTER_TAKEN',
                  message: 'That character is already chosen by another player.',
                  takenCharacters: getTakenCharacters(room),
                });
                return;
              }

              // Detach any zombie socket cleanly before replacing
              if (reclaimSeat.ws && reclaimSeat.ws !== ws) {
                const oldWs = reclaimSeat.ws;
                socketMeta.delete(oldWs);
                try {
                  oldWs.close(WS_CLOSE_REPLACED);
                } catch {
                  // ignore
                }
              }

              // Adopt reclaiming client's guestId so future /room lookups & reconnects match this seat
              if (guestId) {
                reclaimSeat.guestId = guestId;
              }
              if (cleanName) {
                reclaimSeat.name = cleanName;
              }
              if (requestedChar) {
                reclaimSeat.characterId = requestedChar;
              }
              if (requestedColor) {
                reclaimSeat.themeColor = requestedColor;
              }
              reclaimSeat.ws = ws;
              reclaimSeat.connected = true;
              reclaimSeat.disconnectedAt = null;
              socketMeta.set(ws, { role: 'controller', roomCode: code, peerId: reclaimSeat.id });

              const summary = makeSummary(reclaimSeat);
              sendJson(ws, {
                type: 'ROOM_JOINED',
                v: PROTOCOL_VERSION,
                roomCode: code,
                playerId: reclaimSeat.id,
                hostId: room.hostId,
                slot: reclaimSeat.slot,
                characterId: reclaimSeat.characterId,
                themeColor: reclaimSeat.themeColor,
                reconnected: true,
                players: makePlayerSummaries(room),
              });
              sendJson(room.hostWs, {
                type: 'PLAYER_JOINED',
                v: PROTOCOL_VERSION,
                roomCode: code,
                player: summary,
                guestId: reclaimSeat.guestId,
                keepRtc: parsed.keepRtc === true,
              });
              return;
            }

            // 2. Allocate a brand new seat, freeing the one left empty the longest if the room is full
            if (allocateSlot(room) < 0) {
              const abandoned = Array.from(room.seats.values())
                .filter(isSeatAbandoned)
                .sort((a, b) => (a.disconnectedAt ?? 0) - (b.disconnectedAt ?? 0))[0];
              if (abandoned) releaseSeat(room, abandoned);
            }
            const slot = allocateSlot(room);
            if (slot < 0) {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'ROOM_FULL',
                message: 'Room is full (max 4 players)',
              });
              return;
            }

            const taken = getTakenCharacters(room);
            if (requestedChar && taken.includes(requestedChar)) {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'CHARACTER_TAKEN',
                message: 'That character is already chosen by another player.',
                takenCharacters: taken,
              });
              return;
            }

            const characterId = requestedChar ?? pickFirstAvailableCharacter(taken);
            for (const other of [...room.seats.values()]) {
              if (other.characterId === characterId) releaseSeat(room, other);
            }
            const themeColor =
              requestedColor ??
              DEFAULT_SLOT_THEME_COLORS[(slot - 1) % DEFAULT_SLOT_THEME_COLORS.length]!;
            const playerId = `p${slot}_${crypto.randomBytes(3).toString('hex')}`;
            const name = cleanName || `Player ${slot}`;

            const seat: PlayerSeat = {
              id: playerId,
              guestId,
              name,
              slot,
              ws,
              connected: true,
              calibrated: false,
              characterId,
              themeColor,
              disconnectedAt: null,
            };
            room.seats.set(playerId, seat);
            socketMeta.set(ws, { role: 'controller', roomCode: code, peerId: playerId });

            const summary = makeSummary(seat);
            sendJson(ws, {
              type: 'ROOM_JOINED',
              v: PROTOCOL_VERSION,
              roomCode: code,
              playerId,
              hostId: room.hostId,
              slot,
              characterId,
              themeColor,
              reconnected: false,
              players: makePlayerSummaries(room),
            });

            sendJson(room.hostWs, {
              type: 'PLAYER_JOINED',
              v: PROTOCOL_VERSION,
              roomCode: code,
              player: summary,
              guestId,
            });
            return;
          }

          case 'RTC_OFFER':
          case 'RTC_ANSWER':
          case 'RTC_ICE_CANDIDATE': {
            const meta = socketMeta.get(ws);
            if (!meta) return;
            const room = rooms.get(meta.roomCode);
            if (!room) return;
            if (typeof parsed.targetId !== 'string') {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'BAD_MESSAGE',
                message: 'Missing targetId in WebRTC signaling message',
              });
              return;
            }

            // The host is reconnecting: the phone falls back to the relay and retries on its own
            if (parsed.targetId === room.hostId && !room.hostWs) return;
            const targetWs =
              parsed.targetId === room.hostId
                ? room.hostWs
                : room.seats.get(parsed.targetId)?.ws;
            if (!targetWs || targetWs.readyState !== WebSocket.OPEN) {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'PEER_NOT_FOUND',
                message: `Target peer ${parsed.targetId} not found`,
              });
              return;
            }
            sendJson(targetWs, {
              ...parsed,
              fromId: meta.peerId,
              roomCode: room.code,
            });
            return;
          }

          case 'RELAY_CTRL':
          case 'RELAY_IMU': {
            const meta = socketMeta.get(ws);
            if (!meta) return;
            const room = rooms.get(meta.roomCode);
            if (!room) return;
            if (!parsed.payload || typeof parsed.payload !== 'object') {
              sendJson(ws, {
                type: 'ROOM_ERROR',
                v: PROTOCOL_VERSION,
                code: 'BAD_MESSAGE',
                message: 'Missing relay payload',
              });
              return;
            }

            if (meta.role === 'controller') {
              if (parsed.type === 'RELAY_CTRL' && parsed.payload.type === 'CALIBRATED') {
                const seat = room.seats.get(meta.peerId);
                if (seat) seat.calibrated = true;
              }
              sendJson(room.hostWs, {
                ...parsed,
                fromId: meta.peerId,
                roomCode: room.code,
              });
            } else {
              if (typeof parsed.targetId === 'string' && parsed.targetId) {
                const target = room.seats.get(parsed.targetId);
                if (target?.ws) {
                  sendJson(target.ws, {
                    ...parsed,
                    fromId: room.hostId,
                    roomCode: room.code,
                  });
                }
              } else {
                for (const seat of room.seats.values()) {
                  if (seat.ws) {
                    sendJson(seat.ws, {
                      ...parsed,
                      fromId: room.hostId,
                      roomCode: room.code,
                    });
                  }
                }
              }
            }
            return;
          }

          default:
            return;
        }
      } catch {
        sendJson(ws, {
          type: 'ROOM_ERROR',
          v: PROTOCOL_VERSION,
          code: 'BAD_MESSAGE',
          message: 'Malformed signaling message',
        });
      }
    });

    ws.on('close', (code) => cleanupSocket(ws, DELIBERATE_CLOSE_CODES.has(code) ? 'closed' : 'lost'));
    ws.on('error', () => cleanupSocket(ws, 'lost'));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 8787, options.host ?? '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : (options.port ?? 8787);

  return {
    port: actualPort,
    protocol: options.tls ? 'wss' : 'ws',
    getRoomCount: () => rooms.size,
    close: async () => {
      clearInterval(heartbeatInterval);
      for (const room of rooms.values()) {
        if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
      }
      rooms.clear();
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
