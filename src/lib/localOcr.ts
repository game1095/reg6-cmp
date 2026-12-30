/**
 * ตัวอ่าน OCR ในเครื่อง (PaddleOCR ภาษาไทย) — Privacy-First (Zero-Egress)
 * อัปเกรดตาม function.md:
 * - Field-Level Fusion รวมผลแยกตามฟิลด์ (S10 Check Digit, Master Address + minCharConf, Phone, Name/Address)
 * - Normalized Early Exit (หยุดทันทีเมื่อ 2 เฟรมให้ผลฟิลด์หลักตรงกันและ minCharConf ผ่านเกณฑ์)
 * - Conditional 1184px (ภาพนิ่งข้ามรอบ 1184px เมื่อรอบ 960px ได้พื้นที่+เบอร์ครบและ minCharConf >= 0.80)
 * - Orientation Probe จาก det (ลดการรัน rec เสียเปล่าบนมุม 0° ของภาพแนวตั้ง)
 * - External Phone Injection (หักเบอร์ผู้ส่งออกก่อน แล้วเลือกเบอร์นอกบล็อกที่ใกล้ผู้รับที่สุด)
 * - Data Minimization & Memory Hygiene (releaseCanvas ทันที + clearOcrMemory() สั่ง zero-fill Worker)
 */
import type { ParsedLabelResult } from '../types/cmp';
import { releaseCanvas } from './ocr/imagePreprocess';
import { isValidS10Tracking, type TrackingOcrHint } from './parser/fieldExtractors';
import { isValidThaiPhone } from './parser/thaiTextNormalizer';
import {
  parseSenderBlock,
  parseThaiLabelText,
  type OcrFieldHints,
  type ParsedSenderFields,
  type ZipOcrHint,
} from './thaiParser';

export type Who = 'receiver' | 'sender';
export type Progress = (message: string, ratio: number) => void;

export interface LabelText {
  /** ข้อความของผู้รับหรือผู้ส่งเท่านั้น */
  text: string;
  /** ข้อความทั้งภาพ ใช้หา COD และเลขพัสดุ (จะถูกทิ้งทันทีหลังแยกฟิลด์) */
  bannerText: string;
  /** 0-100 */
  confidence: number;
  /** ความมั่นใจต่ำสุดระดับตัวอักษรในฟิลด์สำคัญ (0-1) */
  minCharConf: number;
  /** บรรทัดที่อ่านไม่ค่อยชัด ควรขึ้นสีเตือนให้คนตรวจ */
  weak: string[];
  /** เบาะแสระดับตัวอักษรสำหรับ Zip-Neighbor & S10 Repair (ชั่วคราวใน RAM เท่านั้น) */
  hints?: OcrFieldHints;
}

export interface OcrLine {
  text: string;
  conf: number;
  minCharConf?: number;
  charConfs?: number[];
  top2?: string[];
  cx: number;
  cy: number;
  w: number;
  h: number;
  a: number;
}

export interface OcrScan {
  lines: OcrLine[];
  w: number;
  h: number;
  orientationHint?: number;
}

interface OcrBlock {
  text: string;
  conf: number;
  minCharConf?: number;
  weak: string[];
  score: number;
  box?: { x: number; y: number; w: number; h: number };
}

interface Engine {
  ready(): Promise<void>;
  lines(src: CanvasImageSource, side?: number, near?: unknown, opts?: { twoPass?: boolean }): Promise<OcrScan>;
  probeOrientation?(src: CanvasImageSource, side?: number): Promise<{ verticalRatio: number; count: number }>;
  clear?(): Promise<void>;
  turn(src: HTMLCanvasElement, quarter: number): HTMLCanvasElement;
}

interface LayoutApi {
  pick(scan: OcrScan): { receiver: OcrBlock; sender: OcrBlock | null } | null;
  blocks(scan: OcrScan): OcrBlock[];
  fix(s: string): string;
}

type OcrWindow = Window & { LabelOcr?: Engine; Layout?: LayoutApi };

const w = (typeof window !== 'undefined' ? window : globalThis) as unknown as OcrWindow;
let loading: Promise<Engine> | null = null;

