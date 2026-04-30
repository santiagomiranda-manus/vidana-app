'use client';

import { useState, useMemo } from 'react';
import { collection, doc, query, runTransaction } from 'firebase/firestore';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Trophy, Building2 } from 'lucide-react';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect, Company } from '@/lib/types';

interface MarcarGanadoDialogProps {
  prospect: Prospect | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * On `closed_won` transition, prompt the operator to either:
 * - link to an existing tenant `companies/{id}` (search by name)
 * - skip linking (uncommon — prospect signed but the tenant doc isn't ready yet)
 *
 * Writes go through `runTransaction` with `updatedAt` guard.
 */
export function MarcarGanadoDialog({ prospect, open, onOpenChange }: MarcarGanadoDialogProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [skipLink, setSkipLink] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const companiesQuery = useMemoFirebase(
    () => firestore && open ? query(collection(firestore, 'companies')) : null,
    [firestore, open],
  );
  const { data: companies } = useCollection<Company>(companiesQuery);

  const filtered = useMemo(() => {
    if (!companies) return [];
    if (!search.trim()) return companies.slice(0, 6);
    const needle = search.toLowerCase();
    return companies.filter(c => (c.name || '').toLowerCase().includes(needle)).slice(0, 6);
  }, [companies, search]);

  const handleConfirm = async () => {
    if (!firestore || !user || !prospect?.id) return;
    if (!selectedId && !skipLink) return;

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
          payload: { from: fromStage, to: 'closed_won' },
          at: now,
          by: user.uid,
        });
        const updates: Record<string, any> = {
          stage: 'closed_won',
          stageEnteredAt: now,
          updatedAt: now,
          last_activity_at: now,
          last_activity_type: 'stage_change',
        };
        if (selectedId) updates.linkedCompanyId = selectedId;
        tx.update(prospectRef, updates);

        // [NEW] Bi-directional link: write prospectId back to the company document
        // so the operations team can navigate from a tenant back to its sales history.
        if (selectedId && prospect.id) {
          const companyRef = doc(firestore, 'companies', selectedId);
          tx.update(companyRef, { prospectId: prospect.id });
        }
      });
      toast({ title: '¡Ganado!', description: prospect.companyName });
      onOpenChange(false);
      setSearch(''); setSelectedId(null); setSkipLink(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown';
      toast({
        variant: 'destructive',
        title: msg === 'conflict' ? 'Cambio en conflicto' : 'No se pudo marcar como ganado',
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-emerald-600" />
            Marcar como ganado
          </DialogTitle>
          <DialogDescription>
            Vincula <span className="font-semibold">{prospect.companyName}</span> con su tenant en Vidana, o crea uno nuevo después.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label htmlFor="g-search">Buscar empresa existente</Label>
            <Input
              id="g-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Inditex / Televisa / …"
              autoFocus
            />
          </div>

          <ul className="space-y-1 max-h-56 overflow-y-auto">
            {filtered.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => { setSelectedId(c.id); setSkipLink(false); }}
                  className={`w-full text-left flex items-center gap-2 rounded-md border p-2 text-sm transition-colors ${
                    selectedId === c.id
                      ? 'border-emerald-400 bg-emerald-50'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="truncate">{c.name}</span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="text-xs text-muted-foreground text-center py-2">
                Sin resultados.
              </li>
            )}
          </ul>

          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={skipLink}
              onChange={(e) => { setSkipLink(e.target.checked); if (e.target.checked) setSelectedId(null); }}
            />
            Marcar como ganado sin vincular tenant ahora (lo vinculo después manualmente)
          </label>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={submitting || (!selectedId && !skipLink)}
            className="bg-emerald-600 hover:bg-emerald-700"
          >
            {submitting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            Marcar como ganado
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
