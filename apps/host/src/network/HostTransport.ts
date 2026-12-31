import {
  DATA_CHANNELS,
  PROTOCOL_VERSION,
  SequenceGuard,
  WEBRTC_FALLBACK_TIMEOUT_MS,
  WS_CLOSE_REPLACED,
  type CtrlMessage,
  type ImuAimPoseMessage,
  type PlayerSummary,
  type PointerPoseMessage,
  type ResumeSeat,
  type RoomTransport,
  type SignalingMessage,
  type TransportMode,
  isControllerCtrlMessage,
  isImuAimPoseMessage,
  isPointerPoseMessage,
  safeJsonParse,
} from '@airsports/protocol';

interface ConnectedPeer {
  summary: PlayerSummary;
  guestId: string | null;
  /** False while the phone has no signaling link and is reachable over WebRTC only. */
  signalingAlive: boolean;
  pc: RTCPeerConnection | null;
  imuDc: RTCDataChannel | null;
  ctrlDc: RTCDataChannel | null;
  remoteDescSet: boolean;
  pendingIceCandidates: RTCIceCandidateInit[];
  seqGuard: SequenceGuard;
  fallbackTimer: number | null;
}

/** What a reloaded TV page needs to take its room back. */
export interface HostRoomSession {
  roomCode: string;
  resumeToken: string;
  seats: ResumeSeat[];
}

export interface HostTransportCallbacks {
  onRoomCreated: (roomCode: string) => void;
  onPlayersChange: (players: PlayerSummary[]) => void;
  onPeerReady?: (playerId: string) => void;
  onImuPose: (playerId: string, msg: ImuAimPoseMessage) => void;
  onPointerPose?: (playerId: string, msg: PointerPoseMessage) => void;
  onCtrlMessage: (playerId: string, msg: CtrlMessage) => void;
  onStatusChange: (status: 'connecting' | 'online' | 'offline') => void;
  /** The same party was opened in another window, which now owns the room. */
  onReplaced?: () => void;
}

/** ICE often recovers from `disconnected` by itself (Wi-Fi roaming, short radio loss). */
const ICE_RECOVERY_MS = 4000;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/**
 * Host-side hybrid transport managing room creation, multiple controller peers,
 * dual-channel WebRTC DataChannels (`imu` unordered + `ctrl` reliable),
 * per-peer monotonic `SequenceGuard`, and automatic 2.5s WebSocket fallback.
 */
export class HostTransport implements RoomTransport {
  private ws: WebSocket | null = null;
  private roomCode = '';
  private hostId = '';
  private resumeToken = '';
  private peers = new Map<string, ConnectedPeer>();
  private reconnectTimer: number | null = null;
  private signalingUrl = '';
  private disposed = false;

  constructor(private readonly cb: HostTransportCallbacks) {}

  public getRoomCode(): string {
    return this.roomCode;
  }

  public getPlayers(): PlayerSummary[] {
    return Array.from(this.peers.values())
      .map((p) => ({ ...p.summary }))
      .sort((a, b) => a.slot - b.slot);
  }

  public connect(signalingUrl: string): void {
    this.signalingUrl = signalingUrl;
    this.disposed = false;
    this.openSocket();
  }

  public getSession(): HostRoomSession | null {
    if (!this.roomCode) return null;
    return { roomCode: this.roomCode, resumeToken: this.resumeToken, seats: this.getSeats() };
  }

  /** Loads the room of a previous page load. Call before `connect()`: phones start offline and rejoin on their own. */
  public restoreSession({ roomCode, resumeToken, seats }: HostRoomSession): void {
    this.roomCode = roomCode;
    this.resumeToken = resumeToken;
    for (const { guestId, ...seat } of seats) {
      this.peers.set(
        seat.playerId,
        this.createPeer(
          {
            ...seat,
            sessionId: seat.playerId,
            accountId: null,
            connected: false,
            calibrated: true,
            transport: 'disconnected',
          },
          guestId,
          false,
        ),
      );
    }
    this.emitPlayers();
  }

