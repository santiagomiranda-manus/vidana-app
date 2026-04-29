'use client';

import { useState, useMemo } from 'react';
import { collection, query, orderBy } from 'firebase/firestore';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Mail, FileText, PenLine } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { Button } from '@/components/ui/button';
import type { Prospect, ProspectActivity } from '@/lib/types';
import { ComposeDialog } from './ComposeDialog';
import { cn } from '@/lib/utils';

interface ProspectCorreosTabProps {
  prospect: Prospect;
}

/**
 * Outreach log for a prospect: filters the activity timeline to email_*
 * entries, plus a "Componer desde plantilla" button that opens the
 * compose flow.
 *
 * Drafted vs sent are visually distinct.
 */
export function ProspectCorreosTab({ prospect }: ProspectCorreosTabProps) {
  const [composeOpen, setComposeOpen] = useState(false);
  const { firestore } = useFirebase();

  const activitiesQuery = useMemoFirebase(
    () => firestore && prospect.id
      ? query(collection(firestore, 'prospects', prospect.id, 'activities'), orderBy('at', 'desc'))
      : null,
    [firestore, prospect.id],
  );
  const { data: activities, isLoading } = useCollection<ProspectActivity>(activitiesQuery);

  const emails = useMemo(
    () => (activities ?? []).filter(a => a.type === 'email_drafted' || a.type === 'email_sent') as Array<
      Extract<ProspectActivity, { type: 'email_drafted' | 'email_sent' }>
    >,
    [activities],
  );

  return (
    <div className="space-y-3">
      <Button onClick={() => setComposeOpen(true)} className="w-full sm:w-auto">
        <PenLine className="mr-2 h-3.5 w-3.5" />
        Componer desde plantilla
      </Button>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1].map((i) => <div key={i} className="h-12 rounded-md skeleton-shimmer" />)}
        </div>
      ) : emails.length === 0 ? (
        <div className="text-center py-8 text-xs text-muted-foreground">
          <Mail className="h-6 w-6 mx-auto mb-2 opacity-40" />
          <p>Sin correos registrados todavía.</p>
          <p className="mt-1 opacity-70">Compón uno desde una plantilla o registra uno manual desde la pestaña Actividad.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {emails.map((e) => (
            <li
              key={e.id ?? e.at}
              className="rounded-md border bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded',
                    e.type === 'email_sent'
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-700',
                  )}
                >
                  {e.type === 'email_sent' ? <Mail className="h-2.5 w-2.5" /> : <FileText className="h-2.5 w-2.5" />}
                  {e.type === 'email_sent' ? 'Enviado' : 'Borrador copiado'}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {format(parseISO(e.at), "d 'de' MMM, HH:mm", { locale: es })}
                </span>
              </div>
              <p className="text-sm font-medium truncate">«{e.payload.subject}»</p>
              {e.payload.snippet && (
                <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap">
                  {e.payload.snippet}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <ComposeDialog
        prospect={prospect}
        open={composeOpen}
        onOpenChange={setComposeOpen}
      />
    </div>
  );
}
