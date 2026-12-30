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

interface ImageCaptureLike {
  takePhoto?: (photoSettings?: Record<string, unknown>) => Promise<Blob>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// In-RAM only (never persisted): remember the discovered torch-capable primary rear lens
// across CameraScanner, SenderScannerModal, and BarcodeScannerModal within the same session.
let sharedTorchDeviceId: string | undefined;

function scoreRearCameraLabel(label: string): number {
  const l = label.toLowerCase();
  if (/front|user|selfie/.test(l)) return -100;
  let score = 0;
  if (/back|rear|environment/.test(l)) score += 20;
  // On Android Camera2, "camera2 0, facing back" is almost always the primary wide lens with LED flash
  if (/camera2\s*0\b|camera\s*0\b/.test(l)) score += 25;
  if (/wide|ultra|macro|tele|depth|ir\b|mono/.test(l)) score -= 12;
  return score;
}

async function applyTorchConstraint(track: MediaStreamTrack, next: boolean): Promise<boolean> {
  const caps = track.getCapabilities?.() as ExtendedMediaTrackCapabilities | undefined;
  const hasCap = Boolean(caps?.torch);

  // Strategy 1: Standard W3C advanced constraint (only trust silent success when caps.torch is true!)
  try {
    await track.applyConstraints({
      advanced: [{ torch: next } as MediaTrackConstraintSet],
    });
    const settings = track.getSettings?.() as ExtendedMediaTrackSettings | undefined;
    if (settings?.torch === next) return true;
    if (hasCap && settings?.torch === undefined) return true;
  } catch {
    // fall through
  }

  // Strategy 2: Top-level torch constraint (some Android Chrome/WebView builds)
  try {
    await track.applyConstraints({ torch: next } as MediaTrackConstraints);
    const settings = track.getSettings?.() as ExtendedMediaTrackSettings | undefined;
    if (settings?.torch === next) return true;
    if (hasCap && settings?.torch === undefined) return true;
  } catch {
    // fall through
  }

  return false;
}

/**
 * Shared rear-camera hook for mobile & desktop scanning components.
 * - Locks to the primary rear camera (`environment`) and remembers any torch-capable rear lens ID
 * - Properly releases Android Camera2 exclusive hardware before switching rear lenses for LED flash
 * - Never falsely reports torch=ON when W3C `advanced` silently no-ops on a non-torch lens
 * - Supports optional optical/digital zoom (1.0x / 1.25x / 1.5x)
 * - Guarantees clean hardware track release + OCR Worker memory zero-fill on stop/unmount
 */
export function useRearCamera(options?: UseRearCameraOptions) {
  const forceRelease = options?.forceRelease ?? false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef<string | undefined>(undefined);
  const preferredTorchDeviceIdRef = useRef<string | undefined>(sharedTorchDeviceId);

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

  const stopTracksOnly = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    stopTracksOnly();
    activeDeviceIdRef.current = undefined;
    setTorchOn(false);
    setTorchSupported(false);
    setTorchUnavailable(false);
    setZoomSupported(false);
    setZoomLevel(1);
    setCameraActive(false);
    void clearOcrMemory();
  }, [stopTracksOnly]);

  const attachStream = useCallback(async (stream: MediaStream, applyAutoFocus = true) => {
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
          if (activeDeviceIdRef.current) {
            preferredTorchDeviceIdRef.current = activeDeviceIdRef.current;
            sharedTorchDeviceId = activeDeviceIdRef.current;
          }
        }

        if (applyAutoFocus && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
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

  const openRearStreamByDeviceId = useCallback(async (deviceId?: string): Promise<MediaStream | null> => {
    const attempts: MediaStreamConstraints[] = deviceId
      ? [
          {
            audio: false,
            video: {
              deviceId: { exact: deviceId },
              width: { ideal: 1920 },
              height: { ideal: 1440 },
            },
          },
          {
            audio: false,
            video: { deviceId: { exact: deviceId } },
          },
        ]
      : [
          {
            audio: false,
            video: {
              facingMode: { exact: 'environment' },
              width: { ideal: 2560 },
              height: { ideal: 1920 },
            },
          },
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

    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        if (err instanceof Error && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }
    return null;
  }, []);

  const toggleTorch = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) {
      return { ok: false, reason: 'กรุณาเปิดกล้องก่อนเปิดแฟลช' };
    }
    const next = !torchOn;

    // 1) Try directly on active video track (only accepts genuine hardware torch activation)
    if (await applyTorchConstraint(track, next)) {
      setTorchOn(next);
      setTorchSupported(true);
      setTorchUnavailable(false);
      if (activeDeviceIdRef.current) {
        preferredTorchDeviceIdRef.current = activeDeviceIdRef.current;
        sharedTorchDeviceId = activeDeviceIdRef.current;
      }
      return { ok: true };
    }

    // 2) Android Multi-Camera Fix:
    // Release active stream FIRST so Android Camera2 frees exclusive hardware,
    // then probe each rear camera one-by-one to find the primary lens with `caps.torch === true`.
    if (next && navigator.mediaDevices?.enumerateDevices) {
      const prevDeviceId = activeDeviceIdRef.current;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const rearCandidates = devices
          .filter((d) => d.kind === 'videoinput' && d.deviceId && d.deviceId !== prevDeviceId)
          .map((d) => ({ device: d, score: scoreRearCameraLabel(d.label || '') }))
          .filter((x) => x.score >= 0)
          .sort((a, b) => b.score - a.score);

        if (rearCandidates.length > 0) {
          stopTracksOnly();
          await wait(120);

          let foundStream: MediaStream | null = null;
          for (const { device } of rearCandidates.slice(0, 4)) {
            let probeStream: MediaStream | null = null;
            try {
              probeStream = await openRearStreamByDeviceId(device.deviceId);
              if (!probeStream) continue;
              const probeTrack = probeStream.getVideoTracks()[0];
              await wait(120);
              const caps = probeTrack?.getCapabilities?.() as ExtendedMediaTrackCapabilities | undefined;
              if (caps?.torch) {
                foundStream = probeStream;
                preferredTorchDeviceIdRef.current = device.deviceId;
                sharedTorchDeviceId = device.deviceId;
                break;
              }
              probeStream.getTracks().forEach((t) => t.stop());
              await wait(80);
            } catch {
              probeStream?.getTracks().forEach((t) => t.stop());
            }
          }

          if (foundStream) {
            await attachStream(foundStream, false);
            await wait(150);
            const newTrack = foundStream.getVideoTracks()[0];
            if (newTrack && (await applyTorchConstraint(newTrack, true))) {
              setTorchOn(true);
              setTorchSupported(true);
              setTorchUnavailable(false);
              return { ok: true };
            }
          } else {
            // None of the other lenses exposed torch — restore original rear camera cleanly
            const restored = await openRearStreamByDeviceId(prevDeviceId);
            if (restored) {
              await attachStream(restored);
            }
          }
        }
      } catch {
        // Restore camera if probing failed unexpectedly
        if (!streamRef.current) {
          const restored = await openRearStreamByDeviceId(prevDeviceId).catch(() => null);
          if (restored) await attachStream(restored);
        }
      }
    }

    // 3) Turning off fallback: if turning off failed via applyConstraints, re-open track cleanly (guarantees LED off)
    if (!next) {
      const prevDeviceId = activeDeviceIdRef.current;
      stopTracksOnly();
      await wait(100);
      const restored = await openRearStreamByDeviceId(prevDeviceId).catch(() => null);
      if (restored) await attachStream(restored);
      setTorchOn(false);
      return { ok: true };
    }

    setTorchSupported(false);
    setTorchOn(false);
    setTorchUnavailable(true);
    return {
      ok: false,
      reason:
        'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการเปิดไฟฉายจากเว็บ (ต้องเปิดผ่าน HTTPS บน Android Chrome และใช้เลนส์หลังที่มีแฟลช)',
    };
  }, [attachStream, openRearStreamByDeviceId, stopTracksOnly, torchOn]);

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

  /**
   * Capture a full-sensor ISP-sharpened still photo strictly in RAM via Web ImageCapture API.
   * Much sharper than video preview frames on Android Chrome (never writes to device gallery).
   * Returns null if unsupported or timed out so callers seamlessly fall back to video burst.
   */
  const takeStillPhoto = useCallback(async (): Promise<ImageBitmap | null> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') return null;
    const ImageCaptureCtor = (
      window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }
    ).ImageCapture;
    if (!ImageCaptureCtor || typeof createImageBitmap !== 'function') return null;

    try {
      const capturer = new ImageCaptureCtor(track);
      if (typeof capturer.takePhoto !== 'function') return null;
      const blob = await Promise.race<Blob | null>([
        capturer.takePhoto().catch(() => null),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
      ]);
      if (!blob || blob.size < 1024) return null;
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }, []);

  /**
   * Trigger a quick hardware autofocus re-lock when user taps the camera viewfinder.
   */
  const triggerRefocus = useCallback(async (): Promise<boolean> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return false;
    const caps = track.getCapabilities?.() as ExtendedMediaTrackCapabilities | undefined;
    if (!Array.isArray(caps?.focusMode)) return false;
    try {
      if (caps.focusMode.includes('single-shot')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'single-shot' } as MediaTrackConstraintSet],
        });
        await wait(220);
      }
      if (caps.focusMode.includes('continuous')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
        });
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const startCamera = useCallback(async (): Promise<boolean> => {
    setCameraError('');
    stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setCameraError(
          'เปิดผ่าน HTTP จึงใช้กล้องสดไม่ได้ — ใช้ปุ่มถ่ายด้วยกล้องมือถือด้านล่าง หรือเปิดผ่าน HTTPS',
        );
      } else {
        setCameraError('เบราว์เซอร์ไม่รองรับกล้องสด ใช้ปุ่มถ่ายด้วยกล้องมือถือหรือเลือกรูปแทนได้');
      }
      return false;
    }

    let stream: MediaStream | null = null;
    let lastError: unknown = null;

    try {
      // If we already discovered the primary torch-capable rear lens earlier, open it directly!
      const knownTorchId = preferredTorchDeviceIdRef.current || sharedTorchDeviceId;
      if (knownTorchId) {
        stream = await openRearStreamByDeviceId(knownTorchId);
      }
      if (!stream) {
        stream = await openRearStreamByDeviceId();
      }
    } catch (err) {
      lastError = err;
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
  }, [attachStream, openRearStreamByDeviceId, stopCamera]);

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
    takeStillPhoto,
    triggerRefocus,
    startCamera,
    stopCamera,
  };
}
