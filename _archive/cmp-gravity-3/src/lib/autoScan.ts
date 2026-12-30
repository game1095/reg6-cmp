/**
 * สแกนต่อเนื่องโดยไม่ต้องกดถ่าย: อ่านทุก N วินาที เก็บเฉพาะซองใหม่ที่อ่านได้ครบพอ และไม่เก็บซองเดิมซ้ำ
 * ไฟล์นี้ไม่ผูกกับ React และไม่เปิดกล้องเอง
 */
export interface ReceiverFields {
  receiver_name: string;
  receiver_telephone: string;
  receiver_address: string;
  receiver_subdistrict: string;
  receiver_district_state: string;
  receiver_province_city: string;
  receiver_postalcode: string;
  tracking_number: string;
}
export type AutoStatus = 'reading' | 'waiting' | 'empty' | 'unclear' | 'added' | 'improved' | 'duplicate' | 'error';

export interface AutoScanOptions<P extends ReceiverFields, T extends ReceiverFields & { id: string; reviewed?: boolean }> {
  /** อ่าน 1 ครั้ง คืน null เมื่อไม่พบจ่าหน้า */
  read: () => Promise<P | null>;
  /** รายการล่าสุดทั้งหมด (ต้องเป็นค่าปัจจุบันเสมอ ใน React ให้อ่านจาก ref) */
  getItems: () => T[];
  /** เพิ่มซองใหม่ ต้องคืน id ของรายการที่เพิ่ม */
  onAdd: (parsed: P) => string;
  /** ซองเดิมที่เพิ่งเพิ่ม แต่รอบนี้อ่านได้ครบกว่า ให้เติมค่านี้ลงรายการ id เดิม */
  onImprove: (id: string, better: P) => void;
  /** แสดงสถานะ item มีค่าเมื่อเป็น duplicate */
  onStatus: (status: AutoStatus, info: { parsed?: P; item?: T; misses: number }) => void;
  seconds: number;
}

const KEYS = ['receiver_name', 'receiver_telephone', 'receiver_address', 'receiver_subdistrict', 'receiver_district_state', 'receiver_province_city', 'receiver_postalcode', 'tracking_number'] as const;
const TITLE = /^(?:เรียน|คุณ|นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.|mrs?\.?|ms\.?)\s*/i;
const flat = (s: string) => s.replace(TITLE, '').replace(/[\s.,/-]/g, '').replace(/[ัิ-ฺ็-๎]/g, '').toLowerCase();

function alike(x: string, y: string): number {
  const a = flat(x), b = flat(y), m = Math.max(a.length, b.length);
  if (!m) return 1;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = q;
  }
  return 1 - p[b.length] / m;
}
/** เลขพัสดุที่หลักตรวจสอบถูกต้อง จึงเชื่อได้ว่า OCR ไม่ได้อ่านเพี้ยน */
function validTracking(s: string): boolean {
  const m = /^[A-Z]{2}(\d{8})(\d)[A-Z]{2}$/.exec(s);
  if (!m) return false;
  const w = [8, 6, 4, 2, 3, 5, 9, 7];
  const n = 11 - ([...m[1]].reduce((sum, d, i) => sum + Number(d) * w[i], 0) % 11);
  return Number(m[2]) === (n === 10 ? 0 : n === 11 ? 5 : n);
}

/** เป็นซองเดียวกันไหม near = เทียบกับซองที่เพิ่งเก็บ ซึ่งน่าจะยังค้างอยู่หน้ากล้อง จึงผ่อนเกณฑ์กว่า */
export function sameEnvelope(a: ReceiverFields, b: ReceiverFields, near = false): boolean {
  if (validTracking(a.tracking_number) && validTracking(b.tracking_number)) return a.tracking_number === b.tracking_number;
  if (a.receiver_postalcode && b.receiver_postalcode && a.receiver_postalcode !== b.receiver_postalcode) return false;
  const min = near ? 0.5 : 0.75;
  return alike(a.receiver_name, b.receiver_name) >= min && alike(a.receiver_address, b.receiver_address) >= min;
}
/** อ่านได้ครบพอจะเก็บเองไหม (ตำบลหรือเบอร์ยังขาดได้ ให้ผู้ใช้เติมตอนตรวจ) */
export function goodEnough(p: ReceiverFields): boolean {
  return flat(p.receiver_name).length >= 3 && p.receiver_address.trim().length >= 2 && !!p.receiver_province_city && !!p.receiver_postalcode;
}
const score = (p: ReceiverFields) => (p.receiver_subdistrict ? 3 : 0) + (/^0\d{8,9}$/.test(p.receiver_telephone) ? 2 : 0) + (validTracking(p.tracking_number) ? 1 : 0);

