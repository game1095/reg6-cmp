import React from 'react';
import { createPortal } from 'react-dom';
import { Banknote, Trash2, X } from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { ShipmentItem } from '../types/cmp';

interface DeleteConfirmModalProps {
  item: ShipmentItem;
  orderNumber: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Samsung One UI 9 Bottom-Anchored Delete Confirmation Dialog (design.md Sections 2.3 & 7.7).
 * Uses Flat/Outlined destructive pill (never solid brand red) to prevent accidental deletion.
 */
export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  item,
  orderNumber,
  onConfirm,
  onCancel,
}) => {
  useAndroidBackGuard(true, onCancel);
  useBodyScrollLock(true);

  const areaLine = item.receiver_subdistrict
    ? `${item.receiver_subdistrict} / ${item.receiver_district_state} / ${item.receiver_province_city} ${item.receiver_postalcode}`
    : item.receiver_address || 'ยังไม่มีข้อมูลที่อยู่';

  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-[var(--color-scrim)] p-4 pb-safe sm:items-center"
      onClick={onCancel}
    >
      {/* One UI 9 Bottom-Anchored Floating Dialog */}
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-title"
        aria-describedby="delete-confirm-desc"
        className="scroll-touch max-h-[90dvh] w-full max-w-md rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-error-bg)] text-[var(--color-destructive-ink)]">
            <Trash2 className="h-5 w-5" strokeWidth={2} />
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="ปิด"
            className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-secondary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <h3
          id="delete-confirm-title"
          className="mt-3 text-[16px] font-bold text-[var(--color-ink-primary)]"
        >
          ยืนยันการลบรายการ <span className="font-mono tabular-nums">#{orderNumber}</span>?
        </h3>
        <p
          id="delete-confirm-desc"
          className="mt-1 text-[13px] leading-relaxed text-[var(--color-ink-secondary)]"
        >
          รายการนี้จะถูกลบออกทันทีและไม่สามารถกู้คืนได้
        </p>

        {/* Soft Inset Preview of Target Parcel */}
        <div className="mt-3.5 space-y-1 rounded-[18px] bg-[var(--color-oneui-surface-alt)] px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[14px] font-bold text-[var(--color-ink-primary)]">
              {item.receiver_name || '(ไม่มีชื่อผู้รับ)'}
            </span>
            {item.isCod && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-segment-active-bg)] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                {item.cod_amount ? `${Number(item.cod_amount).toLocaleString()} บ.` : 'COD'}
              </span>
            )}
          </div>
          {item.receiver_telephone && (
            <div className="font-mono text-xs font-medium tabular-nums text-[var(--color-ink-secondary)]">
              {item.receiver_telephone}
            </div>
          )}
          <div className="truncate text-xs text-[var(--color-ink-secondary)]">{areaLine}</div>
        </div>

        {/* Horizontal Thumb-Zone Pill Actions (Flat/Outlined Destructive — NEVER solid red) */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex min-h-[48px] select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-[14px] font-bold text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
          >
            ยกเลิก
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full border border-[var(--color-destructive-border)] bg-[var(--color-error-bg)] px-4 py-2.5 text-[14px] font-bold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97]"
          >
            <Trash2 className="h-4 w-4" strokeWidth={2} />
            <span>ลบรายการ</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

