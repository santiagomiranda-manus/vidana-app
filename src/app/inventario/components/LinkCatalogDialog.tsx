'use client';

import { useMemo, useState } from 'react';
import { collection, doc, query, where, orderBy } from 'firebase/firestore';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { addDocumentNonBlocking, updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { useToast } from '@/hooks/use-toast';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Plus } from 'lucide-react';
import type { CatalogItem, Ingredient, StockUnit } from '@/lib/types';

interface LinkCatalogDialogProps {
  open: boolean;
  onClose: () => void;
  ingredient: (Ingredient & { id: string }) | null;
  companyId: string;
}

export function LinkCatalogDialog({
  open,
  onClose,
  ingredient,
  companyId,
}: LinkCatalogDialogProps) {
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const catalogQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collection(firestore, 'catalogItems'),
            where('active', '==', true),
            orderBy('name'),
          )
        : null,
    [firestore],
  );
  const { data: catalogItems, isLoading } = useCollection<CatalogItem>(catalogQuery);

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const list = catalogItems ?? [];
    const s = search.trim().toLowerCase();
    if (!s) return list.slice(0, 50);
    return list.filter((c) => c.name.toLowerCase().includes(s)).slice(0, 50);
  }, [catalogItems, search]);

  const handleClose = () => {
    setSearch('');
    setSelectedId(null);
    setCreating(false);
    setNewName('');
    setNewCategory('');
    onClose();
  };

  const handleLink = async (catalogItemId: string) => {
    if (!firestore || !ingredient) return;
    setSaving(true);
    try {
      const ingredientRef = doc(
        firestore,
        `companies/${companyId}/ingredients/${ingredient.id}`,
      );
      updateDocumentNonBlocking(ingredientRef, { catalogItemId });
      toast({ title: 'Ingrediente vinculado al catálogo.' });
      handleClose();
    } catch {
      toast({ title: 'Error al vincular', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAndLink = async () => {
    if (!firestore || !ingredient) return;
    if (!newName.trim() || !newCategory.trim()) {
      toast({ title: 'Nombre y categoría son requeridos.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const newItem: Omit<CatalogItem, 'id'> = {
        name: newName.trim(),
        category: newCategory.trim(),
        canonicalUnit: ingredient.unit as StockUnit,
        active: true,
        createdAt: new Date().toISOString(),
      };
      const created = await addDocumentNonBlocking(
        collection(firestore, 'catalogItems'),
        newItem,
      );
      if (!created?.id) throw new Error('No id returned');
      await handleLink(created.id);
    } catch {
      toast({ title: 'Error al crear el item del catálogo', variant: 'destructive' });
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Vincular a catálogo</DialogTitle>
          <DialogDescription>
            {ingredient ? `Ingrediente: ${ingredient.name}` : ''}
          </DialogDescription>
        </DialogHeader>

        {creating ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="new-cat-name">Nombre</Label>
              <Input
                id="new-cat-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Pollo entero"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-cat-category">Categoría</Label>
              <Input
                id="new-cat-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Ej. Carnes"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Unidad: {ingredient?.unit ?? ''} (se tomará del ingrediente)
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreating(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button onClick={handleCreateAndLink} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear y vincular
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="catalog-search">Buscar en catálogo</Label>
              <Input
                id="catalog-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nombre del item"
              />
            </div>
            <div className="border rounded-md max-h-64 overflow-y-auto divide-y">
              {isLoading ? (
                <div className="p-4 flex items-center justify-center text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin mr-2" /> Cargando…
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-4 text-sm text-center text-muted-foreground">
                  No hay resultados.
                </div>
              ) : (
                filtered.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id ?? null)}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-muted/50 ${
                      selectedId === item.id ? 'bg-muted' : ''
                    }`}
                  >
                    <div className="font-medium">{item.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {item.category} · {item.canonicalUnit}
                    </div>
                  </button>
                ))
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setCreating(true)}
            >
              <Plus className="mr-2 h-4 w-4" />
              Crear nuevo en catálogo
            </Button>
            <DialogFooter>
              <Button variant="outline" onClick={handleClose} disabled={saving}>
                Cancelar
              </Button>
              <Button
                onClick={() => selectedId && handleLink(selectedId)}
                disabled={!selectedId || saving}
              >
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Vincular
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
