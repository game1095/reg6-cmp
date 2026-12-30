const THAI_DIGIT_MAP: Record<string, string> = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
};

export const HONORIFIC_PREFIX_RX =
  /^(?:(?:เรียน|กรุณาส่ง|ถึง)\s+)?(?:คุณ|นาย|นางสาว|นาง|น\.ส\.|ดร\.|ผอ\.|ว่าที่|พล\.|พ\.ต\.|ร\.ต\.|บริษัท|บจก\.|หจก\.|ร้าน|สำนักงาน|สนง\.|เทศบาล|อบต\.|อบจ\.|โรงเรียน|โรงพยาบาล|กรม|กระทรวง|มหาวิทยาลัย|ฝ่าย|แผนก|กอง|ศูนย์|ปข\.\s*\d)/;

export const PERSON_HONORIFIC_RX =
  /^(?:(?:เรียน|กรุณาส่ง|ถึง)\s+)?(?:คุณ|นาย|นางสาว|นาง|น\.ส\.|ดร\.|ผอ\.|ว่าที่|พล\.|พ\.ต\.|ร\.ต\.)/;

// Major Thai roads dictionary for OCR typo & missing-prefix auto-correction
export const KNOWN_THAI_ROADS: Array<{ canonical: string; core: string }> = [
  { canonical: 'ถนนพหลโยธิน', core: 'พหลโยธิน' },
  { canonical: 'ถนนมิตรภาพ', core: 'มิตรภาพ' },
  { canonical: 'ถนนสุขุมวิท', core: 'สุขุมวิท' },
  { canonical: 'ถนนเพชรเกษม', core: 'เพชรเกษม' },
  { canonical: 'ถนนวิภาวดีรังสิต', core: 'วิภาวดีรังสิต' },
  { canonical: 'ถนนพระรามที่ 2', core: 'พระรามที่ 2' },
  { canonical: 'ถนนพระรามที่ 2', core: 'พระราม 2' },
  { canonical: 'ถนนพระรามที่ 2', core: 'พระราม2' },
  { canonical: 'ถนนบรมราชชนนี', core: 'บรมราชชนนี' },
  { canonical: 'ถนนแจ้งวัฒนะ', core: 'แจ้งวัฒนะ' },
  { canonical: 'ถนนรามอินทรา', core: 'รามอินทรา' },
  { canonical: 'ถนนกาญจนาภิเษก', core: 'กาญจนาภิเษก' },
  { canonical: 'ถนนลาดพร้าว', core: 'ลาดพร้าว' },
  { canonical: 'ถนนรัชดาภิเษก', core: 'รัชดาภิเษก' },
  { canonical: 'ถนนศรีนครินทร์', core: 'ศรีนครินทร์' },
  { canonical: 'ถนนงามวงศ์วาน', core: 'งามวงศ์วาน' },
  { canonical: 'ถนนติวานนท์', core: 'ติวานนท์' },
  { canonical: 'ถนนสวรรค์วิถี', core: 'สวรรค์วิถี' },
  { canonical: 'ถนนเพชรบุรี', core: 'เพชรบุรี' },
  { canonical: 'ถนนบางนา-ตราด', core: 'บางนา-ตราด' },
  { canonical: 'ถนนรังสิต-นครนายก', core: 'รังสิต-นครนายก' },
  { canonical: 'ถนนรามคำแหง', core: 'รามคำแหง' },
  { canonical: 'ถนนพัฒนาการ', core: 'พัฒนาการ' },
  { canonical: 'ถนนพระรามที่ 3', core: 'พระรามที่ 3' },
  { canonical: 'ถนนพระรามที่ 4', core: 'พระรามที่ 4' },
  { canonical: 'ถนนพระรามที่ 9', core: 'พระรามที่ 9' },
];

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function toArabicDigits(input: string): string {
  return input.replace(/[๐-๙]/g, (ch) => THAI_DIGIT_MAP[ch] ?? ch);
}

export function sanitizePhone(raw: string): string {
  let digits = toArabicDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('66') && (digits.length === 11 || digits.length === 10)) {
    digits = '0' + digits.slice(2);
  }
  // Normalize 10-digit zero-padded Thai landline (e.g. PrePost "0021044344" -> "021044344")
  if (/^00[23457]\d{7}$/.test(digits)) {
    digits = digits.slice(1);
  }
  return digits;
}

export function isValidThaiPhone(phone: string): boolean {
  const p = phone.trim();
  return /^0[689]\d{8}$/.test(p) || /^0[23457]\d{7}$/.test(p);
}

