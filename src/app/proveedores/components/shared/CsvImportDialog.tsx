'use client';

import { useState, useCallback, useRef } from 'react';
import Papa from 'papaparse';
import { collection, doc, addDoc, writeBatch } from 'firebase/firestore';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { query, orderBy } from 'firebase/firestore';
import { type CatalogItem, type StockUnit, type Supplier } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

// ─── Types ─────────────────────────────────────────────────────────────────────

const STOCK_UNITS: StockUnit[] = ['kg', 'L', 'pz', 'g', 'ml'];

type RowStatus = 'match' | 'create' | 'skip';

interface ParsedRow {
  /** stable key */
  id: string;
  rawSupplier: string;
  rawItem: string;
  rawUnit: string;
  rawPrice: string;
  rawValidUntil: string;
  rawNotes: string;

  /** resolved supplier */
  supplierStatus: RowStatus;
  matchedSupplierId: string | null;
  matchedSupplierName: string | null;

  /** resolved catalog item */
  itemStatus: RowStatus;
  matchedItemId: string | null;
  matchedItemName: string | null;
  matchedItemUnit: StockUnit | null;
  /** used only when creating new item */
  newItemCategory: string;

  priceValid: boolean;
  priceNum: number;
  unitMismatch: boolean;
}

export interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function normalize(s: string): string {
  return s.trim().toLowerCase();
}

function isValidPrice(s: string): boolean {
  const n = parseFloat(s.replace(',', '.'));
  return !isNaN(n) && n > 0;
}

function buildRows(
  data: Record<string, string>[],
  suppliers: (Supplier & { id: string })[],
  catalogItems: (CatalogItem & { id: string })[],
): ParsedRow[] {
  return data.map((raw) => {
    const rawSupplier = (raw['supplier'] ?? '').trim();
    const rawItem = (raw['item'] ?? '').trim();
    const rawUnit = (raw['unit'] ?? '').trim();
    const rawPrice = (raw['price'] ?? '').trim();
    const rawValidUntil = (raw['validuntil'] ?? raw['validUntil'] ?? '').trim();
    const rawNotes = (raw['notes'] ?? '').trim();

    // Supplier match
    const supplierMatch = suppliers.find(
      (s) => normalize(s.name) === normalize(rawSupplier),
    );
    const supplierStatus: RowStatus = supplierMatch ? 'match' : rawSupplier ? 'create' : 'skip';

    // Catalog item match
    const itemMatch = catalogItems.find(
      (i) => normalize(i.name) === normalize(rawItem),
    );
    const itemStatus: RowStatus = itemMatch ? 'match' : rawItem ? 'create' : 'skip';

    const matchedItemUnit = itemMatch ? itemMatch.canonicalUnit : null;
    const unitMismatch =
      !!itemMatch && !!rawUnit && normalize(rawUnit) !== normalize(itemMatch.canonicalUnit);

    const priceValid = isValidPrice(rawPrice);
    const priceNum = priceValid ? parseFloat(rawPrice.replace(',', '.')) : 0;

    return {
      id: crypto.randomUUID(),
      rawSupplier,
      rawItem,
      rawUnit,
      rawPrice,
      rawValidUntil,
      rawNotes,
      supplierStatus,
      matchedSupplierId: supplierMatch?.id ?? null,
      matchedSupplierName: supplierMatch?.name ?? null,
      itemStatus,
      matchedItemId: itemMatch?.id ?? null,
      matchedItemName: itemMatch?.name ?? null,
      matchedItemUnit,
      newItemCategory: 'Sin categoría',
      priceValid,
      priceNum,
      unitMismatch,
    };
  });
}

// ─── Step 1 ────────────────────────────────────────────────────────────────────

interface Step1Props {
  onParsed: (rows: ParsedRow[]) => void;
  suppliers: (Supplier & { id: string })[];
  catalogItems: (CatalogItem & { id: string })[];
}