function loadScript(): Promise<Engine> {
  return (loading ??= new Promise<Engine>((ok, no) => {
    if (w.LabelOcr) return ok(w.LabelOcr);
    const s = document.createElement('script');
    s.charset = 'utf-8';
    s.src = `${import.meta.env.BASE_URL}ocr/label-ocr.js?v=2`;
    s.onload = () => (w.LabelOcr ? ok(w.LabelOcr) : no(new Error('โหลดตัวอ่าน OCR ไม่สำเร็จ')));
    s.onerror = () => {
      s.remove();
      no(new Error('โหลดตัวอ่าน OCR ไม่ได้ กรุณารีเฟรชแล้วลองใหม่'));
    };
    document.head.append(s);
  }).catch((e: unknown) => {
    loading = null;
    throw e;
  }));
}

/** เรียกตอนเปิดกล้อง เพื่อเตรียมโมเดลไว้ก่อน */
export async function warmUpOcr(onProgress?: Progress): Promise<void> {
  onProgress?.('กำลังโหลดตัวอ่าน OCR ภาษาไทย (ครั้งแรก)...', 0.2);
  await (await loadScript()).ready();
  onProgress?.('พร้อมใช้งาน OCR ภาษาไทย', 1);
}

/** ล้าง buffer ชั่วคราวใน OCR Worker (Zero-fill RAM เมื่อปิดกล้องหรือจบกะ) */
export async function clearOcrMemory(): Promise<void> {
  try {
    if (w.LabelOcr?.clear) {
      await w.LabelOcr.clear();
    }
  } catch {
    // ignore if worker not booted yet
  }
}

const SENDER = /(?:นาม)?ผู้ส่ง|ฝากส่งโดย/;
const RECEIVER = /(?:นาม)?ผู้รับ|กรุณา(?:นำ)?ส่ง/;

/** ป้ายที่ผู้ส่งกับผู้รับอยู่บล็อกเดียวกัน: ตัดเอาเฉพาะส่วนที่ต้องการ */
export function sliceByRole(text: string, who: Who): string {
  const s = text.search(SENDER), r = text.search(RECEIVER);
  const part = (from: number, other: number) => text.slice(from, other > from ? other : undefined).trim();
  if (who === 'receiver') {
    if (r >= 0) return part(r, s);
    return s > 0 ? text.slice(0, s).trim() : text;
  }
  if (s >= 0) return part(s, r);
  return r > 0 ? text.slice(0, r).trim() : text;
}

const PHONE = /(?<!\d)0(?:[689](?:[- ]?\d){8}|[2-57](?:[- ]?\d){7}|\d{2}-\d{3}-\d{4})(?!\d)/g;
const ZIP_RX = /(?<!\d)([1-9]\d{4})(?!\d)/g;
const TRACK_RX =
  /\b([A-Z]{2})\s*([0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB][\s\-]?[0-9OILSZB])\s*(TH)\b/gi;

/** ดึง charConfs / top2 เฉพาะรหัสไปรษณีย์และเลขพัสดุ S10 จาก OcrScan.lines */
function extractHintsFromScan(scan: OcrScan): {
  zipHints: ZipOcrHint[];
  trackingHints: TrackingOcrHint[];
  minCharConf: number;
} {
  const zipHints: ZipOcrHint[] = [];
  const trackingHints: TrackingOcrHint[] = [];
  let minCharConf = 1;

  for (const line of scan.lines) {
    if (typeof line.minCharConf === 'number' && line.minCharConf < minCharConf) {
      minCharConf = line.minCharConf;
    }
    const raw = line.text || '';
    const confs = line.charConfs;
    const top2 = line.top2;

    if (Array.isArray(confs) && confs.length === raw.length) {
      for (const m of raw.matchAll(ZIP_RX)) {
        const idx = m.index ?? -1;
        if (idx >= 0) {
          zipHints.push({
            zip: m[1],
            charConfs: confs.slice(idx, idx + 5),
            top2: Array.isArray(top2) ? top2.slice(idx, idx + 5) : undefined,
          });
        }
      }

      const upper = raw.toUpperCase();
      for (const m of upper.matchAll(TRACK_RX)) {
        const idx = m.index ?? -1;
        if (idx < 0) continue;
        const digitConfs: number[] = [];
        const digitTop2: string[] = [];
        const middleStart = idx + m[1].length;
        const middleEnd = idx + m[0].length - m[3].length;
        for (let i = middleStart; i < middleEnd; i++) {
          const ch = upper[i];
          if (ch === ' ' || ch === '-') continue;
          digitConfs.push(confs[i] ?? 0.5);
          digitTop2.push(top2?.[i] ?? '');
        }
        const digits = m[2]
          .replace(/[\s\-]/g, '')
          .replace(/O/g, '0')
          .replace(/[IL]/g, '1')
          .replace(/S/g, '5')
          .replace(/Z/g, '2')
          .replace(/B/g, '8');
        if (digitConfs.length === 9) {
          trackingHints.push({
            raw: `${m[1]}${digits}${m[3]}`,
            digitConfs,
            digitTop2,
          });
        }
      }
    }
  }

  return { zipHints, trackingHints, minCharConf };
}

