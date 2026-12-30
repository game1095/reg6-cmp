#!/usr/bin/env node
/**
 * Pre-compresses static OCR model bundles in `dist/ocr/*.js` with Brotli (.br)
 * so Express (`server/index.mjs`) or CDN/Reverse Proxy can serve smaller payloads.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = fs.existsSync(path.join(root, 'dist', 'ocr'))
  ? path.join(root, 'dist', 'ocr')
  : path.join(root, 'public', 'ocr');

const files = ['label-ocr.js', 'ocr-engine.js', 'ocr-det.js', 'ocr-rec.js'];
let totalOrig = 0;
let totalBr = 0;

for (const name of files) {
  const full = path.join(targetDir, name);
  if (!fs.existsSync(full)) continue;
  const raw = fs.readFileSync(full);
  const br = zlib.brotliCompressSync(raw, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
  });
  fs.writeFileSync(`${full}.br`, br);
  totalOrig += raw.length;
  totalBr += br.length;
  const pct = ((1 - br.length / raw.length) * 100).toFixed(1);
  console.log(
    `${name}: ${(raw.length / 1024 / 1024).toFixed(2)} MB -> ${(br.length / 1024 / 1024).toFixed(2)} MB (-${pct}%)`,
  );
}

const totalPct = totalOrig ? ((1 - totalBr / totalOrig) * 100).toFixed(1) : '0.0';
console.log(
  `TOTAL (${path.relative(root, targetDir)}): ${(totalOrig / 1024 / 1024).toFixed(2)} MB -> ${(totalBr / 1024 / 1024).toFixed(2)} MB (-${totalPct}%)`,
);

