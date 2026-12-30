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

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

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

async function acquireRearCameraStream(): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    },
    { audio: false, video: { facingMode: 'environment' } },
    { audio: false, video: true },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await navigator.mediaDevices.getUserMedia(attempts[i]);
    } catch (err) {
      lastErr = err;
      await sleep(280);
    }
  }
  throw lastErr;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectedRef = useRef(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchUnavailable, setTorchUnavailable] = useState(false);
  const [torchHint, setTorchHint] = useState('');
  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [matchedCode, setMatchedCode] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const stopAll = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchUnavailable(false);
    setTorchHint('');
    setCameraReady(false);
  }, []);

  const handleClose = useCallback(() => {
    stopAll();
    onClose();
  }, [onClose, stopAll]);

  useAndroidBackGuard(true, handleClose);
  useBodyScrollLock(true);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    const caps = track.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
    const hasCap = Boolean(caps?.torch);

    const tryApply = async (constraints: MediaTrackConstraints) => {
      try {
        await track.applyConstraints(constraints);
        const settings = track.getSettings?.() as (MediaTrackSettings & { torch?: boolean }) | undefined;
        return settings?.torch === next || (hasCap && settings?.torch === undefined);
      } catch {
        return false;
      }
    };

    const ok =
      (await tryApply({ advanced: [{ torch: next } as MediaTrackConstraintSet] })) ||
      (await tryApply({ torch: next } as MediaTrackConstraints));

    if (ok) {
      setTorchOn(next);
      setTorchUnavailable(false);
      setTorchHint('');
    } else {
      setTorchOn(false);
      setTorchUnavailable(true);
      setTorchHint('เลนส์กล้องหรือเบราว์เซอร์นี้ไม่รองรับเปิดไฟฉายจากเว็บ');
    }
  }, [torchOn]);

  const handleSuccess = useCallback(
    (rawValue: string) => {
      if (detectedRef.current) return;
      const code = normalizeScannedCode(rawValue);
      if (!code || code.length < 6) return;

      detectedRef.current = true;
      setMatchedCode(code);
      playScanSuccessFeedback();
      setTimeout(() => {
        stopAll();
        onDetected(code);
      }, 550);
    },
    [onDetected, stopAll],
  );

  useEffect(() => {
    let active = true;
    let scanTimer: number | null = null;
    let zxingStop: (() => void) | null = null;

    async function startScanner() {
      setStarting(true);
      setErrorMsg('');

      await sleep(220);
      if (!active) return;

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (active) {
          setErrorMsg(
            typeof window !== 'undefined' && !window.isSecureContext
              ? 'กล้องสดต้องเปิดผ่าน HTTPS — ใช้ปุ่มเลือกรูปบาร์โค้ดด้านล่างถ่ายได้เลย'
              : 'อุปกรณ์ไม่รองรับกล้องสด ใช้ปุ่มเลือกรูปด้านล่างแทนได้',
          );
          setStarting(false);
        }
        return;
      }

      try {
        const stream = await acquireRearCameraStream();
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraReady(true);
        setStarting(false);

        if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
          try {
            const detector = new window.BarcodeDetector({
              formats: ['code_128', 'code_39', 'code_93', 'ean_13', 'itf', 'qr_code'],
            });

            const loop = async () => {
              if (!active || detectedRef.current) return;
              const video = videoRef.current;
              if (video && video.readyState >= 2) {
                try {
                  const found = await detector.detect(video);
                  if (found && found.length > 0 && found[0].rawValue) {
                    handleSuccess(found[0].rawValue);
                    return;
                  }
                } catch {
                  // ignore frame decode error
                }
              }
              scanTimer = window.setTimeout(loop, 180);
            };
            loop();
            return;
          } catch {
            // Fall through to ZXing
          }
        }

        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        if (!active || !videoRef.current) return;

        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.ITF,
          BarcodeFormat.EAN_13,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 200,
        });

        const controls = await reader.decodeFromStream(stream, videoRef.current, (result) => {
          if (!active || detectedRef.current) return;
          if (result) {
            const text = result.getText();
            if (text) handleSuccess(text);
          }
        });

        if (!active) {
          controls.stop();
          return;
        }
        zxingStop = () => controls.stop();
      } catch (err) {
        if (active) {
          const errName = err instanceof Error ? err.name : '';
          setErrorMsg(
            errName === 'NotAllowedError'
              ? 'ไม่ได้รับอนุญาตใช้กล้อง กรุณาอนุญาตหรือเลือกรูปด้านล่าง'
              : 'เปิดกล้องไม่สำเร็จ กดลองใหม่หรือเลือกรูปบาร์โค้ดแทน',
          );
          setStarting(false);
        }
      }
    }

    startScanner();

    return () => {
      active = false;
      if (scanTimer !== null) window.clearTimeout(scanTimer);
      if (zxingStop) {
        try {
          zxingStop();
        } catch {
          // ignore
        }
      }
      stopAll();
    };
  }, [handleSuccess, stopAll, retryCount]);

  const handlePhotoDecode = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });

      if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
        try {
          const detector = new window.BarcodeDetector({
            formats: ['code_128', 'code_39', 'code_93', 'ean_13', 'itf', 'qr_code'],
          });
          const found = await detector.detect(img);
          if (found && found.length > 0 && found[0].rawValue) {
            handleSuccess(found[0].rawValue);
            return;
          }
        } catch {
          // fallback to ZXing
        }
      }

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
        BarcodeFormat.QR_CODE,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new BrowserMultiFormatReader(hints);
      const res = await reader.decodeFromImageElement(img);
      if (res?.getText()) {
        handleSuccess(res.getText());
        return;
      }
      setErrorMsg('ไม่พบบาร์โค้ดหรือ QR Code ในรูปนี้');
    } catch {
      setErrorMsg('ไม่พบบาร์โค้ดหรือ QR Code ในรูปนี้');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#010101]/55 sm:items-center sm:p-4">
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[26px]">
        <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[#D1D1D6]" />
        </div>

        <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-[#010101]" strokeWidth={2} />
            <h3 className="text-[16px] font-bold text-[#010101]">สแกนบาร์โค้ด / QR</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="ปิด"
            className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-[#F1F3F6] text-[#636366] active:scale-[0.97]"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <div className="scroll-touch flex-1 px-4 pb-3">
          <div className="relative aspect-[4/3] max-h-[46dvh] w-full overflow-hidden rounded-[22px] bg-[#141416]">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`absolute inset-0 h-full w-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
            />

            {starting && !errorMsg && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-zinc-300">
                <Loader2 className="h-6 w-6 animate-spin text-[#D31924]" strokeWidth={2} />
                <span>กำลังเปิดกล้อง...</span>
              </div>
            )}

            {cameraReady && !matchedCode && (
              <>
                <div
                  className="pointer-events-none absolute inset-x-[8%] inset-y-[22%] overflow-hidden rounded-[16px]"
                  style={{ boxShadow: '0 0 0 9999px rgba(20, 20, 22, 0.55)' }}
                >
                  <span className="reticle-corner absolute left-0 top-0 h-5 w-5 rounded-tl-xl border-l-[3px] border-t-[3px] border-white" />
                  <span className="reticle-corner absolute right-0 top-0 h-5 w-5 rounded-tr-xl border-r-[3px] border-t-[3px] border-white" />
                  <span className="reticle-corner absolute bottom-0 left-0 h-5 w-5 rounded-bl-xl border-b-[3px] border-l-[3px] border-white" />
                  <span className="reticle-corner absolute bottom-0 right-0 h-5 w-5 rounded-br-xl border-b-[3px] border-r-[3px] border-white" />
                  <div className="animate-scan-beam absolute inset-x-2 top-0 h-[2px] bg-[#D31924]" />
                </div>

                <button
                  type="button"
                  onClick={toggleTorch}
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

            {errorMsg && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center text-xs text-white">
                <div>{errorMsg}</div>
                <button
                  type="button"
                  onClick={() => setRetryCount((c) => c + 1)}
                  className="inline-flex min-h-[48px] select-none items-center gap-1.5 rounded-full bg-[#D31924] px-5 py-2.5 text-xs font-semibold text-white active:scale-[0.97] active:bg-[#A9121B]"
                >
                  <RefreshCw className="h-4 w-4" strokeWidth={2} />
                  ลองเปิดกล้องอีกครั้ง
                </button>
              </div>
            )}

            {matchedCode && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#141416]/50">
                <div className="animate-check-pop flex flex-col items-center rounded-[26px] bg-white px-6 py-5 text-center shadow-2xl">
                  <CheckCircle2 className="h-11 w-11 text-[#15803D]" strokeWidth={2} />
                  <div className="mt-2 text-sm font-bold text-[#010101]">สแกนสำเร็จ</div>
                  <div className="mt-1 select-text font-mono text-xs font-bold tabular-nums text-[#010101]">
                    {matchedCode}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E6E6EA] bg-white px-5 pt-2.5 pb-safe">
          <span className="text-xs text-[#8E8E93]">
            {torchHint || 'ส่องไปที่บาร์โค้ดหรือ QR บนซอง'}
          </span>
          <label className="inline-flex min-h-[48px] cursor-pointer select-none items-center gap-1.5 rounded-full bg-[#F1F3F6] px-4 py-2 text-xs font-semibold text-[#010101] active:scale-[0.97]">
            <ImagePlus className="h-4 w-4 text-[#636366]" strokeWidth={2} />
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
