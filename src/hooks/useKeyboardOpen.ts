import { useEffect, useState } from 'react';

/**
 * Detects when an Android soft keyboard is likely open (either via visualViewport shrink
 * or focus inside a text input/textarea) so secondary sticky bottom bars can yield space.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isTextField = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'file', 'button', 'submit'].includes(type);
      }
      return false;
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (isTextField(e.target) && window.innerWidth < 1024) {
        setKeyboardOpen(true);
      }
    };

    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isTextField(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 120);
    };

    const vv = window.visualViewport;
    const handleViewportResize = () => {
      if (!vv || window.innerWidth >= 1024) {
        setKeyboardOpen(false);
        return;
      }
      const heightRatio = vv.height / window.innerHeight;
      if (heightRatio < 0.78) {
        setKeyboardOpen(true);
      } else if (!isTextField(document.activeElement)) {
        setKeyboardOpen(false);
      }
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    vv?.addEventListener('resize', handleViewportResize);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      vv?.removeEventListener('resize', handleViewportResize);
    };
  }, []);

  return keyboardOpen;
}

