import type { CtrlMessage, PlayerSummary } from './messages.js';

/**
 * Transport abstraction decoupling Host game logic from the underlying room broker.
 * Implemented today by `HostTransport` (local signaling + WebRTC/WS fallback), and
 * extensible later with `RemoteMatchTransport` (e.g., Cloudflare Durable Object match sync).
 */
export interface RoomTransport {
  connect(endpointUrl: string): void;
  getRoomCode(): string;
  getPlayers(): PlayerSummary[];
  sendCtrlToPeer(playerId: string, msg: CtrlMessage): void;
  broadcastCtrl(msg: CtrlMessage): void;
  dispose(): void;
}
