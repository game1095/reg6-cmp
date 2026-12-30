/** สถานะการตรวจของแต่ละซอง: ล้างคำเตือนเมื่อแก้แล้ว และเรียงซองที่ต้องเปิดให้ตรวจ */
export interface Reviewable {
  id: string;
  warnings?: string[];
  weakLines?: string[];
  /** true เมื่อผู้ใช้กดยืนยันแล้วว่าซองนี้ถูกต้อง */
  reviewed?: boolean;
}

const isPhone = (w: string) => w.startsWith('เบอร์โทร');
const changed = (a: object, b: object, keys: string[]) =>
  keys.some((k) => (a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k]);

/**
 * เรียกทุกครั้งที่รายการถูกแก้ไข ก่อนบันทึกลง state
 * แก้หรือเลือกที่อยู่ใหม่ -> คำเตือนเรื่องที่อยู่หาย, แก้เบอร์ -> คำเตือนเรื่องเบอร์หาย
 */
export function settleWarnings<T extends { warnings?: string[] }>(prev: T, next: T, who: 'receiver' | 'sender' = 'receiver'): T {
  let warnings = next.warnings ?? [];
  const region = ['subdistrict', 'district_state', 'province_city', 'postalcode'].map((k) => `${who}_${k}`);
  if (changed(prev, next, region)) warnings = warnings.filter(isPhone);
  if (changed(prev, next, [`${who}_telephone`])) warnings = warnings.filter((w) => !isPhone(w));
  return { ...next, warnings };
}

/** ผู้ใช้กด "ถูกต้อง" -> ล้างคำเตือนทั้งหมดของซองนี้ */
export function confirmReviewed<T extends Reviewable>(item: T): T {
  return { ...item, warnings: [], weakLines: [], reviewed: true };
}

/** ซองถัดไปที่ต้องเปิดให้ตรวจ (ตามลำดับที่สแกน) ข้ามซองที่กด "ไว้แก้ทีหลัง" */
export function nextToReview<T extends Reviewable>(items: T[], skipped: ReadonlySet<string>): T | null {
  return items.find((i) => i.reviewed === false && !skipped.has(i.id)) ?? null;
}
