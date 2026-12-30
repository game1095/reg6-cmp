import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  RefreshCw,
  ScanBarcode,
  X,
} from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useRearCamera } from '../hooks/useRearCamera';
import { captureCanvas, releaseCanvas, type CropRoi } from '../lib/ocr/imagePreprocess';
import { playScanSuccessFeedback } from '../lib/ocrEngine';
import { extractTrackingNumber } from '../lib/thaiParser';

interface BarcodeScannerModalProps {
  onDetected: (trackingNumber: string) => void;
  onClose: () => void;
}

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  ) => Promise<Array<{ rawValue: string }>>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: NativeBarcodeDetectorCtor;
  }
}

const WANTED_NATIVE_FORMATS = [
  'code_128',
  'code_39',
  'code_93',
  'ean_13',
  'ean_8',
  'itf',
  'codabar',
  'upc_a',
  'qr_code',
  'data_matrix',
];

const BARCODE_ROI: CropRoi = { x: 0.04, y: 0.16, w: 0.92, h: 0.68 };

function normalizeScannedCode(raw: string): string {
  const tracking = extractTrackingNumber(raw);
  if (tracking) return tracking;
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 30);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function createNativeDetectorIfSupported(): Promise<NativeBarcodeDetector | null> {
  if (typeof window === 'undefined' || typeof window.BarcodeDetector !== 'function') {
    return null;
  }
  try {
    const Ctor = window.BarcodeDetector;
    if (typeof Ctor.getSupportedFormats === 'function') {
      const supported = await Ctor.getSupportedFormats();
      const usable = WANTED_NATIVE_FORMATS.filter((f) => supported.includes(f));
      if (usable.length === 0) return null;
      return new Ctor({ formats: usable });
    }
    return new Ctor({ formats: WANTED_NATIVE_FORMATS });
  } catch {
    return null;
  }
}

async function createZxingReader() {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.ITF,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.CODABAR,
    BarcodeFormat.UPC_A,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.PDF_417,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

function drawResizedCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  roi?: CropRoi,
  maxSide = 1280,
): HTMLCanvasElement {
  const raw = captureCanvas(source, roi);
  const longest = Math.max(raw.width, raw.height);
  if (longest <= maxSide) return raw;
  const scale = maxSide / longest;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(raw.width * scale));
  out.height = Math.max(1, Math.round(raw.height * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(raw, 0, 0, out.width, out.height);
  }
  releaseCanvas(raw);
  return out;
}