function getBigrams(str: string): Set<string> {
  const s = str.replace(/\s+/g, '');
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) {
    set.add(s.slice(i, i + 2));
  }
  return set;
}

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = getBigrams(a);
  const setB = getBigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersect = 0;
  for (const bg of setA) {
    if (setB.has(bg)) intersect++;
  }
  return (2 * intersect) / (setA.size + setB.size);
}

/**
 * Normalize Thai OCR text into clean plain text before running Smart-Paste parsing:
 * - Convert Thai digits ๐-๙ to Arabic 0-9
 * - Convert decomposed Sara Am (\u0E4D\u0E32 -> ำ)
 * - Re-join Thai address keywords split across line wraps (e.g. "ถ\nนนพหลโยธิน" -> "ถนนพหลโยธิน")
 * - Repair frequent Thai OCR label confusions (ตำบล/อำเภอ/จังหวัด/ผู้รับ/ผู้ส่ง/เก็บเงินปลายทาง)
 */
export function normalizeThaiOcrText(input: string): string {
  return toArabicDigits(input)
    .replace(/\u0E4D\u0E32/g, '\u0E33')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Stitch Thai address keywords split across line wraps
    .replace(/ถ\s*\r?\n\s*นน/g, 'ถนน')
    .replace(/ห\s*\r?\n\s*มู่/g, 'หมู่')
    .replace(/หม\s*\r?\n\s*ู่/g, 'หมู่')
    .replace(/ซ\s*\r?\n\s*อย/g, 'ซอย')
    .replace(/อ\s*\r?\n\s*าคาร/g, 'อาคาร')
    .replace(/ต\s*\r?\n\s*ำบล/g, 'ตำบล')
    .replace(/อ\s*\r?\n\s*ำเภอ/g, 'อำเภอ')
    .replace(/จ\s*\r?\n\s*ังหวัด/g, 'จังหวัด')
    // Repair common OCR confusions on Thai address keywords
    .replace(/(?:ตำบส|ด่าบล|ตาบล|ต่าบล|ตำบถ)(?=\s*[ก-๛])/g, 'ตำบล')
    .replace(/(?:อ่าเภอ|อาเภอ|อำเภย|อ่าเภย|อำเถอ)(?=\s*[ก-๛])/g, 'อำเภอ')
    .replace(/(?:จังหวด|จังหวัค|จ้งหวัด|จังหวัต)(?=\s*[ก-๛])/g, 'จังหวัด')
    .replace(/(?:ผ้รับ|ฝู้รับ|ผู้รัข|ผุ้รับ)(?=\s*[:：\s])/g, 'ผู้รับ')
    .replace(/(?:ผ้ส่ง|ฝู้ส่ง|ผุ้ส่ง)(?=\s*[:：\s])/g, 'ผู้ส่ง')
    .replace(/รหสไปรษณีย์/g, 'รหัสไปรษณีย์')
    .replace(/เก็บเง[ิ]?นป[ลส]ายทาง/g, 'เก็บเงินปลายทาง')
    .replace(/ไม[่]?เก็บเง[ิ]?นปลายทาง/g, 'ไม่เก็บเงินปลายทาง');
}

/**
 * Strip OCR barcode edge noise (e.g. "= ", "| ", "— ") from a single line.
 */
