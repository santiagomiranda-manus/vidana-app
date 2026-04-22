'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import {
  collection, query, orderBy, doc, where,
  addDoc, updateDoc, arrayUnion, deleteDoc,
} from 'firebase/firestore';
import { startOfMonth } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { AppShell, PageHeader } from '@/components/layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Loader2, Plus, FileCheck, ClipboardList, PenLine, Building, ChevronDown, Trash2, Package } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { APP_TIMEZONE, isAdminRole } from '@/lib/constants';
import { useUserProfile } from '@/context/user-profile-context';
import type {
  Company, UserProfile, PurchaseRequest, PurchaseRequestComment, PurchaseRequestStatus,
} from '@/lib/types';
import {
  getStatusLabel, getStatusColors, getApprovalStep, formatMXN, getNextStatus, CATEGORY_LABELS,
} from '@/lib/procurement';
import { PurchaseRequestForm } from './components/PurchaseRequestForm';
import { PurchaseRequestDetailSheet } from './components/PurchaseRequestDetailSheet';
import { ApproverView } from './components/ApproverView';
import { ShareholderView } from './components/ShareholderView';
import { OrdenesAdminTab } from './components/OrdenesAdminTab';

const CREATOR_ROLES = ['admin', 'operations'];
const APPROVER_ROLES = ['coo', 'finanzas', 'ceo'];

function StatusBadge({ status }: { status: PurchaseRequestStatus }) {
  const colors = getStatusColors(status);
  const step = getApprovalStep(status);
  return (
    <div className="flex items-center gap-2">
      <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-xs font-medium ${colors.text} ${colors.bg} ${colors.border}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
        {getStatusLabel(status)}
      </div>
      {step && <span className="text-xs text-muted-foreground">paso {step.step} de {step.total}</span>}
    </div>
  );
}

