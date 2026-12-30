import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const certDir = path.resolve('.certs');
const keyPath = path.join(certDir, 'dev-key.pem');
const certPath = path.join(certDir, 'dev-cert.pem');

if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
  fs.mkdirSync(certDir, { recursive: true });
  execSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365 -keyout "${keyPath}" -out "${certPath}" -subj "/CN=CMP Smart Scanner Dev"`,
    { stdio: 'inherit' },
  );
  console.log('[HTTPS Dev] Created self-signed certificate in .certs/');
} else {
  console.log('[HTTPS Dev] Using existing certificate in .certs/');
}

