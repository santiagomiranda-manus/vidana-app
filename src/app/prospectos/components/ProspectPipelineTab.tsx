'use client';

import { useMemo, useState } from 'react';
import { collection, query, where, orderBy, limit } from 'firebase/firestore';
import { Users, Plus, ChevronDown, Trophy, XCircle, Search } from 'lucide-react';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ACTIVE_PROSPECT_STAGES } from '@/lib/types';
import type { Prospect, ProspectStage } from '@/lib/types';
import { ProspectIdentity } from './ProspectIdentity';
import { stageLabel, stageColumnAccent, stageBadgeClasses } from './stage-styles';
import { cn } from '@/lib/utils';
import { FunnelMetricsRow } from './FunnelMetricsRow';
import { FilterChipsBar } from './FilterChipsBar';
import { DensityToggle } from './DensityToggle';
import {
  SAVED_FILTERS, findSavedFilter, useDensity, densityPadding,
  type SavedFilterId, type Density,
} from './prospect-ui-helpers';

interface ProspectPipelineTabProps {
  onOpenProspect: (id: string) => void;
  onAddProspect: () => void;
}

const COLUMN_LIMIT = 50; // hard cap per column for paint performance
const COLUMN_INITIAL_VISIBLE = 8; // show this many before "Mostrar más" expander
const CLOSED_LIMIT = 100;

