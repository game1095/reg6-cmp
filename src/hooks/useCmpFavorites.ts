import { useCallback, useState } from 'react';
import { CMP_META } from '../lib/masterData';

const SERVICE_FAV_KEY = 'cmp_fav_services_v1';
const BOX_FAV_KEY = 'cmp_fav_boxes_v1';

const VALID_SERVICE_IDS = new Set(CMP_META.services.map((s) => s.id));
const VALID_BOX_IDS = new Set(CMP_META.boxes.map((b) => b.id));

function readValidIds(storageKey: string, validSet: Set<string>): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((id): id is string => typeof id === 'string' && validSet.has(id))),
    );
  } catch {
    return [];
  }
}

function writeIds(storageKey: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

/**
 * Stores ONLY non-personal CMP catalog IDs (service_no / box_id) as user favorites.
 * Zero customer/shipment/PII data is ever stored.
 */
export function useCmpFavorites() {
  const [favoriteServiceIds, setFavoriteServiceIds] = useState<string[]>(() =>
    readValidIds(SERVICE_FAV_KEY, VALID_SERVICE_IDS),
  );
  const [favoriteBoxIds, setFavoriteBoxIds] = useState<string[]>(() =>
    readValidIds(BOX_FAV_KEY, VALID_BOX_IDS),
  );

  const toggleFavoriteService = useCallback((serviceId: string) => {
    if (!VALID_SERVICE_IDS.has(serviceId)) return;
    setFavoriteServiceIds((prev) => {
      const next = prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [serviceId, ...prev];
      writeIds(SERVICE_FAV_KEY, next);
      return next;
    });
  }, []);

  const toggleFavoriteBox = useCallback((boxId: string) => {
    if (!VALID_BOX_IDS.has(boxId)) return;
    setFavoriteBoxIds((prev) => {
      const next = prev.includes(boxId)
        ? prev.filter((id) => id !== boxId)
        : [boxId, ...prev];
      writeIds(BOX_FAV_KEY, next);
      return next;
    });
  }, []);

  return {
    favoriteServiceIds,
    favoriteBoxIds,
    toggleFavoriteService,
    toggleFavoriteBox,
  };
}