const FALLBACK_ADDR_RX =
  /(?:ผู้รับ|ส่งถึง|กรุณา(?:นำ)?ส่ง|ตำบล|แขวง|อำเภอ|เขต|จังหวัด|(?:^|[\s\d])[ตอจ]\.|หมู่|ม\.\s*\d|ถนน|ถ\.|ซอย|ซ\.|เลขที่|\d+\/\d+)/;

function toResult(scan: OcrScan, who: Who): LabelText | null {
  const layout = w.Layout!;
  const all = [...scan.lines]
    .sort((a, b) => a.cy - b.cy)
    .map((l) => layout.fix(l.text))
    .join('\n');
  const both = layout.pick(scan);
  const { zipHints, trackingHints, minCharConf } = extractHintsFromScan(scan);

  if (!both) {
    // Fallback สำหรับภาพจากกล้องมือถือที่จัดกลุ่มบล็อกไม่ครบเกณฑ์ score >= 5
    // แต่มีข้อความภาษาไทย + (รหัสไปรษณีย์ หรือ เบอร์โทร หรือ คำที่อยู่) อยู่จริง
    const decentLines = [...scan.lines]
      .filter((l) => l.conf >= 0.42 && l.text.trim().length > 1)
      .sort((a, b) => a.cy - b.cy);
    if (decentLines.length < 2) return null;
    const rawFallback = decentLines.map((l) => layout.fix(l.text)).join('\n');
    const hasThai = /[ก-๙]{2,}/.test(rawFallback);
    const hasAnchor =
      ZIP_RX.test(rawFallback) || PHONE.test(rawFallback) || FALLBACK_ADDR_RX.test(rawFallback);
    ZIP_RX.lastIndex = 0;
    PHONE.lastIndex = 0;
    if (!hasThai || !hasAnchor) return null;

    const text = sliceByRole(rawFallback, who);
    if (!text) return null;
    const avgConf =
      decentLines.reduce((sum, l) => sum + l.conf, 0) / Math.max(1, decentLines.length);
    return {
      text,
      bannerText: all,
      confidence: Math.round(avgConf * 100),
      minCharConf,
      weak: decentLines
        .filter((l) => l.conf < 0.85)
        .map((l) => layout.fix(l.text))
        .filter((t) => text.includes(t)),
      hints: { zipHints, trackingHints },
    };
  }

  let block: OcrBlock = both.receiver;
  if (who === 'sender') {
    const marked = layout.blocks(scan).find((b) => SENDER.test(b.text));
    block = marked ?? both.sender ?? both.receiver;
  } else if (!RECEIVER.test(block.text)) {
    block = layout.blocks(scan).find((b) => RECEIVER.test(b.text)) ?? block;
  }
  let text = sliceByRole(block.text, who);

  // External Phone Injection: หักเบอร์โทรที่อยู่ในบล็อก sender ออกก่อน แล้วเลือกเบอร์นอกบล็อกที่อยู่ใกล้ receiver ที่สุด
  if (!text.match(PHONE)) {
    const senderPhones = new Set(
      (both.sender?.text.match(PHONE) ?? []).map((p) => p.replace(/\D/g, '')),
    );
    const blockPhones = new Set(
      (block.text.match(PHONE) ?? []).map((p) => p.replace(/\D/g, '')),
    );
    const targetX = block.box?.x ?? scan.w * 0.5;
    const targetY = block.box?.y ?? scan.h * 0.5;

    let bestPhone = '';
    let bestDist = Infinity;

    for (const line of scan.lines) {
      const fixed = layout.fix(line.text);
      const matches = fixed.match(PHONE) ?? [];
      for (const m of matches) {
        const digits = m.replace(/\D/g, '');
        if (who === 'receiver' && senderPhones.has(digits)) continue;
        if (blockPhones.has(digits)) continue;
        const dist = Math.hypot(line.cx - targetX, line.cy - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestPhone = m;
        }
      }
    }

    if (bestPhone) {
      text += `\nโทร ${bestPhone}`;
    }
  }

  const blockMinChar = typeof block.minCharConf === 'number' ? block.minCharConf : minCharConf;

  return {
    text,
    bannerText: all,
    confidence: Math.round(block.conf * 100),
    minCharConf: blockMinChar,
    weak: block.weak.filter((l) => text.includes(l)),
    hints: { zipHints, trackingHints },
  };
}

