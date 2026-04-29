'use client';

import { Sparkles, Zap, Star, UtensilsCrossed, Swords } from 'lucide-react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Prospect } from '@/lib/types';
import { cn } from '@/lib/utils';
import { isProspectStale } from './prospect-ui-helpers';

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
  // Subline: only show meta that adds real signal. A first-name without a
  // role ("Director") or a generic role ("Director" without a name) is noise
  // on a crowded card — skip it. Show "City · Firstname" only when the
  // contact has a real personal first name (not a role title).
  const ROLE_WORDS = /^(director|directora|direcci[oó]n|gerente|gerencia|jefe|jefa|conmutador|recursos|atenci[oó]n|ventas|servicios|administraci[oó]n|operaciones|investigaci[oó]n|subdirecci[oó]n|delegaci[oó]n|coordinaci[oó]n|oficial|secretari[oa]|titular)/i;
  const firstName = prospect.contacts?.[0]?.name?.split(' ')[0];
  const looksLikeRole = firstName && (ROLE_WORDS.test(firstName) || /^\(/.test(firstName));
  const usefulFirstName = firstName && !looksLikeRole ? firstName : undefined;
  const subline = [prospect.location?.city, usefulFirstName].filter(Boolean).join(' · ');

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

  // Sales-strategy chips. Only render when there's a real signal — keeps
  // cards clean for prospects without rich metadata.
  const showAlta = prospect.priority === 'alta';
  const showCanteenYes = prospect.hasCanteen === 'yes';
  const showCompetitor = !!prospect.competitor;
  const hasAnyChip = showAlta || showCanteenYes || showCompetitor;

  // V2: stale-ring — subtle amber ring when ≥30 days in current active stage.
  // Differs from the day-count chip above (which tracks last_activity_at):
  // this is the "stuck in stage" signal, regardless of whether someone
  // logged a note recently.
  const stale = isProspectStale(prospect);

  return (
    <div className={cn('relative w-full', stale && 'rounded-md ring-1 ring-amber-300/60 ring-offset-1', className)}>
      {isClaudeAdded && (
        <Sparkles
          className="absolute right-0 top-0 h-3 w-3 text-violet-500/70"
          aria-label="Agregado por Claude Code"
        />
      )}
      <div className="flex items-center justify-between gap-2 pr-4">
        <h3
          className={cn(
            'truncate font-semibold min-w-0 flex-1',
            variant === 'header' ? 'text-base' : 'text-[13px] leading-snug',
          )}
          title={prospect.companyName}
        >
          {prospect.companyName}
        </h3>
        {showChip && (
          <span
            className={cn(
              'shrink-0 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none',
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
      <div className="flex items-center justify-between gap-2 pr-4">
        {subline && (
          <p className="truncate text-[11px] text-muted-foreground leading-tight min-w-0 flex-1">{subline}</p>
        )}
        {hasAnyChip && variant === 'card' && (
          <span className="inline-flex items-center gap-1 shrink-0">
            {showAlta && (
              <span
                className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-amber-100 text-amber-700 ring-1 ring-amber-200/60"
                title="Prioridad alta"
                aria-label="Prioridad alta"
              >
                <Star className="h-2 w-2 fill-current" />
              </span>
            )}
            {showCanteenYes && (
              <span
                className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/60"
                title="Comedor confirmado en sitio"
                aria-label="Comedor confirmado en sitio"
              >
                <UtensilsCrossed className="h-2 w-2" />
              </span>
            )}
            {showCompetitor && (
              <span
                className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-zinc-100 text-zinc-600 ring-1 ring-zinc-200/60"
                title={`Competidor probable: ${prospect.competitor}`}
                aria-label={`Competidor probable: ${prospect.competitor}`}
              >
                <Swords className="h-2 w-2" />
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
