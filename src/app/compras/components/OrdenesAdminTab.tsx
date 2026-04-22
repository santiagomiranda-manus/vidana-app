'use client';

import { useMemo, useState } from 'react';
import { collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertCircle, CheckCircle2, Package } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { canonicalStatus, statusBadge } from '@/app/proveedores/components/shared/po-status';
import type { Company, PurchaseOrder } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const PAGE_SIZE = 25;

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(n);
}

function formatDate(iso: string): string {
  try {
    return format(new Date(iso), 'd MMM yyyy', { locale: es });
  } catch {
    return iso;
  }
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={i}>
          {Array.from({ length: 7 }).map((__, j) => (
            <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function POTableHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Cocina</TableHead>
        <TableHead>Proveedor</TableHead>
        <TableHead className="text-right">Ítems</TableHead>
        <TableHead className="text-right">Total</TableHead>
        <TableHead>Estado</TableHead>
        <TableHead>Fecha</TableHead>
        <TableHead>Acciones</TableHead>
      </TableRow>
    </TableHeader>
  );
}

interface Props {
  companies: Company[];
}

export function OrdenesAdminTab({ companies }: Props) {
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Build a companyId → name lookup from the already-loaded companies list.
  const companyNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) {
      if (c.id) m.set(c.id, c.name);
    }
    return m;
  }, [companies]);

  // Single collectionGroup query across all companies, newest first.
  const posQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collectionGroup(firestore, 'purchaseOrders'),
            orderBy('createdAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, pageLimit],
  );
  const { data: pos, isLoading, error } = useCollection<PurchaseOrder>(posQuery);

  const validPOs = useMemo(
    () => (pos ?? []).filter((p): p is PurchaseOrder & { id: string } => !!p.id && !!p.companyId),
    [pos],
  );

  const handleMarkPaid = (po: PurchaseOrder & { id: string }) => {
    if (!firestore || pendingId) return;
    setPendingId(po.id);
    // Write to the per-company subcollection path — that's where the doc lives.
    const ref = doc(firestore, `companies/${po.companyId}/purchaseOrders/${po.id}`);
    updateDocumentNonBlocking(ref, {
      status: 'paid',
      paidAt: new Date().toISOString(),
    })
      .then(() => toast({ title: 'Orden marcada como pagada', description: po.supplierName }))
      .catch(() => toast({ title: 'Error al marcar como pagada', description: po.supplierName, variant: 'destructive' }))
      .finally(() => setPendingId(null));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Órdenes de compra</h2>
        <p className="text-sm text-muted-foreground">
          Todas las órdenes generadas en todas las cocinas.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {error.code === 'failed-precondition'
              ? 'El índice de Firestore aún se está construyendo. Vuelve en unos minutos.'
              : `Error al cargar órdenes: ${error.message}`}
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <POTableHeader />
            <TableBody><SkeletonRows /></TableBody>
          </Table>
        </div>
      ) : validPOs.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Sin órdenes aún"
          description="Las órdenes generadas en Proveedores aparecerán aquí."
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <POTableHeader />
              <TableBody>
                {validPOs.map((po) => {
                  const s = canonicalStatus(po.status);
                  return (
                    <TableRow key={po.id}>
                      <TableCell className="font-medium">
                        {companyNameById.get(po.companyId) ?? po.companyId}
                      </TableCell>
                      <TableCell>{po.supplierName}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {po.items.length}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(po.totalCost)}
                      </TableCell>
                      <TableCell>{statusBadge(s)}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {formatDate(po.createdAt)}
                      </TableCell>
                      <TableCell>
                        {s === 'received' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => handleMarkPaid(po)}
                            disabled={pendingId === po.id}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                            Marcar pagada
                          </Button>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* pos (not validPOs) — validPOs may be shorter if legacy docs lack companyId */}
          {pos && pos.length >= pageLimit && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPageLimit((prev) => prev + PAGE_SIZE)}
              >
                Cargar más
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