function Step1Upload({ onParsed, suppliers, catalogItems }: Step1Props) {
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const parseText = useCallback(
    (text: string) => {
      setError('');
      Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (h) => normalize(h),
        complete(result) {
          const fields = result.meta.fields ?? [];
          const required = ['supplier', 'item', 'unit', 'price'];
          const missing = required.filter((f) => !fields.includes(f));
          if (missing.length) {
            setError(`Faltan columnas requeridas: ${missing.join(', ')}`);
            return;
          }
          if (result.data.length === 0) {
            setError('El CSV no contiene filas de datos.');
            return;
          }
          const rows = buildRows(result.data, suppliers, catalogItems);
          onParsed(rows);
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        error(err: any) {
          setError(`Error al parsear: ${err.message}`);
        },
      });
    },
    [suppliers, catalogItems, onParsed],
  );

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => parseText((e.target?.result as string) ?? '');
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div className="space-y-5 py-2">
      <p className="text-sm text-muted-foreground">
        Sube un archivo <code>.csv</code> o pega el contenido directamente. Columnas requeridas:{' '}
        <code>supplier, item, unit, price</code>. Opcionales:{' '}
        <code>validUntil, notes</code>.
      </p>

      {/* File input */}
      <div className="space-y-1">
        <Label>Archivo CSV</Label>
        <Input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>

      <p className="text-xs text-muted-foreground text-center">— o —</p>

      {/* Paste textarea */}
      <div className="space-y-1">
        <Label htmlFor="csv-paste">Pegar contenido CSV</Label>
        <Textarea
          id="csv-paste"
          rows={6}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={'supplier,item,unit,price,validUntil,notes\nProveedor A,Pollo entero,kg,85.5,2026-05-01,Precio especial'}
          className="font-mono text-xs"
        />
      </div>

      {error && (
        <p className="text-sm text-destructive flex items-center gap-1">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <DialogFooter>
        <Button
          type="button"
          disabled={!pasteText.trim()}
          onClick={() => parseText(pasteText)}
        >
          Procesar texto
        </Button>
      </DialogFooter>
    </div>
  );
}

// ─── Step 2 ────────────────────────────────────────────────────────────────────

interface Step2Props {
  rows: ParsedRow[];
  onRowsChange: (rows: ParsedRow[]) => void;
  onBack: () => void;
  onNext: () => void;
}

function statusIcon(s: RowStatus) {
  if (s === 'match') return <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />;
  if (s === 'create') return <AlertTriangle className="h-4 w-4 text-yellow-500 shrink-0" />;
  return <XCircle className="h-4 w-4 text-muted-foreground shrink-0" />;
}

function statusLabel(s: RowStatus) {
  if (s === 'match') return '✓ Existe';
  if (s === 'create') return '⚠ Crear nuevo';
  return '⨯ Omitir';
}

