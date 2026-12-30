import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  X,
} from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useRearCamera } from '../hooks/useRearCamera';
import {
  isOcrReady,
  playScanSuccessFeedback,
  scanSenderFromSource,
  warmUpOcr,
  type CropRoi,
} from '../lib/ocrEngine';
import type { ParsedSenderFields } from '../lib/thaiParser';

interface SenderScannerModalProps {
  onScanned: (sender: ParsedSenderFields) => void;
  onClose: () => void;
}

const SENDER_ROI: CropRoi = { x: 0.06, y: 0.12, w: 0.88, h: 0.76 };

const waitForBrowserPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 35));
  });

export const SenderScannerModal: React.FC<SenderScannerModalProps> = ({
  onScanned,
  onClose,
}) => {
  const {
    videoRef,
    cameraActive,
    cameraError,
    torchOn,
    torchUnavailable,
    toggleTorch,
    takeStillPhoto,
    triggerRefocus,
    startCamera,
    stopCamera,
  } = useRearCamera();

  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('กำลังเปิดกล้องหลัง...');
  const [progressPct, setProgressPct] = useState(0);
  const [successFlash, setSuccessFlash] = useState(false);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  useAndroidBackGuard(true, handleClose);
  useBodyScrollLock(true);

  useEffect(() => {
    let active = true;
    async function init() {
      const opened = await startCamera();
      if (!active || !opened) return;

      if (!isOcrReady()) {
        setStatusText('กำลังโหลดตัวอ่าน OCR ภาษาไทย...');
        try {
          await warmUpOcr((st, p) => {
            if (active) {
              setStatusText(st);
              setProgressPct(Math.round(p * 100));
            }
          });
        } catch {
          if (active) {
            setStatusText('โหลดตัวอ่าน OCR ไม่สำเร็จ กรุณาลองใหม่');
          }
          return;
        }
      }

      if (active) {
        setProgressPct(0);
        setStatusText('เล็งชื่อและที่อยู่ผู้ส่งในกรอบแล้วกดถ่าย');
      }
    }
    init();
    return () => {
      active = false;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const finishWithSender = (parsed: ParsedSenderFields) => {
    playScanSuccessFeedback();
    setSuccessFlash(true);
    setTimeout(() => {
      stopCamera();
      onScanned(parsed);
    }, 550);
  };

  const runSenderPipeline = async (
    source: HTMLVideoElement | HTMLImageElement,
    roi?: CropRoi,
  ) => {
    if (busy) return;

    setBusy(true);
    setProgressPct(12);
    setStatusText('กำลังอ่านข้อมูลผู้ส่ง...');
    await waitForBrowserPaint();

    try {
      const isVideo = source instanceof HTMLVideoElement;
      const displayAspect =
        isVideo && source.clientWidth > 0 && source.clientHeight > 0
          ? source.clientWidth / source.clientHeight
          : undefined;
      const stillBitmap = isVideo ? await takeStillPhoto() : null;

      const { parsed, hasData } = await scanSenderFromSource(
        source,
        roi,
        (st, p) => {
          setStatusText(st);
          setProgressPct(Math.round(p * 100));
        },
        { useBurst: isVideo, stillBitmap, displayAspect },
      );

      if (!hasData) {
        setStatusText('ไม่พบข้อความผู้ส่งชัดเจน ขยับซองแล้วลองใหม่');
        setBusy(false);
        setProgressPct(0);
        return;
      }
      finishWithSender(parsed);
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : 'อ่านข้อความไม่สำเร็จ กรุณาลองอีกครั้ง';
      setStatusText(errMsg);
      setBusy(false);
      setProgressPct(0);
    }
  };

  const handleCapture = async () => {
    if (!videoRef.current || busy) return;
    await runSenderPipeline(videoRef.current, SENDER_ROI);
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      await runSenderPipeline(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const reticleColor = successFlash ? '#22C55E' : busy ? '#D31924' : '#FFFFFF';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)] sm:items-center sm:p-4">
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] border-t border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] shadow-2xl sm:rounded-[26px] sm:border">
        <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[var(--color-oneui-handle)]" />
        </div>

        <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
          <h3 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
            สแกนข้อมูลผู้ส่ง
          </h3>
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
            onClick={() => {
              if (cameraActive && !busy) void triggerRefocus();
            }}
            className="relative aspect-[4/3] max-h-[48dvh] w-full overflow-hidden rounded-[22px] border border-[var(--color-oneui-rim)] bg-[#000000]"
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className={`absolute inset-0 h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
            />

            {cameraActive && (
              <>
                <div
                  className="pointer-events-none absolute rounded-[16px]"
                  style={{
                    left: `${SENDER_ROI.x * 100}%`,
                    top: `${SENDER_ROI.y * 100}%`,
                    width: `${SENDER_ROI.w * 100}%`,
                    height: `${SENDER_ROI.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(20, 20, 22, 0.55)',
                  }}
                >
                  <span
                    className="reticle-corner absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-[3px] border-t-[3px]"
                    style={{ borderColor: reticleColor }}
                  />
                  <span
                    className="reticle-corner absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-[3px] border-t-[3px]"
                    style={{ borderColor: reticleColor }}
                  />
                  <span
                    className="reticle-corner absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-[3px] border-l-[3px]"
                    style={{ borderColor: reticleColor }}
                  />
                  <span
                    className="reticle-corner absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-[3px] border-r-[3px]"
                    style={{ borderColor: reticleColor }}
                  />
                </div>

                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const res = await toggleTorch();
                    if (!res.ok && res.reason) setStatusText(res.reason);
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

            {cameraError && (
              <div className="absolute inset-0 flex items-center justify-center p-5 text-center text-xs text-white">
                {cameraError}
              </div>
            )}

            {busy && !successFlash && (
              <div className="absolute inset-0 z-25 flex items-center justify-center bg-[#141416]/70">
                <div className="mx-4 flex w-full max-w-[240px] flex-col items-center rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-5 py-4 text-center shadow-2xl">
                  <Loader2
                    className="h-8 w-8 animate-spin text-[var(--color-brand-red)]"
                    strokeWidth={2}
                  />
                  <div className="mt-2.5 text-sm font-bold text-[var(--color-ink-primary)]">
                    กำลังอ่านข้อมูลผู้ส่ง
                  </div>
                  <div className="mt-1 text-xs text-[var(--color-ink-secondary)]">{statusText}</div>
                </div>
              </div>
            )}

            {successFlash && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#141416]/45">
                <div className="animate-check-pop flex flex-col items-center rounded-[26px] border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] px-6 py-5 shadow-2xl">
                  <CheckCircle2
                    className="h-11 w-11 text-[var(--color-success-ink)]"
                    strokeWidth={2}
                  />
                  <div className="mt-2 text-sm font-bold text-[var(--color-ink-primary)]">
                    อ่านข้อมูลผู้ส่งสำเร็จ
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 space-y-2.5 border-t border-[var(--color-divider)] bg-[var(--color-oneui-surface-elevated)] px-4 pt-2.5 pb-safe">
          <div className="flex items-center justify-between gap-2 px-1 text-xs text-[var(--color-ink-secondary)]">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {busy && (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-[var(--color-brand-red)]"
                  strokeWidth={2}
                />
              )}
              <span className="truncate">{statusText}</span>
            </span>
            {progressPct > 0 && (
              <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--color-ink-primary)]">
                {progressPct}%
              </span>
            )}
          </div>

          {progressPct > 0 && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-progress-track)]">
              <div
                className="h-full rounded-full bg-[var(--color-brand-red)] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          <div className="flex items-stretch gap-2.5">
            <label className="inline-flex min-h-[52px] shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full bg-[var(--color-oneui-surface-alt)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-ink-primary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]">
              <ImagePlus className="h-5 w-5 text-[var(--color-ink-secondary)]" strokeWidth={2} />
              <span>เลือกรูป</span>
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={handleUploadPhoto}
                className="hidden"
              />
            </label>

            {cameraActive ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleCapture}
                className="inline-flex min-h-[52px] flex-1 select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)] disabled:bg-[var(--color-progress-track)] disabled:text-[var(--color-ink-muted)]"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                    <span>กำลังอ่าน...</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-6 w-6" strokeWidth={2} />
                    <span>ถ่ายและอ่านผู้ส่ง</span>
                  </>
                )}
              </button>
            ) : (
              <label className="inline-flex min-h-[52px] flex-1 cursor-pointer select-none items-center justify-center gap-2 rounded-full bg-[var(--color-brand-red-solid)] px-5 py-2.5 text-[15px] font-bold text-white transition duration-200 active:scale-[0.97] active:bg-[var(--color-brand-red-pressed)]">
                {busy ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
                    <span>กำลังอ่าน...</span>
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
                  disabled={busy}
                  onChange={handleUploadPhoto}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
