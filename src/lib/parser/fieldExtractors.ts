import {
  isReferenceOrGarbageLine,
  isValidThaiPhone,
  normalizeThaiOcrText,
  sanitizePhone,
} from './thaiTextNormalizer';

export interface TrackingOcrHint {
  /** Extracted 13-char tracking string (uppercase, no spaces) */
  raw: string;
  /** Per-character confidence aligned to the 9 digits (length 9) */
  digitConfs?: number[];
  /** Runner-up CTC character aligned to the 9 digits (length 9) */
  digitTop2?: string[];
}

export interface TrackingExtractionResult {
  tracking: string;
  valid: boolean;
  repaired: boolean;
}

const S10_WEIGHTS = [8, 6, 4, 2, 3, 5, 9, 7];

/**
 * Validate UPU S10 13-character Thailand Post tracking number check digit.
 */
export function isValidS10Tracking(code: string): boolean {
  const m = /^[A-Z]{2}(\d{8})(\d)[A-Z]{2}$/.exec(code);
  if (!m) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(m[1][i]) * S10_WEIGHTS[i];
  const rem = 11 - (sum % 11);
  const expected = rem === 10 ? 0 : rem === 11 ? 5 : rem;
  return Number(m[2]) === expected;
}

const DIGIT_CONFUSION: Record<string, string[]> = {
  '0': ['8', '6', '9'],
  '1': ['7', '4'],
  '2': ['7', '3'],
  '3': ['8', '5', '2'],
  '4': ['1', '9'],
  '5': ['6', '8', '3'],
  '6': ['5', '8', '0'],
  '7': ['1', '2'],
  '8': ['0', '3', '6', '9'],
  '9': ['8', '0', '4'],
};

function toDigit(ch: string): string {
  if (!ch) return '';
  if (/^\d$/.test(ch)) return ch;
  const u = ch.toUpperCase();
  if (u === 'O' || u === 'Q') return '0';
  if (u === 'I' || u === 'L' || u === '|') return '1';
  if (u === 'Z') return '2';
  if (u === 'S') return '5';
  if (u === 'B') return '8';
  return '';
}

/**
 * Attempt S10 Check-Digit Repair by replacing the 1-2 lowest-confidence digits with `top2`
 * (or visually confused digits when a single unique check-digit-valid repair exists).
 */
export function repairS10Tracking(
  candidate: string,
  hint?: TrackingOcrHint,
): TrackingExtractionResult {
  if (!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(candidate)) {
    return { tracking: '', valid: false, repaired: false };
  }
  if (isValidS10Tracking(candidate)) {
    return { tracking: candidate, valid: true, repaired: false };
  }

  const prefix = candidate.slice(0, 2);
  const digits = candidate.slice(2, 11).split('');
  const suffix = candidate.slice(11);

  const confs =
    hint?.digitConfs && hint.digitConfs.length === 9
      ? hint.digitConfs
      : [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const top2 = hint?.digitTop2 && hint.digitTop2.length === 9 ? hint.digitTop2 : [];

  // Rank positions by ascending confidence (most hesitant digits first)
  const positions = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort((a, b) => confs[a] - confs[b]);

  // Pass 1: Single-digit repair using CTC top2 (highest reliability)
  if (top2.length === 9) {
    for (const pos of positions) {
      const alt = toDigit(top2[pos]);
      if (!alt || alt === digits[pos]) continue;
      const next = [...digits];
      next[pos] = alt;
      const code = `${prefix}${next.join('')}${suffix}`;
      if (isValidS10Tracking(code)) {
        return { tracking: code, valid: true, repaired: true };
      }
    }

    // Pass 2: Two-digit repair among the 3 lowest-confidence positions using CTC top2
    const lowPos = positions.slice(0, 3);
    for (let i = 0; i < lowPos.length; i++) {
      for (let j = i + 1; j < lowPos.length; j++) {
        const p1 = lowPos[i], p2 = lowPos[j];
        const a1 = toDigit(top2[p1]), a2 = toDigit(top2[p2]);
        if (!a1 || !a2 || a1 === digits[p1] || a2 === digits[p2]) continue;
        const next = [...digits];
        next[p1] = a1;
        next[p2] = a2;
        const code = `${prefix}${next.join('')}${suffix}`;
        if (isValidS10Tracking(code)) {
          return { tracking: code, valid: true, repaired: true };
        }
      }
    }
  }

  // Pass 3: Single-digit confusion repair ONLY on low-confidence positions (or when uniquely valid)
  const validConfusionMatches: { code: string; conf: number }[] = [];
  for (const pos of positions) {
    // If we have real confidences, only consider digits with conf < 0.85
    if (hint?.digitConfs && confs[pos] >= 0.85) continue;
    for (const alt of DIGIT_CONFUSION[digits[pos]] || []) {
      const next = [...digits];
      next[pos] = alt;
      const code = `${prefix}${next.join('')}${suffix}`;
      if (isValidS10Tracking(code)) {
        validConfusionMatches.push({ code, conf: confs[pos] });
      }
    }
  }

  if (validConfusionMatches.length === 1) {
    return { tracking: validConfusionMatches[0].code, valid: true, repaired: true };
  }
  if (
    validConfusionMatches.length > 1 &&
    hint?.digitConfs &&
    validConfusionMatches[1].conf - validConfusionMatches[0].conf >= 0.15
  ) {
    return { tracking: validConfusionMatches[0].code, valid: true, repaired: true };
  }

  return { tracking: candidate, valid: false, repaired: false };
}

/**
 * Repair common OCR lookalike characters inside a phone-number candidate ONLY
 * (e.g. "O89-123-4S67" -> "089-123-4567").
 */
function repairOcrPhoneCandidate(raw: string): string {
  return raw
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/B/g, '8');
}