/** ความเหมือนของข้อความ 0-1 */
function alike(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  if (!m) return 1;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) {
      q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    p = q;
  }
  return 1 - p[b.length] / m;
}

const normKey = (s: string) =>
  s.replace(/[\s.,/-]/g, '').replace(/[ัิ-ฺ็-๎]/g, '').toLowerCase();

/** Weighted vote among string candidates from multiple frames/scales */
function voteTextField(entries: { value: string; weight: number }[]): string {
  const nonEmpty = entries.filter((e) => e.value.trim().length > 0);
  if (nonEmpty.length === 0) return '';
  if (nonEmpty.length === 1) return nonEmpty[0].value;

  let bestVal = nonEmpty[0].value;
  let bestScore = -1;
  for (let i = 0; i < nonEmpty.length; i++) {
    let score = nonEmpty[i].weight;
    for (let j = 0; j < nonEmpty.length; j++) {
      if (i === j) continue;
      score += alike(nonEmpty[i].value, nonEmpty[j].value) * nonEmpty[j].weight;
    }
    if (score > bestScore) {
      bestScore = score;
      bestVal = nonEmpty[i].value;
    }
  }
  return bestVal;
}

interface ParsedFrameCandidate {
  label: LabelText;
  parsed: ParsedLabelResult;
}

/**
 * Field-Level Fusion (Receiver):
 * รวมผลแยกตามฟิลด์ข้ามเฟรม/ข้ามสเกล แทนการเลือกทั้งก้อนจากเฟรมเดียว
 */
