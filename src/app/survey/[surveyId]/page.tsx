'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { doc, getDoc, collection, addDoc, query, where, getDocs, limit } from 'firebase/firestore';
import { useFirebase } from '@/firebase';
import { type Survey, type SurveyResponse } from '@/lib/types';
import { generateDeviceFingerprint } from '@/lib/device-fingerprint';
import { StarRating } from '@/components/ui/star-rating';
import { EmojiRating } from '@/components/ui/emoji-rating';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Logo } from '@/components/logo';
import { Loader2, CheckCircle2, XCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { motion, AnimatePresence } from 'framer-motion';

// ─── Autosave helpers ──────────────────────────────────────────────────────

function loadDraft(surveyId: string): Record<string, number | string | string[]> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`survey_draft_${surveyId}`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveDraft(surveyId: string, answers: Record<string, number | string | string[]>) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(`survey_draft_${surveyId}`, JSON.stringify(answers)); } catch { /* quota */ }
}

function clearDraft(surveyId: string) {
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(`survey_draft_${surveyId}`); } catch { /* noop */ }
}

// ─── Slide animation variants ──────────────────────────────────────────────

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 200 : -200,
    opacity: 0,
  }),
  center: { x: 0, opacity: 1 },
  exit: (direction: number) => ({
    x: direction < 0 ? 200 : -200,
    opacity: 0,
  }),
};

// ─── Component ─────────────────────────────────────────────────────────────

