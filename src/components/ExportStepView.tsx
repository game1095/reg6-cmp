import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { buildCmpFileName, buildCmpWorkbook, downloadCmpExcel } from '../lib/excelExport';
import { validateShipmentItem } from '../lib/validator';
import type { ShipmentItem } from '../types/cmp';

interface ExportStepViewProps {
  items: ShipmentItem[];
  fallbackSenderName: string;
  unreviewedCount: number;
  onReviewUnreviewed: () => void;
  onBackToScan: () => void;
  onRequestFinish: () => void;
  onExportSuccess: (method: 'download' | 'email', detail: string) => void;
}

const ENV_GAS_URL = (import.meta.env.VITE_GAS_EMAIL_URL || '').trim();

export const ExportStepView: React.FC<ExportStepViewProps> = ({
  items,
  fallbackSenderName,
  unreviewedCount,
  onReviewUnreviewed,
  onBackToScan,
  onRequestFinish,
  onExportSuccess,
}) => {
  const keyboardOpen = useKeyboardOpen();
  const [toEmail, setToEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [dismissedUnreviewedPrompt, setDismissedUnreviewedPrompt] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [customGasUrl, setCustomGasUrl] = useState('');
  const [showGasConfig, setShowGasConfig] = useState(false);
  const [localBackendAvailable, setLocalBackendAvailable] = useState(false);

  const activeGasUrl = (ENV_GAS_URL || customGasUrl).trim();

  const previewFileName = useMemo(
    () => buildCmpFileName(items, fallbackSenderName),
    [items, fallbackSenderName],
  );

  useEffect(() => {
    if (ENV_GAS_URL) return;
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.ok) setLocalBackendAvailable(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const incompleteItems = useMemo(() => {
    return items
      .map((item, idx) => ({
        index: idx + 1,
        name: item.receiver_name || '(ไม่มีชื่อผู้รับ)',
        errors: validateShipmentItem(item).filter((iss) => iss.severity === 'error'),
      }))
      .filter((entry) => entry.errors.length > 0);
  }, [items]);

  const invalidItemsCount = incompleteItems.length;
  const isExportBlocked = items.length === 0 || invalidItemsCount > 0;
  const codCount = useMemo(() => items.filter((i) => i.isCod).length, [items]);

  const handleDownload = () => {
    if (isExportBlocked) {
      setFeedback({
        type: 'error',
        text: `ยังมี ${invalidItemsCount} รายการไม่ครบ กลับไปแก้ไขก่อนดาวน์โหลด`,
      });
      return;
    }
    const fileName = downloadCmpExcel(items, fallbackSenderName);
    setFeedback({ type: 'success', text: `ดาวน์โหลด ${fileName} เรียบร้อย` });
    onExportSuccess('download', fileName);
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (isExportBlocked) {
      setFeedback({
        type: 'error',
        text: `ยังมี ${invalidItemsCount} รายการไม่ครบ กลับไปแก้ไขก่อนส่งอีเมล`,
      });
      return;
    }

    if (!toEmail.trim() || !toEmail.includes('@')) {
      setFeedback({ type: 'error', text: 'กรุณากรอกอีเมลปลายทางให้ถูกต้อง' });
      return;
    }

    setSending(true);
    try {
      const { base64, fileName } = buildCmpWorkbook(items, fallbackSenderName);
      const payload = {
        to: toEmail.trim(),
        subject: `ไฟล์จ่าหน้า CMP (${items.length} รายการ) - ${fileName.replace(/\.xlsx$/i, '')}`,
        fileName,
        fileBase64: base64,
        itemCount: items.length,
      };

      if (activeGasUrl) {
        const res = await fetch(activeGasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        const text = await res.text();
        let data: { ok?: boolean; error?: string } = {};
        try {
          data = JSON.parse(text);
        } catch {
          if (!res.ok) throw new Error('ติดต่อระบบส่งอีเมลไม่สำเร็จ');
          data = { ok: true };
        }
        if (data.ok === false) {
          throw new Error(data.error || 'ส่งอีเมลไม่สำเร็จ');
        }
        setFeedback({ type: 'success', text: `ส่งไฟล์ไปยัง ${toEmail.trim()} เรียบร้อย` });
        onExportSuccess('email', toEmail.trim());
        return;
      }

      if (localBackendAvailable) {
        const res = await fetch('/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'ส่งอีเมลไม่สำเร็จ');
        }
        setFeedback({ type: 'success', text: `ส่งไฟล์ไปยัง ${toEmail.trim()} เรียบร้อย` });
        onExportSuccess('email', toEmail.trim());
        return;
      }

      setShowGasConfig(true);
      setFeedback({ type: 'error', text: 'ยังไม่ได้ตั้งค่าลิงก์ Google Apps Script' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ส่งอีเมลไม่สำเร็จ กรุณาลองอีกครั้ง',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="pb-bottom-bar mx-auto w-full max-w-2xl space-y-3.5">
      <section className="theme-surface space-y-4 rounded-[26px] bg-[var(--color-oneui-surface)] p-5 sm:p-6">
        <div className="space-y-2.5">
          <h2 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
            ส่งออกไฟล์ Excel (CMP)
          </h2>

          <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--color-ink-secondary)]">
            <span>
              ทั้งหมด{' '}
              <strong className="font-mono tabular-nums text-[var(--color-ink-primary)]">
                {items.length}
              </strong>{' '}
              รายการ
              {codCount > 0 ? ` (COD ${codCount} ชิ้น)` : ''}
            </span>
            <span className="inline-flex select-text items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-3 py-1 font-mono text-xs font-semibold tabular-nums text-[var(--color-ink-primary)]">
              <FileSpreadsheet
                className="h-4 w-4 text-[var(--color-ink-secondary)]"
                strokeWidth={2}
              />
              {previewFileName}
            </span>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-8 text-center text-xs text-[var(--color-ink-muted)]">
            ยังไม่มีรายการผู้รับ กลับไปขั้นที่ 5 เพื่อสแกนหรือวางข้อมูลก่อน
          </div>
        ) : (
          <>
            {/* Tier 1: Unreviewed Prompt */}
            {unreviewedCount > 0 && !dismissedUnreviewedPrompt && (
              <div className="space-y-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[var(--color-warning-border)] bg-[var(--color-warning-surface)] p-4 text-xs text-[var(--color-warning-ink)]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <div>
                    <strong>ยังมี {unreviewedCount} ซองที่ยังไม่ตรวจ</strong>{' '}
                    ตรวจก่อนส่งออกหรือกดส่งออกเลย
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={onReviewUnreviewed}
                    className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-segment-active-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--color-segment-active-ink)] active:scale-[0.97]"
                  >
                    <ClipboardCheck className="h-4 w-4" strokeWidth={2} />
                    ตรวจตอนนี้
                  </button>
                  {!isExportBlocked && (
                    <button
                      type="button"
                      onClick={() => setDismissedUnreviewedPrompt(true)}
                      className="min-h-[48px] select-none rounded-full bg-[var(--color-oneui-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97]"
                    >
                      ส่งออกเลย
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Tier 2: COD Reminder */}
            {codCount > 0 && (
              <div className="flex items-start gap-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[var(--color-ink-primary)] bg-[var(--color-oneui-surface-alt)] p-3.5 text-xs text-[var(--color-ink-primary)]">
                <Banknote className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <div>
                  <strong>รายการ COD ({codCount} ชิ้น):</strong> ตรวจเบอร์{' '}
                  <strong>Wallet@Post</strong> ให้ตรงกับเบอร์ที่ลงทะเบียนกับไปรษณีย์ไทย
                </div>
              </div>
            )}

            {/* Tier 3: Hard Validation Blocker */}
            {invalidItemsCount > 0 && (
              <div className="space-y-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[var(--color-error-border)] bg-[var(--color-error-bg)] p-4 text-xs text-[var(--color-error-ink)]">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <div>
                    <strong>ส่งออกไม่ได้</strong> — พบ{' '}
                    <strong className="font-mono tabular-nums">{invalidItemsCount}</strong>{' '}
                    รายการไม่ครบตามเกณฑ์ CMP
                  </div>
                </div>
                <ul className="list-disc space-y-1 pl-6 text-[11px]">
                  {incompleteItems.slice(0, 6).map((entry) => (
                    <li key={entry.index}>
                      <strong>
                        #{entry.index} {entry.name}:
                      </strong>{' '}
                      {entry.errors.map((e) => e.message).join(', ')}
                    </li>
                  ))}
                  {incompleteItems.length > 6 && (
                    <li>และอีก {incompleteItems.length - 6} รายการ</li>
                  )}
                </ul>
                <button
                  type="button"
                  onClick={onBackToScan}
                  className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--color-destructive-ink)] active:scale-[0.97]"
                >
                  <ArrowLeft className="h-4 w-4" strokeWidth={2} />
                  กลับไปแก้ไข
                </button>
              </div>
            )}

            {/* Single Primary Pill CTA */}
            <button
              type="button"
              disabled={isExportBlocked}
              onClick={handleDownload}
              className="flex min-h-[50px] w-full select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:cursor-not-allowed disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
            >
              <Download className="h-5 w-5" strokeWidth={2} />
              ดาวน์โหลดไฟล์ Excel (.xlsx)
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--color-divider)]" />
              <span className="mx-3 shrink-0 text-xs font-medium text-[var(--color-ink-muted)]">
                หรือส่งเข้าอีเมล
              </span>
              <div className="flex-grow border-t border-[var(--color-divider)]" />
            </div>

            <form onSubmit={handleSendEmail} className="space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  required
                  disabled={isExportBlocked}
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="อีเมลปลายทาง เช่น name@thailandpost.co.th"
                  className="min-h-[48px] min-w-0 flex-1 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-[15px] text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sending || isExportBlocked}
                  className="inline-flex min-h-[48px] shrink-0 select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-segment-active-bg)] px-6 py-2.5 text-[14px] font-bold text-[var(--color-segment-active-ink)] transition duration-200 active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
                >
                  {sending ? (
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                  ) : (
                    <Send className="h-5 w-5" strokeWidth={2} />
                  )}
                  <span>ส่งอีเมล</span>
                </button>
              </div>

              {!ENV_GAS_URL && !localBackendAvailable && (
                <div className="space-y-2 rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--color-ink-secondary)]">
                      {customGasUrl ? 'เชื่อมต่อ Apps Script แล้ว' : 'ตั้งค่าลิงก์ส่งอีเมล'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowGasConfig((v) => !v)}
                      className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97]"
                    >
                      <SlidersHorizontal className="h-4 w-4" strokeWidth={2} />
                      {showGasConfig ? 'ซ่อน' : 'วางลิงก์ Apps Script'}
                    </button>
                  </div>

                  {showGasConfig && (
                    <input
                      type="url"
                      value={customGasUrl}
                      onChange={(e) => setCustomGasUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="min-h-[48px] w-full rounded-full bg-[var(--color-oneui-surface)] px-4 py-2.5 font-mono text-xs text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                    />
                  )}
                </div>
              )}
            </form>
          </>
        )}

        {feedback && (
          <div
            className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'rounded-[18px] bg-[var(--color-success-bg)] text-[var(--color-success-ink)]'
                : 'rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error-ink)]'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Floating Pill Bottom Action Bar — switches to in-flow when keyboard opens so navigation never disappears */}
      <div
        className={
          keyboardOpen
            ? 'pt-1'
            : 'fixed inset-x-0 bottom-0 z-30 bg-[var(--color-oneui-canvas)] px-4 pt-2.5 pb-safe lg:static lg:bg-transparent lg:p-0'
        }
      >
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToScan}
            className="theme-surface inline-flex min-h-[50px] select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-2.5 text-[15px] font-semibold text-[var(--color-ink-primary)] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-surface-press)]"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
            สแกนเพิ่ม
          </button>

          <button
            type="button"
            onClick={onRequestFinish}
            className="theme-surface inline-flex min-h-[50px] select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-2.5 text-[15px] font-semibold text-[var(--color-destructive-ink)] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-error-bg)]"
          >
            <LogOut className="h-5 w-5" strokeWidth={2} />
            จบงาน / ล้างข้อมูล
          </button>
        </div>
      </div>
    </div>
  );
};
