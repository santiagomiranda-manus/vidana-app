'use client';

/**
 * V3 — Compact / Cozy / Comfortable density toggle.
 *
 * Tiny segmented control. The wiring lives in `prospect-ui-helpers`
 * (`useDensity`); this component is just the UI for it.
 */

import { Rows2, Rows3, Rows4 } from 'lucide-react';
import type { Density } from './prospect-ui-helpers';
import { cn } from '@/lib/utils';

interface DensityToggleProps {
  density: Density;
  onChange: (d: Density) => void;
}

const OPTIONS: { id: Density; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'compact',     label: 'Compacto',    icon: Rows4 },
  { id: 'cozy',        label: 'Cómodo',      icon: Rows3 },
  { id: 'comfortable', label: 'Espacioso',   icon: Rows2 },
];

export function DensityToggle({ density, onChange }: DensityToggleProps) {
  return (
    <div className="inline-flex rounded-md border bg-background p-0.5" role="radiogroup" aria-label="Densidad">
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const isActive = density === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onChange(id)}
            title={label}
            className={cn(
              'inline-flex items-center justify-center h-6 w-7 rounded transition-colors',
              isActive
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <Icon className="h-3 w-3" />
          </button>
        );
      })}
    </div>
  );
}
