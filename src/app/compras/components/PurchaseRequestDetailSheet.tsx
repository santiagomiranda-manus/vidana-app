'use client';

import { useState } from 'react';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Send, CheckCircle2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import type { PurchaseRequest, PurchaseRequestComment } from '@/lib/types';
import { getStatusLabel, getStatusColors, getApprovalStep, formatMXN, CATEGORY_LABELS } from '@/lib/procurement';

const APPROVAL_STEPS = [
  { key: 'pendiente_coo', label: 'COO' },
  { key: 'pendiente_finanzas', label: 'Finanzas' },
  { key: 'pendiente_ceo', label: 'CEO' },
  { key: 'pendiente_accionistas', label: 'Accionistas' },
  { key: 'aprobado', label: 'Aprobado' },
] as const;

function stepState(pr: PurchaseRequest, stepKey: string): 'done' | 'current' | 'pending' | 'rejected' {
  if (pr.status === 'rechazado' && pr.rejectedStep === stepKey) return 'rejected';
  const order = ['pendiente_coo', 'pendiente_finanzas', 'pendiente_ceo', 'pendiente_accionistas', 'aprobado', 'pagado'];
  const prIdx = order.indexOf(pr.status);
  const stepIdx = order.indexOf(stepKey);
  if (prIdx === -1) return 'pending';
  if (stepIdx < prIdx) return 'done';
  if (stepIdx === prIdx) return 'current';
  return 'pending';
}

interface PurchaseRequestDetailSheetProps {
  pr: PurchaseRequest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserUid?: string;
  currentUserName?: string;
  currentUserRole?: string;
  onAddComment?: (prId: string, comment: PurchaseRequestComment) => Promise<void>;
  companyName?: string;
  onMarkPaid?: () => void;
}

export function PurchaseRequestDetailSheet({
  pr,
  open,
  onOpenChange,
  currentUserUid = '',
  currentUserName = '',
  currentUserRole = '',
  onAddComment,
  companyName,
  onMarkPaid,
}: PurchaseRequestDetailSheetProps) {
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  if (!pr) return null;

  const colors = getStatusColors(pr.status);
  const step = getApprovalStep(pr.status);

  const handleAddComment = async () => {
    if (!commentText.trim() || !onAddComment || !pr.id || !currentUserUid) return;
    setSubmittingComment(true);
    const comment: PurchaseRequestComment = {
      uid: currentUserUid,
      name: currentUserName,
      role: currentUserRole,
      text: commentText.trim(),
      createdAt: new Date().toISOString(),
    };
    try {
      await onAddComment(pr.id, comment);
      setCommentText('');
    } finally {
      setSubmittingComment(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="pr-6">{pr.title}</SheetTitle>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className={`${colors.text} ${colors.bg} ${colors.border}`}>
              <span className={`w-2 h-2 rounded-full ${colors.dot} mr-1.5`} />
              {getStatusLabel(pr.status)}
            </Badge>
            {step && (
              <span className="text-xs text-muted-foreground">paso {step.step} de {step.total}</span>
            )}
            <Badge variant="secondary">{CATEGORY_LABELS[pr.category] ?? pr.category}</Badge>
          </div>
          {companyName && (
            <p className="text-sm text-muted-foreground mt-1">{companyName}</p>
          )}
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Amount + meta */}
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs text-muted-foreground">Solicitado por</p>
              <p className="font-medium text-sm">{pr.createdByName}</p>
              {pr.supplierName && <p className="text-xs text-muted-foreground mt-1">Proveedor: {pr.supplierName}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-xl font-bold">{formatMXN(pr.totalAmount)}</p>
            </div>
          </div>

          {pr.description && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Descripción</p>
              <p className="text-sm text-muted-foreground">{pr.description}</p>
            </div>
          )}

          {onMarkPaid && pr.status === 'aprobado' && (
            <Button className="w-full" onClick={onMarkPaid}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Marcar como pagada
            </Button>
          )}

          {/* Items table */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Artículos</p>
            <div className="border rounded-lg overflow-x-auto">
              <table className="w-full text-xs sm:text-sm min-w-[360px]">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Descripción</th>
                    <th className="text-right px-3 py-2 font-medium">Cant.</th>
                    <th className="text-right px-3 py-2 font-medium">P. Unit.</th>
                    <th className="text-right px-3 py-2 font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {pr.items.map((item, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-2">{item.description}</td>
                      <td className="px-3 py-2 text-right">{item.quantity}</td>
                      <td className="px-3 py-2 text-right">{formatMXN(item.unitCost)}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatMXN(item.totalCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rejection info */}
          {pr.status === 'rechazado' && pr.rejectionReason && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3">
              <p className="text-xs font-semibold text-destructive mb-1">Rechazado por {pr.rejectedByName}</p>
              <p className="text-sm text-destructive/80">{pr.rejectionReason}</p>
            </div>
          )}

          {/* Approval timeline */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Progreso de aprobación</p>
            <div className="space-y-2">
              {APPROVAL_STEPS.map(({ key, label }) => {
                const state = stepState(pr, key);
                const assigneeMap: Record<string, string | string[] | undefined> = {
                  pendiente_coo: pr.assignees?.coo?.name,
                  pendiente_finanzas: pr.assignees?.finanzas?.name,
                  pendiente_ceo: pr.assignees?.ceo?.name,
                  pendiente_accionistas: pr.assignees?.accionistas?.map(a => a.name).join(', '),
                };
                const assigneeName = assigneeMap[key];
                return (
                  <div key={key} className="flex items-center gap-3">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      state === 'done' ? 'bg-green-500 text-white' :
                      state === 'current' ? 'bg-primary text-primary-foreground' :
                      state === 'rejected' ? 'bg-destructive text-white' :
                      'bg-muted text-muted-foreground'
                    }`}>
                      {state === 'done' ? '✓' : state === 'rejected' ? '✕' : ''}
                    </div>
                    <div className="flex flex-col">
                      <span className={`text-sm ${state === 'current' ? 'font-semibold' : state === 'pending' ? 'text-muted-foreground' : ''}`}>
                        {label}
                      </span>
                      {assigneeName && (
                        <span className="text-xs text-muted-foreground">{assigneeName}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Comments */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Comentarios ({pr.comments?.length ?? 0})
            </p>
            <div className="space-y-3 mb-3">
              {(pr.comments ?? []).map((c, i) => (
                <div key={i} className="bg-muted/50 rounded-lg p-3">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-semibold">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.role}</span>
                    <span className="text-xs text-muted-foreground ml-auto">
                      {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true, locale: es })}
                    </span>
                  </div>
                  <p className="text-sm">{c.text}</p>
                </div>
              ))}
              {(pr.comments ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground italic">Sin comentarios aún.</p>
              )}
            </div>
            {onAddComment && (
              <div className="flex gap-2">
                <Textarea
                  placeholder="Agregar comentario..."
                  value={commentText}
                  onChange={e => setCommentText(e.target.value)}
                  rows={2}
                  className="text-sm"
                  disabled={submittingComment}
                />
                <Button
                  size="icon"
                  onClick={handleAddComment}
                  disabled={!commentText.trim() || submittingComment}
                >
                  {submittingComment ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
