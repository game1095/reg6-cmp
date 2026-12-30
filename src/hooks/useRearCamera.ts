import { useCallback, useEffect, useRef, useState } from 'react';
import { clearOcrMemory } from '../lib/localOcr';

interface UseRearCameraOptions {
  /** Automatically release the camera hardware whenever this becomes true */
  forceRelease?: boolean;
}

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  exposureMode?: string[];
  zoom?: { min: number; max: number; step?: number };
}

interface ExtendedMediaTrackSettings extends MediaTrackSettings {
  torch?: boolean;
}

/**
 * Pick the primary rear camera on multi-lens Android devices (avoiding ultra-wide/macro/tele
 * lenses that often lack hardware LED torch control).
 */
async function findTorchCapableRearDeviceId(currentDeviceId?: string): Promise<string | null> {
  if (!navigator.mediaDevices?.enumerateDevices) return null;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videos = devices.filter((d) => d.kind === 'videoinput' && d.deviceId !== currentDeviceId);
    if (videos.length === 0) return null;

    const scoreDevice = (label: string): number => {
      const l = label.toLowerCase();
      if (/front|user|selfie/.test(l)) return -100;
      let score = 0;
      if (/back|rear|environment/.test(l)) score += 20;
      if (/camera2 0\b|camera 0\b/.test(l)) score += 15;
      if (/wide|ultra|macro|tele|depth|ir\b/.test(l)) score -= 12;
      return score;
    };

    const candidates = videos
      .map((d) => ({ device: d, score: scoreDevice(d.label || '') }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score);

    for (const { device } of candidates.slice(0, 3)) {
      let probeStream: MediaStream | null = null;
      try {
        probeStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { deviceId: { exact: device.deviceId } },
        });
        const t = probeStream.getVideoTracks()[0];
        const caps = t?.getCapabilities?.() as ExtendedMediaTrackCapabilities | undefined;
        if (caps?.torch) {
          probeStream.getTracks().forEach((tr) => tr.stop());
          return device.deviceId;
        }
      } catch {
        // try next rear lens
      } finally {
        probeStream?.getTracks().forEach((tr) => tr.stop());
      }
    }
  } catch {
    // ignore enumeration error
  }
  return null;
}

/**
 * Shared rear-camera hook for mobile & desktop scanning components.
 * - Locks to the primary rear camera (`environment`) with multi-lens Android torch detection
 * - Applies `focusMode: 'continuous'` when supported (without blocking torch)
 * - Supports hardware LED torch via multiple WebRTC strategies + stream re-open fallback
 * - Supports optional subtle optical/digital zoom (1.0x / 1.25x / 1.5x)
 * - Guarantees clean hardware track release + OCR Worker memory zero-fill on stop/unmount
 */
