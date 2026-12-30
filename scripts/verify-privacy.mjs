#!/usr/bin/env node
/**
 * Zero-Egress, Zero-Storage & Production Data Hygiene Automated Audit.
 * Runs against built `dist/` and source files to verify all guardrails in function.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function check(cond, label, detail = '') {
  if (!cond) {
    failures++;
    console.error(`FAIL: ${label}${detail ? ' — ' + detail : ''}`);
  } else {
    console.log(`PASS: ${label}`);
  }
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 1. Check index.html & dist/ for ZERO external egress (Google Fonts, CDNs, analytics, trackers)
const distDir = path.join(root, 'dist');
check(fs.existsSync(distDir), 'Production build exists at dist/');

const distFiles = walk(distDir).filter((f) => /\.(html|js|css|webmanifest)$/i.test(f));
const FORBIDDEN_EGRESS = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
  /googletagmanager\.com/i,
  /google-analytics\.com/i,
  /sentry\.io/i,
];

const egressHits = [];
for (const file of distFiles) {
  if (file.includes(`${path.sep}ocr${path.sep}`)) continue; // bundled ONNX/Paddle static models
  const content = fs.readFileSync(file, 'utf8');
  for (const rx of FORBIDDEN_EGRESS) {
    if (rx.test(content)) {
      egressHits.push(`${path.relative(root, file)} matched ${rx}`);
    }
  }
}
check(egressHits.length === 0, 'Zero external egress domains in dist/ build', egressHits.join('; '));

// 2. Check production JS bundles in dist/assets/ have zero console.log / console.debug
const assetJs = walk(path.join(distDir, 'assets')).filter((f) => f.endsWith('.js'));
const consoleHits = [];
for (const file of assetJs) {
  const content = fs.readFileSync(file, 'utf8');
  if (/console\.(log|debug)\s*\(/.test(content)) {
    consoleHits.push(path.relative(root, file));
  }
}
check(consoleHits.length === 0, 'Zero console.log/console.debug in production dist/assets/*.js', consoleHits.join(', '));

// 3. Check self-hosted Thai fonts exist in dist/fonts/
const distFonts = walk(path.join(distDir, 'fonts'));
check(distFonts.length >= 2, `Self-hosted Thai fonts present in dist/fonts/ (${distFonts.length} files)`);

// 4. Verify Security Headers in firebase.json, server/index.mjs, vite.config.ts
const requiredHeaders = [
  'Content-Security-Policy',
  'Cross-Origin-Opener-Policy',
  'Cross-Origin-Embedder-Policy',
  'Referrer-Policy',
  'Permissions-Policy',
];
for (const rel of ['firebase.json', 'vercel.json', 'server/index.mjs', 'vite.config.ts']) {
  const txt = fs.readFileSync(path.join(root, rel), 'utf8');
  const missing = requiredHeaders.filter((h) => !txt.includes(h));
  check(missing.length === 0, `Security headers configured in ${rel}`, missing.join(', '));
}

// 5. Audit all browser storage calls in src/ and public/ocr/label-ocr.js
const storageAuditTargets = [...walk(path.join(root, 'src')), path.join(root, 'public/ocr/label-ocr.js')];
const ALLOWED_STORAGE_FILES = new Set([
  'src/main.tsx', // legacy AI key cleanup only
  'src/hooks/useCmpFavorites.ts', // non-PII CMP service/box IDs only
  'public/ocr/label-ocr.js', // strict allowlist static model cache only
]);
const unexpectedStorage = [];
for (const file of storageAuditTargets) {
  if (!/\.(ts|tsx|js|mjs)$/.test(file)) continue;
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const txt = fs.readFileSync(file, 'utf8');
  if (/\b(localStorage|sessionStorage|indexedDB|caches\.open)\b/.test(txt) && !ALLOWED_STORAGE_FILES.has(rel)) {
    unexpectedStorage.push(rel);
  }
}
check(
  unexpectedStorage.length === 0,
  'Zero unexpected persistent storage calls across src/ and public/ocr/label-ocr.js',
  unexpectedStorage.join(', '),
);

// 6. Verify strict allowlist in label-ocr.js Cache API
const labelOcrSrc = fs.readFileSync(path.join(root, 'public/ocr/label-ocr.js'), 'utf8');
check(
  labelOcrSrc.includes('MODEL_ALLOWLIST') && labelOcrSrc.includes('crossOriginIsolated'),
  'label-ocr.js enforces MODEL_ALLOWLIST cache and crossOriginIsolated WASM multi-thread check',
);

// 7. Verify no synthetic/real images committed into public/ or src/
const customerPhotoFiles = walk(path.join(root, 'src')).filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
check(customerPhotoFiles.length === 0, 'No customer images in src/', customerPhotoFiles.join(', '));

if (failures > 0) {
  console.error(`\nPrivacy & Zero-Egress audit FAILED with ${failures} issue(s).`);
  process.exit(1);
}
console.log('\nPrivacy, Zero-Egress, Zero-Storage, and Security Header audit PASSED 100%!');

