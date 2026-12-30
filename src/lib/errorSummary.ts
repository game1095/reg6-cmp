import type { ValidationIssue } from '../types/cmp';

const SHORT_FIELD_LABELS: Record<string, string> = {
  receiver_name: 'ขาดชื่อผู้รับ',
  receiver_telephone: 'เบอร์โทรผู้รับไม่ถูกต้อง',
  receiver_address: 'ขาดที่อยู่ผู้รับ',
  receiver_subdistrict: 'ยังไม่ระบุตำบลผู้รับ',
  tracking_number: 'เลขพัสดุไม่ถูกต้อง',
  service_no: 'ยังไม่เลือกบริการ',
  box_id: 'ยังไม่เลือกบรรจุภัณฑ์',
  box_width: 'ขนาดกล่องยังไม่ครบ',
  total_weight: 'ยังไม่ระบุน้ำหนัก',
};

/**
 * Produces concise, non-verbose One UI error labels from ValidationIssue[].
 * Full detailed explanations remain in ItemEditorModal during review.
 */
export function summarizeItemErrors(errors: ValidationIssue[]): string[] {
  const parts: string[] = [];
  const senderErrors = errors.filter((e) => e.field.startsWith('sender_'));
  if (senderErrors.length > 0) {
    parts.push(`ข้อมูลผู้ส่งยังไม่ครบ (${senderErrors.length} ช่อง)`);
  }

  let hasCodError = false;
  for (const err of errors) {
    if (err.field.startsWith('sender_')) continue;
    if (err.field.startsWith('cod_') || err.field === 'additional_service_no') {
      hasCodError = true;
      continue;
    }
    const label = SHORT_FIELD_LABELS[err.field] || err.message;
    if (!parts.includes(label)) {
      parts.push(label);
    }
  }

  if (hasCodError) {
    parts.push('ข้อมูล COD ยังไม่ครบ');
  }

  return parts;
}

