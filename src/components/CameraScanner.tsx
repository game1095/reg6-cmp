import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Layers,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  ScanText,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useRearCamera } from '../hooks/useRearCamera';
import { createAutoScanner, type AutoStatus } from '../lib/autoScan';
import {
  clearOcrMemory,
  createFrameGate,
  isOcrReady,
  playScanSuccessFeedback,
  scanReceiverFromSource,
  warmUpOcr,
  type CropRoi,
  type FrameGateReason,
} from '../lib/ocrEngine';
import type {
  AutoScanSeconds,
  ParsedLabelResult,
  ReviewMode,
  ScanMode,
  ShipmentItem,
} from '../types/cmp';

interface CameraScannerProps {
  totalCount: number;
  isTabActive: boolean;
  isModalOpen: boolean;
  isBarcodeOpen: boolean;
  scanMode: ScanMode;
  autoSeconds: AutoScanSeconds;
  autoItemDelay: number;
  reviewMode: ReviewMode;
  onScanModeChange: (mode: ScanMode) => void;
  onAutoSecondsChange: (seconds: AutoScanSeconds) => void;
  onAutoItemDelayChange: (seconds: number) => void;
  onReviewModeChange: (mode: ReviewMode) => void;
  getLatestItems: () => ShipmentItem[];
  onManualCaptureParsed: (parsed: ParsedLabelResult) => void;
  onPhotoBatchParsed: (parsedList: ParsedLabelResult[]) => void;
  onAutoAddItem: (parsed: ParsedLabelResult) => string;
  onAutoImproveItem: (id: string, better: ParsedLabelResult) => void;
  onAutoAddedNotify: (id: string, parsed: ParsedLabelResult) => void;
}

const ROI: CropRoi = { x: 0.06, y: 0.1, w: 0.88, h: 0.8 };
const INTERVAL_PRESETS = [1, 2, 3, 5] as const;
const ITEM_DELAY_PRESETS = [0, 1.5, 3, 5] as const;
const PREP_DELAY_PRESETS = [0, 3, 5, 8] as const;

const formatSec = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1));
const clampHalfSec = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(n * 2) / 2));

const waitForBrowserPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 35));
  });

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export const CameraScanner: React.FC<CameraScannerProps> = ({
  totalCount,
  isTabActive,
  isModalOpen,
  isBarcodeOpen,
  scanMode,
  autoSeconds,
  autoItemDelay,
  reviewMode,
  onScanModeChange,
  onAutoSecondsChange,
  onAutoItemDelayChange,
  onReviewModeChange,
  getLatestItems,
  onManualCaptureParsed,
  onPhotoBatchParsed,
  onAutoAddItem,
  onAutoImproveItem,
  onAutoAddedNotify,
}) => {
  const {
    videoRef,
    cameraActive,
    cameraError,
    isInsecureContext,
    liveCameraSupported,
    torchOn,
    torchUnavailable,
    toggleTorch,
    zoomSupported,
    zoomLevel,
    cycleZoom,
    takeStillPhoto,
    triggerRefocus,
    startCamera,
    stopCamera,
  } = useRearCamera({
    forceRelease: !isTabActive || isBarcodeOpen,
  });

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [ocrReady, setOcrReady] = useState(() => isOcrReady());
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);

  const [autoRunning, setAutoRunning] = useState(false);
  const [autoPausedByUser, setAutoPausedByUser] = useState(false);
  const [autoStatus, setAutoStatus] = useState<AutoStatus>('waiting');
  const [autoMisses, setAutoMisses] = useState(0);
  const [autoBannerName, setAutoBannerName] = useState('');
  const [autoBannerRegion, setAutoBannerRegion] = useState('');
  const [autoAddedOrder, setAutoAddedOrder] = useState(0);
  const [autoStartDelay, setAutoStartDelay] = useState(5);
  const [cooldownMs, setCooldownMs] = useState(0);
  const [cooldownTotalMs, setCooldownTotalMs] = useState(0);
  const [autoFlashSuccess, setAutoFlashSuccess] = useState(false);
  const [gateHint, setGateHint] = useState('');
  const [gateReason, setGateReason] = useState<FrameGateReason | null>(null);

  const autoPausedByUserRef = useRef(false);

  const [showCheckmark, setShowCheckmark] = useState(false);
  const [focusPulse, setFocusPulse] = useState(false);
  const [lastScanned, setLastScanned] = useState<ParsedLabelResult | null>(null);
  const [scanHint, setScanHint] = useState('เปิดกล้องหลัง เล็งที่อยู่ในกรอบแล้วกดถ่าย');
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  useAndroidBackGuard(settingsOpen, () => setSettingsOpen(false));
  useBodyScrollLock(settingsOpen);

  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const lastAddedIdRef = useRef<string>('');
  const prevBarcodeOpenRef = useRef(isBarcodeOpen);

  const requestWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // ignore unsupported wake lock
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const triggerSuccessVisual = useCallback((parsed: ParsedLabelResult, nonBlocking = false) => {
    setLastScanned(parsed);
    if (nonBlocking) {
      setAutoFlashSuccess(true);
      window.setTimeout(() => setAutoFlashSuccess(false), 900);
    } else {
      setShowCheckmark(true);
      window.setTimeout(() => {
        setShowCheckmark(false);
      }, 1000);
    }
    if (soundEnabledRef.current) {
      playScanSuccessFeedback();
    }
  }, []);

  const callbacksRef = useRef({
    getLatestItems,
    onAutoAddItem,
    onAutoImproveItem,
    onAutoAddedNotify,
    reviewMode,
    triggerSuccessVisual,
    triggerRefocus,
  });
  useEffect(() => {
    callbacksRef.current = {
      getLatestItems,
      onAutoAddItem,
      onAutoImproveItem,
      onAutoAddedNotify,
      reviewMode,
      triggerSuccessVisual,
      triggerRefocus,
    };
  }, [
    getLatestItems,
    onAutoAddItem,
    onAutoImproveItem,
    onAutoAddedNotify,
    reviewMode,
    triggerSuccessVisual,
    triggerRefocus,
  ]);

  const frameGateRef = useRef<ReturnType<typeof createFrameGate> | null>(null);
  if (!frameGateRef.current) {
    frameGateRef.current = createFrameGate();
  }

  const scannerRef = useRef<ReturnType<
    typeof createAutoScanner<ParsedLabelResult, ShipmentItem>
  > | null>(null);

  if (!scannerRef.current) {
    scannerRef.current = createAutoScanner<ParsedLabelResult, ShipmentItem>({
      seconds: autoSeconds,
      itemDelaySeconds: autoItemDelay,
      startDelaySeconds: autoStartDelay,
      checkFrame: () => {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0) {
          return { ok: false, reason: 'blur', hint: 'กำลังรอสัญญาณกล้อง...' };
        }
        return frameGateRef.current!.evaluate(video, ROI);
      },
      onSceneAccepted: () => {
        frameGateRef.current?.markAccepted();
      },
      onResetScene: () => {
        frameGateRef.current?.resetScene();
      },
      onNeedRefocus: () => {
        void callbacksRef.current.triggerRefocus();
      },
      read: async () => {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0) return null;
        const res = await scanReceiverFromSource(video, ROI, undefined, {
          useBurst: false,
          singleFrame: true,
        });
        return res.valid ? res.parsed : null;
      },
      getItems: () => callbacksRef.current.getLatestItems(),
      onAdd: (parsed) => {
        const id = callbacksRef.current.onAutoAddItem(parsed);
        lastAddedIdRef.current = id;
        return id;
      },
      onImprove: (id, better) => {
        callbacksRef.current.onAutoImproveItem(id, better);
      },
      onStatus: (status, info) => {
        setAutoStatus(status);
        setAutoMisses(info.misses);
        if (status === 'cooldown' || status === 'preparing') {
          setCooldownMs(info.cooldownRemainingMs ?? 0);
          if (info.cooldownTotalMs) setCooldownTotalMs(info.cooldownTotalMs);
        } else {
          setCooldownMs(0);
          setCooldownTotalMs(0);
        }
        if (status === 'skipped_gate') {
          setGateReason(info.gateReason ?? null);
          setGateHint(info.gateHint || '');
        } else {
          setGateReason(null);
          setGateHint('');
        }
        if (status === 'added' && info.parsed) {
          const countNow = callbacksRef.current.getLatestItems().length;
          setAutoAddedOrder(countNow);
          setAutoBannerName(info.parsed.receiver_name || '');
          setAutoBannerRegion(
            info.parsed.receiver_subdistrict
              ? `${info.parsed.receiver_subdistrict} ${info.parsed.receiver_postalcode}`.trim()
              : info.parsed.receiver_postalcode || '',
          );
          // Non-blocking green reticle + chime so user can immediately align the next parcel
          callbacksRef.current.triggerSuccessVisual(info.parsed, true);
          if (callbacksRef.current.reviewMode === 'each') {
            scannerRef.current?.pause();
          }
          callbacksRef.current.onAutoAddedNotify(lastAddedIdRef.current, info.parsed);
        } else if (status === 'improved' && info.parsed) {
          setLastScanned(info.parsed);
          setAutoBannerName(info.parsed.receiver_name || '');
          setAutoBannerRegion(
            info.parsed.receiver_subdistrict
              ? `${info.parsed.receiver_subdistrict} ${info.parsed.receiver_postalcode}`.trim()
              : info.parsed.receiver_postalcode || '',
          );
        }
      },
    });
  }

  const stopAutoScanner = useCallback(() => {
    scannerRef.current?.stop();
    frameGateRef.current?.clear();
    autoPausedByUserRef.current = false;
    setAutoPausedByUser(false);
    setAutoRunning(false);
    setAutoStatus('waiting');
    setAutoMisses(0);
    setCooldownMs(0);
    setCooldownTotalMs(0);
    setAutoFlashSuccess(false);
    setGateReason(null);
    setGateHint('');
    releaseWakeLock();
  }, [releaseWakeLock]);

  useEffect(() => {
    scannerRef.current?.setSeconds(autoSeconds);
  }, [autoSeconds]);

  useEffect(() => {
    scannerRef.current?.setItemDelaySeconds(autoItemDelay);
  }, [autoItemDelay]);

  useEffect(() => {
    scannerRef.current?.setStartDelaySeconds(autoStartDelay);
  }, [autoStartDelay]);

  useEffect(() => {
    if (scanMode !== 'auto' && scannerRef.current?.running) {
      stopAutoScanner();
    }
  }, [scanMode, stopAutoScanner]);

  useEffect(() => {
    if (!isTabActive && scannerRef.current?.running) {
      stopAutoScanner();
    }
  }, [isTabActive, stopAutoScanner]);

  useEffect(() => {
    const scanner = scannerRef.current;
    if (!scanner || !scanner.running) {
      prevBarcodeOpenRef.current = isBarcodeOpen;
      return;
    }
    const anyOpen = isModalOpen || isBarcodeOpen || settingsOpen;
    if (anyOpen) {
      scanner.pause();
    } else {
      const wasBarcode = prevBarcodeOpenRef.current;
      if (wasBarcode && isTabActive) {
        startCamera().then((ok) => {
          if (ok && scanner.running && !autoPausedByUserRef.current) scanner.resume();
          else if (!ok) stopAutoScanner();
        });
      } else if (!autoPausedByUserRef.current) {
        scanner.resume();
      }
    }
    prevBarcodeOpenRef.current = isBarcodeOpen;
  }, [isModalOpen, isBarcodeOpen, settingsOpen, isTabActive, startCamera, stopAutoScanner]);

  useEffect(() => {
    return () => {
      scannerRef.current?.stop();
      frameGateRef.current?.clear();
      void clearOcrMemory();
      releaseWakeLock();
    };
  }, [releaseWakeLock]);

  const ensureCameraAndOcr = useCallback(async (): Promise<boolean> => {
    setIsBusy(true);
    try {
      if (!cameraActive) {
        setOcrStatus('กำลังเปิดกล้องหลัง...');
        await waitForBrowserPaint();
        const opened = await startCamera();
        if (!opened) return false;
      }

      if (!ocrReady && !isOcrReady()) {
        setScanHint('กำลังโหลดตัวอ่าน OCR ภาษาไทย...');
        await warmUpOcr((status, progress) => {
          setOcrStatus(status);
          setOcrProgress(Math.round(progress * 100));
        });
        setOcrReady(true);
      } else if (!ocrReady) {
        setOcrReady(true);
      }

      return true;
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'โหลดตัวอ่าน OCR ไม่สำเร็จ กรุณาลองใหม่';
      setScanHint(msg);
      return false;
    } finally {
      setIsBusy(false);
      setOcrStatus('');
      setOcrProgress(0);
    }
  }, [cameraActive, ocrReady, startCamera]);

  const handleToggleFlash = useCallback(async () => {
    const res = await toggleTorch();
    if (!res.ok && res.reason) {
      setScanHint(res.reason);
    }
  }, [toggleTorch]);

  const handleOpenCamera = useCallback(async () => {
    const ok = await ensureCameraAndOcr();
    if (ok) {
      setScanHint(
        scanMode === 'auto'
          ? 'กดเริ่มสแกนต่อเนื่องแล้ววางซองในกรอบ'
          : 'เล็งที่อยู่ให้อยู่ในกรอบแล้วกดถ่าย',
      );
    }
  }, [ensureCameraAndOcr, scanMode]);

  const handleStopCamera = useCallback(() => {
    stopAutoScanner();
    stopCamera();
  }, [stopAutoScanner, stopCamera]);

  const handleToggleAutoScan = useCallback(async () => {
    if (autoRunning) {
      stopAutoScanner();
      setScanHint('หยุดสแกนต่อเนื่องแล้ว');
      return;
    }

    const ok = await ensureCameraAndOcr();
    if (!ok) return;

    await requestWakeLock();
    autoPausedByUserRef.current = false;
    setAutoPausedByUser(false);
    setAutoRunning(true);
    setAutoStatus(autoStartDelay > 0 ? 'preparing' : 'empty');
    setCooldownMs(autoStartDelay * 1000);
    setCooldownTotalMs(autoStartDelay * 1000);
    setAutoMisses(0);
    scannerRef.current?.start();
  }, [autoRunning, autoStartDelay, ensureCameraAndOcr, requestWakeLock, stopAutoScanner]);

  const handleToggleAutoPause = useCallback(() => {
    const scanner = scannerRef.current;
    if (!scanner || !scanner.running) return;
    if (autoPausedByUserRef.current) {
      autoPausedByUserRef.current = false;
      setAutoPausedByUser(false);
      scanner.resume();
    } else {
      autoPausedByUserRef.current = true;
      setAutoPausedByUser(true);
      scanner.pause();
    }
  }, []);

  const handleRefocusTap = useCallback(async () => {
    if (!cameraActive || isBusy) return;
    setFocusPulse(true);
    await triggerRefocus();
    window.setTimeout(() => setFocusPulse(false), 380);
  }, [cameraActive, isBusy, triggerRefocus]);

  const handleCaptureAndRead = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || isBusy || isModalOpen || isBarcodeOpen) return;

    setIsBusy(true);
    setOcrProgress(10);
    setOcrStatus('กำลังจับภาพความละเอียดสูง...');
    setScanHint('กำลังอ่านและแยกข้อมูล...');
    await waitForBrowserPaint();

    try {
      const displayAspect =
        video.clientWidth > 0 && video.clientHeight > 0
          ? video.clientWidth / video.clientHeight
          : undefined;
      const stillBitmap = await takeStillPhoto();

      const result = await scanReceiverFromSource(
        video,
        ROI,
        (status, progress) => {
          setOcrStatus(status);
          setOcrProgress(Math.round(progress * 100));
        },
        { useBurst: true, stillBitmap, displayAspect },
      );

      if (!result.valid) {
        setScanHint(result.qualityHint || 'ยังไม่พบข้อความที่อยู่ชัดเจน ขยับซองแล้วลองใหม่');
        return;
      }

      onManualCaptureParsed(result.parsed);
      triggerSuccessVisual(result.parsed);
      setScanHint('อ่านสำเร็จ วางซองถัดไปได้เลย');
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : 'อ่านข้อความไม่สำเร็จ กรุณาลองอีกครั้ง';
      setScanHint(errMsg);
    } finally {
      setIsBusy(false);
      setOcrStatus('');
      setOcrProgress(0);
    }
  }, [
    isBusy,
    isModalOpen,
    isBarcodeOpen,
    onManualCaptureParsed,
    takeStillPhoto,
    triggerSuccessVisual,
    videoRef,
  ]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    if (autoRunning) {
      stopAutoScanner();
    }

    setUploadingPhotos(true);
    setOcrProgress(10);
    setOcrStatus('กำลังเตรียมอ่านรูปซอง...');
    await waitForBrowserPaint();

    try {
      if (!ocrReady && !isOcrReady()) {
        await warmUpOcr((status, progress) => {
          setOcrStatus(status);
          setOcrProgress(Math.round(progress * 100));
        });
        setOcrReady(true);
      } else if (!ocrReady) {
        setOcrReady(true);
      }

      const parsedBatch: ParsedLabelResult[] = [];
      for (let i = 0; i < files.length; i++) {
        setScanHint(`กำลังอ่านรูป ${i + 1}/${files.length}`);
        const { img, revoke } = await loadImageFromFile(files[i]);
        try {
          const result = await scanReceiverFromSource(img, undefined, (status, progress) => {
            setOcrStatus(`${status} (${i + 1}/${files.length})`);
            setOcrProgress(Math.round(progress * 100));
          });
          if (result.valid) {
            parsedBatch.push(result.parsed);
            setLastScanned(result.parsed);
          }
        } finally {
          revoke();
        }
      }

      if (parsedBatch.length > 0) {
        if (soundEnabledRef.current) {
          playScanSuccessFeedback();
        }
        onPhotoBatchParsed(parsedBatch);
        setScanHint(`อ่านสำเร็จ ${parsedBatch.length}/${files.length} รูป`);
      } else {
        setScanHint('ไม่พบข้อความที่อยู่ชัดเจนในรูปที่เลือก');
      }
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : 'อ่านไฟล์รูปภาพไม่สำเร็จ กรุณาลองใหม่';
      setScanHint(errMsg);
    } finally {
      setOcrStatus('');
      setOcrProgress(0);
      setUploadingPhotos(false);
    }
  };

  const processingActive = isBusy || uploadingPhotos;
  const isReadingNow = processingActive || (autoRunning && autoStatus === 'reading');

  const reticleStrokeColor =
    showCheckmark || autoFlashSuccess
      ? '#22C55E'
      : focusPulse || (autoRunning && (autoStatus === 'preparing' || autoPausedByUser))
        ? '#F59E0B'
        : isReadingNow
          ? '#D31924'
          : '#FFFFFF';

  const countdownProgressPct =
    cooldownTotalMs > 0
      ? Math.max(0, Math.min(100, (cooldownMs / cooldownTotalMs) * 100))
      : 0;

  const autoStatusDisplay = (() => {
    if (!autoRunning) return null;
    if (autoPausedByUser) {
      return {
        cls: 'bg-[#141416]/90 ring-1 ring-[#F59E0B] text-white',
        icon: 'pause' as const,
        title: 'พักสแกนชั่วคราว',
        sub: 'กด "สแกนต่อ" ด้านล่างเมื่อพร้อม',
      };
    }
    switch (autoStatus) {
      case 'preparing': {
        const secLeft = Math.max(1, Math.ceil(cooldownMs / 1000));
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[#F59E0B] text-white',
          icon: 'clock' as const,
          title: `เตรียมวางซอง (เริ่มใน ${secLeft} วิ)`,
          sub: 'จัดซองให้อยู่ในกรอบแล้วถือให้นิ่ง',
        };
      }
      case 'reading':
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[var(--color-brand-red)] text-white',
          icon: 'spinner' as const,
          title: 'กำลังอ่านซอง ถือให้นิ่ง...',
          sub: '',
        };
      case 'cooldown': {
        const latestSummary = [autoBannerName, autoBannerRegion].filter(Boolean).join(' · ');
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[#22C55E] text-white',
          icon: 'check' as const,
          title: `พักเปลี่ยนซอง (${(cooldownMs / 1000).toFixed(1)} วิ)`,
          sub: latestSummary ? `เก็บ #${autoAddedOrder}: ${latestSummary}` : 'วางซองถัดไปได้เลย',
        };
      }
      case 'added': {
        const latestSummary = [autoBannerName, autoBannerRegion].filter(Boolean).join(' · ');
        return {
          cls: 'bg-[#15803D] text-white',
          icon: 'check' as const,
          title: `เก็บแล้ว ซองที่ #${autoAddedOrder} เปลี่ยนซองได้เลย`,
          sub: latestSummary,
        };
      }
      case 'improved':
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[#22C55E] text-white',
          icon: 'none' as const,
          title: 'อ่านได้ครบขึ้น เปลี่ยนซองได้เลย',
          sub: autoBannerName,
        };
      case 'duplicate':
        return {
          cls: 'bg-[#B45309] text-white',
          icon: 'none' as const,
          title: 'ซองนี้เก็บแล้ว เปลี่ยนซองถัดไป',
          sub: '',
        };
      case 'unclear':
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[#F59E0B] text-white',
          icon: 'none' as const,
          title: 'ยังอ่านไม่ชัด ขยับซองให้เต็มกรอบ',
          sub: autoMisses >= 3 ? 'ลองเปิดไฟฉาย หรือเลือกกดถ่ายเอง' : '',
        };
      case 'skipped_gate':
        if (gateReason === 'unchanged') {
          return {
            cls: 'bg-[#141416]/85 ring-1 ring-[#22C55E] text-white',
            icon: 'check' as const,
            title: 'ซองนี้เก็บแล้ว เปลี่ยนซองถัดไปได้เลย',
            sub: 'พัก OCR อัตโนมัติเพื่อประหยัดแบตจนกว่าจะเปลี่ยนซอง',
          };
        }
        return {
          cls: 'bg-[#141416]/90 ring-1 ring-[#F59E0B] text-white',
          icon: 'none' as const,
          title: gateHint || 'ถือซองนิ่งอีกนิด',
          sub: gateReason === 'glare' ? 'หลบแสงสะท้อนจากหน้าซอง' : '',
        };
      case 'error':
        return {
          cls: 'bg-[#991B1B] text-white',
          icon: 'error' as const,
          title: 'อ่านไม่สำเร็จ กำลังลองใหม่',
          sub: '',
        };
      case 'empty':
      case 'waiting':
      default:
        return {
          cls: 'bg-[#141416]/80 text-white',
          icon: 'none' as const,
          title: 'วางซองในกรอบได้เลย',
          sub: '',
        };
    }
  })();

  return (
    <div className="w-full max-w-full min-w-0 space-y-3">
      {/* Camera Viewfinder — taller portrait framing preserves sensor resolution for crisp Thai OCR */}
      <div className="relative w-full max-w-full overflow-hidden rounded-[26px] border border-[var(--color-oneui-rim)] bg-[#000000]">
        <div
          onClick={handleRefocusTap}
          className="relative flex h-[clamp(260px,52dvh,480px)] w-full items-center justify-center overflow-hidden lg:h-auto lg:aspect-[16/10] lg:max-h-[440px]"
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className={`absolute inset-0 h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
          />

          {!cameraActive && (
            <div className="relative z-10 flex flex-col items-center justify-center px-6 text-center text-white">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-white">
                <ScanText className="h-7 w-7" strokeWidth={2} />
              </div>
              <h3 className="text-[16px] font-bold">สแกนหน้าซองผู้รับ</h3>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-zinc-300">
                {!liveCameraSupported
                  ? 'แตะ "ถ่ายด้วยกล้องมือถือ" เพื่อถ่ายหน้าซอง หรือเลือกรูปจากเครื่อง'
                  : scanMode === 'auto'
                    ? 'กดเริ่มสแกนต่อเนื่อง แล้วเลื่อนซองผ่านกรอบทีละใบ'
                    : 'เปิดกล้องหลัง เล็งที่อยู่ในกรอบแล้วกดถ่าย'}
              </p>

              {(cameraError || isInsecureContext) && (
                <div className="mt-3 flex max-w-xs items-start gap-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-warning-border)] bg-[var(--color-warning-surface)] px-3.5 py-2.5 text-left text-xs font-medium leading-relaxed text-[var(--color-warning-ink)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>
                    {cameraError ||
                      'เปิดผ่าน HTTP จึงใช้กล้องสดไม่ได้ — ใช้ปุ่มถ่ายด้วยกล้องมือถือด้านล่าง หรือเปิดผ่าน HTTPS'}
                  </span>
                </div>
              )}
            </div>
          )}

          {cameraActive && (
            <>
              {/* Dual-Stroke Reticle ROI */}
              <div
                className="pointer-events-none absolute overflow-hidden rounded-[16px] transition-colors duration-200"
                style={{
                  left: `${ROI.x * 100}%`,
                  top: `${ROI.y * 100}%`,
                  width: `${ROI.w * 100}%`,
                  height: `${ROI.h * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(20, 20, 22, 0.55)',
                }}
              >
                <span
                  className="reticle-corner absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-[3px] border-t-[3px]"
                  style={{ borderColor: reticleStrokeColor }}
                />
                <span
                  className="reticle-corner absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-[3px] border-t-[3px]"
                  style={{ borderColor: reticleStrokeColor }}
                />
                <span
                  className="reticle-corner absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-[3px] border-l-[3px]"
                  style={{ borderColor: reticleStrokeColor }}
                />
                <span
                  className="reticle-corner absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-[3px] border-r-[3px]"
                  style={{ borderColor: reticleStrokeColor }}
                />
                {autoRunning && autoStatus === 'reading' && (
                  <div className="animate-scan-beam absolute inset-x-2 top-0 h-[2px] bg-[var(--color-brand-red)]" />
                )}
              </div>

              {/* Top-Left Status Pill HUD */}
              <div className="absolute left-3 top-3 z-20 flex max-w-[52%] items-center gap-1.5 rounded-full bg-[#141416]/80 px-3 py-1.5 text-xs font-semibold text-white">
                {isReadingNow ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin text-[var(--color-brand-red)]"
                    strokeWidth={2}
                  />
                ) : (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      autoRunning ? 'bg-[var(--color-brand-red)]' : 'bg-[#22C55E]'
                    }`}
                  />
                )}
                <span className="truncate">
                  {processingActive
                    ? ocrStatus || 'กำลังอ่าน...'
                    : autoRunning
                      ? `ต่อเนื่อง ${formatSec(autoSeconds)} วิ`
                      : 'พร้อมถ่าย'}
                </span>
              </div>

              {/* Top-Right HUD: Zoom + Flash (48x48px circle) + Count Pill */}
              <div
                className="absolute right-3 top-3 z-20 flex items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                {zoomSupported && (
                  <button
                    type="button"
                    onClick={cycleZoom}
                    aria-label="ปรับระยะซูมกล้อง"
                    className="flex h-12 min-w-[48px] select-none items-center justify-center rounded-full bg-[#141416]/80 px-3 font-mono text-xs font-bold tabular-nums text-white transition duration-200 active:scale-[0.97]"
                  >
                    {zoomLevel.toFixed(zoomLevel === 1 ? 0 : 2).replace(/0$/, '')}×
                  </button>
                )}

                {/* One UI 48x48px Circular Flash/Torch Button (design.md Section 3 & 7.5) */}
                <button
                  type="button"
                  onClick={handleToggleFlash}
                  aria-label={torchOn ? 'ปิดแฟลช' : 'เปิดแฟลช'}
                  aria-pressed={torchOn}
                  title={
                    torchUnavailable
                      ? 'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับแฟลชจากเว็บ'
                      : torchOn
                        ? 'ปิดแฟลช'
                        : 'เปิดแฟลช'
                  }
                  className={`flex h-12 w-12 select-none items-center justify-center rounded-full transition duration-200 active:scale-[0.97] ${
                    torchOn
                      ? 'bg-[#F59E0B] text-[#010101]'
                      : torchUnavailable
                        ? 'bg-[#141416]/60 text-[#8E8E93]'
                        : 'bg-[#141416]/80 text-white'
                  }`}
                >
                  {torchOn ? (
                    <Flashlight className="h-6 w-6" strokeWidth={2} />
                  ) : (
                    <FlashlightOff className="h-6 w-6" strokeWidth={2} />
                  )}
                </button>

                <div className="flex h-10 items-center rounded-full bg-[#141416]/80 px-3.5 font-mono text-xs font-bold tabular-nums text-white">
                  {totalCount} ชิ้น
                </div>
              </div>

              {/* Auto-Scan Status Pill (Bottom of Viewfinder) */}
              {autoStatusDisplay && !showCheckmark && (
                <div className="absolute inset-x-3 bottom-3 z-20 flex flex-col items-center">
                  <div
                    className={`flex w-full max-w-md flex-col items-center rounded-[22px] px-4 py-2.5 text-center ${autoStatusDisplay.cls}`}
                  >
                    <div className="flex items-center gap-2 text-sm font-bold">
                      {autoStatusDisplay.icon === 'spinner' && (
                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
                      )}
                      {autoStatusDisplay.icon === 'clock' && (
                        <Clock className="h-4 w-4 text-[#F59E0B]" strokeWidth={2} />
                      )}
                      {autoStatusDisplay.icon === 'pause' && (
                        <Pause className="h-4 w-4 text-[#F59E0B]" strokeWidth={2} />
                      )}
                      {autoStatusDisplay.icon === 'check' && (
                        <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
                      )}
                      {autoStatusDisplay.icon === 'error' && (
                        <AlertCircle className="h-4 w-4" strokeWidth={2} />
                      )}
                      <span>{autoStatusDisplay.title}</span>
                    </div>
                    {autoStatusDisplay.sub && (
                      <div className="mt-0.5 max-w-full truncate text-xs opacity-95">
                        {autoStatusDisplay.sub}
                      </div>
                    )}
                    {(autoStatus === 'preparing' || autoStatus === 'cooldown') &&
                      !autoPausedByUser &&
                      cooldownTotalMs > 0 && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className={`h-full rounded-full transition-[width] duration-100 ${
                              autoStatus === 'preparing' ? 'bg-[#F59E0B]' : 'bg-[#22C55E]'
                            }`}
                            style={{ width: `${countdownProgressPct}%` }}
                          />
                        </div>
                      )}
                    {(autoStatus === 'preparing' || autoStatus === 'cooldown') &&
                      !autoPausedByUser && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            scannerRef.current?.scanNow();
                          }}
                          className="mt-2 inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-2 text-xs font-bold text-[var(--color-ink-primary)] active:scale-[0.97]"
                        >
                          <ScanText className="h-4 w-4" strokeWidth={2} />
                          <span>
                            {autoStatus === 'preparing' ? 'เริ่มสแกนทันที' : 'พร้อมแล้ว อ่านเลย'}
                          </span>
                        </button>
                      )}
                    {autoStatus === 'duplicate' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          frameGateRef.current?.resetScene();
                          scannerRef.current?.addAnyway();
                        }}
                        className="mt-2 inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-2 text-xs font-bold text-[var(--color-ink-primary)] active:scale-[0.97]"
                      >
                        <Plus className="h-4 w-4" strokeWidth={2} />
                        <span>เพิ่มอีกชิ้น</span>
                      </button>
                    )}
                    {autoStatus === 'skipped_gate' && gateReason === 'unchanged' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          scannerRef.current?.scanNow();
                        }}
                        className="mt-2 inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-2 text-xs font-bold text-[var(--color-ink-primary)] active:scale-[0.97]"
                      >
                        <ScanText className="h-4 w-4" strokeWidth={2} />
                        <span>อ่านซองนี้เลย</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Processing Overlay */}
          {processingActive && !showCheckmark && (
            <div className="absolute inset-0 z-25 flex items-center justify-center bg-[#141416]/70">
              <div className="mx-4 flex w-full max-w-[260px] flex-col items-center rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-6 py-5 text-center shadow-2xl">
                <Loader2
                  className="h-8 w-8 animate-spin text-[var(--color-brand-red)]"
                  strokeWidth={2}
                />
                <div className="mt-3 text-[15px] font-bold text-[var(--color-ink-primary)]">
                  กำลังอ่านข้อมูลจากซอง
                </div>
                <div className="mt-1 text-xs text-[var(--color-ink-secondary)]">
                  {ocrStatus || 'กรุณารอสักครู่'}
                </div>
                {ocrProgress > 0 && (
                  <div className="mt-3 w-full space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-progress-track)]">
                      <div
                        className="h-full rounded-full bg-[var(--color-brand-red)] transition-[width] duration-150"
                        style={{ width: `${ocrProgress}%` }}
                      />
                    </div>
                    <div className="font-mono text-[11px] font-bold tabular-nums text-[var(--color-ink-secondary)]">
                      {ocrProgress}%
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Crisp 200ms Checkmark Overlay */}
          {showCheckmark && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#141416]/45">
              <div className="animate-check-pop mx-4 flex max-w-[90%] flex-col items-center rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-6 py-5 text-center shadow-2xl">
                <CheckCircle2
                  className="h-11 w-11 text-[var(--color-success-ink)]"
                  strokeWidth={2}
                />
                <div className="mt-2 text-[15px] font-bold text-[var(--color-ink-primary)]">
                  {autoRunning
                    ? `เก็บแล้ว ซองที่ ${autoAddedOrder} เปลี่ยนซองได้เลย`
                    : 'อ่านซองสำเร็จ'}
                </div>
                {lastScanned && (
                  <div className="mt-1 max-w-[240px] space-y-1 text-xs text-[var(--color-ink-secondary)]">
                    <div className="truncate font-bold text-[var(--color-ink-primary)]">
                      {lastScanned.receiver_name || 'ไม่พบชื่อผู้รับ'}
                    </div>
                    <div className="truncate">
                      {lastScanned.receiver_subdistrict
                        ? `${lastScanned.receiver_subdistrict} / ${lastScanned.receiver_district_state} ${lastScanned.receiver_postalcode}`
                        : 'รอเลือกตำบล'}
                    </div>
                    {lastScanned.isCod && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[var(--color-segment-active-bg)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--color-segment-active-ink)]">
                        <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
                        COD{' '}
                        {lastScanned.cod_amount
                          ? `${Number(lastScanned.cod_amount).toLocaleString()} บ.`
                          : ''}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {ocrProgress > 0 && (
          <div className="h-1 w-full bg-[#27272A]">
            <div
              className="h-full bg-[var(--color-brand-red)] transition-[width] duration-150"
              style={{ width: `${ocrProgress}%` }}
            />
          </div>
        )}
      </div>

      {/* 1-Tap One UI 9 Mode Segmented Pill (Full Width — single mode toggle) */}
      <div className="theme-surface grid grid-cols-2 gap-1 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] p-1 shadow-xs">
        <button
          type="button"
          onClick={() => onScanModeChange('manual')}
          className={`flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
            scanMode === 'manual'
              ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
              : 'text-[var(--color-ink-secondary)]'
          }`}
        >
          <Camera className="h-4 w-4 shrink-0" strokeWidth={2} />
          <span className="truncate">กดถ่ายเอง</span>
        </button>
        <button
          type="button"
          onClick={() => onScanModeChange('auto')}
          className={`flex min-h-[48px] select-none items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
            scanMode === 'auto'
              ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
              : 'text-[var(--color-ink-secondary)]'
          }`}
        >
          <Layers className="h-4 w-4 shrink-0" strokeWidth={2} />
          <span className="truncate">สแกนต่อเนื่อง</span>
        </button>
      </div>

      {/* Single Settings / Timing Summary Pill (One UI 9 Status Pill per design.md Section 7.5) */}
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        className="theme-surface flex min-h-[48px] w-full select-none items-center justify-between gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] py-1.5 pl-3.5 pr-1.5 text-left shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-surface-press)]"
      >
        {scanMode === 'auto' && liveCameraSupported ? (
          <>
            <span className="truncate text-xs font-medium text-[var(--color-ink-secondary)]">
              เตรียมตัว{' '}
              <span className="font-mono font-bold tabular-nums text-[var(--color-ink-primary)]">
                {formatSec(autoStartDelay)}
              </span>{' '}
              วิ · อ่านทุก{' '}
              <span className="font-mono font-bold tabular-nums text-[var(--color-ink-primary)]">
                {formatSec(autoSeconds)}
              </span>{' '}
              วิ · หน่วงชิ้นละ{' '}
              <span className="font-mono font-bold tabular-nums text-[var(--color-ink-primary)]">
                {formatSec(autoItemDelay)}
              </span>{' '}
              วิ
            </span>
            <span className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-[var(--color-brand-red-tint)] px-3 py-1 text-xs font-bold text-[var(--color-brand-red-on-tint)]">
              <Clock className="h-4 w-4 text-[var(--color-brand-red)]" strokeWidth={2} />
              <span>ปรับเวลา</span>
            </span>
          </>
        ) : (
          <>
            <span className="truncate text-xs font-medium text-[var(--color-ink-secondary)]">
              หลังสแกน:{' '}
              <span className="font-semibold text-[var(--color-ink-primary)]">
                {reviewMode === 'each' ? 'เปิดแก้ทันที' : 'แก้ไขภายหลัง'}
              </span>{' '}
              · เสียง{soundEnabled ? 'เปิด' : 'ปิด'}
            </span>
            <span className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-[var(--color-brand-red-tint)] px-3 py-1 text-xs font-bold text-[var(--color-brand-red-on-tint)]">
              <SlidersHorizontal
                className="h-4 w-4 text-[var(--color-brand-red)]"
                strokeWidth={2}
              />
              <span>ตั้งค่า</span>
            </span>
          </>
        )}
      </button>

      {/* Primary Pill Action Row (52px Shutter / Auto Pause+Stop / Native Camera Fallback + Photo Upload) */}
      <div className="flex items-stretch gap-2.5">
        {!liveCameraSupported ? (
          <label className="flex min-h-[52px] flex-1 cursor-pointer select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]">
            {processingActive ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                <span>กำลังอ่านซอง...</span>
              </>
            ) : (
              <>
                <Camera className="h-5 w-5" strokeWidth={2} />
                <span>ถ่ายด้วยกล้องมือถือ</span>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={processingActive}
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        ) : scanMode === 'auto' && autoRunning ? (
          <>
            <button
              type="button"
              onClick={handleToggleAutoPause}
              className={`flex min-h-[52px] flex-1 select-none items-center justify-center gap-2 rounded-full px-4 py-3 text-[15px] font-bold transition duration-200 active:scale-[0.97] ${
                autoPausedByUser
                  ? 'bg-[var(--color-brand-red-solid)] text-white active:bg-[var(--color-brand-red-pressed)]'
                  : 'border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] shadow-xs active:bg-[var(--color-oneui-surface-press)]'
              }`}
            >
              {autoPausedByUser ? (
                <>
                  <Play className="h-5 w-5 fill-current" strokeWidth={2} />
                  <span>สแกนต่อ</span>
                </>
              ) : (
                <>
                  <Pause className="h-5 w-5" strokeWidth={2} />
                  <span>พักชั่วคราว</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleAutoScan}
              className="flex min-h-[52px] shrink-0 select-none items-center justify-center gap-2 rounded-full bg-[var(--color-segment-active-bg)] px-5 py-3 text-[15px] font-bold text-[var(--color-segment-active-ink)] transition duration-200 active:scale-[0.97]"
            >
              <Square className="h-4 w-4 fill-current" strokeWidth={2} />
              <span>หยุด</span>
            </button>
          </>
        ) : scanMode === 'auto' ? (
          <button
            type="button"
            disabled={processingActive}
            onClick={handleToggleAutoScan}
            className="flex min-h-[52px] flex-1 select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
          >
            {processingActive ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                <span>กำลังเตรียมกล้อง...</span>
              </>
            ) : (
              <>
                <Layers className="h-5 w-5" strokeWidth={2} />
                <span>เริ่มสแกนต่อเนื่อง</span>
              </>
            )}
          </button>
        ) : !cameraActive ? (
          <button
            type="button"
            disabled={processingActive}
            onClick={handleOpenCamera}
            className="flex min-h-[52px] flex-1 select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
          >
            {processingActive ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                <span>กำลังเปิดกล้อง...</span>
              </>
            ) : (
              <>
                <Camera className="h-5 w-5" strokeWidth={2} />
                <span>เปิดกล้องหลัง</span>
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={processingActive || isModalOpen || isBarcodeOpen}
            onClick={handleCaptureAndRead}
            className="flex min-h-[52px] flex-1 select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-3 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
          >
            {processingActive ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                <span>กำลังอ่านซอง...</span>
              </>
            ) : (
              <>
                <Camera className="h-6 w-6" strokeWidth={2} />
                <span>ถ่ายและอ่านซอง</span>
              </>
            )}
          </button>
        )}

        <label className="theme-surface inline-flex min-h-[52px] shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] px-4 py-3 text-[13px] font-semibold text-[var(--color-ink-primary)] shadow-xs transition duration-200 active:scale-[0.97] active:bg-[var(--color-oneui-surface-press)]">
          <ImagePlus className="h-5 w-5 text-[var(--color-ink-secondary)]" strokeWidth={2} />
          <span>{uploadingPhotos ? 'กำลังอ่าน' : 'เลือกรูป'}</span>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={processingActive}
            onChange={handlePhotoUpload}
            className="hidden"
          />
        </label>
      </div>

      {/* Actionable OCR / Camera Feedback Callout (design.md Section 2.3) */}
      {(ocrStatus ||
        (scanHint &&
          scanHint !== 'เปิดกล้องหลัง เล็งที่อยู่ในกรอบแล้วกดถ่าย' &&
          scanHint !== 'เล็งที่อยู่ให้อยู่ในกรอบแล้วกดถ่าย' &&
          scanHint !== 'กดเริ่มสแกนต่อเนื่องแล้ววางซองในกรอบ' &&
          !(totalCount > 0 && scanHint.startsWith('อ่านสำเร็จ')))) && (
        <div
          className={
            ocrStatus || scanHint.startsWith('อ่านสำเร็จ') || scanHint.startsWith('หยุดสแกน')
              ? 'px-2 text-xs text-[var(--color-ink-secondary)]'
              : 'flex items-start gap-2 rounded-l-[4px] rounded-r-[18px] border-l-4 border-l-[var(--color-warning-border)] bg-[var(--color-warning-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-warning-ink)]'
          }
        >
          {!(
            ocrStatus ||
            scanHint.startsWith('อ่านสำเร็จ') ||
            scanHint.startsWith('หยุดสแกน')
          ) && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />}
          <span>{ocrStatus || scanHint}</span>
        </div>
      )}

      {/* One UI 9 Camera Settings Bottom Sheet */}
      {settingsOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)] sm:items-center sm:p-4"
            onClick={() => setSettingsOpen(false)}
          >
            <div
              className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[26px] border-t border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] shadow-2xl sm:rounded-[26px] sm:border"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
                <div className="h-1 w-10 rounded-full bg-[var(--color-oneui-handle)]" />
              </div>

              <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
                <h3 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
                  ตั้งค่าการสแกน
                </h3>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="ปิด"
                  className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-secondary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                >
                  <X className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>

              <div className="scroll-touch flex-1 space-y-4 px-5 pt-1 pb-safe">
                {/* ปรับเวลาเตรียมตัว + รอบการอ่านต่อเนื่อง & เวลาหน่วงหลังเก็บแต่ละชิ้น (Samsung One UI 9 Tactile Controls per design.md) */}
                {scanMode === 'auto' && (
                  <div className="space-y-3">
                    {/* 0. เวลาเตรียมตัวก่อนเริ่ม */}
                    <div className="space-y-2 rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-bold text-[var(--color-ink-primary)]">
                            เวลาเตรียมตัวก่อนเริ่ม
                          </div>
                          <div className="text-[11px] text-[var(--color-ink-secondary)]">
                            นับถอยหลังหลังกดเริ่มสแกนต่อเนื่องก่อนอ่านซองแรก
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--color-brand-red-tint)] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[var(--color-brand-red-on-tint)]">
                          {autoStartDelay === 0 ? 'เริ่มทันที' : `${formatSec(autoStartDelay)} วิ`}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {PREP_DELAY_PRESETS.map((sec) => {
                          const active = autoStartDelay === sec;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => setAutoStartDelay(sec)}
                              className={`min-h-[48px] select-none rounded-full font-mono text-xs font-bold tabular-nums transition duration-200 active:scale-[0.97] ${
                                active
                                  ? 'bg-[var(--color-brand-red-tint)] text-[var(--color-brand-red-on-tint)] ring-[1.5px] ring-[var(--color-brand-red)]'
                                  : 'bg-[var(--color-oneui-surface)] text-[var(--color-ink-secondary)]'
                              }`}
                            >
                              {sec === 0 ? '0 วิ' : `${sec} วิ`}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 1. รอบการอ่านต่อเนื่อง */}
                    <div className="space-y-2.5 rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-bold text-[var(--color-ink-primary)]">
                            รอบการอ่านต่อเนื่อง
                          </div>
                          <div className="text-[11px] text-[var(--color-ink-secondary)]">
                            ความถี่ในการอ่านแต่ละรอบขณะรอซองใหม่
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--color-brand-red-tint)] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[var(--color-brand-red-on-tint)]">
                          {formatSec(autoSeconds)} วิ
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={autoSeconds <= 0.5}
                          onClick={() =>
                            onAutoSecondsChange(clampHalfSec(autoSeconds - 0.5, 0.5, 10))
                          }
                          aria-label="ลดรอบการอ่านต่อเนื่อง"
                          className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.95] disabled:opacity-40"
                        >
                          <Minus className="h-5 w-5" strokeWidth={2} />
                        </button>

                        <div className="relative flex h-12 flex-1 items-center">
                          <div className="pointer-events-none h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-progress-track)]">
                            <div
                              className="h-full rounded-full bg-[var(--color-brand-red)]"
                              style={{ width: `${((autoSeconds - 0.5) / 9.5) * 100}%` }}
                            />
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={10}
                            step={0.5}
                            value={autoSeconds}
                            onChange={(e) =>
                              onAutoSecondsChange(
                                clampHalfSec(Number.parseFloat(e.target.value), 0.5, 10),
                              )
                            }
                            aria-label="ปรับรอบการอ่านต่อเนื่อง"
                            aria-valuetext={`${formatSec(autoSeconds)} วินาที`}
                            className="oneui-slider absolute inset-0 h-full w-full"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={autoSeconds >= 10}
                          onClick={() =>
                            onAutoSecondsChange(clampHalfSec(autoSeconds + 0.5, 0.5, 10))
                          }
                          aria-label="เพิ่มรอบการอ่านต่อเนื่อง"
                          className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.95] disabled:opacity-40"
                        >
                          <Plus className="h-5 w-5" strokeWidth={2} />
                        </button>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {INTERVAL_PRESETS.map((sec) => {
                          const active = Math.abs(autoSeconds - sec) < 0.05;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => onAutoSecondsChange(sec)}
                              className={`min-h-[48px] select-none rounded-full font-mono text-xs font-bold tabular-nums transition duration-200 active:scale-[0.97] ${
                                active
                                  ? 'bg-[var(--color-brand-red-tint)] text-[var(--color-brand-red-on-tint)] ring-[1.5px] ring-[var(--color-brand-red)]'
                                  : 'bg-[var(--color-oneui-surface)] text-[var(--color-ink-secondary)]'
                              }`}
                            >
                              {formatSec(sec)} วิ
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. เวลาหน่วงหลังเก็บแต่ละชิ้น */}
                    <div className="space-y-2.5 rounded-[20px] bg-[var(--color-oneui-surface-alt)] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-bold text-[var(--color-ink-primary)]">
                            เวลาหน่วงแต่ละชิ้น
                          </div>
                          <div className="text-[11px] text-[var(--color-ink-secondary)]">
                            พักเปลี่ยนซองหลังเก็บสำเร็จก่อนเริ่มอ่านชิ้นถัดไป
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--color-brand-red-tint)] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[var(--color-brand-red-on-tint)]">
                          {autoItemDelay === 0 ? 'ไม่หน่วง' : `${formatSec(autoItemDelay)} วิ`}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={autoItemDelay <= 0}
                          onClick={() =>
                            onAutoItemDelayChange(clampHalfSec(autoItemDelay - 0.5, 0, 10))
                          }
                          aria-label="ลดเวลาหน่วงแต่ละชิ้น"
                          className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.95] disabled:opacity-40"
                        >
                          <Minus className="h-5 w-5" strokeWidth={2} />
                        </button>

                        <div className="relative flex h-12 flex-1 items-center">
                          <div className="pointer-events-none h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-progress-track)]">
                            <div
                              className="h-full rounded-full bg-[var(--color-brand-red)]"
                              style={{ width: `${(autoItemDelay / 10) * 100}%` }}
                            />
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={0.5}
                            value={autoItemDelay}
                            onChange={(e) =>
                              onAutoItemDelayChange(
                                clampHalfSec(Number.parseFloat(e.target.value), 0, 10),
                              )
                            }
                            aria-label="ปรับเวลาหน่วงหลังเก็บแต่ละชิ้น"
                            aria-valuetext={`${formatSec(autoItemDelay)} วินาที`}
                            className="oneui-slider absolute inset-0 h-full w-full"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={autoItemDelay >= 10}
                          onClick={() =>
                            onAutoItemDelayChange(clampHalfSec(autoItemDelay + 0.5, 0, 10))
                          }
                          aria-label="เพิ่มเวลาหน่วงแต่ละชิ้น"
                          className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)] transition duration-200 active:scale-[0.95] disabled:opacity-40"
                        >
                          <Plus className="h-5 w-5" strokeWidth={2} />
                        </button>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {ITEM_DELAY_PRESETS.map((sec) => {
                          const active = Math.abs(autoItemDelay - sec) < 0.05;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => onAutoItemDelayChange(sec)}
                              className={`min-h-[48px] select-none rounded-full font-mono text-xs font-bold tabular-nums transition duration-200 active:scale-[0.97] ${
                                active
                                  ? 'bg-[var(--color-brand-red-tint)] text-[var(--color-brand-red-on-tint)] ring-[1.5px] ring-[var(--color-brand-red)]'
                                  : 'bg-[var(--color-oneui-surface)] text-[var(--color-ink-secondary)]'
                              }`}
                            >
                              {sec === 0 ? '0 วิ' : `${formatSec(sec)} วิ`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* การตรวจข้อมูล */}
                <div className="space-y-1.5">
                  <div className="text-[13px] font-medium text-[var(--color-ink-secondary)]">
                    หลังสแกนซอง
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-full bg-[var(--color-oneui-surface-alt)] p-1">
                    <button
                      type="button"
                      onClick={() => onReviewModeChange('batch')}
                      className={`min-h-[48px] select-none rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                        reviewMode === 'batch'
                          ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                          : 'text-[var(--color-ink-secondary)]'
                      }`}
                    >
                      แก้ไขภายหลัง
                    </button>
                    <button
                      type="button"
                      onClick={() => onReviewModeChange('each')}
                      className={`min-h-[48px] select-none rounded-full px-3 py-2 text-[13px] font-bold transition duration-200 active:scale-[0.97] ${
                        reviewMode === 'each'
                          ? 'bg-[var(--color-segment-active-bg)] text-[var(--color-segment-active-ink)]'
                          : 'text-[var(--color-ink-secondary)]'
                      }`}
                    >
                      เปิดแก้ทันที
                    </button>
                  </div>
                </div>

                {/* Utility Row (flash is already on viewfinder HUD; X closes sheet) */}
                <div className={`grid gap-2.5 pt-1 ${cameraActive ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((v) => !v)}
                    className="flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                  >
                    {soundEnabled ? (
                      <>
                        <Volume2
                          className="h-5 w-5 text-[var(--color-ink-primary)]"
                          strokeWidth={2}
                        />
                        <span>เสียง: เปิด</span>
                      </>
                    ) : (
                      <>
                        <VolumeX
                          className="h-5 w-5 text-[var(--color-ink-muted)]"
                          strokeWidth={2}
                        />
                        <span>เสียง: ปิด</span>
                      </>
                    )}
                  </button>

                  {cameraActive && (
                    <button
                      type="button"
                      onClick={() => {
                        handleStopCamera();
                        setSettingsOpen(false);
                      }}
                      className="flex min-h-[48px] select-none items-center justify-center gap-2 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-[13px] font-semibold text-[var(--color-destructive-ink)] active:scale-[0.97] active:bg-[var(--color-error-bg)]"
                    >
                      <CameraOff className="h-5 w-5" strokeWidth={2} />
                      <span>ปิดกล้อง</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
