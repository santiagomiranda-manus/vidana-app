'use client';

import { useMemo } from 'react';
import { collection, query, orderBy } from 'firebase/firestore';
import { format, parseISO, isToday, isYesterday, differenceInCalendarDays } from 'date-fns';
import { es } from 'date-fns/locale';
import { Mail, Phone, Users, StickyNote, ArrowRight, Clock, Sparkles, FileText, BellOff } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import type { ProspectActivity, ProspectActivityType } from '@/lib/types';
import { stageLabel } from './stage-styles';
import { cn } from '@/lib/utils';

interface ActivityTimelineProps {
  prospectId: string;
}

const TYPE_VISUAL: Record<ProspectActivityType, { icon: React.ComponentType<{ className?: string }>; tint: string }> = {
  created:        { icon: Sparkles,     tint: 'bg-violet-100 text-violet-700' },
  stage_change:   { icon: ArrowRight,   tint: 'bg-primary/10 text-primary' },
  note:           { icon: StickyNote,   tint: 'bg-slate-100 text-slate-700' },
  email_drafted:  { icon: FileText,     tint: 'bg-sky-50 text-sky-700' },
  email_sent:     { icon: Mail,         tint: 'bg-sky-100 text-sky-800' },
  call:           { icon: Phone,        tint: 'bg-indigo-100 text-indigo-700' },
  meeting:        { icon: Users,        tint: 'bg-emerald-100 text-emerald-700' },
  follow_up:      { icon: Clock,        tint: 'bg-amber-100 text-amber-700' },
  snoozed:        { icon: BellOff,      tint: 'bg-sky-100 text-sky-700' },
};

function dateGroupLabel(d: Date): string {
  if (isToday(d)) return 'Hoy';
  if (isYesterday(d)) return 'Ayer';
  const days = Math.abs(differenceInCalendarDays(new Date(), d));
  if (days < 7) return 'Esta semana';
  return format(d, "MMMM yyyy", { locale: es });
}

export function ActivityTimeline({ prospectId }: ActivityTimelineProps) {
  const { firestore } = useFirebase();

  const activitiesQuery = useMemoFirebase(
    () => firestore && prospectId
      ? query(collection(firestore, 'prospects', prospectId, 'activities'), orderBy('at', 'desc'))
      : null,
    [firestore, prospectId],
  );

  const { data: activities, isLoading } = useCollection<ProspectActivity>(activitiesQuery);

  const groups = useMemo(() => {
    if (!activities) return [];
    const out: Array<{ label: string; items: ProspectActivity[] }> = [];
    let currentLabel = '';
    let currentItems: ProspectActivity[] = [];
    for (const a of activities) {
      const label = dateGroupLabel(parseISO(a.at));
      if (label !== currentLabel) {
        if (currentItems.length) out.push({ label: currentLabel, items: currentItems });
        currentLabel = label;
        currentItems = [a];
      } else {
        currentItems.push(a);
      }
    }
    if (currentItems.length) out.push({ label: currentLabel, items: currentItems });
    return out;
  }, [activities]);

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 rounded-md skeleton-shimmer" />
        ))}
      </div>
    );
  }

  if (!activities || activities.length === 0) {
    return (
      <p className="text-xs text-muted-foreground italic text-center py-3">
        Sin actividad registrada todavía.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
            {g.label}
          </p>
          <ul className="relative ml-2 border-l border-border pl-4 space-y-2.5">
            {g.items.map((a) => {
              const visual = TYPE_VISUAL[a.type];
              const Icon = visual.icon;
              return (
                <li key={a.id ?? a.at} className="relative">
                  <span
                    className={cn(
                      'absolute -left-[22px] top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full',
                      visual.tint,
                    )}
                  >
                    <Icon className="h-2.5 w-2.5" />
                  </span>
                  <ActivityRow activity={a} />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function ActivityRow({ activity }: { activity: ProspectActivity }) {
  const time = format(parseISO(activity.at), 'HH:mm');
  switch (activity.type) {
    case 'created':
      return (
        <div className="text-sm">
          <span className="font-medium">Prospecto creado</span>
          <span className="ml-2 text-xs text-muted-foreground">· {time}</span>
        </div>
      );
    case 'stage_change':
      return (
        <div className="text-sm">
          <span className="font-medium">Cambio de etapa</span>
          <span className="ml-2 text-xs text-muted-foreground">· {time}</span>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {stageLabel(activity.payload.from)} → {stageLabel(activity.payload.to)}
          </div>
        </div>
      );
    case 'note':
      return (
        <div className="text-sm">
          <span className="font-medium">Nota</span>
          <span className="ml-2 text-xs text-muted-foreground">· {time}</span>
          <p className="mt-0.5 text-xs whitespace-pre-wrap text-foreground/85">{activity.payload.text}</p>
        </div>
      );
    case 'email_sent':
    case 'email_drafted':
      return (
        <div className="text-sm">
          <span className="font-medium">{activity.type === 'email_sent' ? 'Email enviado' : 'Borrador de email'}</span>
          <span className="ml-2 text-xs text-muted-foreground">· {time}</span>
          <div className="mt-0.5 text-xs text-foreground/85">«{activity.payload.subject}»</div>
          {activity.payload.snippet && (
            <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{activity.payload.snippet}</p>
          )}
        </div>
      );
    case 'call':
    case 'meeting': {
      const dur = activity.payload.durationMin;
      return (
        <div className="text-sm">
          <span className="font-medium">{activity.type === 'call' ? 'Llamada' : 'Reunión'}</span>
          <span className="ml-2 text-xs text-muted-foreground">
            · {time}
            {dur ? ` · ${dur} min` : ''}
          </span>
          <p className="mt-0.5 text-xs text-foreground/85">{activity.payload.summary}</p>
        </div>
      );
    }
    case 'follow_up': {
      const due = format(parseISO(activity.payload.dueAt), "d 'de' MMM, HH:mm", { locale: es });
      return (
        <div className="text-sm">
          <span className="font-medium">Próxima acción programada</span>
          <span className="ml-2 text-xs text-muted-foreground">· {time}</span>
          <div className="mt-0.5 text-xs text-foreground/85">Fecha: {due}</div>
          {activity.payload.note && (
            <p className="mt-0.5 text-xs text-muted-foreground">{activity.payload.note}</p>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}
