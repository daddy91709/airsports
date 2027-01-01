import { useEffect, useState } from 'preact/hooks';
import QRCode from 'qrcode';
import {
  type PlayerSummary,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import type { AudioLevel } from '../audio/AudioEngine.js';
import { AudioButton } from './AudioButton.js';
import { CrownIcon, FoodIcon, Logo } from './HubArtwork.js';

export interface PartyLobbyProps {
  roomCode: string;
  controllerUrl: string;
  signalingStatus: 'connecting' | 'online' | 'offline';
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  audioLevel: AudioLevel;
  isModalOverlay?: boolean;
  onEnterHub: () => void;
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
    audioLevel,
    isModalOverlay = false,
    onEnterHub,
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
          ? 'bg-ink/80 z-50'
          : 'tablecloth z-30'
      }`}
    >
      <div class="ticket w-full max-w-4xl p-6 sm:p-9">
        {!isModalOverlay && (
          <div class="flex items-center justify-between mb-6 pb-4 border-b-2 border-dashed border-ink/30">
            <div class="flex items-center gap-3">
              <Logo />
              <span class="text-sm font-bold text-ink/70">
                Connect phones first, then pick your minigame!
              </span>
            </div>
            <AudioButton level={audioLevel} onClick={onToggleMute} class="btn px-3 py-1.5 bg-white text-xs" />
          </div>
        )}

        <div class="grid sm:grid-cols-2 gap-7 items-center">
          {/* QR Card */}
          <div class="flex flex-col items-center">
            <div class="bg-white p-3 border-4 border-ink -rotate-1">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Controller QR Code" class="w-48 h-48 sm:w-52 sm:h-52" />
              ) : (
                <div class="w-48 h-48 sm:w-52 sm:h-52 flex items-center justify-center text-slate-400 text-xs font-bold">
                  Connecting signaling...
                </div>
              )}
            </div>
            <div class="mt-4 font-display tracking-[0.2em] text-5xl text-ketchup">
              {roomCode || '----'}
            </div>
            <div class="text-xs text-ink/60 mt-1 break-all text-center max-w-xs">
              {controllerUrl}
            </div>
          </div>

          {/* Connected Players & CTA */}
          <div class="flex flex-col gap-4">
            <div>
              <div class="text-sm font-display uppercase tracking-wider text-basil">
                {isModalOverlay ? 'Add More Players' : 'Step 1 • Party Lobby'}
              </div>
              <h1 class="text-4xl font-display mt-1 leading-tight">
                {isModalOverlay ? 'Scan QR to Join' : 'Connect Your Phones'}
              </h1>
              <p class="text-sm text-ink/75 mt-1.5 leading-relaxed">
                Up to 4 players pick a cute food character &amp; color on their smartphone.
                Then everyone points their phone at the TV to vote for the next game!
              </p>
            </div>

            <div class="border-y-2 border-dashed border-ink/30 py-3.5">
              <div class="flex items-center justify-between text-xs font-display uppercase tracking-wider text-ink/70 mb-2.5">
                <span>
                  Players ({onlineCount}/{connectedPlayers.length} online)
                </span>
                <span
                  class={
                    signalingStatus === 'online' ? 'text-basil' : 'text-ketchup'
                  }
                >
                  {signalingStatus.toUpperCase()}
                </span>
              </div>

              <div class="grid grid-cols-1 gap-2">
                {connectedPlayers.length === 0 ? (
                  <div class="text-sm font-semibold text-ink/60 py-3 text-center">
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
                        class="flex items-center justify-between bg-white px-3 py-2 border-l-[6px]"
                        style={{ borderLeftColor: themeSpec.hex }}
                      >
                        <div class="flex items-center gap-2.5 min-w-0">
                          <FoodIcon id={p.characterId} className="w-7 h-7 shrink-0" />
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5">
                              <span
                                class="text-xs font-display uppercase"
                                style={{ color: themeSpec.hex }}
                              >
                                P{p.slot}
                              </span>
                              <span class="text-base font-display truncate">
                                {p.name}
                              </span>
                              {isHost && (
                                <span class="px-1.5 py-0.5 bg-mustard text-[9px] font-display inline-flex items-center gap-0.5">
                                  <CrownIcon className="w-3 h-3" />
                                  HOST
                                </span>
                              )}
                            </div>
                            <div class="text-[11px] font-bold text-ink/50">
                              {charSpec.name} • {themeSpec.name}
                            </div>
                          </div>
                        </div>
                        <span
                          class={`font-mono text-[10px] font-bold px-2 py-0.5 ${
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
                class="btn w-full py-3.5 bg-basil text-white text-base"
              >
                Done • Return to Game Menu
              </button>
            ) : (
              <button
                onClick={onEnterHub}
                class="btn w-full py-3.5 bg-ketchup text-white text-xl"
              >
                Open Game Menu →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
