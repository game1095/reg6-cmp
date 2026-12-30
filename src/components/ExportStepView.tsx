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
      <section className="space-y-4 rounded-[26px] bg-white p-5 sm:p-6">
        <div className="space-y-2.5">
          <h2 className="text-[16px] font-bold text-[#010101]">ส่งออกไฟล์ Excel (CMP)</h2>

          <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#636366]">
            <span>
              ทั้งหมด <strong className="font-mono tabular-nums text-[#010101]">{items.length}</strong> รายการ
              {codCount > 0 ? ` (COD ${codCount} ชิ้น)` : ''}
            </span>
            <span className="inline-flex select-text items-center gap-1.5 rounded-full bg-[#F1F3F6] px-3 py-1 font-mono text-xs font-semibold tabular-nums text-[#010101]">
              <FileSpreadsheet className="h-4 w-4 text-[#636366]" strokeWidth={2} />
              {previewFileName}
            </span>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="rounded-[20px] bg-[#F1F3F6] p-8 text-center text-xs text-[#8E8E93]">
            ยังไม่มีรายการผู้รับ กลับไปขั้นที่ 5 เพื่อสแกนหรือวางข้อมูลก่อน
          </div>
        ) : (
          <>
            {/* Tier 1: Unreviewed Prompt */}
            {unreviewedCount > 0 && !dismissedUnreviewedPrompt && (
              <div className="space-y-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[#F59E0B] bg-[#FFFBEB] p-4 text-xs text-[#B45309]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <div>
                    <strong>ยังมี {unreviewedCount} ซองที่ยังไม่ตรวจ</strong> ตรวจก่อนส่งออกหรือกดส่งออกเลย
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={onReviewUnreviewed}
                    className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[#141416] px-4 py-2.5 text-xs font-semibold text-white active:scale-[0.97]"
                  >
                    <ClipboardCheck className="h-4 w-4" strokeWidth={2} />
                    ตรวจตอนนี้
                  </button>
                  {!isExportBlocked && (
                    <button
                      type="button"
                      onClick={() => setDismissedUnreviewedPrompt(true)}
                      className="min-h-[48px] select-none rounded-full bg-white px-4 py-2.5 text-xs font-semibold text-[#010101] active:scale-[0.97]"
                    >
                      ส่งออกเลย
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Tier 2: COD Reminder */}
            {codCount > 0 && (
              <div className="flex items-start gap-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[#141416] bg-[#F1F3F6] p-3.5 text-xs text-[#010101]">
                <Banknote className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <div>
                  <strong>รายการ COD ({codCount} ชิ้น):</strong> ตรวจเบอร์{' '}
                  <strong>Wallet@Post</strong> ให้ตรงกับเบอร์ที่ลงทะเบียนกับไปรษณีย์ไทย
                </div>
              </div>
            )}

            {/* Tier 3: Hard Validation Blocker */}
            {invalidItemsCount > 0 && (
              <div className="space-y-2.5 rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[#B91C1C] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <div>
                    <strong>ส่งออกไม่ได้</strong> — พบ{' '}
                    <strong className="font-mono tabular-nums">{invalidItemsCount}</strong> รายการไม่ครบตามเกณฑ์ CMP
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
                  className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-semibold text-[#B91C1C] active:scale-[0.97]"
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
              className="flex min-h-[50px] w-full select-none items-center justify-center gap-2 rounded-full bg-[#D31924] py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[#A9121B] disabled:cursor-not-allowed disabled:bg-[#E2E4E9] disabled:text-[#8E8E93]"
            >
              <Download className="h-5 w-5" strokeWidth={2} />
              ดาวน์โหลดไฟล์ Excel (.xlsx)
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#E6E6EA]" />
              <span className="mx-3 shrink-0 text-xs font-medium text-[#8E8E93]">
                หรือส่งเข้าอีเมล
              </span>
              <div className="flex-grow border-t border-[#E6E6EA]" />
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
                  className="min-h-[48px] min-w-0 flex-1 rounded-full bg-[#F1F3F6] px-4 py-2.5 text-[15px] text-[#010101] placeholder:text-[#8E8E93] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sending || isExportBlocked}
                  className="inline-flex min-h-[48px] shrink-0 select-none items-center justify-center gap-1.5 rounded-full bg-[#141416] px-6 py-2.5 text-[14px] font-bold text-white transition duration-200 active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-[#E2E4E9] disabled:text-[#8E8E93]"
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
                <div className="space-y-2 rounded-[20px] bg-[#F1F3F6] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#636366]">
                      {customGasUrl ? 'เชื่อมต่อ Apps Script แล้ว' : 'ตั้งค่าลิงก์ส่งอีเมล'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowGasConfig((v) => !v)}
                      className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#010101] active:scale-[0.97]"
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
                      className="min-h-[48px] w-full rounded-full bg-white px-4 py-2.5 font-mono text-xs text-[#010101] focus:outline-none focus:ring-2 focus:ring-[#D31924]"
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
                ? 'rounded-[18px] bg-[#ECFDF5] text-[#15803D]'
                : 'rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]'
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
            : 'fixed inset-x-0 bottom-0 z-30 bg-[#F6F6F8] px-4 pt-2.5 pb-safe lg:static lg:bg-transparent lg:p-0'
        }
      >
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToScan}
            className="inline-flex min-h-[50px] select-none items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[15px] font-semibold text-[#010101] shadow-xs transition duration-200 active:scale-[0.97]"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
            สแกนเพิ่ม
          </button>

          <button
            type="button"
            onClick={onRequestFinish}
            className="inline-flex min-h-[50px] select-none items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[15px] font-semibold text-[#B91C1C] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[#FEF2F2]"
          >
            <LogOut className="h-5 w-5" strokeWidth={2} />
            จบงาน / ล้างข้อมูล
          </button>
        </div>
      </div>
    </div>
  );
};
