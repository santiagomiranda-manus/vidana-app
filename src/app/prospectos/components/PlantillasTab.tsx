'use client';

import { useState, useMemo } from 'react';
import { collection, query, orderBy, doc, deleteDoc } from 'firebase/firestore';
import { Plus, FileText, Pencil, Trash2, Loader2 } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import type { EmailTemplate } from '@/lib/types';
import { stageLabel, stageBadgeClasses } from './stage-styles';
import { EmailTemplateFormDialog } from './EmailTemplateFormDialog';
import { cn } from '@/lib/utils';

export function PlantillasTab() {
  const [editing, setEditing] = useState<EmailTemplate | null | undefined>(undefined);
  // undefined = closed, null = create-mode open, EmailTemplate = edit-mode open
  const [deleteCandidate, setDeleteCandidate] = useState<EmailTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { firestore } = useFirebase();
  const { toast } = useToast();

  const templatesQuery = useMemoFirebase(
    () => firestore ? query(collection(firestore, 'emailTemplates'), orderBy('updatedAt', 'desc')) : null,
    [firestore],
  );
  const { data: templates, isLoading } = useCollection<EmailTemplate>(templatesQuery);

  const isFormOpen = editing !== undefined;

  const handleDelete = async () => {
    if (!firestore || !deleteCandidate?.id) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(firestore, 'emailTemplates', deleteCandidate.id));
      toast({ title: 'Plantilla eliminada', description: deleteCandidate.name });
      setDeleteCandidate(null);
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'No se pudo eliminar',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Biblioteca de plantillas</p>
          <p className="text-xs text-muted-foreground">
            Compón aquí, copia al portapapeles desde el detalle del prospecto.
          </p>
        </div>
        <Button onClick={() => setEditing(null)} size="sm">
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Nueva plantilla
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 rounded-md skeleton-shimmer" />
          ))}
        </div>
      ) : !templates || templates.length === 0 ? (
        <EmptyTemplatesState onCreate={() => setEditing(null)} />
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map((t) => (
            <li key={t.id}>
              <TemplateCard
                template={t}
                onEdit={() => setEditing(t)}
                onDelete={() => setDeleteCandidate(t)}
              />
            </li>
          ))}
        </ul>
      )}

      <EmailTemplateFormDialog
        open={isFormOpen}
        onOpenChange={(o) => !o && setEditing(undefined)}
        template={editing ?? null}
        onSaved={() => setEditing(undefined)}
      />

      <AlertDialog open={!!deleteCandidate} onOpenChange={(o) => !o && setDeleteCandidate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta plantilla?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleteCandidate?.name}» se borrará. Los correos ya enviados con esta plantilla no se ven afectados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface TemplateCardProps {
  template: EmailTemplate;
  onEdit: () => void;
  onDelete: () => void;
}

function TemplateCard({ template, onEdit, onDelete }: TemplateCardProps) {
  const subjectPreview = template.subject.length > 60 ? template.subject.slice(0, 60) + '…' : template.subject;
  return (
    <div className="rounded-md border bg-card p-3 hover:border-primary/40 transition-colors">
      <div className="flex items-start justify-between gap-2 mb-1">
        <h4 className="font-semibold text-sm truncate flex-1" title={template.name}>{template.name}</h4>
        {template.stage && (
          <span className={cn('shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[10px]', stageBadgeClasses(template.stage))}>
            {stageLabel(template.stage)}
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground mb-1 truncate" title={template.subject}>
        {subjectPreview}
      </p>
      <p className="text-[11px] text-muted-foreground/70 line-clamp-2">{template.body}</p>
      <div className="flex items-center gap-1 mt-2 -ml-2">
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onEdit}>
          <Pencil className="h-3 w-3 mr-1" />
          Editar
        </Button>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={onDelete}>
          <Trash2 className="h-3 w-3 mr-1" />
          Eliminar
        </Button>
      </div>
    </div>
  );
}

function EmptyTemplatesState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center mb-4">
        <FileText className="h-7 w-7 text-muted-foreground" />
      </div>
      <h3 className="font-semibold mb-1">Crea tu primera plantilla</h3>
      <p className="text-sm text-muted-foreground mb-4 max-w-sm">
        Las plantillas te ahorran reescribir el mismo correo cada vez. Usa variables como{' '}
        <code className="text-xs bg-muted px-1 py-0.5 rounded">{'{{firstName}}'}</code>{' '}
        para personalizar al copiar.
      </p>
      <Button onClick={onCreate}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Nueva plantilla
      </Button>
    </div>
  );
}
