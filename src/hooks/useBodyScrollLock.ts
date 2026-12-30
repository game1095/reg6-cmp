import { useEffect } from 'react';

let activeLockCount = 0;
let savedBodyOverflow = '';

/**
 * Reference-counted background body scroll lock for modals & bottom sheets.
 * Prevents background page scroll-chaining on Android while safely supporting nested modals
 * (e.g. BarcodeScannerModal opened on top of ItemEditorModal).
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;

    if (activeLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeLockCount++;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }
    };
  }, [locked]);
}