function rotateCanvas90(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.height;
  out.height = src.width;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
  }
  return out;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  onDetected,
  onClose,
}) => {
  const {
    videoRef,
    cameraActive,
    cameraError,
    torchOn,
    torchUnavailable,
    toggleTorch,
    triggerRefocus,
    startCamera,
    stopCamera,
  } = useRearCamera();

  const detectedRef = useRef(false);
  const [starting, setStarting] = useState(true);
  const [localError, setLocalError] = useState('');
  const [torchHint, setTorchHint] = useState('');
  const [focusPulse, setFocusPulse] = useState(false);
  const [matchedCode, setMatchedCode] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);

  useAndroidBackGuard(true, handleClose);
  useBodyScrollLock(true);

  const handleToggleFlash = useCallback(async () => {
    const res = await toggleTorch();
    if (!res.ok && res.reason) {
      setTorchHint(res.reason);
    } else {
      setTorchHint('');
    }
  }, [toggleTorch]);

  const handleRefocusTap = useCallback(async () => {
    if (!cameraActive || matchedCode) return;
    setFocusPulse(true);
    await triggerRefocus();
    window.setTimeout(() => setFocusPulse(false), 380);
  }, [cameraActive, matchedCode, triggerRefocus]);

  const handleSuccess = useCallback(
    (rawValue: string) => {
      if (detectedRef.current) return;
      const code = normalizeScannedCode(rawValue);
      if (!code || code.length < 6) return;

      detectedRef.current = true;
      setMatchedCode(code);
      playScanSuccessFeedback();
      window.setTimeout(() => {
        stopCamera();
        onDetected(code);
      }, 500);
    },
    [onDetected, stopCamera],
  );

  // Open primary rear camera cleanly after CameraScanner finishes releasing Android Camera2 hardware
  useEffect(() => {
    let active = true;

    async function bootCamera() {
      setStarting(true);
      setLocalError('');
      // Wait briefly for Android Camera2 release from parent CameraScanner
      await sleep(320);
      if (!active) return;

      let ok = await startCamera();
      if (!ok && active) {
        await sleep(320);
        if (!active) return;
        ok = await startCamera();
      }
      if (active) {
        setStarting(false);
      }
    }

    void bootCamera();
    return () => {
      active = false;
      stopCamera();
    };
  }, [startCamera, stopCamera, retryCount]);

  // Unified Dual-Engine Canvas Barcode Loop (reads live videoRef so lens-switch for torch NEVER breaks scanning!)
  useEffect(() => {
    if (!cameraActive || matchedCode) return;

    let active = true;
    let timerId: number | null = null;
    let tickCount = 0;

    async function runLoop() {
      const [nativeDetector, zxingReader] = await Promise.all([
        createNativeDetectorIfSupported(),
        createZxingReader().catch(() => null),
      ]);
      if (!active) return;

      const step = async () => {
        if (!active || detectedRef.current) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          tickCount++;
          // Alternate focused reticle ROI (fast, high detail for 1D Code 128) with full-frame every 3rd tick
          const useRoi = tickCount % 3 !== 0;
          const frameCanvas = drawResizedCanvas(video, useRoi ? BARCODE_ROI : undefined, 1280);
          try {
            // Engine 1: Native BarcodeDetector (ultra-fast when supported on Android Chrome)
            if (nativeDetector) {
              try {
                const found = await nativeDetector.detect(frameCanvas);
                if (found && found.length > 0 && found[0].rawValue) {
                  handleSuccess(found[0].rawValue);
                  return;
                }
              } catch {
                // fall through to ZXing
              }
            }

            // Engine 2: ZXing BrowserMultiFormatReader on cropped ROI canvas (catches thermal 1D Code 128 reliably)
            if (zxingReader && !detectedRef.current) {
              try {
                const res = zxingReader.decodeFromCanvas(frameCanvas);
                const text = res?.getText();
                if (text) {
                  handleSuccess(text);
                  return;
                }
              } catch {
                // NotFoundException is normal when no barcode in frame
              }
            }
          } finally {
            releaseCanvas(frameCanvas);
          }
        }
        if (active && !detectedRef.current) {
          timerId = window.setTimeout(step, 170);
        }
      };

      void step();
    }

    void runLoop();

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [cameraActive, matchedCode, handleSuccess, videoRef]);

  const handlePhotoDecode = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLocalError('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });

      const [nativeDetector, zxingReader] = await Promise.all([
        createNativeDetectorIfSupported(),
        createZxingReader().catch(() => null),
      ]);

      const attempts: Array<() => HTMLCanvasElement> = [
        () => drawResizedCanvas(img, undefined, 1600),
        () => drawResizedCanvas(img, BARCODE_ROI, 1400),
        () => {
          const base = drawResizedCanvas(img, undefined, 1400);
          const rot = rotateCanvas90(base);
          releaseCanvas(base);
          return rot;
        },
      ];

      for (const makeCanvas of attempts) {
        const c = makeCanvas();
        try {
          if (nativeDetector) {
            try {
              const found = await nativeDetector.detect(c);
              if (found && found.length > 0 && found[0].rawValue) {
                handleSuccess(found[0].rawValue);
                return;
              }
            } catch {
              // continue to ZXing
            }
          }
          if (zxingReader) {
            try {
              const res = zxingReader.decodeFromCanvas(c);
              if (res?.getText()) {
                handleSuccess(res.getText());
                return;
              }
            } catch {
              // try next crop/rotation
            }
          }
        } finally {
          releaseCanvas(c);
        }
      }

      setLocalError('ไม่พบบาร์โค้ดหรือ QR Code ในรูปนี้ ลองถ่ายใกล้ขึ้นให้เส้นคมชัด');
    } catch {
      setLocalError('ไม่พบบาร์โค้ดหรือ QR Code ในรูปนี้');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const displayError = localError || cameraError;
  const reticleBorder = focusPulse ? 'border-[#F59E0B]' : 'border-white';

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--color-scrim)] sm:items-center sm:p-4">
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[26px] border-t border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] shadow-2xl sm:rounded-[26px] sm:border">
        <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[var(--color-oneui-handle)]" />
        </div>

        <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-[var(--color-ink-primary)]" strokeWidth={2} />
            <h3 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
              สแกนบาร์โค้ด / QR
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="ปิด"
            className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-secondary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <div className="scroll-touch flex-1 px-4 pb-3">
          <div
            onClick={handleRefocusTap}
            className="relative aspect-[4/3] max-h-[46dvh] w-full overflow-hidden rounded-[22px] border border-[var(--color-oneui-rim)] bg-[#000000]"
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className={`absolute inset-0 h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
            />

            {starting && !displayError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-zinc-300">
                <Loader2
                  className="h-6 w-6 animate-spin text-[var(--color-brand-red)]"
                  strokeWidth={2}
                />
                <span>กำลังเปิดกล้อง...</span>
              </div>
            )}

            {cameraActive && !matchedCode && (
              <>
                <div
                  className="pointer-events-none absolute inset-x-[6%] inset-y-[20%] overflow-hidden rounded-[16px]"
                  style={{ boxShadow: '0 0 0 9999px rgba(20, 20, 22, 0.55)' }}
                >
                  <span
                    className={`reticle-corner absolute left-0 top-0 h-5 w-5 rounded-tl-xl border-l-[3px] border-t-[3px] ${reticleBorder}`}
                  />
                  <span
                    className={`reticle-corner absolute right-0 top-0 h-5 w-5 rounded-tr-xl border-r-[3px] border-t-[3px] ${reticleBorder}`}
                  />
                  <span
                    className={`reticle-corner absolute bottom-0 left-0 h-5 w-5 rounded-bl-xl border-b-[3px] border-l-[3px] ${reticleBorder}`}
                  />
                  <span
                    className={`reticle-corner absolute bottom-0 right-0 h-5 w-5 rounded-br-xl border-b-[3px] border-r-[3px] ${reticleBorder}`}
                  />
                  <div className="animate-scan-beam absolute inset-x-2 top-0 h-[2px] bg-[var(--color-brand-red)]" />
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleToggleFlash();
                  }}
                  aria-label={torchOn ? 'ปิดแฟลช' : 'เปิดแฟลช'}
                  aria-pressed={torchOn}
                  className={`absolute right-3 top-3 z-20 flex h-12 w-12 select-none items-center justify-center rounded-full transition duration-200 active:scale-[0.97] ${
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
              </>
            )}

            {displayError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#141416]/85 p-5 text-center text-xs text-white"
              >
                <div className="max-w-xs leading-relaxed">{displayError}</div>
                <button
                  type="button"
                  onClick={() => {
                    setLocalError('');
                    setRetryCount((c) => c + 1);
                  }}
                  className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-2.5 text-xs font-semibold text-white active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]"
                >
                  <RefreshCw className="h-4 w-4" strokeWidth={2} />
                  ลองเปิดกล้องอีกครั้ง
                </button>
              </div>
            )}

            {matchedCode && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#141416]/50">
                <div className="animate-check-pop flex flex-col items-center rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-6 py-5 text-center shadow-2xl">
                  <CheckCircle2
                    className="h-11 w-11 text-[var(--color-success-ink)]"
                    strokeWidth={2}
                  />
                  <div className="mt-2 text-sm font-bold text-[var(--color-ink-primary)]">
                    สแกนสำเร็จ
                  </div>
                  <div className="mt-1 select-text font-mono text-xs font-bold tabular-nums text-[var(--color-ink-primary)]">
                    {matchedCode}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--color-divider)] bg-[var(--color-oneui-surface-elevated)] px-5 pt-2.5 pb-safe">
          <span className="text-xs text-[var(--color-ink-muted)]">
            {torchHint || 'ส่องบาร์โค้ด/QR ในกรอบ หรือแตะจอเพื่อโฟกัส'}
          </span>
          <label className="inline-flex min-h-[48px] cursor-pointer select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]">
            <ImagePlus className="h-4 w-4 text-[var(--color-ink-secondary)]" strokeWidth={2} />
            <span>เลือกรูปบาร์โค้ด</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoDecode}
              className="hidden"
            />
          </label>
        </div>
      </div>
    </div>,
    document.body,
  );
};
