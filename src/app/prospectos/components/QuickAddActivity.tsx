'use client';

import { useState } from 'react';
import { addDoc, collection, doc, runTransaction } from 'firebase/firestore';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Plus, Mail, Phone, Users, StickyNote, Clock, Loader2, ChevronDown,
} from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect, ProspectActivityType } from '@/lib/types';

interface QuickAddActivityProps {
  prospect: Prospect;
  onLogged?: () => void;
}

type FormType = 'note' | 'email_sent' | 'call' | 'meeting' | 'follow_up';

const TYPE_META: Record<FormType, { icon: React.ComponentType<{ className?: string }>; label: string }> = {
  note:        { icon: StickyNote, label: 'Nota' },
  email_sent:  { icon: Mail,       label: 'Email enviado' },
  call:        { icon: Phone,      label: 'Llamada' },
  meeting:     { icon: Users,      label: 'Reunión' },
  follow_up:   { icon: Clock,      label: 'Próxima acción' },
};

export function QuickAddActivity({ prospect, onLogged }: QuickAddActivityProps) {
  const [activeType, setActiveType] = useState<FormType>('note');
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [snippet, setSnippet] = useState('');
  const [summary, setSummary] = useState('');
  const [duration, setDuration] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const reset = () => {
    setText(''); setSubject(''); setSnippet(''); setSummary(''); setDuration('');
    setDueAt(''); setFollowUpNote('');
  };

  const handleSelectType = (t: FormType) => {
    setActiveType(t);
    reset();
  };

  const handleSubmit = async () => {
    if (!firestore || !user || !prospect.id) return;

    let payload: Record<string, unknown>;
    const activityType: ProspectActivityType = activeType;
    let nextActionAt: string | undefined;

    if (activeType === 'note') {
      if (!text.trim()) return;
      payload = { text: text.trim() };
    } else if (activeType === 'email_sent') {
      if (!subject.trim()) return;
      payload = {
        subject: subject.trim(),
        snippet: snippet.trim().slice(0, 280),
      };
    } else if (activeType === 'call' || activeType === 'meeting') {
      if (!summary.trim()) return;
      payload = {
        summary: summary.trim(),
        ...(duration.trim() && Number(duration) > 0 ? { durationMin: Number(duration) } : {}),
      };
    } else if (activeType === 'follow_up') {
      if (!dueAt) return;
      payload = {
        dueAt: new Date(dueAt).toISOString(),
        ...(followUpNote.trim() ? { note: followUpNote.trim() } : {}),
      };
      nextActionAt = new Date(dueAt).toISOString();
    } else {
      return;
    }

    setSubmitting(true);
    const now = new Date().toISOString();

    try {
      const activityRef = await addDoc(
        collection(firestore, 'prospects', prospect.id, 'activities'),
        { type: activityType, payload, at: now, by: user.uid },
      );
      if (!activityRef.id) throw new Error('addDoc returned no id');

      // Update parent denorm fields. Use runTransaction to avoid clobbering
      // a concurrent stage-change on updatedAt.
      const prospectRef = doc(firestore, 'prospects', prospect.id);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(prospectRef);
        if (!snap.exists()) throw new Error('not_found');
        const updates: Record<string, any> = {
          last_activity_at: now,
          last_activity_type: activityType,
          updatedAt: now,
        };
        if (nextActionAt) updates.nextActionAt = nextActionAt;
        tx.update(prospectRef, updates);
      });

      toast({ title: 'Actividad registrada', description: TYPE_META[activeType].label });
      reset();
      onLogged?.();
    } catch (err) {
      console.error('[QuickAddActivity] failed', err);
      toast({
        variant: 'destructive',
        title: 'No se pudo registrar la actividad',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const Icon = TYPE_META[activeType].icon;

  return (
    <div className="rounded-md border bg-muted/20 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1.5 h-8 -ml-1">
              <Icon className="h-3.5 w-3.5" />
              {TYPE_META[activeType].label}
              <ChevronDown className="h-3 w-3 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(['note', 'email_sent', 'call', 'meeting', 'follow_up'] as FormType[]).map((t) => {
              const ItemIcon = TYPE_META[t].icon;
              return (
                <DropdownMenuItem key={t} onClick={() => handleSelectType(t)}>
                  <ItemIcon className="mr-2 h-3.5 w-3.5" />
                  {TYPE_META[t].label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {activeType === 'note' && (
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribe una nota…"
          rows={3}
        />
      )}
      {activeType === 'email_sent' && (
        <div className="space-y-2">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Asunto del correo" />
          <Textarea value={snippet} onChange={(e) => setSnippet(e.target.value)} placeholder="Resumen / primeras líneas" rows={3} />
        </div>
      )}
      {(activeType === 'call' || activeType === 'meeting') && (
        <div className="space-y-2">
          <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="¿De qué hablaron?" rows={3} />
          <div className="flex items-center gap-2">
            <Label htmlFor="qa-dur" className="text-xs whitespace-nowrap">Duración (min)</Label>
            <Input id="qa-dur" type="number" min="0" value={duration} onChange={(e) => setDuration(e.target.value)} className="w-24 h-8" />
          </div>
        </div>
      )}
      {activeType === 'follow_up' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="qa-due" className="text-xs whitespace-nowrap">Fecha</Label>
            <Input id="qa-due" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className="h-8" />
          </div>
          <Textarea value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)} placeholder="¿Qué hay que hacer?" rows={2} />
        </div>
      )}

      <div className="flex justify-end">
        <Button size="sm" onClick={handleSubmit} disabled={submitting}>
          {submitting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
          <Plus className="mr-1 h-3 w-3" />
          Registrar
        </Button>
      </div>
    </div>
  );
}
