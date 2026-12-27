import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        return info.address;
      }
    }
  }
  return '127.0.0.1';
}

const useHttps = process.env['AIRSPORTS_HTTPS'] === '1';
const certDir = path.resolve(process.cwd(), '.certs');
const hasCerts =
  fs.existsSync(path.join(certDir, 'key.pem')) && fs.existsSync(path.join(certDir, 'cert.pem'));

if (useHttps && !hasCerts) {
  console.warn('[dev] AIRSPORTS_HTTPS=1 requested but .certs/ not found. Run `npm run certs` first!');
}

const proto = useHttps && hasCerts ? 'https' : 'http';
const wsProto = useHttps && hasCerts ? 'wss' : 'ws';
const lanIp = getLanIp();

console.log('\n=== AirSports Dev Environment ===');
console.log(`  TV Host      : ${proto}://${lanIp}:5173  (or ${proto}://localhost:5173)`);
console.log(`  Controller   : ${proto}://${lanIp}:5174  (or ${proto}://localhost:5174)`);
console.log(`  Signaling    : ${wsProto}://${lanIp}:8787`);
if (!useHttps) {
  console.log('  Tip (Mobile IMU): run `npm run certs && npm run dev:https` for HTTPS over LAN.');
}
console.log('=================================\n');

const services = [
  { name: 'signaling', args: ['run', 'dev', '-w', '@airsports/signaling'] },
  { name: 'host', args: ['run', 'dev', '-w', '@airsports/host'] },
  { name: 'controller', args: ['run', 'dev', '-w', '@airsports/controller'] },
];

const children = services.map((svc) => {
  const child = spawn('npm', svc.args, {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[dev] ${svc.name} exited with code ${code}`);
    }
  });
  return child;
});

function shutdown() {
  for (const child of children) {
    child.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
