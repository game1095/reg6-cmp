import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Eye,
  Plus,
  Trash2,
} from 'lucide-react';
import { parseBulkPasteText } from '../lib/thaiParser';
import type { ParsedLabelResult } from '../types/cmp';

interface SmartPastePanelProps {
  onAddParsedItems: (items: ParsedLabelResult[]) => void;
}

const READONLY_EXAMPLE_TEXT = `นายสมชาย ใจดี 089-123-4567
123/4 ม.2 ต.ปากน้ำโพ อ.เมือง จ.นครสวรรค์ 60000

คุณสุดา รักดี
99/88 ถ.พหลโยธิน ทุ่งสองห้อง หลักสี่ กทม 10210
โทร 081-234-5678
COD 1500`;

export const SmartPastePanel: React.FC<SmartPastePanelProps> = ({ onAddParsedItems }) => {
  const [rawText, setRawText] = useState('');
  const [showExample, setShowExample] = useState(false);

  const parsedList = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseBulkPasteText(rawText);
  }, [rawText]);

  const handleAddAll = () => {
    if (parsedList.length === 0) return;
    onAddParsedItems(parsedList);
    setRawText('');
  };

  return (
    <div className="space-y-3.5">
      <div className="theme-surface space-y-3.5 rounded-[26px] bg-[var(--color-oneui-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
              วางข้อมูลผู้รับรวม 1 ช่อง
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              เว้น 1 บรรทัดว่างคั่นระหว่างแต่ละรายชื่อ
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowExample((v) => !v)}
            className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-secondary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
          >
            <Eye className="h-4 w-4" strokeWidth={2} />
            {showExample ? 'ซ่อนตัวอย่าง' : 'ตัวอย่าง'}
          </button>
        </div>

        {showExample && (
          <div className="rounded-[18px] bg-[var(--color-oneui-surface-alt)] p-3.5">
            <div className="mb-1 text-[11px] font-semibold text-[var(--color-ink-secondary)]">
              ตัวอย่างรูปแบบข้อความ (แสดงเท่านั้น)
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--color-ink-primary)]">
              {READONLY_EXAMPLE_TEXT}
            </pre>
          </div>
        )}

        <textarea
          rows={6}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="วางชื่อ-นามสกุล ที่อยู่ และเบอร์โทรผู้รับที่นี่..."
          className="w-full rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-4 text-[15px] leading-relaxed text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] transition duration-200 focus:bg-[var(--color-oneui-surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
        />

        {rawText.trim().length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-xs font-semibold tabular-nums text-[var(--color-ink-secondary)]">
              พบ {parsedList.length} รายการ
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRawText('')}
                className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--color-destructive-ink)] active:scale-[0.97] active:bg-[var(--color-error-bg)]"
              >
                <Trash2 className="h-4 w-4" strokeWidth={2} />
                ล้างช่อง
              </button>
              <button
                type="button"
                disabled={parsedList.length === 0}
                onClick={handleAddAll}
                className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-2 text-sm font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
              >
                <Plus className="h-5 w-5" strokeWidth={2} />
                เพิ่มเข้ารายการ ({parsedList.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Preview */}
      {parsedList.length > 0 && (
        <div className="space-y-2.5">
          <div className="px-1 text-xs font-bold text-[var(--color-ink-secondary)]">
            ตัวอย่างข้อมูลที่แยกได้ (
            <span className="font-mono tabular-nums">{parsedList.length}</span>)
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {parsedList.map((item, idx) => {
              const warns = item.warnings || [];
              const candCount = item.addressCandidates?.length || 0;
              const needsCheck = warns.length > 0 || !item.receiver_subdistrict;

              return (
                <div
                  key={idx}
                  className={`theme-surface space-y-2 bg-[var(--color-oneui-surface)] p-4 text-xs ${
                    needsCheck
                      ? 'rounded-l-[4px] rounded-r-[22px] border-l-4 border-l-[var(--color-warning-border)]'
                      : 'rounded-[22px]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="truncate text-[14px] font-bold text-[var(--color-ink-primary)]">
                      <span className="mr-1 font-mono text-xs tabular-nums text-[var(--color-ink-muted)]">
                        #{idx + 1}
                      </span>
                      {item.receiver_name || '(ไม่มีชื่อผู้รับ)'}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.isCod && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-segment-active-bg)] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                          <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                          {item.cod_amount ? Number(item.cod_amount).toLocaleString() : 'COD'}
                        </span>
                      )}
                      {item.receiver_subdistrict && item.addressConfidence !== 'missing' ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--color-success-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-success-ink)]">
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                          ตรงพื้นที่
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-ink)]">
                          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                          เลือกตำบล
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-[var(--color-ink-secondary)]">
                    <span className="text-[var(--color-ink-muted)]">โทร:</span>{' '}
                    <span className="select-text font-mono font-semibold tabular-nums text-[var(--color-ink-primary)]">
                      {item.receiver_telephone || '—'}
                    </span>
                  </div>
                  <div className="truncate text-[var(--color-ink-secondary)]">
                    <span className="text-[var(--color-ink-muted)]">ที่อยู่:</span>{' '}
                    {item.receiver_address || '—'}
                  </div>
                  <div className="rounded-[14px] bg-[var(--color-oneui-surface-alt)] px-3 py-2 text-[11px] font-semibold text-[var(--color-ink-primary)]">
                    {item.receiver_subdistrict
                      ? `${item.receiver_subdistrict} / ${item.receiver_district_state} / ${item.receiver_province_city} ${item.receiver_postalcode}`
                      : candCount > 0
                        ? `รอเลือกตำบล (${candCount} ตัวเลือก)`
                        : 'ไม่พบตำบล/อำเภอ/จังหวัด'}
                  </div>
                  {warns.length > 0 && (
                    <div className="space-y-0.5 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-warning-border)] bg-[var(--color-warning-surface)] px-3 py-2 text-[11px] text-[var(--color-warning-ink)]">
                      {warns.map((w, wi) => (
                        <div key={wi} className="flex items-start gap-1">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
