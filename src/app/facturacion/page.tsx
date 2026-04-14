'use client';

import { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, doc, where, updateDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { type Company, type Consumption } from '@/lib/types';
import { useUserProfile } from '@/context/user-profile-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  FileText,
  Mail,
  Loader2,
  ShieldAlert,
  Receipt,
  CheckCircle2,
  Clock,
  Send,
  SendHorizonal,
} from 'lucide-react';
import { AppShell, PageHeader } from '@/components/layout';
import { SectionLabel } from '@/components/ui/section-label';
import { KpiCard } from '@/components/ui/kpi-card';
import { ErrorState } from '@/components/ui/error-state';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { StatusBadge } from '@/components/ui/status-badge';
import { SkeletonPageHeader, SkeletonKpiGrid, SkeletonCardGrid } from '@/components/ui/skeleton-layouts';
import { EmptyState } from '@/components/ui/empty-state';
import { StaggerChildren, StaggerItem } from '@/components/ui/stagger-children';
import { useToast } from '@/hooks/use-toast';
import { format, subMonths, eachDayOfInterval, getDay } from 'date-fns';
import { toZonedTime, formatInTimeZone } from 'date-fns-tz';
import { APP_TIMEZONE, isAdminRole } from '@/lib/constants';
import { es } from 'date-fns/locale';
// billing-generators is lazy-loaded inside handlers to keep jspdf/xlsx (~600KB) out of the initial bundle
import { formatFirestoreError } from '@/lib/firestore-errors';

const SectionErrorFallback = () => (
  <div className="rounded-lg border border-destructive/40 bg-destructive/5 text-destructive text-sm p-4 my-2">
    Error al cargar esta sección. Recarga la página.
  </div>
);

const TIME_ZONE = APP_TIMEZONE;