export function cleanOcrLine(line: string): string {
  return line
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^[\s=|_—–\-•:;'"`~<>[\]{},/\\]+/, '')
    .replace(/[\s=|_—–\-•:;'"`~<>[\]{},/\\]+$/, '')
    .replace(/\s+[=|_—–/\\]+\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detect COD / Non-COD banner lines so they NEVER get mistakenly picked as receiver_name or address.
 */
export function isCodBannerLine(line: string): boolean {
  const s = cleanOcrLine(line);
  if (!s) return false;
  if (/\b(?:NON[\s\-]?COD|NO[\s\-]?COD)\b/i.test(s)) return true;
  if (/^(?:[~•\-–—|]*\s*)?[CG][O0]D\b(?:\s*[:=\-~]?\s*(?:฿|THB|B|บาท)?\s*[\d,.]*)?$/i.test(s)) {
    return true;
  }
  if (/^ไม่(?:มี)?เก็บ(?:เงิน|งิน)(?:ค่าสินค้า|คําสิค้า|ปลายทาง)?/i.test(s)) return true;
  if (/^(?:เก็บเงินปลายทาง|ยอดเรียกเก็บ|ยอดเก็บเงิน|ชำระปลายทาง)\b/i.test(s)) return true;
  return false;
}

/**
 * Check if a line is a courier sorting badge (e.g. "J1 G48-05", "001C", "NDD", "PICK-UP", "PrePost").
 */
export function isCourierSortCode(line: string): boolean {
  const s = cleanOcrLine(line);
  if (!s) return true;
  if (
    /^(?:NDD|PICK[\s\-]?UP|DROP[\s\-]?OFF|HOME|OFFICE|STANDARD|EXPRESS|FLASH|J&T|KERRY|SHOPEE|LAZADA|TIKTOK\s*SHOP|PREPOST|CA\s*POS)$/i.test(
      s,
    )
  ) {
    return true;
  }
  if (/^\[?\d+\/\d+\]?\[?\d*\]?$/.test(s)) return true; // [138/150][19497]
  if (/^#\d{1,4}(?:\s+หน้า\s*\d+\s*\/\s*\d+)?$/i.test(s)) return true; // #1, #5, #1 หน้า 1/1
  if (/^หน้า\s*\d+\s*\/\s*\d+$/i.test(s)) return true; // หน้า 1/1
  if (/^[A-Z]\d\s+[A-Z]\d{2}-\d{2}$/i.test(s)) return true; // J1 G48-05
  if (/^\d{2,4}[A-Z]{1,2}$/i.test(s)) return true; // 001C
  if (/^(?:JTTH|TH|SPX|SHP|LEX|KER)\d{8,}$/i.test(s)) return true; // non-THP courier tracking
  return false;
}

/**
 * Detect batch/barcode/tax reference or barcode-gibberish lines that should NEVER enter name/address.
 */
export function isReferenceOrGarbageLine(line: string): boolean {
  const s = cleanOcrLine(line);
  if (!s) return true;
  if (isCodBannerLine(s)) return true;
  if (isCourierSortCode(s)) return true;
  if (
    /เลขประจำตัวผู้เสียภาษี|Tax\s*identification|Invoice|Order\s*(?:No|Id|#)|Ref\s*No|Shipping\s*Date|Estimated\s*Date|วันที่พิมพ์|วันที่\s*[:：]|ชำระค่าบริการ|เป็นเงินสด|ชำระค่าฝากส่ง|ใบอนุญาตพิเศษ|สิ่งตีพิมพ์|ไปรษณีย์ไทย/i.test(
      s,
    )
  ) {
    return true;
  }
  if (/\([A-Z]\)\s*$/.test(s)) return true;
  if (/[A-Z0-9]{2,}_[A-Z0-9_]{3,}/.test(s)) return true;
  if (/^\d{4,}_[A-Z0-9]+$/i.test(s)) return true; // e.g. 37095_L1

  if (HONORIFIC_PREFIX_RX.test(s)) return false;
  if (/\d+\/\d+|ม\.\s*\d|หมู่|ถนน|ถ\.|ซอย|ซ\.|เลขที่|อาคาร|คอนโด|Tower|Road|Soi|City/i.test(s)) {
    return false;
  }
  // Masked phone line like "(+66)95*****89" or "089****123"
  if (/\*{3,}/.test(s) && /\d/.test(s)) return true;

  if (/(?:Tel\.?|โทร\.?|เบอร์โทร\.?|เบอร์โทรศัพท์|Phone|Mobile)\s*[:：]?\s*(?:\+66|00|[0Oo])[\dOoIl|SsB\s.\-()]{8,14}/i.test(s)) {
    return false;
  }
  if (/^(?:\+66|00|[0Oo])[\dOoIl|SsB\s.\-()]{8,14}$/.test(s) && (s.match(/\d/g) || []).length >= 7) {
    return false;
  }

  // Long non-phone digit sequence (e.g. 11+ consecutive digits like barcode/order numbers)
  if (/\d{11,}/.test(s.replace(/[\s_\-/]/g, ''))) return true;

  // Detect OCR barcode gibberish (mix of broken short Latin tokens + random Thai fragments)
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    const junkWords = words.filter(
      (w) =>
        /^[a-zA-Z]{1,4}$/.test(w) ||
        /^[|!;,./\\=]+$/.test(w) ||
        (/^[ก-๛]{1,2}$/.test(w) && !/^(?:ณ|ม\.|ต\.|อ\.|จ\.|ถ\.|ซ\.)$/.test(w)),
    ).length;
    if (junkWords / words.length >= 0.55) return true;
  }

  const nonSpace = s.replace(/\s+/g, '');
  const digitsAndCode = (nonSpace.match(/[0-9_\-=|()!;,/\\]/g) || []).length;
  const hasPhone =
    /(?<![0-9A-Za-z_])(?:\+66|00(?=[23457])|0)[\s.\-()]*(?:[689](?:[\s.\-()]*\d){8}|[23457](?:[\s.\-()]*\d){7})(?![0-9_])/.test(
      s,
    );
  if (!hasPhone && nonSpace.length >= 6 && digitsAndCode / nonSpace.length > 0.5) return true;

  return false;
}

/**
 * Normalize Thai street address prefixes (บ้านเลขที่ / หมู่ / ถนน / ซอย / อาคาร)
 * and fuzzy-correct major Thai road names when OCR drops or misreads characters.
 */
export function normalizeThaiAddressComponents(address: string): string {
  let out = address
    .replace(/(?:^|\s)หม[ุู]่?(?=\s*\d)/g, ' หมู่')
    .replace(/(?:^|\s)หม่(?=\s*\d)/g, ' หมู่')
    .replace(/(?:^|\s)หม[ุู]บ้าน/g, ' หมู่บ้าน')
    .replace(/(?:^|\s)(?:นน|ถน(?!น)|ถนนน|ดนน)(?=[ก-๛])/g, ' ถนน')
    .replace(/(?:^|\s)(?:ชอย|ซอ)(?=\s|[ก-๛0-9])/g, ' ซอย')
    .replace(/(?:^|\s)(?:อคาร|อาคา|อาคร)(?=\s|[ก-๛0-9])/g, ' อาคาร')
    .replace(/หมู่(\d)/g, 'หมู่ $1')
    .replace(/ม\.(\d)/g, 'ม.$1')
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Exact core match for known major Thai roads (adds "ถนน" prefix cleanly when missing)
  for (const road of KNOWN_THAI_ROADS) {
    const coreRx = new RegExp(`(?:ถนน|ถ\\.|นน)?\\s*${escapeRegex(road.core)}`, 'g');
    if (coreRx.test(out)) {
      out = out.replace(coreRx, ` ${road.canonical}`);
    }
  }

  // Fuzzy road match when OCR slightly garbled a road name after ถนน/ถ.
  out = out.replace(/(?:ถนน|ถ\.)\s*([ก-๛]{4,20}(?:\s*\d)?)/g, (full, word: string) => {
    let bestRoad: string | null = null;
    let bestSim = 0;
    for (const road of KNOWN_THAI_ROADS) {
      const sim = diceSimilarity(word.replace(/\s+/g, ''), road.core.replace(/\s+/g, ''));
      if (sim > bestSim && sim >= 0.62) {
        bestSim = sim;
        bestRoad = road.canonical;
      }
    }
    return bestRoad ?? full;
  });

  // Standalone garbled road tokens (length >= 6) without prefix
  const tokens = out.split(/\s+/);
  const fixedTokens = tokens.map((tok) => {
    if (tok.startsWith('ถนน') || tok.startsWith('ถ.')) return tok;
    const bare = tok.replace(/^(?:นน|ถน|ดนน|ต\.|ถ\.)/, '');
    if (bare.length < 6 || !/^[ก-๛-]+$/.test(bare)) return tok;
    for (const road of KNOWN_THAI_ROADS) {
      if (diceSimilarity(bare, road.core) >= 0.72) {
        return road.canonical;
      }
    }
    return tok;
  });

  return fixedTokens
    .join(' ')
    .replace(/ถนน\s+ถนน/g, 'ถนน')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clean trailing/inline barcode-gibberish fragments from an address string.
 */
export function cleanAddressGarbage(address: string): string {
  const out = address
    .replace(/[,;]+\s*[ก-๛]{1,2}\s*[,;/\\]+/g, ' ')
    .replace(/(?:^|\s)(?:จ\.|ต\.|อ\.|ด\.)\s*[ก-๛]{0,2}(?:\s+[a-zA-Z]{1,3})?(?=\s|$)/g, ' ')
    .replace(/[|!]+/g, ' ');

  const tokens = out.split(/\s+/).filter(Boolean);
  let cutAt = tokens.length;
  let badStreak = 0;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    const isShortJunk =
      /^[a-z]{1,2}$/.test(t) ||
      /^[A-Z]$/.test(t) ||
      /^[ก-๛]$/.test(t) ||
      /^[|,;!/\\=]+$/.test(t) ||
      /^(?:Ill|Shits|lege|Ley|axle|Ea|os)$/i.test(t);
    if (isShortJunk) {
      badStreak++;
      cutAt = i;
    } else if (
      badStreak >= 2 &&
      /^[a-zA-Z0-9ก-๛]{1,4}$/.test(t) &&
      !/^(?:ม\.\d|เขต|ชั้น|ห้อง|USA|UK)$/i.test(t)
    ) {
      badStreak++;
      cutAt = i;
    } else {
      break;
    }
  }

  return normalizeThaiAddressComponents(cleanOcrLine(tokens.slice(0, cutAt).join(' ')));
}
