import {
  isReferenceOrGarbageLine,
  isValidThaiPhone,
  normalizeThaiOcrText,
  sanitizePhone,
} from './thaiTextNormalizer';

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

  // Pass 1: Strict digit match (supports mobile 06/08/09, landline 02-07, and zero-padded PrePost 002xxxxxxx)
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

  // Pass 2: OCR-tolerant match for lines with Tel/โทร/เบอร์ or phone-shaped lookalikes
  const ocrPhoneRx =
    /(?<![0-9A-Za-z_])(?:\+66|[0Oo][0Oo](?=[23457])|[0Oo])[\s.\-()]*(?:[689B](?:[\s.\-()]*[0-9OoIl|SsB]){8}|[23457](?:[\s.\-()]*[0-9OoIl|SsB]){7})(?![0-9A-Za-z_])/g;

  for (const line of lines) {
    if (isReferenceOrGarbageLine(line)) continue;
    if (/\*{2,}/.test(line)) continue; // skip masked phone like (+66)95*****89
    const hasPhoneLabel = /(?:Tel\.?|โทร\.?|เบอร์|Phone|Mobile)/i.test(line);
    const matches = line.match(ocrPhoneRx) || [];
    for (const m of matches) {
      const digitCount = (m.match(/\d/g) || []).length;
      // Require mostly real digits (at most 2 OCR letter substitutions) so we never match random words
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
 * Extract Thailand Post 13-char tracking number e.g. EF091087256TH, EF 0267 8774 9 TH, EO 5762 2687 8 TH.
 */
export function extractTrackingNumber(text: string): string {
  const normalized = normalizeThaiOcrText(text).toUpperCase();
  const rx =
    /\b([A-Z]{2})\s*([0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB])\s*(TH)\b/g;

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
      return candidate;
    }
  }
  return '';
}

/**
 * Detect COD status & amount from full text (including inverted dark banners like "~ COD B1,500").
 */
export function detectCod(fullText: string): { isCod: boolean; codAmount: string; itemName: string } {
  const text = normalizeThaiOcrText(fullText);

  let itemName = '';
  const itemMatch = text.match(/(?:สินค้า|รายการสินค้า|Item)\s*[:：]\s*([^\n\r]+)/i);
  if (itemMatch && itemMatch[1]) {
    itemName = itemMatch[1].replace(/\s*\/\s*\(\d+\).*$/, '').trim().slice(0, 80);
  }

  const codPatterns = [
    /\b[CG][O0]D\b\s*[:=\-~]?\s*(?:฿|THB|[B8]\s*(?=\d{1,3},)|B|บาท)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:เก็บเงินปลายทาง|ยอดเรียกเก็บ|ยอดเก็บเงิน|ชำระปลายทาง)\s*[:=\-]?\s*(?:฿|THB|B)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:฿)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:[CG][O0]D|เก็บเงินปลายทาง)/i,
  ];

  const hasExplicitNonCod =
    /ไม่(?:มี)?เก็บ(?:เงิน|งิน)(?:ค่าสินค้า|คําสิค้า|ปลายทาง)/i.test(text) ||
    /\bNO[\s\-]?COD\b/i.test(text) ||
    /\bNON[\s\-]?COD\b/i.test(text) ||
    /ไม่ต้องเก็บเงิน/i.test(text);

  if (!hasExplicitNonCod) {
    for (const pat of codPatterns) {
      const m = text.match(pat);
      if (m && m[1]) {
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

    if (/\bC[O0]D\b/i.test(text) || /เก็บเงินปลายทาง/.test(text)) {
      return { isCod: true, codAmount: '', itemName };
    }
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
