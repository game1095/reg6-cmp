import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Download, LogOut, Mail, Trash2, X } from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ExitGuardModalProps {
  itemCount: number;
  hasUnexportedItems: boolean;
  hasIncompleteItems?: boolean;
  onDownloadNow: () => void;
  onOpenEmail: () => void;
  onConfirmDiscard: () => void;
  onCancel: () => void;
}

export const ExitGuardModal: React.FC<ExitGuardModalProps> = ({
  itemCount,
  hasUnexportedItems,
  hasIncompleteItems = false,
  onDownloadNow,
  onOpenEmail,
  onConfirmDiscard,
  onCancel,
}) => {
  useAndroidBackGuard(true, onCancel);
  useBodyScrollLock(true);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)] p-4 pb-safe sm:items-center"
      onClick={onCancel}
    >
      {/* One UI 9 Bottom-Anchored Floating Dialog (scrollable on very short/landscape screens) */}
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="exit-guard-title"
        aria-describedby="exit-guard-desc"
        className="scroll-touch max-h-[90dvh] w-full max-w-md rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              hasUnexportedItems
                ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning-ink)]'
                : 'bg-[var(--color-error-bg)] text-[var(--color-destructive-ink)]'
            }`}
          >
            {hasUnexportedItems ? (
              <AlertTriangle className="h-5 w-5" strokeWidth={2} />
            ) : (
              <LogOut className="h-5 w-5" strokeWidth={2} />
            )}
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

        {hasUnexportedItems ? (
          <>
            <h3
              id="exit-guard-title"
              className="mt-3 text-[16px] font-bold text-[var(--color-ink-primary)]"
            >
              ยังไม่ได้ส่งออก (<span className="font-mono tabular-nums">{itemCount}</span> รายการ)
            </h3>
            <p
              id="exit-guard-desc"
              className="mt-1 text-[13px] leading-relaxed text-[var(--color-ink-secondary)]"
            >
              ระบบไม่เก็บประวัติการใช้งาน หากล้างข้อมูลตอนนี้รายการทั้งหมดจะหายทันที
            </p>

            <div className="mt-5 space-y-2.5">
              {!hasIncompleteItems ? (
                <>
                  <button
                    type="button"
                    onClick={onDownloadNow}
                    className="flex min-h-[48px] w-full select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]"
                  >
                    <Download className="h-5 w-5" strokeWidth={2} />
                    ดาวน์โหลด Excel ก่อนออก
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={onOpenEmail}
                      className="flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-segment-active-bg)] px-3 py-2.5 text-xs font-bold text-[var(--color-segment-active-ink)] transition duration-200 active:scale-[0.97]"
                    >
                      <Mail className="h-4 w-4" strokeWidth={2} />
                      ส่งอีเมล
                    </button>

                    <button
                      type="button"
                      onClick={onConfirmDiscard}
                      className="flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full border border-[var(--color-destructive-border)] bg-[var(--color-error-bg)] px-3 py-2.5 text-xs font-bold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={2} />
                      ล้างข้อมูลทิ้ง
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={onOpenEmail}
                    className="flex min-h-[48px] w-full select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]"
                  >
                    กลับไปแก้ไขรายการที่ไม่ครบ
                  </button>

                  <button
                    type="button"
                    onClick={onConfirmDiscard}
                    className="flex min-h-[48px] w-full select-none items-center justify-center gap-1.5 rounded-full border border-[var(--color-destructive-border)] bg-[var(--color-error-bg)] py-2.5 text-xs font-bold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={2} />
                    ล้างข้อมูลทิ้งทั้งหมด
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <h3
              id="exit-guard-title"
              className="mt-3 text-[16px] font-bold text-[var(--color-ink-primary)]"
            >
              ยืนยันการล้างข้อมูลจบรอบ?
            </h3>
            <p
              id="exit-guard-desc"
              className="mt-1 text-[13px] leading-relaxed text-[var(--color-ink-secondary)]"
            >
              {itemCount > 0 ? (
                <>
                  ส่งออกแล้ว <span className="font-mono font-semibold tabular-nums text-[var(--color-ink-primary)]">{itemCount}</span>{' '}
                  รายการ หากยืนยัน ข้อมูลผู้ส่ง การตั้งค่า และรายการทั้งหมดจะถูกล้างทันที
                </>
              ) : (
                'ข้อมูลผู้ส่ง การตั้งค่าบริการ บรรจุภัณฑ์ และ COD ทั้งหมดในรอบนี้จะถูกล้างเพื่อเริ่มรอบใหม่'
              )}
            </p>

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
                onClick={onConfirmDiscard}
                className="flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full border border-[var(--color-destructive-border)] bg-[var(--color-error-bg)] px-4 py-2.5 text-[14px] font-bold text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97]"
              >
                <LogOut className="h-4 w-4" strokeWidth={2} />
                <span>ล้างจบรอบ</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
