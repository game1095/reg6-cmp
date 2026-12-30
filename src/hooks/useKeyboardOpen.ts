import { useEffect, useState } from 'react';

/**
 * Detects when a mobile soft keyboard is actively open so fixed bottom action bars
 * can smoothly switch to in-flow layout without ever hiding navigation permanently.
 *
 * Handles Android Chrome (`interactive-widget=resizes-content`) where both `innerHeight`
 * and `visualViewport.height` shrink together, AND handles dismissing the keyboard via
 * the Android Back/Down key while an `<input>` still retains focus.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let baselineHeight = window.visualViewport?.height ?? window.innerHeight;
    let lastWidth = window.innerWidth;

    const isTextField = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'file', 'button', 'submit', 'range'].includes(type);
      }
      return false;
    };

    const syncViewport = () => {
      if (window.innerWidth >= 1024) {
        setKeyboardOpen(false);
        return;
      }

      const currW = window.innerWidth;
      const currH = window.visualViewport?.height ?? window.innerHeight;

      // Reset baseline on orientation change or significant width change
      if (Math.abs(currW - lastWidth) > 40) {
        lastWidth = currW;
        baselineHeight = currH;
        setKeyboardOpen(false);
        return;
      }

      // Track the tallest seen viewport height (e.g. when mobile address bar collapses)
      if (currH > baselineHeight) {
        baselineHeight = currH;
      }

      const shrunkBy = baselineHeight - currH;
      if (shrunkBy > 120) {
        setKeyboardOpen(true);
      } else if (shrunkBy < 90) {
        // Keyboard closed — restore fixed bar immediately even if input still has focus
        setKeyboardOpen(false);
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 1024) return;
      if (!isTextField(e.target)) return;
      // Only check real viewport shrinkage after keyboard animation starts (never trap on desktop/external KB)
      window.setTimeout(syncViewport, 180);
    };

    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isTextField(document.activeElement)) {
          setKeyboardOpen(false);
        } else {
          syncViewport();
        }
      }, 120);
    };

    const handleVisibility = () => {
      if (document.hidden) setKeyboardOpen(false);
    };

    const vv = window.visualViewport;
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    vv?.addEventListener('resize', syncViewport);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      vv?.removeEventListener('resize', syncViewport);
    };
  }, []);

  return keyboardOpen;
}
