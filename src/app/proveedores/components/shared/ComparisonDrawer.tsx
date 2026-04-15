'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  collectionGroup,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useFirebase } from '@/firebase';
import { usePriceHistory } from '@/app/proveedores/components/hooks/usePriceHistory';
import {
  getLatestPriceBySupplier,
  isQuoteExpired,
} from '@/lib/price-utils';
import type { CatalogItem, SupplierPrice } from '@/lib/types';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { Building2, ShoppingCart, TrendingDown } from 'lucide-react';

const TrendSparkline = dynamic(
  () => import('./TrendSparkline').then((m) => m.TrendSparkline),
  { ssr: false },
);

interface Props {
  catalogItem: CatalogItem | null;
  open: boolean;
  onClose: () => void;
  onAddToOrder?: (catalogItemId: string) => void;
  currentIngredientCost?: number;
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(n);
}

function formatDate(iso: string): string {
  try {
    return format(parseISO(iso), 'd MMM yyyy', { locale: es });
  } catch {
    return iso;
  }
}

const DrawerErrorFallback = () => (
  <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-8 text-center text-sm text-destructive">
    Ocurrió un error al cargar la comparación. Cierra e intenta de nuevo.
  </div>
);

export function ComparisonDrawer({
  catalogItem,
  open,
  onClose,
  onAddToOrder,
  currentIngredientCost,
}: Props) {
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="sm:max-w-lg w-full overflow-y-auto p-0"
      >
        <ErrorBoundary fallback={<DrawerErrorFallback />}>
          {open && catalogItem ? (
            <DrawerBody
              catalogItem={catalogItem}
              onClose={onClose}
              onAddToOrder={onAddToOrder}
              currentIngredientCost={currentIngredientCost}
            />
          ) : null}
        </ErrorBoundary>
      </SheetContent>
    </Sheet>
  );
}

interface DrawerBodyProps {
  catalogItem: CatalogItem;
  onClose: () => void;
  onAddToOrder?: (catalogItemId: string) => void;
  currentIngredientCost?: number;
}

