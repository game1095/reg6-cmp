import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SHARED_ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), geolocation=(), microphone=()',
};

function loadDevHttps() {
  if (process.env.VITE_HTTPS !== '1') return undefined;
  const keyPath = path.resolve('.certs/dev-key.pem');
  const certPath = path.resolve('.certs/dev-cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }
  return undefined;
}

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss()],
  esbuild:
    command === 'build'
      ? {
          drop: ['debugger'],
          pure: ['console.log', 'console.debug', 'console.warn', 'console.error'],
        }
      : undefined,
  server: {
    host: true,
    port: 5173,
    https: loadDevHttps(),
    headers: SHARED_ISOLATION_HEADERS,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      ...SHARED_ISOLATION_HEADERS,
      'Content-Security-Policy': STRICT_CSP,
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
}));
