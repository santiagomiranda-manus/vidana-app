'use client';

import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TrendingDown, TrendingUp, Minus, Plus, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CatalogItem, SupplierPrice } from '@/lib/types';

const currencyFormatter = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 2,
});

function formatCurrency(n: number): string {
  return currencyFormatter.format(n);
}

interface CatalogCardProps {
  item: CatalogItem;
  bestPrice?: SupplierPrice;
  mode: 'read' | 'add';
  quantity?: number;
  onQuantityChange?: (n: number) => void;
  onAdd?: () => void;
  onClick?: () => void;
  isInCart?: boolean;
  previousCost?: number;
}

function TrendIndicator({
  current,
  previous,
}: {
  current?: number;
  previous?: number;
}) {
  if (current == null || previous == null) return null;
  const diff = current - previous;
  const pct = previous !== 0 ? (diff / previous) * 100 : 0;
  if (Math.abs(pct) < 0.5) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Minus className="h-3 w-3" />
        Igual
      </span>
    );
  }
  if (diff < 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-green-600 dark:text-green-500">
        <TrendingDown className="h-3 w-3" />
        {Math.abs(pct).toFixed(1)}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-500">
      <TrendingUp className="h-3 w-3" />
      {pct.toFixed(1)}%
    </span>
  );
}

function CatalogCardBase({
  item,
  bestPrice,
  mode,
  quantity = 1,
  onQuantityChange,
  onAdd,
  onClick,
  isInCart = false,
  previousCost,
}: CatalogCardProps) {
  const handleCardClick = (e: React.MouseEvent) => {
    // Ignore clicks originating in the interactive footer (stepper/add button)
    const target = e.target as HTMLElement;
    if (target.closest('[data-card-action]')) return;
    onClick?.();
  };

  const stepperClamp = (n: number) => Math.max(1, Math.min(9999, Math.floor(n)));

  return (
    <Card
      onClick={handleCardClick}
      className={cn(
        'group flex cursor-pointer flex-col gap-3 p-4 transition-all hover:shadow-md',
        isInCart && 'border-green-500 ring-1 ring-green-500/30 dark:border-green-500',
      )}
    >
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {item.category}
        </span>
        <h3 className="line-clamp-2 text-sm font-bold leading-tight">{item.name}</h3>
      </div>

      <div className="flex flex-col gap-1">
        {bestPrice ? (
          <>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold tabular-nums">
                {formatCurrency(bestPrice.pricePerUnit)}
              </span>
              <span className="text-xs text-muted-foreground">
                /{bestPrice.unit} · {bestPrice.supplierName}
              </span>
            </div>
            <TrendIndicator current={bestPrice.pricePerUnit} previous={previousCost} />
          </>
        ) : (
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-sm italic text-muted-foreground">
              Sin cotización
            </span>
            <span className="text-xs text-muted-foreground">/{item.canonicalUnit}</span>
          </div>
        )}
      </div>

      {mode === 'add' && (
        <div
          data-card-action
          className="mt-auto flex items-center gap-2 pt-1"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center rounded-md border">
            <button
              type="button"
              aria-label="Disminuir cantidad"
              className="flex h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              disabled={quantity <= 1}
              onClick={() => onQuantityChange?.(stepperClamp(quantity - 1))}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-8 text-center font-mono text-sm tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Aumentar cantidad"
              className="flex h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => onQuantityChange?.(stepperClamp(quantity + 1))}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            variant={isInCart ? 'outline' : 'default'}
            disabled={!bestPrice}
            className={cn(
              'flex-1',
              isInCart && 'border-green-500 text-green-700 hover:bg-green-50 dark:text-green-500 dark:hover:bg-green-950',
            )}
            onClick={() => onAdd?.()}
          >
            {isInCart ? (
              <>
                <Check className="mr-1 h-3.5 w-3.5" />
                Agregado
              </>
            ) : (
              <>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Agregar
              </>
            )}
          </Button>
        </div>
      )}
    </Card>
  );
}

export const CatalogCard = React.memo(CatalogCardBase);
CatalogCard.displayName = 'CatalogCard';
