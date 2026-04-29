'use client';

import { useState, useEffect } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Archive, Save, Loader2, MapPin, Globe, Briefcase, Sparkles, Linkedin, UserCheck, UserPlus } from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Prospect } from '@/lib/types';
import { ProspectIdentity } from './ProspectIdentity';
import { StagePopover } from './StagePopover';
import { QuickAddActivity } from './QuickAddActivity';
import { ActivityTimeline } from './ActivityTimeline';
import { ProspectCorreosTab } from './ProspectCorreosTab';

interface ProspectDetailSheetProps {
  prospect: Prospect | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMarcarGanado: () => void;
  onMarcarPerdido: () => void;
}

export function ProspectDetailSheet({
  prospect,
  open,
  onOpenChange,
  onMarcarGanado,
  onMarcarPerdido,
}: ProspectDetailSheetProps) {
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [togglingAssign, setTogglingAssign] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  useEffect(() => {
    setNotesDraft(prospect?.notes ?? '');
  }, [prospect?.id, prospect?.notes]);

  if (!prospect) return null;

  const notesDirty = notesDraft !== (prospect.notes ?? '');

  const handleSaveNotes = async () => {
    if (!firestore || !prospect.id) return;
    setSavingNotes(true);
    try {
      await updateDoc(doc(firestore, 'prospects', prospect.id), {
        notes: notesDraft,
        updatedAt: new Date().toISOString(),
      });
      toast({ title: 'Notas guardadas' });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron guardar las notas',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleArchive = async () => {
    if (!firestore || !prospect.id) return;
    setArchiving(true);
    try {
      await updateDoc(doc(firestore, 'prospects', prospect.id), {
        archived: true,
        updatedAt: new Date().toISOString(),
      });
      toast({ title: 'Prospecto archivado' });
      onOpenChange(false);
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'No se pudo archivar',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setArchiving(false);
    }
  };

  const hasResearch = !!prospect.research;
  const isAssignedToMe = !!user && prospect.assignedTo === user.uid;
  const isAssignedToSomeoneElse = !!prospect.assignedTo && prospect.assignedTo !== user?.uid;

  const handleToggleAssign = async () => {
    if (!firestore || !prospect.id || !user) return;
    setTogglingAssign(true);
    try {
      const next = isAssignedToMe ? null : user.uid;
      await updateDoc(doc(firestore, 'prospects', prospect.id), {
        // null deletes the field on the server; passing null via web SDK
        // sets it to null, which is fine for our predicates (=== uid is false).
        assignedTo: next,
        updatedAt: new Date().toISOString(),
      });
      toast({ title: next ? 'Asignado a ti' : 'Asignación quitada' });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'No se pudo actualizar',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setTogglingAssign(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-xl flex flex-col p-0">
        <SheetHeader className="px-6 pt-6 pb-4 border-b">
          <div className="flex items-start justify-between gap-3">
            <SheetTitle className="sr-only">{prospect.companyName}</SheetTitle>
            <ProspectIdentity prospect={prospect} variant="header" />
          </div>
          <div className="flex items-center justify-between gap-2 mt-3 flex-wrap">
            <StagePopover
              prospect={prospect}
              size="default"
              onMarcarGanado={onMarcarGanado}
              onMarcarPerdido={onMarcarPerdido}
            />
            <div className="flex items-center gap-1">
              <Button
                variant={isAssignedToMe ? 'secondary' : 'ghost'}
                size="sm"
                onClick={handleToggleAssign}
                disabled={togglingAssign || !user}
                className="text-xs"
                title={isAssignedToMe ? 'Quitar asignación' : isAssignedToSomeoneElse ? 'Re-asignar a mí' : 'Asignármelo'}
              >
                {togglingAssign ? <Loader2 className="h-3 w-3 animate-spin" /> : (
                  isAssignedToMe ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />
                )}
                <span className="ml-1.5">
                  {isAssignedToMe ? 'Mío' : isAssignedToSomeoneElse ? 'Tomarlo' : 'Asignármelo'}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleArchive}
                disabled={archiving}
                className="text-muted-foreground"
              >
                {archiving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Archive className="h-3 w-3" />}
                <span className="ml-1.5">Archivar</span>
              </Button>
            </div>
          </div>
        </SheetHeader>

        <Tabs defaultValue="resumen" className="flex-1 flex flex-col overflow-hidden">
          <TabsList className="mx-6 mt-4 self-start">
            <TabsTrigger value="resumen">Resumen</TabsTrigger>
            <TabsTrigger value="actividad">Actividad</TabsTrigger>
            <TabsTrigger value="correos">Correos</TabsTrigger>
            {hasResearch && <TabsTrigger value="research">AI Research</TabsTrigger>}
          </TabsList>

          <TabsContent value="resumen" className="flex-1 overflow-y-auto px-6 py-4 space-y-4 m-0">
            <ResumenContent
              prospect={prospect}
              notesDraft={notesDraft}
              setNotesDraft={setNotesDraft}
              notesDirty={notesDirty}
              savingNotes={savingNotes}
              onSaveNotes={handleSaveNotes}
            />
          </TabsContent>

          <TabsContent value="actividad" className="flex-1 overflow-y-auto px-6 py-4 space-y-4 m-0">
            <QuickAddActivity prospect={prospect} />
            <ActivityTimeline prospectId={prospect.id!} />
          </TabsContent>

          <TabsContent value="correos" className="flex-1 overflow-y-auto px-6 py-4 m-0">
            <ProspectCorreosTab prospect={prospect} />
          </TabsContent>

          {hasResearch && (
            <TabsContent value="research" className="flex-1 overflow-y-auto px-6 py-4 space-y-3 m-0">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-violet-500" />
                Investigación de Claude
              </div>
              <p className="text-xs text-muted-foreground">
                Generado {prospect.research?.generatedAt && new Date(prospect.research.generatedAt).toLocaleString('es-MX')}
              </p>
              <div className="text-sm whitespace-pre-wrap rounded-md border bg-muted/20 p-3">
                {prospect.research?.summary}
              </div>
              {prospect.research?.sources && prospect.research.sources.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1">Fuentes</p>
                  <ul className="space-y-1">
                    {prospect.research.sources.map((s, i) => (
                      <li key={i} className="text-xs">
                        <a href={s} target="_blank" rel="noreferrer" className="text-primary hover:underline break-all">{s}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </TabsContent>
          )}
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}

interface ResumenContentProps {
  prospect: Prospect;
  notesDraft: string;
  setNotesDraft: (s: string) => void;
  notesDirty: boolean;
  savingNotes: boolean;
  onSaveNotes: () => void;
}

function ResumenContent({
  prospect, notesDraft, setNotesDraft, notesDirty, savingNotes, onSaveNotes,
}: ResumenContentProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2 text-sm">
        <Field icon={MapPin} label="Ubicación">
          {[prospect.location.city, prospect.location.state, prospect.location.country].filter(Boolean).join(', ')}
        </Field>
        {prospect.industry && (
          <Field icon={Briefcase} label="Industria">{prospect.industry}</Field>
        )}
        {prospect.website && (
          <Field icon={Globe} label="Sitio web">
            <a href={prospect.website.startsWith('http') ? prospect.website : `https://${prospect.website}`}
               target="_blank" rel="noreferrer" className="text-primary hover:underline break-all">
              {prospect.website}
            </a>
          </Field>
        )}
        {prospect.linkedinUrl && (
          <Field icon={Linkedin} label="LinkedIn">
            <a href={prospect.linkedinUrl.startsWith('http') ? prospect.linkedinUrl : `https://${prospect.linkedinUrl}`}
               target="_blank" rel="noreferrer" className="text-primary hover:underline break-all">
              {prospect.linkedinUrl.replace(/^https?:\/\/(www\.)?/, '')}
            </a>
          </Field>
        )}
      </div>

      {prospect.contacts && prospect.contacts.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">Contactos</p>
          <ul className="space-y-1.5">
            {prospect.contacts.map((c, i) => (
              <li key={i} className="text-sm rounded-md border p-2">
                <div className="font-medium">{c.name}</div>
                {c.role && <div className="text-xs text-muted-foreground">{c.role}</div>}
                {c.email && (
                  <a href={`mailto:${c.email}`} className="text-xs text-primary hover:underline">{c.email}</a>
                )}
                {c.phone && <div className="text-xs text-muted-foreground">{c.phone}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <Label htmlFor="p-notes-edit" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
          Notas
        </Label>
        <Textarea
          id="p-notes-edit"
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          placeholder="Añade contexto, próximos pasos, lo que sea relevante…"
          rows={6}
          className="mt-1"
        />
        {notesDirty && (
          <div className="mt-2 flex justify-end">
            <Button size="sm" onClick={onSaveNotes} disabled={savingNotes}>
              {savingNotes ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <Save className="mr-1.5 h-3 w-3" />}
              Guardar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({
  icon: Icon, label, children,
}: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="h-3.5 w-3.5 mt-0.5 text-muted-foreground shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">{label}</div>
        <div className="text-sm">{children}</div>
      </div>
    </div>
  );
}
