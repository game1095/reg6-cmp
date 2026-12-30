import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export type ThemeMode = 'light' | 'dark';

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

const THEME_COLOR_MAP: Record<ThemeMode, string> = {
  light: '#F6F6F8',
  dark: '#010101',
};

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', THEME_COLOR_MAP[theme]);
  }
}

/**
 * Samsung One UI 9 Theme Hook (Zero-History: strictly in-memory React state, zero persistent storage).
 * Defaults to OS prefers-color-scheme and follows OS changes until the user manually toggles.
 * Animates manual theme switches using a GPU-accelerated circular View Transition reveal from the
 * switch button origin, with a synchronized cross-fade fallback for unsupported browsers.
 */
export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [hasManualOverride, setHasManualOverride] = useState(false);
  const themeRef = useRef<ThemeMode>(theme);
  const activeVtCountRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);

  themeRef.current = theme;

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    if (hasManualOverride || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setTheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [hasManualOverride]);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
      }
    };
  }, []);

  const toggleTheme = useCallback((origin?: ThemeTransitionOrigin) => {
    const nextTheme: ThemeMode = themeRef.current === 'dark' ? 'light' : 'dark';
    setHasManualOverride(true);

    if (typeof document === 'undefined' || typeof window === 'undefined') {
      setTheme(nextTheme);
      return;
    }

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    if (prefersReducedMotion) {
      applyThemeToDom(nextTheme);
      setTheme(nextTheme);
      return;
    }

    const doc = document as DocumentWithViewTransition;
    const root = document.documentElement;

    if (typeof doc.startViewTransition === 'function') {
      const x = origin?.x ?? window.innerWidth - 56;
      const y = origin?.y ?? 32;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );

      activeVtCountRef.current += 1;
      root.classList.add('theme-vt-active');

      const transition = doc.startViewTransition(() => {
        applyThemeToDom(nextTheme);
        flushSync(() => {
          setTheme(nextTheme);
        });
      });

      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 420,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            },
          );
        })
        .catch(() => {
          // Safe to ignore if a rapid second tap interrupts the current transition
        });

      transition.finished
        .catch(() => {})
        .finally(() => {
          activeVtCountRef.current = Math.max(0, activeVtCountRef.current - 1);
          if (activeVtCountRef.current === 0) {
            root.classList.remove('theme-vt-active');
          }
        });
      return;
    }

    // Fallback for browsers without View Transitions API: synchronized cross-fade
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
    }
    root.classList.add('theme-switching');
    applyThemeToDom(nextTheme);
    setTheme(nextTheme);
    fallbackTimerRef.current = window.setTimeout(() => {
      root.classList.remove('theme-switching');
      fallbackTimerRef.current = null;
    }, 280);
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    toggleTheme,
  };
}
