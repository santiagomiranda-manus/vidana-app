'use client';

/**
 * F2 — Saved filter chips row, shared between Pipeline + Lista.
 *
 * Single-select. Hides "Mis prospectos" when there's no signed-in user
 * (defensive — admin-tier gating already prevents anon access, but this
 * keeps the chip from rendering during the auth bootstrap flicker).
 */

import { SAVED_FILTERS, type SavedFilterId } from './prospect-ui-helpers';
import { cn } from '@/lib/utils';

interface FilterChipsBarProps {
  active: SavedFilterId;
  onChange: (id: SavedFilterId) => void;
  /** Counts per filter id (computed by parent against the loaded snapshot). */
  counts?: Partial<Record<SavedFilterId, number>>;
  /** When undefined, the "Mis prospectos" chip is hidden. */
  currentUid?: string;
}

export function FilterChipsBar({ active, onChange, counts, currentUid }: FilterChipsBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {SAVED_FILTERS.map((f) => {
        if (f.id === 'mis_prospectos' && !currentUid) return null;
        const isActive = active === f.id;
        const count = counts?.[f.id];
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => onChange(f.id)}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
              isActive
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-background hover:bg-muted text-muted-foreground hover:text-foreground border-border',
            )}
            aria-pressed={isActive}
          >
            <span>{f.label}</span>
            {typeof count === 'number' && (
              <span className={cn(
                'tabular-nums text-[10px]',
                isActive ? 'opacity-80' : 'opacity-60',
              )}>{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
