/**
 * ตัวอ่าน OCR ในเครื่อง (PaddleOCR ภาษาไทย) ใช้แทนการเรียก PaddleOcrService.recognize เดิม
 * - ตัดบรรทัดตามมุมเอียงจริงของซอง จึงไม่กินบรรทัดบน/ล่างเมื่อซองเอียง
 * - เลือกเฉพาะบล็อกจ่าหน้า ตัดโฆษณา รหัสงานพิมพ์ และข้อความนอกจ่าหน้า
 * - ภาพไม่ออกจากเครื่อง ไม่ใช้คีย์ ไม่มีโควตา
 * ไฟล์ที่ต้องมี: public/ocr/label-ocr.js ocr-engine.js ocr-det.js ocr-rec.js
 */
export type Who = 'receiver' | 'sender';
export type Progress = (message: string, ratio: number) => void;
export interface LabelText {
  /** ข้อความของผู้รับหรือผู้ส่งเท่านั้น พร้อมส่งเข้าฟังก์ชันแยกช่องเดิม */
  text: string;
  /** ข้อความทั้งภาพ ใช้หา COD และเลขพัสดุ */
  bannerText: string;
  /** 0-100 */
  confidence: number;
  /** บรรทัดที่อ่านไม่ค่อยชัด ควรขึ้นสีเตือนให้คนตรวจ */
  weak: string[];
}

interface Line { text: string; conf: number; cx: number; cy: number; w: number; h: number; a: number }
interface Scan { lines: Line[]; w: number; h: number }
interface Block { text: string; conf: number; weak: string[]; score: number }
interface Engine { ready(): Promise<void>; lines(src: CanvasImageSource, side?: number): Promise<Scan>; turn(src: HTMLCanvasElement, quarter: number): HTMLCanvasElement }
interface LayoutApi { pick(scan: Scan): { receiver: Block; sender: Block | null } | null; blocks(scan: Scan): Block[]; fix(s: string): string }
type OcrWindow = Window & { LabelOcr?: Engine; Layout?: LayoutApi };

const w = window as unknown as OcrWindow;
let loading: Promise<Engine> | null = null;

function loadScript(): Promise<Engine> {
  return (loading ??= new Promise<Engine>((ok, no) => {
    if (w.LabelOcr) return ok(w.LabelOcr);
    const s = document.createElement('script');
    s.charset = 'utf-8';
    s.src = `${import.meta.env.BASE_URL}ocr/label-ocr.js`;
    s.onload = () => (w.LabelOcr ? ok(w.LabelOcr) : no(new Error('โหลดตัวอ่าน OCR ไม่สำเร็จ')));
    s.onerror = () => { s.remove(); no(new Error('โหลดตัวอ่าน OCR ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่')); };
    document.head.append(s);
  }).catch((e: unknown) => { loading = null; throw e; }));
}

/** เรียกตอนเปิดกล้อง เพื่อเตรียมโมเดลไว้ก่อน (ครั้งแรกโหลดประมาณ 30 MB ก่อนบีบอัด) */
export async function warmUpOcr(onProgress?: Progress): Promise<void> {
  onProgress?.('กำลังโหลดตัวอ่าน OCR ภาษาไทย (ครั้งแรก)...', 0.2);
  await (await loadScript()).ready();
  onProgress?.('พร้อมใช้งาน OCR ภาษาไทย', 1);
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

function toResult(scan: Scan, who: Who): LabelText | null {
  const layout = w.Layout!;
  const all = [...scan.lines].sort((a, b) => a.cy - b.cy).map((l) => layout.fix(l.text)).join('\n');
  const both = layout.pick(scan);
  if (!both) return null;
  let block: Block = both.receiver;
  if (who === 'sender') {
    const marked = layout.blocks(scan).find((b) => SENDER.test(b.text));
    block = marked ?? both.sender ?? both.receiver;
  } else if (!RECEIVER.test(block.text)) {
    block = layout.blocks(scan).find((b) => RECEIVER.test(b.text)) ?? block;
  }
  let text = sliceByRole(block.text, who);
  // เบอร์โทรที่พิมพ์แยกห่างจากที่อยู่ เติมให้เฉพาะเมื่อทั้งภาพมีเบอร์เดียว จะได้ไม่หยิบเบอร์อีกฝ่าย
  const phones = [...new Set(all.match(PHONE) ?? [])];
  if (!text.match(PHONE) && phones.length === 1 && !block.text.includes(phones[0]) && !both.sender?.text.includes(phones[0])) text += `\nโทร ${phones[0]}`;
  return { text, bannerText: all, confidence: Math.round(block.conf * 100), weak: block.weak.filter((l) => text.includes(l)) };
}

/** ความเหมือนของข้อความ 0-1 */
function alike(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  if (!m) return 1;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = q;
  }
  return 1 - p[b.length] / m;
}

/** หลายผลอ่านของซองเดียวกัน เลือกผลที่ใกล้เคียงผลอื่นมากที่สุด */
function consensus(all: LabelText[]): LabelText {
  const rank = (x: LabelText) => all.reduce((n, y) => n + alike(x.text, y.text), 0) / all.length + x.confidence / 100;
  return [...all].sort((a, b) => rank(b) - rank(a))[0];
}

/**
 * อ่าน 1 ซอง
 * @param source รูปนิ่ง 1 ภาพ หรือฟังก์ชันที่จับภาพใหม่จากกล้องทุกครั้งที่เรียก (จะอ่าน 3 ภาพแล้วเลือกผลที่ดีที่สุด)
 * @returns null เมื่อไม่พบจ่าหน้าในภาพ
 */
export async function readLabel(source: HTMLCanvasElement | (() => HTMLCanvasElement), who: Who = 'receiver', onProgress?: Progress): Promise<LabelText | null> {
  const engine = await loadScript();
  const found: LabelText[] = [];
  if (typeof source === 'function') {
    for (let i = 0; i < 3; i++) {
      onProgress?.(`กำลังอ่านซอง ภาพที่ ${i + 1}/3...`, 0.3 + i * 0.2);
      const r = toResult(await engine.lines(source(), 960), who);
      if (!r) continue;
      if (found.some((x) => x.text === r.text)) return r; // อ่านได้ตรงกัน 2 ครั้ง ไม่ต้องอ่านต่อ
      found.push(r);
    }
  } else {
    for (const quarter of [0, 1, 3, 2]) { // ถ้าไม่พบจ่าหน้า ลองหมุนภาพ
      onProgress?.(quarter ? 'กำลังลองหมุนภาพ...' : 'กำลังอ่านซอง...', 0.4 + quarter * 0.1);
      const img = quarter ? engine.turn(source, quarter) : source;
      for (const side of [960, 1184]) {
        const r = toResult(await engine.lines(img, side), who);
        if (r) found.push(r); else if (quarter) break;
      }
      if (found.length) break;
    }
  }
  return found.length ? consensus(found) : null;
}
