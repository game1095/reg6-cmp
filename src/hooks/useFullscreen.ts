import { useCallback, useEffect, useState } from 'react';

interface WebkitDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const mqFullscreen = window.matchMedia?.('(display-mode: fullscreen)')?.matches;
  const iosStandalone = Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return Boolean(mqStandalone || mqFullscreen || iosStandalone);
}

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenApiSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  const el = document.documentElement as WebkitHTMLElement;
  const enabled = Boolean(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true);
  return (
    enabled &&
    (typeof el.requestFullscreen === 'function' ||
      typeof el.webkitRequestFullscreen === 'function')
  );
}

/**
 * Fullscreen toggle hook for Android Chrome / Edge / Samsung Internet / Desktop browsers.
 * Automatically hides the toggle when already running as an installed standalone PWA.
 */
export function useFullscreen() {
  const [isStandalone, setIsStandalone] = useState<boolean>(() => checkStandalone());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getFullscreenElement()));
  const [apiSupported] = useState<boolean>(() => isFullscreenApiSupported());

  useEffect(() => {
    const sync = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
      setIsStandalone(checkStandalone());
    };

    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    const mq = window.matchMedia?.('(display-mode: standalone)');
    mq?.addEventListener?.('change', sync);

    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
      mq?.removeEventListener?.('change', sync);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as WebkitDocument;
    const el = document.documentElement as WebkitHTMLElement;

    try {
      if (getFullscreenElement()) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (typeof el.requestFullscreen === 'function') {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          await el.webkitRequestFullscreen();
        }
      }
    } catch {
      // Ignore user rejection or unsupported device restriction
    }
  }, []);

  return {
    isStandalone,
    isFullscreen,
    canToggle: apiSupported && !isStandalone,
    toggleFullscreen,
  };
}

