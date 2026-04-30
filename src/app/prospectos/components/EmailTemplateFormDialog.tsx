'use client';

import { useState, useEffect } from 'react';
import { collection, doc, addDoc, updateDoc } from 'firebase/firestore';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select';
import { Loader2, Info, Sparkles } from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { EmailTemplate, ProspectStage } from '@/lib/types';
import { ACTIVE_PROSPECT_STAGES } from '@/lib/types';
import {
  extractPlaceholders, AVAILABLE_PLACEHOLDERS,
} from '@/lib/template-placeholders';
import { stageLabel } from './stage-styles';

interface EmailTemplateFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template?: EmailTemplate | null; // undefined → create mode
  onSaved: (id: string) => void;
}

// Keys that come from AI enrichment — shown with a special badge
const AI_PLACEHOLDER_KEYS = new Set(['aiSummary', 'competitor', 'priority', 'size']);

export function EmailTemplateFormDialog({
  open, onOpenChange, template, onSaved,
}: EmailTemplateFormDialogProps) {
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [stage, setStage] = useState<ProspectStage | '__none__'>('__none__');
  const [submitting, setSubmitting] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setName(template?.name ?? '');
      setSubject(template?.subject ?? '');
      setBody(template?.body ?? '');
      setStage(template?.stage ?? '__none__');
    }
  }, [open, template]);

  const detectedPlaceholders = Array.from(new Set([
    ...extractPlaceholders(subject),
    ...extractPlaceholders(body),
  ]));

  const knownKeys = new Set(AVAILABLE_PLACEHOLDERS.map((p) => p.key));
  const unknownDetected = detectedPlaceholders.filter((p) => !knownKeys.has(p));

  const canSubmit = name.trim().length > 0 && subject.trim().length > 0 && body.trim().length > 0 && !submitting;

  const handleSave = async () => {
    if (!firestore || !user || !canSubmit) return;
    setSubmitting(true);
    const now = new Date().toISOString();

    try {
      const data: Omit<EmailTemplate, 'id'> = {
        name: name.trim(),
        subject: subject.trim(),
        body: body.trim(),
        placeholders: detectedPlaceholders,
        ...(stage !== '__none__' ? { stage: stage as ProspectStage } : {}),
        createdAt: template?.createdAt ?? now,
        updatedAt: now,
        createdBy: template?.createdBy ?? user.uid,
      };

      if (template?.id) {
        await updateDoc(doc(firestore, 'emailTemplates', template.id), data);
        toast({ title: 'Plantilla actualizada', description: name.trim() });
        onSaved(template.id);
      } else {
        const ref = await addDoc(collection(firestore, 'emailTemplates'), data);
        toast({ title: 'Plantilla creada', description: name.trim() });
        onSaved(ref.id);
      }
      onOpenChange(false);
    } catch (err) {
      console.error('[EmailTemplateForm] save failed', err);
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar la plantilla',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Separate placeholders into basic and AI-enriched groups for display
  const basicPlaceholders = AVAILABLE_PLACEHOLDERS.filter(p => !AI_PLACEHOLDER_KEYS.has(p.key));
  const aiPlaceholders = AVAILABLE_PLACEHOLDERS.filter(p => AI_PLACEHOLDER_KEYS.has(p.key));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {template?.id ? 'Editar plantilla' : 'Nueva plantilla'}
          </DialogTitle>
          <DialogDescription>
            Compón aquí, copia al portapapeles desde el detalle del prospecto. Usa{' '}
            <code className="text-xs bg-muted px-1 py-0.5 rounded">{'{{companyName}}'}</code> y otras variables.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label htmlFor="t-name">Nombre interno <span className="text-destructive">*</span></Label>
            <Input
              id="t-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Primer contacto - Director RH"
            />
          </div>

          <div>
            <Label htmlFor="t-stage">Vincular a etapa (opcional)</Label>
            <Select value={stage} onValueChange={(v) => setStage(v as ProspectStage | '__none__')}>
              <SelectTrigger id="t-stage">
                <SelectValue placeholder="Sin vincular" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sin vincular</SelectItem>
                {ACTIVE_PROSPECT_STAGES.map((s) => (
                  <SelectItem key={s} value={s}>{stageLabel(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground mt-1">
              Vincular sugiere esta plantilla primero al componer para prospectos en esa etapa.
            </p>
          </div>

          <div>
            <Label htmlFor="t-subject">Asunto <span className="text-destructive">*</span></Label>
            <Input
              id="t-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ej: Vidana × {{companyName}} — comedor corporativo"
            />
          </div>

          <div>
            <Label htmlFor="t-body">Cuerpo <span className="text-destructive">*</span></Label>
            <Textarea
              id="t-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Hola {{firstName}}, …"
              rows={10}
              className="font-mono text-sm"
            />
          </div>

          {/* ── Placeholder palette ─────────────────────────────────────── */}
          <div className="rounded-md border bg-muted/30 p-3 space-y-3">
            {/* Basic placeholders */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">
                Variables básicas
              </p>
              <div className="flex flex-wrap gap-1.5">
                {basicPlaceholders.map((p) => {
                  const used = detectedPlaceholders.includes(p.key);
                  return (
                    <span
                      key={p.key}
                      title={p.help}
                      className={`text-[11px] px-1.5 py-0.5 rounded cursor-default ${
                        used
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'bg-background border text-muted-foreground'
                      }`}
                    >
                      {`{{${p.key}}}`}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* AI-enriched placeholders */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5 flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-violet-500" />
                Variables de enriquecimiento IA
              </p>
              <div className="flex flex-wrap gap-1.5">
                {aiPlaceholders.map((p) => {
                  const used = detectedPlaceholders.includes(p.key);
                  return (
                    <span
                      key={p.key}
                      title={p.help}
                      className={`text-[11px] px-1.5 py-0.5 rounded cursor-default ${
                        used
                          ? 'bg-violet-100 text-violet-700 font-medium ring-1 ring-violet-200'
                          : 'bg-background border border-violet-200 text-violet-500'
                      }`}
                    >
                      {`{{${p.key}}}`}
                    </span>
                  );
                })}
              </div>
              <p className="text-[10px] text-muted-foreground mt-1.5">
                Estas variables solo se resuelven si el prospecto tiene datos de enriquecimiento de IA.
              </p>
            </div>

            {unknownDetected.length > 0 && (
              <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 flex items-start gap-1.5">
                <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>
                  Variables no reconocidas: {unknownDetected.map((k) => `{{${k}}}`).join(', ')}.
                  Quedarán sin resolver al componer.
                </span>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!canSubmit}>
            {submitting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
