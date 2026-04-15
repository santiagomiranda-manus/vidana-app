'use client';

import { useMemo, useState } from 'react';
import {
  collection,
  doc,
  query,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import { ChevronLeft, Loader2, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { useUserProfile } from '@/context/user-profile-context';
import { useToast } from '@/hooks/use-toast';
import { isAdminRole } from '@/lib/constants';
import { useBestPrices } from '../hooks/useBestPrices';
import { usePOCart } from '../hooks/usePOCart';
import {
  groupByBestSupplier,
  type CartLine,
} from '@/lib/price-utils';
import type {
  CatalogItem,
  Company,
  PurchaseOrder,
  PurchaseOrderItem,
} from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

interface POBuilderProps {
  onBack: () => void;
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function POBuilder({ onBack }: POBuilderProps) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { userProfile } = useUserProfile();
  const { toast } = useToast();
  const cart = usePOCart();

  const isAdmin = isAdminRole(userProfile?.role);

  // ─── Companies (cocinas) ────────────────────────────────────────────────────
  const companiesQuery = useMemoFirebase(
    () =>
      firestore && isAdmin
        ? query(collection(firestore, 'companies'), orderBy('name'))
        : null,
    [firestore, isAdmin],
  );
  const { data: companies } = useCollection<Company>(companiesQuery);

  const defaultCompanyId = useMemo(() => {
    if (userProfile?.companyId) return userProfile.companyId;
    if (companies && companies.length > 0) return companies[0].id;
    return '';
  }, [userProfile?.companyId, companies]);

  const [selectedCocinaId, setSelectedCocinaId] = useState<string>('');
  const effectiveCocinaId = selectedCocinaId || defaultCompanyId;

  const selectedCompanyName = useMemo(() => {
    if (!isAdmin) return undefined;
    return companies?.find((c) => c.id === effectiveCocinaId)?.name;
  }, [companies, effectiveCocinaId, isAdmin]);

  // ─── Catalog items ──────────────────────────────────────────────────────────
  const catalogQuery = useMemoFirebase(
    () =>
      firestore
        ? query(collection(firestore, 'catalogItems'), orderBy('name'))
        : null,
    [firestore],
  );
  const { data: catalogItems } = useCollection<CatalogItem>(catalogQuery);

  const catalogById = useMemo(() => {
    const m = new Map<string, CatalogItem>();
    for (const it of catalogItems ?? []) {
      if (it.id) m.set(it.id, it);
    }
    return m;
  }, [catalogItems]);

  // ─── Best prices ────────────────────────────────────────────────────────────
  const cartIds = useMemo(() => Array.from(cart.cart.keys()), [cart.cart]);
  const { data: bestPrices, isLoading: pricesLoading } = useBestPrices(cartIds);

  // ─── Build cart lines & groups ──────────────────────────────────────────────
  const cartLines: CartLine[] = useMemo(
    () =>
      Array.from(cart.cart.entries()).map(([catalogItemId, quantity]) => ({
        catalogItemId,
        quantity,
      })),
    [cart.cart],
  );

  const missingQuotes = useMemo(() => {
    return cartLines.filter((l) => !bestPrices.get(l.catalogItemId));
  }, [cartLines, bestPrices]);

  const groups = useMemo(
    () => groupByBestSupplier(cartLines, bestPrices),
    [cartLines, bestPrices],
  );

  const grandTotal = useMemo(
    () => groups.reduce((sum, g) => sum + g.total, 0),
    [groups],
  );

  const totalItemsInGroups = useMemo(
    () => groups.reduce((sum, g) => sum + g.lines.reduce((s, l) => s + l.quantity, 0), 0),
    [groups],
  );

  const [creating, setCreating] = useState(false);

  // ─── Create ─────────────────────────────────────────────────────────────────
  async function handleCreate() {
    if (!firestore || !user || !effectiveCocinaId) return;
    if (groups.length === 0) return;
    setCreating(true);
    try {
      const batch = writeBatch(firestore);
      const nowIso = new Date().toISOString();

      for (const g of groups) {
        const poCol = collection(
          firestore,
          `companies/${effectiveCocinaId}/purchaseOrders`,
        );
        const poRef = doc(poCol);

        const items: PurchaseOrderItem[] = g.lines.map((ln) => ({
          ingredientId: '',
          ingredientName: ln.catalogItemName,
          quantity: ln.quantity,
          unitCost: ln.unitCost,
          received: false,
          catalogItemId: ln.catalogItemId,
          supplierPriceId: ln.supplierPriceId,
        }));

        const po: Omit<PurchaseOrder, 'id'> = {
          supplierId: g.supplierId,
          supplierName: g.supplierName,
          items,
          status: 'draft',
          totalCost: g.total,
          createdAt: nowIso,
          createdBy: user.uid,
          companyId: effectiveCocinaId,
        };

        batch.set(poRef, po);
      }

      await batch.commit();

      toast({
        title: `${groups.length} ${groups.length === 1 ? 'orden creada' : 'órdenes creadas'}`,
        description: `Borradores guardados en ${selectedCompanyName ?? 'la cocina'}.`,
      });
      cart.clear();
      onBack();
    } catch (err) {
      console.error('[POBuilder] create failed', err);
      toast({
        title: 'Error al crear órdenes',
        description: 'Intenta de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setCreating(false);
    }
  }

  // ─── Empty state ────────────────────────────────────────────────────────────
  if (cart.totalItems === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed py-16 text-center">
        <ShoppingCart className="h-10 w-10 text-muted-foreground" />
        <p className="text-sm font-medium">Tu orden está vacía</p>
        <p className="text-xs text-muted-foreground">
          Agrega productos del catálogo para empezar.
        </p>
        <Button variant="outline" onClick={onBack} className="mt-2">
          <ChevronLeft className="mr-1 h-4 w-4" />
          Volver
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="h-8 w-8"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div>
          <h2 className="text-base font-semibold">Nueva orden</h2>
          <p className="text-xs text-muted-foreground">
            Revisa las agrupaciones por mejor proveedor antes de crear.
          </p>
        </div>
      </div>

      {/* Cocina selector */}
      <Card>
        <CardContent className="pt-4">
          <div className="space-y-1">
            <Label>Cocina destino</Label>
            {isAdmin ? (
              <Select
                value={effectiveCocinaId}
                onValueChange={setSelectedCocinaId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona una cocina" />
                </SelectTrigger>
                <SelectContent>
                  {(companies ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={userProfile?.companyId ?? ''}
                readOnly
                disabled
                className="bg-muted"
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* Missing quotes warning */}
      {missingQuotes.length > 0 && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardHeader className="pb-2">
            <p className="text-sm font-semibold text-destructive">
              Sin cotización ({missingQuotes.length})
            </p>
          </CardHeader>
          <CardContent className="space-y-2 pb-4">
            <p className="text-xs text-muted-foreground">
              Estos ítems no tienen precio vigente y se excluirán de la orden.
            </p>
            <ul className="space-y-1 text-sm">
              {missingQuotes.map((l) => {
                const item = catalogById.get(l.catalogItemId);
                return (
                  <li
                    key={l.catalogItemId}
                    className="flex items-center justify-between gap-2 rounded border bg-background px-3 py-2"
                  >
                    <span className="truncate">
                      {item?.name ?? l.catalogItemId}{' '}
                      <span className="text-xs text-muted-foreground">
                        × {l.quantity}
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => cart.remove(l.catalogItemId)}
                      title="Quitar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Loading */}
      {pricesLoading && (
        <div className="space-y-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {/* Groups */}
      {!pricesLoading &&
        groups.map((g) => {
          const itemCount = g.lines.length;
          return (
            <Card key={g.supplierId}>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <p className="text-sm font-semibold">{g.supplierName}</p>
                  <p className="text-xs text-muted-foreground">
                    {itemCount} {itemCount === 1 ? 'ítem' : 'ítems'}
                  </p>
                </div>
                <p className="font-mono text-sm font-semibold">
                  {formatCurrency(g.total)}
                </p>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="divide-y">
                  {g.lines.map((ln) => {
                    const item = catalogById.get(ln.catalogItemId);
                    const name = item?.name ?? ln.catalogItemName;
                    return (
                      <div
                        key={ln.catalogItemId}
                        className="flex items-center gap-3 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{name}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatCurrency(ln.unitCost)} / {ln.unit}
                          </p>
                        </div>
                        {/* Qty stepper */}
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() =>
                              cart.setQty(ln.catalogItemId, ln.quantity - 1)
                            }
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Input
                            type="number"
                            min={0}
                            value={ln.quantity}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (!Number.isFinite(n)) return;
                              cart.setQty(ln.catalogItemId, n);
                            }}
                            className="h-7 w-16 text-center font-mono"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() =>
                              cart.setQty(ln.catalogItemId, ln.quantity + 1)
                            }
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                        <div className="w-24 text-right font-mono text-sm">
                          {formatCurrency(ln.subtotal)}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => cart.remove(ln.catalogItemId)}
                          title="Eliminar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          );
        })}

      {/* Footer totals */}
      {groups.length > 0 && (
        <Card className="bg-foreground text-background">
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] uppercase opacity-60">Total</p>
              <p className="font-mono text-xl font-bold">
                {formatCurrency(grandTotal)}
              </p>
              <p className="text-xs opacity-70">
                {groups.length} {groups.length === 1 ? 'orden' : 'órdenes'} ·{' '}
                {totalItemsInGroups} items
              </p>
            </div>
            <Button
              variant="secondary"
              size="lg"
              disabled={creating || !effectiveCocinaId || groups.length === 0}
              onClick={handleCreate}
            >
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Crear {groups.length}{' '}
              {groups.length === 1 ? 'orden' : 'órdenes'}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
