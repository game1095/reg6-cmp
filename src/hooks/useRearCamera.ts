import { useCallback, useEffect, useRef, useState } from 'react';

interface UseRearCameraOptions {
  /** Automatically release the camera hardware whenever this becomes true */
  forceRelease?: boolean;
}

/**
 * Shared rear-camera hook for mobile & desktop scanning components.
 * Locks strictly to the rear camera (`environment`), prefers crisp 1920×1440 capture
 * with automatic fallback, supports Android torch/flashlight control, and guarantees
 * clean hardware track release on unmount.
 */
export function useRearCamera(options?: UseRearCameraOptions) {
  const forceRelease = options?.forceRelease ?? false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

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
    setCameraActive(false);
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
        const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
          torch?: boolean;
        };
        setTorchSupported(Boolean(caps.torch));
      } catch {
        setTorchSupported(false);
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
    startCamera,
    stopCamera,
  };
}
