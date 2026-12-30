import type { ParsedLabelResult } from '../../types/cmp';
import { readLabel, sliceByRole, warmUpOcr } from '../localOcr';
import { createBlankParsedResult } from '../shipmentFactory';
import {
  parseSenderBlock,
  parseThaiLabelText,
  type ParsedSenderFields,
} from '../thaiParser';
import { captureCanvas, type CropRoi } from './imagePreprocess';

type ImageSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

export { warmUpOcr };

/**
 * Local Offline Receiver Scan Pipeline (PaddleOCR via public/ocr/):
 * - Live video: passes a frame-capture callback so `readLabel` reads up to 3 frames for consensus
 * - Static image: passes the full unmodified color canvas (auto-rotates if needed)
 * - Returns valid=false if no shipping label is detected
 */
export async function scanReceiverFromSource(
  source: ImageSource,
  roi?: CropRoi,
  onProgress?: (status: string, progress: number) => void,
): Promise<{ parsed: ParsedLabelResult; valid: boolean; confidence: number }> {
  const input =
    source instanceof HTMLVideoElement
      ? () => captureCanvas(source, roi)
      : captureCanvas(source, roi);

  const label = await readLabel(input, 'receiver', onProgress);
  if (!label) {
    return {
      parsed: createBlankParsedResult(),
      valid: false,
      confidence: 0,
    };
  }

  onProgress?.('กำลังแยกข้อมูลลงแต่ละช่องอัตโนมัติ...', 0.92);
  const roleText = sliceByRole(label.text, 'receiver');
  const parsed = parseThaiLabelText(roleText, label.bannerText, label.weak);
  onProgress?.('แยกข้อมูลเสร็จสิ้น', 1);

  const valid = Boolean(
    parsed.receiver_name ||
      parsed.receiver_telephone ||
      parsed.receiver_address ||
      parsed.receiver_postalcode ||
      (parsed.addressCandidates && parsed.addressCandidates.length > 0),
  );

  return { parsed, valid, confidence: label.confidence };
}

/**
 * Local Offline Sender Scan Pipeline (PaddleOCR via public/ocr/).
 */
export async function scanSenderFromSource(
  source: ImageSource,
  roi?: CropRoi,
  onProgress?: (status: string, progress: number) => void,
): Promise<{ parsed: ParsedSenderFields; hasData: boolean }> {
  const input =
    source instanceof HTMLVideoElement
      ? () => captureCanvas(source, roi)
      : captureCanvas(source, roi);

  const label = await readLabel(input, 'sender', onProgress);
  if (!label) {
    return {
      parsed: {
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
      },
      hasData: false,
    };
  }

  onProgress?.('กำลังแยกข้อมูลผู้ส่งลงแต่ละช่อง...', 0.92);
  const roleText = sliceByRole(label.text, 'sender');
  const parsed = parseSenderBlock(roleText, label.weak);
  onProgress?.('แยกข้อมูลผู้ส่งเสร็จสิ้น', 1);

  const hasData = Boolean(
    parsed.sender_name ||
      parsed.sender_telephone ||
      parsed.sender_address ||
      parsed.sender_postalcode ||
      parsed.addressCandidates.length > 0,
  );

  return { parsed, hasData };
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