/**
 * Extract Thai phone numbers from text while ignoring batch/barcode/tax IDs and masked phones.
 */
export function extractThaiPhone(text: string): { phone: string; matchedRaw: string } {
  const normalized = normalizeThaiOcrText(text);
  const lines = normalized.split(/\r?\n/);

  const strictPhoneRx =
    /(?<![0-9A-Za-z_])(?:\+66|00(?=[23457])|0)[\s.\-()]*(?:[689](?:[\s.\-()]*\d){8}|[23457](?:[\s.\-()]*\d){7})(?![0-9_])/g;

  for (const line of lines) {
    if (isReferenceOrGarbageLine(line)) continue;
    const matches = line.match(strictPhoneRx) || [];
    for (const m of matches) {
      const clean = sanitizePhone(m);
      if (isValidThaiPhone(clean)) {
        return { phone: clean, matchedRaw: m };
      }
    }
  }

  const ocrPhoneRx =
    /(?<![0-9A-Za-z_])(?:\+66|[0Oo][0Oo](?=[23457])|[0Oo])[\s.\-()]*(?:[689B](?:[\s.\-()]*[0-9OoIl|SsB]){8}|[23457](?:[\s.\-()]*[0-9OoIl|SsB]){7})(?![0-9A-Za-z_])/g;

  for (const line of lines) {
    if (isReferenceOrGarbageLine(line)) continue;
    if (/\*{2,}/.test(line)) continue;
    const hasPhoneLabel = /(?:Tel\.?|โทร\.?|เบอร์|Phone|Mobile)/i.test(line);
    const matches = line.match(ocrPhoneRx) || [];
    for (const m of matches) {
      const digitCount = (m.match(/\d/g) || []).length;
      if (!hasPhoneLabel && digitCount < 7) continue;
      if (digitCount < 6) continue;
      const repaired = sanitizePhone(repairOcrPhoneCandidate(m));
      if (isValidThaiPhone(repaired)) {
        return { phone: repaired, matchedRaw: m };
      }
    }
  }

  return { phone: '', matchedRaw: '' };
}

/**
 * Extract Thailand Post 13-char tracking number with S10 Check-Digit validation and optional OCR repair.
 */
