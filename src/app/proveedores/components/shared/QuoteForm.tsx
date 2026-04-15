'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { collection, doc, query, orderBy, writeBatch } from 'firebase/firestore';
import { addDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { type CatalogItem, type StockUnit } from '@/lib/types';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Plus, Trash2 } from 'lucide-react';

// ─── Constants ────────────────────────────────────────────────────────────────

const STOCK_UNITS: StockUnit[] = ['kg', 'L', 'pz', 'g', 'ml'];
const MAX_SUGGESTIONS = 8;

// ─── Types ────────────────────────────────────────────────────────────────────

interface SelectedCatalogItem {
  id: string;
  name: string;
  canonicalUnit: StockUnit;
}

interface QuoteRow {
  rowId: string; // stable local key
  itemSearch: string;
  catalogItem: SelectedCatalogItem | null;
  unit: StockUnit | '';
  price: string;
  notes: string;
}

export interface QuoteFormProps {
  onSaved?: () => void;
  onCancel?: () => void;
}

// ─── New Item Dialog ──────────────────────────────────────────────────────────

interface NewItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingCategories: string[];
  firestore: ReturnType<typeof useFirebase>['firestore'];
  toast: ReturnType<typeof useToast>['toast'];
  onCreated: (item: SelectedCatalogItem) => void;
}