export function createAutoScanner<P extends ReceiverFields, T extends ReceiverFields & { id: string; reviewed?: boolean }>(opt: AutoScanOptions<P, T>) {
  let on = false, paused = false, busy = false, seconds = opt.seconds, misses = 0, run = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: { id: string; seen: P } | null = null;
  let blocked: P | null = null;

  const untouched = (item: T, seen: P) => item.reviewed === false && KEYS.every((k) => item[k] === seen[k]);
  const add = (parsed: P) => { last = { id: opt.onAdd(parsed), seen: parsed }; blocked = null; opt.onStatus('added', { parsed, misses }); };

  function decide(parsed: P | null) {
    if (!parsed) { misses = 0; return opt.onStatus('empty', { misses }); }
    if (!goodEnough(parsed)) { misses++; return opt.onStatus('unclear', { parsed, misses }); }
    misses = 0;
    const items = opt.getItems();
    const recent = last && items.find((i) => i.id === last!.id);
    // เทียบทั้งกับค่าที่อ่านไว้และค่าที่ผู้ใช้แก้แล้ว
    if (recent && last && (sameEnvelope(last.seen, parsed, true) || sameEnvelope(recent, parsed, true))) {
      if (score(parsed) > score(last.seen) && untouched(recent, last.seen)) {
        const better = { ...parsed };
        for (const k of KEYS) if (!better[k]) better[k] = last.seen[k];
        last = { id: recent.id, seen: better };
        opt.onImprove(recent.id, better);
        return opt.onStatus('improved', { parsed: better, item: recent, misses });
      }
      blocked = parsed;
      return opt.onStatus('duplicate', { parsed, item: recent, misses });
    }
    const old = items.find((i) => sameEnvelope(i, parsed));
    if (old) { blocked = parsed; return opt.onStatus('duplicate', { parsed, item: old, misses }); }
    add(parsed);
  }

  function plan(ms: number) {
    clearTimeout(timer);
    if (on && !paused) timer = setTimeout(tick, ms);
  }
  async function tick() {
    if (!on || paused || busy) return;
    if (typeof document !== 'undefined' && document.hidden) return plan(1000);
    const mine = run, began = Date.now();
    busy = true;
    opt.onStatus('reading', { misses });
    try {
      const parsed = await opt.read();
      if (on && !paused && mine === run) decide(parsed); // หยุดหรือเปิดหน้าต่างตรวจระหว่างอ่าน ให้ทิ้งผลนี้
    } catch {
      if (on && mine === run) opt.onStatus('error', { misses });
    } finally {
      busy = false;
      plan(Math.max(300, seconds * 1000 - (Date.now() - began)));
    }
  }
  return {
    start() { if (on) return; on = true; paused = false; run++; misses = 0; plan(0); },
    stop() { on = false; run++; clearTimeout(timer); blocked = null; },
    /** เรียกเมื่อเปิดหน้าต่างตรวจ/แก้ไข หรือตัวสแกนบาร์โค้ด */
    pause() { if (!on || paused) return; paused = true; run++; clearTimeout(timer); opt.onStatus('waiting', { misses }); },
    /** เรียกเมื่อปิดหน้าต่าง รอครบรอบก่อนอ่าน เพื่อให้มีเวลาเปลี่ยนซอง */
    resume() { if (!on || !paused) return; paused = false; plan(seconds * 1000); },
    setSeconds(n: number) { seconds = n; if (on && !busy) plan(n * 1000); },
    /** ปุ่ม "เพิ่มอีกชิ้น" เมื่อส่งหลายชิ้นถึงคนเดียวกัน */
    addAnyway() { if (blocked) add(blocked); },
    get running() { return on; },
  };
}
