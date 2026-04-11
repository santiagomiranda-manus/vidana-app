
'use client';

import { useState, useEffect, useRef, useMemo, type FC } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, where, doc, updateDoc, orderBy, limit } from 'firebase/firestore';
import { type Consumption, type UserProfile, type Company } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ChefHat, ChevronDown, Bell, BellOff } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/layout';
import { cn, getTodayInMexicoCity } from '@/lib/utils';
import { fromZonedTime } from 'date-fns-tz';
import { APP_TIMEZONE, isAdminRole } from '@/lib/constants';
import { PendingOrderCard, CompletedOrderRow } from './components';

// ─── Audio ────────────────────────────────────────────────────────────────────

function playOrderChime() {
  try {
    const ctx = new window.AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.4, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Browser may block AudioContext before user interaction — silently ignore
  }
}

// ─── Auth guard ───────────────────────────────────────────────────────────────

export default function CommandPage() {
  const { user, isLoading: userLoading } = useUser();
  const router = useRouter();
  const { firestore } = useFirebase();

  const userProfileRef = useMemoFirebase(
    () => (firestore && user ? doc(firestore, `users/${user.uid}`) : null),
    [firestore, user]
  );
  const { data: userProfile, isLoading: profileLoading } = useDoc<UserProfile>(userProfileRef);

  const isLoading = userLoading || profileLoading;

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [user, isLoading, router]);

  if (isLoading || !user) {
    return (
      <div className="flex h-screen w-full items-center justify-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Cargando Comanda...</p>
      </div>
    );
  }

  const isAdmin = isAdminRole(userProfile?.role);
  const companyId = userProfile?.companyId;

  if (!isAdmin && !profileLoading && userProfile && !companyId) {
    return (
      <AppShell>
        <div className="p-6 lg:p-8 max-w-5xl mx-auto">
          <PageHeader title="Comanda" subtitle="Órdenes en tiempo real" />
          <div className="rounded-lg border border-border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
            Tu cuenta aún no está asignada a una empresa. Contacta al administrador.
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <CommandDashboard
      isAdmin={isAdmin}
      defaultCompanyId={isAdmin ? undefined : companyId}
    />
  );
}

// ─── Main dashboard ───────────────────────────────────────────────────────────

interface CommandDashboardProps {
  isAdmin: boolean;
  defaultCompanyId?: string;
}

