import { getCodAddonForService, isExactMasterAddress } from './masterData';
import { isValidThaiPhone } from './thaiParser';
import type { BatchDefaults, ShipmentItem, ValidationIssue } from '../types/cmp';

export function validateShipmentItem(item: ShipmentItem): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!item.service_no.trim()) {
    issues.push({ field: 'service_no', message: 'ยังไม่ได้เลือกบริการหลัก', severity: 'error' });
  }

  if (item.tracking_number.trim() && !/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(item.tracking_number.trim())) {
    issues.push({
      field: 'tracking_number',
      message: 'เลขพัสดุไม่ถูกต้อง (ต้องเป็น 13 หลัก เช่น EF091087256TH หรือเว้นว่าง)',
      severity: 'error',
    });
  }

  // Sender checks
  if (!item.sender_name.trim()) {
    issues.push({ field: 'sender_name', message: 'ขาดชื่อผู้ส่ง', severity: 'error' });
  }
  if (!isValidThaiPhone(item.sender_telephone)) {
    issues.push({
      field: 'sender_telephone',
      message: 'เบอร์โทรผู้ส่งไม่ถูกต้อง (มือถือ 10 หลัก หรือเบอร์บ้าน 9 หลัก)',
      severity: 'error',
    });
  }
  if (!item.sender_address.trim()) {
    issues.push({ field: 'sender_address', message: 'ขาดที่อยู่ผู้ส่ง', severity: 'error' });
  }
  if (
    !isExactMasterAddress(
      item.sender_subdistrict,
      item.sender_district_state,
      item.sender_province_city,
      item.sender_postalcode,
    )
  ) {
    issues.push({
      field: 'sender_address',
      message: 'ตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์ผู้ส่งยังไม่ตรงกับ Master Address',
      severity: 'error',
    });
  }

  // Receiver checks
  if (!item.receiver_name.trim()) {
    issues.push({ field: 'receiver_name', message: 'ขาดชื่อผู้รับ', severity: 'error' });
  }
  if (!isValidThaiPhone(item.receiver_telephone)) {
    issues.push({
      field: 'receiver_telephone',
      message: 'เบอร์โทรผู้รับไม่ถูกต้อง (ตัวเลขล้วน 9 หรือ 10 หลัก)',
      severity: 'error',
    });
  }
  if (!item.receiver_address.trim()) {
    issues.push({ field: 'receiver_address', message: 'ขาดที่อยู่ผู้รับ', severity: 'error' });
  }
  if (
    !isExactMasterAddress(
      item.receiver_subdistrict,
      item.receiver_district_state,
      item.receiver_province_city,
      item.receiver_postalcode,
    )
  ) {
    issues.push({
      field: 'receiver_subdistrict',
      message: 'ตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์ผู้รับยังไม่ตรงกับ Master Address',
      severity: 'error',
    });
  }

  // Box & Weight checks
  if (!item.box_id.trim()) {
    issues.push({ field: 'box_id', message: 'ยังไม่ได้เลือกขนาดบรรจุภัณฑ์', severity: 'error' });
  }
  if (item.box_id.trim() === '436') {
    const w = Number(item.box_width);
    const l = Number(item.box_length);
    const h = Number(item.box_height);
    if (!(w > 0 && l > 0 && h > 0)) {
      issues.push({
        field: 'box_width',
        message: 'กล่องกำหนดขนาดเองต้องกรอก กว้าง × ยาว × สูง ให้ครบ',
        severity: 'error',
      });
    }
  }

  const weight = Number(String(item.total_weight).replace(/,/g, ''));
  if (!Number.isFinite(weight) || weight <= 0) {
    issues.push({
      field: 'total_weight',
      message: 'ต้องระบุน้ำหนักรวม (กรัม) มากกว่า 0',
      severity: 'error',
    });
  }

  // COD checks
  if (item.isCod) {
    const codAddon = getCodAddonForService(item.service_no);
    if (!codAddon) {
      issues.push({
        field: 'additional_service_no',
        message: 'บริการหลักที่เลือกไม่รองรับ COD (แนะนำใช้ EMS ในประเทศ)',
        severity: 'error',
      });
    } else if (!item.additional_service_nos.includes(codAddon.id)) {
      issues.push({
        field: 'additional_service_no',
        message: `ขาดรหัสบริการเสริม COD (${codAddon.id})`,
        severity: 'warning',
      });
    }

    if (!(Number(item.cod_amount) > 0)) {
      issues.push({ field: 'cod_amount', message: 'กรุณาระบุยอดเรียกเก็บ COD (บาท)', severity: 'error' });
    }
    if (!isValidThaiPhone(item.cod_phone_number)) {
      issues.push({ field: 'cod_phone_number', message: 'กรุณาระบุเบอร์ Wallet@Post', severity: 'error' });
    }
    if (!item.cod_item_name.trim()) {
      issues.push({ field: 'cod_item_name', message: 'กรุณาระบุชื่อสินค้า COD', severity: 'error' });
    }
    if (!item.cod_item_size.trim()) {
      issues.push({ field: 'cod_item_size', message: 'กรุณาระบุขนาดสินค้า COD', severity: 'error' });
    }
    if (!(Number(item.cod_item_value) > 0)) {
      issues.push({ field: 'cod_item_value', message: 'กรุณาระบุมูลค่าสินค้า COD', severity: 'error' });
    }
    if (!(Number(item.cod_item_qty) > 0)) {
      issues.push({ field: 'cod_item_qty', message: 'กรุณาระบุจำนวนสินค้า COD', severity: 'error' });
    }
    if (!item.cod_item_color.trim()) {
      issues.push({ field: 'cod_item_color', message: 'กรุณาระบุสีสินค้า COD', severity: 'error' });
    }
    if (!(Number(String(item.cod_item_volume).replace(/[^\d.]/g, '')) > 0)) {
      issues.push({
        field: 'cod_item_volume',
        message: 'กรุณาระบุปริมาตร/น้ำหนักสินค้า COD เป็นตัวเลขเท่านั้น (เช่น 500)',
        severity: 'error',
      });
    }
  }

  return issues;
}

