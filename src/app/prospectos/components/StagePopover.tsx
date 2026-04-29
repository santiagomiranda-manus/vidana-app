'use client';

import { useState } from 'react';
import { ChevronDown, Trophy, XCircle, Loader2 } from 'lucide-react';
import { runTransaction, doc, collection } from 'firebase/firestore';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { ACTIVE_PROSPECT_STAGES } from '@/lib/types';
import type { Prospect, ProspectStage } from '@/lib/types';
import { stageLabel, stageBadgeClasses } from './stage-styles';
import { cn } from '@/lib/utils';

interface StagePopoverProps {
  prospect: Prospect;
  /** Compact = used inside list rows / cards. Wide = used in detail sheet header. */
  size?: 'compact' | 'default';
  onMarcarGanado: () => void;
  onMarcarPerdido: () => void;
}

/**
 * Button-first stage change. The 5 active stages are radio options;
 * the two closed stages are separated actions that fire callbacks
 * (parent owns the modal/sheet flow for those — they need additional
 * input: linked company for ganado, reason for perdido).
 *
 * Stage change is committed inside `runTransaction` with an `updatedAt`
 * guard so concurrent edits surface as a toast instead of a silent
 * last-write-wins overwrite.
 */
export function StagePopover({
  prospect,
  size = 'compact',
  onMarcarGanado,
  onMarcarPerdido,
}: StagePopoverProps) {
  const [open, setOpen] = useState(false);
  const [pendingStage, setPendingStage] = useState<ProspectStage | null>(null);
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  if (!prospect.id) return null;

  const handleSelectActiveStage = async (target: ProspectStage) => {
    if (!firestore || !user || !prospect.id) return;
    if (target === prospect.stage) {
      setOpen(false);
      return;
    }
    setPendingStage(target);
    setOpen(false);

    const prospectRef = doc(firestore, 'prospects', prospect.id);
    const activitiesRef = collection(firestore, 'prospects', prospect.id, 'activities');
    const now = new Date().toISOString();
    const expectedUpdatedAt = prospect.updatedAt;

    try {
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) throw new Error('not_found');
        const current = snap.data() as Prospect;
        if (current.updatedAt !== expectedUpdatedAt) {
          throw new Error('conflict');
        }
        const fromStage = current.stage;
        const newActivityRef = doc(activitiesRef);
        tx.set(newActivityRef, {
          type: 'stage_change',
          payload: { from: fromStage, to: target },
          at: now,
          by: user.uid,
        });
        tx.update(prospectRef, {
          stage: target,
          stageEnteredAt: now,           // I2: time-in-stage clock resets here
          updatedAt: now,
          last_activity_at: now,
          last_activity_type: 'stage_change',
        });
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'unknown';
      if (msg === 'conflict') {
        toast({
          variant: 'destructive',
          title: 'Cambio en conflicto',
          description: 'Otro usuario actualizó este prospecto. Refresca para ver el estado actual.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'No se pudo cambiar la etapa',
          description: msg === 'not_found' ? 'El prospecto no existe.' : 'Inténtalo de nuevo.',
        });
      }
    } finally {
      setPendingStage(null);
    }
  };

  const isLoading = pendingStage !== null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size={size === 'compact' ? 'sm' : 'default'}
          className={cn(
            'gap-1.5 font-medium',
            size === 'compact' && 'h-7 px-2 text-xs',
          )}
          disabled={isLoading}
        >
          {isLoading && <Loader2 className="h-3 w-3 animate-spin" />}
          <span className={cn('inline-flex items-center gap-1', stageBadgeClasses(prospect.stage))}>
            {stageLabel(prospect.stage)}
          </span>
          <ChevronDown className="h-3 w-3 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-1" align="end">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 px-2 pt-1.5 pb-1">
          Etapa activa
        </div>
        {ACTIVE_PROSPECT_STAGES.map((stage) => {
          const isCurrent = stage === prospect.stage;
          return (
            <button
              key={stage}
              type="button"
              onClick={() => handleSelectActiveStage(stage)}
              className={cn(
                'w-full text-left px-2 py-1.5 text-sm rounded-md flex items-center gap-2 transition-colors',
                isCurrent
                  ? 'bg-primary/10 text-primary font-medium'
                  : 'hover:bg-muted',
              )}
            >
              <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-[11px]', stageBadgeClasses(stage))}>
                {stageLabel(stage)}
              </span>
              {isCurrent && <span className="ml-auto text-[10px] text-muted-foreground">actual</span>}
            </button>
          );
        })}
        <div className="h-px bg-border my-1 mx-1" />
        <button
          type="button"
          onClick={() => { setOpen(false); onMarcarGanado(); }}
          className="w-full text-left px-2 py-1.5 text-sm rounded-md flex items-center gap-2 hover:bg-emerald-50 text-emerald-700"
        >
          <Trophy className="h-3.5 w-3.5" />
          Marcar como ganado
        </button>
        <button
          type="button"
          onClick={() => { setOpen(false); onMarcarPerdido(); }}
          className="w-full text-left px-2 py-1.5 text-sm rounded-md flex items-center gap-2 hover:bg-zinc-100 text-zinc-700"
        >
          <XCircle className="h-3.5 w-3.5" />
          Marcar como perdido
        </button>
      </PopoverContent>
    </Popover>
  );
}