export default function ComprasPage() {
  const router = useRouter();
  const { user, isLoading: userLoading } = useUser();
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const { userProfile, isLoading: profileLoading } = useUserProfile();

  const [activeTab, setActiveTab] = useState<'list' | 'new' | 'approvals' | 'ordenes'>('list');
  const [editingPr, setEditingPr] = useState<PurchaseRequest | null>(null);
  const [detailPr, setDetailPr] = useState<PurchaseRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Initialise from localStorage synchronously to avoid waiting for companies to load
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('compras_selectedCompanyId');
  });

  useEffect(() => {
    if (!userLoading && !user) router.replace('/login');
  }, [user, userLoading, router]);

  const role = userProfile?.role ?? 'user';
  const isAdmin = isAdminRole(role);

  // Load all companies for admin selector — start fetching immediately (not gated on isAdmin)
  // so the query fires in parallel with the profile load
  const allCompaniesQuery = useMemoFirebase(
    () => firestore ? query(collection(firestore, 'companies'), orderBy('name')) : null,
    [firestore]
  );
  const { data: allCompanies } = useCollection<Company>(allCompaniesQuery);

  // Validate stored company ID once companies load; fallback to first
  useEffect(() => {
    if (!isAdmin || !allCompanies || allCompanies.length === 0) return;
    if (selectedCompanyId && allCompanies.some(c => c.id === selectedCompanyId)) return; // already valid
    setSelectedCompanyId(allCompanies[0].id);
  }, [isAdmin, selectedCompanyId, allCompanies]);

  useEffect(() => {
    if (isAdmin && selectedCompanyId) {
      localStorage.setItem('compras_selectedCompanyId', selectedCompanyId);
    }
  }, [isAdmin, selectedCompanyId]);

  // For admins: use selected company (available instantly from localStorage).
  // For others: use their companyId once profile loads.
  const companyId = isAdmin ? (selectedCompanyId ?? '') : (userProfile?.companyId ?? '');
  const selectedCompany = isAdmin ? allCompanies?.find(c => c.id === companyId) : null;

  // Load company doc to check approvers
  const companyDocRef = useMemoFirebase(
    () => firestore && companyId ? doc(firestore, `companies/${companyId}`) : null,
    [firestore, companyId]
  );
  const { data: companyDoc } = useDoc<Company>(companyDocRef);

  // Determine user's approval step from the company's approvers map
  const myApprovalStep = useMemo(() => {
    if (!companyDoc?.approvers || !user) return null;
    const uid = user.uid;
    if (companyDoc.approvers.coo?.some(a => a.uid === uid)) return 'coo' as const;
    if (companyDoc.approvers.finanzas?.some(a => a.uid === uid)) return 'finanzas' as const;
    if (companyDoc.approvers.ceo?.some(a => a.uid === uid)) return 'ceo' as const;
    if (companyDoc.approvers.accionista?.some(a => a.uid === uid)) return 'accionista' as const;
    return null;
  }, [companyDoc, user]);

  const isCreator = CREATOR_ROLES.includes(role);
  const isApprover = myApprovalStep ? APPROVER_ROLES.includes(myApprovalStep) : false;
  const isCeo = myApprovalStep === 'ceo';
  const isShareholder = myApprovalStep === 'accionista';
  const isFinance = myApprovalStep === 'finanzas';

  const myPendingStatus: PurchaseRequestStatus | null =
    myApprovalStep === 'coo' ? 'pendiente_coo' :
    myApprovalStep === 'finanzas' ? 'pendiente_finanzas' :
    myApprovalStep === 'ceo' ? 'pendiente_ceo' :
    myApprovalStep === 'accionista' ? 'pendiente_accionistas' : null;

  // Load users from the same company — only when "new" tab is active (not needed for list/approvals)
  const needsCompanyUsers = activeTab === 'new';
  const companyUsersQuery = useMemoFirebase(
    () => firestore && companyId && needsCompanyUsers
      ? query(collection(firestore, 'users'), where('companyId', '==', companyId), orderBy('name'))
      : null,
    [firestore, companyId, needsCompanyUsers]
  );
  const { data: companyUsersRaw } = useCollection<UserProfile>(companyUsersQuery);
  const companyUsers = companyUsersRaw ?? [];

  const allPrsQuery = useMemoFirebase(
    () => firestore && companyId
      ? query(collection(firestore, `companies/${companyId}/purchaseRequests`), orderBy('createdAt', 'desc'))
      : null,
    [firestore, companyId]
  );
  const { data: allPrsRaw, isLoading: prsLoading } = useCollection<PurchaseRequest>(allPrsQuery);
  const allPrs = allPrsRaw ?? [];

  const myPrs = useMemo(() => allPrs.filter(pr => pr.createdBy === user?.uid), [allPrs, user]);

  const now = useMemo(() => toZonedTime(new Date(), APP_TIMEZONE), []);
  const monthStartISO = useMemo(() => startOfMonth(now).toISOString(), [now]);
  const approvedThisMonth = useMemo(
    () => allPrs.filter(pr => pr.status === 'aprobado' && pr.approvedAt && pr.approvedAt >= monthStartISO),
    [allPrs, monthStartISO]
  );
  const committedPrs = useMemo(
    () => allPrs.filter(pr => ['pendiente_coo', 'pendiente_finanzas', 'pendiente_ceo', 'pendiente_accionistas'].includes(pr.status)),
    [allPrs]
  );
  const approvedThisMonthAmount = useMemo(() => approvedThisMonth.reduce((s, pr) => s + pr.totalAmount, 0), [approvedThisMonth]);
  const committedAmount = useMemo(() => committedPrs.reduce((s, pr) => s + pr.totalAmount, 0), [committedPrs]);

  // Don't gate on companiesLoading — companies are for the selector, not the content.
  // For admins, companyId comes from localStorage instantly so PRs can load immediately.
  const isLoading = userLoading || profileLoading || prsLoading;

  const handleCreateOrSubmit = async (data: Record<string, unknown>, status: PurchaseRequestStatus) => {
    if (!firestore || !user || !companyId || !userProfile) return;
    setSubmitting(true);
    const nowISO = new Date().toISOString();
    const pr: Omit<PurchaseRequest, 'id'> = {
      ...(data as Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>),
      status,
      shareholderApprovals: {},
      comments: [],
      createdBy: user.uid,
      createdByName: userProfile.name,
      companyId,
      createdAt: nowISO,
      updatedAt: nowISO,
      lastStatusChangedAt: nowISO,
      remindersSent: { day1: false, day2: false, day5: false },
    };
    try {
      await addDoc(collection(firestore, `companies/${companyId}/purchaseRequests`), pr);
      toast({ title: status === 'borrador' ? 'Borrador guardado' : 'Solicitud enviada', description: data.title as string });
      setActiveTab('list');
    } catch (err) {
      console.error('[compras] Error creating PR:', err);
      toast({ title: 'Error al guardar', description: err instanceof Error ? err.message : 'Error desconocido', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateAndResubmit = async (prId: string, data: Record<string, unknown>, newStatus: PurchaseRequestStatus) => {
    if (!firestore || !companyId) return;
    setSubmitting(true);
    const nowISO = new Date().toISOString();
    try {
      await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
        ...data,
        status: newStatus,
        rejectedBy: null,
        rejectedByName: null,
        rejectedAt: null,
        rejectedStep: null,
        rejectionReason: null,
        updatedAt: nowISO,
        lastStatusChangedAt: nowISO,
        remindersSent: { day1: false, day2: false, day5: false },
      });
      toast({ title: 'Solicitud reenviada', description: data.title as string });
      setEditingPr(null);
      setActiveTab('list');
    } catch {
      toast({ title: 'Error al reenviar', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (prId: string) => {
    if (!firestore || !companyId || !userProfile) return;
    const pr = allPrs.find(p => p.id === prId);
    if (!pr) return;
    const nowISO = new Date().toISOString();

    try {
      if (pr.status === 'pendiente_accionistas') {
        const updatedApprovals = {
          ...pr.shareholderApprovals,
          [user!.uid]: { name: userProfile.name, approved: true, approvedAt: nowISO },
        };
        const allApproved = Object.values(updatedApprovals).every(v => v.approved);
        await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
          [`shareholderApprovals.${user!.uid}`]: { name: userProfile.name, approved: true, approvedAt: nowISO },
          ...(allApproved ? {
            status: 'aprobado',
            approvedAt: nowISO,
            updatedAt: nowISO,
            lastStatusChangedAt: nowISO,
            remindersSent: { day1: false, day2: false, day5: false },
          } : { updatedAt: nowISO }),
        });
        toast({ title: allApproved ? '🎉 Solicitud completamente aprobada' : 'Voto registrado' });
        return;
      }

      const nextStatus = getNextStatus(pr.status);
      if (!nextStatus) return;
      await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
        status: nextStatus,
        updatedAt: nowISO,
        lastStatusChangedAt: nowISO,
        remindersSent: { day1: false, day2: false, day5: false },
      });
      toast({ title: 'Solicitud aprobada', description: pr.title });
    } catch {
      toast({ title: 'Error al aprobar', variant: 'destructive' });
    }
  };

  const handleReject = async (prId: string, reason: string) => {
    if (!firestore || !companyId || !userProfile) return;
    const pr = allPrs.find(p => p.id === prId);
    if (!pr) return;
    const nowISO = new Date().toISOString();
    try {
      await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
        status: 'rechazado',
        rejectedBy: user!.uid,
        rejectedByName: userProfile.name,
        rejectedAt: nowISO,
        rejectedStep: pr.status,
        rejectionReason: reason,
        updatedAt: nowISO,
        lastStatusChangedAt: nowISO,
        remindersSent: { day1: false, day2: false, day5: false },
      });
      toast({ title: 'Solicitud rechazada', description: pr.title });
    } catch {
      toast({ title: 'Error al rechazar', variant: 'destructive' });
    }
  };

  const handleAddComment = async (prId: string, comment: PurchaseRequestComment) => {
    if (!firestore || !companyId) return;
    await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
      comments: arrayUnion(comment),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDelete = async (pr: PurchaseRequest) => {
    if (!firestore || !companyId) return;
    if (!confirm(`¿Eliminar "${pr.title}"? Esta acción no se puede deshacer.`)) return;
    try {
      await deleteDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${pr.id}`));
      toast({ title: 'Solicitud eliminada', description: pr.title });
      if (detailPr?.id === pr.id) setDetailPr(null);
    } catch {
      toast({ title: 'Error al eliminar', variant: 'destructive' });
    }
  };

  if (isLoading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  const hasAccess = isAdmin || isCreator || isApprover || isCeo || isShareholder;
  if (!hasAccess) {
    return (
      <AppShell>
        <PageHeader title="Compras" />
        <div className="text-center py-16 text-muted-foreground">No tienes acceso a este módulo.</div>
      </AppShell>
    );
  }

  const CompanySelector = isAdmin && allCompanies && allCompanies.length > 0 ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Building className="h-4 w-4" />
          {selectedCompany?.name ?? 'Seleccionar empresa'}
          <ChevronDown className="h-3.5 w-3.5 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {allCompanies.map(c => (
          <DropdownMenuItem
            key={c.id}
            onClick={() => setSelectedCompanyId(c.id)}
            className={c.id === companyId ? 'font-semibold bg-muted' : ''}
          >
            {c.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  // Pure approvers (not creators) get a dedicated approval-only view
  if ((isApprover || isCeo || isShareholder) && !isCreator) {
    return (
      <AppShell>
        <div className="p-4 md:p-6">
          <PageHeader title="Compras" subtitle="Solicitudes de compra" />
          {CompanySelector && <div className="mb-4">{CompanySelector}</div>}
          {isShareholder ? (
            <ShareholderView
              prs={allPrs}
              currentUserUid={user!.uid}
              currentUserName={userProfile!.name}
              onApprove={handleApprove}
              onReject={handleReject}
              onAddComment={handleAddComment}
            />
          ) : (
            <ApproverView
              prs={allPrs}
              pendingStatus={myPendingStatus!}
              approvedThisMonthCount={approvedThisMonth.length}
              totalCommittedAmount={committedAmount}
              approvedThisMonthAmount={approvedThisMonthAmount}
              showBudget={isFinance}
              monthlyBudget={null}
              currentUserUid={user!.uid}
              currentUserName={userProfile!.name}
              currentUserRole={role}
              onApprove={handleApprove}
              onReject={handleReject}
              onAddComment={handleAddComment}
            />
          )}
        </div>
      </AppShell>
    );
  }

  // Whether the creator also has an approval role (admin who is also an approver/shareholder)
  const hasApprovalRole = isCreator && (isApprover || isCeo || isShareholder);

  const editingRejected = editingPr?.status === 'rechazado';
  const resubmitStatus: PurchaseRequestStatus | null = editingPr?.rejectedStep
    ? (editingPr.rejectedStep as PurchaseRequestStatus)
    : null;

  return (
    <AppShell>
      <div className="p-4 md:p-6">
        <PageHeader title="Compras" subtitle="Solicitudes de compra" />
        {CompanySelector && <div className="mb-4">{CompanySelector}</div>}
        <Tabs value={activeTab} onValueChange={v => { setActiveTab(v as 'list' | 'new' | 'approvals' | 'ordenes'); setEditingPr(null); }}>
          <div className="mb-4 overflow-x-auto">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="list">
                <ClipboardList className="h-4 w-4 mr-1.5" />
                <span className="hidden sm:inline">Mis </span>Solicitudes
              </TabsTrigger>
              <TabsTrigger value="new">
                <Plus className="h-4 w-4 mr-1.5" />
                Nueva
              </TabsTrigger>
              {hasApprovalRole && (
                <TabsTrigger value="approvals">
                  <FileCheck className="h-4 w-4 mr-1.5" />
                  Aprobaciones
                </TabsTrigger>
              )}
              {isAdmin && (
                <TabsTrigger value="ordenes">
                  <Package className="h-4 w-4 mr-1.5" />
                  Órdenes
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="list">
            {myPrs.filter(pr => pr.status !== 'cancelado').length === 0 ? (
              <div className="text-center py-16 text-muted-foreground">
                <FileCheck className="h-10 w-10 mx-auto mb-3 opacity-40" />
                <p className="font-medium">Sin solicitudes aún</p>
                <p className="text-sm mt-1">Crea tu primera solicitud de compra.</p>
                <Button className="mt-4" onClick={() => setActiveTab('new')}>
                  <Plus className="h-4 w-4 mr-1" /> Nueva solicitud
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {myPrs.filter(pr => pr.status !== 'cancelado').map(pr => (
                  <Card
                    key={pr.id}
                    className="cursor-pointer hover:shadow-sm transition-shadow"
                    onClick={() => setDetailPr(pr)}
                  >
                    <CardContent className="p-3 sm:p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate text-sm sm:text-base">{pr.title}</p>
                          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                            {formatMXN(pr.totalAmount)} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                            {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                          </p>
                        </div>
                        <StatusBadge status={pr.status} />
                      </div>
                      {(['rechazado', 'borrador', 'pendiente_coo'].includes(pr.status) || pr.createdBy === user?.uid) && pr.status !== 'aprobado' && (
                        <div className="flex flex-wrap gap-2 mt-2 pt-2 border-t">
                          {pr.status === 'rechazado' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs h-7"
                              onClick={e => { e.stopPropagation(); setEditingPr(pr); setActiveTab('new'); }}
                            >
                              <PenLine className="h-3 w-3 mr-1" /> Editar y reenviar
                            </Button>
                          )}
                          {pr.status === 'borrador' && (
                            <Button
                              size="sm"
                              className="text-xs h-7"
                              onClick={e => { e.stopPropagation(); setEditingPr(pr); setActiveTab('new'); }}
                            >
                              <PenLine className="h-3 w-3 mr-1" /> Editar
                            </Button>
                          )}
                          {(['borrador', 'pendiente_coo'].includes(pr.status) || pr.createdBy === user?.uid) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10 text-xs h-7"
                              onClick={e => { e.stopPropagation(); handleDelete(pr); }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="new">
            {editingPr && editingRejected && (
              <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-sm">
                <span className="font-semibold text-destructive">Rechazado por {editingPr.rejectedByName}:</span>{' '}
                {editingPr.rejectionReason}
              </div>
            )}
            <PurchaseRequestForm
              initial={editingPr}
              companyUsers={companyUsers}
              submitLabel={editingRejected ? 'Reenviar para aprobación' : 'Enviar para aprobación'}
              submitting={submitting}
              onSaveDraft={!editingPr ? (data) => handleCreateOrSubmit(data as Record<string, unknown>, 'borrador') : undefined}
              onSubmit={async (data) => {
                if (editingPr?.id) {
                  await handleUpdateAndResubmit(editingPr.id, data as Record<string, unknown>, resubmitStatus ?? 'pendiente_coo');
                } else {
                  await handleCreateOrSubmit(data as Record<string, unknown>, 'pendiente_coo');
                }
              }}
            />
          </TabsContent>

          {hasApprovalRole && (
            <TabsContent value="approvals">
              {isShareholder ? (
                <ShareholderView
                  prs={allPrs}
                  currentUserUid={user!.uid}
                  currentUserName={userProfile!.name}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onAddComment={handleAddComment}
                />
              ) : (
                <ApproverView
                  prs={allPrs}
                  pendingStatus={myPendingStatus!}
                  approvedThisMonthCount={approvedThisMonth.length}
                  totalCommittedAmount={committedAmount}
                  approvedThisMonthAmount={approvedThisMonthAmount}
                  showBudget={isFinance}
                  monthlyBudget={null}
                  currentUserUid={user!.uid}
                  currentUserName={userProfile!.name}
                  currentUserRole={role}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onAddComment={handleAddComment}
                />
              )}
            </TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="ordenes">
              <OrdenesAdminTab companies={allCompanies ?? []} />
            </TabsContent>
          )}
        </Tabs>
      </div>

      <PurchaseRequestDetailSheet
        pr={detailPr}
        open={!!detailPr}
        onOpenChange={open => { if (!open) setDetailPr(null); }}
        currentUserUid={user?.uid ?? ''}
        currentUserName={userProfile?.name ?? ''}
        currentUserRole={role}
        onAddComment={handleAddComment}
      />
    </AppShell>
  );
}
