import type { MasterAddressItem, ParsedLabelResult } from '../types/cmp';
import { MASTER_ADDRESSES } from './masterData';
import {
  detectCod,
  extractTrackingNumber,
  extractTrackingWithStatus,
  isValidS10Tracking,
  type TrackingOcrHint,
} from './parser/fieldExtractors';
import {
  isValidThaiPhone,
  normalizeThaiOcrText,
  sanitizePhone,
  toArabicDigits,
} from './parser/thaiTextNormalizer';
import { parseThaiLabel, setMasterAddress } from './thaiAddress';

// Ensure Master Address lookup tables are initialized in both browser and Node test runs.
setMasterAddress(MASTER_ADDRESSES);

export {
  detectCod,
  extractTrackingNumber,
  extractTrackingWithStatus,
  isValidS10Tracking,
  isValidThaiPhone,
  normalizeThaiOcrText,
  sanitizePhone,
  toArabicDigits,
};

export interface ZipOcrHint {
  zip: string;
  charConfs?: number[];
  top2?: string[];
}

export interface OcrFieldHints {
  zipHints?: ZipOcrHint[];
  trackingHints?: TrackingOcrHint[];
  /** Drop rawText immediately after field extraction (Data Minimization) */
  stripRawText?: boolean;
}

export interface ParsedSenderFields {
  sender_name: string;
  sender_telephone: string;
  sender_address: string;
  sender_subdistrict: string;
  sender_district_state: string;
  sender_province_city: string;
  sender_postalcode: string;
  addressConfidence: 'exact' | 'fuzzy' | 'missing';
  addressCandidates: MasterAddressItem[];
  warnings: string[];
  weakLines: string[];
}

const SENDER_ROLE_RX = /(?:นาม)?ผู้ส่ง|ฝากส่งโดย|(?:^|\n)\s*(?:ship\s*from|from|sender|return\s*to)\s*[:：]/i;
const RECEIVER_ROLE_RX = /(?:นาม)?ผู้รับ|กรุณา(?:นำ)?ส่ง|(?:^|\n)\s*(?:ship\s*to|deliver\s*to|recipient|consignee|to)\s*[:：]/i;

function slicePasteByRole(text: string, who: 'receiver' | 'sender'): string {
  const s = text.search(SENDER_ROLE_RX);
  const r = text.search(RECEIVER_ROLE_RX);
  const part = (from: number, other: number) =>
    text.slice(from, other > from ? other : undefined).trim();

  if (who === 'receiver') {
    if (r >= 0) return part(r, s);
    return s > 0 ? text.slice(0, s).trim() : text;
  }
  if (s >= 0) return part(s, r);
  return r > 0 ? text.slice(0, r).trim() : text;
}

/**
 * Unified Smart-Paste & Local-OCR Receiver Parser:
 * Delegates name / phone / street address / Master Address extraction to `parseThaiLabel`
 * (postalcode-first, never guesses subdistrict when omitted) while reusing COD & tracking extractors.
 */
