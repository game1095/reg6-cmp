import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ClipboardList,
  ClipboardPaste,
  Lock,
  LogOut,
  Maximize2,
  Minimize2,
  ScanText,
} from 'lucide-react';
import { BatchSetupPanel } from './components/BatchSetupPanel';
import { CameraRecentResults } from './components/CameraRecentResults';
import { CameraScanner } from './components/CameraScanner';
import { ExitGuardModal } from './components/ExitGuardModal';
import { ExportStepView } from './components/ExportStepView';
import { ItemEditorModal, type ItemEditorMode } from './components/ItemEditorModal';
import { ShipmentList } from './components/ShipmentList';
import { SmartPastePanel } from './components/SmartPastePanel';
import { StepHeaderBar, type StepMeta, type WizardStep } from './components/StepHeaderBar';
import { useFullscreen } from './hooks/useFullscreen';
import { useKeyboardOpen } from './hooks/useKeyboardOpen';
import { downloadCmpExcel } from './lib/excelExport';
import { clearOcrMemory, isOcrReady, warmUpOcr } from './lib/ocrEngine';
import { getBoxById, getServiceById, isExactMasterAddress } from './lib/masterData';
import { confirmReviewed, nextToReview, settleWarnings } from './lib/reviewState';
import {
  createBlankParsedResult,
  createFreshBatchDefaults,
  createShipmentFromParsed,
  improveShipmentFromParsed,
  syncSenderAndCodToItems,
} from './lib/shipmentFactory';
import { isValidThaiPhone } from './lib/thaiParser';
import { validateShipmentItem } from './lib/validator';
import type {
  AutoScanSeconds,
  BatchDefaults,
  ParsedLabelResult,
  ReviewMode,
  ScanMode,
  ShipmentItem,
} from './types/cmp';

