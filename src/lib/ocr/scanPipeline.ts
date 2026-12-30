import type { ParsedLabelResult } from '../../types/cmp';
import {
  clearOcrMemory,
  isOcrReady,
  readAndFuseReceiver,
  readAndFuseSender,
  warmUpOcr,
} from '../localOcr';
import { createBlankParsedResult } from '../shipmentFactory';
import type { ParsedSenderFields } from '../thaiParser';
import { captureBestVideoFrame, captureSharpBurst } from './frameQuality';
import { captureCanvas, releaseCanvas, type CropRoi } from './imagePreprocess';

type ImageSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

export { clearOcrMemory, isOcrReady, warmUpOcr };

export interface ScanReceiverOptions {
  /** Use Burst Frame Picker (capture 5 frames in ~280ms, keep 3 sharpest) for manual video capture */
  useBurst?: boolean;
  /** Rapid mini-burst sharpest frame + adaptive dual-scale 960->1184 (for Auto-Scan) */
  singleFrame?: boolean;
  /** Optional full-sensor RAM ImageBitmap captured via ImageCapture.takePhoto() */
  stillBitmap?: ImageBitmap | null;
  /** Viewfinder display aspect ratio for accurate ROI mapping on stillBitmap */
  displayAspect?: number;
}

/** Expand ROI slightly by 3% on each side for full-sensor still photos whose framing can differ slightly from preview */
function padStillRoi(roi?: CropRoi): CropRoi | undefined {
  if (!roi) return undefined;
  const x = Math.max(0, roi.x - 0.03);
  const y = Math.max(0, roi.y - 0.03);
  const w = Math.min(1 - x, roi.w + 0.06);
  const h = Math.min(1 - y, roi.h + 0.06);
  return { x, y, w, h };
}

/**
 * Local Offline Receiver Scan Pipeline (PaddleOCR via public/ocr/):
 * - Manual capture with full-sensor RAM `stillBitmap`: ISP-sharpened full-res crop -> Dual-scale 960/1184px Fusion
 * - Manual live video fallback (`useBurst: true`): Burst Frame Picker -> Field-Level Fusion + 1184px fallback
 * - Continuous Auto-Scan (`singleFrame: true`): 3-frame Mini-Burst Sharpest Picker -> Adaptive 960/1184px Fusion
 * - Static photo: Full unmodified RGB canvas -> Orientation Probe + Dual-scale 960/1184px Fusion
 * - Data Minimization: strips `rawText`, closes `ImageBitmap`, releases all temporary canvases immediately
 */
export async function scanReceiverFromSource(
  source: ImageSource,
  roi?: CropRoi,
  onProgress?: (status: string, progress: number) => void,
  options: ScanReceiverOptions = {},
): Promise<{ parsed: ParsedLabelResult; valid: boolean; confidence: number; qualityHint?: string }> {
  // Path 1: Full-sensor RAM still photo via ImageCapture.takePhoto() (highest sharpness!)
  if (options.stillBitmap) {
    const bitmap = options.stillBitmap;
    let canvas: HTMLCanvasElement | null = null;
    try {
      onProgress?.('กำลังอ่านภาพความละเอียดสูง...', 0.2);
      canvas = captureCanvas(bitmap, padStillRoi(roi), options.displayAspect);
    } finally {
      bitmap.close();
    }
    try {
      const res = await readAndFuseReceiver(canvas, onProgress);
      if (res && res.valid) {
        onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);
        return res;
      }
    } finally {
      releaseCanvas(canvas);
    }
    // If still crop missed (e.g. slight framing shift), fall through to live video burst gracefully
  }

  // Path 2: Manual live video burst picker
  if (source instanceof HTMLVideoElement && options.useBurst) {
    onProgress?.('กำลังเลือกเฟรมที่คมที่สุด...', 0.15);
    const burst = await captureSharpBurst(source, roi, {
      totalFrames: 5,
      keepTop: 3,
      intervalMs: 55,
    });
    try {
      if (burst.canvases.length === 0) {
        return {
          parsed: createBlankParsedResult(),
          valid: false,
          confidence: 0,
          qualityHint: burst.hint,
        };
      }
      const res = await readAndFuseReceiver(burst.canvases, onProgress);
      if (!res) {
        return {
          parsed: createBlankParsedResult(),
          valid: false,
          confidence: 0,
          qualityHint: burst.hint,
        };
      }
      onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);
      return { ...res, qualityHint: burst.hint };
    } finally {
      burst.releaseAll();
    }
  }

  // Path 3: Continuous Auto-Scan live video (3-frame mini-burst sharpest picker + adaptive 960/1184)
  if (source instanceof HTMLVideoElement) {
    const res = await readAndFuseReceiver(
      () =>
        options.singleFrame
          ? captureBestVideoFrame(source, roi, { frames: 3, intervalMs: 45 })
          : captureCanvas(source, roi),
      onProgress,
      { singleFrame: options.singleFrame },
    );
    if (!res) {
      return { parsed: createBlankParsedResult(), valid: false, confidence: 0 };
    }
    onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);
    return res;
  }

  // Path 4: Uploaded / Native photo
  const canvas = captureCanvas(source, roi);
  try {
    const res = await readAndFuseReceiver(canvas, onProgress);
    if (!res) {
      return { parsed: createBlankParsedResult(), valid: false, confidence: 0 };
    }
    onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);
    return res;
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Local Offline Sender Scan Pipeline (PaddleOCR via public/ocr/).
 */
