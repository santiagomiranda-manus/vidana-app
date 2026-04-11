'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2, CheckCircle, XCircle, Clock } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import type { PurchaseRequest, PurchaseRequestComment } from '@/lib/types';
import { formatMXN, CATEGORY_LABELS } from '@/lib/procurement';
import { RejectDialog } from './RejectDialog';
import { PurchaseRequestDetailSheet } from './PurchaseRequestDetailSheet';

interface ShareholderViewProps {
  prs: PurchaseRequest[];
  currentUserUid: string;
  currentUserName: string;
  onApprove: (prId: string) => Promise<void>;
  onReject: (prId: string, reason: string) => Promise<void>;
  onAddComment: (prId: string, comment: PurchaseRequestComment) => Promise<void>;
}

export function ShareholderView({
  prs,
  currentUserUid,
  currentUserName,
  onApprove,
  onReject,
  onAddComment,
}: ShareholderViewProps) {
  const [actingId, setActingId] = useState<string | null>(null);
  const [rejectingPr, setRejectingPr] = useState<PurchaseRequest | null>(null);
  const [detailPr, setDetailPr] = useState<PurchaseRequest | null>(null);

  const pendingPrs = prs.filter(pr => {
    if (pr.status !== 'pendiente_accionistas') return false;
    // If the PR has assigned shareholders, only show it to them
    if (pr.assignees?.accionistas && pr.assignees.accionistas.length > 0) {
      return pr.assignees.accionistas.some(a => a.uid === currentUserUid);
    }
    return true; // no assignees set → visible to all shareholders
  });

  const handleApprove = async (pr: PurchaseRequest) => {
    if (!pr.id) return;
    setActingId(pr.id);
    try { await onApprove(pr.id); } finally { setActingId(null); }
  };

  const handleReject = async (reason: string) => {
    if (!rejectingPr?.id) return;
    await onReject(rejectingPr.id, reason);
    setRejectingPr(null);
  };

  if (pendingPrs.length === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <CheckCircle className="h-10 w-10 mx-auto mb-3 opacity-40" />
        <p className="font-medium">Sin solicitudes pendientes</p>
        <p className="text-sm mt-1">No hay solicitudes esperando tu voto.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {pendingPrs.map(pr => {
        const votes = pr.shareholderApprovals ?? {};
        const voteEntries = Object.entries(votes);
        const myCurrentVote = votes[currentUserUid];
        const alreadyVoted = myCurrentVote !== undefined && myCurrentVote.approvedAt !== null;

        return (
          <Card key={pr.id} className="border-2 border-teal-200">
            <CardContent className="p-0">
              <div className="p-3 sm:p-4 border-b bg-teal-50/50">
                <div className="flex justify-between items-start gap-2">
                  <p className="font-semibold text-sm sm:text-base">{pr.title}</p>
                  <p className="text-base sm:text-xl font-bold shrink-0">{formatMXN(pr.totalAmount)}</p>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                  {pr.createdByName} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                  {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                </p>
                <p className="text-xs text-muted-foreground mt-1">Aprobado por COO, Finanzas y CEO</p>
              </div>

              {/* Shareholder votes */}
              <div className="p-4 border-b space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Votos de accionistas</p>
                {voteEntries.map(([uid, vote]) => (
                  <div key={uid} className={`flex items-center justify-between text-sm ${uid === currentUserUid ? 'font-semibold' : ''}`}>
                    <span>{vote.name}{uid === currentUserUid ? ' (tú)' : ''}</span>
                    {vote.approved ? (
                      <span className="flex items-center gap-1 text-green-600 text-xs">
                        <CheckCircle className="h-3.5 w-3.5" /> Aprobó
                      </span>
                    ) : vote.approvedAt === null ? (
                      <span className="flex items-center gap-1 text-muted-foreground text-xs">
                        <Clock className="h-3.5 w-3.5" /> Pendiente
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-destructive text-xs">
                        <XCircle className="h-3.5 w-3.5" /> Rechazó
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="p-3 flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setDetailPr(pr)} className="mr-auto">
                  Ver detalle
                </Button>
                {!alreadyVoted ? (
                  <>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setRejectingPr(pr)}
                      disabled={actingId === pr.id}
                    >
                      <XCircle className="h-4 w-4 mr-1" /> Rechazar
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleApprove(pr)}
                      disabled={actingId === pr.id}
                      className="bg-green-600 hover:bg-green-700 text-white"
                    >
                      {actingId === pr.id
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <CheckCircle className="h-4 w-4 mr-1" />}
                      Aprobar
                    </Button>
                  </>
                ) : (
                  <Badge variant="outline" className={myCurrentVote.approved ? 'text-green-700 border-green-300 bg-green-50' : 'text-destructive border-destructive/30 bg-destructive/5'}>
                    {myCurrentVote.approved ? '✓ Aprobaste' : '✕ Rechazaste'}
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}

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
        currentUserRole="accionista"
        onAddComment={onAddComment}
      />
    </div>
  );
}
