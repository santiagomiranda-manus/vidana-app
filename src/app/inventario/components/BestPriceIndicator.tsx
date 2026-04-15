'use client';

import { Button } from '@/components/ui/button';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { SupplierPrice } from '@/lib/types';

interface BestPriceIndicatorProps {
  currentCost: number;
  bestPrice: SupplierPrice | undefined;
  hasCatalogLink: boolean;
  onSwitchToBest?: () => void;
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(n);
}

export function BestPriceIndicator({
  currentCost,
  bestPrice,
  hasCatalogLink,
  onSwitchToBest,
}: BestPriceIndicatorProps) {
  if (!hasCatalogLink) {
    return null;
  }

  if (!bestPrice) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-muted text-muted-foreground">
        Sin cotizaciones
      </span>
    );
  }

  const best = bestPrice.pricePerUnit;
  const delta = best - currentCost;

  let icon: React.ReactNode;
  let colorCls = '';
  let trailing: React.ReactNode = null;

  if (best < currentCost) {
    icon = <TrendingDown className="h-3 w-3" />;
    colorCls = 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200';
    const savingsPct = currentCost > 0 ? Math.round((Math.abs(delta) / currentCost) * 100) : 0;
    trailing = (
      <span className="ml-1 text-[10px] opacity-80">(-{savingsPct}%)</span>
    );
  } else if (best > currentCost) {
    icon = <TrendingUp className="h-3 w-3" />;
    colorCls = 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200';
  } else {
    icon = <Minus className="h-3 w-3" />;
    colorCls = 'bg-muted text-muted-foreground';
  }

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${colorCls}`}
      >
        {icon}
        <span>
          Actual {formatCurrency(currentCost)} · Mejor {formatCurrency(best)}
        </span>
        {trailing}
      </span>
      {best < currentCost && onSwitchToBest ? (
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-2 text-[11px]"
          onClick={onSwitchToBest}
        >
          Cambiar a mejor precio
        </Button>
      ) : null}
    </div>
  );
}
