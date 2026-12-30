import type { ParsedLabelResult } from '../../types/cmp';
import {
  clearOcrMemory,
  readAndFuseReceiver,
  readAndFuseSender,
  warmUpOcr,
} from '../localOcr';
import { createBlankParsedResult } from '../shipmentFactory';
import type { ParsedSenderFields } from '../thaiParser';
import { captureSharpBurst } from './frameQuality';
import { captureCanvas, releaseCanvas, type CropRoi } from './imagePreprocess';

type ImageSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

export { clearOcrMemory, warmUpOcr };

export interface ScanReceiverOptions {
  /** Use Burst Frame Picker (capture 5 frames in ~280ms, keep 3 sharpest) for manual video capture */
  useBurst?: boolean;
  /** Read 1 fast frame per cycle (ideal for Auto-Scan responsiveness) */
  singleFrame?: boolean;
}

/**
 * Local Offline Receiver Scan Pipeline (PaddleOCR via public/ocr/):
 * - Manual live video (`useBurst: true`): Burst Frame Picker -> Field-Level Fusion + Normalized Early Exit
 * - Auto live video (`useBurst: false`): Direct frame callback -> Field-Level Fusion + Normalized Early Exit
 * - Static image: Full unmodified RGB canvas -> Orientation Probe + Conditional 960/1184px Fusion
 * - Data Minimization: strips `rawText`, releases all temporary canvases immediately
 */
export async function scanReceiverFromSource(
  source: ImageSource,
  roi?: CropRoi,
  onProgress?: (status: string, progress: number) => void,
  options: ScanReceiverOptions = {},
): Promise<{ parsed: ParsedLabelResult; valid: boolean; confidence: number; qualityHint?: string }> {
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

  if (source instanceof HTMLVideoElement) {
    const res = await readAndFuseReceiver(
      () => captureCanvas(source, roi),
      onProgress,
      { singleFrame: options.singleFrame },
    );
    if (!res) {
      return { parsed: createBlankParsedResult(), valid: false, confidence: 0 };
    }
    onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);
    return res;
  }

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