const CommandDashboard: FC<CommandDashboardProps> = ({ isAdmin, defaultCompanyId }) => {
  const { firestore } = useFirebase();
  const { toast } = useToast();

  // Company selection (admin gets a dropdown; non-admin uses their assigned company)
  const companiesQuery = useMemoFirebase(
    () => (firestore && isAdmin ? query(collection(firestore, 'companies')) : null),
    [firestore, isAdmin]
  );
  const { data: companies } = useCollection<Company>(companiesQuery);

  const [selectedCompanyId, setSelectedCompanyId] = useState<string | undefined>(defaultCompanyId);

  // Once companies load for admin, default to first one
  useEffect(() => {
    if (isAdmin && companies && companies.length > 0 && !selectedCompanyId) {
      setSelectedCompanyId(companies[0].id);
    }
  }, [isAdmin, companies, selectedCompanyId]);

  // Today start in Mexico City timezone (ISO string)
  const todayStart = useMemo(() => {
    const todayMexico = getTodayInMexicoCity(); // 'yyyy-MM-dd'
    return fromZonedTime(`${todayMexico}T00:00:00`, APP_TIMEZONE).toISOString();
  }, []);

  // Pending orders query
  const pendingQuery = useMemoFirebase(
    () => {
      if (!firestore || !selectedCompanyId) return null;
      return query(
        collection(firestore, `companies/${selectedCompanyId}/consumptions`),
        where('timestamp', '>=', todayStart),
        where('voided', '==', false),
        where('status', '==', 'pending'),
        orderBy('timestamp', 'asc')
      );
    },
    [firestore, selectedCompanyId, todayStart]
  );
  const { data: pendingOrders, isLoading: pendingLoading } = useCollection<Consumption>(pendingQuery);

  // Completed orders query (today, most recent first, limit 20)
  const completedQuery = useMemoFirebase(
    () => {
      if (!firestore || !selectedCompanyId) return null;
      return query(
        collection(firestore, `companies/${selectedCompanyId}/consumptions`),
        where('timestamp', '>=', todayStart),
        where('voided', '==', false),
        where('status', '==', 'completed'),
        orderBy('timestamp', 'desc'),
        limit(20)
      );
    },
    [firestore, selectedCompanyId, todayStart]
  );
  const { data: completedOrders, isLoading: completedLoading } = useCollection<Consumption>(completedQuery);

  // ── Audio alert for new orders ─────────────────────────────────────────────
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('comanda_muted') === 'true';
  });

  const toggleMute = () => {
    setMuted(prev => {
      const next = !prev;
      localStorage.setItem('comanda_muted', String(next));
      return next;
    });
  };

  // Use -1 as sentinel so the initial population never triggers a chime
  const prevPendingCount = useRef<number>(-1);

  useEffect(() => {
    const current = pendingOrders?.length ?? 0;
    if (prevPendingCount.current !== -1 && current > prevPendingCount.current && !muted) {
      playOrderChime();
    }
    prevPendingCount.current = current;
  }, [pendingOrders, muted]);

  // ── Toggle individual item completion ───────────────────────────────────────
  const handleToggleItem = async (consumptionId: string, itemKey: string, completed: boolean) => {
    if (!firestore || !selectedCompanyId || !consumptionId) return;
    try {
      await updateDoc(
        doc(firestore, `companies/${selectedCompanyId}/consumptions/${consumptionId}`),
        { [`completedItems.${itemKey}`]: completed }
      );
    } catch (error: unknown) {
      toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
    }
  };

  // ── Mark entire order complete ────────────────────────────────────────────
  const handleComplete = async (consumptionId: string) => {
    if (!firestore || !selectedCompanyId || !consumptionId) return;
    try {
      await updateDoc(
        doc(firestore, `companies/${selectedCompanyId}/consumptions/${consumptionId}`),
        { status: 'completed', completedAt: new Date().toISOString() }
      );
      toast({ title: 'Orden completada', description: 'La orden fue marcada como completada.' });
    } catch (error: unknown) {
      toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
    }
  };

  // ── Source filter ────────────────────────────────────────────────────────
  const [sourceFilter, setSourceFilter] = useState<'all' | 'pos' | 'portal'>('all');

  const filterBySource = (orders: Consumption[] | null | undefined) => {
    if (!orders) return [];
    if (sourceFilter === 'all') return orders;
    if (sourceFilter === 'portal') return orders.filter((o) => o.source === 'portal');
    // 'pos' = source is undefined or not 'portal'
    return orders.filter((o) => o.source !== 'portal');
  };

  const filteredPending = filterBySource(pendingOrders);
  const filteredCompleted = filterBySource(completedOrders);

  const pendingCount = filteredPending.length;
  const [completedOpen, setCompletedOpen] = useState(true);

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        <PageHeader title="Comanda" subtitle="Órdenes en tiempo real" />

        {/* Admin company selector */}
        {isAdmin && (
          <div className="mb-6 max-w-xs">
            <Select
              value={selectedCompanyId ?? ''}
              onValueChange={(val) => setSelectedCompanyId(val)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Seleccionar empresa..." />
              </SelectTrigger>
              <SelectContent>
                {(companies ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Source filter pills */}
        <div className="flex items-center gap-2 mb-4">
          {(['all', 'pos', 'portal'] as const).map((value) => {
            const labels: Record<typeof value, string> = { all: 'Todos', pos: 'POS', portal: 'Portal' };
            const isActive = sourceFilter === value;
            return (
              <button
                key={value}
                onClick={() => setSourceFilter(value)}
                className={cn(
                  'px-3 py-1 text-sm font-medium rounded-full border transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                )}
              >
                {labels[value]}
              </button>
            );
          })}
        </div>

        {/* Header row: pending count + mute toggle */}
        <div className="flex items-center gap-3 mb-6">
          <Badge
            variant={pendingCount > 0 ? 'destructive' : 'secondary'}
            className="text-sm px-3 py-1"
          >
            {pendingCount} Pendiente{pendingCount !== 1 ? 's' : ''}
          </Badge>
          <h2 className="text-xl font-semibold flex-1">Comanda en Vivo</h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleMute}
            title={muted ? 'Activar sonido' : 'Silenciar'}
            className="text-muted-foreground hover:text-foreground"
          >
            {muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </Button>
        </div>

        {/* ── SECTION A: Pending orders ── */}
        <section className="mb-10">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-4">
            Pendiente
          </h3>

          {pendingLoading ? (
            <div className="flex items-center justify-center py-20 text-muted-foreground gap-3">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Cargando órdenes...</span>
            </div>
          ) : !selectedCompanyId ? (
            <div className="flex items-center justify-center py-20 text-muted-foreground">
              <p>Selecciona una empresa para ver las órdenes.</p>
            </div>
          ) : pendingCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
              <ChefHat className="h-12 w-12" />
              <p className="text-lg font-medium">Todo en orden</p>
              <p className="text-sm">No hay órdenes pendientes en este momento.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredPending.map((order) => (
                <PendingOrderCard
                  key={order.id}
                  order={order}
                  onComplete={() => handleComplete(order.id!)}
                  onToggleItem={(itemKey, completed) => handleToggleItem(order.id!, itemKey, completed)}
                />
              ))}
            </div>
          )}
        </section>

        {/* ── SECTION B: Completed orders (collapsible) ── */}
        <Collapsible open={completedOpen} onOpenChange={setCompletedOpen}>
          <CollapsibleTrigger asChild>
            <button className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-4 hover:text-foreground transition-colors">
              <ChevronDown
                className={`h-4 w-4 transition-transform ${completedOpen ? 'rotate-0' : '-rotate-90'}`}
              />
              Completados Hoy
              <Badge variant="secondary" className="ml-1 normal-case font-normal">
                {filteredCompleted.length}
              </Badge>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {completedLoading ? (
              <div className="flex items-center gap-3 py-4 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="text-sm">Cargando completados...</span>
              </div>
            ) : filteredCompleted.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">
                No hay órdenes completadas hoy.
              </p>
            ) : (
              <div className="rounded-lg border border-border divide-y divide-border overflow-hidden">
                {filteredCompleted.map((order) => (
                  <CompletedOrderRow key={order.id} order={order} />
                ))}
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </div>
    </AppShell>
  );
};

