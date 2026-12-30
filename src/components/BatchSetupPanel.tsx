import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  Star,
  Truck,
  User,
  X,
} from "lucide-react";
import { useAndroidBackGuard } from "../hooks/useAndroidBackGuard";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useCmpFavorites } from "../hooks/useCmpFavorites";
import { useKeyboardOpen } from "../hooks/useKeyboardOpen";
import {
  CMP_META,
  POPULAR_BOX_IDS,
  POPULAR_SERVICE_IDS,
  getBoxById,
  getCodAddonForService,
  getCompatibleAddons,
  getServiceById,
} from "../lib/masterData";
import { settleWarnings } from "../lib/reviewState";
import { formatWeightVolume } from "../lib/shipmentFactory";
import {
  parseSenderBlock,
  sanitizePhone,
  type ParsedSenderFields,
} from "../lib/thaiParser";
import { AddressAutocomplete } from "./AddressAutocomplete";
import { SenderScannerModal } from "./SenderScannerModal";
import type {
  BatchDefaults,
  MasterAddressItem,
  SenderConfig,
} from "../types/cmp";

interface BatchSetupPanelProps {
  step: 1 | 2 | 3 | 4;
  defaults: BatchDefaults;
  onChange: (next: BatchDefaults) => void;
  onPrev: () => void;
  onNext: () => void;
}

const POPULAR_SERVICE_LABELS: Record<string, { title: string; sub?: string }> =
  {
    "2572": { title: "EMS ในประเทศ", sub: "ด่วนพิเศษ" },
    "500006": { title: "ลงทะเบียน (ซอง)", sub: "จดหมายในประเทศ" },
    "500007": { title: "ลงทะเบียน (หีบห่อ)", sub: "จดหมายในประเทศ" },
    "2580": { title: "จดหมายธรรมดา", sub: "ซองในประเทศ" },
    "356420": { title: "eCo-Post", sub: "ประหยัด ตรวจสอบได้" },
    "2579": { title: "พัสดุไปรษณีย์", sub: "มาตรฐาน" },
    "363473": { title: "EMS ขนาดใหญ่", sub: "ชิ้นใหญ่" },
    "8509": { title: "EMS Jumbo", sub: "คิดตามน้ำหนัก" },
  };

const POPULAR_BOX_SHORT_LABELS: Record<string, string> = {
  "302": "กล่อง ก.",
  "303": "กล่อง ข.",
  "304": "กล่อง ค.",
  "305": "กล่อง ง.",
  "319": "ซอง DL",
  "320": "ซอง C5",
  "321": "ซอง C4",
  "316": "ซอง A4",
  "436": "กำหนดเอง",
};

const WEIGHT_PRESETS = ["100", "250", "500", "1000"];

const WEIGHT_SLIDER_STOPS: readonly number[] = [
  50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800,
  850, 900, 950, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900,
  2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000, 10000,
  11000, 12000, 13000, 14000, 15000, 16000, 17000, 18000, 19000, 20000,
];

function weightToSliderIndex(weight: number): number {
  if (!Number.isFinite(weight) || weight <= WEIGHT_SLIDER_STOPS[0]) return 0;
  const lastIdx = WEIGHT_SLIDER_STOPS.length - 1;
  if (weight >= WEIGHT_SLIDER_STOPS[lastIdx]) return lastIdx;
  let closestIdx = 0;
  let minDiff = Math.abs(weight - WEIGHT_SLIDER_STOPS[0]);
  for (let i = 1; i <= lastIdx; i++) {
    const diff = Math.abs(weight - WEIGHT_SLIDER_STOPS[i]);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = i;
    }
  }
  return closestIdx;
}

function stepWeightValue(current: number, direction: -1 | 1): number {
  const safe = Number.isFinite(current) && current > 0 ? current : 0;
  const last = WEIGHT_SLIDER_STOPS[WEIGHT_SLIDER_STOPS.length - 1];
  if (direction === 1) {
    if (safe >= last) return safe + 1000;
    const next = WEIGHT_SLIDER_STOPS.find((v) => v > safe);
    return next ?? last;
  }
  if (safe > last) return Math.max(last, safe - 1000);
  for (let i = WEIGHT_SLIDER_STOPS.length - 1; i >= 0; i--) {
    if (WEIGHT_SLIDER_STOPS[i] < safe) return WEIGHT_SLIDER_STOPS[i];
  }
  return WEIGHT_SLIDER_STOPS[0];
}