export function extractTrackingWithStatus(
  text: string,
  ocrHints?: TrackingOcrHint[],
): TrackingExtractionResult {
  const normalized = normalizeThaiOcrText(text).toUpperCase();
  const rx =
    /\b([A-Z]{2})\s*([0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB])\s*(TH)\b/g;

  const candidates: string[] = [];
  for (const m of normalized.matchAll(rx)) {
    const prefix = m[1];
    const digits = m[2]
      .replace(/[\s\-]/g, '')
      .replace(/O/g, '0')
      .replace(/[IL]/g, '1')
      .replace(/S/g, '5')
      .replace(/Z/g, '2')
      .replace(/B/g, '8');
    const suffix = m[3];
    const candidate = `${prefix}${digits}${suffix}`;
    if (/^[A-Z]{2}\d{9}TH$/.test(candidate)) {
      if (isValidS10Tracking(candidate)) {
        return { tracking: candidate, valid: true, repaired: false };
      }
      candidates.push(candidate);
    }
  }

  // Attempt S10 Check-Digit Repair using OCR character confidences & top2 hints
  for (const cand of candidates) {
    const hint = ocrHints?.find((h) => h.raw === cand);
    const repaired = repairS10Tracking(cand, hint);
    if (repaired.valid) return repaired;
  }

  if (candidates.length > 0) {
    return { tracking: candidates[0], valid: false, repaired: false };
  }
  return { tracking: '', valid: false, repaired: false };
}

/**
 * Backwards-compatible tracking extractor returning the string code.
 */
export function extractTrackingNumber(text: string, ocrHints?: TrackingOcrHint[]): string {
  return extractTrackingWithStatus(text, ocrHints).tracking;
}

const LOCAL_NON_COD_RX =
  /ไม่(?:มี)?เก็บ(?:เงิน|งิน)(?:ค่าสินค้า|คําสิค้า|ปลายทาง)?|\bN[O0][\s\-]?C[O0]D\b|\bN[O0]N[\s\-]?C[O0]D\b|ไม่ต้องเก็บเงิน/i;

const COD_NEGATION_WINDOW = 55;

function hasLocalCodNegation(text: string, matchIndex: number, matchLen: number): boolean {
  const start = Math.max(0, matchIndex - COD_NEGATION_WINDOW);
  const end = Math.min(text.length, matchIndex + matchLen + COD_NEGATION_WINDOW);
  const snippet = text.slice(start, end);
  return LOCAL_NON_COD_RX.test(snippet);
}

/**
 * Detect COD status & amount from full text using Localized COD Negation
 * (checks negation strictly within ±55 characters of each COD match, not the entire document).
 */
export function detectCod(fullText: string): { isCod: boolean; codAmount: string; itemName: string } {
  const text = normalizeThaiOcrText(fullText);

  let itemName = '';
  const itemMatch = text.match(/(?:สินค้า|รายการสินค้า|Item)\s*[:：]\s*([^\n\r]+)/i);
  if (itemMatch && itemMatch[1]) {
    itemName = itemMatch[1].replace(/\s*\/\s*\(\d+\).*$/, '').trim().slice(0, 80);
  }

  const codPatterns = [
    /\b[CG][O0]D\b\s*[:=\-~]?\s*(?:฿|THB|[B8]\s*(?=\d{1,3},)|B|บาท)?\s*([\d,]+(?:\.\d{1,2})?)/gi,
    /(?:เก็บเงินปลายทาง|ยอดเรียกเก็บ|ยอดเก็บเงิน|ชำระปลายทาง)\s*[:=\-]?\s*(?:฿|THB|B)?\s*([\d,]+(?:\.\d{1,2})?)/gi,
    /(?:฿)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:[CG][O0]D|เก็บเงินปลายทาง)/gi,
  ];

  for (const pat of codPatterns) {
    for (const m of text.matchAll(pat)) {
      if (!m[1] || m.index === undefined) continue;
      if (hasLocalCodNegation(text, m.index, m[0].length)) continue;
      const numeric = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(numeric) && numeric > 0 && numeric < 1000000) {
        return {
          isCod: true,
          codAmount: String(Math.round(numeric * 100) / 100),
          itemName,
        };
      }
    }
  }

  const bareCodRx = /\bC[O0]D\b|เก็บเงินปลายทาง/gi;
  for (const m of text.matchAll(bareCodRx)) {
    if (m.index === undefined) continue;
    if (hasLocalCodNegation(text, m.index, m[0].length)) continue;
    return { isCod: true, codAmount: '', itemName };
  }

  return { isCod: false, codAmount: '', itemName };
}

