'use client';

import { useState, useMemo, useEffect } from 'react';
import { useFirebase } from '@/firebase';
import { useCollection, useMemoFirebase } from '@/firebase';
import { collection, doc, query, orderBy } from 'firebase/firestore';
import { addDocumentNonBlocking, updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { type CatalogItem, type StockUnit } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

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
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Loader2, Plus, Pencil, Archive, ArchiveRestore, Package } from 'lucide-react';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { SectionErrorFallback } from '../shared/SectionErrorFallback';

// ─── Constants ────────────────────────────────────────────────────────────────

const STOCK_UNITS: StockUnit[] = ['kg', 'L', 'pz', 'g', 'ml'];

// ─── Zod schema ───────────────────────────────────────────────────────────────

const catalogItemSchema = z.object({
  name: z.string().min(1, 'El nombre es requerido'),
  category: z.string().min(1, 'La categoría es requerida'),
  canonicalUnit: z.enum(['kg', 'L', 'pz', 'g', 'ml'] as const),
  description: z.string().optional(),
});

type CatalogItemFormValues = z.infer<typeof catalogItemSchema>;

// ─── Skeleton rows ────────────────────────────────────────────────────────────

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 5 }).map((_, i) => (
        <TableRow key={i}>
          <TableCell><Skeleton className="h-4 w-40" /></TableCell>
          <TableCell><Skeleton className="h-4 w-24" /></TableCell>
          <TableCell><Skeleton className="h-4 w-12" /></TableCell>
          <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
          <TableCell><Skeleton className="h-8 w-20" /></TableCell>
        </TableRow>
      ))}
    </>
  );
}

// ─── Item Dialog ──────────────────────────────────────────────────────────────

interface ItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editItem?: (CatalogItem & { id: string }) | null;
  existingCategories: string[];
  firestore: ReturnType<typeof useFirebase>['firestore'];
  toast: ReturnType<typeof useToast>['toast'];
}