const fmt = (n: number) =>
  `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_CONFIG = {
  pendiente: { label: 'Pendiente', Icon: Clock },
  enviado: { label: 'Enviado', Icon: Send },
  pagado: { label: 'Pagado', Icon: CheckCircle2 },
};

/**
 * Compute billed revenue for a company/month applying the Mon–Thu dailyTarget
 * minimum: billed = MAX(actual, dailyTarget) on Mon–Thu, actual on Fri–Sun.
 */
function calcRevenue(company: Company, consumptions: Consumption[], month: string): number {
  const mealPrice = company.mealPrice ?? 0;
  const dailyTarget = company.dailyTarget ?? 0;

  if (dailyTarget <= 0) return consumptions.length * mealPrice;

  const [y, m] = month.split('-').map(Number);
  const monthStartDate = new Date(y, m - 1, 1);
  const monthEndDate = new Date(y, m, 0); // last day of month

  const countByDay: Record<string, number> = {};
  for (const c of consumptions) {
    const d = formatInTimeZone(new Date(c.timestamp), TIME_ZONE, 'yyyy-MM-dd');
    countByDay[d] = (countByDay[d] ?? 0) + 1;
  }

  return eachDayOfInterval({ start: monthStartDate, end: monthEndDate }).reduce(
    (total, date) => {
      const dayStr = format(date, 'yyyy-MM-dd');
      const dow = getDay(date); // 0 = Sun … 6 = Sat
      const chargeable = company.targetDays ?? [1, 2, 3, 4]; // default Mon–Thu
      const isChargeable = chargeable.includes(dow);
      const count = countByDay[dayStr] ?? 0;
      return total + (isChargeable ? Math.max(count, dailyTarget) : count) * mealPrice;
    },
    0
  );
}

export default function FacturacionPage() {
  const { user, isLoading: userLoading } = useUser();
  const router = useRouter();
  const { firestore, app } = useFirebase();
  const { toast } = useToast();

  const { userProfile, isLoading: profileLoading } = useUserProfile();

  const companiesRef = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'companies')) : null),
    [firestore]
  );
  const { data: companies, isLoading: companiesLoading, error: companiesError } = useCollection<Company>(companiesRef);

  const now = useMemo(() => toZonedTime(new Date(), TIME_ZONE), []);

  // Month selector — default to current month, allow up to 6 months back
  const monthOptions = useMemo(() => {
    return Array.from({ length: 6 }, (_, i) => {
      const d = subMonths(now, i);
      return {
        value: format(d, 'yyyy-MM'),
        label: format(d, 'MMMM yyyy', { locale: es }),
      };
    });
  }, [now]);

  const [selectedMonth, setSelectedMonth] = useState<string>(monthOptions[0].value);
  const [sendingCompanyId, setSendingCompanyId] = useState<string | null>(null);
  const [sendingAll, setSendingAll] = useState(false);

  // Company selector — scope consumptions to one company (avoids collectionGroup scan)
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem('facturacion_selectedCompanyId') ?? '';
  });

  useEffect(() => {
    if (companies && companies.length > 0 && (!selectedCompanyId || !companies.some(c => c.id === selectedCompanyId))) {
      setSelectedCompanyId(companies[0].id!);
    }
  }, [companies, selectedCompanyId]);

  useEffect(() => {
    if (selectedCompanyId) localStorage.setItem('facturacion_selectedCompanyId', selectedCompanyId);
  }, [selectedCompanyId]);

  // Use Mexico City timezone so boundaries match how consumption timestamps are
  // recorded (toZonedTime ensures midnight MX = correct UTC offset).
  const monthStart = useMemo(() => {
    const [y, m] = selectedMonth.split('-');
    return toZonedTime(new Date(parseInt(y), parseInt(m) - 1, 1), TIME_ZONE).toISOString();
  }, [selectedMonth]);

  const monthEnd = useMemo(() => {
    const [y, m] = selectedMonth.split('-');
    return toZonedTime(new Date(parseInt(y), parseInt(m), 1), TIME_ZONE).toISOString();
  }, [selectedMonth]);

  const consumptionsRef = useMemoFirebase(
    () =>
      firestore && selectedCompanyId
        ? query(
            collection(firestore, `companies/${selectedCompanyId}/consumptions`),
            where('timestamp', '>=', monthStart),
            where('timestamp', '<', monthEnd)
          )
        : null,
    [firestore, selectedCompanyId, monthStart, monthEnd]
  );
  const { data: allConsumptions, isLoading: consumptionsLoading, error: consumptionsError } =
    useCollection<Consumption>(consumptionsRef);

  // Group consumptions by company
  const byCompany = useMemo(() => {
    const map: Record<string, Consumption[]> = {};
    for (const c of allConsumptions ?? []) {
      if (c.voided) continue;
      if (!map[c.companyId]) map[c.companyId] = [];
      map[c.companyId].push(c);
    }
    return map;
  }, [allConsumptions]);

  const handleDownloadPDF = async (company: Company) => {
    const consumptions = byCompany[company.id] ?? [];
    const { generateInvoicePDF, downloadBlob } = await import('@/lib/billing-generators');
    const blob = generateInvoicePDF({ company, consumptions, month: selectedMonth });
    downloadBlob(blob, `factura-${company.name.toLowerCase().replace(/\s+/g, '-')}-${selectedMonth}.pdf`);
  };

  const handleDownloadExcel = async (company: Company) => {
    const consumptions = byCompany[company.id] ?? [];
    const { generateInvoiceExcel, downloadBlob } = await import('@/lib/billing-generators');
    const blob = generateInvoiceExcel({ company, consumptions, month: selectedMonth });
    downloadBlob(blob, `factura-${company.name.toLowerCase().replace(/\s+/g, '-')}-${selectedMonth}.xlsx`);
  };

  const sendInvoiceForCompany = async (company: Company): Promise<void> => {
    if (!company.billingEmail || !firestore || !app) return;
    const consumptions = byCompany[company.id] ?? [];
    if (consumptions.length === 0) return;
    const { generateInvoicePDF, blobToBase64 } = await import('@/lib/billing-generators');
    const pdfBlob = generateInvoicePDF({ company, consumptions, month: selectedMonth });
    const pdfBase64 = await blobToBase64(pdfBlob);
    const functions = getFunctions(app);
    const sendInvoice = httpsCallable(functions, 'sendInvoiceEmail');
    await sendInvoice({
      companyId: company.id,
      companyName: company.name,
      billingEmail: company.billingEmail,
      month: selectedMonth,
      totalMeals: consumptions.length,
      totalAmount: calcRevenue(company, consumptions, selectedMonth),
      pdfBase64,
    });
    // Auto-mark enviado after successful send
    await updateDoc(doc(firestore, `companies/${company.id}`), {
      [`billingStatus.${selectedMonth}`]: 'enviado',
    });
  };

  const handleSendEmail = async (company: Company) => {
    if (!company.billingEmail) {
      toast({ title: 'Esta empresa no tiene correo de facturación configurado.', variant: 'destructive' });
      return;
    }
    if (!firestore || !app) return;
    setSendingCompanyId(company.id);
    try {
      await sendInvoiceForCompany(company);
      toast({ title: `Factura enviada a ${company.billingEmail}` });
    } catch (e: unknown) {
      toast({ title: `Error al enviar: ${formatFirestoreError(e)}`, variant: 'destructive' });
    } finally {
      setSendingCompanyId(null);
    }
  };

  const handleSendAll = async () => {
    if (!firestore || !app) return;
    const eligible = (companies ?? []).filter(
      co => co.billingEmail && (byCompany[co.id]?.length ?? 0) > 0
    );
    if (eligible.length === 0) {
      toast({ title: 'No hay empresas con correo y comidas registradas.', variant: 'destructive' });
      return;
    }
    setSendingAll(true);
    let sent = 0;
    let failed = 0;
    for (const co of eligible) {
      try {
        await sendInvoiceForCompany(co);
        sent++;
      } catch {
        failed++;
      }
    }
    setSendingAll(false);
    toast({
      title: failed === 0
        ? `${sent} factura${sent !== 1 ? 's' : ''} enviada${sent !== 1 ? 's' : ''}`
        : `${sent} enviadas, ${failed} con error`,
      variant: failed === 0 ? 'default' : 'destructive',
    });
  };

  const handleStatusChange = async (
    company: Company,
    status: 'pendiente' | 'enviado' | 'pagado'
  ) => {
    if (!firestore) return;
    try {
      await updateDoc(doc(firestore, `companies/${company.id}`), {
        [`billingStatus.${selectedMonth}`]: status,
      });
    } catch {
      toast({ title: 'Error al actualizar el estado. Intenta de nuevo.', variant: 'destructive' });
    }
  };

  // Auth flash guard
  if (!userLoading && !user) return null;

  const pageIsLoading = userLoading || profileLoading;
  if (pageIsLoading) {
    return (
      <AppShell>
        <div className="p-6 lg:p-8 max-w-6xl mx-auto">
          <SkeletonPageHeader />
          <div className="mb-8">
            <SkeletonKpiGrid count={4} />
          </div>
          <SkeletonCardGrid count={3} />
        </div>
      </AppShell>
    );
  }

  if (companiesError || consumptionsError) {
    return (
      <AppShell>
        <ErrorState onRetry={() => window.location.reload()} />
      </AppShell>
    );
  }

  if (!user || !isAdminRole(userProfile?.role)) {
    return (
      <AppShell>
        <div className="flex h-screen w-full items-center justify-center bg-gray-100 dark:bg-gray-900">
          <Card className="w-full max-w-sm mx-4 text-center">
            <CardHeader>
              <CardTitle className="flex flex-col items-center gap-2">
                <ShieldAlert className="h-12 w-12 text-destructive" />
                Acceso Denegado
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Button onClick={() => router.push('/selection')} className="w-full">
                Volver
              </Button>
            </CardContent>
          </Card>
        </div>
      </AppShell>
    );
  }

  const selectedMonthLabel =
    monthOptions.find((o) => o.value === selectedMonth)?.label ?? selectedMonth;

  const selectedCompany = (companies ?? []).find(c => c.id === selectedCompanyId);
  const totalBilled = selectedCompany
    ? calcRevenue(selectedCompany, byCompany[selectedCompany.id] ?? [], selectedMonth)
    : 0;
  const totalMeals = (allConsumptions ?? []).filter((c) => !c.voided).length;
  const paidCount = selectedCompany?.billingStatus?.[selectedMonth] === 'pagado' ? 1 : 0;

  return (
    <AppShell>
      <div className="p-6 lg:p-8 max-w-6xl mx-auto">
        <PageHeader
          title="Facturación"
          subtitle={selectedMonthLabel}
          action={
            <div className="flex items-center gap-2">
              <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
                <SelectTrigger className="w-full sm:w-44 h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(companies || []).map(c => <SelectItem key={c.id} value={c.id!}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={selectedMonth} onValueChange={setSelectedMonth}>
                <SelectTrigger className="w-full sm:w-44 h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {monthOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="outline"
                onClick={handleSendAll}
                disabled={sendingAll}
                title="Enviar facturas a todas las empresas con correo registrado"
              >
                {sendingAll
                  ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                  : <SendHorizonal className="h-4 w-4 mr-1.5" />}
                Enviar Todas
              </Button>
            </div>
          }
        />

        {/* Summary KPIs */}
        <ErrorBoundary fallback={<SectionErrorFallback />}>
        <StaggerChildren className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5 mb-8">
          <StaggerItem><KpiCard label="Total Comidas"   value={totalMeals.toLocaleString()} variant="default" loading={consumptionsLoading} /></StaggerItem>
          <StaggerItem><KpiCard label="Total Facturado" value={fmt(totalBilled)}            variant="success" loading={consumptionsLoading} /></StaggerItem>
          <StaggerItem><KpiCard label="Empresa"          value={selectedCompany?.name ?? '—'} variant="default" /></StaggerItem>
          <StaggerItem><KpiCard label="Estado"           value={paidCount > 0 ? 'Pagada' : 'Pendiente'} variant={paidCount > 0 ? 'success' : 'warning'} /></StaggerItem>
        </StaggerChildren>
        </ErrorBoundary>

        {/* Billing card for selected company */}
        <SectionLabel className="mb-5">Detalle</SectionLabel>
        <ErrorBoundary fallback={<SectionErrorFallback />}>
        <StaggerChildren className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {(selectedCompany ? [selectedCompany] : []).map((company) => {
            const consumptions = byCompany[company.id] ?? [];
            const totalMealsForCompany = consumptions.length;
            const totalAmount = calcRevenue(company, consumptions, selectedMonth);
            const status = (company.billingStatus?.[selectedMonth] ??
              'pendiente') as 'pendiente' | 'enviado' | 'pagado';
            const isSending = sendingCompanyId === company.id;

            return (
              <StaggerItem key={company.id}>
              <Card
                className="shadow-card hover:shadow-card-hover rounded-xl transition-all duration-200"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-semibold leading-tight truncate">
                        {company.name}
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        {company.billingEmail ?? 'Sin correo configurado'}
                      </CardDescription>
                      {company.billingNote && (
                        <p className="text-xs text-muted-foreground mt-1 italic leading-snug">
                          {company.billingNote}
                        </p>
                      )}
                    </div>
                    {/* Status pill as dropdown trigger */}
                    <Select
                      value={status}
                      onValueChange={(v) =>
                        handleStatusChange(company, v as 'pendiente' | 'enviado' | 'pagado')
                      }
                    >
                      <SelectTrigger className="border-0 shadow-none p-0 h-auto w-auto focus:ring-0 shrink-0 bg-transparent [&>svg]:hidden">
                        <StatusBadge variant={status} />
                      </SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="pendiente">
                          <span className="flex items-center gap-1.5">
                            <Clock className="h-3 w-3" /> Pendiente
                          </span>
                        </SelectItem>
                        <SelectItem value="enviado">
                          <span className="flex items-center gap-1.5">
                            <Send className="h-3 w-3" /> Enviado
                          </span>
                        </SelectItem>
                        <SelectItem value="pagado">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="h-3 w-3" /> Pagado
                          </span>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Comidas servidas</span>
                    <span className="font-semibold">{totalMealsForCompany.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-sm border-t border-border/60 pt-3">
                    <span className="text-muted-foreground text-xs uppercase tracking-wider font-medium">Total</span>
                    <span className="font-bold font-mono text-base text-foreground">{fmt(totalAmount)}</span>
                  </div>
                  <div className="flex gap-1.5 pt-0.5">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="flex-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full h-8 text-xs border-border/60 hover:border-primary/40 hover:text-primary"
                              onClick={() => handleDownloadPDF(company)}
                              disabled={totalMealsForCompany === 0}
                            >
                              <FileText className="h-3 w-3 mr-1" />
                              PDF
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {totalMealsForCompany === 0 && (
                          <TooltipContent>
                            <p>Sin comidas registradas para este período</p>
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="flex-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full h-8 text-xs border-border/60 hover:border-primary/40 hover:text-primary"
                              onClick={() => handleDownloadExcel(company)}
                              disabled={totalMealsForCompany === 0}
                            >
                              Excel
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {totalMealsForCompany === 0 && (
                          <TooltipContent>
                            <p>Sin comidas registradas para este período</p>
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="flex-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full h-8 text-xs border-border/60 hover:border-primary/40 hover:text-primary"
                              onClick={() => handleSendEmail(company)}
                              disabled={isSending || !company.billingEmail || totalMealsForCompany === 0}
                            >
                              {isSending ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <>
                                  <Mail className="h-3 w-3 mr-1" />
                                  Email
                                </>
                              )}
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {totalMealsForCompany === 0 && (
                          <TooltipContent>
                            <p>Sin comidas registradas para este período</p>
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </CardContent>
              </Card>
              </StaggerItem>
            );
          })}
        </StaggerChildren>
        </ErrorBoundary>

        {(companies ?? []).length === 0 && !companiesLoading && (
          <EmptyState icon={Receipt} title="No hay facturas este mes." />
        )}
      </div>
    </AppShell>
  );
}
