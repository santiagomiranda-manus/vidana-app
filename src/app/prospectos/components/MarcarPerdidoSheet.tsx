'use client';

import { useState } from 'react';
import { collection, doc, runTransaction } from 'firebase/firestore';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, XCircle } from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect, ProspectLostReason } from '@/lib/types';
import { LOST_REASONS, lostReasonLabel } from './stage-styles';

interface MarcarPerdidoSheetProps {
  prospect: Prospect | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MarcarPerdidoSheet({ prospect, open, onOpenChange }: MarcarPerdidoSheetProps) {
  const [reason, setReason] = useState<ProspectLostReason | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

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
        if (notes.trim()) updates.lostNotes = notes.trim();
        tx.update(prospectRef, updates);
      });
      toast({ title: 'Marcado como perdido', description: prospect.companyName });
      onOpenChange(false);
      setReason(null);
      setNotes('');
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
                  onClick={() => setReason(r)}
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
            Marcar como perdido
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
