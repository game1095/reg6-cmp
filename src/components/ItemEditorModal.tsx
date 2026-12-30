import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  MapPin,
  PauseCircle,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { summarizeItemErrors } from '../lib/errorSummary';
import {
  CMP_META,
  getCodAddonForService,
  isExactMasterAddress,
} from '../lib/masterData';
import { sanitizePhone } from '../lib/thaiParser';
import { validateShipmentItem } from '../lib/validator';
import { AddressAutocomplete } from './AddressAutocomplete';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import type { MasterAddressItem, ShipmentItem } from '../types/cmp';

export type ItemEditorMode = 'edit' | 'review-single' | 'review-queue';

interface ItemEditorModalProps {
  item: ShipmentItem;
  mode: ItemEditorMode;
  displayIndex: number;
  queueTotal?: number;
  isLastInQueue?: boolean;
  canPauseReview?: boolean;
  onUpdate: (updated: ShipmentItem) => void;
  onConfirm: (item: ShipmentItem) => void;
  onDefer: (item: ShipmentItem) => void;
  onDelete: (id: string) => void;
  onPauseReview?: () => void;
  onCloseWithoutConfirm: () => void;
  onBarcodeModalOpenChange?: (open: boolean) => void;
}

export const ItemEditorModal: React.FC<ItemEditorModalProps> = ({
  item,
  mode,
  displayIndex,
  queueTotal = 1,
  isLastInQueue = true,
  canPauseReview = false,
  onUpdate,
  onConfirm,
  onDefer,
  onDelete,
  onPauseReview,
  onCloseWithoutConfirm,
  onBarcodeModalOpenChange,
}) => {
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);

  const setBarcodeOpen = (open: boolean) => {
    setShowBarcodeScanner(open);
    onBarcodeModalOpenChange?.(open);
  };

  const handleCloseButton = () => {
    setBarcodeOpen(false);
    if (mode === 'edit') {
      onCloseWithoutConfirm();
    } else {
      onDefer(item);
    }
  };

  useAndroidBackGuard(!showBarcodeScanner, handleCloseButton);
  useBodyScrollLock(true);

  const issues = useMemo(() => validateShipmentItem(item), [item]);
  const errors = useMemo(() => issues.filter((i) => i.severity === 'error'), [issues]);
  const errorFields = useMemo(() => new Set(errors.map((e) => e.field)), [errors]);

  const receiverRequiredErrors = useMemo(
    () =>
      errors.filter(
        (e) =>
          e.field.startsWith('receiver_') ||
          e.field.startsWith('cod_') ||
          e.field === 'tracking_number' ||
          e.field === 'additional_service_no',
      ),
    [errors],
  );

  const blockingErrors = mode === 'edit' ? [] : receiverRequiredErrors;
  const canConfirmReview = blockingErrors.length === 0;
  const shortBlockingErrors = useMemo(
    () => summarizeItemErrors(blockingErrors),
    [blockingErrors],
  );

  const warnings = item.warnings || [];
  // Skip phone warning here when the phone field already displays its inline error directly
  const ocrHints = useMemo(
    () =>
      errorFields.has('receiver_telephone')
        ? warnings.filter((w) => !w.startsWith('เบอร์โทร'))
        : warnings,
    [warnings, errorFields],
  );
  const weakLines = item.weakLines || [];
  const ocrHintCount = ocrHints.length + (weakLines.length > 0 ? 1 : 0);
  const candidates = item.addressCandidates || [];
  const showCandidates = !item.receiver_subdistrict.trim() && candidates.length > 0;

  const toggleCodOnItem = (nextCod: boolean) => {
    const codAddon = getCodAddonForService(item.service_no);
    let nextAddons = [...item.additional_service_nos];
    if (nextCod && codAddon && !nextAddons.includes(codAddon.id)) {
      nextAddons.push(codAddon.id);
    } else if (!nextCod && codAddon) {
      nextAddons = nextAddons.filter((id) => id !== codAddon.id);
    }
    onUpdate({
      ...item,
      isCod: nextCod,
      additional_service_nos: nextAddons,
      cod_item_value: nextCod ? item.cod_item_value || item.cod_amount : '',
    });
  };

  const handleSelectAddress = (m: MasterAddressItem) => {
    onUpdate({
      ...item,
      receiver_subdistrict: m.subdistrict,
      receiver_district_state: m.district,
      receiver_province_city: m.province,
      receiver_postalcode: m.postalcode,
      addressConfidence: 'exact',
      addressCandidates: [],
    });
  };

  const modalTitle =
    mode === 'review-queue'
      ? `ตรวจซองที่ ${displayIndex} / ${queueTotal}`
      : mode === 'review-single'
        ? `ตรวจข้อมูลซองที่ ${displayIndex}`
        : `แก้ไขซองที่ #${displayIndex}`;

  const primaryConfirmLabel =
    mode === 'review-single'
      ? 'ถูกต้อง สแกนซองถัดไป'
      : mode === 'review-queue'
        ? isLastInQueue
          ? 'ถูกต้อง เสร็จสิ้น'
          : 'ถูกต้อง ดูซองถัดไป'
        : 'บันทึกการแก้ไข';

  const isAddrInvalid = !isExactMasterAddress(
    item.receiver_subdistrict,
    item.receiver_district_state,
    item.receiver_province_city,
    item.receiver_postalcode,
  );

  const softInputCls = (hasErr: boolean) =>
    `min-h-[48px] w-full rounded-[18px] px-4 py-2.5 text-[15px] text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)] ${
      hasErr
        ? 'bg-[var(--color-error-bg)] ring-[1.5px] ring-[var(--color-error-border)]'
        : 'bg-[var(--color-oneui-surface-alt)]'
    }`;

  const softTextareaCls = (hasErr: boolean) =>
    `min-h-[96px] max-h-[220px] w-full resize-none rounded-[20px] px-4 py-3 text-[15px] leading-relaxed text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)] ${
      hasErr
        ? 'bg-[var(--color-error-bg)] ring-[1.5px] ring-[var(--color-error-border)]'
        : 'bg-[var(--color-oneui-surface-alt)]'
    }`;

  const autoResizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, Math.max(96, el.scrollHeight))}px`;
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)] sm:items-center sm:p-4"
        onClick={mode === 'edit' ? handleCloseButton : undefined}
      >
        <div
          className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[26px] border-t border-[var(--color-oneui-rim)] bg-[var(--color-oneui-canvas)] sm:rounded-[26px] sm:border"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Drag Handle (Mobile One UI Bottom Sheet) */}
          <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
            <div className="h-1 w-10 rounded-full bg-[var(--color-oneui-handle)]" />
          </div>

          {/* Canvas-Blended Sheet Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-1.5 pb-3 sm:px-5 sm:pt-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="truncate text-[17px] font-bold tracking-tight text-[var(--color-ink-primary)]">
                  {modalTitle}
                </h4>
                {receiverRequiredErrors.length === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-success-ink)]">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                    ผู้รับครบ
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-error-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-error-ink)]">
                    <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                    ตรวจ{' '}
                    <span className="font-mono tabular-nums">{receiverRequiredErrors.length}</span>{' '}
                    จุด
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                ตรวจชื่อ เบอร์โทร ที่อยู่ และตำบลให้ตรงกับซอง
              </p>
            </div>

            <button
              type="button"
              onClick={handleCloseButton}
              aria-label={mode === 'edit' ? 'ปิดหน้าต่าง' : 'ไว้แก้ทีหลัง'}
              className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] text-[var(--color-ink-secondary)] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-surface-press)]"
            >
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>

          {/* Scrollable One UI Focus Blocks Body */}
          <div className="scroll-touch flex-1 space-y-3 px-3.5 pb-4 sm:px-5">
            {/* Always-Visible OCR Check Notes — Clean One UI Focus Block at Top */}
            {ocrHintCount > 0 && (
              <section className="space-y-2.5 rounded-[24px] bg-[var(--color-oneui-surface)] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-warning-bg)] text-[var(--color-warning-ink)]">
                      <AlertTriangle className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <h5 className="truncate text-[14px] font-bold text-[var(--color-ink-primary)]">
                      จุดที่สแกนไม่ชัด
                    </h5>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--color-warning-bg)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-warning-ink)]">
                    {ocrHintCount} รายการ
                  </span>
                </div>

                <div className="space-y-2 border-t border-[var(--color-divider)] pt-2.5 text-xs leading-relaxed text-[var(--color-ink-secondary)]">
                  {ocrHints.map((w, idx) => (
                    <div key={`w-${idx}`}>{w}</div>
                  ))}
                  {weakLines.length > 0 && (
                    <div className="rounded-[16px] bg-[var(--color-oneui-surface-alt)] px-3.5 py-2.5 text-[12px] leading-snug text-[var(--color-ink-secondary)]">
                      <span className="font-semibold text-[var(--color-ink-primary)]">
                        ข้อความเดิมบนซอง:
                      </span>{' '}
                      {weakLines.join(' · ')}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Quick Subdistrict Candidates Focus Block (only when missing subdistrict) */}
            {showCandidates && (
              <section className="space-y-2.5 rounded-[24px] bg-[var(--color-oneui-surface)] p-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-warning-bg)] text-[var(--color-warning-ink)]">
                    <MapPin className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="text-[13px] font-bold text-[var(--color-ink-primary)]">
                    เลือกตำบล รหัส{' '}
                    <span className="font-mono tabular-nums">
                      {item.receiver_postalcode || '—'}
                    </span>{' '}
                    ({candidates.length})
                  </span>
                </div>
                <div className="scroll-touch flex max-h-36 flex-wrap gap-1.5">
                  {candidates.map((c, idx) => (
                    <button
                      key={`${c.postalcode}-${c.subdistrict}-${c.district}-${idx}`}
                      type="button"
                      onClick={() => handleSelectAddress(c)}
                      className="min-h-[48px] select-none rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] transition duration-150 active:scale-[0.97] active:bg-[var(--color-brand-red-tint)]"
                    >
                      {c.subdistrict}
                      <span className="ml-1 text-[11px] font-normal text-[var(--color-ink-muted)]">
                        ({c.district})
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Focus Block 1: ข้อมูลผู้รับ & ที่อยู่ */}
            <section className="space-y-3.5 rounded-[24px] bg-[var(--color-oneui-surface)] p-4 sm:p-5">
              <h5 className="text-[15px] font-bold text-[var(--color-ink-primary)]">ข้อมูลผู้รับ</h5>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    ชื่อผู้รับ <span className="text-[var(--color-brand-red)]">*</span>
                  </label>
                  <input
                    type="text"
                    value={item.receiver_name}
                    onChange={(e) => onUpdate({ ...item, receiver_name: e.target.value })}
                    placeholder="ชื่อ-นามสกุล หรือ ชื่อร้าน"
                    className={softInputCls(errorFields.has('receiver_name'))}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    เบอร์โทรผู้รับ <span className="text-[var(--color-brand-red)]">*</span>
                  </label>
                  <input
                    type="tel"
                    value={item.receiver_telephone}
                    onChange={(e) =>
                      onUpdate({
                        ...item,
                        receiver_telephone: sanitizePhone(e.target.value),
                      })
                    }
                    placeholder="0891234567"
                    className={`${softInputCls(errorFields.has('receiver_telephone'))} select-text font-mono tabular-nums`}
                  />
                  {errorFields.has('receiver_telephone') && (
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[var(--color-error-ink)]">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span>มือถือ 10 หลัก (06/08/09) หรือเบอร์บ้าน 9 หลัก</span>
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    ที่อยู่ผู้รับ (บ้านเลขที่ / หมู่ / ซอย / ถนน){' '}
                    <span className="text-[var(--color-brand-red)]">*</span>
                  </label>
                  <textarea
                    ref={autoResizeTextarea}
                    rows={3}
                    value={item.receiver_address}
                    onChange={(e) => {
                      const next = e.target.value.replace(/\r?\n/g, ' ');
                      onUpdate({ ...item, receiver_address: next });
                      autoResizeTextarea(e.currentTarget);
                    }}
                    placeholder="บ้านเลขที่ หมู่ ซอย ถนน อาคาร ห้อง"
                    className={softTextareaCls(errorFields.has('receiver_address'))}
                  />
                </div>
              </div>

              <div className="border-t border-[var(--color-divider)] pt-3.5">
                <AddressAutocomplete
                  label="ตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์"
                  subdistrict={item.receiver_subdistrict}
                  district={item.receiver_district_state}
                  province={item.receiver_province_city}
                  postalcode={item.receiver_postalcode}
                  onSelect={handleSelectAddress}
                />
                {isAddrInvalid && (
                  <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-[var(--color-error-ink)]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>กรุณาเลือกตำบล อำเภอ จังหวัด จากรายการค้นหาด้านบน</span>
                  </p>
                )}
              </div>
            </section>

            {/* Focus Block 2: พัสดุ & บริการ */}
            <section className="space-y-3.5 rounded-[24px] bg-[var(--color-oneui-surface)] p-4 sm:p-5">
              <h5 className="text-[15px] font-bold text-[var(--color-ink-primary)]">
                พัสดุและบริการ
              </h5>

              {/* Tracking Number + Barcode Scanner */}
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                  เลขพัสดุ (ถ้ามี)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={item.tracking_number}
                    onChange={(e) =>
                      onUpdate({
                        ...item,
                        tracking_number: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      })
                    }
                    placeholder="EF026787749TH"
                    className={`min-h-[48px] min-w-0 flex-1 select-text rounded-[18px] px-4 py-2.5 font-mono text-sm uppercase tabular-nums text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)] ${
                      errorFields.has('tracking_number')
                        ? 'bg-[var(--color-error-bg)] ring-[1.5px] ring-[var(--color-error-border)]'
                        : 'bg-[var(--color-oneui-surface-alt)]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setBarcodeOpen(true)}
                    className="inline-flex min-h-[48px] shrink-0 select-none items-center gap-1.5 rounded-full bg-[var(--color-segment-active-bg)] px-4 py-2 text-xs font-semibold text-[var(--color-segment-active-ink)] transition duration-200 active:scale-[0.97]"
                  >
                    <ScanBarcode className="h-5 w-5" strokeWidth={2} />
                    <span>บาร์โค้ด</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    บริการหลัก
                  </label>
                  <div className="relative">
                    <select
                      value={item.service_no}
                      onChange={(e) => onUpdate({ ...item, service_no: e.target.value })}
                      className="min-h-[48px] w-full appearance-none rounded-[18px] bg-[var(--color-oneui-surface-alt)] py-2.5 pl-4 pr-10 text-[13px] font-semibold text-[var(--color-ink-primary)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                    >
                      {CMP_META.services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nameTh}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-secondary)]"
                      strokeWidth={2}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    บรรจุภัณฑ์
                  </label>
                  <div className="relative">
                    <select
                      value={item.box_id}
                      onChange={(e) => onUpdate({ ...item, box_id: e.target.value })}
                      className="min-h-[48px] w-full appearance-none rounded-[18px] bg-[var(--color-oneui-surface-alt)] py-2.5 pl-4 pr-10 text-[13px] font-semibold text-[var(--color-ink-primary)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                    >
                      {CMP_META.boxes.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.nameTh}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-secondary)]"
                      strokeWidth={2}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    น้ำหนัก (กรัม)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={item.total_weight}
                    onChange={(e) =>
                      onUpdate({
                        ...item,
                        total_weight: e.target.value.replace(/\D/g, ''),
                      })
                    }
                    className="min-h-[48px] w-full rounded-[18px] bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 font-mono text-[15px] font-bold tabular-nums text-[var(--color-ink-primary)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                  />
                </div>
              </div>

              {item.box_id === '436' && (
                <div className="space-y-2 rounded-[18px] bg-[var(--color-oneui-surface-alt)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--color-ink-secondary)]">
                    ขนาดกล่องกำหนดเอง (ซม.)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[var(--color-ink-secondary)]">
                        กว้าง
                      </label>
                      <input
                        type="number"
                        placeholder="15"
                        value={item.box_width}
                        onChange={(e) => onUpdate({ ...item, box_width: e.target.value })}
                        className="min-h-[48px] w-full rounded-[18px] bg-[var(--color-oneui-surface)] px-3.5 py-2 font-mono text-sm tabular-nums text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[var(--color-ink-secondary)]">
                        ยาว
                      </label>
                      <input
                        type="number"
                        placeholder="20"
                        value={item.box_length}
                        onChange={(e) => onUpdate({ ...item, box_length: e.target.value })}
                        className="min-h-[48px] w-full rounded-[18px] bg-[var(--color-oneui-surface)] px-3.5 py-2 font-mono text-sm tabular-nums text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[var(--color-ink-secondary)]">
                        สูง
                      </label>
                      <input
                        type="number"
                        placeholder="10"
                        value={item.box_height}
                        onChange={(e) => onUpdate({ ...item, box_height: e.target.value })}
                        className="min-h-[48px] w-full rounded-[18px] bg-[var(--color-oneui-surface)] px-3.5 py-2 font-mono text-sm tabular-nums text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Focus Block 3: เก็บเงินปลายทาง (COD) — One UI Segmented Pill Control */}
            <section className="space-y-3.5 rounded-[24px] bg-[var(--color-oneui-surface)] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Banknote className="h-4 w-4 text-[var(--color-ink-primary)]" strokeWidth={2} />
                  <h5 className="text-[15px] font-bold text-[var(--color-ink-primary)]">
                    เก็บเงินปลายทาง (COD)
                  </h5>
                </div>
                {item.isCod && (
                  <span className="rounded-full bg-[var(--color-segment-active-bg)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--color-segment-active-ink)]">
                    COD
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-full bg-[var(--color-oneui-surface-alt)] p-1">
                <button
                  type="button"
                  onClick={() => toggleCodOnItem(false)}
                  className={`flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                    !item.isCod
                      ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                      : 'text-[var(--color-ink-secondary)]'
                  }`}
                >
                  {!item.isCod && <Check className="h-4 w-4" strokeWidth={2.5} />}
                  <span>ไม่มี COD</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleCodOnItem(true)}
                  className={`flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                    item.isCod
                      ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                      : 'text-[var(--color-ink-secondary)]'
                  }`}
                >
                  {item.isCod && <Check className="h-4 w-4" strokeWidth={2.5} />}
                  <span>มี COD</span>
                </button>
              </div>

              {item.isCod && (
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                      ยอดเรียกเก็บ (บาท) <span className="text-[var(--color-brand-red)]">*</span>
                    </label>
                    <input
                      type="number"
                      value={item.cod_amount}
                      onChange={(e) =>
                        onUpdate({
                          ...item,
                          cod_amount: e.target.value,
                          cod_item_value: item.cod_item_value || e.target.value,
                        })
                      }
                      placeholder="0"
                      className={`${softInputCls(errorFields.has('cod_amount'))} font-mono font-bold tabular-nums`}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                      เบอร์ Wallet@Post <span className="text-[var(--color-brand-red)]">*</span>
                    </label>
                    <input
                      type="tel"
                      value={item.cod_phone_number}
                      onChange={(e) =>
                        onUpdate({
                          ...item,
                          cod_phone_number: sanitizePhone(e.target.value),
                        })
                      }
                      placeholder="0891234567"
                      className={`${softInputCls(errorFields.has('cod_phone_number'))} select-text font-mono tabular-nums`}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                      ชื่อสินค้า <span className="text-[var(--color-brand-red)]">*</span>
                    </label>
                    <input
                      type="text"
                      value={item.cod_item_name}
                      onChange={(e) => onUpdate({ ...item, cod_item_name: e.target.value })}
                      placeholder="เช่น เสื้อผ้า"
                      className={softInputCls(errorFields.has('cod_item_name'))}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                      มูลค่าสินค้า (บาท) <span className="text-[var(--color-brand-red)]">*</span>
                    </label>
                    <input
                      type="number"
                      value={item.cod_item_value}
                      onChange={(e) => onUpdate({ ...item, cod_item_value: e.target.value })}
                      placeholder="0"
                      className={`${softInputCls(errorFields.has('cod_item_value'))} font-mono tabular-nums`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                        ขนาด <span className="text-[var(--color-brand-red)]">*</span>
                      </label>
                      <input
                        type="text"
                        value={item.cod_item_size}
                        onChange={(e) => onUpdate({ ...item, cod_item_size: e.target.value })}
                        placeholder="มาตรฐาน"
                        className={softInputCls(errorFields.has('cod_item_size'))}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                        จำนวน <span className="text-[var(--color-brand-red)]">*</span>
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={item.cod_item_qty}
                        onChange={(e) => onUpdate({ ...item, cod_item_qty: e.target.value })}
                        placeholder="1"
                        className={`${softInputCls(errorFields.has('cod_item_qty'))} font-mono tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                        สี <span className="text-[var(--color-brand-red)]">*</span>
                      </label>
                      <input
                        type="text"
                        value={item.cod_item_color}
                        onChange={(e) => onUpdate({ ...item, cod_item_color: e.target.value })}
                        placeholder="คละสี"
                        className={softInputCls(errorFields.has('cod_item_color'))}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-ink-secondary)]">
                        น้ำหนัก (กรัม) <span className="text-[var(--color-brand-red)]">*</span>
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={item.cod_item_volume}
                        onChange={(e) =>
                          onUpdate({
                            ...item,
                            cod_item_volume: e.target.value.replace(/[^\d.]/g, ''),
                          })
                        }
                        placeholder="500"
                        className={`${softInputCls(errorFields.has('cod_item_volume'))} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Sticky Footer — One UI Capsule Pills + Flat Destructive */}
          <div className="shrink-0 space-y-2.5 border-t border-[var(--color-divider)] bg-[var(--color-oneui-surface-elevated)] px-4 pt-3 pb-safe sm:px-5">
            {mode !== 'edit' && !canConfirmReview && (
              <div className="flex items-center gap-2 px-1 text-xs font-semibold text-[var(--color-error-ink)]">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="truncate">{shortBlockingErrors.join(' · ')}</span>
              </div>
            )}

            {mode === 'edit' ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setBarcodeOpen(false);
                    onDelete(item.id);
                  }}
                  aria-label="ลบรายการนี้"
                  className="inline-flex min-h-[50px] shrink-0 select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-xs font-semibold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-error-bg)]"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={2} />
                  <span>ลบ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBarcodeOpen(false);
                    onConfirm(item);
                  }}
                  className="inline-flex min-h-[50px] flex-1 select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-brand-red-solid)] px-6 py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]"
                >
                  <Check className="h-5 w-5" strokeWidth={2} />
                  <span>{primaryConfirmLabel}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={!canConfirmReview}
                  onClick={() => {
                    setBarcodeOpen(false);
                    onConfirm(item);
                  }}
                  className="flex min-h-[50px] w-full select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:cursor-not-allowed disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
                >
                  <Check className="h-5 w-5" strokeWidth={2} />
                  <span>{primaryConfirmLabel}</span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBarcodeOpen(false);
                        onDefer(item);
                      }}
                      className="min-h-[48px] select-none rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink-secondary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                    >
                      ไว้แก้ทีหลัง
                    </button>

                    {canPauseReview && onPauseReview && (
                      <button
                        type="button"
                        onClick={() => {
                          setBarcodeOpen(false);
                          onPauseReview();
                        }}
                        className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                      >
                        <PauseCircle
                          className="h-4 w-4 text-[var(--color-ink-secondary)]"
                          strokeWidth={2}
                        />
                        <span>พักการตรวจ</span>
                      </button>
                    )}
                  </div>

                  {/* Flat Destructive Pill — NEVER solid red */}
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeOpen(false);
                      onDelete(item.id);
                    }}
                    className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-xs font-semibold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-error-bg)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={2} />
                    <span>{mode === 'review-single' ? 'ลบแล้วสแกนใหม่' : 'ลบรายการนี้'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showBarcodeScanner && (
        <BarcodeScannerModal
          onDetected={(code) => {
            onUpdate({ ...item, tracking_number: code });
            setBarcodeOpen(false);
          }}
          onClose={() => setBarcodeOpen(false)}
        />
      )}
    </>,
    document.body,
  );
};