export function useRearCamera(options?: UseRearCameraOptions) {
  const forceRelease = options?.forceRelease ?? false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef<string | undefined>(undefined);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchUnavailable, setTorchUnavailable] = useState(false);
  const [zoomSupported, setZoomSupported] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomRangeRef = useRef<{ min: number; max: number }>({ min: 1, max: 1 });

  const isInsecureContext = typeof window !== 'undefined' && !window.isSecureContext;
  const liveCameraSupported = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function',
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    activeDeviceIdRef.current = undefined;
    setTorchOn(false);
    setTorchSupported(false);
    setTorchUnavailable(false);
    setZoomSupported(false);
    setZoomLevel(1);
    setCameraActive(false);
    void clearOcrMemory();
  }, []);

  const attachStream = useCallback(async (stream: MediaStream) => {
    streamRef.current = stream;
    const videoTrack = stream.getVideoTracks()[0];
    activeDeviceIdRef.current = videoTrack?.getSettings?.().deviceId;

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        // Ignore autoplay promise interruption during rapid unmount
      }
    }
    setCameraActive(true);

    const inspectCapabilities = () => {
      if (!videoTrack || typeof videoTrack.getCapabilities !== 'function') return;
      try {
        const caps = videoTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
        if (caps.torch) {
          setTorchSupported(true);
          setTorchUnavailable(false);
        }

        if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          void videoTrack
            .applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            })
            .catch(() => {});
        }

        if (
          caps.zoom &&
          typeof caps.zoom.min === 'number' &&
          typeof caps.zoom.max === 'number' &&
          caps.zoom.max >= 1.25
        ) {
          zoomRangeRef.current = { min: caps.zoom.min, max: caps.zoom.max };
          setZoomSupported(true);
          setZoomLevel(1);
        }
      } catch {
        // ignore unsupported capability inspection
      }
    };

    inspectCapabilities();
    window.setTimeout(() => {
      if (streamRef.current === stream) inspectCapabilities();
    }, 350);
  }, []);

  const tryEnableTorchOnTrack = async (track: MediaStreamTrack, next: boolean): Promise<boolean> => {
    // Strategy 1: Standard WebRTC advanced torch constraint
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      const settings = track.getSettings?.() as ExtendedMediaTrackSettings | undefined;
      if (settings?.torch === undefined || settings.torch === next) {
        return true;
      }
    } catch {
      // fall through
    }

    // Strategy 2: Top-level torch constraint (older Android Chromium/WebView)
    try {
      await track.applyConstraints({ torch: next } as MediaTrackConstraints);
      const settings = track.getSettings?.() as ExtendedMediaTrackSettings | undefined;
      if (settings?.torch === undefined || settings.torch === next) {
        return true;
      }
    } catch {
      // fall through
    }

    return false;
  };

  const toggleTorch = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) {
      return { ok: false, reason: 'กรุณาเปิดกล้องก่อนเปิดแฟลช' };
    }
    const next = !torchOn;

    // 1) Try directly on active video track
    if (await tryEnableTorchOnTrack(track, next)) {
      setTorchOn(next);
      setTorchSupported(true);
      setTorchUnavailable(false);
      return { ok: true };
    }

    // 2) Multi-camera Android fallback: switch to the primary rear lens that exposes `torch`
    if (next) {
      const torchDeviceId = await findTorchCapableRearDeviceId(activeDeviceIdRef.current);
      if (torchDeviceId) {
        try {
          // Release current track first so Android Camera2 frees hardware cleanly
          streamRef.current?.getTracks().forEach((t) => t.stop());
          const newStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              deviceId: { exact: torchDeviceId },
              width: { ideal: 1920 },
              height: { ideal: 1440 },
            },
          });
          await attachStream(newStream);
          const newTrack = newStream.getVideoTracks()[0];
          if (newTrack && (await tryEnableTorchOnTrack(newTrack, true))) {
            setTorchOn(true);
            setTorchSupported(true);
            setTorchUnavailable(false);
            return { ok: true };
          }
        } catch {
          // fall through to unavailable
        }
      }
    }

    setTorchSupported(false);
    setTorchOn(false);
    setTorchUnavailable(true);
    return {
      ok: false,
      reason:
        'อุปกรณ์หรือเบราว์เซอร์นี้ไม่อนุญาตเปิดไฟแฟลชผ่านเว็บ (รองรับบน Android Chrome ผ่าน HTTPS; iOS Safari ไม่รองรับ WebRTC Flash)',
    };
  }, [attachStream, torchOn]);

  const cycleZoom = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomSupported) return;
    const { min, max } = zoomRangeRef.current;
    const presets = [1, 1.25, 1.5].filter((z) => z >= min && z <= max);
    if (presets.length <= 1) return;
    const idx = presets.findIndex((z) => Math.abs(z - zoomLevel) < 0.05);
    const next = presets[(idx + 1) % presets.length];
    try {
      await track.applyConstraints({
        advanced: [{ zoom: next } as MediaTrackConstraintSet],
      });
      setZoomLevel(next);
    } catch {
      setZoomSupported(false);
      setZoomLevel(1);
    }
  }, [zoomLevel, zoomSupported]);

  const startCamera = useCallback(async (): Promise<boolean> => {
    setCameraError('');
    stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setCameraError(
          'กล้องสดต้องเปิดผ่าน HTTPS (ตอนนี้เปิดผ่าน HTTP) ใช้ปุ่มถ่ายด้วยกล้องมือถือด้านล่างแทนได้',
        );
      } else {
        setCameraError('เบราว์เซอร์ไม่รองรับกล้องสด ใช้ปุ่มถ่ายด้วยกล้องมือถือหรือเลือกรูปแทนได้');
      }
      return false;
    }

    const attempts: MediaStreamConstraints[] = [
      {
        audio: false,
        video: {
          facingMode: { exact: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
      },
      {
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
      },
      {
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
      },
      { audio: false, video: true },
    ];

    let stream: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastError = err;
        if (err instanceof Error && err.name === 'NotAllowedError') {
          break;
        }
      }
    }

    if (!stream) {
      const msg =
        lastError instanceof Error && lastError.name === 'NotAllowedError'
          ? 'ไม่ได้รับอนุญาตใช้กล้อง กรุณาอนุญาตที่แถบ URL'
          : 'เปิดกล้องไม่สำเร็จ ลองตรวจสอบสิทธิ์หรือใช้ปุ่มเลือกรูปแทน';
      setCameraError(msg);
      stopCamera();
      return false;
    }

    await attachStream(stream);
    return true;
  }, [attachStream, stopCamera]);

  useEffect(() => {
    if (forceRelease && cameraActive) {
      stopCamera();
    }
  }, [forceRelease, cameraActive, stopCamera]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      void clearOcrMemory();
    };
  }, []);

  return {
    videoRef,
    cameraActive,
    cameraError,
    isInsecureContext,
    liveCameraSupported,
    torchSupported,
    torchOn,
    torchUnavailable,
    toggleTorch,
    zoomSupported,
    zoomLevel,
    cycleZoom,
    startCamera,
    stopCamera,
  };
}
