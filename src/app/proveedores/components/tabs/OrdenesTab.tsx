'use client';

import { useMemo, useState } from 'react';
import { collection, doc, orderBy, query, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { FileDown, Inbox, Send, CheckCircle2, Eye } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { useUserProfile } from '@/context/user-profile-context';
import { useToast } from '@/hooks/use-toast';
import { isAdminRole } from '@/lib/constants';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import type { Company, PurchaseOrder, Supplier } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { EmptyState } from '@/components/ui/empty-state';
import { POSendDialog } from '@/app/proveedores/components/shared/POSendDialog';
import { SectionErrorFallback } from '@/app/proveedores/components/shared/SectionErrorFallback';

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
    return format(new Date(iso), "d MMM yyyy, HH:mm", { locale: es });
  } catch {
    return iso;
  }
}

// Normalize legacy Spanish values to the new English lifecycle for UI decisions.
type CanonicalStatus = 'draft' | 'sent' | 'confirmed' | 'received' | 'cancelled';

function canonicalStatus(status: PurchaseOrder['status']): CanonicalStatus {
  switch (status) {
    case 'borrador':
      return 'draft';
    case 'enviado':
      return 'sent';
    case 'recibido':
      return 'received';
    case 'draft':
    case 'sent':
    case 'confirmed':
    case 'received':
    case 'cancelled':
      return status;
    default:
      return 'draft';
  }
}

function statusLabel(s: CanonicalStatus): string {
  switch (s) {
    case 'draft':
      return 'Borrador';
    case 'sent':
      return 'Enviada';
    case 'confirmed':
      return 'Confirmada';
    case 'received':
      return 'Recibida';
    case 'cancelled':
      return 'Cancelada';
  }
}

function statusBadge(s: CanonicalStatus): JSX.Element {
  switch (s) {
    case 'draft':
      return <Badge variant="secondary">{statusLabel(s)}</Badge>;
    case 'sent':
      return <Badge variant="default">{statusLabel(s)}</Badge>;
    case 'confirmed':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
          {statusLabel(s)}
        </Badge>
      );
    case 'received':
      return (
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          {statusLabel(s)}
        </Badge>
      );
    case 'cancelled':
      return <Badge variant="outline" className="text-muted-foreground">{statusLabel(s)}</Badge>;
  }
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonCards() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="rounded-lg border p-4 space-y-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

// ─── PO Detail Dialog ────────────────────────────────────────────────────────

interface POSimple extends PurchaseOrder {
  id: string;
}

