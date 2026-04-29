'use client';

import { Sparkles, Zap } from 'lucide-react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Prospect } from '@/lib/types';
import { cn } from '@/lib/utils';

interface ProspectIdentityProps {
  prospect: Prospect;
  /** When `true`, render the layout used in the detail-sheet header (larger name) */
  variant?: 'card' | 'header';
  /** Optional click handler — used when card is interactive */
  className?: string;
}

/**
 * Shared identity layout used across kanban card, lista row, detail-sheet
 * header, and dashboard widget. Three things only:
 *  1. company name (truncated)
 *  2. city · primary contact first name (muted)
 *  3. stale-stage chip — only when ≥7 days since last_activity_at
 *
 * Plus a corner Sparkles glyph when `addedVia === 'claude_code'`.
 */
export function ProspectIdentity({ prospect, variant = 'card', className }: ProspectIdentityProps) {
  const isClaudeAdded = prospect.addedVia === 'claude_code';
  const primaryContactFirst = prospect.contacts?.[0]?.name?.split(' ')[0];
  const subline = [prospect.location?.city, primaryContactFirst].filter(Boolean).join(' · ');

  // Stale-chip: days since last_activity_at while still in non-closed stage.
  const isClosed = prospect.stage === 'closed_won' || prospect.stage === 'closed_lost';
  let daysSinceLastActivity: number | null = null;
  if (!isClosed && prospect.last_activity_at) {
    try {
      daysSinceLastActivity = differenceInCalendarDays(new Date(), parseISO(prospect.last_activity_at));
    } catch {
      daysSinceLastActivity = null;
    }
  }
  const showChip = daysSinceLastActivity !== null && daysSinceLastActivity >= 7;
  const isVeryStale = daysSinceLastActivity !== null && daysSinceLastActivity >= 14;

  return (
    <div className={cn('relative w-full', className)}>
      {isClaudeAdded && (
        <Sparkles
          className="absolute right-0 top-0 h-3 w-3 text-violet-500/70"
          aria-label="Agregado por Claude Code"
        />
      )}
      <div className="flex items-start justify-between gap-2 pr-4">
        <h3
          className={cn(
            'truncate font-semibold',
            variant === 'header' ? 'text-base' : 'text-sm',
          )}
          title={prospect.companyName}
        >
          {prospect.companyName}
        </h3>
        {showChip && (
          <span
            className={cn(
              'shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium leading-none',
              isVeryStale
                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                : 'bg-slate-100 text-slate-600',
            )}
          >
            {isVeryStale && <Zap className="h-2.5 w-2.5" />}
            {daysSinceLastActivity}d
          </span>
        )}
      </div>
      {subline && (
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{subline}</p>
      )}
    </div>
  );
}
