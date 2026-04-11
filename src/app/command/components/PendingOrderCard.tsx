'use client';

import { useState, useEffect, type FC } from 'react';
import { type Consumption } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Clock, CheckCircle2, Loader2, Circle, CheckCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PendingOrderCardProps {
  order: Consumption;
  onComplete: () => Promise<void>;
  onToggleItem: (itemKey: string, completed: boolean) => Promise<void>;
}

type Urgency = 'green' | 'amber' | 'red';

const urgencyCardStyles: Record<Urgency, string> = {
  green: 'border-green-500 bg-green-50 dark:bg-green-950/20',
  amber: 'border-amber-500 bg-amber-50 dark:bg-amber-950/20',
  red:   'border-red-500 bg-red-50 dark:bg-red-950/20',
};

const urgencyTimeStyles: Record<Urgency, string> = {
  green: 'text-green-700 dark:text-green-400',
  amber: 'text-amber-700 dark:text-amber-400',
  red:   'text-red-700 dark:text-red-400',
};

export const PendingOrderCard: FC<PendingOrderCardProps> = ({ order, onComplete, onToggleItem }) => {
  const [elapsedMin, setElapsedMin] = useState<number>(0);
  const [completing, setCompleting] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  useEffect(() => {
    const compute = () => {
      const diff = Date.now() - new Date(order.timestamp).getTime();
      setElapsedMin(Math.floor(diff / 60000));
    };
    compute();
    const interval = setInterval(compute, 30000);
    return () => clearInterval(interval);
  }, [order.timestamp]);

  const urgency: Urgency = elapsedMin < 5 ? 'green' : elapsedMin < 10 ? 'amber' : 'red';
  const hasItems = order.items && order.items.length > 0;

  // Track which items are completed
  const completedItems = order.completedItems ?? {};
  const itemKeys = (order.items ?? []).map((item, idx) => `${item.itemId}_${idx}`);
  const allItemsCompleted = hasItems && itemKeys.length > 0 && itemKeys.every(key => completedItems[key]);
  const completedCount = itemKeys.filter(key => completedItems[key]).length;

  const handleComplete = async () => {
    setCompleting(true);
    try {
      await onComplete();
    } finally {
      setCompleting(false);
    }
  };

  const handleToggleItem = async (itemKey: string) => {
    setTogglingKey(itemKey);
    try {
      await onToggleItem(itemKey, !completedItems[itemKey]);
    } finally {
      setTogglingKey(null);
    }
  };

  return (
    <Card
      className={cn(
        'shadow-card hover:shadow-card-hover transition-shadow flex flex-col border-2',
        urgencyCardStyles[urgency],
        urgency === 'red' && 'animate-pulse'
      )}
    >
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-lg leading-tight">{order.name}</CardTitle>
          <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
            {order.source === 'portal' && (
              <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full">Portal</span>
            )}
            {order.orderNumber && (
              <span className="text-xs font-mono text-muted-foreground">
                #{order.orderNumber}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <p className="text-sm text-muted-foreground font-mono">#{order.employeeNumber}</p>
          {order.source === 'portal' && order.orderType === 'take_away' && (
            <span className="bg-amber-100 text-amber-700 text-xs px-2 py-0.5 rounded-full">Para llevar</span>
          )}
          {order.source === 'portal' && order.orderType === 'eat_in' && (
            <span className="bg-green-100 text-green-700 text-xs px-2 py-0.5 rounded-full">Comer aqui</span>
          )}
        </div>
        {order.scheduledFor && (
          <p className="text-xs text-indigo-700 dark:text-indigo-400 font-medium">
            Programado: {new Date(order.scheduledFor).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col flex-1 gap-3">
        {/* Items list with checkboxes */}
        {hasItems ? (
          <ul className="space-y-0.5 flex-1">
            {(order.items ?? []).map((item, idx) => {
              const itemKey = `${item.itemId}_${idx}`;
              const isCompleted = !!completedItems[itemKey];
              const isToggling = togglingKey === itemKey;

              return (
                <li key={itemKey}>
                  <button
                    type="button"
                    onClick={() => handleToggleItem(itemKey)}
                    disabled={isToggling}
                    className={cn(
                      'w-full flex items-start gap-2.5 py-2 px-2 -mx-2 rounded-lg transition-all text-left',
                      'hover:bg-black/5 active:scale-[0.98]',
                      isCompleted && 'opacity-50'
                    )}
                  >
                    {/* Checkbox icon */}
                    <div className="shrink-0 mt-0.5">
                      {isToggling ? (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      ) : isCompleted ? (
                        <CheckCircle className="h-4 w-4 text-green-600" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground/50" />
                      )}
                    </div>

                    {/* Item details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-baseline gap-2">
                        <span className={cn('text-sm font-medium', isCompleted && 'line-through')}>{item.name}</span>
                        <span className="text-muted-foreground font-mono text-xs shrink-0">x{item.quantity}</span>
                      </div>
                      {order.selectedModifiers?.[item.itemId] && order.selectedModifiers[item.itemId].length > 0 && (
                        <p className={cn('text-xs text-purple-700 dark:text-purple-400', isCompleted && 'line-through')}>
                          + {order.selectedModifiers[item.itemId].join(', ')}
                        </p>
                      )}
                      {order.specialInstructions?.[item.itemId] && (
                        <p className={cn('text-xs text-orange-700 dark:text-orange-400 italic', isCompleted && 'line-through')}>
                          &quot;{order.specialInstructions[item.itemId]}&quot;
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground italic flex-1">
            Consumo sin detalle de item
          </p>
        )}

        {/* Progress indicator */}
        {hasItems && itemKeys.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 bg-black/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-green-500 rounded-full transition-all duration-300"
                style={{ width: `${(completedCount / itemKeys.length) * 100}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground font-mono shrink-0">
              {completedCount}/{itemKeys.length}
            </span>
          </div>
        )}

        {/* Customer note */}
        {order.customerNote && (
          <p className="text-xs text-muted-foreground bg-background/60 rounded px-2 py-1 border">
            {order.customerNote}
          </p>
        )}

        {/* Time elapsed */}
        <div className={cn('flex items-center gap-1.5 text-xs font-medium', urgencyTimeStyles[urgency])}>
          <Clock className="h-3.5 w-3.5" />
          <span>hace {elapsedMin} min</span>
        </div>

        {/* Complete button — enabled when all items are checked (or no items) */}
        <Button
          size="sm"
          className={cn(
            'w-full text-white transition-all',
            allItemsCompleted || !hasItems
              ? 'bg-green-600 hover:bg-green-700'
              : 'bg-muted-foreground/30 hover:bg-muted-foreground/40'
          )}
          onClick={handleComplete}
          disabled={completing || (hasItems && !allItemsCompleted)}
        >
          {completing ? (
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
          ) : (
            <CheckCircle2 className="h-4 w-4 mr-2" />
          )}
          {allItemsCompleted || !hasItems ? 'Completar orden' : `${completedCount}/${itemKeys.length} listos`}
        </Button>
      </CardContent>
    </Card>
  );
};
