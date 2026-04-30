'use client';

import { useMemo, useState, useCallback } from 'react';
import Link from 'next/link';
import { collection, query, where, limit, doc, addDoc, runTransaction } from 'firebase/firestore';
import { differenceInCalendarDays, parseISO, isToday, isPast } from 'date-fns';
import { Clock, Mail, CheckCircle2, AlertTriangle, Target, X } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import type { Prospect } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * "Próximas acciones — Prospectos" widget on /selection.
 *
 * Surfaces three kinds of nudges for the CRM:
 *   - Prospects with `nextActionAt` due today or overdue
 *   - Cold prospects with no activity in 14+ days (stale top-of-funnel)
 *   - Contacted prospects with no activity in 7+ days (follow-up due)
 *
 * Up to 5 rows. Each row links to the prospect's detail sheet via the
 * `/prospectos?id=...` deep link.
 *
 * Admin-tier only — caller (selection/page.tsx) is responsible for
 * gating render based on isAdminRole().
 *
 * [NEW] Dismiss button: each row has an ✕ button that logs a `follow_up`
 * activity with dueAt = now (effectively clearing the nudge) and resets
 * `nextActionAt` on the prospect document. This lets operators say
 * "I handled this" without navigating to the full CRM page.
 */
export function ProximasAccionesWidget() {
  const { firestore } = useFirebase();
  const { user } = useUser();
  // Track which prospect IDs have been dismissed locally so the row
  // disappears immediately without waiting for a Firestore round-trip.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [dismissing, setDismissing] = useState<Set<string>>(new Set());

  // Pull all non-archived prospects (capped). We partition + sort client-side
  // because the three nudge buckets each apply different filters. Doing one
  // fetch instead of three separate queries also saves a composite index.
  // Uses the auto-created single-field index on `archived` — no composite needed.
  const prospectsQuery = useMemoFirebase(
    () => firestore
      ? query(
          collection(firestore, 'prospects'),
          where('archived', '==', false),
          limit(100),
        )
      : null,
    [firestore],
  );

  const { data: prospects, isLoading } = useCollection<Prospect>(prospectsQuery);

  const items = useMemo(
    () => buildNudges(prospects ?? []).filter(it => !dismissed.has(it.prospect.id ?? '')),
    [prospects, dismissed],
  );

  /**
   * [NEW] Dismiss a nudge by writing a `follow_up` activity with dueAt = now
   * and clearing `nextActionAt` on the parent document.
   */
  const handleDismiss = useCallback(async (prospect: Prospect, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!firestore || !user || !prospect.id) return;
    const id = prospect.id;
    setDismissing(prev => new Set(prev).add(id));
    const now = new Date().toISOString();
    try {
      await addDoc(
        collection(firestore, 'prospects', id, 'activities'),
        {
          type: 'follow_up',
          payload: { dueAt: now, note: 'Marcado como atendido desde el tablero.' },
          at: now,
          by: user.uid,
        },
      );
      const prospectRef = doc(firestore, 'prospects', id);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) return;
        tx.update(prospectRef, {
          nextActionAt: null,
          last_activity_at: now,
          last_activity_type: 'follow_up',
          updatedAt: now,
        });
      });
      setDismissed(prev => new Set(prev).add(id));
    } catch (err) {
      console.error('[ProximasAccionesWidget] dismiss failed', err);
    } finally {
      setDismissing(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  }, [firestore, user]);

  if (isLoading) {
    return (
      <div className="rounded-xl border bg-card p-4 mb-8">
        <div className="h-4 w-40 rounded skeleton-shimmer mb-3" />
        <div className="space-y-2">
          {[0, 1, 2].map(i => <div key={i} className="h-10 rounded skeleton-shimmer" />)}
        </div>
      </div>
    );
  }

  // Don't render the widget at all when the operator has no prospects yet —
  // the empty state would just be noise on /selection.
  if (!prospects || prospects.length === 0) return null;

  return (
    <div className="rounded-xl border bg-card shadow-card mb-8 overflow-hidden">
      <div className="px-4 py-3 border-b flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Target className="h-4 w-4 text-primary shrink-0" />
          <h3 className="text-sm font-semibold truncate">Próximas acciones · Prospectos</h3>
          {items.length > 0 && (
            <span className="text-[11px] text-muted-foreground shrink-0">({items.length})</span>
          )}
        </div>
        <Link href="/prospectos" className="text-[11px] text-primary hover:underline shrink-0">
          Ver todos →
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-muted-foreground flex flex-col items-center gap-1.5">
          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          <span>Todo al día. Sin pendientes hoy.</span>
        </div>
      ) : (
        <ul className="divide-y">
          {items.slice(0, 5).map((it) => {
            const pid = it.prospect.id ?? '';
            const isDismissing = dismissing.has(pid);
            return (
              <li key={pid} className="group relative">
                <Link
                  href={`/prospectos?id=${pid}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/40 transition-colors pr-10"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <NudgeIcon kind={it.kind} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{it.prospect.companyName}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{it.prospect.location?.city}</p>
                    </div>
                  </div>
                  <span className={cn('text-[11px] shrink-0 font-medium', it.urgency === 'overdue' ? 'text-amber-700' : 'text-muted-foreground')}>
                    {it.label}
                  </span>
                </Link>
                {/* [NEW] Dismiss button */}
                <button
                  type="button"
                  title="Marcar como atendido"
                  disabled={isDismissing}
                  onClick={(e) => handleDismiss(it.prospect, e)}
                  className={cn(
                    'absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 rounded flex items-center justify-center',
                    'text-muted-foreground hover:text-foreground hover:bg-muted transition-colors',
                    'opacity-0 group-hover:opacity-100 focus:opacity-100',
                    isDismissing && 'opacity-50 cursor-wait',
                  )}
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {items.length > 5 && (
        <div className="px-4 py-2 border-t bg-muted/20 text-center">
          <Link href="/prospectos" className="text-[11px] text-primary hover:underline">
            Ver {items.length - 5} más →
          </Link>
        </div>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────

type NudgeKind = 'next_action' | 'cold_stale' | 'contacted_stale';

interface Nudge {
  prospect: Prospect;
  kind: NudgeKind;
  label: string;
  urgency: 'overdue' | 'soon';
  rank: number; // lower = more urgent for sort
}

function buildNudges(prospects: Prospect[]): Nudge[] {
  const out: Nudge[] = [];
  const now = new Date();

  for (const p of prospects) {
    if (p.stage === 'closed_won' || p.stage === 'closed_lost') continue;

    // 1) Explicit nextActionAt due
    if (p.nextActionAt) {
      try {
        const due = parseISO(p.nextActionAt);
        if (isPast(due) || isToday(due)) {
          const days = differenceInCalendarDays(now, due);
          out.push({
            prospect: p,
            kind: 'next_action',
            label: days <= 0 ? 'Hoy' : `Hace ${days}d`,
            urgency: days > 0 ? 'overdue' : 'soon',
            rank: -100 + days, // most overdue ranks first
          });
          continue; // don't double-flag for stale stages
        }
      } catch { /* skip malformed date */ }
    }

    // 2) Cold for 14+ days
    if (p.stage === 'cold' && p.last_activity_at) {
      try {
        const days = differenceInCalendarDays(now, parseISO(p.last_activity_at));
        if (days >= 14) {
          out.push({
            prospect: p,
            kind: 'cold_stale',
            label: `${days}d en frío`,
            urgency: days >= 30 ? 'overdue' : 'soon',
            rank: -days,
          });
        }
      } catch { /* skip */ }
      continue;
    }

    // 3) Contacted with no activity in 7+ days
    if (p.stage === 'contacted' && p.last_activity_at) {
      try {
        const days = differenceInCalendarDays(now, parseISO(p.last_activity_at));
        if (days >= 7) {
          out.push({
            prospect: p,
            kind: 'contacted_stale',
            label: `${days}d sin contacto`,
            urgency: days >= 14 ? 'overdue' : 'soon',
            rank: -days + 100, // contacted ranks slightly less urgent than overdue actions
          });
        }
      } catch { /* skip */ }
    }
  }

  out.sort((a, b) => a.rank - b.rank);
  return out;
}

function NudgeIcon({ kind }: { kind: NudgeKind }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (kind) {
    case 'next_action':     return <AlertTriangle className={cn(cls, 'text-amber-600')} />;
    case 'cold_stale':      return <Clock className={cn(cls, 'text-slate-500')} />;
    case 'contacted_stale': return <Mail className={cn(cls, 'text-sky-600')} />;
  }
}
