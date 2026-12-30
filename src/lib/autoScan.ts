/**
 * สแกนต่อเนื่องโดยไม่ต้องกดถ่าย:
 * - รองรับปรับรอบการอ่านต่อเนื่อง (`seconds`) และเวลาหน่วงหลังเก็บแต่ละชิ้น (`itemDelaySeconds`)
 * - รองรับ Pre-OCR Frame Gate (`checkFrame`) เพื่อข้ามเฟรมเบลอ/มือสั่น/ซองเดิมไม่ขยับ (แบบไม่ค้าง)
 * - เก็บซองใหม่ที่อ่านได้ครบพอ และอัปเกรดซองเดิมอัตโนมัติหากรอบถัดไปชัดขึ้น
 */
import type { FrameGateReason } from './ocr/frameQuality';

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

export type AutoStatus =
  | 'preparing'
  | 'reading'
  | 'waiting'
  | 'cooldown'
  | 'empty'
  | 'unclear'
  | 'added'
  | 'improved'
  | 'duplicate'
  | 'skipped_gate'
  | 'error';

export interface AutoFrameCheck {
  ok: boolean;
  reason: FrameGateReason;
  hint: string;
}

export interface AutoScanOptions<
  P extends ReceiverFields,
  T extends ReceiverFields & { id: string; reviewed?: boolean },
> {
  /** ตรวจคุณภาพเฟรมก่อนยิง OCR (<15ms) หากคืน ok=false จะข้าม OCR */
  checkFrame?: () => AutoFrameCheck;
  /** เรียกเมื่อเก็บซองเดิมซ้ำหรือพักตรวจซองเดิม เพื่อบันทึก thumbnail ขาวดำไว้เทียบ Scene-Change */
  onSceneAccepted?: () => void;
  /** เรียกเมื่อจบเวลาหน่วงเปลี่ยนซองหรือเริ่มต่อจาก pause เพื่อล้าง scene เก่าและพร้อมอ่านซองใหม่ทันที */
  onResetScene?: () => void;
  /** เรียกเมื่ออ่านไม่ชัดติดกันหลายรอบ เพื่อให้กล้องโฟกัสใหม่อัตโนมัติ */
  onNeedRefocus?: () => void;
  /** อ่าน 1 ครั้ง คืน null เมื่อไม่พบจ่าหน้า */
  read: () => Promise<P | null>;
  /** รายการล่าสุดทั้งหมด (ต้องเป็นค่าปัจจุบันเสมอ ใน React ให้อ่านจาก ref) */
  getItems: () => T[];
  /** เพิ่มซองใหม่ ต้องคืน id ของรายการที่เพิ่ม */
  onAdd: (parsed: P) => string;
  /** ซองเดิมที่เพิ่งเพิ่ม แต่รอบนี้อ่านได้ครบกว่า ให้เติมค่านี้ลงรายการ id เดิม */
  onImprove: (id: string, better: P) => void;
  /** แสดงสถานะ */
  onStatus: (
    status: AutoStatus,
    info: {
      parsed?: P;
      item?: T;
      misses: number;
      gateReason?: FrameGateReason;
      gateHint?: string;
      cooldownRemainingMs?: number;
      cooldownTotalMs?: number;
    },
  ) => void;
  /** รอบการอ่านต่อเนื่อง (วินาที) */
  seconds: number;
  /** เวลาหน่วงพักเปลี่ยนซองหลังจากเก็บแต่ละชิ้นสำเร็จ (วินาที) */
  itemDelaySeconds: number;
  /** เวลาหน่วงเตรียมตัวก่อนเริ่มอ่านซองแรกหลังกดเริ่มสแกนต่อเนื่อง (วินาที, ค่าเริ่มต้น 5 วิ) */
  startDelaySeconds?: number;
}

const KEYS = [
  'receiver_name',
  'receiver_telephone',
  'receiver_address',
  'receiver_subdistrict',
  'receiver_district_state',
  'receiver_province_city',
  'receiver_postalcode',
  'tracking_number',
] as const;

const TITLE = /^(?:เรียน|คุณ|นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.|mrs?\.?|ms\.?)\s*/i;
const flat = (s: string) =>
  s.replace(TITLE, '').replace(/[\s.,/-]/g, '').replace(/[ัิ-ฺ็-๎]/g, '').toLowerCase();

