import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronRight,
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
  const prevNewestIdRef = useRef<string | null>(null);

  const newestId = items[0]?.id ?? null;

  // Always auto-focus the latest scanned item whenever a new scan arrives
  useEffect(() => {
    if (newestId && newestId !== prevNewestIdRef.current) {
      setSelectedId(newestId);
    }
    prevNewestIdRef.current = newestId;
  }, [newestId]);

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
    <section className="space-y-3 rounded-[26px] bg-white p-4 sm:p-5">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-[16px] font-bold text-[#010101]">ผลการสแกน</h3>
          <span className="shrink-0 rounded-full bg-[#F1F3F6] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#636366]">
            #{activeOrder} / {items.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenFullList}
          className="inline-flex min-h-[48px] shrink-0 select-none items-center gap-0.5 rounded-full bg-[#F1F3F6] px-4 py-2 text-xs font-semibold text-[#010101] transition duration-200 active:scale-[0.97] active:bg-[#E6E6EA]"
        >
          <span>ดูทั้งหมด</span>
          <ChevronRight className="h-4 w-4 text-[#636366]" strokeWidth={2} />
        </button>
      </div>

      {/* Horizontal Item Switcher (Newest First -> Descending) when > 1 item */}
      {items.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {items.map((it, idx) => {
            const orderNum = items.length - idx;
            const isActive = it.id === activeItem.id;
            const itErrors = validateShipmentItem(it).filter((i) => i.severity === 'error');
            const dotColor =
              itErrors.length > 0
                ? 'bg-[#B91C1C]'
                : it.reviewed === false
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#15803D]';

            return (
              <button
                key={it.id}
                type="button"
                onClick={() => setSelectedId(it.id)}
                className={`inline-flex min-h-[48px] shrink-0 select-none items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition duration-200 active:scale-[0.97] ${
                  isActive
                    ? 'bg-[#141416] text-white'
                    : 'bg-[#F1F3F6] text-[#636366] active:bg-[#E6E6EA]'
                }`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                <span className="font-mono tabular-nums">
                  {idx === 0 ? `ล่าสุด #${orderNum}` : `#${orderNum}`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="mx-4 border-t border-[#E6E6EA]" />

      {/* Recipient Identity + One UI Soft Address Readout */}
      <div className="space-y-3">
        <div
          className="cursor-pointer space-y-2.5"
          onClick={() => onEditItem(activeItem.id)}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[16px] font-bold leading-snug text-[#010101]">
                {activeItem.receiver_name || '(ไม่พบชื่อผู้รับ)'}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeItem.receiver_telephone && (
                  <span className="select-text font-mono text-[13px] font-medium tabular-nums text-[#636366]">
                    {activeItem.receiver_telephone}
                  </span>
                )}
                {activeItem.isCod && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#141416] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white">
                    <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                    COD{' '}
                    {activeItem.cod_amount
                      ? `${Number(activeItem.cod_amount).toLocaleString()} บ.`
                      : 'รอระบุยอด'}
                  </span>
                )}
                {activeItem.tracking_number && (
                  <span className="select-text rounded-full bg-[#F1F3F6] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#010101]">
                    {activeItem.tracking_number}
                  </span>
                )}
              </div>
            </div>

            {errors.length > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FEF2F2] px-2.5 py-1 text-[11px] font-semibold text-[#991B1B]">
                <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                ตรวจ <span className="font-mono tabular-nums">{errors.length}</span> จุด
              </span>
            ) : isUnreviewed ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#B45309]">
                <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                ยังไม่ตรวจ
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                ครบถ้วน
              </span>
            )}
          </div>

          {/* Borderless Soft Filled Address Readout (One UI Surface Alt) */}
          <div className="space-y-0.5 rounded-[18px] bg-[#F1F3F6] px-3.5 py-2.5">
            <div className="text-[13px] leading-snug text-[#636366]">
              {activeItem.receiver_address || '—'}
            </div>
            <div className="text-[13px] font-semibold leading-snug text-[#010101]">
              {activeItem.receiver_subdistrict ? (
                <>
                  {activeItem.receiver_subdistrict} / {activeItem.receiver_district_state} /{' '}
                  {activeItem.receiver_province_city}{' '}
                  <span className="font-mono tabular-nums">{activeItem.receiver_postalcode}</span>
                </>
              ) : (
                <span className="text-[#B45309]">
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

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-0.5 text-[11px] font-medium text-[#8E8E93]">
            <span>{svc?.nameTh || activeItem.service_no}</span>
            <span>·</span>
            <span>{box?.nameTh || activeItem.box_id}</span>
            <span>·</span>
            <span className="font-mono tabular-nums">{activeItem.total_weight} ก.</span>
          </div>
        </div>

        {/* Semantic Error Row (design.md Section 2.2: border-l-4 #B91C1C + bg #FEF2F2) */}
        {shortErrors.length > 0 && (
          <button
            type="button"
            onClick={() => onEditItem(activeItem.id)}
            className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[#B91C1C] bg-[#FEF2F2] px-3.5 py-2.5 text-left transition duration-150 active:scale-[0.98]"
          >
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="truncate">{shortErrors.join(' · ')}</span>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#991B1B]" strokeWidth={2} />
          </button>
        )}

        {/* Inline Subdistrict Candidates Picker (Borderless One UI Surface) */}
        {showCandidates && (
          <div className="space-y-2 rounded-[18px] bg-[#F1F3F6] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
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
                  className="min-h-[48px] select-none rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#010101] active:scale-[0.97] active:bg-[#FDECEE]"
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
            className="inline-flex min-h-[48px] flex-1 select-none items-center justify-center gap-1.5 rounded-full bg-[#F1F3F6] px-4 py-2.5 text-[13px] font-semibold text-[#010101] transition duration-200 active:scale-[0.97] active:bg-[#E6E6EA]"
          >
            <Pencil className="h-4 w-4 text-[#636366]" strokeWidth={2} />
            <span>ตรวจ / แก้ไขข้อมูล</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteItem(activeItem.id)}
            aria-label="ลบรายการนี้"
            className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#B91C1C] transition duration-200 active:scale-[0.97] active:bg-[#FEF2F2]"
          >
            <Trash2 className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>
      </div>
    </section>
  );
};
