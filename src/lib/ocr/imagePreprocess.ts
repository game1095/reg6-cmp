export interface CropRoi {
  x: number;
  y: number;
  w: number;
  h: number;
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

  const outW = Math.max(1, sw);
  const outH = Math.max(1, sh);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);

  return canvas;
}