export function fuseReceiverFrames(frames: ParsedFrameCandidate[]): {
  parsed: ParsedLabelResult;
  confidence: number;
} {
  if (frames.length === 1) {
    return {
      parsed: { ...frames[0].parsed, rawText: '' },
      confidence: frames[0].label.confidence,
    };
  }

  // 1) S10 Tracking: เลือกค่าที่ผ่าน Check Digit ทันที
  let bestTracking = '';
  const validTracks = frames.filter((f) => isValidS10Tracking(f.parsed.tracking_number));
  if (validTracks.length > 0) {
    bestTracking = voteTextField(
      validTracks.map((f) => ({ value: f.parsed.tracking_number, weight: f.label.confidence / 100 + 1 })),
    );
  } else {
    bestTracking = voteTextField(
      frames.map((f) => ({ value: f.parsed.tracking_number, weight: f.label.confidence / 100 })),
    );
  }

  // 2) Master Address / Region / Postal Code: เลือกชุดที่ตรง Master Address และ minCharConf สูงสุด
  const regionGroups = new Map<string, { score: number; sample: ParsedLabelResult }>();
  for (const f of frames) {
    const p = f.parsed;
    const key = `${p.receiver_subdistrict}|${p.receiver_district_state}|${p.receiver_province_city}|${p.receiver_postalcode}`;
    const exactBonus = p.addressConfidence === 'exact' ? 3 : p.addressConfidence === 'fuzzy' ? 1.5 : 0;
    const hasSubBonus = p.receiver_subdistrict ? 1.2 : 0;
    const hasZipBonus = p.receiver_postalcode ? 0.8 : 0;
    const frameScore = exactBonus + hasSubBonus + hasZipBonus + f.label.minCharConf + f.label.confidence / 200;
    const prev = regionGroups.get(key);
    if (!prev) {
      regionGroups.set(key, { score: frameScore, sample: p });
    } else {
      prev.score += frameScore;
      if (p.addressConfidence === 'exact' && prev.sample.addressConfidence !== 'exact') {
        prev.sample = p;
      }
    }
  }
  const bestRegion = [...regionGroups.values()].sort((a, b) => b.score - a.score)[0].sample;

  // 3) Phone: เลือกเบอร์ที่ตรงเกณฑ์ CMP และความมั่นใจรวมสูงสุด
  const validPhones = frames.filter((f) => isValidThaiPhone(f.parsed.receiver_telephone));
  const bestPhone =
    validPhones.length > 0
      ? voteTextField(
          validPhones.map((f) => ({
            value: f.parsed.receiver_telephone,
            weight: f.label.confidence / 100 + f.label.minCharConf,
          })),
        )
      : voteTextField(
          frames.map((f) => ({
            value: f.parsed.receiver_telephone,
            weight: f.label.confidence / 100,
          })),
        );

  // 4) Name & Street Address: โหวตระดับบรรทัดถ่วงน้ำหนักด้วย conf
  const bestName = voteTextField(
    frames.map((f) => ({ value: f.parsed.receiver_name, weight: f.label.confidence / 100 })),
  );
  const bestAddress = voteTextField(
    frames.map((f) => ({ value: f.parsed.receiver_address, weight: f.label.confidence / 100 })),
  );

  // 5) COD: โหวตยอดเงินหากมี COD
  const codFrames = frames.filter((f) => f.parsed.isCod);
  const isCod = codFrames.length > 0 && (codFrames.length * 2 >= frames.length || codFrames.some((f) => Boolean(f.parsed.cod_amount)));
  const codAmount = isCod
    ? voteTextField(codFrames.map((f) => ({ value: f.parsed.cod_amount, weight: f.label.confidence / 100 })))
    : '';
  const codItemName = isCod
    ? voteTextField(codFrames.map((f) => ({ value: f.parsed.cod_item_name, weight: f.label.confidence / 100 })))
    : '';

  // Warnings & Weak Lines (ยึดจาก bestRegion แต่ตัด warning เบอร์โทรหากเบอร์ที่ฟิวชันผ่านเกณฑ์แล้ว)
  const warnings = [...(bestRegion.warnings || [])].filter(
    (msg) => !(msg.startsWith('เบอร์โทร') && isValidThaiPhone(bestPhone)),
  );
  if (bestPhone && !isValidThaiPhone(bestPhone) && !warnings.some((m) => m.startsWith('เบอร์โทร'))) {
    warnings.push(
      `เบอร์โทร ${bestPhone} ไม่ตรงเกณฑ์ CMP (มือถือ 10 หลักขึ้นต้น 06 08 09 หรือเบอร์บ้าน 9 หลักขึ้นต้น 02-05 07) กรุณาตรวจกับซอง`,
    );
  }

  // Intersect weak lines (keep lines weak in most frames)
  const weakCounts = new Map<string, number>();
  for (const f of frames) {
    for (const wl of f.parsed.weakLines || []) {
      weakCounts.set(wl, (weakCounts.get(wl) ?? 0) + 1);
    }
  }
  const weakLines = [...weakCounts.entries()]
    .filter(([, count]) => count >= Math.ceil(frames.length / 2))
    .map(([wl]) => wl);

  const notes: string[] = [];
  if (bestRegion.receiver_subdistrict) {
    notes.push(
      `${bestRegion.receiver_subdistrict} / ${bestRegion.receiver_district_state} / ${bestRegion.receiver_province_city} ${bestRegion.receiver_postalcode}`,
    );
  }
  if (isCod) notes.push(codAmount ? `COD ฿${Number(codAmount).toLocaleString()}` : 'COD');
  if (bestTracking) notes.push(`Tracking: ${bestTracking}`);

  const avgConf = Math.round(
    frames.reduce((sum, f) => sum + f.label.confidence, 0) / frames.length,
  );

  return {
    parsed: {
      receiver_name: bestName,
      receiver_telephone: bestPhone,
      receiver_address: bestAddress,
      receiver_subdistrict: bestRegion.receiver_subdistrict,
      receiver_district_state: bestRegion.receiver_district_state,
      receiver_province_city: bestRegion.receiver_province_city,
      receiver_postalcode: bestRegion.receiver_postalcode,
      addressConfidence: bestRegion.addressConfidence,
      addressCandidates: bestRegion.addressCandidates,
      warnings,
      weakLines,
      isCod,
      cod_amount: codAmount,
      cod_item_name: codItemName,
      tracking_number: bestTracking,
      rawText: '', // Data Minimization: ทิ้ง rawText ทันทีหลังแยกฟิลด์
      notes,
    },
    confidence: avgConf,
  };
}