export function App() {
  const keyboardOpen = useKeyboardOpen();
  const { isFullscreen, canToggle: canToggleFullscreen, toggleFullscreen } = useFullscreen();

  // Zero-history: all data resides strictly in React RAM state and clears on exit/refresh.
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [activeInputTab, setActiveInputTab] = useState<'camera' | 'paste' | 'list'>('camera');
  const [defaults, setDefaults] = useState<BatchDefaults>(() => createFreshBatchDefaults());
  const [items, setItems] = useState<ShipmentItem[]>([]);

  // Default to 'batch' so scanning never interrupts with a modal; user edits anytime afterwards
  const [scanMode, setScanMode] = useState<ScanMode>('manual');
  const [autoSeconds, setAutoSeconds] = useState<AutoScanSeconds>(2);
  const [autoItemDelay, setAutoItemDelay] = useState<number>(2.5);
  const [reviewMode, setReviewMode] = useState<ReviewMode>('batch');

  // Single centralized Review / Edit Modal state
  const [activeEditorId, setActiveEditorId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<ItemEditorMode>('edit');
  const [reviewQueueTotal, setReviewQueueTotal] = useState(0);
  const [reviewQueueDone, setReviewQueueDone] = useState(0);
  const [pendingExportAfterReview, setPendingExportAfterReview] = useState(false);
  const [skippedReviewIds, setSkippedReviewIds] = useState<Set<string>>(() => new Set());

  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [isExported, setIsExported] = useState(true);
  const [showExitGuard, setShowExitGuard] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Silent background OCR pre-warm during Steps 1–4 so Step 5 Camera starts scanning in 0ms
  useEffect(() => {
    if (currentStep > 4 || isOcrReady()) return;
    let cancelled = false;
    const kickOff = () => {
      if (cancelled || isOcrReady()) return;
      void warmUpOcr().catch(() => {
        // Silent retry happens when user actually enters camera/upload
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(kickOff, { timeout: 1500 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timerId = window.setTimeout(kickOff, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [currentStep]);

  const itemsRef = useRef<ShipmentItem[]>(items);
  itemsRef.current = items;
  const defaultsRef = useRef<BatchDefaults>(defaults);
  defaultsRef.current = defaults;
  const skippedRef = useRef<Set<string>>(skippedReviewIds);
  skippedRef.current = skippedReviewIds;

  const commitItems = useCallback((updater: (prev: ShipmentItem[]) => ShipmentItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    return next;
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (items.length > 0 && !isExported) {
        e.preventDefault();
        e.returnValue = 'ยังมีข้อมูลที่ยังไม่ได้ส่งออก หากปิดหน้านี้ข้อมูลจะหายทันที';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [items.length, isExported]);

  const handleDefaultsChange = useCallback(
    (next: BatchDefaults) => {
      defaultsRef.current = next;
      setDefaults(next);
      commitItems((prev) => {
        if (prev.length === 0) return prev;
        return syncSenderAndCodToItems(prev, next, { includeServiceAndBox: false });
      });
    },
    [commitItems],
  );

  const startReviewQueue = useCallback(
    (sourceItems: ShipmentItem[], options: { skipSet: Set<string>; goExportWhenDone: boolean }) => {
      const scanOrder = [...sourceItems].reverse();
      const eligible = scanOrder.filter(
        (i) => i.reviewed === false && !options.skipSet.has(i.id),
      );
      if (eligible.length === 0) {
        setActiveEditorId(null);
        setPendingExportAfterReview(false);
        return false;
      }
      setReviewQueueTotal(eligible.length);
      setReviewQueueDone(0);
      setEditorMode('review-queue');
      setPendingExportAfterReview(options.goExportWhenDone);
      setActiveEditorId(eligible[0].id);
      return true;
    },
    [],
  );

  const goToStep = useCallback(
    (nextStep: WizardStep) => {
      if (nextStep >= 5 && itemsRef.current.length > 0) {
        commitItems((prev) =>
          syncSenderAndCodToItems(prev, defaultsRef.current, { includeServiceAndBox: true }),
        );
      }

      if (nextStep === 6 && reviewMode === 'batch' && itemsRef.current.length > 0) {
        const started = startReviewQueue(itemsRef.current, {
          skipSet: skippedRef.current,
          goExportWhenDone: true,
        });
        if (started) return;
      }

      setCurrentStep(nextStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [commitItems, reviewMode, startReviewQueue],
  );

  const advanceReviewQueue = useCallback(
    (nextItems: ShipmentItem[], nextSkipped: Set<string>, incrementDone: boolean) => {
      const scanOrder = [...nextItems].reverse();
      const nextItem = nextToReview(scanOrder, nextSkipped);
      if (nextItem) {
        if (incrementDone) setReviewQueueDone((d) => d + 1);
        setActiveEditorId(nextItem.id);
        return;
      }

      setActiveEditorId(null);
      setEditorMode('edit');
      const shouldGoExport = pendingExportAfterReview;
      setPendingExportAfterReview(false);
      if (shouldGoExport) {
        setCurrentStep(6);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [pendingExportAfterReview],
  );

  const handleManualCaptureParsed = useCallback(
    (parsed: ParsedLabelResult) => {
      const created = createShipmentFromParsed(parsed, defaultsRef.current, 'camera-manual');
      commitItems((prev) => [created, ...prev]);
      setIsExported(false);

      if (reviewMode === 'each') {
        setEditorMode('review-single');
        setPendingExportAfterReview(false);
        setActiveEditorId(created.id);
      } else {
        showToast('เก็บข้อมูลซองแล้ว');
      }
    },
    [commitItems, reviewMode, showToast],
  );

  const handlePhotoBatchParsed = useCallback(
    (parsedList: ParsedLabelResult[]) => {
      const created = parsedList.map((p) =>
        createShipmentFromParsed(p, defaultsRef.current, 'photo'),
      );
      const nextItems = commitItems((prev) => [...[...created].reverse(), ...prev]);
      setIsExported(false);

      if (reviewMode === 'each') {
        if (created.length === 1) {
          setEditorMode('review-single');
          setPendingExportAfterReview(false);
          setActiveEditorId(created[0].id);
        } else {
          startReviewQueue(nextItems, {
            skipSet: skippedRef.current,
            goExportWhenDone: false,
          });
        }
      } else {
        showToast(`เก็บแล้ว ${created.length} ซอง`);
      }
    },
    [commitItems, reviewMode, startReviewQueue, showToast],
  );

  const handleAutoAddItem = useCallback(
    (parsed: ParsedLabelResult): string => {
      const created = createShipmentFromParsed(parsed, defaultsRef.current, 'camera-auto');
      commitItems((prev) => [created, ...prev]);
      setIsExported(false);
      return created.id;
    },
    [commitItems],
  );

  const handleAutoImproveItem = useCallback(
    (id: string, better: ParsedLabelResult) => {
      commitItems((prev) =>
        prev.map((it) =>
          it.id === id ? improveShipmentFromParsed(it, better, defaultsRef.current) : it,
        ),
      );
      setIsExported(false);
    },
    [commitItems],
  );

  const handleAutoAddedNotify = useCallback(
    (id: string, _parsed: ParsedLabelResult) => {
      if (reviewMode === 'each' && id) {
        setEditorMode('review-single');
        setPendingExportAfterReview(false);
        setActiveEditorId(id);
      }
    },
    [reviewMode],
  );

  const handlePasteAdd = useCallback(
    (parsedList: ParsedLabelResult[]) => {
      const created = parsedList.map((p) =>
        createShipmentFromParsed(p, defaultsRef.current, 'paste'),
      );
      commitItems((prev) => [...[...created].reverse(), ...prev]);
      setIsExported(false);
      showToast(`เพิ่ม ${created.length} รายการ`);
    },
    [commitItems, showToast],
  );

  const handleAddBlankItem = useCallback(() => {
    const blank = createShipmentFromParsed(
      createBlankParsedResult(),
      defaultsRef.current,
      'manual',
    );
    commitItems((prev) => [blank, ...prev]);
    setIsExported(false);
    setEditorMode('edit');
    setActiveEditorId(blank.id);
  }, [commitItems]);

  const handleUpdateItem = useCallback(
    (updated: ShipmentItem) => {
      commitItems((prev) =>
        prev.map((it) => {
          if (it.id !== updated.id) return it;
          const settled = settleWarnings(it, updated, 'receiver');
          if (
            isExactMasterAddress(
              settled.receiver_subdistrict,
              settled.receiver_district_state,
              settled.receiver_province_city,
              settled.receiver_postalcode,
            )
          ) {
            return { ...settled, addressCandidates: [] };
          }
          return settled;
        }),
      );
      setIsExported(false);
    },
    [commitItems],
  );

  const handleConfirmItem = useCallback(
    (item: ShipmentItem) => {
      const nextItems = commitItems((prev) =>
        prev.map((it) => (it.id === item.id ? confirmReviewed(item) : it)),
      );
      const nextSkipped = new Set(skippedRef.current);
      nextSkipped.delete(item.id);
      skippedRef.current = nextSkipped;
      setSkippedReviewIds(nextSkipped);
      setIsExported(false);

      if (editorMode === 'review-queue') {
        advanceReviewQueue(nextItems, nextSkipped, true);
      } else {
        setActiveEditorId(null);
      }
    },
    [advanceReviewQueue, commitItems, editorMode],
  );

  const handleDeferItem = useCallback(
    (item: ShipmentItem) => {
      const nextSkipped = new Set(skippedRef.current);
      nextSkipped.add(item.id);
      skippedRef.current = nextSkipped;
      setSkippedReviewIds(nextSkipped);

      if (editorMode === 'review-queue') {
        advanceReviewQueue(itemsRef.current, nextSkipped, true);
      } else {
        setActiveEditorId(null);
      }
    },
    [advanceReviewQueue, editorMode],
  );

  const handleDeleteItem = useCallback(
    (id: string) => {
      const nextItems = commitItems((prev) => prev.filter((it) => it.id !== id));
      if (nextItems.length === 0) setIsExported(true);

      const nextSkipped = new Set(skippedRef.current);
      nextSkipped.delete(id);
      skippedRef.current = nextSkipped;
      setSkippedReviewIds(nextSkipped);

      if (activeEditorId === id) {
        if (editorMode === 'review-queue') {
          advanceReviewQueue(nextItems, nextSkipped, true);
        } else {
          setActiveEditorId(null);
        }
      }
    },
    [activeEditorId, advanceReviewQueue, commitItems, editorMode],
  );

  const handlePauseBatchReview = useCallback(() => {
    setActiveEditorId(null);
    setPendingExportAfterReview(false);
    setEditorMode('edit');
    setCurrentStep(5);
    setActiveInputTab('list');
  }, []);

  const handleReviewUnreviewedFromExport = useCallback(() => {
    const emptySkip = new Set<string>();
    skippedRef.current = emptySkip;
    setSkippedReviewIds(emptySkip);
    startReviewQueue(itemsRef.current, {
      skipSet: emptySkip,
      goExportWhenDone: true,
    });
  }, [startReviewQueue]);

  const exportReadyItems = useMemo(
    () => syncSenderAndCodToItems(items, defaults, { includeServiceAndBox: false }),
    [items, defaults],
  );

  const activeEditorItem = useMemo(
    () => exportReadyItems.find((it) => it.id === activeEditorId) || null,
    [exportReadyItems, activeEditorId],
  );

  const incompleteCount = useMemo(
    () =>
      exportReadyItems.filter((it) =>
        validateShipmentItem(it).some((iss) => iss.severity === 'error'),
      ).length,
    [exportReadyItems],
  );

  const unreviewedCount = useMemo(
    () => exportReadyItems.filter((it) => it.reviewed === false).length,
    [exportReadyItems],
  );

  const handleQuickDownload = useCallback(() => {
    if (exportReadyItems.length === 0 || incompleteCount > 0) return;
    const fileName = downloadCmpExcel(exportReadyItems, defaults.sender.sender_name);
    setIsExported(true);
    setShowExitGuard(false);
    showToast(`ดาวน์โหลด ${fileName}`);
  }, [exportReadyItems, incompleteCount, defaults.sender.sender_name, showToast]);

  const resetAllSessionData = useCallback(() => {
    const fresh = createFreshBatchDefaults();
    defaultsRef.current = fresh;
    setDefaults(fresh);
    itemsRef.current = [];
    setItems([]);
    skippedRef.current = new Set();
    setSkippedReviewIds(new Set());
    setActiveEditorId(null);
    setPendingExportAfterReview(false);
    setIsExported(true);
    setShowExitGuard(false);
    setActiveInputTab('camera');
    setCurrentStep(1);
    // Zero-fill Worker RAM buffers on shift clear
    void clearOcrMemory();
    showToast('ล้างข้อมูลทั้งหมด (จบกะ) เรียบร้อยแล้ว');
  }, [showToast]);

  const handleRequestFinish = useCallback(() => {
    if (items.length > 0 && !isExported) {
      setShowExitGuard(true);
      return;
    }
    resetAllSessionData();
  }, [items.length, isExported, resetAllSessionData]);

  const handleConfirmDiscard = useCallback(() => {
    resetAllSessionData();
  }, [resetAllSessionData]);

  const selectedService = getServiceById(defaults.service_no);
  const selectedBox = getBoxById(defaults.box_id);

  const senderComplete = Boolean(
    defaults.sender.sender_name.trim() &&
      isValidThaiPhone(defaults.sender.sender_telephone) &&
      defaults.sender.sender_address.trim() &&
      isExactMasterAddress(
        defaults.sender.sender_subdistrict,
        defaults.sender.sender_district_state,
        defaults.sender.sender_province_city,
        defaults.sender.sender_postalcode,
      ),
  );

  const boxComplete = Boolean(
    defaults.box_id &&
      Number(defaults.total_weight) > 0 &&
      (defaults.box_id !== '436' ||
        (Number(defaults.box_width) > 0 &&
          Number(defaults.box_length) > 0 &&
          Number(defaults.box_height) > 0)),
  );

  const stepsMeta: StepMeta[] = useMemo(
    () => [
      {
        step: 1,
        label: 'ผู้ส่ง',
        summary: defaults.sender.sender_name.trim() || 'ยังไม่กรอก',
        completed: senderComplete,
      },
      {
        step: 2,
        label: 'บริการ',
        summary: selectedService?.nameTh || 'เลือกบริการ',
        completed: Boolean(defaults.service_no),
      },
      {
        step: 3,
        label: 'บรรจุภัณฑ์',
        summary: selectedBox
          ? `${selectedBox.nameTh} (${defaults.total_weight || 0} ก.)`
          : 'เลือกขนาด',
        completed: boxComplete,
      },
      {
        step: 4,
        label: 'COD',
        summary: !defaults.codDefaults.hasCod
          ? 'ไม่มี COD'
          : defaults.codDefaults.cod_phone_number
            ? `COD (${defaults.codDefaults.cod_phone_number})`
            : 'มี COD',
        completed: currentStep > 4,
      },
      {
        step: 5,
        label: 'สแกนผู้รับ',
        summary: items.length > 0 ? `เก็บแล้ว ${items.length} ชิ้น` : 'ยังไม่มีรายการ',
        completed: items.length > 0,
      },
      {
        step: 6,
        label: 'ส่งออก',
        summary: items.length > 0 && isExported ? 'ส่งออกแล้ว' : 'Excel / อีเมล',
        completed: items.length > 0 && isExported,
      },
    ],
    [
      defaults,
      senderComplete,
      selectedService,
      selectedBox,
      boxComplete,
      currentStep,
      items.length,
      isExported,
    ],
  );

  const editorDisplayIndex = useMemo(() => {
    if (!activeEditorItem) return 1;
    if (editorMode === 'review-queue') {
      return Math.min(reviewQueueTotal, reviewQueueDone + 1);
    }
    const idxFromNewest = exportReadyItems.findIndex((i) => i.id === activeEditorItem.id);
    return idxFromNewest >= 0 ? exportReadyItems.length - idxFromNewest : exportReadyItems.length;
  }, [activeEditorItem, editorMode, reviewQueueDone, reviewQueueTotal, exportReadyItems]);

  const editorIsLastInQueue = useMemo(() => {
    if (editorMode !== 'review-queue' || !activeEditorItem) return true;
    const scanOrder = [...exportReadyItems].reverse();
    const remainingAfterThis = scanOrder.filter(
      (i) => i.id !== activeEditorItem.id && i.reviewed === false && !skippedReviewIds.has(i.id),
    );
    return remainingAfterThis.length === 0;
  }, [editorMode, activeEditorItem, exportReadyItems, skippedReviewIds]);

  const getLatestItems = useCallback(() => itemsRef.current, []);

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full flex-col overflow-x-clip bg-[#F6F6F8] text-[#010101]">
      {/* Canvas-Blended One UI Header (compact on mobile) */}
      <header className="bg-[#F6F6F8] pt-safe">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 pt-2.5 pb-1 sm:px-6 sm:pt-3.5 sm:pb-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#D31924] text-white sm:h-9 sm:w-9">
              <ScanText className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate text-[20px] font-bold leading-tight tracking-tight text-[#010101]">
                  CMP Smart Scanner
                </h1>
              </div>
              <div className="flex items-center gap-1 text-[11px] font-medium text-[#636366]">
                <Lock className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span className="truncate">ไม่เก็บประวัติการใช้งาน</span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canToggleFullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'ออกจากเต็มจอ' : 'แสดงเต็มจอ'}
                title={isFullscreen ? 'ออกจากเต็มจอ' : 'แสดงเต็มจอ'}
                className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-white text-[#636366] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[#F1F3F6]"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-5 w-5" strokeWidth={2} />
                ) : (
                  <Maximize2 className="h-5 w-5" strokeWidth={2} />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleRequestFinish}
              title="ล้างข้อมูลทั้งหมด (จบกะ)"
              className="inline-flex min-h-[48px] shrink-0 select-none items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#010101] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[#F1F3F6]"
            >
              <LogOut className="h-4 w-4 text-[#B91C1C]" strokeWidth={2} />
              <span className="sm:hidden">ล้างจบกะ</span>
              <span className="hidden sm:inline">ล้างข้อมูลทั้งหมด (จบกะ)</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-2.5 px-3 py-1.5 sm:space-y-3.5 sm:px-6 sm:py-3">
        <StepHeaderBar steps={stepsMeta} currentStep={currentStep} onSelectStep={goToStep} />

        {/* Steps 1–4 */}
        {currentStep <= 4 && (
          <BatchSetupPanel
            step={currentStep as 1 | 2 | 3 | 4}
            defaults={defaults}
            onChange={handleDefaultsChange}
            onPrev={() => goToStep((currentStep - 1) as WizardStep)}
            onNext={() => goToStep((currentStep + 1) as WizardStep)}
          />
        )}

        {/* Step 5: Receiver Scan / Paste + Scanned List */}
        {currentStep === 5 && (
          <div className="pb-bottom-bar w-full max-w-full space-y-3.5">
            <div className="grid w-full max-w-full gap-4 lg:grid-cols-12">
              <div className="min-w-0 space-y-3.5 lg:col-span-7">
                {/* Desktop Segmented Pill Bar (Mobile uses Bottom Floating Pill Bar) */}
                <div className="hidden grid-cols-2 gap-1 rounded-full bg-white p-1 shadow-xs lg:grid">
                  <button
                    type="button"
                    onClick={() => setActiveInputTab('camera')}
                    className={`inline-flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                      activeInputTab === 'camera'
                        ? 'bg-[#141416] text-white'
                        : 'text-[#636366] hover:bg-[#F1F3F6]'
                    }`}
                  >
                    <Camera className="h-4 w-4" strokeWidth={2} />
                    <span>กล้องสแกนซอง</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveInputTab('paste')}
                    className={`inline-flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                      activeInputTab === 'paste'
                        ? 'bg-[#141416] text-white'
                        : 'text-[#636366] hover:bg-[#F1F3F6]'
                    }`}
                  >
                    <ClipboardPaste className="h-4 w-4" strokeWidth={2} />
                    <span>วางรวม 1 ช่อง</span>
                  </button>
                </div>

                <div className={activeInputTab === 'camera' ? 'block w-full min-w-0 space-y-3.5' : 'hidden'}>
                  <CameraScanner
                    totalCount={items.length}
                    isTabActive={currentStep === 5 && activeInputTab === 'camera'}
                    isModalOpen={Boolean(activeEditorId)}
                    isBarcodeOpen={isBarcodeScannerOpen}
                    scanMode={scanMode}
                    autoSeconds={autoSeconds}
                    autoItemDelay={autoItemDelay}
                    reviewMode={reviewMode}
                    onScanModeChange={setScanMode}
                    onAutoSecondsChange={setAutoSeconds}
                    onAutoItemDelayChange={setAutoItemDelay}
                    onReviewModeChange={setReviewMode}
                    getLatestItems={getLatestItems}
                    onManualCaptureParsed={handleManualCaptureParsed}
                    onPhotoBatchParsed={handlePhotoBatchParsed}
                    onAutoAddItem={handleAutoAddItem}
                    onAutoImproveItem={handleAutoImproveItem}
                    onAutoAddedNotify={handleAutoAddedNotify}
                  />

                  <div className="lg:hidden">
                    <CameraRecentResults
                      items={exportReadyItems}
                      onEditItem={(id) => {
                        setEditorMode('edit');
                        setPendingExportAfterReview(false);
                        setActiveEditorId(id);
                      }}
                      onUpdateItem={handleUpdateItem}
                      onDeleteItem={handleDeleteItem}
                      onOpenFullList={() => setActiveInputTab('list')}
                    />
                  </div>
                </div>

                {activeInputTab === 'paste' && (
                  <SmartPastePanel onAddParsedItems={handlePasteAdd} />
                )}

                {activeInputTab === 'list' && (
                  <div className="lg:hidden">
                    <ShipmentList
                      items={exportReadyItems}
                      codDetailMode={defaults.codDefaults.codDetailMode}
                      onEditItem={(id) => {
                        setEditorMode('edit');
                        setPendingExportAfterReview(false);
                        setActiveEditorId(id);
                      }}
                      onUpdateItem={handleUpdateItem}
                      onDeleteItem={handleDeleteItem}
                      onAddBlankItem={handleAddBlankItem}
                    />
                  </div>
                )}
              </div>

              <div className="hidden min-w-0 lg:col-span-5 lg:block">
                <div className="scroll-touch sticky top-6 max-h-[calc(100dvh-5rem)] pr-1">
                  <ShipmentList
                    items={exportReadyItems}
                    codDetailMode={defaults.codDefaults.codDetailMode}
                    onEditItem={(id) => {
                      setEditorMode('edit');
                      setPendingExportAfterReview(false);
                      setActiveEditorId(id);
                    }}
                    onUpdateItem={handleUpdateItem}
                    onDeleteItem={handleDeleteItem}
                    onAddBlankItem={handleAddBlankItem}
                  />
                </div>
              </div>
            </div>

            {/* Mobile (< lg): One UI Floating Pill Bar in Thumb Zone (fits 320px+ cleanly) */}
            {!keyboardOpen && (
              <div className="fixed inset-x-0 bottom-0 z-30 px-2.5 pb-safe sm:px-3 lg:hidden">
                <div className="mx-auto flex max-w-md items-center gap-0.5 rounded-full bg-white p-1.5 shadow-lg ring-1 ring-[#E6E6EA] sm:gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveInputTab('camera')}
                    className={`flex min-h-[48px] min-w-0 flex-1 select-none items-center justify-center gap-1 whitespace-nowrap rounded-full px-1.5 py-2 text-[11px] font-bold transition duration-200 active:scale-[0.97] sm:px-2 sm:text-xs ${
                      activeInputTab === 'camera'
                        ? 'bg-[#141416] text-white'
                        : 'text-[#636366]'
                    }`}
                  >
                    <Camera className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>กล้อง</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveInputTab('paste')}
                    className={`flex min-h-[48px] min-w-0 flex-1 select-none items-center justify-center gap-1 whitespace-nowrap rounded-full px-1.5 py-2 text-[11px] font-bold transition duration-200 active:scale-[0.97] sm:px-2 sm:text-xs ${
                      activeInputTab === 'paste'
                        ? 'bg-[#141416] text-white'
                        : 'text-[#636366]'
                    }`}
                  >
                    <ClipboardPaste className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>วางรวม</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveInputTab('list')}
                    className={`flex min-h-[48px] min-w-0 flex-1 select-none items-center justify-center gap-1 whitespace-nowrap rounded-full px-1.5 py-2 text-[11px] font-bold transition duration-200 active:scale-[0.97] sm:px-2 sm:text-xs ${
                      activeInputTab === 'list'
                        ? 'bg-[#141416] text-white'
                        : 'text-[#636366]'
                    }`}
                  >
                    <ClipboardList className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span className="font-mono tabular-nums">({items.length})</span>
                  </button>

                  <div className="mx-0.5 h-6 w-[1px] shrink-0 bg-[#E6E6EA]" />

                  <button
                    type="button"
                    disabled={items.length === 0}
                    onClick={() => goToStep(6)}
                    className={`flex min-h-[48px] shrink-0 select-none items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-[11px] font-bold text-white transition duration-200 active:scale-[0.97] disabled:bg-[#E2E4E9] disabled:text-[#8E8E93] sm:px-3.5 sm:text-xs ${
                      activeInputTab === 'camera'
                        ? 'bg-[#141416]'
                        : 'bg-[#D31924] active:bg-[#A9121B]'
                    }`}
                  >
                    <span>ส่งออก</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" strokeWidth={2} />
                  </button>
                </div>
              </div>
            )}

            {/* Desktop (lg+): Step 5 Bottom Navigation */}
            <div className="hidden items-center justify-between gap-3 pt-1 lg:flex">
              <button
                type="button"
                onClick={() => goToStep(4)}
                className="inline-flex min-h-[50px] select-none items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[15px] font-semibold text-[#010101] shadow-xs transition duration-200 active:scale-[0.97]"
              >
                <ArrowLeft className="h-5 w-5" strokeWidth={2} />
                <span>ย้อนกลับ</span>
              </button>

              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => goToStep(6)}
                className={`inline-flex min-h-[50px] select-none items-center gap-2 rounded-full px-6 py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] disabled:bg-[#E2E4E9] disabled:text-[#8E8E93] ${
                  activeInputTab === 'camera'
                    ? 'bg-[#141416]'
                    : 'bg-[#D31924] active:bg-[#A9121B]'
                }`}
              >
                <span>
                  ส่งออก Excel (<span className="font-mono tabular-nums">{items.length}</span>)
                </span>
                <ArrowRight className="h-5 w-5" strokeWidth={2} />
              </button>
            </div>
          </div>
        )}

        {/* Step 6: Export Excel & Send Email */}
        {currentStep === 6 && (
          <ExportStepView
            items={exportReadyItems}
            fallbackSenderName={defaults.sender.sender_name}
            unreviewedCount={unreviewedCount}
            onReviewUnreviewed={handleReviewUnreviewedFromExport}
            onBackToScan={() => {
              if (incompleteCount > 0) setActiveInputTab('list');
              goToStep(5);
            }}
            onRequestFinish={handleRequestFinish}
            onExportSuccess={(method, detail) => {
              setIsExported(true);
              showToast(
                method === 'email' ? `ส่งอีเมลถึง ${detail} แล้ว` : `ดาวน์โหลด ${detail} แล้ว`,
              );
            }}
          />
        )}
      </main>

      {/* Single Centralized Review / Edit Modal */}
      {activeEditorItem && (
        <ItemEditorModal
          item={activeEditorItem}
          mode={editorMode}
          displayIndex={editorDisplayIndex}
          queueTotal={reviewQueueTotal}
          isLastInQueue={editorIsLastInQueue}
          canPauseReview={editorMode === 'review-queue' && pendingExportAfterReview}
          onUpdate={handleUpdateItem}
          onConfirm={handleConfirmItem}
          onDefer={handleDeferItem}
          onDelete={handleDeleteItem}
          onPauseReview={handlePauseBatchReview}
          onCloseWithoutConfirm={() => {
            setIsBarcodeScannerOpen(false);
            setActiveEditorId(null);
          }}
          onBarcodeModalOpenChange={setIsBarcodeScannerOpen}
        />
      )}

      {showExitGuard && (
        <ExitGuardModal
          itemCount={items.length}
          hasIncompleteItems={incompleteCount > 0}
          onDownloadNow={handleQuickDownload}
          onOpenEmail={() => {
            setShowExitGuard(false);
            if (incompleteCount > 0) {
              setActiveInputTab('list');
              goToStep(5);
            } else {
              goToStep(6);
            }
          }}
          onConfirmDiscard={handleConfirmDiscard}
          onCancel={() => setShowExitGuard(false)}
        />
      )}

      {/* One UI Floating Pill Snackbar */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#141416] px-5 py-3 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
