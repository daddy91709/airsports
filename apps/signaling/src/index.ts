import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORTS } from '@airsports/protocol';
import { createSignalingServer } from './server.js';

function resolveCertDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../../../.certs'),
    path.resolve(process.cwd(), '.certs'),
    path.resolve(process.cwd(), '../../.certs'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'key.pem')) && fs.existsSync(path.join(dir, 'cert.pem'))) {
      return dir;
    }
  }
  return candidates[0]!;
}

async function main(): Promise<void> {
  const port = Number(process.env['PORT'] ?? process.env['SIGNALING_PORT'] ?? DEFAULT_PORTS.signaling);
  const useHttps = process.env['AIRSPORTS_HTTPS'] === '1';

  let tls: { key: Buffer; cert: Buffer } | null = null;
  if (useHttps) {
    const certDir = resolveCertDir();
    const keyPath = path.join(certDir, 'key.pem');
    const certPath = path.join(certDir, 'cert.pem');
    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      tls = {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      };
    } else {
      console.warn(
        `[signaling] AIRSPORTS_HTTPS=1 set, but certs not found at ${certDir}. Run 'npm run certs' first. Falling back to WS.`,
      );
    }
  }

  const running = await createSignalingServer({ port, tls });
  console.log(`[signaling] listening on ${running.protocol}://0.0.0.0:${running.port}`);

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[signaling] fatal startup error:', err);
  process.exit(1);
});
