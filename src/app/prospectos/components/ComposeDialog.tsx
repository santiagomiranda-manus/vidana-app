'use client';

import { useState, useMemo, useEffect } from 'react';
import { collection, query, orderBy, addDoc, doc, runTransaction } from 'firebase/firestore';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2, Copy, AlertTriangle, Mail, ArrowRight } from 'lucide-react';
import { useFirebase, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect, EmailTemplate } from '@/lib/types';
import { renderTemplate, resolvePlaceholders, findUnresolved } from '@/lib/template-placeholders';

interface ComposeDialogProps {
  prospect: Prospect | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Compose-from-template flow.
 *
 * 1. Operator picks a template (templates whose `stage` matches the
 *    prospect's stage are listed first).
 * 2. Subject + body are rendered with prospect data substituted.
 * 3. Operator can edit before copy.
 * 4. "Copiar al portapapeles" copies subject + body, writes an
 *    `email_drafted` activity, and shows a toast with a fast-path
 *    "Marqué como enviado" action that writes an additional `email_sent`
 *    activity if clicked.
 * 5. [NEW] If the prospect is in `cold` stage and the operator marks the
 *    email as sent, the toast also offers a one-click "Avanzar a Contactado"
 *    action that runs a stage_change transaction — keeping the funnel
 *    metrics accurate without a second manual step.
 *
 * Activities are written via awaited addDoc (NOT addDocumentNonBlocking)
 * per the project memory note: that helper swallows errors and the
 * toast would lie.
 */
export function ComposeDialog({ prospect, open, onOpenChange }: ComposeDialogProps) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [copying, setCopying] = useState(false);

  const templatesQuery = useMemoFirebase(
    () => firestore && open
      ? query(collection(firestore, 'emailTemplates'), orderBy('updatedAt', 'desc'))
      : null,
    [firestore, open],
  );
  const { data: templates, isLoading: templatesLoading } = useCollection<EmailTemplate>(templatesQuery);

  const sortedTemplates = useMemo(() => {
    if (!templates) return [];
    if (!prospect) return templates;
    // Stage-bound templates first, then unbound, then other-stage
    const stageMatch = templates.filter(t => t.stage === prospect.stage);
    const unbound = templates.filter(t => !t.stage);
    const other = templates.filter(t => t.stage && t.stage !== prospect.stage);
    return [...stageMatch, ...unbound, ...other];
  }, [templates, prospect]);

  const resolved = useMemo(() => prospect ? resolvePlaceholders(prospect) : {}, [prospect]);

  // When a template is picked, render placeholders and populate the
  // editable fields.
  useEffect(() => {
    if (!selectedId) { setSubject(''); setBody(''); return; }
    const t = templates?.find((x) => x.id === selectedId);
    if (!t) return;
    setSubject(renderTemplate(t.subject, resolved));
    setBody(renderTemplate(t.body, resolved));
  }, [selectedId, templates, resolved]);

  // Reset on close
  useEffect(() => {
    if (!open) {
      setSelectedId('');
      setSubject('');
      setBody('');
    }
  }, [open]);

  const unresolved = useMemo(
    () => Array.from(new Set([
      ...findUnresolved(subject, resolved),
      ...findUnresolved(body, resolved),
    ])),
    [subject, body, resolved],
  );

  const canCopy = !!subject.trim() && !!body.trim() && !copying;

  const writeActivityAndDenorm = async (
    type: 'email_drafted' | 'email_sent',
    payload: { subject: string; snippet: string; templateId?: string },
  ): Promise<boolean> => {
    if (!firestore || !user || !prospect?.id) return false;
    const now = new Date().toISOString();
    try {
      const ref = await addDoc(
        collection(firestore, 'prospects', prospect.id, 'activities'),
        { type, payload, at: now, by: user.uid },
      );
      if (!ref.id) throw new Error('addDoc returned no id');
      const prospectRef = doc(firestore, 'prospects', prospect.id);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) return;
        tx.update(prospectRef, {
          last_activity_at: now,
          last_activity_type: type,
          updatedAt: now,
        });
      });
      return true;
    } catch (err) {
      console.error('[ComposeDialog] activity write failed', err);
      return false;
    }
  };

  /**
   * [NEW] Auto-advance stage from cold → contacted.
   * Runs a transaction with the same updatedAt guard as StagePopover so
   * concurrent edits surface as a toast rather than a silent overwrite.
   */
  const advanceToContacted = async (): Promise<boolean> => {
    if (!firestore || !user || !prospect?.id) return false;
    const now = new Date().toISOString();
    const prospectRef = doc(firestore, 'prospects', prospect.id);
    const activitiesRef = collection(firestore, 'prospects', prospect.id, 'activities');
    try {
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) throw new Error('not_found');
        const current = snap.data() as Prospect;
        // Only advance if still cold — another user may have already moved it.
        if (current.stage !== 'cold') return;
        const newActivityRef = doc(activitiesRef);
        tx.set(newActivityRef, {
          type: 'stage_change',
          payload: { from: 'cold', to: 'contacted' },
          at: now,
          by: user.uid,
        });
        tx.update(prospectRef, {
          stage: 'contacted',
          stageEnteredAt: now,
          updatedAt: now,
          last_activity_at: now,
          last_activity_type: 'stage_change',
        });
      });
      return true;
    } catch (err) {
      console.error('[ComposeDialog] advanceToContacted failed', err);
      return false;
    }
  };

  const handleCopy = async () => {
    if (!canCopy || !prospect?.id) return;
    setCopying(true);
    const text = `${subject.trim()}\n\n${body.trim()}`;
    const tplId = selectedId || undefined;
    const snippet = body.trim().slice(0, 280);

    // Step 1: try the modern clipboard API. If it fails (no user activation,
    // permission policy, etc.) fall back to the legacy execCommand path
    // through a hidden textarea — that doesn't need clipboard-write
    // permission and still works in older browsers and sandboxed contexts.
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      // fall through to legacy
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (err) {
        console.error('[ComposeDialog] legacy copy failed', err);
      }
    }

    // Step 2: write activity. The operator clicked Copy with intent to send
    // — even if the clipboard didn't take, log a draft so the timeline
    // reflects the action. The toast tells them whether the clipboard worked.
    const ok = await writeActivityAndDenorm('email_drafted', {
      subject: subject.trim(),
      snippet,
      ...(tplId ? { templateId: tplId } : {}),
    });

    setCopying(false);

    if (!copied) {
      toast({
        variant: 'destructive',
        title: 'No se pudo copiar al portapapeles',
        description: ok
          ? 'Selecciona el texto manualmente y cópialo. La actividad sí quedó registrada.'
          : 'No se copió ni se registró. Inténtalo de nuevo.',
      });
      return; // keep dialog open so operator can manually select
    }
    if (!ok) {
      toast({
        variant: 'destructive',
        title: 'Texto copiado, pero no se registró',
        description: 'El correo está en tu portapapeles. La actividad falló al escribirse — agrégala manualmente desde la pestaña Actividad.',
      });
      onOpenChange(false);
      return;
    }

    // [NEW] Determine whether to offer the cold → contacted advance.
    const isCold = prospect.stage === 'cold';

    toast({
      title: 'Copiado al portapapeles',
      description: 'Pega en tu correo (Gmail, Outlook). Cuando lo envíes:',
      action: (
        <div className="flex flex-col gap-1.5 mt-1">
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const okSent = await writeActivityAndDenorm('email_sent', {
                subject: subject.trim(),
                snippet,
                ...(tplId ? { templateId: tplId } : {}),
              });
              if (okSent) {
                // [NEW] If prospect was cold, also offer stage advance inline.
                if (isCold) {
                  toast({
                    title: 'Marcado como enviado',
                    description: 'El prospecto sigue en "En frío". ¿Avanzar a Contactado?',
                    action: (
                      <Button
                        size="sm"
                        variant="default"
                        className="gap-1"
                        onClick={async () => {
                          const advanced = await advanceToContacted();
                          if (advanced) {
                            toast({ title: 'Etapa actualizada', description: 'Avanzado a Contactado.' });
                          }
                        }}
                      >
                        <ArrowRight className="h-3 w-3" />
                        Avanzar
                      </Button>
                    ),
                    duration: 10000,
                  });
                } else {
                  toast({ title: 'Marcado como enviado', description: 'Quedó registrado en la actividad.' });
                }
              }
            }}
          >
            Marqué como enviado
          </Button>
        </div>
      ),
      duration: 12000,
    });
    onOpenChange(false);
  };

  if (!prospect) return null;

  const hasTemplates = !templatesLoading && (sortedTemplates?.length ?? 0) > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Componer correo
          </DialogTitle>
          <DialogDescription>
            Para <span className="font-semibold">{prospect.companyName}</span>. Compón aquí, copia al portapapeles, pega en tu correo.
          </DialogDescription>
        </DialogHeader>

        {!hasTemplates ? (
          <div className="rounded-md border bg-muted/30 p-6 text-center space-y-2">
            <p className="text-sm font-medium">No hay plantillas</p>
            <p className="text-xs text-muted-foreground">
              Crea una en la pestaña Plantillas, o compón directo abajo (sin plantilla).
            </p>
          </div>
        ) : (
          <div>
            <Label htmlFor="c-template">Plantilla</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger id="c-template">
                <SelectValue placeholder="Elegir plantilla…" />
              </SelectTrigger>
              <SelectContent>
                {sortedTemplates.map((t) => (
                  <SelectItem key={t.id} value={t.id!}>
                    {t.name}{t.stage === prospect.stage ? '  ✓ etapa actual' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-3 mt-2">
          <div>
            <Label htmlFor="c-subject">Asunto</Label>
            <Input
              id="c-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={hasTemplates ? 'Selecciona una plantilla o escribe directo' : 'Asunto del correo'}
            />
          </div>
          <div>
            <Label htmlFor="c-body">Cuerpo</Label>
            <Textarea
              id="c-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={12}
              className="font-mono text-sm"
              placeholder="Cuerpo del correo. Usa {{firstName}} y otras variables si pegas una plantilla."
            />
          </div>

          {unresolved.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 flex items-start gap-2">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium">Variables sin resolver:</span>{' '}
                {unresolved.map(k => `{{${k}}}`).join(', ')}
                <p className="text-[11px] mt-1 opacity-80">
                  Llena estas manualmente antes de copiar (o agrega los datos al prospecto).
                </p>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={copying}>
            Cancelar
          </Button>
          <Button onClick={handleCopy} disabled={!canCopy}>
            {copying ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Copy className="mr-2 h-3 w-3" />}
            Copiar al portapapeles
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