export function parseThaiLabelText(
  rawText: string,
  bannerText = '',
  weakLines: string[] = [],
  ocrHints?: OcrFieldHints,
): ParsedLabelResult {
  const trimmedRaw = (rawText || '').trim();
  const trimmedBanner = (bannerText || '').trim();
  const combinedForMeta = trimmedBanner ? `${trimmedRaw}\n${trimmedBanner}` : trimmedRaw;

  if (!trimmedRaw && !trimmedBanner) {
    return {
      receiver_name: '',
      receiver_telephone: '',
      receiver_address: '',
      receiver_subdistrict: '',
      receiver_district_state: '',
      receiver_province_city: '',
      receiver_postalcode: '',
      addressConfidence: 'missing',
      addressCandidates: [],
      warnings: [],
      weakLines: [],
      isCod: false,
      cod_amount: '',
      cod_item_name: '',
      tracking_number: '',
      rawText: '',
      notes: [],
    };
  }

  const receiverSlice = slicePasteByRole(trimmedRaw, 'receiver');
  const parsed = parseThaiLabel(receiverSlice, { zipHints: ocrHints?.zipHints });
  const confidence: 'exact' | 'fuzzy' | 'missing' =
    parsed.confidence === 'exact' || parsed.confidence === 'fuzzy'
      ? parsed.confidence
      : 'missing';
  const cod = detectCod(combinedForMeta);
  const trackingInfo = extractTrackingWithStatus(combinedForMeta, ocrHints?.trackingHints);
  const tracking = trackingInfo.tracking;
  const warnings = [...((parsed.warnings || []) as string[])];

  if (tracking && trackingInfo.repaired) {
    warnings.push(`เลขพัสดุ ${tracking} ถูกซ่อมด้วยหลักตรวจสอบ S10 กรุณาตรวจเทียบกับซอง`);
  }

  const notes: string[] = [];
  if (parsed.subdistrict) {
    notes.push(`${parsed.subdistrict} / ${parsed.district} / ${parsed.province} ${parsed.postalcode}`);
  }
  if (cod.isCod) {
    notes.push(cod.codAmount ? `COD ฿${Number(cod.codAmount).toLocaleString()}` : 'COD');
  }
  if (tracking) {
    notes.push(`Tracking: ${tracking}`);
  }

  return {
    receiver_name: String(parsed.name || ''),
    receiver_telephone: String(parsed.telephone || ''),
    receiver_address: String(parsed.address || ''),
    receiver_subdistrict: String(parsed.subdistrict || ''),
    receiver_district_state: String(parsed.district || ''),
    receiver_province_city: String(parsed.province || ''),
    receiver_postalcode: String(parsed.postalcode || ''),
    addressConfidence: confidence,
    addressCandidates: (parsed.candidates || []) as MasterAddressItem[],
    warnings,
    weakLines: weakLines.filter(Boolean),
    isCod: cod.isCod,
    cod_amount: cod.codAmount,
    cod_item_name: cod.itemName,
    tracking_number: tracking,
    rawText: ocrHints?.stripRawText ? '' : combinedForMeta,
    notes,
  };
}

/**
 * Unified Sender Smart-Paste & Local-OCR Parser:
 * Uses `parseThaiLabel` directly so sender phone normalization & warnings match receiver behavior.
 */
export function parseSenderBlock(
  rawText: string,
  weakLines: string[] = [],
  ocrHints?: OcrFieldHints,
): ParsedSenderFields {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      sender_name: '',
      sender_telephone: '',
      sender_address: '',
      sender_subdistrict: '',
      sender_district_state: '',
      sender_province_city: '',
      sender_postalcode: '',
      addressConfidence: 'missing',
      addressCandidates: [],
      warnings: [],
      weakLines: [],
    };
  }

  const senderSlice = slicePasteByRole(trimmed, 'sender');
  const parsed = parseThaiLabel(senderSlice, { zipHints: ocrHints?.zipHints });
  const confidence: 'exact' | 'fuzzy' | 'missing' =
    parsed.confidence === 'exact' || parsed.confidence === 'fuzzy'
      ? parsed.confidence
      : 'missing';

  return {
    sender_name: String(parsed.name || ''),
    sender_telephone: String(parsed.telephone || ''),
    sender_address: String(parsed.address || ''),
    sender_subdistrict: String(parsed.subdistrict || ''),
    sender_district_state: String(parsed.district || ''),
    sender_province_city: String(parsed.province || ''),
    sender_postalcode: String(parsed.postalcode || ''),
    addressConfidence: confidence,
    addressCandidates: (parsed.candidates || []) as MasterAddressItem[],
    warnings: (parsed.warnings || []) as string[],
    weakLines: weakLines.filter(Boolean),
  };
}

/**
 * Split bulk pasted text into multiple shipment blocks (separated by blank lines or --- dividers).
 */
export function parseBulkPasteText(rawText: string): ParsedLabelResult[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const rawBlocks = trimmed
    .split(/(?:\r?\n\s*[-=]{3,}\s*\r?\n|\r?\n\s*\r?\n+)/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 6);

  if (rawBlocks.length <= 1) {
    return [parseThaiLabelText(trimmed)];
  }

  return rawBlocks.map((block) => parseThaiLabelText(block));
}