/** Normalized signature of core receiver fields for Early Exit */
function coreReceiverSignature(p: ParsedLabelResult): string {
  return [
    normKey(p.receiver_name),
    p.receiver_telephone,
    p.receiver_postalcode,
    p.receiver_subdistrict,
    p.receiver_district_state,
    p.receiver_province_city,
    normKey(p.receiver_address),
  ].join('|');
}

function isHighQualitySinglePass(p: ParsedLabelResult, minCharConf: number): boolean {
  return (
    p.addressConfidence === 'exact' &&
    Boolean(p.receiver_subdistrict) &&
    Boolean(p.receiver_postalcode) &&
    isValidThaiPhone(p.receiver_telephone) &&
    minCharConf >= 0.8
  );
}

/**
 * อ่านและฟิวชันผู้รับระดับฟิลด์โดยตรง (รองรับ Burst Canvases, Live Callback, หรือภาพนิ่ง)
 * ทำลาย rawText / bannerText / top2[] และ releaseCanvas ทันทีเมื่อเสร็จ
 */
export async function readAndFuseReceiver(
  source: HTMLCanvasElement | HTMLCanvasElement[] | (() => HTMLCanvasElement),
  onProgress?: Progress,
  options: { singleFrame?: boolean } = {},
): Promise<{ parsed: ParsedLabelResult; valid: boolean; confidence: number } | null> {
  const engine = await loadScript();
  const frames: ParsedFrameCandidate[] = [];

  const runOnCanvas = async (canvas: HTMLCanvasElement, side: number): Promise<ParsedFrameCandidate | null> => {
    const scan = await engine.lines(canvas, side, null, { twoPass: true });
    const label = toResult(scan, 'receiver');
    if (!label) return null;
    const roleText = sliceByRole(label.text, 'receiver');
    const parsed = parseThaiLabelText(roleText, label.bannerText, label.weak, {
      ...label.hints,
      stripRawText: true,
    });
    // Data Minimization: เคลียร์ข้อมูลดิบออกจาก label ชั่วคราวทันที
    label.bannerText = '';
    label.hints = undefined;
    return { label, parsed };
  };

  if (Array.isArray(source)) {
    // Burst Frame Picker (Manual live capture)
    const sigs = new Set<string>();
    for (let i = 0; i < source.length; i++) {
      onProgress?.(`กำลังอ่านซอง ภาพที่ ${i + 1}/${source.length}...`, 0.25 + i * 0.18);
      const cand = await runOnCanvas(source[i], 960);
      if (!cand) continue;
      frames.push(cand);
      const sig = coreReceiverSignature(cand.parsed);
      // Normalized Early Exit: หยุดทันทีเมื่อ 2 เฟรมตรงกันและไม่มีตัวอักษรที่ลังเลมาก
      if (sigs.has(sig) && cand.label.minCharConf >= 0.72) break;
      sigs.add(sig);
    }

    // Fallback สำหรับโหมดกดถ่ายเอง: ถ้ารอบ 960px ไม่พบจ่าหน้า ให้ลองอ่านละเอียด 1184px และตรวจแนวตั้งบนเฟรมที่คมที่สุด
    if (frames.length === 0 && source.length > 0) {
      onProgress?.('กำลังอ่านละเอียดเพิ่มเติม...', 0.72);
      const bestCanvas = source[0];
      const hiRes = await runOnCanvas(bestCanvas, 1184);
      if (hiRes) {
        frames.push(hiRes);
      } else {
        let tryQuarters: number[] = [];
        if (engine.probeOrientation) {
          try {
            const probe = await engine.probeOrientation(bestCanvas, 640);
            if (probe.count >= 3 && probe.verticalRatio >= 0.55) {
              tryQuarters = [1, 3];
            }
          } catch {
            // ignore
          }
        }
        for (const q of tryQuarters) {
          onProgress?.('กำลังลองหมุนภาพอัตโนมัติ...', 0.82);
          const rotated = engine.turn(bestCanvas, q);
          try {
            const rCand = await runOnCanvas(rotated, 960);
            if (rCand) {
              frames.push(rCand);
              break;
            }
          } finally {
            releaseCanvas(rotated);
          }
        }
      }
    }
  } else if (typeof source === 'function') {
    // Live video callback (Auto-Scan ใช้ singleFrame เพื่อความรวดเร็วและอัปเกรดผ่าน onImprove ในรอบถัดไป)
    const maxFrames = options.singleFrame ? 1 : 3;
    const sigs = new Set<string>();
    for (let i = 0; i < maxFrames; i++) {
      onProgress?.(
        maxFrames === 1 ? 'กำลังอ่านซอง...' : `กำลังอ่านซอง ภาพที่ ${i + 1}/${maxFrames}...`,
        0.3 + i * 0.2,
      );
      const frameCanvas = source();
      let cand: ParsedFrameCandidate | null = null;
      try {
        cand = await runOnCanvas(frameCanvas, 960);
      } finally {
        releaseCanvas(frameCanvas);
      }
      if (!cand) continue;
      frames.push(cand);
      const sig = coreReceiverSignature(cand.parsed);
      if (sigs.has(sig) && cand.label.minCharConf >= 0.72) break;
      sigs.add(sig);
    }
  } else {
    // Static photo: Orientation Probe จาก det ก่อนเลือกมุมหมุน + Conditional 960 -> 1184
    let quarters = [0, 1, 3, 2];
    if (engine.probeOrientation) {
      try {
        const probe = await engine.probeOrientation(source, 640);
        if (probe.count >= 4 && probe.verticalRatio >= 0.6) {
          quarters = [1, 3, 0, 2];
        }
      } catch {
        // fallback to default order
      }
    }

    for (const quarter of quarters) {
      onProgress?.(quarter ? 'กำลังลองหมุนภาพ...' : 'กำลังอ่านซอง...', 0.35 + quarter * 0.1);
      const img = quarter ? engine.turn(source, quarter) : source;
      try {
        const c960 = await runOnCanvas(img, 960);
        if (c960) {
          frames.push(c960);
          // Conditional 1184px: ถ้ารอบ 960px ได้พื้นที่+เบอร์ครบและ minCharConf >= 0.80 ข้ามรอบ 1184px ทันที
          if (!isHighQualitySinglePass(c960.parsed, c960.label.minCharConf)) {
            onProgress?.('กำลังอ่านละเอียดเพิ่มเติม...', 0.75);
            const c1184 = await runOnCanvas(img, 1184);
            if (c1184) frames.push(c1184);
          }
          break;
        }
      } finally {
        if (quarter) releaseCanvas(img);
      }
    }
  }

  if (frames.length === 0) return null;
  const fused = fuseReceiverFrames(frames);
  const p = fused.parsed;
  const valid = Boolean(
    p.receiver_name ||
      p.receiver_telephone ||
      p.receiver_address ||
      p.receiver_postalcode ||
      (p.addressCandidates && p.addressCandidates.length > 0),
  );
  return { parsed: p, valid, confidence: fused.confidence };
}

