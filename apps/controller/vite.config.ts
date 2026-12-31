import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

function loadOptionalHttps() {
  if (process.env['AIRSPORTS_HTTPS'] !== '1') return undefined;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const certDir = path.resolve(here, '../../.certs');
  const keyPath = path.join(certDir, 'key.pem');
  const certPath = path.join(certDir, 'cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }
  return undefined;
}

const httpsConfig = loadOptionalHttps();
const signalingTarget = `${httpsConfig ? 'https' : 'http'}://127.0.0.1:${process.env['SIGNALING_PORT'] || 8787}`;

export default defineConfig({
  base: process.env['VITE_BASE_PATH'] || '/',
  plugins: [
    {
      name: 'strip-html-template-indent',
      apply: 'build',
      renderChunk(code) {
        return code.replace(/\n[ \t]+</g, '<').replace(/>\n[ \t]+/g, '>');
      },
    },
  ],
  server: {
    host: '0.0.0.0',
    port: 5174,
    https: httpsConfig,
    proxy: {
      '/ws': {
        target: signalingTarget,
        ws: true,
        secure: false,
        changeOrigin: true,
      },
      '/api': {
        target: signalingTarget,
        rewrite: (p) => p.replace(/^\/api/, ''),
        secure: false,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
    outDir: 'dist',
  },
});
