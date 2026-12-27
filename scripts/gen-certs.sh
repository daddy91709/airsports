#!/usr/bin/env bash
set -euo pipefail

CERT_DIR="$(cd "$(dirname "$0")/.." && pwd)/.certs"
mkdir -p "$CERT_DIR"

LAN_IP="${1:-$(node -e "const os=require('os'); const ip=Object.values(os.networkInterfaces()).flat().find(x=>x&&x.family==='IPv4'&&!x.internal)?.address; console.log(ip||'127.0.0.1');" 2>/dev/null || echo '127.0.0.1')}"
if [ -z "$LAN_IP" ]; then
  LAN_IP="127.0.0.1"
fi

echo "[certs] Generating self-signed SAN TLS certificate for localhost, 127.0.0.1, and $LAN_IP..."

SAN="DNS:localhost,IP:127.0.0.1"
if [ "$LAN_IP" != "127.0.0.1" ]; then
  SAN="${SAN},IP:${LAN_IP}"
fi

openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout "$CERT_DIR/key.pem" \
  -out "$CERT_DIR/cert.pem" \
  -days 365 \
  -subj "/CN=AirSports Dev ($LAN_IP)" \
  -addext "subjectAltName=${SAN}"

echo "[certs] Done!"
echo "  Key : $CERT_DIR/key.pem"
echo "  Cert: $CERT_DIR/cert.pem"
echo "  Next: run 'npm run dev:https' and accept the self-signed cert once on both TV and phone."
