/**
 * Pre-OCR Frame Quality Gate & Burst Picker (RAM-only, <15ms per frame).
 *
 * Privacy Guardrail:
 * - Downscales ROI to a tiny 160x120 grayscale buffer strictly in RAM.
 * - Never persists frames or thumbnails to any browser storage.
 * - Overwrites buffers in-place and zero-fills (`fill(0)`) on `clear()`.
 */
import { captureCanvas, computeSourceCropRect, releaseCanvas, type CropRoi } from './imagePreprocess';

export type FrameGateReason = 'ok' | 'blur' | 'moving' | 'unchanged' | 'glare';

export interface FrameMetrics {
  sharpness: number;
  glareRatio: number;
  darkRatio: number;
  meanLuma: number;
  lowLight: boolean;
}

export interface FrameGateResult {
  ok: boolean;
  reason: FrameGateReason;
  hint: string;
  metrics: FrameMetrics;
  motionMad: number;
  sceneMad: number;
}

export interface FrameGateOptions {
  /** Minimum Laplacian variance to accept a frame (default 12) */
  blurThreshold?: number;
  /** Maximum consecutive-frame MAD to consider hand steady (default 26) */
  moveThreshold?: number;
  /** Minimum MAD vs last accepted envelope to treat as a new envelope (default 5.0) */
  sameSceneThreshold?: number;
  /** Minimum fraction of pixels differing by >= 16 gray levels to treat as a swapped white envelope (default 0.022) */
  changedPixelThreshold?: number;
  /** Maximum consecutive 'unchanged' skips before forcing an OCR verification pass so Auto-Scan never deadlocks (default 5) */
  maxUnchangedSkips?: number;
  /** Maximum fraction of clipped specular-white pixels (Y >= 253) before flagging glare (default 0.5) */
  glareThreshold?: number;
  /** Max consecutive soft skips (blur/moving/glare) before allowing OCR anyway to prevent deadlocks (default 2) */
  maxConsecutiveSoftSkips?: number;
  /** Thumbnail dimensions in pixels (default 160x120) */
  thumbW?: number;
  thumbH?: number;
}

export interface BurstCaptureResult {
  canvases: HTMLCanvasElement[];
  bestSharpness: number;
  glareDetected: boolean;
  lowLightDetected: boolean;
  hint: string;
  releaseAll: () => void;
}

const DEFAULT_W = 160;
const DEFAULT_H = 120;

/**
 * Compute grayscale luma array, Laplacian variance (sharpness), glare ratio, and dark ratio.
 */
export function computeGrayMetrics(
  gray: Uint8Array,
  w: number,
  h: number,
): FrameMetrics {
  const n = w * h;
  if (n === 0) {
    return { sharpness: 0, glareRatio: 0, darkRatio: 0, meanLuma: 0, lowLight: false };
  }

  let lumaSum = 0;
  let glareCount = 0;
  let darkCount = 0;

  for (let i = 0; i < n; i++) {
    const y = gray[i];
    lumaSum += y;
    // Detect true clipped specular glare (Y >= 253) so normal white parcel paper (Y ~ 245-251) is never rejected
    if (y >= 253) glareCount++;
    else if (y < 38) darkCount++;
  }

  // Discrete 4-neighbor Laplacian variance over interior pixels
  let lapSum = 0;
  let lapSqSum = 0;
  let interiorCount = 0;
  for (let row = 1; row < h - 1; row++) {
    const rowOff = row * w;
    for (let col = 1; col < w - 1; col++) {
      const idx = rowOff + col;
      const lap =
        4 * gray[idx] -
        gray[idx - 1] -
        gray[idx + 1] -
        gray[idx - w] -
        gray[idx + w];
      lapSum += lap;
      lapSqSum += lap * lap;
      interiorCount++;
    }
  }

  const meanLap = interiorCount ? lapSum / interiorCount : 0;
  const sharpness = interiorCount ? Math.max(0, lapSqSum / interiorCount - meanLap * meanLap) : 0;
  const meanLuma = lumaSum / n;
  const glareRatio = glareCount / n;
  const darkRatio = darkCount / n;
  const lowLight = meanLuma < 58 && darkRatio > 0.5;

  return { sharpness, glareRatio, darkRatio, meanLuma, lowLight };
}

/**
 * Mean Absolute Difference (0..255) between two equal-sized grayscale thumbnails.
 */
export function computeMad(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 255;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / n;
}

/**
 * Fraction (0..1) of pixels whose grayscale intensity changed by at least `pixelDiff`.
 * Detects swapped white envelopes (where 90%+ is white background so global MAD is small,
 * yet text strokes differ sharply on 2.5%–10% of pixels).
 */
export function computeChangedRatio(a: Uint8Array, b: Uint8Array, pixelDiff = 16): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 1;
  let changed = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(a[i] - b[i]) >= pixelDiff) changed++;
  }
  return changed / n;
}

