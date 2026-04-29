// Stage labels + color classes shared across kanban / lista / detail / widget.
// Funnel-temperature palette: cool→warm follows progression toward win.

import type { ProspectStage, ProspectLostReason } from '@/lib/types';

export function stageLabel(stage: ProspectStage): string {
  switch (stage) {
    case 'cold':         return 'En frío';
    case 'contacted':    return 'Contactado';
    case 'discovery':    return 'Descubrimiento';
    case 'proposal':     return 'Propuesta';
    case 'negotiation':  return 'Negociación';
    case 'closed_won':   return 'Ganado';
    case 'closed_lost':  return 'Perdido';
  }
}

/** Tailwind classes for inline stage chips (badge-style). */
export function stageBadgeClasses(stage: ProspectStage): string {
  switch (stage) {
    case 'cold':         return 'bg-slate-100 text-slate-700';
    case 'contacted':    return 'bg-sky-50 text-sky-700';
    case 'discovery':    return 'bg-indigo-50 text-indigo-700';
    case 'proposal':     return 'bg-violet-50 text-violet-700';
    case 'negotiation':  return 'bg-primary/10 text-primary';
    case 'closed_won':   return 'bg-emerald-50 text-emerald-700';
    case 'closed_lost':  return 'bg-zinc-50 text-zinc-600 line-through opacity-80';
  }
}

/** Top-border color for kanban column headers. */
export function stageColumnAccent(stage: ProspectStage): string {
  switch (stage) {
    case 'cold':         return 'border-t-slate-300';
    case 'contacted':    return 'border-t-sky-400';
    case 'discovery':    return 'border-t-indigo-400';
    case 'proposal':     return 'border-t-violet-400';
    case 'negotiation':  return 'border-t-primary';
    case 'closed_won':   return 'border-t-emerald-500';
    case 'closed_lost':  return 'border-t-zinc-400';
  }
}

export function lostReasonLabel(reason: ProspectLostReason): string {
  switch (reason) {
    case 'price':        return 'Precio';
    case 'fit':          return 'No es buen fit';
    case 'budget':       return 'Sin presupuesto';
    case 'no_response':  return 'No respondieron';
    case 'competitor':   return 'Competidor';
    case 'timing':       return 'Mal momento';
    case 'other':        return 'Otro';
  }
}

export const LOST_REASONS: ProspectLostReason[] = [
  'price', 'fit', 'budget', 'no_response', 'competitor', 'timing', 'other',
];