/**
 * Isolate the receiver section if the text comes from a full shipping label containing both Sender & Receiver.
 */
export function isolateReceiverBlock(fullText: string): {
  receiverText: string;
  trailingZipHint: string;
} {
  const normalized = normalizeThaiOcrText(fullText);

  let trailingZipHint = '';
  const zipAfterKeyword = [...normalized.matchAll(/รหัสไปรษณีย์\s*[:：]?\s*([1-9]\d{4})/g)];
  if (zipAfterKeyword.length > 0) {
    trailingZipHint = zipAfterKeyword[zipAfterKeyword.length - 1][1];
  } else {
    const standaloneZips = [
      ...normalized.matchAll(/(?:^|\n)[^\n]{0,8}\b([1-9]\d{4})\b[^\n]{0,6}(?:\n|$)/g),
    ];
    if (standaloneZips.length > 0) {
      trailingZipHint = standaloneZips[standaloneZips.length - 1][1];
    }
  }

  const receiverMarkerRegex =
    /(?:(?:ชื่อ)?[ผฝ][ูุ]?[้่]?ร[ั้]?[บข]\s*[:：]?|ส่งถึง\s*[:：]?|กรุณาส่ง\s*[:：]?|นำส่ง\s*[:：]?|(?:^|\n)\s*ถึง\s*[:：]?|\bTo\s*[:：]|(?:^|\n)\s*[^\n]{1,6}\s*[:：]\s*(?=Tel\.?|โทร\.?))/gi;
  const markers = [...normalized.matchAll(receiverMarkerRegex)];

  let block = normalized;
  if (markers.length > 0) {
    const last = markers[markers.length - 1];
    if (last.index !== undefined) {
      block = normalized.slice(last.index + last[0].length);
    }
  } else {
    const senderIdx = normalized.search(/(?:ผู้ฝากส่ง|ผู้ส่ง|จาก|From)\s*[:：]?/i);
    if (senderIdx === 0) {
      const splitParts = normalized.split(/\n\s*\n/);
      if (splitParts.length >= 2) {
        block = splitParts.slice(1).join('\n');
      }
    }
  }

  const stopRegex =
    /(?:\n|^)\s*(?:บริการ\s*EMS|EMS\s*[:：]|Shipment\s*No|Order\s*(?:No|Id)|Shipping\s*Date|โน้ต\s*[:：]|สินค้า\s*[:：]|วันที่พิมพ์|powered\s*by|Thailand\s*Post\s*LINE|ทำรายการผ่านระบบ|เงื่อนไขเพิ่มเติม|รายละเอียดและระยะเวลา|ตั้งค่าการพิมพ์|พิมพ์ทันที|หากไม่ถึงผู้รับ|โปรดส่งกลับ)/i;
  const stopIdx = block.search(stopRegex);
  if (stopIdx > 10) {
    block = block.slice(0, stopIdx);
  }

  return { receiverText: block.trim(), trailingZipHint };
}

/**
 * Isolate the SENDER section when scanning a full shipping label in Step 1 (ข้อมูลผู้ส่ง).
 */
export function isolateSenderBlock(fullText: string): string {
  const normalized = normalizeThaiOcrText(fullText);
  const senderMarker = normalized.match(/(?:ชื่อผู้ส่ง|ผู้ฝากส่ง|ผู้ส่ง|(?:^|\n)\s*จาก|From)\s*[:：]?/i);
  let block = normalized;
  if (senderMarker && senderMarker.index !== undefined) {
    block = normalized.slice(senderMarker.index + senderMarker[0].length);
  }
  const stopBeforeReceiver = block.search(
    /(?:\n|^)\s*(?:ชื่อผู้รับ|ผู้รับ|ส่งถึง|กรุณาส่ง|(?:^|\n)\s*ถึง|COD\b|ไม่(?:มี)?เก็บ(?:เงิน|งิน)|\bTo\s*[:：])/i,
  );
  if (stopBeforeReceiver > 6) {
    block = block.slice(0, stopBeforeReceiver);
  }
  return block.replace(/\[\d{4}-\d{2}-\d{2}\]/g, ' ').trim();
}
