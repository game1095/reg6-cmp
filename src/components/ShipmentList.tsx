import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { summarizeItemErrors } from '../lib/errorSummary';
import { getBoxById, getServiceById } from '../lib/masterData';
import { validateShipmentItem } from '../lib/validator';
import type { CodDetailMode, MasterAddressItem, ShipmentItem } from '../types/cmp';

interface ShipmentListProps {
  items: ShipmentItem[];
  codDetailMode: CodDetailMode;
  onEditItem: (id: string) => void;
  onUpdateItem: (updated: ShipmentItem) => void;
  onDeleteItem: (id: string) => void;
  onAddBlankItem: () => void;
}

export const ShipmentList: React.FC<ShipmentListProps> = ({
  items,
  codDetailMode,
  onEditItem,
  onUpdateItem,
  onDeleteItem,
  onAddBlankItem,
}) => {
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
    <div className="space-y-3">
      {/* Single-Line List Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h3 className="truncate text-[16px] font-bold text-[var(--color-ink-primary)]">
            รายการพัสดุ (<span className="font-mono tabular-nums">{items.length}</span> ชิ้น)
          </h3>
          <p className="truncate text-xs text-[var(--color-ink-muted)]">
            เรียงจากล่าสุดก่อน · แตะเพื่อแก้ไข
          </p>
        </div>

        <button
          type="button"
          onClick={onAddBlankItem}
          className="theme-surface inline-flex min-h-[48px] shrink-0 select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-surface-press)] lg:border-transparent lg:bg-[var(--color-oneui-surface-alt)] lg:shadow-none"
        >
          <Plus className="h-4 w-4 text-[var(--color-ink-secondary)]" strokeWidth={2} />
          <span>เพิ่มรายการ</span>
        </button>
      </div>

      {items.length === 0 ? (
        <div className="theme-surface rounded-[26px] bg-[var(--color-oneui-surface)] px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-muted)]">
            <ClipboardList className="h-6 w-6" strokeWidth={2} />
          </div>
          <div className="mt-3 text-[15px] font-bold text-[var(--color-ink-primary)]">
            ยังไม่มีรายการพัสดุ
          </div>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            สแกนหน้าซองผ่านกล้อง หรือวางข้อมูลผู้รับ
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => {
            // Newest scanned item is at index 0 -> display descending scan order (#N down to #1)
            const orderNumber = items.length - idx;
            const issues = validateShipmentItem(item);
            const errors = issues.filter((i) => i.severity === 'error');
            const shortErrors = summarizeItemErrors(errors);

            const candidates = item.addressCandidates || [];
            const showCandidates = !item.receiver_subdistrict.trim() && candidates.length > 0;
            const isUnreviewed = item.reviewed === false;

            const svc = getServiceById(item.service_no);
            const box = getBoxById(item.box_id);
            const showPerItemCodQuickFill =
              item.isCod &&
              codDetailMode === 'per-item' &&
              (!item.cod_item_size || !item.cod_item_color || !item.cod_item_volume);

            return (
              <article
                key={item.id}
                className="theme-surface space-y-3 rounded-[26px] bg-[var(--color-oneui-surface)] p-4 sm:p-5"
              >
                {/* Row 1: Meta Pills (Order + Latest + Status) & Action Circles */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-segment-active-bg)] px-2 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                      #{orderNumber}
                    </span>

                    {idx === 0 && items.length > 1 && (
                      <span className="rounded-full bg-[var(--color-brand-red-tint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--color-brand-red-on-tint)]">
                        ล่าสุด
                      </span>
                    )}

                    {errors.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-error-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-error-ink)]">
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                        ตรวจ <span className="font-mono tabular-nums">{errors.length}</span> จุด
                      </span>
                    ) : isUnreviewed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-warning-ink)]">
                        <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                        ยังไม่ตรวจ
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-success-ink)]">
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                        ครบถ้วน
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditItem(item.id)}
                      aria-label="แก้ไขรายการ"
                      className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-secondary)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                    >
                      <Pencil className="h-5 w-5" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label="ลบรายการ"
                      className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-destructive-ink)] transition duration-200 active:scale-[0.97] active:bg-[var(--color-error-bg)]"
                    >
                      <Trash2 className="h-5 w-5" strokeWidth={2} />
                    </button>
                  </div>
                </div>

                {/* Row 2: Full-Width Recipient Identity + One UI Soft Address Readout */}
                <div
                  className="cursor-pointer space-y-2.5"
                  onClick={() => onEditItem(item.id)}
                >
                  <div className="space-y-0.5">
                    <div className="text-[16px] font-bold leading-snug text-[var(--color-ink-primary)]">
                      {item.receiver_name || '(ไม่มีชื่อผู้รับ)'}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.receiver_telephone && (
                        <span className="select-text font-mono text-[13px] font-medium tabular-nums text-[var(--color-ink-secondary)]">
                          {item.receiver_telephone}
                        </span>
                      )}
                      {item.isCod && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-segment-active-bg)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                          <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                          COD{' '}
                          {item.cod_amount
                            ? `${Number(item.cod_amount).toLocaleString()} บ.`
                            : 'รอระบุยอด'}
                        </span>
                      )}
                      {item.tracking_number && (
                        <span className="select-text rounded-full bg-[var(--color-oneui-surface-alt)] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-ink-primary)]">
                          {item.tracking_number}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Borderless Soft Filled Address Readout (One UI Surface Alt) */}
                  <div className="space-y-0.5 rounded-[18px] bg-[var(--color-oneui-surface-alt)] px-3.5 py-2.5">
                    <div className="text-[13px] leading-snug text-[var(--color-ink-secondary)]">
                      {item.receiver_address || '—'}
                    </div>
                    <div className="text-[13px] font-semibold leading-snug text-[var(--color-ink-primary)]">
                      {item.receiver_subdistrict ? (
                        <>
                          {item.receiver_subdistrict} / {item.receiver_district_state} /{' '}
                          {item.receiver_province_city}{' '}
                          <span className="font-mono tabular-nums">{item.receiver_postalcode}</span>
                        </>
                      ) : (
                        <span className="text-[var(--color-warning-ink)]">
                          รอเลือกตำบล{' '}
                          {item.receiver_postalcode && (
                            <span className="font-mono tabular-nums">
                              ({item.receiver_postalcode})
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
                    <span>{svc?.nameTh || item.service_no}</span>
                    <span>·</span>
                    <span>{box?.nameTh || item.box_id}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{item.total_weight} ก.</span>
                  </div>
                </div>

                {/* Row 3: Semantic Error Row (design.md Section 2.3) */}
                {shortErrors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onEditItem(item.id)}
                    className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3.5 py-2.5 text-left transition duration-150 active:scale-[0.98]"
                  >
                    <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--color-error-ink)]">
                      <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
                      <span className="truncate">{shortErrors.join(' · ')}</span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-[var(--color-error-ink)]">
                      <span>แก้ไข</span>
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                    </span>
                  </button>
                )}

                {/* Inline Subdistrict Candidates Picker (Borderless One UI Surface) */}
                {showCandidates && (
                  <div className="space-y-2 rounded-[18px] bg-[var(--color-oneui-surface-alt)] p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-warning-ink)]">
                      <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span>
                        เลือกตำบล รหัส{' '}
                        <span className="font-mono tabular-nums">
                          {item.receiver_postalcode || '—'}
                        </span>{' '}
                        ({candidates.length})
                      </span>
                    </div>
                    <div className="scroll-touch flex max-h-32 flex-wrap gap-1.5">
                      {candidates.map((c, ci) => (
                        <button
                          key={`${c.postalcode}-${c.subdistrict}-${c.district}-${ci}`}
                          type="button"
                          onClick={() => handlePickCandidate(item, c)}
                          className="min-h-[48px] select-none rounded-full bg-[var(--color-oneui-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-brand-red-tint)]"
                        >
                          {c.subdistrict}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Per-item COD quick inputs */}
                {showPerItemCodQuickFill && (
                  <div className="rounded-[18px] bg-[var(--color-oneui-surface-alt)] p-3.5">
                    <div className="mb-2 text-[11px] font-semibold text-[var(--color-ink-primary)]">
                      กรอกรายละเอียดสินค้า COD ซองนี้
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={item.cod_item_size}
                        onChange={(e) => onUpdateItem({ ...item, cod_item_size: e.target.value })}
                        placeholder="ขนาด"
                        className="min-h-[48px] rounded-[18px] bg-[var(--color-oneui-surface)] px-3 py-2 text-xs text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                      <input
                        type="text"
                        value={item.cod_item_color}
                        onChange={(e) => onUpdateItem({ ...item, cod_item_color: e.target.value })}
                        placeholder="สี"
                        className="min-h-[48px] rounded-[18px] bg-[var(--color-oneui-surface)] px-3 py-2 text-xs text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                      <input
                        type="number"
                        min={1}
                        value={item.cod_item_volume}
                        onChange={(e) =>
                          onUpdateItem({
                            ...item,
                            cod_item_volume: e.target.value.replace(/[^\d.]/g, ''),
                          })
                        }
                        placeholder="กรัม"
                        className="min-h-[48px] rounded-[18px] bg-[var(--color-oneui-surface)] px-3 py-2 font-mono text-xs tabular-nums text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-red)]"
                      />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
