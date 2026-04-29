'use client';

import { useState, useMemo } from 'react';
import { collection, query, where, orderBy } from 'firebase/firestore';
import { Search, Users, Plus } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import type { Prospect } from '@/lib/types';
import { ProspectIdentity } from './ProspectIdentity';
import { stageLabel, stageBadgeClasses } from './stage-styles';
import { cn } from '@/lib/utils';

interface ProspectListaTabProps {
  onOpenProspect: (id: string) => void;
  onAddProspect: () => void;
}

export function ProspectListaTab({ onOpenProspect, onAddProspect }: ProspectListaTabProps) {
  const [search, setSearch] = useState('');
  const { firestore } = useFirebase();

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
    if (!search.trim()) return prospects;
    // Accent-insensitive — "queretaro" matches "Querétaro".
    const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const needle = stripAccents(search.toLowerCase());
    return prospects.filter(p => {
      const hay = stripAccents([
        p.companyName,
        p.location?.city,
        p.location?.state,
        p.industry,
        ...(p.contacts || []).flatMap(c => [c.name, c.role, c.email]),
      ].filter(Boolean).join(' ').toLowerCase());
      return hay.includes(needle);
    });
  }, [prospects, search]);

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

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por empresa, ciudad o contacto…"
          className="pl-8"
        />
      </div>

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
                <TableHead>Empresa</TableHead>
                <TableHead className="hidden md:table-cell">Ubicación</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead className="hidden lg:table-cell">Última actividad</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((p) => (
                <TableRow
                  key={p.id}
                  className="cursor-pointer"
                  onClick={() => p.id && onOpenProspect(p.id)}
                >
                  <TableCell className="max-w-[260px]">
                    <ProspectIdentity prospect={p} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-xs text-muted-foreground">
                    {[p.location.city, p.location.state].filter(Boolean).join(', ')}
                  </TableCell>
                  <TableCell>
                    <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-[11px]', stageBadgeClasses(p.stage))}>
                      {stageLabel(p.stage)}
                    </span>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">
                    {p.last_activity_at && formatDistanceToNow(new Date(p.last_activity_at), { addSuffix: true, locale: es })}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {prospects.length >= 50 && (
        <p className="text-xs text-muted-foreground italic text-center">
          Mostrando los {prospects.length} más recientes. Paginación llegará cuando crezca el volumen.
        </p>
      )}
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
