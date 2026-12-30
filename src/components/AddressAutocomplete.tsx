import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin, Search } from 'lucide-react';
import { isExactMasterAddress, searchMasterAddresses } from '../lib/masterData';
import type { MasterAddressItem } from '../types/cmp';

interface AddressAutocompleteProps {
  subdistrict: string;
  district: string;
  province: string;
  postalcode: string;
  onSelect: (item: MasterAddressItem) => void;
  label?: string;
}

export const AddressAutocomplete: React.FC<AddressAutocompleteProps> = ({
  subdistrict,
  district,
  province,
  postalcode,
  onSelect,
  label = 'ค้นหาตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์',
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isMatched = isExactMasterAddress(subdistrict, district, province, postalcode);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    return searchMasterAddresses(query, 12);
  }, [query]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlePick = (item: MasterAddressItem) => {
    onSelect(item);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={containerRef} className="space-y-3">
      {label && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[13px] font-medium text-[#636366]">{label}</label>
          {isMatched ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#15803D]">
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
              ตรง Master Address
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#B45309]">
              <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
              รอเลือกพื้นที่
            </span>
          )}
        </div>
      )}

      {/* Pill Soft Search Box */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8E8E93]"
          strokeWidth={2}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="พิมพ์รหัสไปรษณีย์ หรือตำบล/อำเภอ เช่น 60000"
          className="min-h-[48px] w-full rounded-full bg-[#F1F3F6] py-2.5 pl-11 pr-4 text-[15px] text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
        />

        {open && query.trim().length > 0 && (
          <div className="scroll-touch absolute z-40 mt-2 max-h-60 w-full rounded-[22px] bg-white py-1 shadow-xl ring-1 ring-[#E6E6EA]">
            {results.length === 0 ? (
              <div className="px-4 py-3 text-xs text-[#8E8E93]">
                ไม่พบพื้นที่ที่ตรงกับ "{query}" ใน Master Address
              </div>
            ) : (
              results.map((item, idx) => (
                <div key={`${item.postalcode}-${item.subdistrict}-${item.district}-${idx}`}>
                  {idx > 0 && <div className="mx-4 border-t border-[#E6E6EA]" />}
                  <button
                    type="button"
                    onClick={() => handlePick(item)}
                    className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 px-4 py-2.5 text-left text-sm transition duration-150 hover:bg-[#F1F3F6] active:bg-[#FDECEE]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-[#636366]" strokeWidth={2} />
                      <span className="truncate font-semibold text-[#010101]">
                        {item.subdistrict}
                      </span>
                      <span className="truncate text-xs text-[#636366]">
                        / {item.district} / {item.province}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#F1F3F6] px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-[#010101]">
                      {item.postalcode}
                    </span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Selected 4-cell Borderless Readout */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-[18px] bg-[#F1F3F6] px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#8E8E93]">ตำบล / แขวง</div>
          <div className="mt-0.5 truncate text-[13px] font-bold text-[#010101]">
            {subdistrict || '—'}
          </div>
        </div>
        <div className="rounded-[18px] bg-[#F1F3F6] px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#8E8E93]">อำเภอ / เขต</div>
          <div className="mt-0.5 truncate text-[13px] font-bold text-[#010101]">
            {district || '—'}
          </div>
        </div>
        <div className="rounded-[18px] bg-[#F1F3F6] px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#8E8E93]">จังหวัด</div>
          <div className="mt-0.5 truncate text-[13px] font-bold text-[#010101]">
            {province || '—'}
          </div>
        </div>
        <div className="rounded-[18px] bg-[#F1F3F6] px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#8E8E93]">รหัสไปรษณีย์</div>
          <div className="mt-0.5 select-text font-mono text-[13px] font-bold tabular-nums text-[#010101]">
            {postalcode || '—'}
          </div>
        </div>
      </div>
    </div>
  );
};
