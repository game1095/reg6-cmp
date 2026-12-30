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

/**
 * Shared rear-camera hook for mobile & desktop scanning components.
 * - Locks strictly to the rear camera (`environment`), preferring 1920x1440 with fallback
 * - Applies `focusMode: 'continuous'` and `exposureMode: 'continuous'` when supported
 * - Supports optional subtle optical/digital zoom (1.0x / 1.25x / 1.5x) for sharper macro focus
 * - Supports Android torch/flashlight control
 * - Guarantees clean hardware track release + OCR Worker memory zero-fill on stop/unmount
 */
export function useRearCamera(options?: UseRearCameraOptions) {
  const forceRelease = options?.forceRelease ?? false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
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
    setTorchOn(false);
    setTorchSupported(false);
    setZoomSupported(false);
    setZoomLevel(1);
    setCameraActive(false);
    // Memory Hygiene: zero-fill temporary Worker buffers when closing the camera
    void clearOcrMemory();
  }, []);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  }, [torchOn]);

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

    streamRef.current = stream;
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
      try {
        const caps = videoTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
        setTorchSupported(Boolean(caps.torch));

        const advanced: Record<string, unknown> = {};
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          advanced.focusMode = 'continuous';
        }
        if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
          advanced.exposureMode = 'continuous';
        }
        if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' && caps.zoom.max >= 1.25) {
          zoomRangeRef.current = { min: caps.zoom.min, max: caps.zoom.max };
          setZoomSupported(true);
          setZoomLevel(1);
        } else {
          setZoomSupported(false);
          setZoomLevel(1);
        }

        if (Object.keys(advanced).length > 0) {
          await videoTrack
            .applyConstraints({ advanced: [advanced as MediaTrackConstraintSet] })
            .catch(() => {});
        }
      } catch {
        setTorchSupported(false);
        setZoomSupported(false);
      }
    }

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        // Ignore autoplay promise interruption during rapid unmount
      }
    }
    setCameraActive(true);
    return true;
  }, [stopCamera]);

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
    toggleTorch,
    zoomSupported,
    zoomLevel,
    cycleZoom,
    startCamera,
    stopCamera,
  };
}