  private getSeats(): ResumeSeat[] {
    return Array.from(this.peers.values(), ({ guestId, summary: s }) => ({
      playerId: s.playerId,
      guestId,
      name: s.name,
      slot: s.slot,
      characterId: s.characterId,
      themeColor: s.themeColor,
    }));
  }

  private openSocket(): void {
    if (this.disposed) return;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cb.onStatusChange('connecting');

    const ws = new WebSocket(this.signalingUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.cb.onStatusChange('online');
      this.sendSignal({
        type: 'CREATE_ROOM',
        v: PROTOCOL_VERSION,
        preferredCode: this.roomCode || undefined,
        resumeToken: this.resumeToken || undefined,
        seats: this.roomCode ? this.getSeats() : undefined,
      });
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      const parsed = safeJsonParse(String(ev.data)) as SignalingMessage | null;
      if (!parsed || typeof parsed !== 'object') return;
      this.handleSignaling(parsed);
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (ev.code === WS_CLOSE_REPLACED) {
        // Free the phones still linked to this window so they move to the new one
        this.disposed = true;
        for (const peer of this.peers.values()) this.markOffline(peer);
        this.emitPlayers();
        this.cb.onStatusChange('offline');
        this.cb.onReplaced?.();
        return;
      }
      // Phones linked over WebRTC keep playing; the others wait, seat and wins intact, for the room to resume
      let changed = false;
      for (const peer of this.peers.values()) {
        peer.signalingAlive = false;
        if (peer.summary.connected && !this.isRtcOpen(peer)) {
          this.markOffline(peer);
          changed = true;
        }
      }
      if (changed) this.emitPlayers();
      this.cb.onStatusChange('offline');
      if (!this.disposed) {
        if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2500);
      }
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.cb.onStatusChange('offline');
    });
  }

  public sendCtrlToPeer(playerId: string, msg: CtrlMessage): void {
    const peer = this.peers.get(playerId);
    if (!peer || !peer.summary.connected) return;

    if (peer.summary.transport === 'webrtc' && peer.ctrlDc?.readyState === 'open') {
      try {
        peer.ctrlDc.send(JSON.stringify(msg));
        return;
      } catch {
        // fall through to WS relay
      }
    }

    if (this.ws?.readyState === WebSocket.OPEN && this.roomCode) {
      this.sendSignal({
        type: 'RELAY_CTRL',
        v: PROTOCOL_VERSION,
        roomCode: this.roomCode,
        targetId: playerId,
        payload: msg,
      });
    }
  }

  public broadcastCtrl(msg: CtrlMessage): void {
    for (const playerId of this.peers.keys()) {
      this.sendCtrlToPeer(playerId, msg);
    }
  }

  private handleSignaling(msg: SignalingMessage): void {
    switch (msg.type) {
      case 'ROOM_CREATED': {
        this.roomCode = msg.roomCode;
        this.hostId = msg.hostId;
        this.resumeToken = msg.resumeToken ?? '';
        this.cb.onRoomCreated(msg.roomCode);
        if (msg.players) this.syncResumedPlayers(msg.players);
        return;
      }

      case 'PLAYER_JOINED': {
        const existing = this.peers.get(msg.player.playerId);
        const keepRtc = Boolean(existing && msg.keepRtc && this.isRtcOpen(existing));
        if (existing && keepRtc) {
          existing.signalingAlive = true;
          existing.guestId = msg.guestId ?? null;
          existing.summary = { ...existing.summary, connected: true, transport: 'webrtc' };
          this.emitPlayers();
          return;
        }
        this.admitPeer(msg.player, msg.guestId ?? null);
        this.emitPlayers();
        this.cb.onPeerReady?.(msg.player.playerId);
        return;
      }

      case 'PLAYER_LEFT': {
        const peer = this.peers.get(msg.playerId);
        if (!peer) return;
        peer.signalingAlive = false;
        if (msg.reason !== 'left' && this.isRtcOpen(peer)) return;
        this.markOffline(peer);
        if (msg.reason === 'expired') this.peers.delete(msg.playerId);
        this.emitPlayers();
        return;
      }

      case 'ROOM_ERROR': {
        // No room was opened: drop the socket so the regular retry loop asks again
        if (msg.code === 'SERVER_BUSY') this.ws?.close();
        return;
      }

      case 'RTC_OFFER': {
        const peer = this.peers.get(msg.fromId);
        if (!peer) return;
        void this.acceptOffer(peer, msg.sdp);
        return;
      }

      case 'RTC_ICE_CANDIDATE': {
        const peer = this.peers.get(msg.fromId);
        if (!peer) return;
        if (peer.pc && peer.remoteDescSet) {
          void peer.pc.addIceCandidate(msg.candidate).catch(() => undefined);
        } else {
          peer.pendingIceCandidates.push(msg.candidate);
        }
        return;
      }

      case 'RELAY_IMU': {
        const fromId = msg.fromId;
        if (!fromId) return;
        const peer = this.peers.get(fromId);
        if (!peer) return;
        if (peer.summary.transport === 'connecting') {
          this.setPeerTransport(peer, 'ws-fallback');
        }
        const pose: unknown = msg.payload;
        if (isPointerPoseMessage(pose) && peer.seqGuard.accept(pose.seq)) {
          this.cb.onPointerPose?.(fromId, pose);
        } else if (isImuAimPoseMessage(pose) && peer.seqGuard.accept(pose.seq)) {
          this.cb.onImuPose(fromId, pose);
        }
        return;
      }

      case 'RELAY_CTRL': {
        const fromId = msg.fromId;
        if (!fromId) return;
        const peer = this.peers.get(fromId);
        if (!peer) return;
        if (peer.summary.transport === 'connecting') {
          this.setPeerTransport(peer, 'ws-fallback');
        }
        if (isControllerCtrlMessage(msg.payload)) this.handlePeerCtrl(peer, msg.payload);
        return;
      }

      default:
        return;
    }
  }

  private isRtcOpen(peer: ConnectedPeer): boolean {
    return peer.ctrlDc?.readyState === 'open' && peer.imuDc?.readyState === 'open';
  }

  private markOffline(peer: ConnectedPeer): void {
    this.cleanupPeer(peer);
    peer.summary = { ...peer.summary, connected: false, transport: 'disconnected' };
  }

  /** Registers a new phone, or brings a returning one back on its existing seat. */
  private admitPeer(player: PlayerSummary, guestId: string | null): void {
    const previous = this.peers.get(player.playerId);
    if (previous) this.cleanupPeer(previous);
    const peer = this.createPeer(
      { ...player, connected: true, transport: 'connecting' },
      guestId ?? previous?.guestId ?? null,
      true,
    );
    this.peers.set(player.playerId, peer);
    this.armFallbackTimer(peer);
  }

  private createPeer(summary: PlayerSummary, guestId: string | null, signalingAlive: boolean): ConnectedPeer {
    return {
      summary,
      guestId,
      signalingAlive,
      pc: null,
      imuDc: null,
      ctrlDc: null,
      remoteDescSet: false,
      pendingIceCandidates: [],
      // A returning phone restarts its sequence from 1
      seqGuard: new SequenceGuard(),
      fallbackTimer: null,
    };
  }

  private armFallbackTimer(peer: ConnectedPeer): void {
    if (peer.fallbackTimer !== null) clearTimeout(peer.fallbackTimer);
    peer.fallbackTimer = window.setTimeout(() => {
      peer.fallbackTimer = null;
      if (peer.summary.connected && peer.summary.transport !== 'webrtc') {
        this.activatePeerWsFallback(peer, false);
      }
    }, WEBRTC_FALLBACK_TIMEOUT_MS);
  }

  /** Aligns the local players with the room the server kept while this host was away. */
  private syncResumedPlayers(players: PlayerSummary[]): void {
    const revived: string[] = [];
    for (const [id, peer] of this.peers) {
      if (!players.some((p) => p.playerId === id) && !this.isRtcOpen(peer)) this.peers.delete(id);
    }
    for (const player of players) {
      const peer = this.peers.get(player.playerId);
      if (peer) peer.signalingAlive = player.connected;
      if (!player.connected || (peer && this.isRtcOpen(peer))) continue;
      this.admitPeer(player, peer?.guestId ?? null);
      revived.push(player.playerId);
    }
    this.emitPlayers();
    for (const id of revived) this.cb.onPeerReady?.(id);
  }

  private async acceptOffer(
    peer: ConnectedPeer,
    sdp: { type: 'offer'; sdp: string },
  ): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') {
      this.activatePeerWsFallback(peer);
      return;
    }

    try {
      this.closePeerRtc(peer);
      if (peer.summary.transport === 'webrtc') {
        this.setPeerTransport(peer, 'connecting');
        this.armFallbackTimer(peer);
      }
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peer.pc = pc;

      pc.addEventListener('datachannel', (ev) => {
        if (peer.pc !== pc) return;
        const ch = ev.channel;
        if (ch.label === DATA_CHANNELS.imu) {
          peer.imuDc = ch;
          ch.addEventListener('message', (mev) => {
            if (peer.pc !== pc) return;
            const parsed = safeJsonParse(String(mev.data));
            if (isPointerPoseMessage(parsed) && peer.seqGuard.accept(parsed.seq)) {
              this.cb.onPointerPose?.(peer.summary.playerId, parsed);
            } else if (isImuAimPoseMessage(parsed) && peer.seqGuard.accept(parsed.seq)) {
              this.cb.onImuPose(peer.summary.playerId, parsed);
            }
          });
          ch.addEventListener('open', () => {
            if (peer.pc === pc) this.checkPeerRtcReady(peer);
          });
          ch.addEventListener('close', () => {
            if (peer.pc === pc && peer.summary.transport === 'webrtc') {
              this.activatePeerWsFallback(peer);
            }
          });
          if (ch.readyState === 'open') {
            this.checkPeerRtcReady(peer);
          }
        } else if (ch.label === DATA_CHANNELS.ctrl) {
          peer.ctrlDc = ch;
          ch.addEventListener('message', (mev) => {
            if (peer.pc !== pc) return;
            const parsed = safeJsonParse(String(mev.data));
            if (isControllerCtrlMessage(parsed)) {
              this.handlePeerCtrl(peer, parsed);
            }
          });
          ch.addEventListener('open', () => {
            if (peer.pc === pc) this.checkPeerRtcReady(peer);
          });
          ch.addEventListener('close', () => {
            if (peer.pc === pc && peer.summary.transport === 'webrtc') {
              this.activatePeerWsFallback(peer);
            }
          });
          if (ch.readyState === 'open') {
            this.checkPeerRtcReady(peer);
          }
        }
      });

      pc.addEventListener('icecandidate', (ev) => {
        if (peer.pc !== pc) return;
        if (ev.candidate) {
          this.sendSignal({
            type: 'RTC_ICE_CANDIDATE',
            v: PROTOCOL_VERSION,
            roomCode: this.roomCode,
            fromId: this.hostId,
            targetId: peer.summary.playerId,
            candidate: {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
              usernameFragment: ev.candidate.usernameFragment,
            },
          });
        }
      });

      pc.addEventListener('connectionstatechange', () => {
        if (peer.pc !== pc) return;
        if (pc.connectionState === 'failed') {
          this.activatePeerWsFallback(peer);
        } else if (pc.connectionState === 'disconnected') {
          window.setTimeout(() => {
            if (peer.pc === pc && pc.connectionState === 'disconnected') this.activatePeerWsFallback(peer);
          }, ICE_RECOVERY_MS);
        }
      });

      await pc.setRemoteDescription(sdp);
      if (peer.pc !== pc) return;
      peer.remoteDescSet = true;
      const queued = peer.pendingIceCandidates;
      peer.pendingIceCandidates = [];
      for (const cand of queued) {
        void pc.addIceCandidate(cand).catch(() => undefined);
      }

      const answer = await pc.createAnswer();
      if (peer.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (peer.pc !== pc) return;
      if (answer.sdp) {
        this.sendSignal({
          type: 'RTC_ANSWER',
          v: PROTOCOL_VERSION,
          roomCode: this.roomCode,
          fromId: this.hostId,
          targetId: peer.summary.playerId,
          sdp: { type: 'answer', sdp: answer.sdp },
        });
      }
    } catch {
      this.activatePeerWsFallback(peer);
    }
  }

  private activatePeerWsFallback(peer: ConnectedPeer, closeRtc = true): void {
    if (peer.fallbackTimer !== null) {
      clearTimeout(peer.fallbackTimer);
      peer.fallbackTimer = null;
    }
    if (closeRtc) {
      this.closePeerRtc(peer);
    } else if (peer.pc) {
      // Keep RTCPeerConnection alive so late ICE completion upgrades to P2P; clean up after 15s if still pending.
      const pendingPc = peer.pc;
      peer.fallbackTimer = window.setTimeout(() => {
        peer.fallbackTimer = null;
        if (peer.pc === pendingPc && peer.summary.transport !== 'webrtc') {
          this.closePeerRtc(peer);
        }
      }, 15000);
    }
    if (closeRtc && !peer.signalingAlive) {
      // WebRTC was the only link left
      this.markOffline(peer);
      this.emitPlayers();
      return;
    }
    this.setPeerTransport(peer, 'ws-fallback');
  }

  private closePeerRtc(peer: ConnectedPeer): void {
    const prevImu = peer.imuDc;
    const prevCtrl = peer.ctrlDc;
    const prevPc = peer.pc;
    peer.imuDc = null;
    peer.ctrlDc = null;
    peer.pc = null;
    peer.remoteDescSet = false;
    peer.pendingIceCandidates = [];
    try {
      prevImu?.close();
      prevCtrl?.close();
      prevPc?.close();
    } catch {
      // ignore
    }
  }

  private checkPeerRtcReady(peer: ConnectedPeer): void {
    if (this.isRtcOpen(peer)) {
      if (peer.fallbackTimer !== null) {
        clearTimeout(peer.fallbackTimer);
        peer.fallbackTimer = null;
      }
      this.setPeerTransport(peer, 'webrtc');
    }
  }

  private handlePeerCtrl(peer: ConnectedPeer, msg: CtrlMessage): void {
    if (msg.type === 'PING') {
      this.sendCtrlToPeer(peer.summary.playerId, {
        type: 'PONG',
        v: PROTOCOL_VERSION,
        id: msg.id,
        t: performance.now(),
        echoT: msg.t,
      });
      return;
    }
    if (msg.type === 'CALIBRATED') {
      peer.summary.calibrated = true;
      this.emitPlayers();
    }
    this.cb.onCtrlMessage(peer.summary.playerId, msg);
  }

  private setPeerTransport(peer: ConnectedPeer, mode: TransportMode): void {
    if (peer.summary.transport !== mode) {
      peer.summary.transport = mode;
      this.emitPlayers();
      if (mode === 'webrtc' || mode === 'ws-fallback') {
        this.cb.onPeerReady?.(peer.summary.playerId);
      }
    }
  }

  private emitPlayers(): void {
    this.cb.onPlayersChange(this.getPlayers());
  }

  private sendSignal(msg: SignalingMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private cleanupPeer(peer: ConnectedPeer): void {
    if (peer.fallbackTimer !== null) {
      clearTimeout(peer.fallbackTimer);
      peer.fallbackTimer = null;
    }
    this.closePeerRtc(peer);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    for (const p of this.peers.values()) {
      this.cleanupPeer(p);
    }
    this.peers.clear();
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}
