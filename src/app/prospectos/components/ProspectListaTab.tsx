'use client';

import { useState, useMemo } from 'react';
import { collection, query, where, orderBy, doc, updateDoc } from 'firebase/firestore';
import { Search, Users, Plus, Archive, Loader2, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FilterChipsBar } from './FilterChipsBar';
import { DensityToggle } from './DensityToggle';
import {
  SAVED_FILTERS, findSavedFilter, useDensity, densityPadding, daysInStage,
  type SavedFilterId,
} from './prospect-ui-helpers';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import type { Prospect } from '@/lib/types';
import { ProspectIdentity } from './ProspectIdentity';
import { stageLabel, stageBadgeClasses } from './stage-styles';
import { cn } from '@/lib/utils';

interface ProspectListaTabProps {
  onOpenProspect: (id: string) => void;
  onAddProspect: () => void;
}

type SortKey = 'updatedAt' | 'daysInStage';
type SortDir = 'asc' | 'desc';

export function ProspectListaTab({ onOpenProspect, onAddProspect }: ProspectListaTabProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [filterId, setFilterId] = useState<SavedFilterId>('all');
  const [density, setDensity] = useDensity();
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const prospectsQuery = useMemoFirebase(
    () => firestore
      ? query(
          collection(firestore, 'prospects'),
          where('archived', '==', false),
          orderBy('updatedAt', 'desc'),
        )
      : null,
    [firestore],
  );

  const { data: prospects, isLoading } = useCollection<Prospect>(prospectsQuery);

  const filtered = useMemo(() => {
    if (!prospects) return [];
    // Accent-insensitive — "queretaro" matches "Querétaro".
    const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const needle = stripAccents(search.toLowerCase());
    const filterDef = findSavedFilter(filterId);
    const matchesSearch = (p: Prospect) => {
      if (!needle) return true;
      const hay = stripAccents([
        p.companyName,
        p.location?.city,
        p.location?.state,
        p.industry,
        ...(p.contacts || []).flatMap(c => [c.name, c.role, c.email]),
      ].filter(Boolean).join(' ').toLowerCase());
      return hay.includes(needle);
    };
    const result = prospects.filter(p => matchesSearch(p) && filterDef.test(p, user?.uid));

    // Sort. Default: updatedAt desc (matches Firestore order); alt: daysInStage.
    const sorted = [...result].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'daysInStage') {
        const da = daysInStage(a) ?? -1;
        const db = daysInStage(b) ?? -1;
        cmp = da - db;
      } else {
        cmp = (a.updatedAt ?? '').localeCompare(b.updatedAt ?? '');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [prospects, search, filterId, user?.uid, sortKey, sortDir]);

  // Counts per saved filter — across the search-filtered population.
  const filterCounts = useMemo(() => {
    const counts: Partial<Record<SavedFilterId, number>> = {};
    if (!prospects) return counts;
    const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const needle = stripAccents(search.toLowerCase());
    const matchesSearch = (p: Prospect) => {
      if (!needle) return true;
      const hay = stripAccents([
        p.companyName, p.location?.city, p.location?.state, p.industry,
        ...(p.contacts || []).flatMap(c => [c.name, c.role, c.email]),
      ].filter(Boolean).join(' ').toLowerCase());
      return hay.includes(needle);
    };
    const visible = prospects.filter(matchesSearch);
    for (const f of SAVED_FILTERS) {
      counts[f.id] = visible.filter(p => f.test(p, user?.uid)).length;
    }
    return counts;
  }, [prospects, search, user?.uid]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir(key === 'daysInStage' ? 'desc' : 'desc');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 rounded-md skeleton-shimmer" />
        ))}
      </div>
    );
  }

  if (!prospects || prospects.length === 0) {
    return <EmptyState onAdd={onAddProspect} />;
  }

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleAllVisible = () => {
    const allIds = filtered.map(p => p.id).filter(Boolean) as string[];
    const allSelected = allIds.every(id => selected.has(id));
    setSelected(prev => {
      const next = new Set(prev);
      if (allSelected) {
        allIds.forEach(id => next.delete(id));
      } else {
        allIds.forEach(id => next.add(id));
      }
      return next;
    });
  };
  const allVisibleSelected = filtered.length > 0 && filtered.every(p => p.id && selected.has(p.id));
  const someVisibleSelected = filtered.some(p => p.id && selected.has(p.id));

  const handleBulkArchive = async () => {
    if (!firestore) return;
    setArchiving(true);
    let ok = 0, fail = 0;
    for (const id of selected) {
      try {
        await updateDoc(doc(firestore, 'prospects', id), {
          archived: true,
          updatedAt: new Date().toISOString(),
        });
        ok++;
      } catch {
        fail++;
      }
    }
    setArchiving(false);
    setSelected(new Set());
    setArchiveConfirmOpen(false);
    if (fail > 0) {
      toast({
        variant: 'destructive',
        title: `Archivados ${ok}, ${fail} fallaron`,
        description: 'Algunos prospectos no se pudieron archivar. Recarga la página y reintenta.',
      });
    } else {
      toast({ title: `${ok} prospecto${ok === 1 ? '' : 's'} archivado${ok === 1 ? '' : 's'}` });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por empresa, ciudad o contacto…"
            className="pl-8"
          />
        </div>
        <DensityToggle density={density} onChange={setDensity} />
      </div>

      <FilterChipsBar
        active={filterId}
        onChange={setFilterId}
        counts={filterCounts}
        currentUid={user?.uid}
      />

      {selected.size > 0 && (
        <div className="rounded-md border bg-muted/30 px-3 py-2 flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-medium">{selected.size}</span> seleccionado{selected.size === 1 ? '' : 's'}
            <button
              onClick={() => setSelected(new Set())}
              className="ml-3 text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              Limpiar
            </button>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setArchiveConfirmOpen(true)}
            className="text-destructive hover:text-destructive"
          >
            <Archive className="h-3.5 w-3.5 mr-1.5" />
            Archivar seleccionados
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          Sin resultados para «{search}».{' '}
          <button onClick={() => setSearch('')} className="text-primary hover:underline">Limpiar filtros</button>
        </p>
      ) : (
        <div className="rounded-md border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allVisibleSelected || (someVisibleSelected && 'indeterminate')}
                    onCheckedChange={toggleAllVisible}
                    aria-label="Seleccionar todos los visibles"
                  />
                </TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead className="hidden md:table-cell">Ubicación</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead className="hidden md:table-cell">
                  <SortHeader
                    label="Días en etapa"
                    isActive={sortKey === 'daysInStage'}
                    dir={sortDir}
                    onClick={() => toggleSort('daysInStage')}
                  />
                </TableHead>
                <TableHead className="hidden lg:table-cell">
                  <SortHeader
                    label="Última actividad"
                    isActive={sortKey === 'updatedAt'}
                    dir={sortDir}
                    onClick={() => toggleSort('updatedAt')}
                  />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((p) => {
                const isSelected = !!p.id && selected.has(p.id);
                const days = daysInStage(p);
                return (
                  <TableRow
                    key={p.id}
                    className={cn('cursor-pointer', isSelected && 'bg-muted/50')}
                    onClick={(e) => {
                      // Don't open detail when clicking the checkbox cell
                      const target = e.target as HTMLElement;
                      if (target.closest('[data-bulk-checkbox]')) return;
                      if (p.id) onOpenProspect(p.id);
                    }}
                  >
                    <TableCell data-bulk-checkbox className={cn('w-10', densityPadding[density].row)} onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => p.id && toggleSelect(p.id)}
                        aria-label={`Seleccionar ${p.companyName}`}
                      />
                    </TableCell>
                    <TableCell className={cn('max-w-[260px]', densityPadding[density].row)}>
                      <ProspectIdentity prospect={p} />
                    </TableCell>
                    <TableCell className={cn('hidden md:table-cell text-xs text-muted-foreground', densityPadding[density].row)}>
                      {[p.location.city, p.location.state].filter(Boolean).join(', ')}
                    </TableCell>
                    <TableCell className={densityPadding[density].row}>
                      <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-[11px]', stageBadgeClasses(p.stage))}>
                        {stageLabel(p.stage)}
                      </span>
                    </TableCell>
                    <TableCell className={cn('hidden md:table-cell text-xs text-muted-foreground tabular-nums', densityPadding[density].row)}>
                      {days !== null ? `${days}d` : '—'}
                    </TableCell>
                    <TableCell className={cn('hidden lg:table-cell text-xs text-muted-foreground', densityPadding[density].row)}>
                      {p.last_activity_at && formatDistanceToNow(new Date(p.last_activity_at), { addSuffix: true, locale: es })}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={archiveConfirmOpen} onOpenChange={setArchiveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Archivar {selected.size} prospecto{selected.size === 1 ? '' : 's'}?</AlertDialogTitle>
            <AlertDialogDescription>
              Quedarán fuera de las vistas de Pipeline y Lista. Pueden recuperarse desde Firestore si fue un error, pero no hay UI para des-archivar todavía.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiving}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkArchive}
              disabled={archiving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {archiving && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
              Archivar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center mb-4">
        <Users className="h-7 w-7 text-muted-foreground" />
      </div>
      <h3 className="font-semibold mb-1">Aún no hay prospectos</h3>
      <p className="text-sm text-muted-foreground mb-4 max-w-sm">
        Agrega tu primer prospecto manualmente o pídele a Claude Code que investigue uno.
      </p>
      <Button onClick={onAdd}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Agregar prospecto
      </Button>
    </div>
  );
}

function SortHeader({
  label, isActive, dir, onClick,
}: { label: string; isActive: boolean; dir: SortDir; onClick: () => void }) {
  const Icon = !isActive ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 hover:text-foreground transition-colors',
        isActive ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {label}
      <Icon className="h-3 w-3 opacity-70" />
    </button>
  );
}