export const BatchSetupPanel: React.FC<BatchSetupPanelProps> = ({
  step,
  defaults,
  onChange,
  onPrev,
  onNext,
}) => {
  const keyboardOpen = useKeyboardOpen();
  const {
    favoriteServiceIds,
    favoriteBoxIds,
    toggleFavoriteService,
    toggleFavoriteBox,
  } = useCmpFavorites();
  const [senderPaste, setSenderPaste] = useState("");
  const [showSenderPaste, setShowSenderPaste] = useState(false);
  const [showSenderScanner, setShowSenderScanner] = useState(false);
  const [senderWarnings, setSenderWarnings] = useState<string[]>([]);
  const [senderWeakLines, setSenderWeakLines] = useState<string[]>([]);
  const [senderCandidates, setSenderCandidates] = useState<MasterAddressItem[]>(
    [],
  );

  const [serviceSheetOpen, setServiceSheetOpen] = useState(false);
  const [serviceSheetFilter, setServiceSheetFilter] = useState<"all" | "fav">(
    "all",
  );
  const [serviceSearch, setServiceSearch] = useState("");
  const [addonsExpanded, setAddonsExpanded] = useState(
    () => defaults.additional_service_nos.length > 0,
  );

  const [boxSheetOpen, setBoxSheetOpen] = useState(false);
  const [boxSheetFilter, setBoxSheetFilter] = useState<"all" | "fav">("all");
  const [boxSearch, setBoxSearch] = useState("");

  useAndroidBackGuard(serviceSheetOpen, () => setServiceSheetOpen(false));
  useAndroidBackGuard(boxSheetOpen, () => setBoxSheetOpen(false));
  useBodyScrollLock(serviceSheetOpen || boxSheetOpen);

  const compatibleAddons = useMemo(
    () =>
      getCompatibleAddons(defaults.service_no).filter(
        (a) => a.type !== "COD_ADDON",
      ),
    [defaults.service_no],
  );
  const codAddon = useMemo(
    () => getCodAddonForService(defaults.service_no),
    [defaults.service_no],
  );

  const favServiceSet = useMemo(
    () => new Set(favoriteServiceIds),
    [favoriteServiceIds],
  );
  const favBoxSet = useMemo(() => new Set(favoriteBoxIds), [favoriteBoxIds]);

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (serviceSheetFilter === "fav") {
      const favItems = favoriteServiceIds
        .map((id) => getServiceById(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      return !q
        ? favItems
        : favItems.filter(
            (s) =>
              s.id.includes(q) ||
              s.nameTh.toLowerCase().includes(q) ||
              s.nameEn.toLowerCase().includes(q),
          );
    }
    const matched = !q
      ? CMP_META.services
      : CMP_META.services.filter(
          (s) =>
            s.id.includes(q) ||
            s.nameTh.toLowerCase().includes(q) ||
            s.nameEn.toLowerCase().includes(q),
        );
    if (!q && favServiceSet.size > 0) {
      const favItems = favoriteServiceIds
        .map((id) => getServiceById(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      return [...favItems, ...matched.filter((s) => !favServiceSet.has(s.id))];
    }
    return matched;
  }, [serviceSearch, serviceSheetFilter, favoriteServiceIds, favServiceSet]);

  const filteredBoxes = useMemo(() => {
    const q = boxSearch.trim().toLowerCase();
    if (boxSheetFilter === "fav") {
      const favItems = favoriteBoxIds
        .map((id) => getBoxById(id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b));
      return !q
        ? favItems
        : favItems.filter(
            (b) =>
              b.id.includes(q) ||
              b.nameTh.toLowerCase().includes(q) ||
              b.nameEn.toLowerCase().includes(q),
          );
    }
    const matched = !q
      ? CMP_META.boxes
      : CMP_META.boxes.filter(
          (b) =>
            b.id.includes(q) ||
            b.nameTh.toLowerCase().includes(q) ||
            b.nameEn.toLowerCase().includes(q),
        );
    if (!q && favBoxSet.size > 0) {
      const favItems = favoriteBoxIds
        .map((id) => getBoxById(id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b));
      return [...favItems, ...matched.filter((b) => !favBoxSet.has(b.id))];
    }
    return matched;
  }, [boxSearch, boxSheetFilter, favoriteBoxIds, favBoxSet]);

  const popularServicesWithoutFavs = useMemo(
    () => POPULAR_SERVICE_IDS.filter((id) => !favServiceSet.has(id)),
    [favServiceSet],
  );
  const popularBoxesWithoutFavs = useMemo(
    () => POPULAR_BOX_IDS.filter((id) => !favBoxSet.has(id)),
    [favBoxSet],
  );

  const selectedService = getServiceById(defaults.service_no);
  const selectedBox = getBoxById(defaults.box_id);
  const isCustomServiceSelected =
    !POPULAR_SERVICE_IDS.includes(defaults.service_no) &&
    !favServiceSet.has(defaults.service_no);
  const isCustomBoxFromList =
    !POPULAR_BOX_IDS.includes(defaults.box_id) &&
    !favBoxSet.has(defaults.box_id);

  const updateSenderWithSettle = (
    nextSender: SenderConfig,
    extraCod?: Partial<BatchDefaults["codDefaults"]>,
  ) => {
    const settled = settleWarnings(
      { ...defaults.sender, warnings: senderWarnings },
      { ...nextSender, warnings: senderWarnings },
      "sender",
    );
    setSenderWarnings(settled.warnings ?? []);
    if (nextSender.sender_subdistrict.trim()) {
      setSenderCandidates([]);
    }
    onChange({
      ...defaults,
      sender: nextSender,
      codDefaults: extraCod
        ? { ...defaults.codDefaults, ...extraCod }
        : defaults.codDefaults,
    });
  };

  const applyParsedSender = (parsed: ParsedSenderFields) => {
    setSenderWarnings(parsed.warnings || []);
    setSenderWeakLines(parsed.weakLines || []);
    setSenderCandidates(
      parsed.sender_subdistrict ? [] : parsed.addressCandidates || [],
    );

    onChange({
      ...defaults,
      sender: {
        ...defaults.sender,
        sender_name: parsed.sender_name || defaults.sender.sender_name,
        sender_telephone:
          parsed.sender_telephone || defaults.sender.sender_telephone,
        sender_address: parsed.sender_address || defaults.sender.sender_address,
        sender_subdistrict: parsed.sender_subdistrict,
        sender_district_state:
          parsed.sender_district_state || defaults.sender.sender_district_state,
        sender_province_city:
          parsed.sender_province_city || defaults.sender.sender_province_city,
        sender_postalcode:
          parsed.sender_postalcode || defaults.sender.sender_postalcode,
      },
      codDefaults: {
        ...defaults.codDefaults,
        cod_phone_number: defaults.codDefaults.codPhoneCustom
          ? defaults.codDefaults.cod_phone_number
          : parsed.sender_telephone || defaults.codDefaults.cod_phone_number,
      },
    });
  };

  const handleSmartPasteSender = () => {
    if (!senderPaste.trim()) return;
    applyParsedSender(parseSenderBlock(senderPaste));
    setShowSenderPaste(false);
    setSenderPaste("");
  };

  const handleServiceChange = (newServiceId: string) => {
    const nextCompat = new Set(
      getCompatibleAddons(newServiceId).map((a) => a.id),
    );
    onChange({
      ...defaults,
      service_no: newServiceId,
      additional_service_nos: defaults.additional_service_nos.filter((id) =>
        nextCompat.has(id),
      ),
    });
  };

  const handleWeightChange = (rawWeight: string) => {
    const clean = rawWeight.replace(/\D/g, "");
    onChange({
      ...defaults,
      total_weight: clean,
      codDefaults: {
        ...defaults.codDefaults,
        cod_item_volume: defaults.codDefaults.codVolumeCustom
          ? defaults.codDefaults.cod_item_volume
          : formatWeightVolume(clean),
      },
    });
  };

  const toggleAddon = (addonId: string) => {
    const exists = defaults.additional_service_nos.includes(addonId);
    onChange({
      ...defaults,
      additional_service_nos: exists
        ? defaults.additional_service_nos.filter((id) => id !== addonId)
        : [...defaults.additional_service_nos, addonId],
    });
  };

  const nextLabel =
    step === 1
      ? "ถัดไป: บริการ"
      : step === 2
        ? "ถัดไป: บรรจุภัณฑ์"
        : step === 3
          ? "ถัดไป: COD"
          : "ถัดไป: สแกนผู้รับ";

  const hasSenderNotices =
    senderWarnings.length > 0 || senderWeakLines.length > 0;
  const activeAddonCount = defaults.additional_service_nos.filter((id) =>
    compatibleAddons.some((a) => a.id === id),
  ).length;

  const numericWeight = Number.parseInt(defaults.total_weight, 10) || 0;
  const weightSliderIdx = weightToSliderIndex(numericWeight);
  const weightSliderPercent =
    (weightSliderIdx / (WEIGHT_SLIDER_STOPS.length - 1)) * 100;
  const weightKgLabel =
    numericWeight >= 1000
      ? `${Number((numericWeight / 1000).toFixed(2))} กก.`
      : null;

  return (
    <div className="pb-bottom-bar mx-auto flex w-full max-w-3xl flex-col gap-3.5">
      {/* STEP 1: ข้อมูลผู้ส่ง — Focus Block + Segmented Pill Control + Soft Filled Inputs */}
      {step === 1 && (
        <section className="space-y-4 rounded-[26px] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[#010101]">
              ข้อมูลผู้ส่ง
            </h2>
            <label className="inline-flex min-h-[48px] cursor-pointer select-none items-center gap-2 rounded-full bg-[#F1F3F6] px-4 py-2 text-xs font-semibold text-[#010101]">
              <input
                type="checkbox"
                checked={defaults.useSameSenderForAll}
                onChange={(e) =>
                  onChange({
                    ...defaults,
                    useSameSenderForAll: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded accent-[#D31924]"
              />
              <span>ใช้ทุกรายการ</span>
            </label>
          </div>

          {/* One UI Full-Width Segmented Pill Control */}
          <div className="grid grid-cols-2 gap-1 rounded-full bg-[#F1F3F6] p-1">
            <button
              type="button"
              onClick={() => {
                setShowSenderPaste(false);
                setShowSenderScanner(true);
              }}
              className={`flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                !showSenderPaste
                  ? "bg-[#141416] text-white"
                  : "text-[#636366] active:bg-[#E6E6EA]"
              }`}
            >
              <Camera className="h-4 w-4" strokeWidth={2} />
              <span>สแกนซอง</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSenderPaste((v) => !v)}
              className={`flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                showSenderPaste
                  ? "bg-[#141416] text-white"
                  : "text-[#636366] active:bg-[#E6E6EA]"
              }`}
            >
              <ClipboardPaste className="h-4 w-4" strokeWidth={2} />
              <span>วางแยกช่อง</span>
            </button>
          </div>

          {hasSenderNotices && (
            <div className="space-y-1.5 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[#F59E0B] bg-[#FFFBEB] p-3.5 text-xs text-[#B45309]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>กรุณาตรวจสอบข้อมูลผู้ส่ง</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSenderWarnings([]);
                    setSenderWeakLines([]);
                  }}
                  className="min-h-[48px] select-none rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#010101] active:scale-[0.97]"
                >
                  ตรวจแล้ว
                </button>
              </div>
              {senderWarnings.map((w, i) => (
                <div key={`sw-${i}`} className="pl-5">
                  • {w}
                </div>
              ))}
              {senderWeakLines.length > 0 && (
                <div className="pl-5 text-[11px]">
                  <strong>อ่านไม่ชัด:</strong> {senderWeakLines.join(" · ")}
                </div>
              )}
            </div>
          )}

          {!defaults.sender.sender_subdistrict.trim() &&
            senderCandidates.length > 0 && (
              <div className="space-y-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[#F59E0B] bg-[#FFFBEB] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                  <MapPin className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>
                    เลือกตำบลผู้ส่ง รหัส{" "}
                    <span className="font-mono tabular-nums">
                      {defaults.sender.sender_postalcode || "—"}
                    </span>{" "}
                    ({senderCandidates.length})
                  </span>
                </div>
                <div className="scroll-touch flex max-h-36 flex-wrap gap-1.5">
                  {senderCandidates.map((c, idx) => (
                    <button
                      key={`${c.postalcode}-${c.subdistrict}-${c.district}-${idx}`}
                      type="button"
                      onClick={() =>
                        updateSenderWithSettle({
                          ...defaults.sender,
                          sender_subdistrict: c.subdistrict,
                          sender_district_state: c.district,
                          sender_province_city: c.province,
                          sender_postalcode: c.postalcode,
                        })
                      }
                      className="min-h-[48px] select-none rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#010101] active:scale-[0.97] active:bg-[#FDECEE]"
                    >
                      {c.subdistrict}
                      <span className="ml-1 text-[11px] font-normal text-[#8E8E93]">
                        ({c.district})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

          {showSenderPaste && (
            <div className="space-y-3 rounded-[20px] bg-[#F1F3F6] p-3.5">
              <textarea
                rows={3}
                value={senderPaste}
                onChange={(e) => setSenderPaste(e.target.value)}
                placeholder="วางชื่อ ที่อยู่ และเบอร์ผู้ส่งรวมกัน เช่น ปข.6 0917718542 154 ม.1 ถ.พหลโยธิน ต.นครสวรรค์ออก อ.เมือง นครสวรรค์ 60000"
                className="w-full rounded-[16px] bg-white p-3.5 text-[15px] text-[#010101] placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#D31924]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSenderPaste(false)}
                  className="min-h-[48px] select-none rounded-full bg-white px-4 py-2.5 text-xs font-semibold text-[#636366] active:scale-[0.97]"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleSmartPasteSender}
                  className="min-h-[48px] select-none rounded-full bg-[#141416] px-5 py-2.5 text-xs font-semibold text-white active:scale-[0.97]"
                >
                  แยกข้อมูล
                </button>
              </div>
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-[#636366]">
                ชื่อผู้ส่ง <span className="text-[#D31924]">*</span>
              </label>
              <input
                type="text"
                value={defaults.sender.sender_name}
                onChange={(e) =>
                  onChange({
                    ...defaults,
                    sender: { ...defaults.sender, sender_name: e.target.value },
                  })
                }
                placeholder="เช่น ปข.6 หรือ ชื่อร้าน/หน่วยงาน"
                className="min-h-[48px] w-full rounded-[18px] bg-[#F1F3F6] px-4 py-2.5 text-[15px] text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-[#636366]">
                เบอร์โทรผู้ส่ง <span className="text-[#D31924]">*</span>
              </label>
              <input
                type="tel"
                value={defaults.sender.sender_telephone}
                onChange={(e) => {
                  const clean = sanitizePhone(e.target.value);
                  updateSenderWithSettle(
                    { ...defaults.sender, sender_telephone: clean },
                    {
                      cod_phone_number: defaults.codDefaults.codPhoneCustom
                        ? defaults.codDefaults.cod_phone_number
                        : clean,
                    },
                  );
                }}
                placeholder="0891234567 หรือ 021234567"
                className="min-h-[48px] w-full select-text rounded-[18px] bg-[#F1F3F6] px-4 py-2.5 font-mono text-[15px] tabular-nums text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-[13px] font-medium text-[#636366]">
                ที่อยู่ผู้ส่ง (บ้านเลขที่ / หมู่ / ซอย / ถนน){" "}
                <span className="text-[#D31924]">*</span>
              </label>
              <textarea
                rows={3}
                ref={(el) => {
                  if (!el) return;
                  el.style.height = "auto";
                  el.style.height = `${Math.min(200, Math.max(96, el.scrollHeight))}px`;
                }}
                value={defaults.sender.sender_address}
                onChange={(e) => {
                  const next = e.target.value.replace(/\r?\n/g, " ");
                  onChange({
                    ...defaults,
                    sender: { ...defaults.sender, sender_address: next },
                  });
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(200, Math.max(96, e.currentTarget.scrollHeight))}px`;
                }}
                placeholder="เช่น 154 ม.1 ถ.พหลโยธิน อาคาร/ห้อง"
                className="min-h-[96px] max-h-[200px] w-full resize-none rounded-[20px] bg-[#F1F3F6] px-4 py-3 text-[15px] leading-relaxed text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
              />
            </div>

            <div className="sm:col-span-2 pt-1">
              <AddressAutocomplete
                label="ค้นหาตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์"
                subdistrict={defaults.sender.sender_subdistrict}
                district={defaults.sender.sender_district_state}
                province={defaults.sender.sender_province_city}
                postalcode={defaults.sender.sender_postalcode}
                onSelect={(item) =>
                  updateSenderWithSettle({
                    ...defaults.sender,
                    sender_subdistrict: item.subdistrict,
                    sender_district_state: item.district,
                    sender_province_city: item.province,
                    sender_postalcode: item.postalcode,
                  })
                }
              />
            </div>
          </div>
        </section>
      )}

      {/* STEP 2: เลือกบริการฝากส่ง — Borderless Unselected Tiles + Pill Search + Addon Focus Block */}
      {step === 2 && (
        <div className="space-y-3.5">
          <section className="space-y-4 rounded-[26px] bg-white p-5 sm:p-6">
            <div>
              <h2 className="text-[16px] font-bold text-[#010101]">
                เลือกบริการฝากส่ง
              </h2>
              <p className="mt-0.5 text-[13px] text-[#8E8E93]">
                แตะบริการหลักที่ใช้ส่งในรอบนี้
              </p>
            </div>

            {isCustomServiceSelected && selectedService && (
              <div className="flex items-center justify-between gap-2 rounded-[20px] bg-[#FDECEE] px-4 py-3 ring-[1.5px] ring-[#D31924]">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#A9121B]">
                    บริการที่เลือก
                  </div>
                  <div className="truncate text-[15px] font-bold text-[#010101]">
                    {selectedService.nameTh}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleFavoriteService(selectedService.id)}
                    aria-label="เพิ่มเป็นรายการโปรด"
                    className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-white text-[#636366] transition duration-200 active:scale-[0.95]"
                  >
                    <Star className="h-5 w-5" strokeWidth={2} />
                  </button>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D31924] text-white">
                    <Check className="h-4 w-4" strokeWidth={2.5} />
                  </span>
                </div>
              </div>
            )}

            {/* User Favorite Services Section */}
            {favoriteServiceIds.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#010101]">
                    <Star
                      className="h-4 w-4 fill-[#F59E0B] text-[#F59E0B]"
                      strokeWidth={2}
                    />
                    <span>
                      รายการโปรด (
                      <span className="font-mono tabular-nums">
                        {favoriteServiceIds.length}
                      </span>
                      )
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setServiceSearch("");
                      setServiceSheetFilter("fav");
                      setServiceSheetOpen(true);
                    }}
                    className="rounded-full bg-[#F1F3F6] px-3 py-1 text-[11px] font-semibold text-[#636366] active:scale-[0.97]"
                  >
                    จัดการ
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {favoriteServiceIds.map((sid) => {
                    const svc = getServiceById(sid);
                    if (!svc) return null;
                    const active = defaults.service_no === sid;
                    const meta = POPULAR_SERVICE_LABELS[sid];

                    return (
                      <button
                        key={`fav-${sid}`}
                        type="button"
                        onClick={() => handleServiceChange(sid)}
                        className={`flex min-h-[60px] select-none items-center justify-between gap-2 rounded-[20px] px-3.5 py-3 text-left transition duration-200 active:scale-[0.97] ${
                          active
                            ? "bg-[#FDECEE] ring-[1.5px] ring-[#D31924]"
                            : "bg-[#F1F3F6] active:bg-[#E6E6EA]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className={`line-clamp-2 text-[13px] font-bold leading-snug sm:text-sm ${
                              active ? "text-[#A9121B]" : "text-[#010101]"
                            }`}
                          >
                            {meta?.title || svc.nameTh}
                          </div>
                          {meta?.sub && (
                            <div className="mt-0.5 truncate text-[11px] text-[#8E8E93]">
                              {meta.sub}
                            </div>
                          )}
                        </div>

                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                            active ? "bg-[#D31924] text-white" : "bg-white"
                          }`}
                        >
                          {active && (
                            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Symmetrical 2-Column Borderless One UI Tiles */}
            {popularServicesWithoutFavs.length > 0 && (
              <div className="space-y-2">
                {favoriteServiceIds.length > 0 && (
                  <div className="text-[13px] font-medium text-[#636366]">
                    บริการยอดนิยม
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  {popularServicesWithoutFavs.map((sid) => {
                    const svc = getServiceById(sid);
                    if (!svc) return null;
                    const active = defaults.service_no === sid;
                    const meta = POPULAR_SERVICE_LABELS[sid];

                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => handleServiceChange(sid)}
                        className={`flex min-h-[60px] select-none items-center justify-between gap-2 rounded-[20px] px-3.5 py-3 text-left transition duration-200 active:scale-[0.97] ${
                          active
                            ? "bg-[#FDECEE] ring-[1.5px] ring-[#D31924]"
                            : "bg-[#F1F3F6] active:bg-[#E6E6EA]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className={`line-clamp-2 text-[13px] font-bold leading-snug sm:text-sm ${
                              active ? "text-[#A9121B]" : "text-[#010101]"
                            }`}
                          >
                            {meta?.title || svc.nameTh}
                          </div>
                          {meta?.sub && (
                            <div className="mt-0.5 truncate text-[11px] text-[#8E8E93]">
                              {meta.sub}
                            </div>
                          )}
                        </div>

                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                            active ? "bg-[#D31924] text-white" : "bg-white"
                          }`}
                        >
                          {active && (
                            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Pill Search Trigger -> All 87 Services */}
            <button
              type="button"
              onClick={() => {
                setServiceSearch("");
                setServiceSheetFilter("all");
                setServiceSheetOpen(true);
              }}
              className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 rounded-full bg-[#F1F3F6] px-4 py-2.5 text-left transition duration-200 active:scale-[0.97] active:bg-[#E6E6EA]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Search
                  className="h-4 w-4 shrink-0 text-[#636366]"
                  strokeWidth={2}
                />
                <span className="truncate text-[13px] font-semibold text-[#010101]">
                  บริการอื่นทั้งหมด ({CMP_META.services.length}) ·
                  กดดาวเพื่อปักหมุด
                </span>
              </div>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[#8E8E93]"
                strokeWidth={2}
              />
            </button>
          </section>

          {/* Collapsible Add-on Focus Block with Inset Dividers */}
          {compatibleAddons.length > 0 && (
            <section className="overflow-hidden rounded-[26px] bg-white">
              <button
                type="button"
                onClick={() => setAddonsExpanded((v) => !v)}
                className="flex min-h-[56px] w-full select-none items-center justify-between gap-2 px-5 py-3.5 text-left active:bg-[#F1F3F6]/60"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-[15px] font-bold text-[#010101]">
                    บริการเสริม
                  </span>
                  <span className="text-xs text-[#8E8E93]">(ไม่บังคับ)</span>
                  {activeAddonCount > 0 && (
                    <span className="rounded-full bg-[#FDECEE] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#D31924]">
                      เลือก {activeAddonCount}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`h-5 w-5 shrink-0 text-[#636366] transition-transform duration-200 ${
                    addonsExpanded ? "rotate-180" : ""
                  }`}
                  strokeWidth={2}
                />
              </button>

              {addonsExpanded && (
                <div className="pb-2">
                  {compatibleAddons.map((addon) => {
                    const active = defaults.additional_service_nos.includes(
                      addon.id,
                    );
                    return (
                      <div key={addon.id}>
                        <div className="mx-4 border-t border-[#E6E6EA]" />
                        <label
                          className={`flex min-h-[52px] cursor-pointer select-none items-center gap-3 px-5 py-3 transition duration-150 ${
                            active ? "bg-[#FDECEE]/60" : "active:bg-[#F1F3F6]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleAddon(addon.id)}
                            className="h-5 w-5 shrink-0 rounded accent-[#D31924]"
                          />
                          <span
                            className={`text-[13px] leading-snug sm:text-sm ${
                              active
                                ? "font-bold text-[#A9121B]"
                                : "font-medium text-[#010101]"
                            }`}
                          >
                            {addon.nameTh}
                          </span>
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* STEP 3: น้ำหนักและบรรจุภัณฑ์ — 2 Focus Blocks + Pill Presets + 3×3 Borderless Grid */}
      {step === 3 && (
        <div className="space-y-3.5">
          {/* Weight Focus Block */}
          <section className="space-y-3.5 rounded-[26px] bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[#010101]">
                น้ำหนักเริ่มต้น <span className="text-[#D31924]">*</span>
              </h2>
              <span className="text-xs text-[#8E8E93]">
                ปรับรายซองได้ภายหลัง
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1">
                <input
                  type="number"
                  min={1}
                  value={defaults.total_weight}
                  onChange={(e) => handleWeightChange(e.target.value)}
                  placeholder="500"
                  className="min-h-[48px] w-full rounded-[18px] bg-[#F1F3F6] px-4 py-2.5 pr-20 font-mono text-base font-bold tabular-nums text-[#010101] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                />
                {weightKgLabel && (
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#636366]">
                    {weightKgLabel}
                  </span>
                )}
              </div>
              <span className="shrink-0 text-[13px] font-semibold text-[#636366]">
                กรัม
              </span>
            </div>

            {/* One UI Tactile Weight Slider with -/+ Fine Stepper */}
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    handleWeightChange(
                      String(stepWeightValue(numericWeight, -1)),
                    )
                  }
                  disabled={numericWeight <= WEIGHT_SLIDER_STOPS[0]}
                  aria-label="ลดน้ำหนัก"
                  className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#010101] transition duration-200 active:scale-[0.95] active:bg-[#E6E6EA] disabled:opacity-40"
                >
                  <Minus className="h-5 w-5" strokeWidth={2} />
                </button>

                <div className="relative flex h-12 flex-1 items-center">
                  <div className="pointer-events-none h-2.5 w-full overflow-hidden rounded-full bg-[#E2E4E9]">
                    <div
                      className="h-full rounded-full bg-[#D31924]"
                      style={{ width: `${weightSliderPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={WEIGHT_SLIDER_STOPS.length - 1}
                    step={1}
                    value={weightSliderIdx}
                    onChange={(e) => {
                      const idx = Number.parseInt(e.target.value, 10);
                      const targetWeight = WEIGHT_SLIDER_STOPS[idx];
                      if (targetWeight !== undefined) {
                        handleWeightChange(String(targetWeight));
                      }
                    }}
                    aria-label="เลื่อนปรับน้ำหนักเริ่มต้น"
                    aria-valuetext={`${defaults.total_weight || 0} กรัม`}
                    className="oneui-slider absolute inset-0 h-full w-full"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleWeightChange(
                      String(stepWeightValue(numericWeight, 1)),
                    )
                  }
                  aria-label="เพิ่มน้ำหนัก"
                  className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#010101] transition duration-200 active:scale-[0.95] active:bg-[#E6E6EA]"
                >
                  <Plus className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>

              <div className="flex items-center justify-between px-[54px] font-mono text-[11px] font-medium tabular-nums text-[#8E8E93]">
                <span>50 ก.</span>
                <span>1 กก.</span>
                <span>5 กก.</span>
                <span>20 กก.</span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {WEIGHT_PRESETS.map((w) => {
                const active = defaults.total_weight === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleWeightChange(w)}
                    className={`min-h-[44px] select-none rounded-full font-mono text-xs font-bold tabular-nums transition duration-200 active:scale-[0.97] ${
                      active
                        ? "bg-[#FDECEE] text-[#A9121B] ring-[1.5px] ring-[#D31924]"
                        : "bg-[#F1F3F6] text-[#636366]"
                    }`}
                  >
                    {w} ก.
                  </button>
                );
              })}
            </div>
          </section>

          {/* Box Size Focus Block */}
          <section className="space-y-4 rounded-[26px] bg-white p-5 sm:p-6">
            <div>
              <h2 className="text-[16px] font-bold text-[#010101]">
                ขนาดบรรจุภัณฑ์
              </h2>
              {selectedBox && selectedBox.width ? (
                <p className="mt-0.5 font-mono text-xs tabular-nums text-[#8E8E93]">
                  {selectedBox.nameTh} · {selectedBox.width}×
                  {selectedBox.length}×{selectedBox.height} ซม.
                </p>
              ) : (
                <p className="mt-0.5 text-[13px] text-[#8E8E93]">
                  เลือกกล่องหรือซองมาตรฐาน
                </p>
              )}
            </div>

            {isCustomBoxFromList && selectedBox && (
              <div className="flex items-center justify-between gap-2 rounded-[20px] bg-[#FDECEE] px-4 py-3 ring-[1.5px] ring-[#D31924]">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#A9121B]">
                    บรรจุภัณฑ์ที่เลือก
                  </div>
                  <div className="truncate text-[15px] font-bold text-[#010101]">
                    {selectedBox.nameTh}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleFavoriteBox(selectedBox.id)}
                    aria-label="เพิ่มเป็นรายการโปรด"
                    className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-white text-[#636366] transition duration-200 active:scale-[0.95]"
                  >
                    <Star className="h-5 w-5" strokeWidth={2} />
                  </button>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D31924] text-white">
                    <Check className="h-4 w-4" strokeWidth={2.5} />
                  </span>
                </div>
              </div>
            )}

            {/* User Favorite Boxes Section */}
            {favoriteBoxIds.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#010101]">
                    <Star
                      className="h-4 w-4 fill-[#F59E0B] text-[#F59E0B]"
                      strokeWidth={2}
                    />
                    <span>
                      รายการโปรด (
                      <span className="font-mono tabular-nums">
                        {favoriteBoxIds.length}
                      </span>
                      )
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBoxSearch("");
                      setBoxSheetFilter("fav");
                      setBoxSheetOpen(true);
                    }}
                    className="rounded-full bg-[#F1F3F6] px-3 py-1 text-[11px] font-semibold text-[#636366] active:scale-[0.97]"
                  >
                    จัดการ
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {favoriteBoxIds.map((bid) => {
                    const box = getBoxById(bid);
                    if (!box) return null;
                    const active = defaults.box_id === bid;
                    const shortName =
                      POPULAR_BOX_SHORT_LABELS[bid] || box.nameTh;

                    return (
                      <button
                        key={`fav-${bid}`}
                        type="button"
                        onClick={() => onChange({ ...defaults, box_id: bid })}
                        className={`flex min-h-[58px] select-none flex-col items-center justify-center rounded-[20px] px-2 py-2.5 text-center transition duration-200 active:scale-[0.97] ${
                          active
                            ? "bg-[#FDECEE] text-[#A9121B] ring-[1.5px] ring-[#D31924]"
                            : "bg-[#F1F3F6] text-[#010101] active:bg-[#E6E6EA]"
                        }`}
                      >
                        <span className="line-clamp-2 max-w-full text-[12px] font-bold leading-tight sm:text-[13px]">
                          {shortName}
                        </span>
                        {box.width && (
                          <span className="mt-0.5 max-w-full truncate font-mono text-[10px] tabular-nums text-[#8E8E93]">
                            {box.width}×{box.length}×{box.height}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Symmetrical 3-Column Borderless Grid */}
            {popularBoxesWithoutFavs.length > 0 && (
              <div className="space-y-2">
                {favoriteBoxIds.length > 0 && (
                  <div className="text-[13px] font-medium text-[#636366]">
                    ขนาดยอดนิยม
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2.5">
                  {popularBoxesWithoutFavs.map((bid) => {
                    const box = getBoxById(bid);
                    if (!box) return null;
                    const active = defaults.box_id === bid;
                    const shortName =
                      POPULAR_BOX_SHORT_LABELS[bid] || box.nameTh;

                    return (
                      <button
                        key={bid}
                        type="button"
                        onClick={() => onChange({ ...defaults, box_id: bid })}
                        className={`flex min-h-[58px] select-none flex-col items-center justify-center rounded-[20px] px-2 py-2.5 text-center transition duration-200 active:scale-[0.97] ${
                          active
                            ? "bg-[#FDECEE] text-[#A9121B] ring-[1.5px] ring-[#D31924]"
                            : "bg-[#F1F3F6] text-[#010101] active:bg-[#E6E6EA]"
                        }`}
                      >
                        <span className="max-w-full truncate text-[12px] font-bold leading-tight sm:text-[13px]">
                          {shortName}
                        </span>
                        {box.width && (
                          <span className="mt-0.5 max-w-full truncate font-mono text-[10px] tabular-nums text-[#8E8E93]">
                            {box.width}×{box.length}×{box.height}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {defaults.box_id === "436" && (
              <div className="rounded-l-[4px] rounded-r-[20px] border-l-4 border-l-[#F59E0B] bg-[#FFFBEB] p-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2} />
                  ระบุขนาดกล่อง กว้าง × ยาว × สูง (ซม.)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                      กว้าง
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={defaults.box_width}
                      onChange={(e) =>
                        onChange({ ...defaults, box_width: e.target.value })
                      }
                      placeholder="15"
                      className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#010101] focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                      ยาว
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={defaults.box_length}
                      onChange={(e) =>
                        onChange({ ...defaults, box_length: e.target.value })
                      }
                      placeholder="20"
                      className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#010101] focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                      สูง
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={defaults.box_height}
                      onChange={(e) =>
                        onChange({ ...defaults, box_height: e.target.value })
                      }
                      placeholder="10"
                      className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#010101] focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Pill Search Trigger -> All 74 Boxes */}
            <button
              type="button"
              onClick={() => {
                setBoxSearch("");
                setBoxSheetFilter("all");
                setBoxSheetOpen(true);
              }}
              className="flex min-h-[48px] w-full select-none items-center justify-between gap-2 rounded-full bg-[#F1F3F6] px-4 py-2.5 text-left transition duration-200 active:scale-[0.97] active:bg-[#E6E6EA]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Search
                  className="h-4 w-4 shrink-0 text-[#636366]"
                  strokeWidth={2}
                />
                <span className="truncate text-[13px] font-semibold text-[#010101]">
                  บรรจุภัณฑ์อื่นทั้งหมด ({CMP_META.boxes.length}) ·
                  กดดาวเพื่อปักหมุด
                </span>
              </div>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[#8E8E93]"
                strokeWidth={2}
              />
            </button>
          </section>
        </div>
      )}

      {/* STEP 4: เก็บเงินปลายทาง COD — One UI Focus Blocks + Segmented Pill Control (design.md 7.4) */}
      {step === 4 && (
        <div className="space-y-3.5">
          <section className="space-y-4 rounded-[26px] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[16px] font-bold text-[#010101]">
                  เก็บเงินปลายทาง (COD)
                </h2>
                <p className="mt-0.5 text-[13px] text-[#8E8E93]">
                  เลือกว่าพัสดุรอบนี้มีการเก็บเงินปลายทางหรือไม่
                </p>
              </div>
              {codAddon ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECFDF5] px-3 py-1 text-[11px] font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>รองรับ COD</span>
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F1F3F6] px-3 py-1 text-[11px] font-semibold text-[#8E8E93]">
                  <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>บริการนี้ไม่รองรับ COD</span>
                </span>
              )}
            </div>

            {/* Full-Width One UI Segmented Pill Control */}
            <div className="grid grid-cols-2 gap-1 rounded-full bg-[#F1F3F6] p-1">
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...defaults,
                    codDefaults: { ...defaults.codDefaults, hasCod: false },
                  })
                }
                className={`flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-bold transition duration-200 active:scale-[0.97] ${
                  !defaults.codDefaults.hasCod
                    ? "bg-[#141416] text-white"
                    : "text-[#636366]"
                }`}
              >
                {!defaults.codDefaults.hasCod && (
                  <Check className="h-4 w-4" strokeWidth={2.5} />
                )}
                <span>ไม่มี COD</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...defaults,
                    codDefaults: {
                      ...defaults.codDefaults,
                      hasCod: true,
                      cod_phone_number:
                        defaults.codDefaults.cod_phone_number ||
                        defaults.sender.sender_telephone,
                    },
                  })
                }
                className={`flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-bold transition duration-200 active:scale-[0.97] ${
                  defaults.codDefaults.hasCod
                    ? "bg-[#D31924] text-white"
                    : "text-[#636366]"
                }`}
              >
                {defaults.codDefaults.hasCod && (
                  <Check className="h-4 w-4" strokeWidth={2.5} />
                )}
                <span>มี COD</span>
              </button>
            </div>

            {!defaults.codDefaults.hasCod ? (
              <div className="flex items-start gap-3 rounded-[20px] bg-[#F1F3F6] p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#636366]">
                  <Banknote className="h-5 w-5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-[#010101]">
                    ไม่เปิด COD เริ่มต้นในรอบนี้
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#636366]">
                    หากหน้าซองมีข้อความ COD ระบบจะตรวจจับและเติมยอดเงินให้อัตโนมัติ หรือเปิดเพิ่มทีละซองได้ภายหลัง
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4 pt-1">
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-[#636366]">
                      เบอร์ Wallet@Post <span className="text-[#D31924]">*</span>
                    </label>
                    <input
                      type="tel"
                      value={defaults.codDefaults.cod_phone_number}
                      onChange={(e) => {
                        const clean = sanitizePhone(e.target.value);
                        onChange({
                          ...defaults,
                          codDefaults: {
                            ...defaults.codDefaults,
                            cod_phone_number: clean,
                            codPhoneCustom:
                              clean !== defaults.sender.sender_telephone,
                          },
                        });
                      }}
                      placeholder="0891234567"
                      className="min-h-[48px] w-full select-text rounded-[18px] bg-[#F1F3F6] px-4 py-2.5 font-mono text-[15px] tabular-nums text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                    />
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#B45309]">
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={2}
                      />
                      <span>
                        ต้องเป็นเบอร์ที่ลงทะเบียน Wallet@Post กับไปรษณีย์ไทยแล้ว
                      </span>
                    </p>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-[#636366]">
                      ชื่อสินค้าเริ่มต้น
                    </label>
                    <input
                      type="text"
                      value={defaults.codDefaults.cod_item_name}
                      onChange={(e) =>
                        onChange({
                          ...defaults,
                          codDefaults: {
                            ...defaults.codDefaults,
                            cod_item_name: e.target.value,
                          },
                        })
                      }
                      placeholder="เสื้อผ้า, อาหารแห้ง"
                      className="min-h-[48px] w-full rounded-[18px] bg-[#F1F3F6] px-4 py-2.5 text-[15px] text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-[20px] bg-[#F1F3F6] p-4">
                  <div className="space-y-2">
                    <div className="text-[13px] font-bold text-[#010101]">
                      รายละเอียดสินค้า (ขนาด / สี / ปริมาตร)
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-full bg-white p-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...defaults,
                            codDefaults: {
                              ...defaults.codDefaults,
                              codDetailMode: "shared",
                            },
                          })
                        }
                        className={`min-h-[48px] select-none rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                          defaults.codDefaults.codDetailMode === "shared"
                            ? "bg-[#141416] text-white"
                            : "text-[#636366]"
                        }`}
                      >
                        ใช้ค่าเดียวกัน
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...defaults,
                            codDefaults: {
                              ...defaults.codDefaults,
                              codDetailMode: "per-item",
                            },
                          })
                        }
                        className={`min-h-[48px] select-none rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                          defaults.codDefaults.codDetailMode === "per-item"
                            ? "bg-[#141416] text-white"
                            : "text-[#636366]"
                        }`}
                      >
                        แยกทีละซอง
                      </button>
                    </div>
                  </div>

                  {defaults.codDefaults.codDetailMode === "shared" ? (
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                          ขนาด
                        </label>
                        <input
                          type="text"
                          value={defaults.codDefaults.cod_item_size}
                          onChange={(e) =>
                            onChange({
                              ...defaults,
                              codDefaults: {
                                ...defaults.codDefaults,
                                cod_item_size: e.target.value,
                              },
                            })
                          }
                          placeholder="มาตรฐาน / M"
                          className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 text-[15px] text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                          สี
                        </label>
                        <input
                          type="text"
                          value={defaults.codDefaults.cod_item_color}
                          onChange={(e) =>
                            onChange({
                              ...defaults,
                              codDefaults: {
                                ...defaults.codDefaults,
                                cod_item_color: e.target.value,
                              },
                            })
                          }
                          placeholder="คละสี / ดำ"
                          className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 text-[15px] text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#636366]">
                          น้ำหนัก/ปริมาตร (กรัม)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={defaults.codDefaults.cod_item_volume}
                          onChange={(e) => {
                            const numericOnly = e.target.value.replace(
                              /[^\d.]/g,
                              "",
                            );
                            onChange({
                              ...defaults,
                              codDefaults: {
                                ...defaults.codDefaults,
                                cod_item_volume: numericOnly,
                                codVolumeCustom: numericOnly !== "",
                              },
                            });
                          }}
                          placeholder={defaults.total_weight || "500"}
                          className="min-h-[48px] w-full rounded-[18px] bg-white px-3.5 py-2 font-mono text-[15px] tabular-nums text-[#010101] placeholder:text-[#8E8E93] transition duration-200 focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-[#636366]">
                      เมื่อสแกนพบซอง COD จะมีช่องกรอกขนาด สี และน้ำหนักแยกทีละซอง
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Focus Block 2: สรุปค่าเริ่มต้นก่อนเริ่มสแกน (Pre-Scan Summary) */}
          <section className="rounded-[26px] bg-white p-5 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[#010101]">
                สรุปค่าเริ่มต้นรอบนี้
              </h3>
              <span className="rounded-full bg-[#F1F3F6] px-2.5 py-0.5 text-[11px] font-semibold text-[#636366]">
                พร้อมสแกนผู้รับ
              </span>
            </div>

            <div className="divide-y divide-[#E6E6EA]">
              <div className="flex items-center gap-3 py-2.5 first:pt-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366]">
                  <User className="h-5 w-5" strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[#8E8E93]">ผู้ส่ง</div>
                  <div className="truncate text-[13px] font-semibold text-[#010101]">
                    {defaults.sender.sender_name.trim() || "ยังไม่กรอกชื่อผู้ส่ง"}
                  </div>
                </div>
                {defaults.sender.sender_postalcode && (
                  <span className="shrink-0 rounded-full bg-[#F1F3F6] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#636366]">
                    {defaults.sender.sender_postalcode}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 py-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366]">
                  <Truck className="h-5 w-5" strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[#8E8E93]">บริการฝากส่ง</div>
                  <div className="truncate text-[13px] font-semibold text-[#010101]">
                    {selectedService?.nameTh || defaults.service_no}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 py-2.5 last:pb-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366]">
                  <Package className="h-5 w-5" strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[#8E8E93]">
                    บรรจุภัณฑ์และน้ำหนัก
                  </div>
                  <div className="truncate text-[13px] font-semibold text-[#010101]">
                    {selectedBox?.nameTh || defaults.box_id} ·{" "}
                    <span className="font-mono tabular-nums">
                      {defaults.total_weight || "500"} ก.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* One UI Floating Pill Bottom Action Bar — switches to in-flow when keyboard opens so "ถัดไป" never disappears */}
      <div
        className={
          keyboardOpen
            ? "pt-1"
            : "fixed inset-x-0 bottom-0 z-30 bg-[#F6F6F8] px-4 pt-2.5 pb-safe lg:static lg:bg-transparent lg:p-0"
        }
      >
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2.5">
          {step > 1 ? (
            <button
              type="button"
              onClick={onPrev}
              className="inline-flex min-h-[50px] select-none items-center justify-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[15px] font-semibold text-[#010101] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[#F1F3F6]"
            >
              <ArrowLeft className="h-5 w-5" strokeWidth={2} />
              <span>ย้อนกลับ</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onNext}
            className="inline-flex min-h-[50px] flex-1 select-none items-center justify-center gap-2 rounded-full bg-[#D31924] px-6 py-2.5 text-[15px] font-semibold text-white transition duration-200 active:scale-[0.97] active:bg-[#A9121B] sm:flex-none"
          >
            <span>{nextLabel}</span>
            <ArrowRight className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Searchable Service Picker Bottom Sheet */}
      {serviceSheetOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#010101]/45 sm:items-center sm:p-4"
            onClick={() => setServiceSheetOpen(false)}
          >
            <div
              className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[26px]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
                <div className="h-1 w-10 rounded-full bg-[#D1D1D6]" />
              </div>

              <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
                <h3 className="text-[16px] font-bold text-[#010101]">
                  เลือกบริการฝากส่ง ({CMP_META.services.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setServiceSheetOpen(false)}
                  aria-label="ปิด"
                  className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366] active:scale-[0.97]"
                >
                  <X className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>

              <div className="shrink-0 space-y-2.5 px-4 pb-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8E8E93]"
                    strokeWidth={2}
                  />
                  <input
                    type="text"
                    value={serviceSearch}
                    onChange={(e) => setServiceSearch(e.target.value)}
                    placeholder="พิมพ์ชื่อบริการ เช่น EMS, ลงทะเบียน, พัสดุ"
                    autoFocus
                    className="min-h-[48px] w-full rounded-full bg-[#F1F3F6] py-2 pl-11 pr-4 text-[15px] text-[#010101] placeholder:text-[#8E8E93] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1 rounded-full bg-[#F1F3F6] p-1">
                  <button
                    type="button"
                    onClick={() => setServiceSheetFilter("all")}
                    className={`min-h-[48px] select-none rounded-full px-3 py-2 text-xs font-bold transition duration-200 ${
                      serviceSheetFilter === "all"
                        ? "bg-[#141416] text-white"
                        : "text-[#636366]"
                    }`}
                  >
                    ทั้งหมด ({CMP_META.services.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setServiceSheetFilter("fav")}
                    className={`inline-flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition duration-200 ${
                      serviceSheetFilter === "fav"
                        ? "bg-[#141416] text-white"
                        : "text-[#636366]"
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        favoriteServiceIds.length > 0
                          ? "fill-[#F59E0B] text-[#F59E0B]"
                          : "text-current"
                      }`}
                      strokeWidth={2}
                    />
                    <span className="font-mono tabular-nums">
                      รายการโปรด ({favoriteServiceIds.length})
                    </span>
                  </button>
                </div>
              </div>

              <div className="scroll-touch flex-1 pb-safe">
                {filteredServices.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8E8E93]">
                    {serviceSheetFilter === "fav"
                      ? 'ยังไม่มีรายการโปรด แตะแท็บ "ทั้งหมด" แล้วกดรูปดาวเพื่อปักหมุด'
                      : "ไม่พบบริการที่ค้นหา"}
                  </div>
                ) : (
                  filteredServices.map((s, idx) => {
                    const active = defaults.service_no === s.id;
                    const isFav = favServiceSet.has(s.id);
                    return (
                      <div key={s.id}>
                        {idx > 0 && (
                          <div className="mx-4 border-t border-[#E6E6EA]" />
                        )}
                        <div
                          className={`flex min-h-[56px] items-center gap-2 pr-3 pl-5 transition duration-150 ${
                            active ? "bg-[#FDECEE]" : "bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              handleServiceChange(s.id);
                              setServiceSheetOpen(false);
                            }}
                            className="flex min-h-[56px] min-w-0 flex-1 select-none items-center justify-between gap-2 py-3 text-left active:opacity-75"
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-[14px] leading-snug ${
                                  active
                                    ? "font-bold text-[#A9121B]"
                                    : "font-medium text-[#010101]"
                                }`}
                              >
                                {s.nameTh}
                              </div>
                              {s.nameEn && (
                                <div className="truncate text-[11px] text-[#8E8E93]">
                                  {s.nameEn}
                                </div>
                              )}
                            </div>
                            {active && (
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D31924] text-white">
                                <Check
                                  className="h-3.5 w-3.5"
                                  strokeWidth={2.5}
                                />
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleFavoriteService(s.id)}
                            aria-label={
                              isFav
                                ? "เอาออกจากรายการโปรด"
                                : "เพิ่มเป็นรายการโปรด"
                            }
                            className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[#F1F3F6] transition duration-200 active:scale-[0.95]"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                isFav
                                  ? "fill-[#F59E0B] text-[#F59E0B]"
                                  : "text-[#8E8E93]"
                              }`}
                              strokeWidth={2}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Searchable Box Picker Bottom Sheet */}
      {boxSheetOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#010101]/45 sm:items-center sm:p-4"
            onClick={() => setBoxSheetOpen(false)}
          >
            <div
              className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[26px]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
                <div className="h-1 w-10 rounded-full bg-[#D1D1D6]" />
              </div>

              <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
                <h3 className="text-[16px] font-bold text-[#010101]">
                  เลือกขนาดบรรจุภัณฑ์ ({CMP_META.boxes.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setBoxSheetOpen(false)}
                  aria-label="ปิด"
                  className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366] active:scale-[0.97]"
                >
                  <X className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>

              <div className="shrink-0 space-y-2.5 px-4 pb-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8E8E93]"
                    strokeWidth={2}
                  />
                  <input
                    type="text"
                    value={boxSearch}
                    onChange={(e) => setBoxSearch(e.target.value)}
                    placeholder="พิมพ์เช่น ซอง, กล่อง, ผลไม้"
                    autoFocus
                    className="min-h-[48px] w-full rounded-full bg-[#F1F3F6] py-2 pl-11 pr-4 text-[15px] text-[#010101] placeholder:text-[#8E8E93] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D31924]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1 rounded-full bg-[#F1F3F6] p-1">
                  <button
                    type="button"
                    onClick={() => setBoxSheetFilter("all")}
                    className={`min-h-[48px] select-none rounded-full px-3 py-2 text-xs font-bold transition duration-200 ${
                      boxSheetFilter === "all"
                        ? "bg-[#141416] text-white"
                        : "text-[#636366]"
                    }`}
                  >
                    ทั้งหมด ({CMP_META.boxes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoxSheetFilter("fav")}
                    className={`inline-flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition duration-200 ${
                      boxSheetFilter === "fav"
                        ? "bg-[#141416] text-white"
                        : "text-[#636366]"
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        favoriteBoxIds.length > 0
                          ? "fill-[#F59E0B] text-[#F59E0B]"
                          : "text-current"
                      }`}
                      strokeWidth={2}
                    />
                    <span className="font-mono tabular-nums">
                      รายการโปรด ({favoriteBoxIds.length})
                    </span>
                  </button>
                </div>
              </div>

              <div className="scroll-touch flex-1 pb-safe">
                {filteredBoxes.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8E8E93]">
                    {boxSheetFilter === "fav"
                      ? 'ยังไม่มีรายการโปรด แตะแท็บ "ทั้งหมด" แล้วกดรูปดาวเพื่อปักหมุด'
                      : "ไม่พบบรรจุภัณฑ์ที่ค้นหา"}
                  </div>
                ) : (
                  filteredBoxes.map((b, idx) => {
                    const active = defaults.box_id === b.id;
                    const isFav = favBoxSet.has(b.id);
                    return (
                      <div key={b.id}>
                        {idx > 0 && (
                          <div className="mx-4 border-t border-[#E6E6EA]" />
                        )}
                        <div
                          className={`flex min-h-[56px] items-center gap-2 pr-3 pl-5 transition duration-150 ${
                            active ? "bg-[#FDECEE]" : "bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChange({ ...defaults, box_id: b.id });
                              setBoxSheetOpen(false);
                            }}
                            className="flex min-h-[56px] min-w-0 flex-1 select-none items-center justify-between gap-2 py-3 text-left active:opacity-75"
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-[14px] leading-snug ${
                                  active
                                    ? "font-bold text-[#A9121B]"
                                    : "font-medium text-[#010101]"
                                }`}
                              >
                                {b.nameTh}
                              </div>
                              {b.width && (
                                <div className="font-mono text-[11px] tabular-nums text-[#8E8E93]">
                                  {b.width} × {b.length} × {b.height} ซม.
                                </div>
                              )}
                            </div>
                            {active && (
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D31924] text-white">
                                <Check
                                  className="h-3.5 w-3.5"
                                  strokeWidth={2.5}
                                />
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleFavoriteBox(b.id)}
                            aria-label={
                              isFav
                                ? "เอาออกจากรายการโปรด"
                                : "เพิ่มเป็นรายการโปรด"
                            }
                            className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[#F1F3F6] transition duration-200 active:scale-[0.95]"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                isFav
                                  ? "fill-[#F59E0B] text-[#F59E0B]"
                                  : "text-[#8E8E93]"
                              }`}
                              strokeWidth={2}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {showSenderScanner && (
        <SenderScannerModal
          onScanned={(parsed) => {
            applyParsedSender(parsed);
            setShowSenderScanner(false);
          }}
          onClose={() => setShowSenderScanner(false)}
        />
      )}
    </div>
  );
};
