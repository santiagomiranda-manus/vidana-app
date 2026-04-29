'use client';

/**
 * Shared client-side helpers for the /prospectos UI:
 *
 * - SavedFilter definitions (F2): pure predicates over a Prospect, also
 *   take the current user's uid so "Mis prospectos" works without prop
 *   drilling.
 * - useDensity (V3): localStorage-backed density toggle (compact / cozy /
 *   comfortable). Cozy is the default — matches what the kanban + lista
 *   shipped with.
 * - daysInStage (I2 / V2): single source of truth for "days since the
 *   prospect entered its current stage", with a sensible fallback to
 *   createdAt for pre-existing rows that don't have stageEnteredAt set.
 *
 * Intentionally no React component exports here — keep it data-only so
 * the file is cheap to import from anywhere.
 */

import { useEffect, useState } from 'react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Prospect } from '@/lib/types';

// ─── F2 saved filters ────────────────────────────────────────────────────

export type SavedFilterId =
  | 'all'
  | 'comedor_si'
  | 'sin_contactar_30d'
  | 'con_email_real'
  | 'mis_prospectos'
  | 'esta_semana';

export interface SavedFilterDef {
  id: SavedFilterId;
  label: string;
  /** Predicate. `currentUid` is undefined when no user is loaded yet. */
  test: (p: Prospect, currentUid?: string) => boolean;
}

const ROLE_WORDS = /^(director|directora|direcci[oó]n|gerente|gerencia|jefe|jefa|conmutador|recursos|atenci[oó]n|ventas|servicios|administraci[oó]n|operaciones|investigaci[oó]n|subdirecci[oó]n|delegaci[oó]n|coordinaci[oó]n|oficial|secretari[oa]|titular)/i;

/** A "real" contact email is one that's actually filled in (not a placeholder). */
function hasRealEmail(p: Prospect): boolean {
  return !!p.contacts?.some(c => {
    const e = c.email?.trim();
    if (!e) return false;
    // Drop the "(formato: ...)" templated placeholders that the sheet importer
    // sometimes leaves behind.
    if (e.startsWith('(') || e.toLowerCase().includes('formato')) return false;
    return /@/.test(e);
  });
}

export const SAVED_FILTERS: readonly SavedFilterDef[] = [
  {
    id: 'all',
    label: 'Todos',
    test: () => true,
  },
  {
    id: 'comedor_si',
    label: 'Comedor confirmado',
    test: (p) => p.hasCanteen === 'yes',
  },
  {
    id: 'sin_contactar_30d',
    label: 'Sin contactar > 30d',
    test: (p) => {
      if (p.stage !== 'cold' || !p.last_activity_at) return false;
      try {
        return differenceInCalendarDays(new Date(), parseISO(p.last_activity_at)) >= 30;
      } catch {
        return false;
      }
    },
  },
  {
    id: 'con_email_real',
    label: 'Con email real',
    test: hasRealEmail,
  },
  {
    id: 'mis_prospectos',
    label: 'Mis prospectos',
    test: (p, uid) => !!uid && p.assignedTo === uid,
  },
  {
    id: 'esta_semana',
    label: 'Esta semana',
    test: (p) => {
      if (!p.last_activity_at) return false;
      try {
        return differenceInCalendarDays(new Date(), parseISO(p.last_activity_at)) <= 7;
      } catch {
        return false;
      }
    },
  },
] as const;

export function findSavedFilter(id: SavedFilterId): SavedFilterDef {
  return SAVED_FILTERS.find(f => f.id === id) ?? SAVED_FILTERS[0];
}

// Re-export so consumers can normalize role-words consistently.
export { ROLE_WORDS };

// ─── V3 density toggle ───────────────────────────────────────────────────

export type Density = 'compact' | 'cozy' | 'comfortable';

const DENSITY_KEY = 'vidana.crm.density';
const DEFAULT_DENSITY: Density = 'cozy';

function readStoredDensity(): Density {
  if (typeof window === 'undefined') return DEFAULT_DENSITY;
  try {
    const v = window.localStorage.getItem(DENSITY_KEY);
    if (v === 'compact' || v === 'cozy' || v === 'comfortable') return v;
  } catch {
    // Storage blocked (Safari private mode, etc.) — fall through.
  }
  return DEFAULT_DENSITY;
}

/** Persist the user's density preference; falls back to in-memory only. */
export function useDensity(): [Density, (d: Density) => void] {
  const [density, setDensityState] = useState<Density>(DEFAULT_DENSITY);

  // Hydrate from localStorage on mount (avoids SSR mismatch).
  useEffect(() => {
    setDensityState(readStoredDensity());
  }, []);

  const setDensity = (d: Density) => {
    setDensityState(d);
    if (typeof window !== 'undefined') {
      try { window.localStorage.setItem(DENSITY_KEY, d); } catch { /* noop */ }
    }
  };

  return [density, setDensity];
}

/** Tailwind paddings keyed by density — used by kanban cards + lista rows. */
export const densityPadding: Record<Density, { card: string; row: string }> = {
  compact:     { card: 'px-2 py-1',   row: 'py-1.5' },
  cozy:        { card: 'px-2 py-1.5', row: 'py-2' },
  comfortable: { card: 'px-3 py-2.5', row: 'py-3' },
};

// ─── I2 / V2 time-in-stage ───────────────────────────────────────────────

/** Days the prospect has been in its current stage. Falls back to createdAt. */
export function daysInStage(p: Prospect): number | null {
  const anchor = p.stageEnteredAt ?? p.createdAt;
  if (!anchor) return null;
  try {
    return differenceInCalendarDays(new Date(), parseISO(anchor));
  } catch {
    return null;
  }
}

/** "Stale" = ≥30 days in current active stage. Closed stages never count. */
export function isProspectStale(p: Prospect): boolean {
  if (p.stage === 'closed_won' || p.stage === 'closed_lost') return false;
  const d = daysInStage(p);
  return d !== null && d >= 30;
}
