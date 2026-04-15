'use client';

import { useState, useMemo } from 'react';
import { useFirebase } from '@/firebase';
import { useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionErrorFallback } from '@/app/proveedores/components/shared/SectionErrorFallback';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FileText, Plus, Upload, CalendarClock } from 'lucide-react';
import { QuoteForm } from '@/app/proveedores/components/shared/QuoteForm';
import { CsvImportDialog } from '@/app/proveedores/components/shared/CsvImportDialog';

// ─── Types ────────────────────────────────────────────────────────────────────

interface SupplierPriceDoc {
  id: string;
  quoteId: string;
  supplierId: string;
  supplierName: string;
  catalogItemId: string;
  catalogItemName: string;
  pricePerUnit: number;
  unit: string;
  validUntil?: string;
  notes?: string;
  enteredAt: string;
  enteredBy: string;
}

interface QuoteGroup {
  quoteId: string;
  supplierName: string;
  quoteDate: string; // max enteredAt in group
  itemCount: number;
  totalPrecios: number;
  validUntil?: string;
  rows: SupplierPriceDoc[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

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

function groupByQuote(docs: SupplierPriceDoc[]): QuoteGroup[] {
  const map = new Map<string, SupplierPriceDoc[]>();
  for (const doc of docs) {
    const arr = map.get(doc.quoteId) ?? [];
    arr.push(doc);
    map.set(doc.quoteId, arr);
  }

  const groups: QuoteGroup[] = [];
  map.forEach((rows, quoteId) => {
    const quoteDate = rows.reduce((best, r) => (r.enteredAt > best ? r.enteredAt : best), rows[0].enteredAt);
    const totalPrecios = rows.reduce((sum, r) => sum + (r.pricePerUnit ?? 0), 0);
    // validUntil — use the one from any row (they're all the same in a batch)
    const validUntil = rows.find((r) => r.validUntil)?.validUntil;
    groups.push({
      quoteId,
      supplierName: rows[0].supplierName,
      quoteDate,
      itemCount: rows.length,
      totalPrecios,
      validUntil,
      rows,
    });
  });

  // Sort by quoteDate desc (most recent quote first)
  groups.sort((a, b) => (a.quoteDate > b.quoteDate ? -1 : 1));
  return groups;
}

// ─── Skeleton cards ────────────────────────────────────────────────────────────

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

// ─── Quote Detail Dialog ──────────────────────────────────────────────────────

interface QuoteDetailDialogProps {
  group: QuoteGroup | null;
  onClose: () => void;
}

function QuoteDetailDialog({ group, onClose }: QuoteDetailDialogProps) {
  if (!group) return null;

  return (
    <Dialog open={!!group} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cotización — {group.supplierName}</DialogTitle>
          <DialogDescription>
            {formatDate(group.quoteDate)}
            {group.validUntil && ` · Válida hasta ${formatDate(group.validUntil)}`}
            {' · '}{group.itemCount} {group.itemCount === 1 ? 'producto' : 'productos'}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border mt-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead>Unidad</TableHead>
                <TableHead className="text-right">Precio / unidad</TableHead>
                <TableHead>Notas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{row.catalogItemName}</TableCell>
                  <TableCell>{row.unit}</TableCell>
                  <TableCell className="text-right">{formatCurrency(row.pricePerUnit)}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {row.notes || <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
              {/* Total row */}
              <TableRow className="border-t font-semibold bg-muted/30">
                <TableCell colSpan={2}>Total precios</TableCell>
                <TableCell className="text-right">{formatCurrency(group.totalPrecios)}</TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Quote Card ───────────────────────────────────────────────────────────────

interface QuoteCardProps {
  group: QuoteGroup;
  onClick: () => void;
}

function QuoteCard({ group, onClick }: QuoteCardProps) {
  const isExpired = group.validUntil && group.validUntil < new Date().toISOString().slice(0, 10);
  const isSoonExpiring =
    !isExpired &&
    group.validUntil &&
    group.validUntil <= (() => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      return d.toISOString().slice(0, 10);
    })();

  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border p-4 text-left w-full hover:bg-muted/40 transition-colors space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Supplier name */}
      <p className="font-semibold text-sm leading-tight truncate">{group.supplierName}</p>

      {/* Date */}
      <p className="text-xs text-muted-foreground">{formatDate(group.quoteDate)}</p>

      {/* Badges */}
      <div className="flex flex-wrap gap-1.5 items-center">
        <Badge variant="secondary" className="text-xs">
          {group.itemCount} {group.itemCount === 1 ? 'producto' : 'productos'}
        </Badge>
        {group.validUntil && (
          <Badge
            variant="outline"
            className={`text-xs gap-1 ${
              isExpired
                ? 'text-destructive border-destructive/40'
                : isSoonExpiring
                ? 'text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950 dark:border-amber-700 dark:text-amber-300'
                : 'text-muted-foreground'
            }`}
          >
            <CalendarClock className="h-3 w-3" />
            {isExpired ? 'Vencida' : `Válida hasta ${formatDate(group.validUntil)}`}
          </Badge>
        )}
      </div>

      {/* Aggregate */}
      <p className="text-sm font-medium">
        Total precios:{' '}
        <span className="text-foreground">{formatCurrency(group.totalPrecios)}</span>
      </p>
    </button>
  );
}

// ─── CotizacionesTab ──────────────────────────────────────────────────────────

export function CotizacionesTab() {
  const { firestore } = useFirebase();

  // ── Dialog state ──────────────────────────────────────────────────────────
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const [csvDialogOpen, setCsvDialogOpen] = useState(false);
  const [detailGroup, setDetailGroup] = useState<QuoteGroup | null>(null);

  // ── Pagination ────────────────────────────────────────────────────────────
  // Simple limit-based pagination; cursor-based can come later
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);

  // ── Query ─────────────────────────────────────────────────────────────────
  const pricesQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collection(firestore, 'supplierPrices'),
            orderBy('enteredAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, pageLimit],
  );

  const { data: rawPrices, isLoading } = useCollection<SupplierPriceDoc>(pricesQuery);

  // ── Group client-side by quoteId ──────────────────────────────────────────
  const quoteGroups = useMemo(() => {
    if (!rawPrices) return [];
    return groupByQuote(rawPrices as SupplierPriceDoc[]);
  }, [rawPrices]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleQuoteSaved = () => setQuoteDialogOpen(false);
  const handleCsvImported = () => setCsvDialogOpen(false);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Cotizaciones</h2>
          <p className="text-sm text-muted-foreground">
            Historial de precios recibidos de proveedores.
          </p>
        </div>
        {/* Toolbar — only shown when there IS data */}
        {!isLoading && quoteGroups.length > 0 && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setCsvDialogOpen(true)}>
              <Upload className="h-4 w-4 mr-1" />
              Importar CSV
            </Button>
            <Button size="sm" onClick={() => setQuoteDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-1" />
              Nueva cotización
            </Button>
          </div>
        )}
      </div>

      {/* Content */}
      <ErrorBoundary fallback={<SectionErrorFallback section="las cotizaciones" />}>
        {isLoading ? (
          <SkeletonCards />
        ) : quoteGroups.length === 0 ? (
          /* ── Empty state ── */
          <div className="flex flex-col items-center">
            <EmptyState
              icon={FileText}
              title="No hay cotizaciones"
              description="Registra los precios de tus proveedores para comparar y generar órdenes de compra."
              action={{ label: 'Nueva cotización', onClick: () => setQuoteDialogOpen(true) }}
            />
            <Button
              variant="outline"
              size="sm"
              className="-mt-4"
              onClick={() => setCsvDialogOpen(true)}
            >
              <Upload className="h-4 w-4 mr-1" />
              Importar CSV
            </Button>
          </div>
        ) : (
          /* ── Grid ── */
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {quoteGroups.map((group) => (
                <QuoteCard
                  key={group.quoteId}
                  group={group}
                  onClick={() => setDetailGroup(group)}
                />
              ))}
            </div>

            {/* Load more */}
            {rawPrices && rawPrices.length >= pageLimit && (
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

      {/* ── New Quote Dialog ── */}
      <Dialog open={quoteDialogOpen} onOpenChange={setQuoteDialogOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nueva cotización</DialogTitle>
            <DialogDescription>
              Ingresa los precios por producto para este proveedor.
            </DialogDescription>
          </DialogHeader>
          <QuoteForm
            onSaved={handleQuoteSaved}
            onCancel={() => setQuoteDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* ── CSV Import Dialog ── */}
      <CsvImportDialog
        open={csvDialogOpen}
        onOpenChange={setCsvDialogOpen}
        onImported={handleCsvImported}
      />

      {/* ── Quote Detail Dialog ── */}
      <QuoteDetailDialog
        group={detailGroup}
        onClose={() => setDetailGroup(null)}
      />
    </div>
  );
}
