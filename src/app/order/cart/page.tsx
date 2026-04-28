'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { doc, collection, addDoc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  Clock,
  Loader2,
} from 'lucide-react';
import Image from 'next/image';

import { useUser, useFirebase, useMemoFirebase, useDoc } from '@/firebase';
import { useCart } from '@/context/cart-context';
import { useUserProfile } from '@/context/user-profile-context';
import { useToast } from '@/hooks/use-toast';
import type { Company } from '@/lib/types';
import { isRestaurantOpen, getNextOpenTime, isOpenAt, getNextOpeningTime } from '@/lib/operating-hours';
import { haptic } from '@/lib/haptics';
import { trackOrderEvent } from '@/lib/order-analytics';

// ── Helpers ────────────────────────────────────────────────────────────────────

const PAYMENT_LABELS: Record<string, string> = {
  nomina: 'Nomina',
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
};

function formatCurrency(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/**
 * Generate 15-min time slots for ~3 hours starting from `anchor`.
 * If `anchor` is in the past or omitted, defaults to now (rounded up to next 15-min).
 * When the restaurant is closed, callers should pass the next opening time so the
 * picker isn't empty (Codex review #cart-closed-deadend).
 */
function generateTimeSlots(anchor?: Date | null): { label: string; value: string }[] {
  const slots: { label: string; value: string }[] = [];
  const now = new Date();
  const base = anchor && anchor > now ? new Date(anchor) : new Date(now);
  // Round up to next 15-min mark
  const mins = base.getMinutes();
  const nextSlot = new Date(base);
  nextSlot.setMinutes(Math.ceil(mins / 15) * 15, 0, 0);
  // Only bump if rounding produced a slot strictly before base (e.g. base had seconds).
  // When base lands exactly on a 15-min mark (common for opening times like 08:00),
  // keep that slot — bumping would skip the first valid reopening time.
  if (nextSlot < base) nextSlot.setMinutes(nextSlot.getMinutes() + 15);

  const limit = new Date(nextSlot.getTime() + 3 * 60 * 60 * 1000);
  while (nextSlot <= limit) {
    const hh = String(nextSlot.getHours()).padStart(2, '0');
    const mm = String(nextSlot.getMinutes()).padStart(2, '0');
    slots.push({ label: `${hh}:${mm}`, value: nextSlot.toISOString() });
    nextSlot.setMinutes(nextSlot.getMinutes() + 15);
  }
  return slots;
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function CartPage() {
  const router = useRouter();
  const { user } = useUser();
  const { firestore } = useFirebase();
  const cart = useCart();
  const { toast } = useToast();

  const [scheduleMode, setScheduleMode] = useState<'now' | 'schedule'>(
    cart.scheduledFor ? 'schedule' : 'now'
  );
  const [submitting, setSubmitting] = useState(false);

  // §7.1 cart_open instrumentation
  useEffect(() => {
    trackOrderEvent('cart_open', { items: cart.totalItems });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Data fetching ──────────────────────────────────────────────────────────

  const { userProfile, isLoading: profileLoading } = useUserProfile();

  const companyId = userProfile?.companyId;

  const companyDocRef = useMemoFirebase(
    () =>
      firestore && companyId
        ? doc(firestore, `companies/${companyId}`)
        : null,
    [firestore, companyId]
  );
  const { data: company, isLoading: companyLoading } =
    useDoc<Company>(companyDocRef);

  // ── Derived ────────────────────────────────────────────────────────────────

  const paymentMethods = company?.paymentMethods ?? ['nomina'];
  const takeAwayEnabled = company?.takeAwayEnabled ?? false;
  const operatingHoursForSlots = company?.operatingHours;
  const timeSlots = useMemo(() => {
    // §1.6 fix: when hours are configured, only offer slots that fall inside them.
    if (operatingHoursForSlots && operatingHoursForSlots.length > 0) {
      // If currently closed, anchor slot generation to the next opening time so the
      // picker isn't empty (otherwise after-hours users hit a dead-end).
      const openNow = isRestaurantOpen(operatingHoursForSlots);
      const anchor = openNow ? null : getNextOpeningTime(operatingHoursForSlots);
      const all = generateTimeSlots(anchor);
      return all.filter((s) => isOpenAt(operatingHoursForSlots, new Date(s.value)));
    }
    return generateTimeSlots();
  }, [operatingHoursForSlots]);

  // Ensure the cart payment method is valid for this company
  const effectivePaymentMethod = paymentMethods.includes(
    cart.paymentMethod as any
  )
    ? cart.paymentMethod
    : paymentMethods[0];

  // §1.4 Sync if it drifted — narrow deps to primitive payment method, not the cart object.
  const setPaymentMethod = cart.setPaymentMethod;
  useEffect(() => {
    if (effectivePaymentMethod !== cart.paymentMethod) {
      setPaymentMethod(effectivePaymentMethod);
    }
  }, [effectivePaymentMethod, cart.paymentMethod, setPaymentMethod]);

  // §1.6 + §9.3 Restaurant open/closed state
  const operatingHours = company?.operatingHours;
  const closedGateEnabled = company?.orderPortalFlags?.closedGateEnabled ?? true;
  const hasHours = !!(operatingHours && operatingHours.length > 0);
  const isOpenNow = hasHours ? isRestaurantOpen(operatingHours) : true;
  const nextOpenLabel = !isOpenNow ? getNextOpenTime(operatingHours) : null;

  // Force "schedule" mode when closed (so user can pick a future slot instead of being blocked).
  useEffect(() => {
    if (!isOpenNow && scheduleMode === 'now') {
      setScheduleMode('schedule');
    }
  }, [isOpenNow, scheduleMode]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleScheduleModeChange = useCallback(
    (mode: 'now' | 'schedule') => {
      setScheduleMode(mode);
      if (mode === 'now') cart.setScheduledFor(null);
    },
    [cart]
  );

  const handleSubmit = useCallback(async () => {
    if (!firestore || !user || !userProfile || !companyId || cart.items.length === 0)
      return;

    // §1.6 Closed-restaurant gate — when closed, require a valid scheduled slot regardless of mode.
    if (closedGateEnabled && !isOpenNow && !cart.scheduledFor) {
      trackOrderEvent('restaurant_closed_blocked');
      haptic('warning');
      toast({
        variant: 'destructive',
        title: 'Cocina cerrada',
        description: nextOpenLabel
          ? `Programa tu orden. Pr\u00F3xima apertura: ${nextOpenLabel}.`
          : 'Programa tu orden para m\u00E1s tarde.',
      });
      return;
    }

    // §1.6 fix: validate the chosen slot still falls within operating hours.
    if (
      closedGateEnabled &&
      cart.scheduledFor &&
      operatingHoursForSlots &&
      operatingHoursForSlots.length > 0 &&
      !isOpenAt(operatingHoursForSlots, new Date(cart.scheduledFor))
    ) {
      haptic('warning');
      toast({
        variant: 'destructive',
        title: 'Horario no disponible',
        description: 'Elige un horario dentro del servicio.',
      });
      return;
    }

    haptic('medium');
    setSubmitting(true);
    try {
      // 1. Generate order number — wider 6-digit space to reduce collision risk under load.
      const consumptionsRef = collection(
        firestore,
        `companies/${companyId}/consumptions`
      );
      const nextOrderNumber = Date.now() % 1_000_000;

      // 2. Build the Consumption document
      const consumptionDoc = {
        employeeId: user.uid,
        employeeNumber: 'PORTAL',
        name: userProfile.name ?? '',
        companyId,
        timestamp: new Date().toISOString(),
        voided: false,
        items: cart.items.map((i) => ({
          itemId: i.menuItem.id,
          name: i.menuItem.name,
          price: i.menuItem.price,
          quantity: i.quantity,
        })),
        totalAmount: cart.totalAmount,
        status: 'pending',
        orderNumber: nextOrderNumber,
        paymentMethod: cart.paymentMethod,
        source: 'portal' as const,
        orderType: cart.orderType,
        ...(cart.scheduledFor ? { scheduledFor: cart.scheduledFor } : {}),
        selectedModifiers: Object.fromEntries(
          cart.items.map((i, idx) => [
            i.menuItem.id + '_' + idx,
            i.selectedModifiers,
          ])
        ),
        specialInstructions: Object.fromEntries(
          cart.items
            .filter((i) => i.specialInstructions)
            .map((i, idx) => [
              i.menuItem.id + '_' + idx,
              i.specialInstructions,
            ])
        ),
        customerEmail: userProfile.email ?? '',
      };

      // 3. Write to Firestore
      const writtenDoc = await addDoc(consumptionsRef, consumptionDoc);

      // §7.1 Order confirmed
      trackOrderEvent('order_confirm', {
        order_number: nextOrderNumber,
        items: cart.totalItems,
        total: cart.totalAmount,
        scheduled: !!cart.scheduledFor,
        order_type: cart.orderType,
      });
      haptic('success');

      // 4. Clear cart & navigate
      cart.clearCart();
      router.push(`/order/orders?success=${nextOrderNumber}&docId=${writtenDoc.id}`);
    } catch (err) {
      console.error('Failed to submit order:', err);
      toast({
        variant: 'destructive',
        title: 'Error al confirmar',
        description: 'No se pudo procesar tu orden. Intenta de nuevo.',
      });
      setSubmitting(false);
    }
  }, [firestore, user, userProfile, companyId, cart, router, toast, closedGateEnabled, isOpenNow, nextOpenLabel, operatingHoursForSlots]);

  // ── Empty cart ─────────────────────────────────────────────────────────────

  if (cart.items.length === 0) {
    return (
      <div className="flex flex-col flex-1">
        {/* Header — keep back button visible even when empty */}
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            onClick={() => router.push('/order')}
            aria-label="Volver al men\u00FA"
            className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-muted/60 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-lg font-semibold">Tu orden</h1>
        </div>
        <div className="flex flex-col items-center justify-center flex-1 py-20 text-center px-6">
          <div className="h-16 w-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
            <ShoppingBag className="h-8 w-8 text-muted-foreground" />
          </div>
          <p className="text-lg font-semibold">Tu carrito est{'\u00E1'} vac{'\u00ED'}o</p>
          <p className="text-sm text-muted-foreground mt-1.5">
            Agrega platillos desde el men{'\u00FA'}
          </p>
          <button
            onClick={() => router.push('/order')}
            className="mt-6 px-8 py-3 bg-primary text-white rounded-full text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            Explorar men{'\u00FA'}
          </button>
        </div>
      </div>
    );
  }

  // ── Cart with items ────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col min-h-[calc(100dvh-80px)]">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          onClick={() => router.push('/order')}
          aria-label="Volver al menú"
          className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-muted/60 transition-colors"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-lg font-semibold">Tu orden</h1>
          <p className="text-sm text-muted-foreground">
            {cart.totalItems} {cart.totalItems === 1 ? 'articulo' : 'articulos'}
          </p>
        </div>
      </div>

      {/* Scrollable content area */}
      <div className="flex-1 overflow-y-auto px-4 pb-48">
        {/* Cart items */}
        <div className="divide-y divide-border/20">
          <AnimatePresence mode="popLayout">
            {cart.items.map((item, index) => {
              const modNames = (item.selectedModifiers ?? [])
                .map((modId) => {
                  const mod = item.menuItem.modifiers?.find(
                    (m) => m.id === modId
                  );
                  return mod?.name;
                })
                .filter(Boolean);

              const unitPrice =
                item.menuItem.price +
                (item.selectedModifiers ?? []).reduce((sum, modId) => {
                  const mod = item.menuItem.modifiers?.find(
                    (m) => m.id === modId
                  );
                  return sum + (mod?.priceAdjustment ?? 0);
                }, 0);

              return (
                <motion.div
                  key={item.menuItem.id + '_' + index}
                  layout
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
                  className="py-4 first:pt-2"
                >
                  <div className="flex gap-3">
                    {/* Thumbnail */}
                    <div className="h-12 w-12 rounded-full overflow-hidden bg-muted shrink-0">
                      {item.menuItem.imageUrl ? (
                        <Image
                          src={item.menuItem.imageUrl}
                          alt={item.menuItem.name}
                          width={48}
                          height={48}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-muted-foreground">
                          <ShoppingBag className="h-5 w-5" />
                        </div>
                      )}
                    </div>

                    {/* Details + price */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-tight truncate">
                            {item.menuItem.name}
                          </p>
                          {modNames.length > 0 && (
                            <p className="text-xs text-muted-foreground mt-0.5 truncate">
                              {modNames.join(', ')}
                            </p>
                          )}
                          {item.specialInstructions && (
                            <p className="text-xs text-muted-foreground italic mt-0.5 truncate">
                              &ldquo;{item.specialInstructions}&rdquo;
                            </p>
                          )}
                        </div>
                        <span className="text-sm font-mono font-semibold shrink-0">
                          {formatCurrency(unitPrice * item.quantity)}
                        </span>
                      </div>

                      {/* Quantity stepper + remove */}
                      <div className="flex items-center justify-between mt-2.5">
                        <div className="inline-flex items-center rounded-full border border-border/40 bg-background">
                          <button
                            onClick={() =>
                              item.quantity <= 1
                                ? cart.removeItem(index)
                                : cart.updateQuantity(index, item.quantity - 1)
                            }
                            aria-label={item.quantity <= 1 ? `Quitar ${item.menuItem.name} del carrito` : `Disminuir cantidad de ${item.menuItem.name}`}
                            className="h-8 w-8 flex items-center justify-center hover:bg-muted/60 transition-colors rounded-l-full"
                          >
                            {item.quantity <= 1 ? (
                              <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <Minus className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span className="w-7 text-center text-sm font-medium select-none">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() =>
                              cart.updateQuantity(index, item.quantity + 1)
                            }
                            aria-label={`Aumentar cantidad de ${item.menuItem.name}`}
                            className="h-8 w-8 flex items-center justify-center hover:bg-muted/60 transition-colors rounded-r-full"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>

        {/* ── Divider ─────────────────────────────────────────────────────── */}
        <div className="h-px bg-border/30 my-4" />

        {/* ── Order options ─────────────────────────────────────────────────── */}
        {(profileLoading || companyLoading) ? (
          <div className="space-y-5 animate-pulse">
            <div className="h-4 w-24 bg-muted rounded-full" />
            <div className="h-10 w-48 bg-muted rounded-full" />
            <div className="h-4 w-32 bg-muted rounded-full" />
            <div className="h-10 w-48 bg-muted rounded-full" />
          </div>
        ) : (
        <div className="space-y-5">
          {/* Order type */}
          {takeAwayEnabled && (
            <div className="space-y-2.5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Tipo de orden
              </p>
              <div className="inline-flex rounded-full border border-border/40 bg-background p-0.5">
                {(
                  [
                    { key: 'eat_in', label: 'Comer aqui' },
                    { key: 'take_away', label: 'Para llevar' },
                  ] as const
                ).map(({ key, label }) => (
                  <button
                    key={key}
                    onClick={() => cart.setOrderType(key)}
                    className={`px-5 py-2 rounded-full text-sm font-medium transition-all ${
                      cart.orderType === key
                        ? 'bg-foreground text-background shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Schedule — §9.3 Hide toggle by default; surface "Programar" as a link when open. */}
          <div className="space-y-2.5">
            {(() => {
              const closedForcedSchedule = !isOpenNow && closedGateEnabled;
              const showToggle = closedForcedSchedule
                ? false
                : scheduleMode === 'schedule' || !!cart.scheduledFor;
              return (
                <>
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {closedForcedSchedule ? 'Programa tu orden' : `${'\u00BF'}Cu${'\u00E1'}ndo lo quieres?`}
                  </p>
                  {showToggle && (
                    <div className="inline-flex rounded-full border border-border/40 bg-background p-0.5">
                      {(
                        [
                          { key: 'now', label: 'Ahora' },
                          { key: 'schedule', label: 'Programar' },
                        ] as const
                      ).map(({ key, label }) => (
                        <button
                          key={key}
                          onClick={() => handleScheduleModeChange(key)}
                          className={`px-5 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${
                            scheduleMode === key
                              ? 'bg-foreground text-background shadow-sm'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {key === 'schedule' && <Clock className="h-3.5 w-3.5" />}
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  {!showToggle && !closedForcedSchedule && (
                    <button
                      type="button"
                      onClick={() => handleScheduleModeChange('schedule')}
                      className="text-xs font-medium text-primary hover:text-primary/80 underline-offset-2 hover:underline flex items-center gap-1.5"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Programar para m{'\u00E1'}s tarde
                    </button>
                  )}
                </>
              );
            })()}
            {/* §2.6 Estimated ready-time under "Ahora" */}
            {scheduleMode === 'now' && isOpenNow && company?.estimatedPrepTime && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Clock className="h-3 w-3" />
                Listo en aprox. {company.estimatedPrepTime}
              </p>
            )}
            {/* §1.6 Closed-restaurant hint */}
            {!isOpenNow && (
              <p className="text-xs text-amber-700 bg-amber-50 px-3 py-2 rounded-lg">
                {nextOpenLabel ? `El comedor abre ${nextOpenLabel.toLowerCase()}.` : 'Cocina cerrada.'} Programa tu orden.
              </p>
            )}
            <AnimatePresence>
              {(scheduleMode === 'schedule' || (!isOpenNow && closedGateEnabled)) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex gap-2 flex-wrap mt-1">
                    {timeSlots.map((slot) => (
                      <button
                        key={slot.value}
                        onClick={() => cart.setScheduledFor(slot.value)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all border ${
                          cart.scheduledFor === slot.value
                            ? 'bg-foreground text-background border-foreground'
                            : 'bg-background text-foreground border-border/40 hover:border-foreground/30'
                        }`}
                      >
                        {slot.label}
                      </button>
                    ))}
                    {timeSlots.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        No hay horarios disponibles
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Payment method */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Metodo de pago
            </p>
            <div className="flex gap-2 flex-wrap">
              {paymentMethods.map((method) => (
                <button
                  key={method}
                  onClick={() => cart.setPaymentMethod(method)}
                  className={`px-5 py-2 rounded-full text-sm font-medium transition-all border ${
                    cart.paymentMethod === method
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-background text-foreground border-border/40 hover:border-foreground/30'
                  }`}
                >
                  {PAYMENT_LABELS[method] ?? method}
                </button>
              ))}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* ── Sticky bottom: Summary + CTA ────────────────────────────────── */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-border/10 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)] z-30">
        <div className="max-w-lg mx-auto space-y-3">
          {/* Totals only — full item breakdown already lives in the scroll above */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">
                Subtotal {'\u2022'} {cart.totalItems} {cart.totalItems === 1 ? 'art\u00EDculo' : 'art\u00EDculos'}
              </span>
              <span className="font-mono text-muted-foreground">{formatCurrency(cart.totalAmount)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold">
              <span>Total</span>
              <span className="font-mono">{formatCurrency(cart.totalAmount)}</span>
            </div>
          </div>

          {/* Confirm button */}
          <button
            onClick={handleSubmit}
            disabled={
              submitting ||
              cart.items.length === 0 ||
              profileLoading ||
              companyLoading ||
              (closedGateEnabled && !isOpenNow && !cart.scheduledFor)
            }
            className="w-full bg-primary text-white rounded-full py-4 text-base font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-all hover:bg-primary/90 active:scale-[0.98]"
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Procesando...
              </>
            ) : (
              <>Confirmar orden</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