function drawGrayThumbnail(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  roi: CropRoi | undefined,
  scratchCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  outGray: Uint8Array,
): boolean {
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  const { sx, sy, sw, sh } = computeSourceCropRect(source, roi);
  if (sw < 2 || sh < 2) return false;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);

  const rgba = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    // Fast BT.601 integer luma approximation
    outGray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return true;
}

/**
 * Stateful Pre-OCR Frame Gate for Auto-Scan & live preview.
 * Keeps only tiny grayscale thumbnails in RAM and zero-fills them on clear().
 */
export function createFrameGate(options: FrameGateOptions = {}) {
  const thumbW = options.thumbW ?? DEFAULT_W;
  const thumbH = options.thumbH ?? DEFAULT_H;
  const blurThreshold = options.blurThreshold ?? 12;
  const moveThreshold = options.moveThreshold ?? 26;
  const sameSceneThreshold = options.sameSceneThreshold ?? 5.0;
  const changedPixelThreshold = options.changedPixelThreshold ?? 0.022;
  const maxUnchangedSkips = options.maxUnchangedSkips ?? 5;
  const glareThreshold = options.glareThreshold ?? 0.5;
  const maxConsecutiveSoftSkips = options.maxConsecutiveSoftSkips ?? 2;

  const size = thumbW * thumbH;
  const currThumb = new Uint8Array(size);
  const prevThumb = new Uint8Array(size);
  const acceptedThumb = new Uint8Array(size);

  let hasPrev = false;
  let hasAccepted = false;
  let softSkipCount = 0;
  let unchangedSkipCount = 0;
  let scratchCanvas: HTMLCanvasElement | null = null;

  const getScratch = () => {
    if (!scratchCanvas && typeof document !== 'undefined') {
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = thumbW;
      scratchCanvas.height = thumbH;
    }
    return scratchCanvas;
  };

  return {
    /**
     * Evaluate whether the current video frame is sharp, steady, glare-free, and represents
     * a changed scene compared to the last accepted envelope.
     */
    evaluate(
      source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
      roi?: CropRoi,
    ): FrameGateResult {
      const scratch = getScratch();
      if (!scratch || !drawGrayThumbnail(source, roi, scratch, thumbW, thumbH, currThumb)) {
        return {
          ok: true,
          reason: 'ok',
          hint: '',
          metrics: { sharpness: 999, glareRatio: 0, darkRatio: 0, meanLuma: 128, lowLight: false },
          motionMad: 0,
          sceneMad: 255,
        };
      }

      const metrics = computeGrayMetrics(currThumb, thumbW, thumbH);
      const motionMad = hasPrev ? computeMad(currThumb, prevThumb) : 0;
      const sceneMad = hasAccepted ? computeMad(currThumb, acceptedThumb) : 255;
      const changedRatio = hasAccepted ? computeChangedRatio(currThumb, acceptedThumb, 16) : 1;

      // Update prevThumb in-place (no allocation)
      prevThumb.set(currThumb);
      hasPrev = true;

      // Detect unchanged scene ONLY when BOTH global MAD and local stroke-change ratio stay low,
      // and enforce a hard cap (`maxUnchangedSkips`) so Auto-Scan NEVER stalls permanently on white envelopes.
      const looksUnchanged =
        hasAccepted && sceneMad < sameSceneThreshold && changedRatio < changedPixelThreshold;

      if (looksUnchanged && unchangedSkipCount < maxUnchangedSkips) {
        unchangedSkipCount++;
        softSkipCount = 0;
        return {
          ok: false,
          reason: 'unchanged',
          hint: 'ซองเดิมไม่ขยับ เปลี่ยนซองถัดไปได้เลย',
          metrics,
          motionMad,
          sceneMad,
        };
      }
      unchangedSkipCount = 0;

      // Anti-deadlock: อย่าให้ soft gate (blur/moving/glare) บล็อก OCR ตลอดไปบนกล้องมือถือ
      const allowBypass = softSkipCount >= maxConsecutiveSoftSkips;

      if (!allowBypass && motionMad > moveThreshold) {
        softSkipCount++;
        return {
          ok: false,
          reason: 'moving',
          hint: 'ถือซองนิ่งอีกนิด',
          metrics,
          motionMad,
          sceneMad,
        };
      }

      if (!allowBypass && metrics.glareRatio > glareThreshold) {
        softSkipCount++;
        return {
          ok: false,
          reason: 'glare',
          hint: 'เอียงซองหลบแสงสะท้อน',
          metrics,
          motionMad,
          sceneMad,
        };
      }

      if (!allowBypass && metrics.sharpness < blurThreshold) {
        softSkipCount++;
        return {
          ok: false,
          reason: 'blur',
          hint: metrics.lowLight ? 'ภาพมืดและเบลอ ลองเปิดไฟฉายและถือให้นิ่ง' : 'ถือซองนิ่งอีกนิด',
          metrics,
          motionMad,
          sceneMad,
        };
      }

      softSkipCount = 0;
      return {
        ok: true,
        reason: 'ok',
        hint: metrics.lowLight ? 'แสงน้อย ลองเปิดไฟฉายช่วยให้ชัดขึ้น' : '',
        metrics,
        motionMad,
        sceneMad,
      };
    },

    /** Snapshot the current grayscale thumbnail as the accepted envelope for scene-change skip. */
    markAccepted(): void {
      if (!hasPrev) return;
      acceptedThumb.set(prevThumb);
      hasAccepted = true;
      softSkipCount = 0;
      unchangedSkipCount = 0;
    },

    /** Reset accepted scene & previous frame (after cooldown / resume / manual skip) so next parcel reads cleanly. */
    resetScene(): void {
      acceptedThumb.fill(0);
      hasAccepted = false;
      hasPrev = false;
      softSkipCount = 0;
      unchangedSkipCount = 0;
    },

    /** Zero-fill all RAM buffers and release temporary scratch canvas immediately. */
    clear(): void {
      currThumb.fill(0);
      prevThumb.fill(0);
      acceptedThumb.fill(0);
      hasPrev = false;
      hasAccepted = false;
      softSkipCount = 0;
      unchangedSkipCount = 0;
      releaseCanvas(scratchCanvas);
      scratchCanvas = null;
    },
  };
}

