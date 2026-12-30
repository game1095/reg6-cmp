import * as XLSX from 'xlsx';
import { CMP_META, getCodAddonForService } from './masterData';
import type { ShipmentItem } from '../types/cmp';

const TEXT_COLUMNS = new Set([
  'tracking_number',
  'service_no',
  'additional_service_no',
  'reference_no',
  'hide_sender',
  'sender_name',
  'sender_telephone',
  'sender_address',
  'sender_subdistrict',
  'sender_district_state',
  'sender_province_city',
  'sender_postalcode',
  'hide_receiver',
  'receiver_name',
  'receiver_telephone',
  'receiver_address',
  'receiver_subdistrict',
  'receiver_district_state',
  'receiver_province_city',
  'receiver_postalcode',
  'cod_phone_number',
  'cod_item_name',
  'cod_item_size',
  'cod_item_color',
  'characteristics',
  'box_id',
]);

function cleanNumericStr(val: string): number | '' {
  const cleaned = String(val || '').replace(/,/g, '').trim();
  if (!cleaned) return '';
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : '';
}

function buildRowObject(item: ShipmentItem): Record<string, string | number> {
  const addonSet = new Set(item.additional_service_nos.filter(Boolean));
  const codAddon = getCodAddonForService(item.service_no);
  if (item.isCod) {
    if (codAddon) addonSet.add(codAddon.id);
  } else if (codAddon) {
    addonSet.delete(codAddon.id);
  }

  const isCustomBox = item.box_id.trim() === '436';

  return {
    tracking_number: item.tracking_number.trim().toUpperCase(),
    service_no: item.service_no.trim(),
    additional_service_no: Array.from(addonSet).join(','),
    reference_no: item.reference_no.trim(),
    hide_sender: item.hide_sender || 'N',
    sender_name: item.sender_name.trim(),
    sender_telephone: item.sender_telephone.replace(/\D/g, ''),
    sender_address: item.sender_address.trim(),
    sender_subdistrict: item.sender_subdistrict.trim(),
    sender_district_state: item.sender_district_state.trim(),
    sender_province_city: item.sender_province_city.trim(),
    sender_postalcode: item.sender_postalcode.trim(),
    hide_receiver: item.hide_receiver || 'N',
    receiver_name: item.receiver_name.trim(),
    receiver_telephone: item.receiver_telephone.replace(/\D/g, ''),
    receiver_address: item.receiver_address.trim(),
    receiver_subdistrict: item.receiver_subdistrict.trim(),
    receiver_district_state: item.receiver_district_state.trim(),
    receiver_province_city: item.receiver_province_city.trim(),
    receiver_postalcode: item.receiver_postalcode.trim(),
    cod_amount: item.isCod ? cleanNumericStr(item.cod_amount) : '',
    cod_phone_number: item.isCod ? item.cod_phone_number.replace(/\D/g, '') : '',
    cod_item_name: item.isCod ? item.cod_item_name.trim() : '',
    cod_item_size: item.isCod ? item.cod_item_size.trim() : '',
    cod_item_value: item.isCod ? cleanNumericStr(item.cod_item_value) : '',
    cod_item_qty: item.isCod ? cleanNumericStr(item.cod_item_qty) : '',
    cod_item_color: item.isCod ? item.cod_item_color.trim() : '',
    cod_item_volume: item.isCod
      ? cleanNumericStr(item.cod_item_volume.replace(/[^\d.]/g, ''))
      : '',
    characteristics: item.characteristics.trim(),
    insurance: cleanNumericStr(item.insurance),
    box_id: item.box_id.trim(),
    box_width: isCustomBox ? cleanNumericStr(item.box_width) : '',
    box_length: isCustomBox ? cleanNumericStr(item.box_length) : '',
    box_height: isCustomBox ? cleanNumericStr(item.box_height) : '',
    total_weight: cleanNumericStr(item.total_weight),
  };
}

/**
 * Generate automatic filename: ชื่อผู้ส่ง_ปี_เดือน_วันที่.xlsx (e.g. ปข.6_2026_12_29.xlsx)
 */
export function buildCmpFileName(items: ShipmentItem[], fallbackSenderName = ''): string {
  const rawSender =
    items.find((i) => i.sender_name.trim())?.sender_name.trim() ||
    fallbackSenderName.trim() ||
    'CMP';

  // Preserve Thai letters, numbers, dots (e.g. ปข.6); remove only OS-illegal filename characters
  const safeSender = rawSender
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'CMP';

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}_${pad(now.getMonth() + 1)}_${pad(now.getDate())}`;

  return `${safeSender}_${datePart}.xlsx`;
}

export function buildCmpWorkbook(
  items: ShipmentItem[],
  fallbackSenderName = '',
): {
  blob: Blob;
  base64: string;
  fileName: string;
} {
  const columns = CMP_META.templateColumns;
  const sheetName = CMP_META.templateSheetName || 'Sheet1';

  const aoa: Array<Array<string | number>> = [columns];
  for (const item of items) {
    const rowObj = buildRowObject(item);
    aoa.push(columns.map((col) => rowObj[col] ?? ''));
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  for (let r = 1; r <= items.length; r++) {
    for (let c = 0; c < columns.length; c++) {
      const colName = columns[c];
      if (!TEXT_COLUMNS.has(colName)) continue;
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && cell.v !== '') {
        cell.t = 's';
        cell.v = String(cell.v);
        cell.z = '@';
      }
    }
  }

  ws['!cols'] = columns.map((col) => {
    if (col.includes('address')) return { wch: 28 };
    if (col.includes('name')) return { wch: 22 };
    if (col.includes('subdistrict') || col.includes('district') || col.includes('province')) {
      return { wch: 18 };
    }
    if (col.includes('telephone') || col.includes('phone') || col.includes('tracking')) {
      return { wch: 16 };
    }
    return { wch: 14 };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const uint8 = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([uint8], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const bytes = new Uint8Array(uint8);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);

  const fileName = buildCmpFileName(items, fallbackSenderName);
  return { blob, base64, fileName };
}

export function downloadCmpExcel(items: ShipmentItem[], fallbackSenderName = ''): string {
  const { blob, fileName } = buildCmpWorkbook(items, fallbackSenderName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}