/**
 * อ่านและฟิวชันผู้ส่งระดับฟิลด์โดยตรง
 */
export async function readAndFuseSender(
  source: HTMLCanvasElement | HTMLCanvasElement[] | (() => HTMLCanvasElement),
  onProgress?: Progress,
): Promise<{ parsed: ParsedSenderFields; hasData: boolean } | null> {
  const label = await readLabel(source, 'sender', onProgress);
  if (!label) return null;
  const roleText = sliceByRole(label.text, 'sender');
  const parsed = parseSenderBlock(roleText, label.weak, label.hints);
  label.bannerText = '';
  label.hints = undefined;
  const hasData = Boolean(
    parsed.sender_name ||
      parsed.sender_telephone ||
      parsed.sender_address ||
      parsed.sender_postalcode ||
      parsed.addressCandidates.length > 0,
  );
  return { parsed, hasData };
}

/** หลายผลอ่านของซองเดียวกัน เลือกผลที่ใกล้เคียงผลอื่นมากที่สุด (ใช้สำหรับ sender / backwards compat) */
function consensus(all: LabelText[]): LabelText {
  const rank = (x: LabelText) =>
    all.reduce((n, y) => n + alike(x.text, y.text), 0) / all.length + x.confidence / 100;
  return [...all].sort((a, b) => rank(b) - rank(a))[0];
}

