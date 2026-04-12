'use client';

import { use, useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { doc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Check, Clock, CreditCard, Package, UtensilsCrossed } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';

import { useUser, useFirebase, useMemoFirebase, useDoc } from '@/firebase';
import type { UserProfile, Consumption } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  try {
    const d = parseISO(iso);
    return format(d, "EEEE d 'de' MMMM, yyyy", { locale: es });
  } catch {
    return '';
  }
}

function formatTime(iso: string): string {
  try {
    return format(parseISO(iso), 'h:mm a');
  } catch {
    return '';
  }
}

const paymentLabels: Record<string, string> = {
  cash: 'Efectivo',
  efectivo: 'Efectivo',
  card: 'Tarjeta',
  tarjeta: 'Tarjeta',
  transfer: 'Transferencia',
  transferencia: 'Transferencia',
  nomina: 'N\u00F3mina',
};

// ─── Skeleton ────────────────────────────────────────────────────────────────

function DetailSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-4 w-48" />
      <div className="space-y-3 mt-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex justify-between">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = use(params);
  const router = useRouter();
  const { user } = useUser();
  const { firestore } = useFirebase();

  // Fetch user profile for companyId
  const userProfileRef = useMemoFirebase(
    () => (firestore && user ? doc(firestore, `users/${user.uid}`) : null),
    [firestore, user],
  );
  const { data: userProfile, isLoading: profileLoading } = useDoc<UserProfile>(userProfileRef);

  const companyId = userProfile?.companyId;

  // Fetch consumption doc
  const consumptionRef = useMemoFirebase(
    () =>
      firestore && companyId && orderId
        ? doc(firestore, `companies/${companyId}/consumptions/${orderId}`)
        : null,
    [firestore, companyId, orderId],
  );
  const { data: order, isLoading: orderLoading } = useDoc<Consumption>(consumptionRef);

  const isLoading = profileLoading || orderLoading;

  // Track status transitions for animation (hooks must be before any returns)
  const prevStatusRef = useRef<string | undefined>(undefined);
  const [showCompletedAnim, setShowCompletedAnim] = useState(false);

  useEffect(() => {
    if (!order) return;
    if (prevStatusRef.current === 'pending' && order.status === 'completed') {
      setShowCompletedAnim(true);
      const timer = setTimeout(() => setShowCompletedAnim(false), 3000);
      return () => clearTimeout(timer);
    }
    prevStatusRef.current = order.status;
  }, [order?.status, order]);

  if (isLoading) {
    return <DetailSkeleton />;
  }

  if (!order) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-muted-foreground text-lg font-medium">Orden no encontrada</p>
        <Button
          variant="outline"
          className="mt-6 rounded-full px-6"
          onClick={() => router.push('/order/orders')}
        >
          Volver a {'\u00F3'}rdenes
        </Button>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      {/* Back button + order number header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full h-9 w-9 shrink-0"
          onClick={() => router.push('/order/orders')}
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-mono font-bold">
          Orden #{order.orderNumber ?? '—'}
        </h1>
      </div>

      {/* Order Status Timeline */}
      <div className="mb-6">
        {(() => {
          const hasCompletedItems = order.completedItems && Object.values(order.completedItems).some(v => v);
          const isCompleted = order.status === 'completed';
          const isPreparing = !isCompleted && hasCompletedItems;

          const steps = [
            { label: 'Recibido', done: true },
            { label: 'Preparando', done: isPreparing || isCompleted },
            { label: 'Listo', done: isCompleted },
          ];

          return (
            <div className="flex items-center gap-0">
              {steps.map((step, i) => (
                <div key={step.label} className="flex items-center flex-1">
                  <div className="flex flex-col items-center flex-1">
                    <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                      step.done
                        ? 'bg-green-500 text-white'
                        : i === steps.findIndex(s => !s.done)
                          ? 'bg-primary text-white animate-pulse'
                          : 'bg-muted text-muted-foreground'
                    }`}>
                      {step.done ? '\u2713' : i + 1}
                    </div>
                    <span className={`text-xs mt-1.5 font-medium ${
                      step.done ? 'text-green-600' : 'text-muted-foreground'
                    }`}>
                      {step.label}
                    </span>
                  </div>
                  {i < steps.length - 1 && (
                    <div className={`h-0.5 flex-1 -mx-1 transition-colors ${
                      steps[i + 1].done ? 'bg-green-500' : 'bg-muted'
                    }`} />
                  )}
                </div>
              ))}
            </div>
          );
        })()}
      </div>

      {/* Completion celebration overlay */}
      <AnimatePresence>
        {showCompletedAnim && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none"
          >
            <motion.div
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 200, damping: 15, delay: 0.1 }}
              className="flex flex-col items-center gap-3"
            >
              <motion.div
                className="h-20 w-20 rounded-full bg-green-500 flex items-center justify-center shadow-lg shadow-green-500/30"
                initial={{ scale: 0 }}
                animate={{ scale: [0, 1.2, 1] }}
                transition={{ duration: 0.5, times: [0, 0.7, 1] }}
              >
                <motion.div
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ delay: 0.3, duration: 0.4 }}
                >
                  <Check className="w-10 h-10 text-white" strokeWidth={3} />
                </motion.div>
              </motion.div>
              <motion.p
                className="text-lg font-bold text-green-700 bg-white/90 backdrop-blur-sm px-4 py-1.5 rounded-full shadow-sm"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
              >
                {'\u00A1'}Tu orden esta lista!
              </motion.p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Order info card */}
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
        {/* Date & time */}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Clock className="w-4 h-4 shrink-0" />
          <span className="capitalize">{formatDate(order.timestamp)}</span>
          <span>{'\u00B7'}</span>
          <span className="font-mono">{formatTime(order.timestamp)}</span>
        </div>

        <div className="border-t" />

        {/* Order type & payment */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-sm">
            {order.orderType === 'take_away' ? (
              <>
                <Package className="w-4 h-4 text-blue-600" />
                <span>Para llevar</span>
              </>
            ) : (
              <>
                <UtensilsCrossed className="w-4 h-4 text-muted-foreground" />
                <span>Comer aqu{'\u00ED'}</span>
              </>
            )}
          </div>
          {order.paymentMethod && (
            <>
              <span className="text-muted-foreground">{'\u00B7'}</span>
              <div className="flex items-center gap-1.5 text-sm">
                <CreditCard className="w-4 h-4 text-muted-foreground" />
                <span>{paymentLabels[order.paymentMethod] ?? order.paymentMethod}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Items list */}
      <div className="bg-white rounded-2xl shadow-sm divide-y">
        <div className="px-4 py-3">
          <h3 className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Art{'\u00ED'}culos</h3>
        </div>
        {(order.items ?? []).map((item, i) => {
          const modKey = `${item.itemId}_${i}`;
          const modifiers = order.selectedModifiers?.[modKey] ?? order.selectedModifiers?.[item.itemId];
          const instructions = order.specialInstructions?.[modKey] ?? order.specialInstructions?.[item.itemId];

          return (
            <div key={`${item.itemId}-${i}`} className="px-4 py-3">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono font-semibold text-muted-foreground bg-muted/60 rounded-full w-6 h-6 flex items-center justify-center shrink-0">
                      {item.quantity}
                    </span>
                    <span className="font-medium text-sm">{item.name}</span>
                  </div>
                  {/* Modifiers */}
                  {modifiers && modifiers.length > 0 && (
                    <p className="text-xs text-muted-foreground ml-[34px] mt-1">
                      {modifiers.join(', ')}
                    </p>
                  )}
                  {/* Special instructions */}
                  {instructions && (
                    <p className="text-xs text-muted-foreground/70 italic ml-[34px] mt-0.5">
                      &quot;{instructions}&quot;
                    </p>
                  )}
                </div>
                <span className="text-sm font-mono font-medium ml-4">
                  ${(item.price * item.quantity).toFixed(2)}
                </span>
              </div>
            </div>
          );
        })}

        {/* Total row inside the card */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-muted/30">
          <span className="font-semibold text-sm">Total</span>
          <span className="text-xl font-bold font-mono">
            ${order.totalAmount?.toFixed(2) ?? '0.00'}
          </span>
        </div>
      </div>

      {/* Customer note */}
      {order.customerNote && (
        <div className="bg-amber-50 rounded-2xl px-4 py-3 text-sm text-amber-900 border border-amber-100">
          <span className="font-medium">Nota:</span> {order.customerNote}
        </div>
      )}

      {/* Completed timestamp */}
      {order.completedAt && (
        <p className="text-xs text-muted-foreground text-center pt-2">
          Completado {formatDate(order.completedAt)} a las {formatTime(order.completedAt)}
        </p>
      )}
    </motion.div>
  );
}