function PODetailDialog({ po, onClose }: { po: POSimple | null; onClose: () => void }) {
  if (!po) return null;
  const s = canonicalStatus(po.status);
  return (
    <Dialog open={!!po} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Orden — {po.supplierName}</DialogTitle>
          <DialogDescription>
            {formatDate(po.createdAt)} · {po.items.length}{' '}
            {po.items.length === 1 ? 'ítem' : 'ítems'} · {statusLabel(s)}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border mt-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {po.items.map((it, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{it.ingredientName}</TableCell>
                  <TableCell className="text-right font-mono">{it.quantity}</TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(it.unitCost)}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(it.quantity * it.unitCost)}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="border-t font-semibold bg-muted/30">
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="text-right font-mono">
                  {formatCurrency(po.totalCost)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────────

interface POCardProps {
  po: POSimple;
  supplierHasEmail: boolean;
  onView: () => void;
  onSend: () => void;
  onDownload: () => void;
  onMarkReceived: () => void;
  isDownloading: boolean;
}

function POCard({
  po,
  supplierHasEmail,
  onView,
  onSend,
  onDownload,
  onMarkReceived,
  isDownloading,
}: POCardProps) {
  const s = canonicalStatus(po.status);
  const itemCount = po.items.length;

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm leading-tight truncate">
              {po.supplierName}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {formatDate(po.createdAt)}
            </p>
          </div>
          {statusBadge(s)}
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col gap-3 pb-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {itemCount} {itemCount === 1 ? 'ítem' : 'ítems'}
          </span>
          <span className="font-mono font-semibold">
            {formatCurrency(po.totalCost)}
          </span>
        </div>

        <div className="flex flex-wrap gap-2 mt-auto">
          <Button variant="outline" size="sm" onClick={onView}>
            <Eye className="h-3.5 w-3.5 mr-1" />
            Ver detalle
          </Button>

          {s === 'draft' && (
            supplierHasEmail ? (
              <Button size="sm" onClick={onSend}>
                <Send className="h-3.5 w-3.5 mr-1" />
                Enviar al proveedor
              </Button>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span>
                      <Button size="sm" disabled>
                        <Send className="h-3.5 w-3.5 mr-1" />
                        Enviar al proveedor
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>Falta email del proveedor</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )
          )}

          {(s === 'sent' || s === 'confirmed' || s === 'received') && (
            <Button
              variant="outline"
              size="sm"
              onClick={onDownload}
              disabled={isDownloading}
            >
              <FileDown className="h-3.5 w-3.5 mr-1" />
              {isDownloading ? 'Generando…' : 'Descargar PDF'}
            </Button>
          )}

          {(s === 'sent' || s === 'confirmed') && (
            <Button variant="secondary" size="sm" onClick={onMarkReceived}>
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
              Marcar recibida
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── OrdenesTab ──────────────────────────────────────────────────────────────

export function OrdenesTab() {
  const { firestore } = useFirebase();
  const { userProfile } = useUserProfile();
  const { toast } = useToast();
  const isAdmin = isAdminRole(userProfile?.role);

  // Companies (for admin selector)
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
    if (companies && companies.length > 0) return companies[0].id ?? '';
    return '';
  }, [userProfile?.companyId, companies]);

  const [selectedCocinaId, setSelectedCocinaId] = useState<string>('');
  const effectiveCocinaId = selectedCocinaId || defaultCompanyId;

  // Suppliers (for email lookup)
  const suppliersQuery = useMemoFirebase(
    () =>
      firestore
        ? query(collection(firestore, 'suppliers'), orderBy('name'))
        : null,
    [firestore],
  );
  const { data: suppliers } = useCollection<Supplier>(suppliersQuery);

  const supplierEmailById = useMemo(() => {
    const m = new Map<string, string | undefined>();
    for (const s of suppliers ?? []) {
      if (s.id) m.set(s.id, s.email);
    }
    return m;
  }, [suppliers]);

  // Pagination
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);

  // PO query
  const posQuery = useMemoFirebase(
    () =>
      firestore && effectiveCocinaId
        ? query(
            collection(firestore, `companies/${effectiveCocinaId}/purchaseOrders`),
            orderBy('createdAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, effectiveCocinaId, pageLimit],
  );
  const { data: pos, isLoading } = useCollection<PurchaseOrder>(posQuery);

  // Dialog state
  const [detailPO, setDetailPO] = useState<POSimple | null>(null);
  const [sendPO, setSendPO] = useState<POSimple | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const validPOs: POSimple[] = useMemo(
    () => (pos ?? []).filter((p): p is POSimple => !!p.id),
    [pos],
  );

  // Handlers
  const handleDownload = async (po: POSimple) => {
    if (!firestore) return;
    setDownloadingId(po.id);
    try {
      const { getDoc, doc: docRef } = await import('firebase/firestore');
      const [sSnap, cSnap] = await Promise.all([
        getDoc(docRef(firestore, `suppliers/${po.supplierId}`)),
        getDoc(docRef(firestore, `companies/${po.companyId}`)),
      ]);
      if (!sSnap.exists() || !cSnap.exists()) {
        throw new Error('Proveedor o cocina no encontrados');
      }
      const supplier = { id: sSnap.id, ...(sSnap.data() as Omit<Supplier, 'id'>) } as Supplier;
      const company = { id: cSnap.id, ...(cSnap.data() as Omit<Company, 'id'>) } as Company;
      const { generateOrderPDF, downloadBlob } = await import('@/lib/po-generators');
      const blob = generateOrderPDF({ po, supplier, company });
      const filename = `PO-${po.id.slice(0, 8)}-${supplier.name.replace(/\s+/g, '_')}.pdf`;
      downloadBlob(blob, filename);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ variant: 'destructive', title: 'Error al generar PDF', description: msg });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleMarkReceived = (po: POSimple) => {
    if (!firestore) return;
    const ref = doc(firestore, `companies/${po.companyId}/purchaseOrders/${po.id}`);
    updateDocumentNonBlocking(ref, {
      status: 'received',
      receivedAt: new Date().toISOString(),
    });
    toast({
      title: 'Orden marcada como recibida',
      description: `${po.supplierName}`,
    });
  };

  // ─── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Órdenes</h2>
          <p className="text-sm text-muted-foreground">
            Órdenes de compra generadas para los proveedores.
          </p>
        </div>
        <div className="w-full sm:w-64 space-y-1">
          <Label className="text-xs">Cocina</Label>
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
                  <SelectItem key={c.id} value={c.id ?? ''}>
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
      </div>

      {/* List */}
      <ErrorBoundary fallback={<SectionErrorFallback section="las órdenes" />}>
        {!effectiveCocinaId ? (
          <div className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            Selecciona una cocina para ver sus órdenes.
          </div>
        ) : isLoading ? (
          <SkeletonCards />
        ) : validPOs.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Aún no hay órdenes"
            description="Ve a Nueva orden para crear una."
          />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {validPOs.map((po) => {
                const email = supplierEmailById.get(po.supplierId);
                return (
                  <POCard
                    key={po.id}
                    po={po}
                    supplierHasEmail={!!email}
                    onView={() => setDetailPO(po)}
                    onSend={() => setSendPO(po)}
                    onDownload={() => handleDownload(po)}
                    onMarkReceived={() => handleMarkReceived(po)}
                    isDownloading={downloadingId === po.id}
                  />
                );
              })}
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
      </ErrorBoundary>

      {/* Detail Dialog */}
      <PODetailDialog po={detailPO} onClose={() => setDetailPO(null)} />

      {/* Send Dialog */}
      {sendPO && (
        <POSendDialog
          po={sendPO}
          open={!!sendPO}
          onClose={() => setSendPO(null)}
        />
      )}
    </div>
  );
}