/**
 * อ่าน 1 ซอง (Backwards-compatible API ที่รองรับ Burst Canvases, Live Callback, และภาพนิ่ง)
 */
export async function readLabel(
  source: HTMLCanvasElement | HTMLCanvasElement[] | (() => HTMLCanvasElement),
  who: Who = 'receiver',
  onProgress?: Progress,
): Promise<LabelText | null> {
  const engine = await loadScript();
  const found: LabelText[] = [];

  if (Array.isArray(source)) {
    for (let i = 0; i < source.length; i++) {
      onProgress?.(`กำลังอ่านซอง ภาพที่ ${i + 1}/${source.length}...`, 0.3 + i * 0.2);
      const r = toResult(await engine.lines(source[i], 960, null, { twoPass: true }), who);
      if (!r) continue;
      if (found.some((x) => normKey(x.text) === normKey(r.text)) && r.minCharConf >= 0.72) return r;
      found.push(r);
    }
  } else if (typeof source === 'function') {
    for (let i = 0; i < 3; i++) {
      onProgress?.(`กำลังอ่านซอง ภาพที่ ${i + 1}/3...`, 0.3 + i * 0.2);
      const frame = source();
      let r: LabelText | null = null;
      try {
        r = toResult(await engine.lines(frame, 960, null, { twoPass: true }), who);
      } finally {
        releaseCanvas(frame);
      }
      if (!r) continue;
      if (found.some((x) => normKey(x.text) === normKey(r.text)) && r.minCharConf >= 0.72) return r;
      found.push(r);
    }
  } else {
    let quarters = [0, 1, 3, 2];
    if (engine.probeOrientation) {
      try {
        const probe = await engine.probeOrientation(source, 640);
        if (probe.count >= 4 && probe.verticalRatio >= 0.6) {
          quarters = [1, 3, 0, 2];
        }
      } catch {
        // fallback
      }
    }

    for (const quarter of quarters) {
      onProgress?.(quarter ? 'กำลังลองหมุนภาพ...' : 'กำลังอ่านซอง...', 0.4 + quarter * 0.1);
      const img = quarter ? engine.turn(source, quarter) : source;
      try {
        const r960 = toResult(await engine.lines(img, 960, null, { twoPass: true }), who);
        if (r960) {
          found.push(r960);
          if (r960.minCharConf < 0.8 || r960.confidence < 88) {
            const r1184 = toResult(await engine.lines(img, 1184, null, { twoPass: true }), who);
            if (r1184) found.push(r1184);
          }
          break;
        }
      } finally {
        if (quarter) releaseCanvas(img);
      }
    }
  }

  return found.length ? consensus(found) : null;
}
