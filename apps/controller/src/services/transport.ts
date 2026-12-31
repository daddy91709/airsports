import {
  DATA_CHANNELS,
  PROTOCOL_VERSION,
  WEBRTC_FALLBACK_TIMEOUT_MS,
  WS_CLOSE_REPLACED,
  type CharacterId,
  type CtrlMessage,
  type ImuChannelMessage,
  type SignalingMessage,
  type ThemeColorId,
  type TransportMode,
  isCtrlMessage,
  safeJsonParse,
} from '@airsports/protocol';

export interface JoinedRoomInfo {
  roomCode: string;
  playerId: string;
  slot: number;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  reconnected: boolean;
}

export interface ControllerTransportCallbacks {
  onJoined: (info: JoinedRoomInfo) => void;
  onTransportChange: (mode: TransportMode) => void;
  onCtrlMessage: (msg: CtrlMessage) => void;
  onRttUpdate: (rttMs: number) => void;
  onError: (message: string, code?: string, takenCharacters?: CharacterId[]) => void;
  /** `final`: the seat or the room is gone, reconnecting makes no sense. */
  onDisconnect: (reason: string, final?: boolean) => void;
}

export const REPLACED_MESSAGE = 'Playing in another tab. Join to play here.';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/**
 * Dual-channel WebRTC DataChannel transport with automatic 2.5s WebSocket fallback.
 */
export class ControllerTransport {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private imuDc: RTCDataChannel | null = null;
  private ctrlDc: RTCDataChannel | null = null;

  private roomCode = '';
  private playerId = '';
  private hostId = '';
  private mode: TransportMode = 'disconnected';
  private fallbackTimer: number | null = null;
  private pingTimer: number | null = null;
  private probeTimer: number | null = null;
  private lastActivityMs = 0;
  private pingSeq = 0;
  private remoteDescSet = false;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private reopenTimer: number | null = null;
  private openSignaling: (() => void) | null = null;

  constructor(private readonly cb: ControllerTransportCallbacks) {}

  public getMode(): TransportMode {
    return this.mode;
  }

  public getPlayerId(): string {
    return this.playerId;
  }

