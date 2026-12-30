export interface CropRoi {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Compute exact source crop rectangle, mapping ROI strictly to the visible CSS `object-cover`
 * area when reading from `<video>`.
 */
export function computeSourceCropRect(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  roi?: CropRoi,
): CropRect {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  let visX = 0;
  let visY = 0;
  let visW = srcW;
  let visH = srcH;

  if (source instanceof HTMLVideoElement && source.clientWidth > 0 && source.clientHeight > 0) {
    const dispAspect = source.clientWidth / source.clientHeight;
    const videoAspect = srcW / srcH;
    if (videoAspect > dispAspect) {
      visW = srcH * dispAspect;
      visX = (srcW - visW) / 2;
    } else if (videoAspect < dispAspect) {
      visH = srcW / dispAspect;
      visY = (srcH - visH) / 2;
    }
  }

  const sx = roi ? Math.max(0, Math.round(visX + visW * roi.x)) : Math.round(visX);
  const sy = roi ? Math.max(0, Math.round(visY + visH * roi.y)) : Math.round(visY);
  const sw = roi ? Math.min(srcW - sx, Math.round(visW * roi.w)) : Math.round(visW);
  const sh = roi ? Math.min(srcH - sy, Math.round(visH * roi.h)) : Math.round(visH);

  return {
    sx,
    sy,
    sw: Math.max(1, sw),
    sh: Math.max(1, sh),
  };
}

/**
 * Capture an unmodified RGB color canvas from a video frame, image, or canvas.
 * Maps ROI strictly to the visible CSS `object-cover` area when reading from `<video>`,
 * ensuring pixels outside the viewfinder box are never sent to OCR.
 */
export function captureCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  roi?: CropRoi,
): HTMLCanvasElement {
  const { sx, sy, sw, sh } = computeSourceCropRect(source, roi);

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  return canvas;
}

/**
 * Immediately release temporary canvas backing store in RAM (Memory Hygiene).
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    const ctx = canvas.getContext('2d');
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // ignore
  }
}