function NewItemDialog({ open, onOpenChange, existingCategories, firestore, toast, onCreated }: NewItemDialogProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [canonicalUnit, setCanonicalUnit] = useState<StockUnit>('pz');
  const [saving, setSaving] = useState(false);

  const handleClose = useCallback(() => {
    setName('');
    setCategory('');
    setCanonicalUnit('pz');
    onOpenChange(false);
  }, [onOpenChange]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore) return;
    if (!name.trim()) { toast({ title: 'El nombre es requerido.', variant: 'destructive' }); return; }
    if (!category.trim()) { toast({ title: 'La categoría es requerida.', variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const colRef = collection(firestore, 'catalogItems');
      const newItem: Omit<CatalogItem, 'id'> = {
        name: name.trim(),
        category: category.trim(),
        canonicalUnit,
        active: true,
        createdAt: new Date().toISOString(),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const docRef = await addDocumentNonBlocking(colRef as any, newItem as any);
      if (!docRef) throw new Error('No docRef returned');
      toast({ title: 'Ítem creado.' });
      onCreated({ id: docRef.id, name: newItem.name, canonicalUnit });
      handleClose();
    } catch {
      toast({ title: 'Error al crear el ítem.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Nuevo ítem del catálogo</DialogTitle>
          <DialogDescription>
            Agrega un nuevo producto al catálogo global.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="space-y-1">
            <Label htmlFor="ni-name">Nombre *</Label>
            <Input
              id="ni-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Pollo entero"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ni-category">Categoría *</Label>
            <Input
              id="ni-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Ej. Proteínas"
              list="ni-categories-list"
              autoComplete="off"
            />
            <datalist id="ni-categories-list">
              {existingCategories.map((cat) => <option key={cat} value={cat} />)}
            </datalist>
          </div>
          <div className="space-y-1">
            <Label>Unidad canónica *</Label>
            <Select value={canonicalUnit} onValueChange={(v) => setCanonicalUnit(v as StockUnit)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STOCK_UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Crear ítem
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Item Combobox cell ───────────────────────────────────────────────────────

interface ItemComboboxProps {
  value: string;
  locked: boolean;
  rowId: string;
  suggestions: (CatalogItem & { id: string })[];
  onSearchChange: (v: string) => void;
  onSelect: (item: SelectedCatalogItem) => void;
  onNewItem: () => void;
  onEnter: () => void;
}

function ItemCombobox({ value, locked, rowId, suggestions, onSearchChange, onSelect, onNewItem, onEnter }: ItemComboboxProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setOpen(false);
      onEnter();
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  if (locked) {
    return (
      <span className="text-sm px-1 truncate max-w-[200px]" title={value}>
        {value}
      </span>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <Input
        data-item-input={rowId}
        value={value}
        onChange={(e) => { onSearchChange(e.target.value); setOpen(true); }}
        onFocus={() => { if (value.length > 0) setOpen(true); }}
        onKeyDown={handleKeyDown}
        placeholder="Buscar producto..."
        className="h-8 text-sm"
        autoComplete="off"
      />
      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[200px] rounded-md border bg-popover shadow-md text-popover-foreground">
          {suggestions.length === 0 && value.trim() === '' ? null : (
            <ul className="max-h-48 overflow-auto py-1">
              {suggestions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="w-full text-left px-3 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
                    onMouseDown={(e) => { e.preventDefault(); onSelect({ id: item.id, name: item.name, canonicalUnit: item.canonicalUnit }); setOpen(false); }}
                  >
                    {item.name}
                    <span className="ml-1 text-xs text-muted-foreground">({item.canonicalUnit})</span>
                  </button>
                </li>
              ))}
              {suggestions.length === 0 && value.trim().length > 0 && (
                <li className="px-3 py-1.5 text-sm text-muted-foreground">Sin resultados</li>
              )}
            </ul>
          )}
          <div className="border-t px-2 py-1.5">
            <button
              type="button"
              className="flex items-center gap-1 text-sm text-primary hover:underline"
              onMouseDown={(e) => { e.preventDefault(); setOpen(false); onNewItem(); }}
            >
              <Plus className="h-3.5 w-3.5" />
              + Nuevo ítem
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── QuoteForm ────────────────────────────────────────────────────────────────

function makeRow(): QuoteRow {
  return { rowId: crypto.randomUUID(), itemSearch: '', catalogItem: null, unit: '', price: '', notes: '' };
}

export function QuoteForm({ onSaved, onCancel }: QuoteFormProps) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  // ── Supplier data ─────────────────────────────────────────────────────────
  const suppliersQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'suppliers'), orderBy('name')) : null),
    [firestore]
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: allSuppliers } = useCollection<any>(suppliersQuery);
  const suppliers = allSuppliers?.filter((s) => s.active) ?? [];

  // ── CatalogItems data ─────────────────────────────────────────────────────
  const catalogQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'catalogItems'), orderBy('name')) : null),
    [firestore]
  );
  const { data: catalogItems } = useCollection<CatalogItem>(catalogQuery);
  const activeItems = (catalogItems ?? []).filter((i) => i.active);

  const existingCategories: string[] = Array.from(
    new Set((catalogItems ?? []).map((i) => i.category).filter(Boolean))
  ).sort();

  // ── Form state ────────────────────────────────────────────────────────────
  const today = new Date().toISOString().slice(0, 10);
  const [supplierId, setSupplierId] = useState('');
  const [quoteDate, setQuoteDate] = useState(today);
  const [validUntil, setValidUntil] = useState('');
  const [rows, setRows] = useState<QuoteRow[]>([makeRow()]);
  const [quoteNotes, setQuoteNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // For "+ Nuevo ítem" inline dialog
  const [newItemDialogOpen, setNewItemDialogOpen] = useState(false);
  const [newItemTargetRowId, setNewItemTargetRowId] = useState<string | null>(null);

  // Refs for row inputs to enable keyboard navigation
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const notesRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // ── Suggestions per row ────────────────────────────────────────────────────
  const getSuggestions = useCallback((search: string): (CatalogItem & { id: string })[] => {
    if (!search.trim()) return [];
    const lower = search.toLowerCase();
    return (activeItems as (CatalogItem & { id: string })[])
      .filter((i) => i.name.toLowerCase().startsWith(lower))
      .slice(0, MAX_SUGGESTIONS);
  }, [activeItems]);

  // ── Row helpers ───────────────────────────────────────────────────────────
  const updateRow = (rowId: string, patch: Partial<QuoteRow>) => {
    setRows((prev) => prev.map((r) => r.rowId === rowId ? { ...r, ...patch } : r));
  };

  const addRow = useCallback(() => {
    const newRow = makeRow();
    setRows((prev) => [...prev, newRow]);
    return newRow.rowId;
  }, []);

  const deleteRow = (rowId: string) => {
    setRows((prev) => {
      if (prev.length === 1) return [makeRow()]; // always keep at least 1
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const handleSelectItem = (rowId: string, item: SelectedCatalogItem) => {
    updateRow(rowId, {
      itemSearch: item.name,
      catalogItem: item,
      unit: item.canonicalUnit,
    });
    // Move focus to price after selecting
    setTimeout(() => priceRefs.current[rowId]?.focus(), 0);
  };

  const handleOpenNewItem = (rowId: string) => {
    setNewItemTargetRowId(rowId);
    setNewItemDialogOpen(true);
  };

  const handleNewItemCreated = (item: SelectedCatalogItem) => {
    if (newItemTargetRowId) {
      handleSelectItem(newItemTargetRowId, item);
    }
    setNewItemTargetRowId(null);
  };

  // Focus first input of next row (or add new row if on last)
  const handlePriceEnter = useCallback((rowId: string) => {
    const rowIndex = rows.findIndex((r) => r.rowId === rowId);
    if (rowIndex === rows.length - 1) {
      // Last row — add new row and focus its item search
      const newRowId = addRow();
      // wait for state update + render
      setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>(
          `[data-item-input="${newRowId}"]`
        );
        input?.focus();
      }, 50);
    } else {
      notesRefs.current[rowId]?.focus();
    }
  }, [rows, addRow]);

  const handleNotesEnter = useCallback((rowId: string) => {
    const rowIndex = rows.findIndex((r) => r.rowId === rowId);
    if (rowIndex < rows.length - 1) {
      const nextRowId = rows[rowIndex + 1].rowId;
      const input = document.querySelector<HTMLInputElement>(
        `[data-item-input="${nextRowId}"]`
      );
      input?.focus();
    }
  }, [rows]);

  // ── Validation + Save ─────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore || !user) return;

    if (!supplierId) {
      toast({ title: 'Selecciona un proveedor.', variant: 'destructive' });
      return;
    }

    // Filter truly blank rows (no item AND no price) — they are ignored
    const filledRows = rows.filter((r) => r.catalogItem !== null || r.price.trim() !== '');

    if (filledRows.length === 0) {
      toast({ title: 'Agrega al menos un producto con precio.', variant: 'destructive' });
      return;
    }

    // Partially filled rows (has item but no price, or price but no item)
    const partial = filledRows.filter(
      (r) => r.catalogItem === null || !r.price.trim() || Number(r.price) <= 0
    );
    if (partial.length > 0) {
      toast({ title: 'Hay filas incompletas. Revisa que cada fila tenga producto y precio > 0.', variant: 'destructive' });
      return;
    }

    // Defense-in-depth: unit must match catalogItem.canonicalUnit
    const mismatch = filledRows.find(
      (r) => r.catalogItem!.canonicalUnit !== r.unit
    );
    if (mismatch) {
      toast({ title: `Unidad inválida en la fila "${mismatch.catalogItem!.name}". Recarga la página e intenta de nuevo.`, variant: 'destructive' });
      return;
    }

    const supplier = suppliers.find((s) => s.id === supplierId);
    if (!supplier) {
      toast({ title: 'Proveedor no encontrado.', variant: 'destructive' });
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(firestore);
      const quoteId = crypto.randomUUID();
      const now = new Date().toISOString();

      for (const row of filledRows) {
        const ref = doc(collection(firestore, 'supplierPrices'));
        batch.set(ref, {
          supplierId: supplier.id,
          supplierName: supplier.name,
          catalogItemId: row.catalogItem!.id,
          catalogItemName: row.catalogItem!.name,
          pricePerUnit: Number(row.price),
          unit: row.catalogItem!.canonicalUnit,
          ...(validUntil ? { validUntil } : {}),
          quoteId,
          ...(row.notes.trim() ? { notes: row.notes.trim() } : {}),
          enteredAt: now,
          enteredBy: user.uid,
        });
      }

      await batch.commit();
      toast({ title: `Cotización guardada (${filledRows.length} ${filledRows.length === 1 ? 'producto' : 'productos'}).` });
      onSaved?.();
    } catch {
      toast({ title: 'Error al guardar la cotización. Intenta de nuevo.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Header fields */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Supplier */}
          <div className="sm:col-span-1 space-y-1">
            <Label htmlFor="qf-supplier">Proveedor *</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger id="qf-supplier">
                <SelectValue placeholder="Seleccionar proveedor" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.length === 0 && (
                  <SelectItem value="__none__" disabled>
                    Sin proveedores activos
                  </SelectItem>
                )}
                {suppliers.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
                <div className="border-t mt-1 px-2 py-1.5">
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={onCancel}
                  >
                    ¿Falta un proveedor? Créalo en la pestaña Proveedores →
                  </button>
                </div>
              </SelectContent>
            </Select>
          </div>

          {/* Quote date */}
          <div className="space-y-1">
            <Label htmlFor="qf-date">Fecha de cotización *</Label>
            <Input
              id="qf-date"
              type="date"
              value={quoteDate}
              onChange={(e) => setQuoteDate(e.target.value)}
              required
            />
          </div>

          {/* Valid until */}
          <div className="space-y-1">
            <Label htmlFor="qf-valid">Válido hasta</Label>
            <Input
              id="qf-valid"
              type="date"
              value={validUntil}
              min={quoteDate}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </div>
        </div>

        {/* Item table */}
        <div className="rounded-md border overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="px-3 py-2 text-left font-medium w-[40%]">Producto</th>
                <th className="px-3 py-2 text-left font-medium w-[10%]">Unidad</th>
                <th className="px-3 py-2 text-left font-medium w-[18%]">Precio / unidad *</th>
                <th className="px-3 py-2 text-left font-medium w-[25%]">Notas de línea</th>
                <th className="px-2 py-2 w-[7%]" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const suggestions = getSuggestions(row.itemSearch);
                return (
                  <tr key={row.rowId} className="border-b last:border-0">
                    {/* Item */}
                    <td className="px-2 py-1.5">
                      <ItemCombobox
                        rowId={row.rowId}
                        value={row.itemSearch}
                        locked={row.catalogItem !== null}
                        suggestions={suggestions}
                        onSearchChange={(v) => updateRow(row.rowId, { itemSearch: v, catalogItem: null, unit: '' })}
                        onSelect={(item) => handleSelectItem(row.rowId, item)}
                        onNewItem={() => handleOpenNewItem(row.rowId)}
                        onEnter={() => priceRefs.current[row.rowId]?.focus()}
                      />
                    </td>

                    {/* Unit */}
                    <td className="px-2 py-1.5">
                      <span className="text-sm text-muted-foreground">
                        {row.unit || '—'}
                      </span>
                    </td>

                    {/* Price */}
                    <td className="px-2 py-1.5">
                      <Input
                        ref={(el) => { priceRefs.current[row.rowId] = el; }}
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={row.price}
                        onChange={(e) => updateRow(row.rowId, { price: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handlePriceEnter(row.rowId);
                          }
                        }}
                        placeholder="0.00"
                        className="h-8 text-sm"
                      />
                    </td>

                    {/* Line notes */}
                    <td className="px-2 py-1.5">
                      <Input
                        ref={(el) => { notesRefs.current[row.rowId] = el; }}
                        value={row.notes}
                        onChange={(e) => updateRow(row.rowId, { notes: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleNotesEnter(row.rowId);
                          }
                        }}
                        placeholder="Opcional"
                        className="h-8 text-sm"
                      />
                    </td>

                    {/* Delete */}
                    <td className="px-1 py-1.5 text-center">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => deleteRow(row.rowId)}
                        title="Eliminar fila"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Add row */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => addRow()}
          className="gap-1"
        >
          <Plus className="h-4 w-4" />
          Agregar línea
        </Button>

        {/* Quote-level notes */}
        <div className="space-y-1">
          <Label htmlFor="qf-notes">Notas de la cotización</Label>
          <Textarea
            id="qf-notes"
            value={quoteNotes}
            onChange={(e) => setQuoteNotes(e.target.value)}
            placeholder="Observaciones generales (términos, condiciones, descuentos, etc.)"
            rows={3}
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
              Cancelar
            </Button>
          )}
          <Button type="submit" disabled={saving || !supplierId}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            Guardar cotización
          </Button>
        </div>
      </form>

      {/* New Item inline dialog */}
      <NewItemDialog
        open={newItemDialogOpen}
        onOpenChange={setNewItemDialogOpen}
        existingCategories={existingCategories}
        firestore={firestore}
        toast={toast}
        onCreated={handleNewItemCreated}
      />
    </>
  );
}