export function validateSenderDefaults(defaults: BatchDefaults): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!defaults.service_no) {
    issues.push({ field: 'service_no', message: 'กรุณาเลือกประเภทบริการหลัก', severity: 'error' });
  }
  if (!defaults.box_id) {
    issues.push({ field: 'box_id', message: 'กรุณาเลือกขนาดบรรจุภัณฑ์', severity: 'error' });
  }
  if (defaults.box_id === '436') {
    const ok =
      Number(defaults.box_width) > 0 &&
      Number(defaults.box_length) > 0 &&
      Number(defaults.box_height) > 0;
    if (!ok) {
      issues.push({
        field: 'box_width',
        message: 'กล่องกำหนดขนาดเองต้องกรอก กว้าง × ยาว × สูง',
        severity: 'error',
      });
    }
  }
  if (!defaults.sender.sender_name.trim()) {
    issues.push({ field: 'sender_name', message: 'กรุณากรอกชื่อผู้ส่ง', severity: 'error' });
  }
  if (!isValidThaiPhone(defaults.sender.sender_telephone)) {
    issues.push({
      field: 'sender_telephone',
      message: 'เบอร์โทรผู้ส่งไม่ถูกต้อง (ตัวเลขล้วน 9-10 หลัก)',
      severity: 'error',
    });
  }
  if (!defaults.sender.sender_address.trim()) {
    issues.push({ field: 'sender_address', message: 'กรุณากรอกที่อยู่ผู้ส่ง', severity: 'error' });
  }
  if (
    !isExactMasterAddress(
      defaults.sender.sender_subdistrict,
      defaults.sender.sender_district_state,
      defaults.sender.sender_province_city,
      defaults.sender.sender_postalcode,
    )
  ) {
    issues.push({
      field: 'sender_subdistrict',
      message: 'กรุณาเลือกตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์ผู้ส่ง',
      severity: 'error',
    });
  }
  return issues;
}
