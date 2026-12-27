import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CHARACTER_CATALOG,
  DEFAULT_SLOT_THEME_COLORS,
  MAX_PLAYERS_PER_ROOM,
  PROTOCOL_VERSION,
  type CharacterId,
  type PlayerSummary,
  type SignalingMessage,
  type ThemeColorId,
  generateRoomCode,
  isValidCharacterId,
  isValidRoomCode,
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
  hostWs: WebSocket;
  seats: Map<string, PlayerSeat>;
  createdAt: number;
}

export interface SignalingServerOptions {
  port?: number;
  host?: string;
  tls?: { key: Buffer; cert: Buffer } | null;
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
  const rooms = new Map<string, RoomState>();
  const socketMeta = new Map<
    WebSocket,
    { role: 'host' | 'controller'; roomCode: string; peerId: string }
  >();

  const getTakenCharacters = (room: RoomState, excludePlayerId?: string): CharacterId[] => {
    const taken: CharacterId[] = [];
    for (const seat of room.seats.values()) {
      if (excludePlayerId && seat.id === excludePlayerId) continue;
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
          playerCount: room.seats.size,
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

  const wss = new WebSocketServer({ server });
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

  const allocateRoomCode = (preferred?: string): string => {
    if (preferred) {
      const norm = normalizeRoomCode(preferred);
      if (isValidRoomCode(norm) && !rooms.has(norm)) return norm;
    }
    for (let i = 0; i < 64; i++) {
      const code = generateRoomCode();
      if (!rooms.has(code)) return code;
    }
    return generateRoomCode();
  };

  const allocateSlot = (room: RoomState): number => {
    const used = new Set(Array.from(room.seats.values()).map((s) => s.slot));
    for (let s = 1; s <= MAX_PLAYERS_PER_ROOM; s++) {
      if (!used.has(s)) return s;
    }
    return -1;
  };

  const cleanupSocket = (ws: WebSocket): void => {
    const meta = socketMeta.get(ws);
    if (!meta) return;
    socketMeta.delete(ws);

    const room = rooms.get(meta.roomCode);
    if (!room) return;

    if (meta.role === 'host') {
      if (room.hostWs !== ws) return;
      for (const seat of room.seats.values()) {
        if (seat.ws) {
          sendJson(seat.ws, {
            type: 'HOST_DISCONNECTED',
            v: PROTOCOL_VERSION,
            roomCode: room.code,
          });
          socketMeta.delete(seat.ws);
        }
      }
      rooms.delete(room.code);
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
        reason: 'disconnected',
      });
    }
  };

  wss.on('connection', (ws) => {
    aliveSockets.add(ws);
    ws.on('pong', () => {
      aliveSockets.add(ws);
    });
    ws.on('message', (rawData) => {
      aliveSockets.add(ws);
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
            cleanupSocket(ws);
            const preferred =
              typeof parsed.preferredCode === 'string' ? parsed.preferredCode : undefined;
            const roomCode = allocateRoomCode(preferred);
            const hostId = `host_${crypto.randomBytes(4).toString('hex')}`;
            rooms.set(roomCode, {
              code: roomCode,
              hostId,
              hostWs: ws,
              seats: new Map(),
              createdAt: Date.now(),
            });
            socketMeta.set(ws, { role: 'host', roomCode, peerId: hostId });
            sendJson(ws, {
              type: 'ROOM_CREATED',
              v: PROTOCOL_VERSION,
              roomCode,
              hostId,
            });
            return;
          }

          case 'JOIN_ROOM': {
            cleanupSocket(ws);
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
                if (!seat.connected && seat.name.toLowerCase() === lower) {
                  reclaimSeat = seat;
                  break;
                }
              }
            }

            if (reclaimSeat) {
              const takenByOthers = getTakenCharacters(room, reclaimSeat.id);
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
                  oldWs.close();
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
              });
              return;
            }

            // 2. Allocate a brand new seat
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

    ws.on('close', () => cleanupSocket(ws));
    ws.on('error', () => cleanupSocket(ws));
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
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
