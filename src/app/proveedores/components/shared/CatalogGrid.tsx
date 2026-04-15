'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, query, where, orderBy } from 'firebase/firestore';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Search, Package } from 'lucide-react';
import type { CatalogItem } from '@/lib/types';
import { useBestPrices } from '@/app/proveedores/components/hooks/useBestPrices';
import { CatalogCard } from './CatalogCard';

const PAGE_SIZE = 50;

interface CatalogGridProps {
  mode: 'read' | 'add';
  onCardClick: (item: CatalogItem) => void;
  cart?: Map<string, number>;
  onQuantityChange?: (itemId: string, qty: number) => void;
  onAdd?: (itemId: string) => void;
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
    </div>
  );
}

export function CatalogGrid({
  mode,
  onCardClick,
  cart,
  onQuantityChange,
  onAdd,
}: CatalogGridProps) {
  const { firestore } = useFirebase();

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
  const { data: items, isLoading } = useCollection<CatalogItem>(catalogQuery);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Reset pagination when filters change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [debouncedSearch, activeCategory]);

  const allItems: CatalogItem[] = useMemo(() => items ?? [], [items]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of allItems) {
      if (it.category) set.add(it.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [allItems]);

  const filtered = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    return allItems.filter((it) => {
      if (activeCategory && it.category !== activeCategory) return false;
      if (needle && !it.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [allItems, debouncedSearch, activeCategory]);

  const paged = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  // Only query prices for items currently rendered. Passing the full catalog
  // (4k+ items) fanned out to ~150 parallel Firestore `in` queries and
  // dominated first-paint. Visible-only keeps the initial load bounded and
  // grows naturally as the user paginates.
  const visibleItemIds = useMemo(
    () => paged.map((i) => i.id).filter((id): id is string => !!id),
    [paged],
  );
  const { data: bestPrices } = useBestPrices(visibleItemIds);

  return (
    <div className="flex flex-col gap-4">
      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Buscar por nombre..."
          className="pl-9"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>

      {/* Category chips */}
      {categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Badge
            variant={activeCategory === null ? 'default' : 'outline'}
            className="cursor-pointer"
            onClick={() => setActiveCategory(null)}
          >
            Todas
          </Badge>
          {categories.map((cat) => (
            <Badge
              key={cat}
              variant={activeCategory === cat ? 'default' : 'outline'}
              className="cursor-pointer"
              onClick={() => setActiveCategory(cat)}
            >
              {cat}
            </Badge>
          ))}
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <GridSkeleton />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-12 text-center">
          <Package className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm font-medium">Sin resultados</p>
          <p className="text-xs text-muted-foreground">
            {allItems.length === 0
              ? 'Aún no hay ítems en el catálogo.'
              : 'Ajusta los filtros o la búsqueda.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {paged.map((item) => {
              const id = item.id;
              if (!id) return null;
              const qty = cart?.get(id);
              return (
                <CatalogCard
                  key={id}
                  item={item}
                  bestPrice={bestPrices.get(id)}
                  mode={mode}
                  quantity={qty ?? 1}
                  isInCart={qty != null && qty > 0}
                  onClick={() => onCardClick(item)}
                  onQuantityChange={
                    onQuantityChange
                      ? (n) => onQuantityChange(id, n)
                      : undefined
                  }
                  onAdd={onAdd ? () => onAdd(id) : undefined}
                />
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
              >
                Cargar más ({filtered.length - visibleCount} restantes)
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
