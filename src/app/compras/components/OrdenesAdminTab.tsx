'use client';

import { useMemo, useState } from 'react';
import { collection, collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertCircle, CheckCircle2, ClipboardList, Package } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { updateDocumentNonBlocking, addDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { canonicalStatus, statusBadge } from '@/app/proveedores/components/shared/po-status';
import { getStatusColors, getStatusLabel } from '@/lib/procurement';
import type { Company, OperationalCostCategory, PurchaseOrder, PurchaseRequest } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { PurchaseRequestDetailSheet } from './PurchaseRequestDetailSheet';
import { MarkPaidDialog } from './MarkPaidDialog';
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

function SkeletonRows({ cols = 7 }: { cols?: number }) {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={i}>
          {Array.from({ length: cols }).map((__, j) => (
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

function PRTableHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Cocina</TableHead>
        <TableHead>Título</TableHead>
        <TableHead>Proveedor</TableHead>
        <TableHead className="text-right">Total</TableHead>
        <TableHead>Estado</TableHead>
        <TableHead>Fecha</TableHead>
        <TableHead>Acciones</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function PRStatusBadge({ status }: { status: PurchaseRequest['status'] }) {
  const colors = getStatusColors(status);
  return (
    <Badge variant="outline" className={`${colors.text} ${colors.bg} ${colors.border}`}>
      <span className={`w-2 h-2 rounded-full ${colors.dot} mr-1.5`} />
      {getStatusLabel(status)}
    </Badge>
  );
}

interface SolicitudesSectionProps {
  companyNameById: Map<string, string>;
}

function SolicitudesSection({ companyNameById }: SolicitudesSectionProps) {
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [selectedPR, setSelectedPR] = useState<(PurchaseRequest & { id: string }) | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pendingPR, setPendingPR] = useState<(PurchaseRequest & { id: string }) | null>(null);
  const { user } = useUser();

  const prsQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collectionGroup(firestore, 'purchaseRequests'),
            orderBy('createdAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, pageLimit],
  );
  const { data: prs, isLoading, error } = useCollection<PurchaseRequest>(prsQuery);

  const validPRs = useMemo(
    () => (prs ?? []).filter((p): p is PurchaseRequest & { id: string } => !!p.id && !!p.companyId),
    [prs],
  );

  const handleConfirm = (costData: {
    category: OperationalCostCategory;
    description: string;
    amount: number;
    month: string;
  }) => {
    if (!firestore || !user || !pendingPR || pendingId) return;
    setPendingId(pendingPR.id);
    setDialogOpen(false);
    const prRef = doc(firestore, `companies/${pendingPR.companyId}/purchaseRequests/${pendingPR.id}`);
    const costsRef = collection(firestore, `companies/${pendingPR.companyId}/operationalCosts`);
    Promise.all([
      updateDocumentNonBlocking(prRef, { status: 'pagado', paidAt: new Date().toISOString() }),
      addDocumentNonBlocking(costsRef as any, {
        category: costData.category,
        description: costData.description,
        amount: costData.amount,
        month: costData.month,
        companyId: pendingPR.companyId,
        createdAt: new Date().toISOString(),
        createdBy: user.uid,
      } as any).then((ref) => {
        if (ref === null) throw new Error('No se pudo registrar el gasto');
        return ref;
      }),
    ])
      .then(() => {
        toast({ title: 'Marcada como pagada y gasto registrado', description: pendingPR.title });
        setSheetOpen(false);
        setSelectedPR(null);
      })
      .catch(() => toast({ title: 'Error al procesar', description: pendingPR.title, variant: 'destructive' }))
      .finally(() => { setPendingId(null); setPendingPR(null); });
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Solicitudes de compra</h2>
        <p className="text-sm text-muted-foreground">
          Todas las solicitudes generadas en todas las cocinas.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {('code' in error && error.code === 'failed-precondition')
              ? 'El índice de Firestore aún se está construyendo. Vuelve en unos minutos.'
              : `Error al cargar solicitudes: ${error.message}`}
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <PRTableHeader />
            <TableBody><SkeletonRows /></TableBody>
          </Table>
        </div>
      ) : validPRs.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Sin solicitudes aún"
          description="Las solicitudes generadas en Compras aparecerán aquí."
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <PRTableHeader />
              <TableBody>
                {validPRs.map((pr) => (
                  <TableRow
                    key={pr.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => { setSelectedPR(pr); setSheetOpen(true); }}
                  >
                    <TableCell className="font-medium">
                      {companyNameById.get(pr.companyId) ?? pr.companyId}
                    </TableCell>
                    <TableCell>{pr.title}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {pr.supplierName ?? '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold tabular-nums">
                      {formatCurrency(pr.totalAmount)}
                    </TableCell>
                    <TableCell><PRStatusBadge status={pr.status} /></TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {formatDate(pr.createdAt)}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {pr.status === 'aprobado' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => { setPendingPR(pr); setDialogOpen(true); }}
                          disabled={pendingId === pr.id}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          Marcar pagada
                        </Button>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {prs && prs.length >= pageLimit && (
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

      <PurchaseRequestDetailSheet
        pr={selectedPR}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        companyName={selectedPR ? (companyNameById.get(selectedPR.companyId) ?? selectedPR.companyId) : undefined}
        onMarkPaid={
          selectedPR?.status === 'aprobado'
            ? () => { setPendingPR(selectedPR!); setDialogOpen(true); }
            : undefined
        }
      />
      <MarkPaidDialog
        pr={pendingPR}
        companyName={pendingPR ? (companyNameById.get(pendingPR.companyId) ?? pendingPR.companyId) : ''}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setPendingPR(null);
        }}
        onConfirm={handleConfirm}
        isPending={pendingId !== null && pendingId === pendingPR?.id}
      />
    </div>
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

  const companyNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) {
      if (c.id) m.set(c.id, c.name);
    }
    return m;
  }, [companies]);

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
    <div className="space-y-8">
      <SolicitudesSection companyNameById={companyNameById} />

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
              {('code' in error && error.code === 'failed-precondition')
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
    </div>
  );
}
