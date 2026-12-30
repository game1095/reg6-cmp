import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MapPin,
  Pencil,
  Trash2,
} from 'lucide-react';
import { summarizeItemErrors } from '../lib/errorSummary';
import { getBoxById, getServiceById } from '../lib/masterData';
import { validateShipmentItem } from '../lib/validator';
import type { MasterAddressItem, ShipmentItem } from '../types/cmp';

interface CameraRecentResultsProps {
  items: ShipmentItem[];
  onEditItem: (id: string) => void;
  onUpdateItem: (updated: ShipmentItem) => void;
  onDeleteItem: (id: string) => void;
  onOpenFullList: () => void;
}

export const CameraRecentResults: React.FC<CameraRecentResultsProps> = ({
  items,
  onEditItem,
  onUpdateItem,
  onDeleteItem,
  onOpenFullList,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerFilter, setPickerFilter] = useState<'all' | 'issues'>('all');
  const prevNewestIdRef = useRef<string | null>(null);

  const newestId = items[0]?.id ?? null;

  // Always auto-focus the latest scanned item whenever a new scan arrives
  useEffect(() => {
    if (newestId && newestId !== prevNewestIdRef.current) {
      setSelectedId(newestId);
      setPickerOpen(false);
    }
    prevNewestIdRef.current = newestId;
  }, [newestId]);

  const itemStats = useMemo(() => {
    const errorCounts = new Map<string, number>();
    let withErrors = 0;
    let readyCount = 0;
    for (const it of items) {
      const errLen = validateShipmentItem(it).filter((i) => i.severity === 'error').length;
      errorCounts.set(it.id, errLen);
      if (errLen > 0) withErrors++;
      else if (it.reviewed !== false) readyCount++;
    }
    return { errorCounts, withErrors, readyCount };
  }, [items]);

  if (items.length === 0) return null;

  const selectedIndex = Math.max(
    0,
    selectedId ? items.findIndex((it) => it.id === selectedId) : 0,
  );
  const activeItem = items[selectedIndex] || items[0];
  const activeOrder = items.length - selectedIndex;

  const issues = validateShipmentItem(activeItem);
  const errors = issues.filter((i) => i.severity === 'error');
  const shortErrors = summarizeItemErrors(errors);

  const candidates = activeItem.addressCandidates || [];
  const showCandidates = !activeItem.receiver_subdistrict.trim() && candidates.length > 0;
  const isUnreviewed = activeItem.reviewed === false;

  const svc = getServiceById(activeItem.service_no);
  const box = getBoxById(activeItem.box_id);

  const activeDotColor =
    errors.length > 0
      ? 'bg-[var(--color-error-border)]'
      : isUnreviewed
        ? 'bg-[var(--color-warning-border)]'
        : 'bg-[var(--color-success-ink)]';

  const canGoOlder = selectedIndex < items.length - 1;
  const canGoNewer = selectedIndex > 0;

  const handleGoOlder = () => {
    if (!canGoOlder) return;
    setSelectedId(items[selectedIndex + 1].id);
  };

  const handleGoNewer = () => {
    if (!canGoNewer) return;
    setSelectedId(items[selectedIndex - 1].id);
  };

  const filteredPickerItems =
    pickerFilter === 'issues' && itemStats.withErrors > 0
      ? items.filter((it) => (itemStats.errorCounts.get(it.id) ?? 0) > 0)
      : items;

  const handlePickCandidate = (item: ShipmentItem, c: MasterAddressItem) => {
    onUpdateItem({
      ...item,
      receiver_subdistrict: c.subdistrict,
      receiver_district_state: c.district,
      receiver_province_city: c.province,
      receiver_postalcode: c.postalcode,
      addressConfidence: 'exact',
      addressCandidates: [],
    });
  };

  return (
    <section className="theme-surface space-y-3 rounded-[26px] bg-[var(--color-oneui-surface)] p-4 sm:p-5">
      {/* Focus Block Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[16px] font-bold text-[var(--color-ink-primary)]">
              ผลการสแกน
            </h3>
            <span className="shrink-0 rounded-full bg-[var(--color-oneui-surface-alt)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-ink-secondary)]">
              {items.length} ซอง
            </span>
          </div>
          {items.length > 1 && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] font-semibold">
              {itemStats.readyCount > 0 && (
                <span className="text-[var(--color-success-ink)]">
                  ครบ <span className="font-mono tabular-nums">{itemStats.readyCount}</span>
                </span>
              )}
              {itemStats.withErrors > 0 && (
                <span className="text-[var(--color-error-ink)]">
                  รอตรวจ <span className="font-mono tabular-nums">{itemStats.withErrors}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenFullList}
          className="inline-flex min-h-[48px] shrink-0 select-none items-center gap-0.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
        >
          <span>ดูทั้งหมด</span>
          <ChevronRight className="h-4 w-4 text-[var(--color-ink-secondary)]" strokeWidth={2} />
        </button>
      </div>

      {/* One UI Capsule Stepper + Expandable Vertical Picker (Zero Horizontal Scroll) */}
      {items.length > 1 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1 rounded-full bg-[var(--color-oneui-surface-alt)] p-1">
            <button
              type="button"
              onClick={handleGoOlder}
              disabled={!canGoOlder}
              aria-label="ซองก่อนหน้า"
              className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)] disabled:bg-transparent disabled:text-[var(--color-ink-muted)]/50"
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              className="flex min-h-[48px] min-w-0 flex-1 select-none items-center justify-center gap-2 rounded-full px-2 text-xs font-semibold text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.98]"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${activeDotColor}`} />
              <span className="truncate font-mono text-[13px] font-bold tabular-nums">
                ซอง #{activeOrder} / {items.length}
              </span>
              {selectedIndex === 0 && (
                <span className="shrink-0 rounded-full bg-[var(--color-segment-active-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-segment-active-ink)]">
                  ล่าสุด
                </span>
              )}
              {pickerOpen ? (
                <ChevronUp
                  className="h-4 w-4 shrink-0 text-[var(--color-ink-secondary)]"
                  strokeWidth={2}
                />
              ) : (
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-[var(--color-ink-secondary)]"
                  strokeWidth={2}
                />
              )}
            </button>

            <button
              type="button"
              onClick={handleGoNewer}
              disabled={!canGoNewer}
              aria-label="ซองถัดไป"
              className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)] disabled:bg-transparent disabled:text-[var(--color-ink-muted)]/50"
            >
              <ChevronRight className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>

          {/* Expandable Vertical Selector List (One UI Soft Inset Panel) */}
          {pickerOpen && (
            <div className="space-y-2 rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-2">
              {itemStats.withErrors > 0 && itemStats.withErrors < items.length && (
                <div className="grid grid-cols-2 gap-1 rounded-full bg-[var(--color-oneui-surface)] p-1">
                  <button
                    type="button"
                    onClick={() => setPickerFilter('all')}
                    className={`min-h-[48px] select-none rounded-full px-3 text-xs font-semibold transition duration-200 active:scale-[0.97] ${
                      pickerFilter === 'all'
                        ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                        : 'text-[var(--color-ink-secondary)]'
                    }`}
                  >
                    ทั้งหมด (<span className="font-mono tabular-nums">{items.length}</span>)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerFilter('issues')}
                    className={`min-h-[48px] select-none rounded-full px-3 text-xs font-semibold transition duration-200 active:scale-[0.97] ${
                      pickerFilter === 'issues'
                        ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                        : 'text-[var(--color-error-ink)]'
                    }`}
                  >
                    รอตรวจ (<span className="font-mono tabular-nums">{itemStats.withErrors}</span>)
                  </button>
                </div>
              )}

              <div className="scroll-touch max-h-60 space-y-1">
                {filteredPickerItems.map((it) => {
                  const idx = items.findIndex((x) => x.id === it.id);
                  const orderNum = items.length - idx;
                  const isActive = it.id === activeItem.id;
                  const errCount = itemStats.errorCounts.get(it.id) ?? 0;
                  const dotColor =
                    errCount > 0
                      ? 'bg-[var(--color-error-border)]'
                      : it.reviewed === false
                        ? 'bg-[var(--color-warning-border)]'
                        : 'bg-[var(--color-success-ink)]';

                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(it.id);
                        setPickerOpen(false);
                      }}
                      className={`flex min-h-[48px] w-full select-none items-center justify-between gap-2.5 rounded-[16px] px-3 py-2 text-left transition duration-200 active:scale-[0.98] ${
                        isActive
                          ? 'bg-[var(--color-brand-red-tint)] ring-[1.5px] ring-[var(--color-brand-red)]'
                          : 'bg-[var(--color-oneui-surface)] active:bg-[var(--color-oneui-press)]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[var(--color-ink-secondary)]">
                          #{orderNum}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`truncate text-[13px] font-semibold ${
                              isActive
                                ? 'text-[var(--color-brand-red-on-tint)]'
                                : 'text-[var(--color-ink-primary)]'
                            }`}
                          >
                            {it.receiver_name || '(ไม่พบชื่อผู้รับ)'}
                          </div>
                          <div className="truncate text-[11px] text-[var(--color-ink-secondary)]">
                            {it.receiver_subdistrict
                              ? `${it.receiver_subdistrict} · ${it.receiver_postalcode}`
                              : it.receiver_postalcode || 'รอระบุพื้นที่'}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {idx === 0 && (
                          <span className="rounded-full bg-[var(--color-segment-active-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-segment-active-ink)]">
                            ล่าสุด
                          </span>
                        )}
                        {errCount > 0 ? (
                          <span className="rounded-full bg-[var(--color-error-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-error-ink)]">
                            ตรวจ {errCount}
                          </span>
                        ) : it.reviewed === false ? (
                          <span className="rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-ink)]">
                            รอตรวจ
                          </span>
                        ) : (
                          <CheckCircle2
                            className="h-4 w-4 text-[var(--color-success-ink)]"
                            strokeWidth={2}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mx-4 border-t border-[var(--color-divider)]" />

      {/* Recipient Identity + One UI Soft Address Readout */}
      <div className="space-y-3">
        <div
          className="cursor-pointer space-y-2.5"
          onClick={() => onEditItem(activeItem.id)}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[16px] font-bold leading-snug text-[var(--color-ink-primary)]">
                {activeItem.receiver_name || '(ไม่พบชื่อผู้รับ)'}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeItem.receiver_telephone && (
                  <span className="select-text font-mono text-[13px] font-medium tabular-nums text-[var(--color-ink-secondary)]">
                    {activeItem.receiver_telephone}
                  </span>
                )}
                {activeItem.isCod && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-segment-active-bg)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                    <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                    COD{' '}
                    {activeItem.cod_amount
                      ? `${Number(activeItem.cod_amount).toLocaleString()} บ.`
                      : 'รอระบุยอด'}
                  </span>
                )}
                {activeItem.tracking_number && (
                  <span className="select-text rounded-full bg-[var(--color-oneui-surface-alt)] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-ink-primary)]">
                    {activeItem.tracking_number}
                  </span>
                )}
              </div>
            </div>

            {errors.length > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-error-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-error-ink)]">
                <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                ตรวจ <span className="font-mono tabular-nums">{errors.length}</span> จุด
              </span>
            ) : isUnreviewed ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-warning-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-warning-ink)]">
                <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                ยังไม่ตรวจ
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-success-ink)]">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                ครบถ้วน
              </span>
            )}
          </div>

          {/* Borderless Soft Filled Address Readout (One UI Surface Alt) */}
          <div className="space-y-0.5 rounded-[18px] bg-[var(--color-oneui-surface-alt)] px-3.5 py-2.5">
            <div className="text-[13px] leading-snug text-[var(--color-ink-secondary)]">
              {activeItem.receiver_address || '—'}
            </div>
            <div className="text-[13px] font-semibold leading-snug text-[var(--color-ink-primary)]">
              {activeItem.receiver_subdistrict ? (
                <>
                  {activeItem.receiver_subdistrict} / {activeItem.receiver_district_state} /{' '}
                  {activeItem.receiver_province_city}{' '}
                  <span className="font-mono tabular-nums">{activeItem.receiver_postalcode}</span>
                </>
              ) : (
                <span className="text-[var(--color-warning-ink)]">
                  รอเลือกตำบล{' '}
                  {activeItem.receiver_postalcode && (
                    <span className="font-mono tabular-nums">
                      ({activeItem.receiver_postalcode})
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
            <span>{svc?.nameTh || activeItem.service_no}</span>
            <span>·</span>
            <span>{box?.nameTh || activeItem.box_id}</span>
            <span>·</span>
            <span className="font-mono tabular-nums">{activeItem.total_weight} ก.</span>
          </div>
        </div>

        {/* Semantic Error Row (design.md Section 2.3) */}
        {shortErrors.length > 0 && (
          <button
            type="button"
            onClick={() => onEditItem(activeItem.id)}
            className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3.5 py-2.5 text-left transition duration-150 active:scale-[0.98]"
          >
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--color-error-ink)]">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="truncate">{shortErrors.join(' · ')}</span>
            </div>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[var(--color-error-ink)]"
              strokeWidth={2}
            />
          </button>
        )}

        {/* Inline Subdistrict Candidates Picker (Borderless One UI Surface) */}
        {showCandidates && (
          <div className="space-y-2 rounded-[18px] bg-[var(--color-oneui-surface-alt)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-warning-ink)]">
              <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>
                เลือกตำบล รหัส{' '}
                <span className="font-mono tabular-nums">{activeItem.receiver_postalcode}</span>
              </span>
            </div>
            <div className="scroll-touch flex max-h-28 flex-wrap gap-1.5">
              {candidates.map((c, idx) => (
                <button
                  key={`${c.postalcode}-${c.subdistrict}-${c.district}-${idx}`}
                  type="button"
                  onClick={() => handlePickCandidate(activeItem, c)}
                  className="min-h-[48px] select-none rounded-full bg-[var(--color-oneui-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-brand-red-tint)]"
                >
                  {c.subdistrict}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* One UI Capsule Action Row */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onEditItem(activeItem.id)}
            className="inline-flex min-h-[48px] flex-1 select-none items-center justify-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
          >
            <Pencil className="h-4 w-4 text-[var(--color-ink-secondary)]" strokeWidth={2} />
            <span>ตรวจ / แก้ไขข้อมูล</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteItem(activeItem.id)}
            aria-label="ลบรายการนี้"
            className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-error-bg)]"
          >
            <Trash2 className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>
      </div>
    </section>
  );
};