function DrawerBody({
  catalogItem,
  onClose,
  onAddToOrder,
  currentIngredientCost,
}: DrawerBodyProps) {
  const { data: pricesData, isLoading } = usePriceHistory(
    catalogItem.id ?? null,
  );
  const prices = useMemo<SupplierPrice[]>(
    () => (pricesData ?? []) as SupplierPrice[],
    [pricesData],
  );

  // Group latest-per-supplier, split expired vs active
  const { activeSorted, expiredSorted, best } = useMemo(() => {
    const latestMap = getLatestPriceBySupplier(prices);
    const latest = [...latestMap.values()];
    const now = new Date();
    const active = latest
      .filter((p) => !isQuoteExpired(p, now))
      .sort((a, b) => a.pricePerUnit - b.pricePerUnit);
    const expired = latest
      .filter((p) => isQuoteExpired(p, now))
      .sort((a, b) => a.pricePerUnit - b.pricePerUnit);
    return {
      activeSorted: active,
      expiredSorted: expired,
      best: active[0],
    };
  }, [prices]);

  const savings =
    currentIngredientCost !== undefined && best
      ? currentIngredientCost - best.pricePerUnit
      : undefined;

  // Kitchens impact query
  const [kitchenCount, setKitchenCount] = useState<number | null>(null);
  const { firestore } = useFirebase();

  useEffect(() => {
    let cancelled = false;
    if (!firestore || !catalogItem.id) {
      setKitchenCount(null);
      return;
    }
    (async () => {
      try {
        const q = query(
          collectionGroup(firestore, 'ingredients'),
          where('catalogItemId', '==', catalogItem.id),
        );
        const snap = await getDocs(q);
        const companies = new Set<string>();
        snap.forEach((doc) => {
          const data = doc.data() as { companyId?: string };
          // Fallback: derive companyId from path segments
          // /companies/{companyId}/ingredients/{id}
          const pathParts = doc.ref.path.split('/');
          const companyId =
            data.companyId ??
            (pathParts[0] === 'companies' ? pathParts[1] : undefined);
          if (companyId) companies.add(companyId);
        });
        if (!cancelled) setKitchenCount(companies.size);
      } catch (err) {
        console.error('[ComparisonDrawer] kitchen count failed', err);
        if (!cancelled) setKitchenCount(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firestore, catalogItem.id]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <SheetHeader className="px-6 pt-6 pb-4 border-b">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {catalogItem.category}
        </p>
        <SheetTitle className="text-xl leading-tight pr-8">
          {catalogItem.name}
        </SheetTitle>
        <SheetDescription>Comparar proveedores</SheetDescription>
      </SheetHeader>

      {/* Summary strip */}
      <div className="grid grid-cols-3 gap-px bg-border">
        <SummaryCell
          label="Actual"
          value={
            currentIngredientCost !== undefined
              ? formatCurrency(currentIngredientCost)
              : '—'
          }
        />
        <SummaryCell
          label="Mejor"
          value={best ? formatCurrency(best.pricePerUnit) : '—'}
        />
        <SummaryCell
          label="Ahorro"
          value={
            savings !== undefined && savings > 0
              ? formatCurrency(savings)
              : savings !== undefined && savings <= 0
                ? formatCurrency(0)
                : '—'
          }
          emphasis={savings !== undefined && savings > 0}
        />
      </div>

      {/* Body */}
      <div className="flex-1 px-6 py-4 space-y-5">
        {/* Trend */}
        {isLoading ? (
          <Skeleton className="h-[110px] w-full" />
        ) : prices.length >= 2 ? (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-2">
              Histórico de precios
            </p>
            <TrendSparkline prices={prices} />
          </div>
        ) : null}

        {/* Supplier list */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Proveedores ({activeSorted.length + expiredSorted.length})
          </p>

          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : activeSorted.length === 0 && expiredSorted.length === 0 ? (
            <div className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Aún no hay cotizaciones para este producto.
            </div>
          ) : (
            <div className="space-y-2">
              {activeSorted.map((p) => (
                <SupplierRow
                  key={p.id ?? `${p.supplierId}-${p.enteredAt}`}
                  price={p}
                  isBest={best ? p.id === best.id : false}
                  onAddToOrder={
                    onAddToOrder && best && p.id === best.id
                      ? () => {
                          if (catalogItem.id) {
                            onAddToOrder(catalogItem.id);
                            onClose();
                          }
                        }
                      : undefined
                  }
                />
              ))}

              {expiredSorted.length > 0 && (
                <>
                  <p className="text-xs text-muted-foreground pt-2">
                    Cotizaciones expiradas
                  </p>
                  {expiredSorted.map((p) => (
                    <SupplierRow
                      key={p.id ?? `${p.supplierId}-${p.enteredAt}`}
                      price={p}
                      isBest={false}
                      expired
                    />
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer impact */}
      <div className="border-t px-6 py-3 text-xs text-muted-foreground flex items-center gap-2">
        <Building2 className="h-3.5 w-3.5" />
        {kitchenCount === null
          ? 'Calculando cocinas…'
          : kitchenCount === 0
            ? 'Sin cocinas ligadas'
            : `Ligado a ${kitchenCount} ${kitchenCount === 1 ? 'cocina' : 'cocinas'}`}
      </div>
    </div>
  );
}

// ─── Subcomponents ───────────────────────────────────────────────────────────

interface SummaryCellProps {
  label: string;
  value: string;
  emphasis?: boolean;
}

function SummaryCell({ label, value, emphasis }: SummaryCellProps) {
  return (
    <div className="bg-muted/40 px-3 py-3 flex flex-col items-center justify-center gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span
        className={`text-sm font-semibold ${
          emphasis ? 'text-emerald-600 dark:text-emerald-400' : ''
        }`}
      >
        {value}
      </span>
    </div>
  );
}

interface SupplierRowProps {
  price: SupplierPrice;
  isBest: boolean;
  expired?: boolean;
  onAddToOrder?: () => void;
}

function SupplierRow({
  price,
  isBest,
  expired = false,
  onAddToOrder,
}: SupplierRowProps) {
  return (
    <div
      className={`rounded-md border p-3 transition-colors ${
        isBest
          ? 'border-emerald-500/70 bg-emerald-50/50 dark:bg-emerald-950/20'
          : expired
            ? 'opacity-60 bg-muted/20'
            : 'bg-background'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-medium truncate">
              {price.supplierName}
            </p>
            {isBest && (
              <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] px-1.5 py-0 h-4 gap-0.5">
                <TrendingDown className="h-3 w-3" />
                MEJOR PRECIO
              </Badge>
            )}
            {expired && (
              <Badge
                variant="outline"
                className="text-[10px] px-1.5 py-0 h-4 text-muted-foreground"
              >
                expirada
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {formatCurrency(price.pricePerUnit)} / {price.unit} ·{' '}
            {formatDate(price.enteredAt)}
            {price.validUntil ? ` · vence ${formatDate(price.validUntil)}` : ''}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p className="text-sm font-semibold">
            {formatCurrency(price.pricePerUnit)}
          </p>
          {onAddToOrder && (
            <Button
              size="sm"
              className="mt-2 h-7 text-xs"
              onClick={onAddToOrder}
            >
              <ShoppingCart className="h-3 w-3 mr-1" />
              Agregar a orden
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
