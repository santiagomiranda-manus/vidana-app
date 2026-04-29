'use client';

/**
 * I1 — Funnel metrics strip rendered above the kanban columns.
 *
 * Pure presentational: takes the same `prospects` array the pipeline uses,
 * groups by active stage, and shows count + share of pipeline. No
 * extra Firestore reads — reuses the parent's already-loaded snapshot.
 *
 * Closed stages (won/lost) are intentionally excluded — those have their
 * own tray at the bottom of the pipeline.
 */

import { useMemo } from 'react';
import { ACTIVE_PROSPECT_STAGES } from '@/lib/types';
import type { Prospect, ProspectStage } from '@/lib/types';
import { stageLabel, stageBadgeClasses } from './stage-styles';
import { cn } from '@/lib/utils';

interface FunnelMetricsRowProps {
  prospects: Prospect[];
}

export function FunnelMetricsRow({ prospects }: FunnelMetricsRowProps) {
  const counts = useMemo(() => {
    const map = new Map<ProspectStage, number>();
    for (const stage of ACTIVE_PROSPECT_STAGES) map.set(stage, 0);
    for (const p of prospects) {
      if (ACTIVE_PROSPECT_STAGES.includes(p.stage)) {
        map.set(p.stage, (map.get(p.stage) ?? 0) + 1);
      }
    }
    return map;
  }, [prospects]);

  const total = useMemo(
    () => ACTIVE_PROSPECT_STAGES.reduce((acc, s) => acc + (counts.get(s) ?? 0), 0),
    [counts],
  );

  return (
    <div className="rounded-lg border bg-card p-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
      {ACTIVE_PROSPECT_STAGES.map((stage) => {
        const count = counts.get(stage) ?? 0;
        const share = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <div
            key={stage}
            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-muted/30"
          >
            <div className="min-w-0">
              <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium', stageBadgeClasses(stage))}>
                {stageLabel(stage)}
              </span>
            </div>
            <div className="text-right shrink-0">
              <div className="text-base font-semibold leading-none tabular-nums">{count}</div>
              {total > 0 && (
                <div className="text-[10px] text-muted-foreground leading-none mt-0.5 tabular-nums">{share}%</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
