import { DEFAULT_PORTS } from '@airsports/protocol';

const env = (name: 'VITE_SIGNALING_URL' | 'VITE_CONTROLLER_URL'): string | undefined =>
  (import.meta.env[name] as string | undefined)?.trim();

const queryParam = (name: string): string | null =>
  new URLSearchParams(window.location.search).get(name);

export function resolveSignalingUrl(): string {
  const explicit = queryParam('sig') || env('VITE_SIGNALING_URL');
  if (explicit) return explicit;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (import.meta.env.DEV) return `${proto}//${window.location.host}/ws`;
  return `${proto}//${window.location.hostname || 'localhost'}:${DEFAULT_PORTS.signaling}`;
}

/** Address encoded in the QR code. */
export function resolveControllerUrl(roomCode: string, signalingUrl: string): string {
  if (!roomCode) return '';
  const host = window.location.hostname || 'localhost';
  const isRemoteHost = !import.meta.env.DEV && host !== 'localhost' && host !== '127.0.0.1';
  const base =
    queryParam('controller') ||
    env('VITE_CONTROLLER_URL') ||
    (isRemoteHost
      ? `${window.location.origin}${import.meta.env.BASE_URL}controller`
      : `${window.location.protocol === 'https:' ? 'https:' : 'http:'}//${host}:${DEFAULT_PORTS.controller}`);
  const url = `${base.replace(/\/+$/, '')}/?room=${encodeURIComponent(roomCode)}`;
  const needsSignaling = queryParam('sig') || env('VITE_SIGNALING_URL') || !import.meta.env.DEV;
  return needsSignaling ? `${url}&sig=${encodeURIComponent(signalingUrl)}` : url;
}
