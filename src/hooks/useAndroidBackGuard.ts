import { useEffect, useRef } from 'react';

interface GuardEntry {
  token: string;
  onClose: () => void;
  closedByPopstate: boolean;
}

const activeGuards: GuardEntry[] = [];
let pendingBack: { token: string; timer: number } | null = null;
let globalListenerAttached = false;

function getHistoryToken(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window.history.state as { cmpModalToken?: string } | null)?.cmpModalToken;
}

function handleGlobalPopState() {
  const top = activeGuards[activeGuards.length - 1];
  if (!top) return;

  // Ignore popstate if the browser is still positioned on the topmost guard's entry
  if (getHistoryToken() === top.token) return;

  activeGuards.pop();
  top.closedByPopstate = true;
  top.onClose();
}

function ensureGlobalListener() {
  if (globalListenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  globalListenerAttached = true;
}

/**
 * Integrates with Android Back Gesture / browser Back button via History API.
 * Safe under React StrictMode double-mounting and nested modals: defers
 * programmatic `history.back()` by one macrotask so immediate remounts or
 * modal handoffs cancel and reuse the history entry without firing a phantom
 * `popstate` that would immediately close the newly opened modal.
 */
export function useAndroidBackGuard(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    ensureGlobalListener();

    let token: string;
    const currentStateToken = getHistoryToken();

    if (pendingBack && pendingBack.token === currentStateToken) {
      window.clearTimeout(pendingBack.timer);
      token = pendingBack.token;
      pendingBack = null;
    } else {
      token = `cmp-modal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      try {
        window.history.pushState({ cmpModalToken: token }, '');
      } catch {
        return;
      }
    }

    const entry: GuardEntry = {
      token,
      onClose: () => onCloseRef.current(),
      closedByPopstate: false,
    };
    activeGuards.push(entry);

    return () => {
      const idx = activeGuards.lastIndexOf(entry);
      if (idx >= 0) {
        activeGuards.splice(idx, 1);
      }

      if (!entry.closedByPopstate) {
        const expectedToken = entry.token;
        if (pendingBack) {
          window.clearTimeout(pendingBack.timer);
          pendingBack = null;
        }
        const timer = window.setTimeout(() => {
          pendingBack = null;
          if (getHistoryToken() === expectedToken) {
            try {
              window.history.back();
            } catch {
              // ignore history errors
            }
          }
        }, 0);
        pendingBack = { token: expectedToken, timer };
      }
    };
  }, [isOpen]);
}