  /** True while the host is reachable, over signaling or over WebRTC alone. */
  public isSocketOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN || this.isRtcOpen();
  }

  private isRtcOpen(): boolean {
    return this.imuDc?.readyState === 'open' && this.ctrlDc?.readyState === 'open';
  }

  public connect(
    signalingUrl: string,
    roomCode: string,
    playerName: string,
    guestId?: string,
    characterId?: CharacterId,
    themeColor?: ThemeColorId,
  ): void {
    this.disconnect();
    this.setMode('connecting');

    const open = () => {
      const ws = new WebSocket(signalingUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        this.lastActivityMs = Date.now();
        this.sendSignal({
          type: 'JOIN_ROOM',
          v: PROTOCOL_VERSION,
          roomCode,
          playerName,
          guestId,
          characterId,
          themeColor,
          keepRtc: this.isRtcOpen(),
        });
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        if (!this.isRtcOpen()) this.lastActivityMs = Date.now();
        const parsed = safeJsonParse(String(ev.data)) as SignalingMessage | null;
        if (!parsed || typeof parsed !== 'object') return;
        this.handleSignaling(parsed);
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws || this.isRtcOpen()) return;
        this.cb.onError('Could not reach signaling server. Check Wi-Fi / URL.');
      });

      ws.addEventListener('close', (ev) => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (ev.code === WS_CLOSE_REPLACED) {
          this.disconnect();
          this.cb.onDisconnect(REPLACED_MESSAGE, true);
          return;
        }
        // The P2P link is healthy: keep playing and rejoin signaling in the background
        if (this.isRtcOpen()) this.reopenSignaling();
        else this.drop();
      });
    };
    this.openSignaling = open;
    open();
  }

  private reopenSignaling(): void {
    if (this.reopenTimer !== null) clearTimeout(this.reopenTimer);
    this.reopenTimer = window.setTimeout(() => {
      this.reopenTimer = null;
      this.openSignaling?.();
    }, 3000);
  }

  private drop(): void {
    this.cleanupTimers();
    if (this.mode === 'disconnected') return;
    this.disconnect();
    this.cb.onDisconnect('Signaling connection closed');
  }

  public disconnect(): void {
    this.cleanupTimers();
    this.openSignaling = null;
    this.closePeerConnection();
    const prevWs = this.ws;
    this.ws = null;
    try {
      prevWs?.close();
    } catch {
      // ignore
    }
    this.roomCode = '';
    this.playerId = '';
    this.hostId = '';
    this.setMode('disconnected');
  }

  /**
   * Probes an allegedly-open connection (e.g. after mobile wake/visibilitychange).
   * Returns false if the socket is already closed so caller can reconnect immediately;
   * otherwise fires an immediate PING and triggers drop-recovery if no PONG arrives within 1.8s.
   */
  public probeConnection(): boolean {
    if (!this.isSocketOpen() || this.mode === 'disconnected') {
      return false;
    }
    const baseline = this.lastActivityMs;
    this.sendCtrl({
      type: 'PING',
      v: PROTOCOL_VERSION,
      id: ++this.pingSeq,
      t: performance.now(),
    });
    if (this.probeTimer !== null) clearTimeout(this.probeTimer);
    this.probeTimer = window.setTimeout(() => {
      this.probeTimer = null;
      if (this.mode !== 'disconnected' && this.lastActivityMs <= baseline) {
        this.simulateDrop();
      }
    }, 1800);
    return true;
  }

  /**
   * Simulates an abrupt network drop (leaves mode active so close handler triggers onDisconnect).
   */
  public simulateDrop(): void {
    this.closePeerConnection();
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.close();
    else this.drop();
  }

  private closePeerConnection(): void {
    const prevImu = this.imuDc;
    const prevCtrl = this.ctrlDc;
    const prevPc = this.pc;
    this.imuDc = null;
    this.ctrlDc = null;
    this.pc = null;
    this.remoteDescSet = false;
    this.pendingIceCandidates = [];
    try {
      prevImu?.close();
      prevCtrl?.close();
      prevPc?.close();
    } catch {
      // ignore
    }
  }

  public sendImu(msg: ImuChannelMessage): void {
    const tagged: ImuChannelMessage = { ...msg, playerId: this.playerId || msg.playerId };
    if (this.mode === 'webrtc' && this.imuDc && this.imuDc.readyState === 'open') {
      try {
        this.imuDc.send(JSON.stringify(tagged));
        return;
      } catch {
        // fall through to WS relay
      }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.sendSignal({
        type: 'RELAY_IMU',
        v: PROTOCOL_VERSION,
        roomCode: this.roomCode,
        payload: tagged,
      });
    }
  }

  public sendCtrl(msg: CtrlMessage): void {
    const tagged = { ...msg, playerId: this.playerId } as CtrlMessage;
    if (this.mode === 'webrtc' && this.ctrlDc && this.ctrlDc.readyState === 'open') {
      try {
        this.ctrlDc.send(JSON.stringify(tagged));
        return;
      } catch {
        // fall through to WS relay
      }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.sendSignal({
        type: 'RELAY_CTRL',
        v: PROTOCOL_VERSION,
        roomCode: this.roomCode,
        payload: tagged,
      });
    }
  }

  private handleSignaling(msg: SignalingMessage): void {
    switch (msg.type) {
      case 'ROOM_JOINED': {
        if (this.isRtcOpen() && msg.playerId === this.playerId) {
          this.hostId = msg.hostId;
          return;
        }
        this.roomCode = msg.roomCode;
        this.playerId = msg.playerId;
        this.hostId = msg.hostId;
        this.cb.onJoined({
          roomCode: msg.roomCode,
          playerId: msg.playerId,
          slot: msg.slot,
          characterId: msg.characterId,
          themeColor: msg.themeColor,
          reconnected: Boolean(msg.reconnected),
        });
        this.startWebRtcAttempt();
        this.startPingLoop();
        return;
      }
      case 'ROOM_ERROR': {
        if (this.isRtcOpen()) {
          if (msg.code === 'INVALID_ROOM') this.ws?.close();
          return;
        }
        this.cb.onError(msg.message, msg.code, msg.takenCharacters);
        return;
      }
      case 'HOST_DISCONNECTED': {
        if (msg.reason === 'timeout' && this.isRtcOpen()) return;
        this.disconnect();
        this.cb.onDisconnect('Host ended the session', true);
        return;
      }
      case 'RTC_ANSWER': {
        const pc = this.pc;
        if (pc) {
          void pc
            .setRemoteDescription(msg.sdp)
            .then(() => {
              if (this.pc !== pc) return;
              this.remoteDescSet = true;
              const queued = this.pendingIceCandidates;
              this.pendingIceCandidates = [];
              for (const cand of queued) {
                void pc.addIceCandidate(cand).catch(() => undefined);
              }
            })
            .catch(() => {
              if (this.pc === pc) this.activateWsFallback();
            });
        }
        return;
      }
      case 'RTC_ICE_CANDIDATE': {
        if (this.pc) {
          if (this.remoteDescSet) {
            void this.pc.addIceCandidate(msg.candidate).catch(() => undefined);
          } else {
            this.pendingIceCandidates.push(msg.candidate);
          }
        }
        return;
      }
      case 'RELAY_CTRL': {
        this.handleIncomingCtrl(msg.payload);
        return;
      }
      default:
        return;
    }
  }

  private startWebRtcAttempt(): void {
    if (typeof RTCPeerConnection === 'undefined') {
      this.activateWsFallback();
      return;
    }

    this.fallbackTimer = window.setTimeout(() => {
      if (this.mode !== 'webrtc') {
        this.activateWsFallback(false);
      }
    }, WEBRTC_FALLBACK_TIMEOUT_MS);

    try {
      this.closePeerConnection();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc = pc;

      const imuDc = pc.createDataChannel(DATA_CHANNELS.imu, {
        ordered: false,
        maxRetransmits: 0,
      });
      const ctrlDc = pc.createDataChannel(DATA_CHANNELS.ctrl, {
        ordered: true,
      });
      this.imuDc = imuDc;
      this.ctrlDc = ctrlDc;

      const checkReady = () => {
        if (this.pc !== pc) return;
        if (imuDc.readyState === 'open' && ctrlDc.readyState === 'open') {
          if (this.fallbackTimer !== null) {
            clearTimeout(this.fallbackTimer);
            this.fallbackTimer = null;
          }
          this.setMode('webrtc');
        }
      };

      imuDc.addEventListener('open', checkReady);
      ctrlDc.addEventListener('open', checkReady);
      ctrlDc.addEventListener('message', (ev) => {
        if (this.pc !== pc) return;
        const parsed = safeJsonParse(String(ev.data));
        if (isCtrlMessage(parsed)) {
          this.handleIncomingCtrl(parsed);
        }
      });

      const onDrop = () => {
        if (this.pc !== pc) return;
        if (this.mode === 'webrtc') {
          this.activateWsFallback();
        }
      };
      imuDc.addEventListener('close', onDrop);
      ctrlDc.addEventListener('close', onDrop);

      pc.addEventListener('icecandidate', (ev) => {
        if (this.pc !== pc) return;
        if (ev.candidate) {
          this.sendSignal({
            type: 'RTC_ICE_CANDIDATE',
            v: PROTOCOL_VERSION,
            roomCode: this.roomCode,
            fromId: this.playerId,
            targetId: this.hostId,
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
        if (this.pc !== pc) return;
        if (pc.connectionState === 'failed') {
          this.activateWsFallback();
        } else if (pc.connectionState === 'disconnected') {
          // ICE often recovers by itself (Wi-Fi roaming, short radio loss)
          window.setTimeout(() => {
            if (this.pc === pc && pc.connectionState === 'disconnected') this.activateWsFallback();
          }, 4000);
        }
      });

      void pc
        .createOffer()
        .then((offer) => pc.setLocalDescription(offer).then(() => offer))
        .then((offer) => {
          if (this.pc !== pc || !offer.sdp) return;
          this.sendSignal({
            type: 'RTC_OFFER',
            v: PROTOCOL_VERSION,
            roomCode: this.roomCode,
            fromId: this.playerId,
            targetId: this.hostId,
            sdp: { type: 'offer', sdp: offer.sdp },
          });
        })
        .catch(() => {
          if (this.pc === pc) this.activateWsFallback();
        });
    } catch {
      this.activateWsFallback();
    }
  }

  private activateWsFallback(closeRtc = true): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (closeRtc) {
      this.closePeerConnection();
      if (this.mode === 'webrtc') {
        // A working P2P link was lost: try once more when the network has settled
        this.fallbackTimer = window.setTimeout(() => this.startWebRtcAttempt(), 8000);
      }
    } else if (this.pc) {
      const pendingPc = this.pc;
      this.fallbackTimer = window.setTimeout(() => {
        this.fallbackTimer = null;
        if (this.pc === pendingPc && this.mode !== 'webrtc') {
          this.closePeerConnection();
        }
      }, 15000);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.lastActivityMs = Date.now();
      this.setMode('ws-fallback');
    } else {
      this.drop();
    }
  }

  private handleIncomingCtrl(msg: CtrlMessage): void {
    this.lastActivityMs = Date.now();
    if (this.probeTimer !== null) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
    if (msg.type === 'PONG') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.echoT));
      this.cb.onRttUpdate(rtt);
      return;
    }
    this.cb.onCtrlMessage(msg);
  }

  private startPingLoop(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.lastActivityMs = Date.now();
    this.pingTimer = window.setInterval(() => {
      if (this.mode === 'webrtc' || this.mode === 'ws-fallback') {
        if (Date.now() - this.lastActivityMs > 6500) {
          // A silent P2P link moves to the relay first; a silent relay means the host is gone
          if (this.mode === 'webrtc') this.activateWsFallback();
          else this.simulateDrop();
          return;
        }
        this.sendCtrl({
          type: 'PING',
          v: PROTOCOL_VERSION,
          id: ++this.pingSeq,
          t: performance.now(),
        });
      }
    }, 2000);
  }

  private sendSignal(msg: SignalingMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private setMode(next: TransportMode): void {
    if (this.mode !== next) {
      this.mode = next;
      this.cb.onTransportChange(next);
    }
  }

  private cleanupTimers(): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.reopenTimer !== null) {
      clearTimeout(this.reopenTimer);
      this.reopenTimer = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.probeTimer !== null) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }
}
