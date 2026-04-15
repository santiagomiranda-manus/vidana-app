'use client';

import { TrendingDown } from 'lucide-react';
import type { RecipeCostBreakdown } from '../hooks/useOptimalRecipeCosts';

const MXN = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
});

interface RecipeSavingsStripProps {
  breakdown: RecipeCostBreakdown | undefined;
}

export function RecipeSavingsStrip({ breakdown }: RecipeSavingsStripProps) {
  if (!breakdown || breakdown.savings <= 0) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-2 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
      <TrendingDown className="h-3.5 w-3.5 shrink-0" />
      <span className="font-mono leading-tight">
        Actual {MXN.format(breakdown.current)} · Óptimo {MXN.format(breakdown.optimal)} · Ahorro{' '}
        <span className="font-semibold">{MXN.format(breakdown.savings)}</span>
      </span>
    </div>
  );
}