export function ProspectPipelineTab({ onOpenProspect, onAddProspect }: ProspectPipelineTabProps) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const [closedExpanded, setClosedExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedStages, setExpandedStages] = useState<Set<ProspectStage>>(new Set());
  const [filterId, setFilterId] = useState<SavedFilterId>('all');
  const [density, setDensity] = useDensity();

  const prospectsQuery = useMemoFirebase(
    () => firestore
      ? query(
          collection(firestore, 'prospects'),
          where('archived', '==', false),
          orderBy('updatedAt', 'desc'),
          limit(COLUMN_LIMIT * ACTIVE_PROSPECT_STAGES.length),
        )
      : null,
    [firestore],
  );

  const closedQuery = useMemoFirebase(
    () => firestore && closedExpanded
      ? query(
          collection(firestore, 'prospects'),
          where('archived', '==', false),
          orderBy('updatedAt', 'desc'),
          limit(CLOSED_LIMIT),
        )
      : null,
    [firestore, closedExpanded],
  );

  const { data: prospects, isLoading } = useCollection<Prospect>(prospectsQuery);
  const { data: closedProspects } = useCollection<Prospect>(closedQuery);

  // Accent-insensitive search across name + city + state + industry + contacts.
  const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const matchesSearch = useMemo(() => {
    const needle = stripAccents(search.trim().toLowerCase());
    return (p: Prospect) => {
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
  }, [search]);

  // Combined predicate: search + saved filter chip.
  const filterDef = findSavedFilter(filterId);
  const passesAll = useMemo(() => {
    return (p: Prospect) => matchesSearch(p) && filterDef.test(p, user?.uid);
  }, [matchesSearch, filterDef, user?.uid]);

  const byStage = useMemo(() => {
    const map = new Map<ProspectStage, Prospect[]>();
    for (const stage of ACTIVE_PROSPECT_STAGES) map.set(stage, []);
    map.set('closed_won', []);
    map.set('closed_lost', []);
    if (prospects) {
      for (const p of prospects) {
        if (!passesAll(p)) continue;
        if (ACTIVE_PROSPECT_STAGES.includes(p.stage)) {
          const arr = map.get(p.stage)!;
          if (arr.length < COLUMN_LIMIT) arr.push(p);
        }
      }
    }
    if (closedProspects) {
      for (const p of closedProspects) {
        if (!passesAll(p)) continue;
        if (p.stage === 'closed_won' || p.stage === 'closed_lost') {
          map.get(p.stage)!.push(p);
        }
      }
    }
    return map;
  }, [prospects, closedProspects, passesAll]);

  // Counts per saved filter (computed against the full active snapshot,
  // independent of which filter is currently selected — so chips show
  // the population size rather than 0 once you pick a different chip).
  const filterCounts = useMemo(() => {
    const counts: Partial<Record<SavedFilterId, number>> = {};
    if (!prospects) return counts;
    const visible = prospects.filter(matchesSearch);
    for (const f of SAVED_FILTERS) {
      counts[f.id] = visible.filter(p => f.test(p, user?.uid)).length;
    }
    return counts;
  }, [prospects, matchesSearch, user?.uid]);

  const toggleStageExpanded = (stage: ProspectStage) => {
    setExpandedStages(prev => {
      const next = new Set(prev);
      if (next.has(stage)) next.delete(stage); else next.add(stage);
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {ACTIVE_PROSPECT_STAGES.map((s) => (
          <div key={s} className="space-y-2">
            <div className="h-6 rounded skeleton-shimmer" />
            <div className="h-20 rounded-xl skeleton-shimmer" />
            <div className="h-20 rounded-xl skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }

  const totalActive = ACTIVE_PROSPECT_STAGES.reduce((acc, s) => acc + (byStage.get(s)?.length ?? 0), 0);
  const onlyOneCold = totalActive === 1 && (byStage.get('cold')?.length ?? 0) === 1;

  if (!prospects || prospects.length === 0) {
    return <PipelineEmptyState onAdd={onAddProspect} />;
  }

  const wonCount = byStage.get('closed_won')?.length ?? 0;
  const lostCount = byStage.get('closed_lost')?.length ?? 0;

  return (
    <div className="space-y-4">
      {/* I1 — Funnel metrics strip (counts + share per active stage) */}
      <FunnelMetricsRow prospects={prospects ?? []} />

      {/* Search + density controls */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="relative max-w-md flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por empresa, ciudad, contacto…"
            className="pl-8 h-9"
          />
        </div>
        <DensityToggle density={density} onChange={setDensity} />
      </div>

      {/* F2 — Saved filter chips */}
      <FilterChipsBar
        active={filterId}
        onChange={setFilterId}
        counts={filterCounts}
        currentUid={user?.uid}
      />

      {/* 5 active columns */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {ACTIVE_PROSPECT_STAGES.map((stage) => (
          <PipelineColumn
            key={stage}
            stage={stage}
            prospects={byStage.get(stage) ?? []}
            onOpenProspect={onOpenProspect}
            onAddProspect={stage === 'cold' ? onAddProspect : undefined}
            expanded={expandedStages.has(stage)}
            onToggleExpanded={() => toggleStageExpanded(stage)}
            density={density}
          />
        ))}
      </div>

      {onlyOneCold && !search && (
        <p className="text-xs text-muted-foreground italic text-center">
          Agrega más prospectos para ver el embudo lleno.
        </p>
      )}

      {/* Closed tray */}
      <div className="border-t pt-4">
        <button
          type="button"
          onClick={() => setClosedExpanded(v => !v)}
          className="w-full flex items-center justify-center gap-3 text-xs text-muted-foreground hover:text-foreground"
        >
          <span className={cn('inline-flex items-center gap-1.5 px-2 py-1 rounded-md', stageBadgeClasses('closed_won'))}>
            <Trophy className="h-3 w-3" />
            Ganados {wonCount > 0 && `(${wonCount})`}
          </span>
          <span className={cn('inline-flex items-center gap-1.5 px-2 py-1 rounded-md', stageBadgeClasses('closed_lost'))}>
            <XCircle className="h-3 w-3" />
            Perdidos {lostCount > 0 && `(${lostCount})`}
          </span>
          <ChevronDown className={cn('h-3 w-3 transition-transform', closedExpanded && 'rotate-180')} />
        </button>
        {closedExpanded && (
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            <ClosedMiniList stage="closed_won" prospects={byStage.get('closed_won') ?? []} onOpen={onOpenProspect} />
            <ClosedMiniList stage="closed_lost" prospects={byStage.get('closed_lost') ?? []} onOpen={onOpenProspect} />
          </div>
        )}
      </div>
    </div>
  );
}

interface PipelineColumnProps {
  stage: ProspectStage;
  prospects: Prospect[];
  onOpenProspect: (id: string) => void;
  onAddProspect?: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  density: Density;
}

function PipelineColumn({
  stage, prospects, onOpenProspect, onAddProspect, expanded, onToggleExpanded, density,
}: PipelineColumnProps) {
  const visibleCount = expanded ? prospects.length : Math.min(prospects.length, COLUMN_INITIAL_VISIBLE);
  const hidden = prospects.length - visibleCount;
  const visible = prospects.slice(0, visibleCount);

  return (
    <div className={cn('rounded-lg border bg-card border-t-2 flex flex-col min-h-[200px]', stageColumnAccent(stage))}>
      <div className="px-2.5 py-1.5 border-b flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium', stageBadgeClasses(stage))}>
            {stageLabel(stage)}
          </span>
          <span className="text-[11px] text-muted-foreground">{prospects.length}</span>
        </div>
        {onAddProspect && (
          <button
            type="button"
            onClick={onAddProspect}
            className="text-muted-foreground hover:text-foreground"
            title="Agregar prospecto"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="p-1.5 space-y-1.5 flex-1 overflow-y-auto">
        {prospects.length === 0 ? (
          <p className="text-[11px] text-muted-foreground/70 italic text-center py-3">vacío</p>
        ) : (
          visible.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => p.id && onOpenProspect(p.id)}
              className={cn(
                'w-full text-left rounded-md border bg-background hover:bg-muted/40 transition-colors',
                densityPadding[density].card,
              )}
            >
              <ProspectIdentity prospect={p} />
            </button>
          ))
        )}
        {hidden > 0 && (
          <button
            type="button"
            onClick={onToggleExpanded}
            className="w-full text-[11px] text-muted-foreground hover:text-foreground py-1.5 hover:bg-muted/30 rounded transition-colors"
          >
            Mostrar {hidden} más ↓
          </button>
        )}
        {expanded && prospects.length > COLUMN_INITIAL_VISIBLE && (
          <button
            type="button"
            onClick={onToggleExpanded}
            className="w-full text-[11px] text-muted-foreground hover:text-foreground py-1.5 hover:bg-muted/30 rounded transition-colors"
          >
            Mostrar menos ↑
          </button>
        )}
      </div>
    </div>
  );
}

function ClosedMiniList({
  stage, prospects, onOpen,
}: { stage: ProspectStage; prospects: Prospect[]; onOpen: (id: string) => void }) {
  return (
    <div className={cn('rounded-md border bg-card overflow-hidden')}>
      <div className={cn('px-3 py-1.5 flex items-center gap-2 border-b text-[11px] font-medium', stageBadgeClasses(stage))}>
        {stageLabel(stage)}
        <span className="opacity-70">({prospects.length})</span>
      </div>
      {prospects.length === 0 ? (
        <p className="text-[11px] text-muted-foreground/70 italic text-center py-3">Ninguno aún</p>
      ) : (
        <ul className="divide-y">
          {prospects.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => p.id && onOpen(p.id)}
                className="w-full text-left px-3 py-2 hover:bg-muted/40 transition-colors"
              >
                <div className="text-sm font-medium truncate">{p.companyName}</div>
                <div className="text-[11px] text-muted-foreground truncate">{p.location.city}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PipelineEmptyState({ onAdd }: { onAdd: () => void }) {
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