export default function PublicSurveyPage() {
  const params = useParams();
  const surveyId = params.surveyId as string;
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const [survey, setSurvey] = useState<Survey | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number | string | string[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [direction, setDirection] = useState(0);

  // ── Fetch survey + check fingerprint ──
  useEffect(() => {
    if (!firestore || !surveyId) return;
    (async () => {
      try {
        const snap = await getDoc(doc(firestore, 'surveys', surveyId));
        if (!snap.exists()) {
          setNotFound(true);
          return;
        }
        const surveyData = { id: snap.id, ...snap.data() } as Survey;
        setSurvey(surveyData);

        // Check device fingerprint for duplicate (non-blocking — index may not exist)
        let isDupe = false;
        try {
          const fp = await generateDeviceFingerprint(surveyId);
          const dupeQuery = query(
            collection(firestore, `surveys/${surveyId}/responses`),
            where('deviceFingerprint', '==', fp),
            limit(1)
          );
          const dupeSnap = await getDocs(dupeQuery);
          if (!dupeSnap.empty) {
            isDupe = true;
            setAlreadySubmitted(true);
          }
        } catch {
          // Index may not exist yet or permissions issue — allow survey to load
          console.warn('[survey] Fingerprint check failed, allowing access');
        }

        // Restore draft answers
        const draft = loadDraft(surveyId);
        if (draft && !isDupe) {
          setAnswers(draft);
        }
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [firestore, surveyId]);

  // ── Autosave on answer change ──
  useEffect(() => {
    if (!surveyId || Object.keys(answers).length === 0) return;
    const timer = setTimeout(() => saveDraft(surveyId, answers), 500);
    return () => clearTimeout(timer);
  }, [answers, surveyId]);

  const setAnswer = useCallback((questionId: string, value: number | string | string[]) => {
    setAnswers(prev => ({ ...prev, [questionId]: value }));
  }, []);

  const questions = survey?.questions ?? [];
  const totalQuestions = questions.length;
  const currentQ = questions[currentQuestion];

  // Check if current question is answered (for required validation)
  const isCurrentAnswered = useMemo(() => {
    if (!currentQ) return false;
    const a = answers[currentQ.id];
    if (currentQ.type === 'text') return true; // text is always optional to proceed
    if (currentQ.type === 'multiple_choice') return typeof a === 'string' && a.length > 0;
    if (currentQ.type === 'multi_select') return Array.isArray(a) && a.length > 0;
    if (currentQ.type === 'nps') return typeof a === 'number' && a >= 0;
    return typeof a === 'number' && a > 0;
  }, [currentQ, answers]);

  const canProceed = !currentQ?.required || isCurrentAnswered;

  // Full form validation — require at least 1 question
  const canSubmit = totalQuestions > 0 && (survey?.questions
    .filter(q => q.required)
    .every(q => {
      const a = answers[q.id];
      if (q.type === 'text') return true;
      if (q.type === 'multiple_choice') return typeof a === 'string' && a.length > 0;
      if (q.type === 'multi_select') return Array.isArray(a) && a.length > 0;
      if (q.type === 'nps') return typeof a === 'number' && a >= 0;
      return typeof a === 'number' && a > 0;
    }) ?? false);

  const goNext = () => {
    if (currentQuestion < totalQuestions - 1) {
      setDirection(1);
      setCurrentQuestion(prev => prev + 1);
    }
  };

  const goPrev = () => {
    if (currentQuestion > 0) {
      setDirection(-1);
      setCurrentQuestion(prev => prev - 1);
    }
  };

  const handleSubmit = async () => {
    if (!firestore || !survey || !canSubmit) return;
    setSubmitting(true);
    try {
      const fp = await generateDeviceFingerprint(surveyId);
      const response: Omit<SurveyResponse, 'id'> = {
        surveyId: survey.id!,
        companyId: survey.companyId,
        submittedAt: new Date().toISOString(),
        answers,
        deviceFingerprint: fp,
      };
      await addDoc(collection(firestore, `surveys/${survey.id}/responses`), response);
      clearDraft(surveyId);
      setSubmitted(true);
    } catch {
      setSubmitting(false);
      toast({
        title: 'Error al enviar',
        description: 'Revisa tu conexión e intenta de nuevo.',
        variant: 'destructive',
      });
    }
  };

  const progressPercent = totalQuestions > 0 ? ((currentQuestion + 1) / totalQuestions) * 100 : 0;
  const answeredCount = questions.filter(q => {
    const a = answers[q.id];
    if (q.type === 'text') return typeof a === 'string' && a.trim().length > 0;
    if (q.type === 'multiple_choice') return typeof a === 'string' && a.length > 0;
    if (q.type === 'multi_select') return Array.isArray(a) && a.length > 0;
    if (q.type === 'nps') return typeof a === 'number' && a >= 0;
    return typeof a === 'number' && a > 0;
  }).length;

  // ── Shell wrapper ──
  const Shell = ({ children }: { children: React.ReactNode }) => (
    <div className="min-h-screen bg-gradient-to-b from-[hsl(224,76%,48%)] to-[hsl(224,76%,35%)] flex items-center justify-center p-4">
      {children}
    </div>
  );

  // ── Loading ──
  if (loading) {
    return (
      <Shell>
        <Loader2 className="h-8 w-8 animate-spin text-white/60" />
      </Shell>
    );
  }

  // ── Not found ──
  if (notFound) {
    return (
      <Shell>
        <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl p-8 text-center">
          <XCircle className="h-10 w-10 text-destructive mx-auto mb-3" />
          <p className="font-semibold">Encuesta no encontrada</p>
          <p className="text-sm text-muted-foreground mt-1">
            El enlace puede haber expirado o ser incorrecto.
          </p>
          <p className="text-[10px] text-muted-foreground/60 text-center mt-6">Encuesta de satisfacción · Vidana</p>
        </div>
      </Shell>
    );
  }

  if (!survey) return null;

  // ── Closed ──
  if (survey.status === 'closed') {
    return (
      <Shell>
        <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl p-8 text-center">
          <XCircle className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
          <p className="font-semibold">Esta encuesta está cerrada</p>
          <p className="text-sm text-muted-foreground mt-1">Gracias por tu interés.</p>
          <p className="text-[10px] text-muted-foreground/60 text-center mt-6">Encuesta de satisfacción · Vidana</p>
        </div>
      </Shell>
    );
  }

  // ── Already submitted ──
  if (alreadySubmitted || submitted) {
    return (
      <Shell>
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 200, damping: 20 }}
        >
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl p-8 text-center">
            {/* Animated checkmark */}
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, type: 'spring', stiffness: 300, damping: 15 }}
              className="mx-auto mb-4"
            >
              <div className="h-16 w-16 rounded-full bg-green-100 flex items-center justify-center mx-auto">
                <motion.div
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.5, duration: 0.4 }}
                >
                  <CheckCircle2 className="h-10 w-10 text-green-500" />
                </motion.div>
              </div>
            </motion.div>

            <motion.div
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.4 }}
            >
              <p className="text-xl font-bold">¡Gracias por tu opinión!</p>
              <p className="text-sm text-muted-foreground mt-2">
                Tu respuesta ha sido registrada.
              </p>
              <p className="text-sm text-primary/80 font-medium mt-1">
                Tu retroalimentación nos ayuda a mejorar cada día.
              </p>
            </motion.div>

            <p className="text-[10px] text-muted-foreground/60 text-center mt-8">Encuesta de satisfacción · Vidana</p>
          </div>
        </motion.div>
      </Shell>
    );
  }

  // ── Survey form (card mode) ──
  const isLastQuestion = currentQuestion === totalQuestions - 1;

  return (
    <div className="min-h-screen bg-gradient-to-b from-[hsl(224,76%,48%)] to-[hsl(224,76%,35%)]">
      <div className="max-w-lg mx-auto px-4 py-6">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-xl p-6 mb-4">
          <div className="flex justify-center mb-4">
            <a href="https://vidana.com.mx" target="_blank" rel="noopener noreferrer">
              <Logo />
            </a>
          </div>
          <h1 className="text-lg font-bold text-center">{survey.name}</h1>
          <p className="text-xs text-muted-foreground text-center mt-1">
            Tus respuestas son anónimas
          </p>

          {/* Progress bar */}
          <div className="mt-4">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs text-muted-foreground">
                Pregunta {currentQuestion + 1} de {totalQuestions}
              </span>
              <span className="text-xs text-muted-foreground">
                {answeredCount} respondida{answeredCount !== 1 ? 's' : ''}
              </span>
            </div>
            <Progress value={progressPercent} className="h-1.5" />
          </div>
        </div>

        {/* Question card */}
        <div className="bg-white rounded-2xl shadow-xl p-6 min-h-[280px] flex flex-col">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={currentQuestion}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.25, ease: 'easeInOut' }}
              className="flex-1"
            >
              {currentQ && (
                <div className="space-y-4">
                  <p className="text-sm font-medium leading-snug">
                    <span className="text-muted-foreground mr-1.5">{currentQuestion + 1}.</span>
                    {currentQ.text}
                    {currentQ.required && (
                      <span className="text-destructive ml-1">*</span>
                    )}
                  </p>

                  {currentQ.type === 'star' && (
                    <div className="flex justify-center py-4">
                      <StarRating
                        value={(answers[currentQ.id] as number) || 0}
                        onChange={v => setAnswer(currentQ.id, v)}
                        size="lg"
                      />
                    </div>
                  )}

                  {currentQ.type === 'emoji' && (
                    <div className="flex justify-center py-4">
                      <EmojiRating
                        value={(answers[currentQ.id] as number) || 0}
                        onChange={v => setAnswer(currentQ.id, v)}
                        size="lg"
                      />
                    </div>
                  )}

                  {currentQ.type === 'text' && (
                    <Textarea
                      placeholder="Escribe tu comentario aquí… (opcional)"
                      value={(answers[currentQ.id] as string) || ''}
                      onChange={e => setAnswer(currentQ.id, e.target.value)}
                      className="resize-none"
                      rows={4}
                    />
                  )}

                  {currentQ.type === 'multiple_choice' && currentQ.options && (
                    <div className="flex flex-col gap-2">
                      {currentQ.options.map(option => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setAnswer(currentQ.id, option)}
                          className={`px-4 py-2.5 text-sm text-left rounded-xl border transition-all duration-200 ${
                            answers[currentQ.id] === option
                              ? 'border-primary bg-primary/5 text-primary font-medium'
                              : 'border-border hover:border-primary/30 hover:bg-muted/30'
                          }`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  )}

                  {currentQ.type === 'multi_select' && currentQ.options && (() => {
                    const selected = (Array.isArray(answers[currentQ.id]) ? answers[currentQ.id] : []) as string[];
                    const max = currentQ.maxSelections ?? 3;
                    const atMax = selected.length >= max;
                    return (
                      <div className="flex flex-col gap-2">
                        {currentQ.options.map(option => {
                          const isSelected = selected.includes(option);
                          const isDisabled = !isSelected && atMax;
                          return (
                            <button
                              key={option}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => {
                                const next = isSelected
                                  ? selected.filter(s => s !== option)
                                  : [...selected, option];
                                setAnswer(currentQ.id, next);
                              }}
                              className={`px-4 py-2.5 text-sm text-left rounded-xl border transition-all duration-200 ${
                                isSelected
                                  ? 'border-primary bg-primary/5 text-primary font-medium'
                                  : isDisabled
                                    ? 'border-border opacity-50 cursor-not-allowed'
                                    : 'border-border hover:border-primary/30 hover:bg-muted/30'
                              }`}
                            >
                              {option}
                            </button>
                          );
                        })}
                        <p className="text-xs text-muted-foreground">
                          {selected.length} / {max} seleccionada{selected.length !== 1 ? 's' : ''}
                        </p>
                      </div>
                    );
                  })()}

                  {currentQ.type === 'nps' && (
                    <div>
                      <div className="flex flex-wrap gap-1.5 justify-center">
                        {Array.from({ length: 11 }, (_, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setAnswer(currentQ.id, i)}
                            className={`h-10 w-10 rounded-xl border text-sm font-mono transition-all duration-200 ${
                              answers[currentQ.id] === i
                                ? 'border-primary bg-primary text-white'
                                : 'border-border hover:border-primary/30'
                            }`}
                          >
                            {i}
                          </button>
                        ))}
                      </div>
                      <div className="flex justify-between mt-1.5">
                        <span className="text-xs text-muted-foreground">Nada probable</span>
                        <span className="text-xs text-muted-foreground">Muy probable</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Navigation */}
          <div className="flex items-center justify-between mt-6 pt-4 border-t">
            <Button
              variant="ghost"
              size="sm"
              onClick={goPrev}
              disabled={currentQuestion === 0}
              className="gap-1"
            >
              <ChevronLeft size={16} />
              Anterior
            </Button>

            {/* Question dots */}
            <div className="flex gap-1">
              {questions.map((q, i) => {
                const a = answers[q.id];
                const hasAnswer =
                  q.type === 'text' ? (typeof a === 'string' && a.trim().length > 0) :
                  q.type === 'multiple_choice' ? (typeof a === 'string' && a.length > 0) :
                  q.type === 'multi_select' ? (Array.isArray(a) && a.length > 0) :
                  q.type === 'nps' ? (typeof a === 'number' && a >= 0) :
                  (typeof a === 'number' && a > 0);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => { setDirection(i > currentQuestion ? 1 : -1); setCurrentQuestion(i); }}
                    className={`h-2 rounded-full transition-all duration-200 ${
                      i === currentQuestion
                        ? 'w-6 bg-primary'
                        : hasAnswer
                          ? 'w-2 bg-primary/40'
                          : 'w-2 bg-muted-foreground/20'
                    }`}
                  />
                );
              })}
            </div>

            {isLastQuestion ? (
              <Button
                size="sm"
                onClick={handleSubmit}
                disabled={!canSubmit || submitting}
                className="gap-1"
              >
                {submitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  'Enviar'
                )}
              </Button>
            ) : (
              <Button
                variant={canProceed ? 'default' : 'ghost'}
                size="sm"
                onClick={goNext}
                disabled={!canProceed}
                className="gap-1"
              >
                Siguiente
                <ChevronRight size={16} />
              </Button>
            )}
          </div>
        </div>

        {/* Footer */}
        <p className="text-[10px] text-white/40 text-center mt-4">
          Encuesta de satisfacción · Vidana
        </p>
      </div>
    </div>
  );
}