function alike(x: string, y: string): number {
  const a = flat(x), b = flat(y), m = Math.max(a.length, b.length);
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

/** เลขพัสดุที่หลักตรวจสอบถูกต้อง จึงเชื่อได้ว่า OCR ไม่ได้อ่านเพี้ยน */
function validTracking(s: string): boolean {
  const m = /^[A-Z]{2}(\d{8})(\d)[A-Z]{2}$/.exec(s);
  if (!m) return false;
  const w = [8, 6, 4, 2, 3, 5, 9, 7];
  const n = 11 - ([...m[1]].reduce((sum, d, i) => sum + Number(d) * w[i], 0) % 11);
  return Number(m[2]) === (n === 10 ? 0 : n === 11 ? 5 : n);
}

const houseNo = (s: string) => s.trim().match(/^(\d+(?:\/\d+)?)/)?.[1] || '';

/** เป็นซองเดียวกันไหม near = เทียบกับซองที่เพิ่งเก็บ ซึ่งน่าจะยังค้างอยู่หน้ากล้อง จึงผ่อนเกณฑ์กว่า */
export function sameEnvelope(a: ReceiverFields, b: ReceiverFields, near = false): boolean {
  if (validTracking(a.tracking_number) && validTracking(b.tracking_number)) {
    return a.tracking_number === b.tracking_number;
  }
  const telA = /^0\d{8,9}$/.test(a.receiver_telephone) ? a.receiver_telephone : '';
  const telB = /^0\d{8,9}$/.test(b.receiver_telephone) ? b.receiver_telephone : '';
  if (telA && telB && telA !== telB) {
    return false;
  }
  if (a.receiver_postalcode && b.receiver_postalcode && a.receiver_postalcode !== b.receiver_postalcode) {
    return false;
  }
  const min = near ? 0.68 : 0.78;
  const nameA = flat(a.receiver_name), nameB = flat(b.receiver_name);
  const addrA = flat(a.receiver_address), addrB = flat(b.receiver_address);
  const hA = houseNo(a.receiver_address), hB = houseNo(b.receiver_address);
  if (hA && hB && hA !== hB) {
    // บ้านเลขที่ต่างกัน (เช่น 12 กับ 15 ในรหัสไปรษณีย์เดียวกัน) ห้ามเหมาว่าเป็นซองเดิม ยกเว้นชื่อผู้รับเหมือนกันเกือบ 100%
    if (!nameA || !nameB || alike(a.receiver_name, b.receiver_name) < 0.88) {
      return false;
    }
  }
  if (nameA && nameB && addrA && addrB) {
    return alike(a.receiver_name, b.receiver_name) >= min && alike(a.receiver_address, b.receiver_address) >= min;
  }
  if (telA && telB && telA === telB) {
    return true;
  }
  if (nameA && nameB) return alike(a.receiver_name, b.receiver_name) >= min;
  if (addrA && addrB) return alike(a.receiver_address, b.receiver_address) >= min;
  return false;
}

/**
 * อ่านได้ครบพอจะเก็บอัตโนมัติไหม:
 * ต้องมีรหัสไปรษณีย์ + (จังหวัดหรืออำเภอ) และมีอย่างน้อย 2 ฟิลด์ใน (ชื่อ >= 2 ตัว, ที่อยู่ >= 2 ตัว, เบอร์โทร)
 * หรือมีชื่อ + ที่อยู่ + จังหวัด/รหัสไปรษณีย์ครบ
 */
export function goodEnough(p: ReceiverFields): boolean {
  const hasRegion = Boolean(p.receiver_postalcode && (p.receiver_province_city || p.receiver_district_state));
  const hasZip = p.receiver_postalcode.trim().length >= 4;
  const hasName = flat(p.receiver_name).length >= 2;
  const hasAddr = p.receiver_address.trim().length >= 2;
  const hasPhone = /^0\d{8,9}$/.test(p.receiver_telephone);
  const detailCount = (hasName ? 1 : 0) + (hasAddr ? 1 : 0) + (hasPhone ? 1 : 0);
  if (hasRegion && detailCount >= 2) return true;
  // กรณีไม่มีจังหวัด/อำเภอไทย (เช่น จ่าหน้าอังกฤษต่างประเทศ หรือรหัสไปรษณีย์ยังรอเลือกตำบล) แต่มีชื่อ + ที่อยู่ + เบอร์หรือรหัสไปรษณีย์
  if (hasName && hasAddr && (hasPhone || hasZip)) return true;
  return false;
}

const score = (p: ReceiverFields) =>
  (p.receiver_subdistrict ? 3 : 0) +
  (p.receiver_postalcode ? 2 : 0) +
  (/^0\d{8,9}$/.test(p.receiver_telephone) ? 2 : 0) +
  (flat(p.receiver_name).length >= 2 ? 1 : 0) +
  (p.receiver_address.trim().length >= 2 ? 1 : 0) +
  (validTracking(p.tracking_number) ? 1 : 0);

export function createAutoScanner<
  P extends ReceiverFields,
  T extends ReceiverFields & { id: string; reviewed?: boolean },
>(opt: AutoScanOptions<P, T>) {
  let on = false, paused = false, busy = false, inCooldown = false;
  let seconds = Math.max(0.5, opt.seconds);
  let itemDelaySeconds = Math.max(0, opt.itemDelaySeconds);
  let startDelaySeconds = Math.max(0, opt.startDelaySeconds ?? 5);
  let misses = 0, run = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;
  let cooldownUntil = 0;
  let last: { id: string; seen: P } | null = null;
  let blocked: P | null = null;

  const clearTimers = () => {
    clearTimeout(timer);
    timer = undefined;
    clearInterval(cooldownTimer);
    cooldownTimer = undefined;
    inCooldown = false;
  };

  const untouched = (item: T, seen: P) => item.reviewed === false && KEYS.every((k) => item[k] === seen[k]);

  function startCountdown(kind: 'preparing' | 'cooldown', durationMs: number, mine: number) {
    clearTimers();
    if (durationMs <= 0) {
      opt.onResetScene?.();
      plan(0);
      return;
    }
    inCooldown = true;
    cooldownUntil = Date.now() + durationMs;
    opt.onStatus(kind, { misses, cooldownRemainingMs: durationMs, cooldownTotalMs: durationMs });
    cooldownTimer = setInterval(() => {
      if (!on || paused || mine !== run) {
        clearInterval(cooldownTimer);
        cooldownTimer = undefined;
        inCooldown = false;
        return;
      }
      const rem = cooldownUntil - Date.now();
      if (rem <= 0) {
        clearInterval(cooldownTimer);
        cooldownTimer = undefined;
        inCooldown = false;
        // เมื่อครบเวลาหน่วง (เตรียมตัว หรือ เปลี่ยนซอง) ให้รีเซ็ต Scene Gate ทันทีเพื่อให้พร้อมอ่านซองใหม่ไม่ค้าง 'unchanged'
        opt.onResetScene?.();
        plan(0);
      } else {
        opt.onStatus(kind, { misses, cooldownRemainingMs: rem, cooldownTotalMs: durationMs });
      }
    }, 100);
  }

  function startCooldown(durationMs: number, mine: number) {
    startCountdown('cooldown', durationMs, mine);
  }

  const add = (parsed: P, mine: number) => {
    last = { id: opt.onAdd(parsed), seen: parsed };
    blocked = null;
    opt.onStatus('added', { parsed, misses });
    if (on && !paused && itemDelaySeconds > 0) {
      // แสดงสถานะ 'added' ชัดเจนไม่เกิน 700ms แล้วนับถอยหลังเวลาหน่วงที่เหลือ (รวมเวลาหน่วงตรงตามที่ผู้ใช้ตั้งไว้)
      const totalDelayMs = Math.round(itemDelaySeconds * 1000);
      const bannerMs = Math.min(700, totalDelayMs);
      const remainingMs = Math.max(0, totalDelayMs - bannerMs);
      inCooldown = true;
      timer = setTimeout(() => {
        if (on && !paused && mine === run) {
          if (remainingMs > 0) {
            startCooldown(remainingMs, mine);
          } else {
            inCooldown = false;
            opt.onResetScene?.();
            plan(0);
          }
        }
      }, bannerMs);
      return true;
    }
    opt.onSceneAccepted?.();
    return false;
  };

  function decide(parsed: P | null, mine: number): boolean {
    if (!parsed) {
      misses++;
      if (misses === 2 || misses === 5) opt.onNeedRefocus?.();
      opt.onStatus('empty', { misses });
      return false;
    }
    if (!goodEnough(parsed)) {
      misses++;
      if (misses === 2 || misses === 5) opt.onNeedRefocus?.();
      opt.onStatus('unclear', { parsed, misses });
      return false;
    }
    misses = 0;
    const items = opt.getItems();
    const recent = last && items.find((i) => i.id === last!.id);
    if (recent && last && (sameEnvelope(last.seen, parsed, true) || sameEnvelope(recent, parsed, true))) {
      if (score(parsed) > score(last.seen) && untouched(recent, last.seen)) {
        const better = { ...parsed };
        for (const k of KEYS) if (!better[k]) better[k] = last.seen[k];
        last = { id: recent.id, seen: better };
        opt.onImprove(recent.id, better);
        opt.onSceneAccepted?.();
        opt.onStatus('improved', { parsed: better, item: recent, misses });
        if (on && !paused && itemDelaySeconds > 0) {
          startCooldown(Math.round(itemDelaySeconds * 1000), mine);
          return true;
        }
        return false;
      }
      blocked = parsed;
      opt.onSceneAccepted?.();
      opt.onStatus('duplicate', { parsed, item: recent, misses });
      return false;
    }
    const old = items.find((i) => sameEnvelope(i, parsed));
    if (old) {
      blocked = parsed;
      opt.onSceneAccepted?.();
      opt.onStatus('duplicate', { parsed, item: old, misses });
      return false;
    }
    return add(parsed, mine);
  }

  function plan(ms: number) {
    clearTimeout(timer);
    if (on && !paused) timer = setTimeout(tick, ms);
  }

  async function tick() {
    if (!on || paused || busy) return;
    if (typeof document !== 'undefined' && document.hidden) return plan(1000);

    if (opt.checkFrame) {
      const gate = opt.checkFrame();
      if (!gate.ok) {
        if (gate.reason === 'unchanged') {
          opt.onStatus('skipped_gate', { misses, gateReason: gate.reason, gateHint: gate.hint });
          return plan(400);
        }
        opt.onStatus('skipped_gate', { misses, gateReason: gate.reason, gateHint: gate.hint });
        return plan(300);
      }
    }

    const mine = run, began = Date.now();
    busy = true;
    opt.onStatus('reading', { misses });
    let cooldownStarted = false;
    try {
      const parsed = await opt.read();
      if (on && !paused && mine === run) {
        cooldownStarted = decide(parsed, mine);
      }
    } catch {
      if (on && mine === run) opt.onStatus('error', { misses });
    } finally {
      busy = false;
      if (!cooldownStarted && on && !paused && mine === run) {
        plan(Math.max(300, Math.round(seconds * 1000) - (Date.now() - began)));
      }
    }
  }

  return {
    start() {
      if (on) return;
      on = true;
      paused = false;
      run++;
      misses = 0;
      if (startDelaySeconds > 0) {
        startCountdown('preparing', Math.round(startDelaySeconds * 1000), run);
      } else {
        plan(0);
      }
    },
    stop() {
      on = false;
      run++;
      clearTimers();
      blocked = null;
    },
    pause() {
      if (!on || paused) return;
      paused = true;
      run++;
      clearTimers();
      opt.onStatus('waiting', { misses });
    },
    resume() {
      if (!on || !paused) return;
      paused = false;
      inCooldown = false;
      opt.onResetScene?.();
      plan(350);
    },
    scanNow() {
      if (!on || paused || busy) return;
      clearTimers();
      opt.onResetScene?.();
      plan(0);
    },
    setSeconds(n: number) {
      seconds = Math.max(0.5, n);
      if (on && !busy && !inCooldown && !cooldownTimer) plan(Math.round(seconds * 1000));
    },
    setItemDelaySeconds(n: number) {
      itemDelaySeconds = Math.max(0, n);
    },
    setStartDelaySeconds(n: number) {
      startDelaySeconds = Math.max(0, n);
    },
    addAnyway() {
      if (blocked) add(blocked, run);
    },
    get running() {
      return on;
    },
    get paused() {
      return paused;
    },
  };
}
