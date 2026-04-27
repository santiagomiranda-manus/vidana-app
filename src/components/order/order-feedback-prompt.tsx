'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ThumbsUp, ThumbsDown, X } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { useFirebase, useUser } from '@/firebase';
import { useUserProfile } from '@/context/user-profile-context';
import { useToast } from '@/hooks/use-toast';
import { trackOrderEvent } from '@/lib/order-analytics';
import { cn } from '@/lib/utils';

interface OrderFeedbackPromptProps {
  orderId: string;
  onDismiss: () => void;
}

const NEGATIVE_REASONS = [
  { key: 'tarde', label: 'Tard\u00F3 mucho' },
  { key: 'incompleta', label: 'Lleg\u00F3 incompleta' },
  { key: 'fria', label: 'Estaba fr\u00EDa' },
  { key: 'sabor', label: 'No me gust\u00F3' },
  { key: 'otro', label: 'Otro' },
];

export function OrderFeedbackPrompt({ orderId, onDismiss }: OrderFeedbackPromptProps) {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { userProfile } = useUserProfile();
  const { toast } = useToast();
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (finalRating: 'up' | 'down', finalReason?: string) => {
    if (!firestore || !user || !userProfile?.companyId) {
      onDismiss();
      return;
    }
    setSubmitting(true);
    // Doc ID pattern from rules: `${uid}_${orderId}` enforces 1-per-order rate-limit.
    const docId = `${user.uid}_${orderId}`;
    const ref = doc(firestore, `companies/${userProfile.companyId}/orderFeedback/${docId}`);
    const payload: Record<string, string> = {
      uid: user.uid,
      companyId: userProfile.companyId,
      orderId,
      rating: finalRating,
      timestamp: new Date().toISOString(),
    };
    if (finalReason) payload.reason = finalReason;

    try {
      await setDoc(ref, payload);
      trackOrderEvent('order_feedback_submitted', { rating: finalRating, has_reason: !!finalReason });
      toast({ title: 'Gracias por tu opini\u00F3n' });
      onDismiss();
    } catch (err) {
      console.error('Feedback write failed:', err);
      toast({
        variant: 'destructive',
        title: 'No se pudo enviar',
        description: 'Intenta de nuevo m\u00E1s tarde.',
      });
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 80, opacity: 0 }}
        transition={{ type: 'spring', damping: 24, stiffness: 260 }}
        className="fixed left-0 right-0 z-40 flex justify-center px-4 pointer-events-none"
        style={{ bottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))' }}
        role="dialog"
        aria-label="Tu opini\u00F3n sobre la orden"
      >
        <div className="pointer-events-auto bg-white rounded-2xl shadow-xl border border-border/30 p-4 max-w-sm w-full">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-foreground">
              {rating === 'down' ? '\u00BFQu\u00E9 pas\u00F3?' : '\u00BFC\u00F3mo estuvo tu orden?'}
            </p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Cerrar"
              className="h-6 w-6 flex items-center justify-center rounded-full hover:bg-muted/60 text-muted-foreground"
            >
              <X size={14} />
            </button>
          </div>

          {rating === null ? (
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setRating('up');
                  void submit('up');
                }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors text-sm font-medium"
              >
                <ThumbsUp size={16} /> Bien
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRating('down')}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-full bg-red-50 text-red-700 hover:bg-red-100 transition-colors text-sm font-medium"
              >
                <ThumbsDown size={16} /> Mal
              </button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {NEGATIVE_REASONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setReason(r.key);
                    void submit('down', r.key);
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                    reason === r.key
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-background text-foreground border-border/40 hover:border-foreground/30',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