function ItemDialog({ open, onOpenChange, editItem, existingCategories, firestore, toast }: ItemDialogProps) {
  const [saving, setSaving] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<CatalogItemFormValues>({
    resolver: zodResolver(catalogItemSchema),
    defaultValues: editItem
      ? {
          name: editItem.name,
          category: editItem.category,
          canonicalUnit: editItem.canonicalUnit,
          description: editItem.description ?? '',
        }
      : {
          name: '',
          category: '',
          canonicalUnit: 'pz',
          description: '',
        },
  });

  // Reset form when editItem changes while dialog is open
  useEffect(() => {
    if (open && editItem) {
      reset({
        name: editItem.name,
        category: editItem.category,
        canonicalUnit: editItem.canonicalUnit,
        description: editItem.description ?? '',
      });
    } else if (open && !editItem) {
      reset({
        name: '',
        category: '',
        canonicalUnit: 'pz',
        description: '',
      });
    }
  }, [open, editItem, reset]);

  // Reset form when dialog closes
  const handleOpenChange = (val: boolean) => {
    if (!val) {
      reset();
    }
    onOpenChange(val);
  };

  const onSubmit = async (values: CatalogItemFormValues) => {
    if (!firestore) return;
    setSaving(true);
    try {
      if (editItem) {
        const docRef = doc(firestore, 'catalogItems', editItem.id);
        await updateDocumentNonBlocking(docRef, {
          name: values.name,
          category: values.category,
          canonicalUnit: values.canonicalUnit,
          description: values.description ?? '',
        });
        toast({ title: 'Ítem actualizado.' });
      } else {
        const colRef = collection(firestore, 'catalogItems');
        const newItem: Omit<CatalogItem, 'id'> = {
          name: values.name,
          category: values.category,
          canonicalUnit: values.canonicalUnit,
          description: values.description ?? '',
          active: true,
          createdAt: new Date().toISOString(),
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await addDocumentNonBlocking(colRef as any, newItem as any);
        toast({ title: 'Ítem creado.' });
      }
      handleOpenChange(false);
    } catch {
      toast({ title: 'Error al guardar. Intenta de nuevo.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editItem ? 'Editar ítem' : 'Nuevo ítem del catálogo'}</DialogTitle>
          <DialogDescription>
            {editItem
              ? 'Modifica los datos del producto canónico.'
              : 'Agrega un nuevo producto al catálogo global.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
          {/* Name */}
          <div className="space-y-1">
            <Label htmlFor="ci-name">Nombre *</Label>
            <Input id="ci-name" {...register('name')} placeholder="Ej. Pollo entero" />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>

          {/* Category with datalist */}
          <div className="space-y-1">
            <Label htmlFor="ci-category">Categoría *</Label>
            <Input
              id="ci-category"
              {...register('category')}
              placeholder="Ej. Proteínas"
              list="ci-categories-list"
              autoComplete="off"
            />
            <datalist id="ci-categories-list">
              {existingCategories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            {errors.category && <p className="text-xs text-destructive">{errors.category.message}</p>}
          </div>

          {/* Canonical unit */}
          <div className="space-y-1">
            <Label>Unidad canónica *</Label>
            <Controller
              name="canonicalUnit"
              control={control}
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar unidad" />
                  </SelectTrigger>
                  <SelectContent>
                    {STOCK_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>{u}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.canonicalUnit && <p className="text-xs text-destructive">{errors.canonicalUnit.message}</p>}
          </div>

          {/* Description */}
          <div className="space-y-1">
            <Label htmlFor="ci-description">Descripción</Label>
            <Textarea
              id="ci-description"
              {...register('description')}
              placeholder="Descripción opcional del producto"
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editItem ? 'Guardar cambios' : 'Crear ítem'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── CatalogoTab ──────────────────────────────────────────────────────────────

export function CatalogoTab() {
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<(CatalogItem & { id: string }) | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);

  // ── Collection query ────────────────────────────────────────────────────
  const catalogQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'catalogItems'), orderBy('name')) : null),
    [firestore]
  );
  const { data: items, isLoading } = useCollection<CatalogItem>(catalogQuery);

  // ── Derived categories for datalist ─────────────────────────────────────
  const existingCategories = useMemo(() => {
    if (!items) return [];
    const cats = new Set(items.map((i) => i.category).filter(Boolean));
    return Array.from(cats).sort();
  }, [items]);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleNew = () => {
    setEditItem(null);
    setDialogOpen(true);
  };

  const handleEdit = (item: CatalogItem & { id: string }) => {
    setEditItem(item);
    setDialogOpen(true);
  };

  const handleArchiveToggle = async (item: CatalogItem & { id: string }) => {
    if (!firestore) return;
    setArchiving(item.id);
    try {
      const docRef = doc(firestore, 'catalogItems', item.id);
      await updateDocumentNonBlocking(docRef, { active: !item.active });
      toast({
        title: item.active ? 'Ítem archivado.' : 'Ítem reactivado.',
      });
    } catch {
      toast({ title: 'Error al actualizar. Intenta de nuevo.', variant: 'destructive' });
    } finally {
      setArchiving(null);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <ErrorBoundary fallback={<SectionErrorFallback section="el catálogo" />}>
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Catálogo global de productos</h2>
          <p className="text-sm text-muted-foreground">
            Lista canónica de insumos y productos para comparar precios de proveedores.
          </p>
        </div>
        <Button size="sm" onClick={handleNew}>
          <Plus className="h-4 w-4 mr-1" />
          Nuevo ítem
        </Button>
      </div>

      {/* Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Unidad canónica</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <SkeletonRows />
            ) : !items || items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="p-0">
                  <EmptyState
                    icon={Package}
                    title="Aún no hay productos en el catálogo"
                    description="Agrega productos canónicos para poder comparar cotizaciones de proveedores."
                    action={{ label: 'Agregar primer ítem', onClick: handleNew }}
                  />
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TableRow key={item.id} className={!item.active ? 'opacity-50' : undefined}>
                  <TableCell className="font-medium">{item.name}</TableCell>
                  <TableCell>{item.category}</TableCell>
                  <TableCell>{item.canonicalUnit}</TableCell>
                  <TableCell>
                    {item.active ? (
                      <Badge variant="outline" className="text-green-700 border-green-300 bg-green-50 dark:bg-green-950 dark:border-green-700 dark:text-green-300">
                        Activo
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground">
                        Inactivo
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => handleEdit(item)}
                        title="Editar"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => handleArchiveToggle(item)}
                        disabled={archiving === item.id}
                        title={item.active ? 'Archivar' : 'Reactivar'}
                      >
                        {archiving === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : item.active ? (
                          <Archive className="h-3.5 w-3.5" />
                        ) : (
                          <ArchiveRestore className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Dialog */}
      <ItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editItem={editItem}
        existingCategories={existingCategories}
        firestore={firestore}
        toast={toast}
      />
    </div>
    </ErrorBoundary>
  );
}
