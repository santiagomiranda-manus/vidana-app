'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { collection, query, doc, addDoc } from 'firebase/firestore';
import { useFirebase, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { type Company, type Survey, type SurveyQuestion, type UserProfile } from '@/lib/types';
import { isAdminRole } from '@/lib/constants';
import { SURVEY_QUESTION_LIBRARY } from '@/lib/survey-questions';
import { SURVEY_TEMPLATES } from '@/lib/survey-templates';
import { AppShell, PageHeader } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { QrCodeDisplay } from '@/components/ui/qr-code-display';
import { ShieldAlert, ArrowLeft, Loader2, CheckCircle2, ChevronUp, ChevronDown, GripVertical } from 'lucide-react';
import Link from 'next/link';
import { useToast } from '@/hooks/use-toast';

const TYPE_LABELS: Record<string, string> = {
  star: '⭐ Estrellas',
  emoji: '😊 Emojis',
  text: '✏️ Texto',
  multiple_choice: '📋 Opción múltiple',
  multi_select: '☑️ Multi-selección',
  nps: '📊 NPS',
};

export default function NuevaEncuestaPage() {
  const { user, isLoading: userLoading } = useUser();
  const router = useRouter();
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const userProfileRef = useMemoFirebase(
    () => (firestore && user ? doc(firestore, `users/${user.uid}`) : null),
    [firestore, user]
  );
  const { data: userProfile, isLoading: profileLoading } = useDoc<UserProfile>(userProfileRef);

  const companiesQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'companies')) : null),
    [firestore]
  );
  const { data: companies, isLoading: companiesLoading } = useCollection<Company>(companiesQuery);

  const questionsDocRef = useMemoFirebase(
    () => (firestore ? doc(firestore, 'configuration/surveyQuestions') : null),
    [firestore]
  );
  const { data: questionsDoc } = useDoc<{ questions: SurveyQuestion[] }>(questionsDocRef);
  const questionLibrary: SurveyQuestion[] = questionsDoc?.questions ?? SURVEY_QUESTION_LIBRARY;

  useEffect(() => {
    if (!userLoading && !user) router.push('/login');
  }, [user, userLoading, router]);

  // Form state
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [companyId, setCompanyId] = useState('');
  const [surveyName, setSurveyName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [createdSurveyId, setCreatedSurveyId] = useState<string | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<string | null>(null);

  const surveyUrl = createdSurveyId
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/survey/${createdSurveyId}`
    : '';

  const toggleQuestion = (id: string) => {
    setActiveTemplate(null); // clear template selection when manually toggling
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const applyTemplate = (templateId: string) => {
    const template = SURVEY_TEMPLATES.find(t => t.id === templateId);
    if (!template) return;
    // Only include IDs that exist in the current library
    const validIds = template.questionIds.filter(id => questionLibrary.some(q => q.id === id));
    setSelectedIds(validIds);
    setActiveTemplate(templateId);
  };

  // Reorder selected questions
  const moveSelected = (index: number, direction: 'up' | 'down') => {
    setSelectedIds(prev => {
      const next = [...prev];
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const step1Valid = companyId.length > 0 && surveyName.trim().length > 0;
  const step2Valid = selectedIds.length >= 1;

  const handlePublish = async () => {
    if (!firestore || !user || !step2Valid) return;
    setPublishing(true);
    try {
      // Use selectedIds order (user may have reordered)
      const questionMap = new Map(questionLibrary.map(q => [q.id, q]));
      const orderedQuestions = selectedIds
        .map(id => questionMap.get(id))
        .filter((q): q is SurveyQuestion => !!q);

      const survey: Omit<Survey, 'id'> = {
        name: surveyName.trim(),
        companyId,
        status: 'active',
        questions: orderedQuestions,
        createdAt: new Date().toISOString(),
        createdBy: user.uid,
      };
      const ref = await addDoc(collection(firestore, 'surveys'), survey);
      setCreatedSurveyId(ref.id);
      setStep(3);
    } catch {
      toast({ title: 'Error al publicar la encuesta', variant: 'destructive' });
    } finally {
      setPublishing(false);
    }
  };

  const isLoading = userLoading || profileLoading || companiesLoading;

  if (isLoading) {
    return (
      <AppShell>
        <div className="p-6 lg:p-8 max-w-2xl mx-auto">
          <Skeleton className="h-8 w-48 mb-8" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      </AppShell>
    );
  }

  if (!user || !isAdminRole(userProfile?.role)) {
    return (
      <AppShell>
        <div className="flex h-full items-center justify-center p-8">
          <div className="text-center">
            <ShieldAlert className="h-10 w-10 text-destructive mx-auto mb-3" />
            <p className="font-medium">Acceso Denegado</p>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="p-6 lg:p-8 max-w-2xl mx-auto">
        <PageHeader
          title="Nueva Encuesta"
          subtitle={`Paso ${step} de 3`}
        />

        {/* ── Step 1: Company + Name ── */}
        {step === 1 && (
          <div className="rounded-lg border bg-card shadow-card p-6 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="company">Cocina</Label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger id="company">
                  <SelectValue placeholder="Selecciona una cocina…" />
                </SelectTrigger>
                <SelectContent>
                  {(companies ?? []).map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Nombre de la encuesta</Label>
              <Input
                id="name"
                placeholder="ej. Satisfacción Marzo 2026"
                value={surveyName}
                onChange={e => setSurveyName(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" asChild>
                <Link href="/satisfaccion/encuestas">
                  <ArrowLeft size={14} className="mr-1.5" />Cancelar
                </Link>
              </Button>
              <Button onClick={() => setStep(2)} disabled={!step1Valid}>
                Continuar
              </Button>
            </div>
          </div>
        )}

        {/* ── Step 2: Templates + Question Picker + Reorder ── */}
        {step === 2 && (
          <div className="rounded-lg border bg-card shadow-card p-6 space-y-5">
            {/* Templates */}
            <div>
              <p className="text-sm font-medium mb-2">Plantillas rápidas</p>
              <div className="flex flex-wrap gap-2">
                {SURVEY_TEMPLATES.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => applyTemplate(t.id)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition-all duration-200 ${
                      activeTemplate === t.id
                        ? 'border-primary bg-primary/5 text-primary font-medium'
                        : 'border-border hover:border-primary/30 hover:bg-muted/30'
                    }`}
                  >
                    {t.icon} {t.name}
                  </button>
                ))}
              </div>
              {activeTemplate && (
                <p className="text-xs text-muted-foreground mt-1.5">
                  {SURVEY_TEMPLATES.find(t => t.id === activeTemplate)?.description}
                </p>
              )}
            </div>

            <div className="h-px bg-border" />

            {/* Question picker */}
            <div>
              <p className="text-sm font-medium mb-1">Selecciona las preguntas</p>
              <p className="text-xs text-muted-foreground mb-4">
                {selectedIds.length} seleccionada{selectedIds.length !== 1 ? 's' : ''}
                {selectedIds.length === 0 && (
                  <span className="text-destructive ml-2">— selecciona al menos 1</span>
                )}
              </p>
              <div className="space-y-2 max-h-[40vh] overflow-y-auto pr-1">
                {questionLibrary.map(q => (
                  <div key={q.id} className="flex items-start gap-3">
                    <Checkbox
                      id={q.id}
                      checked={selectedIds.includes(q.id)}
                      onCheckedChange={() => toggleQuestion(q.id)}
                      className="mt-0.5"
                    />
                    <Label htmlFor={q.id} className="leading-snug font-normal cursor-pointer text-sm">
                      {q.text}
                      <span className="ml-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                        {TYPE_LABELS[q.type] ?? q.type}
                      </span>
                    </Label>
                  </div>
                ))}
              </div>
            </div>

            {/* Selected questions order */}
            {selectedIds.length > 0 && (
              <>
                <div className="h-px bg-border" />
                <div>
                  <p className="text-sm font-medium mb-2">Orden de las preguntas</p>
                  <p className="text-xs text-muted-foreground mb-3">Reordena con las flechas</p>
                  <div className="space-y-1.5">
                    {selectedIds.map((id, idx) => {
                      const q = questionLibrary.find(qq => qq.id === id);
                      if (!q) return null;
                      return (
                        <div key={id} className="flex items-center gap-2 p-2 rounded-lg border bg-muted/20">
                          <GripVertical className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="text-xs text-muted-foreground font-mono w-5">{idx + 1}</span>
                          <span className="text-sm flex-1 truncate">{q.text}</span>
                          <div className="flex gap-0.5 shrink-0">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              disabled={idx === 0}
                              onClick={() => moveSelected(idx, 'up')}
                            >
                              <ChevronUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              disabled={idx === selectedIds.length - 1}
                              onClick={() => moveSelected(idx, 'down')}
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-between gap-3">
              <Button variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft size={14} className="mr-1.5" />Atrás
              </Button>
              <Button onClick={handlePublish} disabled={!step2Valid || publishing}>
                {publishing ? (
                  <><Loader2 size={14} className="mr-1.5 animate-spin" />Publicando…</>
                ) : (
                  'Publicar encuesta'
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ── Step 3: Success + QR ── */}
        {step === 3 && createdSurveyId && (
          <div className="rounded-lg border bg-card shadow-card p-6 text-center space-y-6">
            <div>
              <CheckCircle2 className="h-10 w-10 text-green-500 mx-auto mb-3" />
              <p className="text-lg font-semibold">¡Encuesta publicada!</p>
              <p className="text-sm text-muted-foreground mt-1">
                Comparte el QR o el enlace con los empleados de{' '}
                <span className="font-medium">
                  {companies?.find(c => c.id === companyId)?.name ?? ''}
                </span>.
              </p>
            </div>
            <QrCodeDisplay url={surveyUrl} />
            <div className="flex justify-center gap-3">
              <Button variant="outline" onClick={() => router.push('/satisfaccion/encuestas')}>
                Ver todas las encuestas
              </Button>
              <Button onClick={() => router.push(`/satisfaccion/encuestas/${createdSurveyId}`)}>
                Ver resultados
              </Button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
