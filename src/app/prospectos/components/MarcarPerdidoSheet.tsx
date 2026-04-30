'use client';

import { useState } from 'react';
import { collection, doc, runTransaction } from 'firebase/firestore';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, XCircle, Clock } from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect, ProspectLostReason } from '@/lib/types';
import { LOST_REASONS, lostReasonLabel } from './stage-styles';

interface MarcarPerdidoSheetProps {
  prospect: Prospect | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Close-lost flow.
 *
 * [NEW] Snooze / Recycle feature:
 * When the operator selects "Timing" as the lost reason, a date picker
 * appears asking "¿Cuándo retomar?" If a date is set, the prospect is
 * marked `closed_lost` as normal BUT also gets a `nextActionAt` set to
 * that date. The `ProximasAccionesWidget` on /selection will surface it
 * again when the date arrives, so warm leads aren't forgotten in the
 * closed tray.
 *
 * The snooze date is also recorded in `lostNotes` for transparency in
 * the activity timeline.
 */
export function MarcarPerdidoSheet({ prospect, open, onOpenChange }: MarcarPerdidoSheetProps) {
  const [reason, setReason] = useState<ProspectLostReason | null>(null);
  const [notes, setNotes] = useState('');
  const [snoozeDate, setSnoozeDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const showSnooze = reason === 'timing';

  const handleConfirm = async () => {
    if (!firestore || !user || !prospect?.id || !reason) return;
    setSubmitting(true);
    const now = new Date().toISOString();
    const expectedUpdatedAt = prospect.updatedAt;
    const prospectRef = doc(firestore, 'prospects', prospect.id);
    const activitiesRef = collection(firestore, 'prospects', prospect.id, 'activities');

    try {
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) throw new Error('not_found');
        const current = snap.data() as Prospect;
        if (current.updatedAt !== expectedUpdatedAt) throw new Error('conflict');
        const fromStage = current.stage;
        const newActivityRef = doc(activitiesRef);

        // Build notes string — include snooze date if set
        let finalNotes = notes.trim();
        if (showSnooze && snoozeDate) {
          const snoozeDateFormatted = new Date(snoozeDate).toLocaleDateString('es-MX', {
            year: 'numeric', month: 'long', day: 'numeric',
          });
          const snoozeNote = `Pospuesto para retomar el ${snoozeDateFormatted}.`;
          finalNotes = finalNotes ? `${finalNotes}\n\n${snoozeNote}` : snoozeNote;
        }

        tx.set(newActivityRef, {
          type: 'stage_change',
          payload: { from: fromStage, to: 'closed_lost' },
          at: now,
          by: user.uid,
        });

        const updates: Record<string, any> = {
          stage: 'closed_lost',
          stageEnteredAt: now,
          lostReason: reason,
          updatedAt: now,
          last_activity_at: now,
          last_activity_type: 'stage_change',
        };
        if (finalNotes) updates.lostNotes = finalNotes;

        // [NEW] Snooze: set nextActionAt so the dashboard widget resurfaces
        // this prospect when the timing window opens.
        if (showSnooze && snoozeDate) {
          updates.nextActionAt = new Date(snoozeDate).toISOString();
        }

        tx.update(prospectRef, updates);
      });

      const snoozeMsg = showSnooze && snoozeDate
        ? ` Se recordará el ${new Date(snoozeDate).toLocaleDateString('es-MX', { month: 'short', day: 'numeric', year: 'numeric' })}.`
        : '';
      toast({ title: 'Marcado como perdido', description: `${prospect.companyName}.${snoozeMsg}` });
      onOpenChange(false);
      setReason(null);
      setNotes('');
      setSnoozeDate('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown';
      toast({
        variant: 'destructive',
        title: msg === 'conflict' ? 'Cambio en conflicto' : 'No se pudo marcar como perdido',
        description: msg === 'conflict'
          ? 'Otro usuario actualizó este prospecto. Refresca para ver el estado actual.'
          : 'Inténtalo de nuevo.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!prospect) return null;

  // Minimum snooze date: tomorrow
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const minDate = tomorrow.toISOString().split('T')[0];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <XCircle className="h-5 w-5 text-zinc-600" />
            Marcar como perdido
          </SheetTitle>
          <SheetDescription>
            Selecciona la razón principal para <span className="font-semibold">{prospect.companyName}</span>.
            Esto alimenta el reporte de razones por las que perdemos prospectos.
          </SheetDescription>
        </SheetHeader>

        <div className="py-4 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Razón <span className="text-destructive">*</span></p>
            <div className="grid grid-cols-2 gap-2">
              {LOST_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => { setReason(r); if (r !== 'timing') setSnoozeDate(''); }}
                  className={`text-sm rounded-md border p-2 text-left transition-colors ${
                    reason === r
                      ? 'border-zinc-600 bg-zinc-100 text-zinc-900'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  {lostReasonLabel(r)}
                </button>
              ))}
            </div>
          </div>

          {/* [NEW] Snooze picker — only shown when reason = timing */}
          {showSnooze && (
            <div className="rounded-md border border-sky-200 bg-sky-50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-sky-800 text-xs font-semibold">
                <Clock className="h-3.5 w-3.5" />
                Posponer y retomar más adelante
              </div>
              <p className="text-xs text-sky-700/80">
                Si el timing es el problema, elige una fecha para que el prospecto reaparezca en tu tablero automáticamente.
              </p>
              <div className="flex items-center gap-2">
                <Label htmlFor="mp-snooze" className="text-xs whitespace-nowrap text-sky-800">¿Cuándo retomar?</Label>
                <Input
                  id="mp-snooze"
                  type="date"
                  min={minDate}
                  value={snoozeDate}
                  onChange={(e) => setSnoozeDate(e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              {snoozeDate && (
                <p className="text-[11px] text-sky-700">
                  Aparecerá en "Próximas acciones" el {new Date(snoozeDate).toLocaleDateString('es-MX', { weekday: 'long', month: 'long', day: 'numeric' })}.
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Detalles (opcional)</p>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="¿Algo específico que quieras recordar?"
              rows={3}
            />
          </div>
        </div>

        <SheetFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={submitting || !reason}
            variant="secondary"
          >
            {submitting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            {showSnooze && snoozeDate ? 'Marcar como perdido y posponer' : 'Marcar como perdido'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