function Step2Mapping({ rows, onRowsChange, onBack, onNext }: Step2Props) {
  const updateRow = (id: string, patch: Partial<ParsedRow>) => {
    onRowsChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const activeRows = rows.filter((r) => r.supplierStatus !== 'skip' && r.itemStatus !== 'skip');
  const validRows = activeRows.filter((r) => r.priceValid);
  const newSuppliers = new Set(
    activeRows.filter((r) => r.supplierStatus === 'create').map((r) => normalize(r.rawSupplier)),
  ).size;
  const newItems = new Set(
    activeRows.filter((r) => r.itemStatus === 'create').map((r) => normalize(r.rawItem)),
  ).size;
  const unmatched = rows.filter(
    (r) => r.supplierStatus === 'skip' || r.itemStatus === 'skip' || !r.priceValid,
  ).length;

  return (
    <div className="space-y-4 py-2">
      {/* Summary header */}
      <div className="rounded-md border bg-muted/30 px-4 py-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
        <span className="text-green-700 font-medium">{validRows.length} válidos para importar</span>
        {newSuppliers > 0 && (
          <span className="text-yellow-700">{newSuppliers} prov. nuevos</span>
        )}
        {newItems > 0 && (
          <span className="text-yellow-700">{newItems} ítems nuevos</span>
        )}
        {unmatched > 0 && (
          <span className="text-muted-foreground">{unmatched} omitidos / inválidos</span>
        )}
      </div>

      {/* Table */}
      <div className="rounded-md border overflow-x-auto max-h-[380px] overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted/60 z-10">
            <tr className="border-b">
              <th className="px-2 py-2 text-left font-medium">Proveedor CSV</th>
              <th className="px-2 py-2 text-left font-medium">Acción prov.</th>
              <th className="px-2 py-2 text-left font-medium">Ítem CSV</th>
              <th className="px-2 py-2 text-left font-medium">Acción ítem</th>
              <th className="px-2 py-2 text-left font-medium">Categoría (nuevo)</th>
              <th className="px-2 py-2 text-left font-medium">Unidad</th>
              <th className="px-2 py-2 text-left font-medium">Precio</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const skipped = row.supplierStatus === 'skip' || row.itemStatus === 'skip';
              return (
                <tr
                  key={row.id}
                  className={`border-b last:border-0 ${skipped ? 'opacity-40' : ''}`}
                >
                  {/* Supplier name */}
                  <td className="px-2 py-1.5 max-w-[140px] truncate" title={row.rawSupplier}>
                    {row.rawSupplier || <span className="text-muted-foreground italic">vacío</span>}
                  </td>

                  {/* Supplier action */}
                  <td className="px-2 py-1.5">
                    <Select
                      value={row.supplierStatus}
                      onValueChange={(v) => updateRow(row.id, { supplierStatus: v as RowStatus })}
                    >
                      <SelectTrigger className="h-7 text-xs w-[130px]">
                        <span className="flex items-center gap-1">
                          {statusIcon(row.supplierStatus)}
                          <SelectValue />
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {row.matchedSupplierId && (
                          <SelectItem value="match">{statusLabel('match')}</SelectItem>
                        )}
                        {row.rawSupplier && (
                          <SelectItem value="create">{statusLabel('create')}</SelectItem>
                        )}
                        <SelectItem value="skip">{statusLabel('skip')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>

                  {/* Item name */}
                  <td className="px-2 py-1.5 max-w-[140px] truncate" title={row.rawItem}>
                    {row.rawItem || <span className="text-muted-foreground italic">vacío</span>}
                  </td>

                  {/* Item action */}
                  <td className="px-2 py-1.5">
                    <Select
                      value={row.itemStatus}
                      onValueChange={(v) => updateRow(row.id, { itemStatus: v as RowStatus })}
                    >
                      <SelectTrigger className="h-7 text-xs w-[130px]">
                        <span className="flex items-center gap-1">
                          {statusIcon(row.itemStatus)}
                          <SelectValue />
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {row.matchedItemId && (
                          <SelectItem value="match">{statusLabel('match')}</SelectItem>
                        )}
                        {row.rawItem && (
                          <SelectItem value="create">{statusLabel('create')}</SelectItem>
                        )}
                        <SelectItem value="skip">{statusLabel('skip')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>

                  {/* Category (only when creating new item) */}
                  <td className="px-2 py-1.5">
                    {row.itemStatus === 'create' ? (
                      <Input
                        value={row.newItemCategory}
                        onChange={(e) =>
                          updateRow(row.id, { newItemCategory: e.target.value })
                        }
                        className="h-7 text-xs w-[120px]"
                        placeholder="Sin categoría"
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>

                  {/* Unit */}
                  <td className="px-2 py-1.5">
                    {row.itemStatus === 'create' ? (
                      <Select
                        value={STOCK_UNITS.includes(row.rawUnit as StockUnit) ? row.rawUnit : 'pz'}
                        onValueChange={(v) => updateRow(row.id, { rawUnit: v })}
                      >
                        <SelectTrigger className="h-7 text-xs w-[70px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STOCK_UNITS.map((u) => (
                            <SelectItem key={u} value={u}>{u}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span
                        className={row.unitMismatch ? 'text-yellow-600 font-medium' : ''}
                        title={
                          row.unitMismatch
                            ? `CSV: ${row.rawUnit} / Canónico: ${row.matchedItemUnit}`
                            : undefined
                        }
                      >
                        {(row.matchedItemUnit ?? row.rawUnit) || '—'}
                        {row.unitMismatch && ' ⚠'}
                      </span>
                    )}
                  </td>

                  {/* Price */}
                  <td className="px-2 py-1.5">
                    <span className={!row.priceValid ? 'text-destructive font-medium' : ''}>
                      {row.rawPrice || '—'}
                      {!row.priceValid && row.rawPrice && ' ✗'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <DialogFooter className="flex-col sm:flex-row gap-2">
        <Button type="button" variant="outline" onClick={onBack}>
          Cancelar
        </Button>
        <Button type="button" disabled={validRows.length === 0} onClick={onNext}>
          Continuar a confirmar
        </Button>
      </DialogFooter>
    </div>
  );
}

// ─── Step 3 ────────────────────────────────────────────────────────────────────

interface Step3Props {
  rows: ParsedRow[];
  onBack: () => void;
  onImported: () => void;
}

function Step3Confirm({ rows, onBack, onImported }: Step3Props) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const importable = rows.filter(
    (r) =>
      r.supplierStatus !== 'skip' &&
      r.itemStatus !== 'skip' &&
      r.priceValid,
  );

  const newSupplierNames = Array.from(
    new Set(
      importable
        .filter((r) => r.supplierStatus === 'create')
        .map((r) => r.rawSupplier),
    ),
  );
  const newItemNames = Array.from(
    new Set(
      importable
        .filter((r) => r.itemStatus === 'create')
        .map((r) => r.rawItem),
    ),
  );

  const handleImport = async () => {
    if (!firestore || !user) return;
    setSaving(true);
    setError('');

    try {
      const now = new Date().toISOString();

      // ── Pass 1: create missing suppliers ─────────────────────────────────
      const supplierIdMap = new Map<string, string>(); // normalized name → new id
      for (const name of newSupplierNames) {
        const ref = await addDoc(collection(firestore, 'suppliers'), {
          name: name.trim(),
          active: true,
          createdAt: now,
          createdBy: user.uid,
        });
        supplierIdMap.set(normalize(name), ref.id);
      }

      // ── Pass 2: create missing catalog items ─────────────────────────────
      // Group by normalized name so we only create each unique item once
      const itemCreateMap = new Map<
        string,
        { name: string; category: string; unit: string }
      >();
      for (const row of importable) {
        if (row.itemStatus === 'create') {
          const key = normalize(row.rawItem);
          if (!itemCreateMap.has(key)) {
            itemCreateMap.set(key, {
              name: row.rawItem.trim(),
              category: row.newItemCategory.trim() || 'Sin categoría',
              unit: row.rawUnit,
            });
          }
        }
      }
      const itemIdMap = new Map<string, { id: string; unit: StockUnit }>(); // normalized name → { id, unit }
      for (const [key, meta] of itemCreateMap.entries()) {
        const canonicalUnit: StockUnit = STOCK_UNITS.includes(meta.unit as StockUnit)
          ? (meta.unit as StockUnit)
          : 'pz';
        const ref = await addDoc(collection(firestore, 'catalogItems'), {
          name: meta.name,
          category: meta.category,
          canonicalUnit,
          active: true,
          createdAt: now,
        });
        itemIdMap.set(key, { id: ref.id, unit: canonicalUnit });
      }

      // ── Pass 3: batch-write supplierPrices ────────────────────────────────
      const batch = writeBatch(firestore);
      const quoteId = crypto.randomUUID();

      for (const row of importable) {
        // Resolve supplier
        const supplierId =
          row.supplierStatus === 'match'
            ? row.matchedSupplierId!
            : supplierIdMap.get(normalize(row.rawSupplier))!;
        const supplierName =
          row.supplierStatus === 'match'
            ? row.matchedSupplierName!
            : row.rawSupplier.trim();

        // Resolve catalog item
        const itemKey = normalize(row.rawItem);
        let catalogItemId: string;
        let catalogItemName: string;
        let unit: StockUnit;

        if (row.itemStatus === 'match') {
          catalogItemId = row.matchedItemId!;
          catalogItemName = row.matchedItemName!;
          unit = row.matchedItemUnit!;
        } else {
          const created = itemIdMap.get(itemKey)!;
          catalogItemId = created.id;
          catalogItemName = row.rawItem.trim();
          unit = created.unit;
        }

        const ref = doc(collection(firestore, 'supplierPrices'));
        batch.set(ref, {
          supplierId,
          supplierName,
          catalogItemId,
          catalogItemName,
          pricePerUnit: row.priceNum,
          unit,
          ...(row.rawValidUntil ? { validUntil: row.rawValidUntil } : {}),
          quoteId,
          ...(row.rawNotes ? { notes: row.rawNotes } : {}),
          enteredAt: now,
          enteredBy: user.uid,
        });
      }

      await batch.commit();

      toast({
        title: `${importable.length} ${importable.length === 1 ? 'precio importado' : 'precios importados'}.`,
      });
      onImported();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error desconocido';
      setError(`Error al importar: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 py-2">
      <p className="text-sm">Resumen de lo que se escribirá en Firestore:</p>

      <ul className="rounded-md border bg-muted/30 divide-y text-sm">
        <li className="px-4 py-2 flex justify-between">
          <span>Precios a importar</span>
          <span className="font-semibold">{importable.length}</span>
        </li>
        <li className="px-4 py-2 flex justify-between">
          <span>Proveedores nuevos a crear</span>
          <span className="font-semibold">{newSupplierNames.length}</span>
        </li>
        <li className="px-4 py-2 flex justify-between">
          <span>Ítems de catálogo nuevos a crear</span>
          <span className="font-semibold">{newItemNames.length}</span>
        </li>
      </ul>

      {newSupplierNames.length > 0 && (
        <div className="text-xs text-muted-foreground">
          <span className="font-medium">Proveedores nuevos:</span>{' '}
          {newSupplierNames.join(', ')}
        </div>
      )}
      {newItemNames.length > 0 && (
        <div className="text-xs text-muted-foreground">
          <span className="font-medium">Ítems nuevos:</span>{' '}
          {newItemNames.join(', ')}
        </div>
      )}

      {error && (
        <p className="text-sm text-destructive flex items-center gap-1">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <DialogFooter className="flex-col sm:flex-row gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={saving}>
          Atrás
        </Button>
        <Button type="button" disabled={saving || importable.length === 0} onClick={handleImport}>
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          Importar {importable.length} {importable.length === 1 ? 'precio' : 'precios'}
        </Button>
      </DialogFooter>
    </div>
  );
}

// ─── Main dialog ───────────────────────────────────────────────────────────────

export function CsvImportDialog({ open, onOpenChange, onImported }: CsvImportDialogProps) {
  const { firestore } = useFirebase();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rows, setRows] = useState<ParsedRow[]>([]);

  // ── Data ────────────────────────────────────────────────────────────────────
  const suppliersQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'suppliers'), orderBy('name')) : null),
    [firestore],
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: allSuppliers } = useCollection<any>(suppliersQuery);
  const suppliers = ((allSuppliers ?? []) as (Supplier & { id: string })[]).filter((s) => s.active);

  const catalogQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'catalogItems'), orderBy('name')) : null),
    [firestore],
  );
  const { data: allItems } = useCollection<CatalogItem>(catalogQuery);
  const catalogItems = ((allItems ?? []) as (CatalogItem & { id: string })[]).filter((i) => i.active);

  // ── Reset on close ──────────────────────────────────────────────────────────
  const handleOpenChange = (o: boolean) => {
    if (!o) {
      setStep(1);
      setRows([]);
    }
    onOpenChange(o);
  };

  const stepTitles: Record<1 | 2 | 3, string> = {
    1: 'Importar CSV — Paso 1: Subir archivo',
    2: 'Importar CSV — Paso 2: Revisar filas',
    3: 'Importar CSV — Paso 3: Confirmar',
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stepTitles[step]}</DialogTitle>
          <DialogDescription>
            {step === 1 && 'Sube o pega un CSV con los precios de proveedores.'}
            {step === 2 && 'Revisa el mapeo de cada fila. Cambia el estado si necesitas crear o saltar registros.'}
            {step === 3 && 'Confirma las escrituras. Se creará un nuevo quoteId para toda la importación.'}
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <Step1Upload
            suppliers={suppliers}
            catalogItems={catalogItems}
            onParsed={(r) => { setRows(r); setStep(2); }}
          />
        )}

        {step === 2 && (
          <Step2Mapping
            rows={rows}
            onRowsChange={setRows}
            onBack={() => { setStep(1); setRows([]); }}
            onNext={() => setStep(3)}
          />
        )}

        {step === 3 && (
          <Step3Confirm
            rows={rows}
            onBack={() => setStep(2)}
            onImported={() => {
              handleOpenChange(false);
              onImported?.();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
