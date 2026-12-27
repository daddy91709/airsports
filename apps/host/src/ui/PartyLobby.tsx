import { useEffect, useState } from 'preact/hooks';
import QRCode from 'qrcode';
import {
  type PlayerSummary,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';

export interface PartyLobbyProps {
  roomCode: string;
  controllerUrl: string;
  signalingStatus: 'connecting' | 'online' | 'offline';
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  muted: boolean;
  isModalOverlay?: boolean;
  onEnterHub: () => void;
  onQuickSoloBowling?: () => void;
  onCloseModal?: () => void;
  onToggleMute: () => void;
}

export function PartyLobby(props: PartyLobbyProps) {
  const {
    roomCode,
    controllerUrl,
    signalingStatus,
    connectedPlayers,
    partyHostId,
    muted,
    isModalOverlay = false,
    onEnterHub,
    onQuickSoloBowling,
    onCloseModal,
    onToggleMute,
  } = props;

  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!roomCode || !controllerUrl) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(controllerUrl, {
      width: 260,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [roomCode, controllerUrl]);

  const onlineCount = connectedPlayers.filter((p) => p.connected).length;

  return (
    <div
      class={`fixed inset-0 flex items-center justify-center p-4 sm:p-8 pointer-events-auto ${
        isModalOverlay
          ? 'bg-slate-950/70 backdrop-blur-md z-50'
          : 'bg-gradient-to-br from-sky-100 via-slate-100 to-cyan-100 z-30'
      }`}
    >
      {!isModalOverlay && (
        <div class="pointer-events-none absolute inset-0 overflow-hidden opacity-45">
          <div class="w-[700px] h-[700px] rounded-full bg-sky-300/50 blur-3xl absolute -top-48 -left-32" />
          <div class="w-[620px] h-[620px] rounded-full bg-cyan-200/60 blur-3xl absolute -bottom-40 -right-24" />
        </div>
      )}

      <div class="relative w-full max-w-4xl rounded-[2rem] bg-white/90 backdrop-blur-xl border-2 border-white shadow-[0_24px_80px_rgba(14,116,144,0.22)] p-6 sm:p-9">
        {!isModalOverlay && (
          <div class="flex items-center justify-between mb-6 pb-4 border-b border-slate-200/80">
            <div class="flex items-center gap-3">
              <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 text-white font-black tracking-wider text-sm shadow-sm">
                AIRSPORTS PARTY
              </span>
              <span class="text-xs font-extrabold text-slate-500 tracking-wide">
                Connect phones first, then pick your minigame!
              </span>
            </div>
            <button
              onClick={onToggleMute}
              class="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
            >
              {muted ? 'Audio: OFF' : 'Audio: ON'}
            </button>
          </div>
        )}

        <div class="grid sm:grid-cols-2 gap-7 items-center">
          {/* QR Card */}
          <div class="flex flex-col items-center bg-gradient-to-b from-white to-slate-50 rounded-3xl p-5 border-2 border-sky-200 shadow-inner">
            <div class="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Controller QR Code" class="w-48 h-48 sm:w-52 sm:h-52" />
              ) : (
                <div class="w-48 h-48 sm:w-52 sm:h-52 flex items-center justify-center text-slate-400 text-xs font-bold">
                  Connecting signaling...
                </div>
              )}
            </div>
            <div class="mt-3 text-slate-900 font-black tracking-[0.28em] text-3xl">
              {roomCode || '----'}
            </div>
            <div class="text-[11px] text-slate-500 mt-1 break-all text-center max-w-xs">
              {controllerUrl}
            </div>
          </div>

          {/* Connected Players & CTA */}
          <div class="flex flex-col gap-4">
            <div>
              <div class="text-xs font-black uppercase tracking-[0.18em] text-sky-600">
                {isModalOverlay ? 'Add More Players' : 'Step 1 • Party Lobby'}
              </div>
              <h1 class="text-3xl font-black text-slate-900 mt-1 leading-tight">
                {isModalOverlay ? 'Scan QR to Join' : 'Connect Your Phones'}
              </h1>
              <p class="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Up to 4 players pick a cute food character &amp; color on their smartphone.
                Then everyone points their phone at the TV to vote for the next game!
              </p>
            </div>

            <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
              <div class="flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-slate-500 mb-2.5">
                <span>
                  Players ({onlineCount}/{connectedPlayers.length} online)
                </span>
                <span
                  class={
                    signalingStatus === 'online' ? 'text-emerald-600' : 'text-amber-600'
                  }
                >
                  {signalingStatus.toUpperCase()}
                </span>
              </div>

              <div class="grid grid-cols-1 gap-2">
                {connectedPlayers.length === 0 ? (
                  <div class="text-xs font-semibold text-slate-500 py-3 text-center">
                    Waiting for phones to scan the QR code...
                  </div>
                ) : (
                  connectedPlayers.map((p) => {
                    const charSpec = getCharacterById(p.characterId);
                    const themeSpec = getThemeColorById(p.themeColor);
                    const isHost = p.playerId === partyHostId;
                    return (
                      <div
                        key={p.playerId}
                        class="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-slate-200 border-l-4 shadow-sm"
                        style={{ borderLeftColor: themeSpec.hex }}
                      >
                        <div class="flex items-center gap-2.5 min-w-0">
                          <span class="text-2xl leading-none">{charSpec.emoji}</span>
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5">
                              <span
                                class="text-[10px] font-black uppercase"
                                style={{ color: themeSpec.hex }}
                              >
                                P{p.slot}
                              </span>
                              <span class="text-sm font-black text-slate-900 truncate">
                                {p.name}
                              </span>
                              {isHost && (
                                <span class="px-1.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-700 text-[9px] font-black">
                                  👑 HOST
                                </span>
                              )}
                            </div>
                            <div class="text-[10px] font-bold text-slate-400">
                              {charSpec.name} • {themeSpec.name}
                            </div>
                          </div>
                        </div>
                        <span
                          class={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            !p.connected
                              ? 'bg-amber-100 text-amber-700'
                              : p.transport === 'webrtc'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-sky-100 text-sky-700'
                          }`}
                        >
                          {!p.connected
                            ? 'Reconnecting'
                            : p.transport === 'webrtc'
                              ? 'P2P'
                              : p.transport}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {isModalOverlay ? (
              <button
                onClick={onCloseModal}
                class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white font-black text-sm shadow-lg cursor-pointer"
              >
                Done • Return to Game Menu
              </button>
            ) : (
              <div class="flex flex-col gap-2">
                <button
                  onClick={onEnterHub}
                  class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:brightness-105 text-white font-black text-base shadow-[0_8px_24px_rgba(14,165,233,0.4)] cursor-pointer transition-transform active:scale-[0.98]"
                >
                  Open Game Menu →
                </button>
                {connectedPlayers.length === 0 && onQuickSoloBowling && (
                  <button
                    onClick={onQuickSoloBowling}
                    class="w-full py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Quick Play Solo Bowling (Keyboard / Mouse)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