/**
 * Burst Frame Picker for Manual Capture:
 * Captures `totalFrames` (default 5) over ~280ms, scores each frame on a 160x120 grayscale buffer,
 * keeps only the `keepTop` (default 3) sharpest RGB full-res canvases, and releases the rest immediately.
 */
export async function captureSharpBurst(
  video: HTMLVideoElement,
  roi?: CropRoi,
  options: { totalFrames?: number; keepTop?: number; intervalMs?: number } = {},
): Promise<BurstCaptureResult> {
  const totalFrames = options.totalFrames ?? 5;
  const keepTop = Math.min(totalFrames, options.keepTop ?? 3);
  const intervalMs = options.intervalMs ?? 55;

  const w = DEFAULT_W;
  const h = DEFAULT_H;
  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const gray = new Uint8Array(w * h);

  interface Candidate {
    canvas: HTMLCanvasElement;
    score: number;
    metrics: FrameMetrics;
  }

  const candidates: Candidate[] = [];
  try {
    for (let i = 0; i < totalFrames; i++) {
      if (i > 0) {
        await new Promise((r) => setTimeout(r, intervalMs));
      }
      if (video.videoWidth === 0 || video.videoHeight === 0) break;

      const canvas = captureCanvas(video, roi);
      drawGrayThumbnail(canvas, undefined, scratch, w, h, gray);
      const metrics = computeGrayMetrics(gray, w, h);
      // Penalize excessive clipped glare when ranking frames
      const glarePenalty = metrics.glareRatio > 0.45 ? 0.55 : 1;
      candidates.push({
        canvas,
        score: metrics.sharpness * glarePenalty,
        metrics,
      });
    }
  } finally {
    gray.fill(0);
    releaseCanvas(scratch);
  }

  candidates.sort((a, b) => b.score - a.score);
  const kept = candidates.slice(0, keepTop);
  const discarded = candidates.slice(keepTop);
  for (const d of discarded) releaseCanvas(d.canvas);

  const best = kept[0];
  const glareDetected = Boolean(best && best.metrics.glareRatio > 0.45);
  const lowLightDetected = Boolean(best && best.metrics.lowLight);
  let hint = '';
  if (glareDetected) hint = 'เอียงซองหลบแสงสะท้อน';
  else if (lowLightDetected) hint = 'แสงน้อย ลองเปิดไฟฉาย';
  else if (best && best.metrics.sharpness < 25) hint = 'ถือซองนิ่งอีกนิด';

  const canvases = kept.map((k) => k.canvas);
  return {
    canvases,
    bestSharpness: best?.metrics.sharpness ?? 0,
    glareDetected,
    lowLightDetected,
    hint,
    releaseAll: () => {
      for (const c of canvases) releaseCanvas(c);
    },
  };
}

/**
 * Rapid Mini-Burst for Continuous Auto-Scan:
 * Captures 3 quick video frames over ~140ms, keeps ONLY the single sharpest RGB canvas,
 * and releases the discarded frames immediately to dodge focus-hunting & hand micro-shake.
 */
export async function captureBestVideoFrame(
  video: HTMLVideoElement,
  roi?: CropRoi,
  options: { frames?: number; intervalMs?: number } = {},
): Promise<HTMLCanvasElement> {
  const burst = await captureSharpBurst(video, roi, {
    totalFrames: options.frames ?? 3,
    keepTop: 1,
    intervalMs: options.intervalMs ?? 70,
  });
  if (burst.canvases.length > 0) {
    return burst.canvases[0];
  }
  return captureCanvas(video, roi);
}