export async function scanSenderFromSource(
  source: ImageSource,
  roi?: CropRoi,
  onProgress?: (status: string, progress: number) => void,
  options: ScanReceiverOptions = {},
): Promise<{ parsed: ParsedSenderFields; hasData: boolean }> {
  const emptySender: ParsedSenderFields = {
    sender_name: '',
    sender_telephone: '',
    sender_address: '',
    sender_subdistrict: '',
    sender_district_state: '',
    sender_province_city: '',
    sender_postalcode: '',
    addressConfidence: 'missing',
    addressCandidates: [],
    warnings: [],
    weakLines: [],
  };

  if (options.stillBitmap) {
    const bitmap = options.stillBitmap;
    let canvas: HTMLCanvasElement | null = null;
    try {
      onProgress?.('กำลังอ่านข้อมูลผู้ส่งความละเอียดสูง...', 0.2);
      canvas = captureCanvas(bitmap, padStillRoi(roi), options.displayAspect);
    } finally {
      bitmap.close();
    }
    try {
      const res = await readAndFuseSender(canvas, onProgress);
      if (res && res.hasData) {
        onProgress?.('แยกข้อมูลผู้ส่งเสร็จสิ้น', 1);
        return res;
      }
    } finally {
      releaseCanvas(canvas);
    }
  }

  if (source instanceof HTMLVideoElement && options.useBurst) {
    onProgress?.('กำลังเลือกเฟรมที่คมที่สุด...', 0.15);
    const burst = await captureSharpBurst(source, roi, {
      totalFrames: 5,
      keepTop: 3,
      intervalMs: 55,
    });
    try {
      if (burst.canvases.length === 0) return { parsed: emptySender, hasData: false };
      const res = await readAndFuseSender(burst.canvases, onProgress);
      if (!res) return { parsed: emptySender, hasData: false };
      onProgress?.('แยกข้อมูลผู้ส่งเสร็จสิ้น', 1);
      return res;
    } finally {
      burst.releaseAll();
    }
  }

  if (source instanceof HTMLVideoElement) {
    const res = await readAndFuseSender(() => captureCanvas(source, roi), onProgress);
    if (!res) return { parsed: emptySender, hasData: false };
    onProgress?.('แยกข้อมูลผู้ส่งเสร็จสิ้น', 1);
    return res;
  }

  const canvas = captureCanvas(source, roi);
  try {
    const res = await readAndFuseSender(canvas, onProgress);
    if (!res) return { parsed: emptySender, hasData: false };
    onProgress?.('แยกข้อมูลผู้ส่งเสร็จสิ้น', 1);
    return res;
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Play a crisp pleasant chime via Web Audio API + mobile haptic vibration upon scan success.
 */
export function playScanSuccessFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([40, 25, 65]);
    }
  } catch {
    // ignore unsupported vibration
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(880, 0, 0.14);
    playTone(1318.5, 0.09, 0.22);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // ignore audio block
  }
}
