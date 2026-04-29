'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, CheckCircle, XCircle, MessageSquare } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import type { PurchaseRequest, PurchaseRequestComment, PurchaseRequestStatus } from '@/lib/types';
import { getStatusLabel, formatMXN, CATEGORY_LABELS } from '@/lib/procurement';
import { RejectDialog } from './RejectDialog';
import { PurchaseRequestDetailSheet } from './PurchaseRequestDetailSheet';
import { BudgetSummary } from './BudgetSummary';

interface ApproverViewProps {
  prs: PurchaseRequest[];
  pendingStatus: PurchaseRequestStatus;
  approvedThisMonthCount: number;
  totalCommittedAmount: number;
  approvedThisMonthAmount: number;
  showBudget?: boolean;
  monthlyBudget?: number | null;
  currentUserUid: string;
  currentUserName: string;
  currentUserRole: string;
  onApprove: (prId: string) => Promise<void>;
  onReject: (prId: string, reason: string) => Promise<void>;
  onAddComment: (prId: string, comment: PurchaseRequestComment) => Promise<void>;
}

export function ApproverView({
  prs,
  pendingStatus,
  approvedThisMonthCount,
  totalCommittedAmount,
  approvedThisMonthAmount,
  showBudget = false,
  monthlyBudget = null,
  currentUserUid,
  currentUserName,
  currentUserRole,
  onApprove,
  onReject,
  onAddComment,
}: ApproverViewProps) {
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [rejectingPr, setRejectingPr] = useState<PurchaseRequest | null>(null);
  const [detailPr, setDetailPr] = useState<PurchaseRequest | null>(null);

  const pendingPrs = prs.filter(pr => {
    if (pr.status !== pendingStatus) return false;
    // If the PR has an assignee for this step, only show it to that person
    const stepKey = pendingStatus === 'pendiente_coo' ? 'coo'
      : pendingStatus === 'pendiente_finanzas' ? 'finanzas'
      : pendingStatus === 'pendiente_ceo' ? 'ceo' : null;
    if (stepKey && pr.assignees?.[stepKey]?.uid) {
      return pr.assignees[stepKey]!.uid === currentUserUid;
    }
    return true; // no assignee set → visible to anyone with the role
  });

  const handleApprove = async (pr: PurchaseRequest) => {
    if (!pr.id) return;
    setApprovingId(pr.id);
    try { await onApprove(pr.id); } finally { setApprovingId(null); }
  };

  const handleReject = async (reason: string) => {
    if (!rejectingPr?.id) return;
    await onReject(rejectingPr.id, reason);
    setRejectingPr(null);
  };

  return (
    <div>
      {/* Summary stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-amber-700">{pendingPrs.length}</p>
          <p className="text-xs text-muted-foreground mt-1">Pendientes</p>
        </div>
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-green-700">{approvedThisMonthCount}</p>
          <p className="text-xs text-muted-foreground mt-1">Aprobados este mes</p>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-center">
          <p className="text-lg font-bold text-blue-700">{formatMXN(totalCommittedAmount)}</p>
          <p className="text-xs text-muted-foreground mt-1">Total comprometido</p>
        </div>
      </div>

      {/* Finance budget section */}
      {showBudget && (
        <BudgetSummary
          approvedThisMonth={approvedThisMonthAmount}
          committed={totalCommittedAmount}
          monthlyBudget={monthlyBudget ?? null}
        />
      )}

      {pendingPrs.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <CheckCircle className="h-10 w-10 mx-auto mb-3 opacity-40" />
          <p className="font-medium">Sin solicitudes pendientes</p>
          <p className="text-sm mt-1">Todas las solicitudes han sido revisadas.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingPrs.map(pr => (
            <Card key={pr.id} className="border-2 border-primary/20">
              <CardContent className="p-0">
                <div className="p-3 sm:p-4 border-b bg-muted/30">
                  <div className="flex justify-between items-start gap-2">
                    <p className="font-semibold text-sm sm:text-base">{pr.title}</p>
                    <p className="text-base sm:text-xl font-bold shrink-0">{formatMXN(pr.totalAmount)}</p>
                  </div>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                    {pr.createdByName} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                    {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                  </p>
                </div>

                {/* Items summary */}
                <div className="p-4 border-b overflow-x-auto">
                  <table className="w-full text-sm min-w-[400px]">
                    <thead>
                      <tr className="text-xs text-muted-foreground">
                        <th className="text-left pb-1">Descripción</th>
                        <th className="text-right pb-1">Cant.</th>
                        <th className="text-right pb-1">P. Unit.</th>
                        <th className="text-right pb-1">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pr.items.map((item, i) => (
                        <tr key={i}>
                          <td className="py-0.5">{item.description}</td>
                          <td className="text-right py-0.5">{item.quantity}</td>
                          <td className="text-right py-0.5">{formatMXN(item.unitCost)}</td>
                          <td className="text-right py-0.5 font-medium">{formatMXN(item.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Latest comment if any */}
                {pr.comments && pr.comments.length > 0 && (
                  <div className="px-4 py-2 border-b bg-muted/20">
                    <p className="text-xs text-muted-foreground italic">
                      💬 {pr.comments[pr.comments.length - 1].name}: &ldquo;{pr.comments[pr.comments.length - 1].text}&rdquo;
                    </p>
                  </div>
                )}

                {/* Actions */}
                <div className="p-3 flex flex-col sm:flex-row gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDetailPr(pr)}
                    className="sm:mr-auto text-xs sm:text-sm"
                  >
                    <MessageSquare className="h-4 w-4 mr-1" />
                    Ver detalle
                  </Button>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setRejectingPr(pr)}
                      disabled={approvingId === pr.id}
                      className="flex-1 sm:flex-none"
                    >
                      <XCircle className="h-4 w-4 mr-1" />
                      Rechazar
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleApprove(pr)}
                      disabled={approvingId === pr.id}
                      className="bg-green-600 hover:bg-green-700 text-white flex-1 sm:flex-none"
                    >
                      {approvingId === pr.id
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <CheckCircle className="h-4 w-4 mr-1" />}
                      Aprobar
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <RejectDialog
        open={!!rejectingPr}
        onOpenChange={open => { if (!open) setRejectingPr(null); }}
        onConfirm={handleReject}
      />

      <PurchaseRequestDetailSheet
        pr={detailPr}
        open={!!detailPr}
        onOpenChange={open => { if (!open) setDetailPr(null); }}
        currentUserUid={currentUserUid}
        currentUserName={currentUserName}
        currentUserRole={currentUserRole}
        onAddComment={onAddComment}
      />
    </div>
  );
}
