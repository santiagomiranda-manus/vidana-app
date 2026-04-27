# /compras — Multi-Level Purchase Order Approval System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone `/compras` procurement module with a 5-step sequential approval chain (Operations → COO → Finance → CEO → Shareholders unanimous), email notifications at every status change, and Day 1/2/5 reminder emails.

**Architecture:** New Firestore subcollection `companies/{companyId}/purchaseRequests`, new `/compras` Next.js route with role-based views, two new Cloud Functions (status-change trigger + daily scheduled reminders). Zero changes to existing routes, collections, or Cloud Functions. The only changes to existing files are: `src/lib/types.ts` (additive type extensions), `src/app/selection/page.tsx` (additive nav entry), and `functions/src/index.ts` (additive new exports).

**Tech Stack:** Next.js 15 App Router, TypeScript, Tailwind CSS, shadcn/ui, Firebase Firestore, Firebase Cloud Functions v2, Resend API

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `src/lib/types.ts` | Add PurchaseRequest types; extend UserProfile.role union |
| Create | `src/lib/procurement.ts` | Pure helpers: canApprove, getNextStatus, status labels/colors |
| Modify | `src/app/selection/page.tsx` | Add /compras to NAV_ITEMS; handle new roles in ROLE_LEVEL |
| Create | `src/app/compras/page.tsx` | Main page: role-based view routing + Mis Solicitudes (creator) |
| Create | `src/app/compras/components/PurchaseRequestForm.tsx` | Nueva Solicitud form (create/edit PO draft) |
| Create | `src/app/compras/components/PurchaseRequestDetailSheet.tsx` | Shared detail sheet: items, comments, approval timeline |
| Create | `src/app/compras/components/RejectDialog.tsx` | Shared rejection dialog with mandatory reason textarea |
| Create | `src/app/compras/components/ApproverView.tsx` | Shared view for COO / Finance / CEO approval queue |
| Create | `src/app/compras/components/BudgetSummary.tsx` | Finance-only budget stat cards + burn bar |
| Create | `src/app/compras/components/ShareholderView.tsx` | Accionista view with per-voter status tracker |
| Modify | `functions/src/index.ts` | Add onPurchaseRequestWrite + sendPurchaseReminders |

---

### Task 1: Extend Types

**Files:**
- Modify: `src/lib/types.ts`

- [ ] **Step 1: Read the current UserProfile interface**

Read `src/lib/types.ts` lines 112–120. Confirm the existing `role` union is `'admin' | 'operations' | 'user' | 'customer'`.

- [ ] **Step 2: Extend UserProfile.role**

Find the line:
```typescript
    role: 'admin' | 'operations' | 'user' | 'customer';
```

Replace with:
```typescript
    role: 'admin' | 'operations' | 'user' | 'customer' | 'coo' | 'finanzas' | 'ceo' | 'accionista';
```

- [ ] **Step 3: Add PurchaseRequest types after the existing PurchaseOrder block**

Find the comment `// ─── Recipes ───` and insert the following block immediately before it:

```typescript
// ─── Procurement (Compras) ────────────────────────────────────────────────────

export type PurchaseRequestStatus =
  | 'borrador'
  | 'pendiente_coo'
  | 'pendiente_finanzas'
  | 'pendiente_ceo'
  | 'pendiente_accionistas'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado';

export type PurchaseRequestCategory =
  | 'insumos'
  | 'equipo'
  | 'servicios'
  | 'mantenimiento'
  | 'otro';

export interface PurchaseRequestItem {
  description: string;
  quantity: number;
  unitCost: number;   // MXN
  totalCost: number;  // quantity * unitCost
}

export interface PurchaseRequestComment {
  uid: string;
  name: string;
  role: string;
  text: string;
  createdAt: string;  // ISO-8601
}

export interface ShareholderVote {
  name: string;
  approved: boolean;
  approvedAt: string | null;  // ISO-8601 or null if pending
}

export interface PurchaseRequest {
  id?: string;
  // Content
  title: string;
  description: string;
  category: PurchaseRequestCategory;
  items: PurchaseRequestItem[];
  totalAmount: number;         // MXN — sum of all item totalCost values
  supplierId?: string;
  supplierName?: string;       // denormalized
  // Workflow
  status: PurchaseRequestStatus;
  rejectedBy?: string;         // uid
  rejectedByName?: string;
  rejectedAt?: string;         // ISO-8601
  rejectedStep?: PurchaseRequestStatus;
  rejectionReason?: string;
  // Shareholder unanimous tracking (key = shareholder uid)
  shareholderApprovals: Record<string, ShareholderVote>;
  // Comments
  comments: PurchaseRequestComment[];
  // Meta
  createdBy: string;           // uid
  createdByName: string;       // denormalized
  companyId: string;           // denormalized for collectionGroup queries
  cafeteriaId?: string;
  // Timestamps
  createdAt: string;           // ISO-8601
  updatedAt: string;           // ISO-8601
  approvedAt?: string;         // ISO-8601 — set when status → aprobado
  // Reminder tracking
  lastStatusChangedAt: string; // ISO-8601 — reset on every status change
  remindersSent: {
    day1: boolean;
    day2: boolean;
    day5: boolean;
  };
}
```

- [ ] **Step 4: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -20`

Expected: no new errors (pre-existing errors are fine). If errors appear related to `UserProfile.role`, read them carefully — they indicate places where the existing code uses exhaustive role checks that need updating.

- [ ] **Step 5: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/types.ts
git commit -m "feat(types): add PurchaseRequest types and extend UserProfile role union"
```

---

### Task 2: Procurement Helper Utilities

**Files:**
- Create: `src/lib/procurement.ts`

- [ ] **Step 1: Create the file**

Create `src/lib/procurement.ts` with this content:

```typescript
import type { PurchaseRequestStatus } from '@/lib/types';

/** Returns the next status in the approval chain */
export function getNextStatus(current: PurchaseRequestStatus): PurchaseRequestStatus | null {
  const chain: PurchaseRequestStatus[] = [
    'borrador',
    'pendiente_coo',
    'pendiente_finanzas',
    'pendiente_ceo',
    'pendiente_accionistas',
    'aprobado',
  ];
  const idx = chain.indexOf(current);
  return idx >= 0 && idx < chain.length - 1 ? chain[idx + 1] : null;
}

/** Returns the previous status — used when determining who to notify on rejection */
export function getPreviousStatus(current: PurchaseRequestStatus): PurchaseRequestStatus | null {
  const chain: PurchaseRequestStatus[] = [
    'borrador',
    'pendiente_coo',
    'pendiente_finanzas',
    'pendiente_ceo',
    'pendiente_accionistas',
    'aprobado',
  ];
  const idx = chain.indexOf(current);
  return idx > 0 ? chain[idx - 1] : null;
}

/** Human-readable Spanish label for each status */
export function getStatusLabel(status: PurchaseRequestStatus): string {
  const labels: Record<PurchaseRequestStatus, string> = {
    borrador: 'Borrador',
    pendiente_coo: 'Esperando COO',
    pendiente_finanzas: 'Esperando Finanzas',
    pendiente_ceo: 'Esperando CEO',
    pendiente_accionistas: 'Esperando Accionistas',
    aprobado: 'Aprobado',
    rechazado: 'Rechazado',
    cancelado: 'Cancelado',
  };
  return labels[status] ?? status;
}

/** Tailwind color classes for badge styling per status */
export function getStatusColors(status: PurchaseRequestStatus): {
  dot: string;
  text: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'borrador':
      return { dot: 'bg-slate-400', text: 'text-slate-600', bg: 'bg-slate-50', border: 'border-slate-200' };
    case 'pendiente_coo':
      return { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' };
    case 'pendiente_finanzas':
      return { dot: 'bg-blue-500', text: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' };
    case 'pendiente_ceo':
      return { dot: 'bg-purple-500', text: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200' };
    case 'pendiente_accionistas':
      return { dot: 'bg-teal-500', text: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200' };
    case 'aprobado':
      return { dot: 'bg-green-500', text: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200' };
    case 'rechazado':
      return { dot: 'bg-red-500', text: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200' };
    case 'cancelado':
      return { dot: 'bg-slate-300', text: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-100' };
  }
}

/** Which step number (1-based) out of 4 a status represents for "paso N de 4" label */
export function getApprovalStep(status: PurchaseRequestStatus): { step: number; total: number } | null {
  const steps: Partial<Record<PurchaseRequestStatus, number>> = {
    pendiente_coo: 1,
    pendiente_finanzas: 2,
    pendiente_ceo: 3,
    pendiente_accionistas: 4,
  };
  const step = steps[status];
  return step !== undefined ? { step, total: 4 } : null;
}

/** Format a number as MXN currency string */
export function formatMXN(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(amount);
}

/** Category labels in Spanish */
export const CATEGORY_LABELS: Record<string, string> = {
  insumos: 'Insumos',
  equipo: 'Equipo',
  servicios: 'Servicios',
  mantenimiento: 'Mantenimiento',
  otro: 'Otro',
};
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "procurement" | head -10`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/procurement.ts
git commit -m "feat(procurement): add pure helper utilities for status chain, labels, and colors"
```

---

### Task 3: Update Selection Page

**Files:**
- Modify: `src/app/selection/page.tsx`

- [ ] **Step 1: Read the current NAV_ITEMS and ROLE_LEVEL blocks**

Read `src/app/selection/page.tsx` lines 1–40. Note the exact `UserRole` type definition and `ROLE_LEVEL` record.

- [ ] **Step 2: Update the local UserRole type and ROLE_LEVEL**

Find:
```typescript
type UserRole = 'admin' | 'operations' | 'user' | 'customer';
const ROLE_LEVEL: Record<UserRole, number> = { admin: 3, operations: 2, user: 1, customer: 0 };
```

Replace with:
```typescript
type UserRole = 'admin' | 'operations' | 'user' | 'customer' | 'coo' | 'finanzas' | 'ceo' | 'accionista';
const ROLE_LEVEL: Record<UserRole, number> = {
  admin: 3, operations: 2, user: 1, customer: 0,
  coo: 2, finanzas: 2, ceo: 3, accionista: 1,
};
```

- [ ] **Step 3: Add ShoppingBag import from lucide-react**

Find the lucide-react import line:
```typescript
import {
  Settings, ClipboardList, AreaChart, Tablet,
  ChefHat, ShoppingCart, Package, BookOpen, TrendingDown, Receipt,
} from 'lucide-react';
```

Replace with:
```typescript
import {
  Settings, ClipboardList, AreaChart, Tablet,
  ChefHat, ShoppingCart, Package, BookOpen, TrendingDown, Receipt, FileCheck,
} from 'lucide-react';
```

- [ ] **Step 4: Add /compras to NAV_ITEMS with an allowedRoles check**

The existing NAV_ITEMS uses `minRole` (level-based). `/compras` needs a different approach — it's visible to specific roles. Add an optional `allowedRoles` field to the type and filter logic.

Find the NAV_ITEMS declaration:
```typescript
const NAV_ITEMS: { href: string; label: string; icon: typeof ClipboardList; minRole?: UserRole }[] = [
```

Replace with:
```typescript
const NAV_ITEMS: { href: string; label: string; icon: typeof ClipboardList; minRole?: UserRole; allowedRoles?: UserRole[] }[] = [
```

Then add to the end of the NAV_ITEMS array, before the closing `]`:
```typescript
  { href: '/compras', label: 'Compras', icon: FileCheck, allowedRoles: ['admin', 'operations', 'coo', 'finanzas', 'ceo', 'accionista'] },
```

- [ ] **Step 5: Update the visibleNavItems filter to handle allowedRoles**

Find:
```typescript
  const visibleNavItems = NAV_ITEMS.filter(item => {
    const required = ROLE_LEVEL[item.minRole ?? 'user'];
    return ROLE_LEVEL[currentRole] >= required;
  });
```

Replace with:
```typescript
  const visibleNavItems = NAV_ITEMS.filter(item => {
    if (item.allowedRoles) return item.allowedRoles.includes(currentRole);
    const required = ROLE_LEVEL[item.minRole ?? 'user'];
    return ROLE_LEVEL[currentRole] >= required;
  });
```

- [ ] **Step 6: Verify it compiles with no errors in selection/page.tsx**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "selection" | head -10`

Expected: no output.

- [ ] **Step 7: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/selection/page.tsx
git commit -m "feat(navigation): add /compras to selection page for procurement roles"
```

---

### Task 4: RejectDialog Component

**Files:**
- Create: `src/app/compras/components/RejectDialog.tsx`

- [ ] **Step 1: Create the directory and file**

```bash
mkdir -p "/Users/santiagomiranda/Documents/Vidana/Vidana App/src/app/compras/components"
```

Create `src/app/compras/components/RejectDialog.tsx`:

```typescript
'use client';

import { useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

interface RejectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => Promise<void>;
  title?: string;
}

export function RejectDialog({ open, onOpenChange, onConfirm, title = 'Rechazar solicitud' }: RejectDialogProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (!reason.trim()) return;
    setSubmitting(true);
    try {
      await onConfirm(reason.trim());
      setReason('');
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={open => { if (!submitting) { onOpenChange(open); if (!open) setReason(''); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="reject-reason">Motivo del rechazo <span className="text-destructive">*</span></Label>
          <Textarea
            id="reject-reason"
            placeholder="Explica por qué se rechaza esta solicitud..."
            value={reason}
            onChange={e => setReason(e.target.value)}
            rows={4}
            disabled={submitting}
          />
          {!reason.trim() && <p className="text-xs text-muted-foreground">El motivo es obligatorio.</p>}
        </div>
        <DialogFooter className="gap-2">
          <DialogClose asChild>
            <Button variant="outline" disabled={submitting}>Cancelar</Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={!reason.trim() || submitting}
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirmar rechazo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "RejectDialog\|reject-dialog" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/RejectDialog.tsx
git commit -m "feat(compras): add RejectDialog shared component"
```

---

### Task 5: PurchaseRequestDetailSheet Component

**Files:**
- Create: `src/app/compras/components/PurchaseRequestDetailSheet.tsx`

- [ ] **Step 1: Create the file**

Create `src/app/compras/components/PurchaseRequestDetailSheet.tsx`:

```typescript
'use client';

import { useState } from 'react';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Send } from 'lucide-react';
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
  const order = ['pendiente_coo', 'pendiente_finanzas', 'pendiente_ceo', 'pendiente_accionistas', 'aprobado'];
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
  currentUserUid: string;
  currentUserName: string;
  currentUserRole: string;
  onAddComment?: (prId: string, comment: PurchaseRequestComment) => Promise<void>;
}

export function PurchaseRequestDetailSheet({
  pr,
  open,
  onOpenChange,
  currentUserUid,
  currentUserName,
  currentUserRole,
  onAddComment,
}: PurchaseRequestDetailSheetProps) {
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  if (!pr) return null;

  const colors = getStatusColors(pr.status);
  const step = getApprovalStep(pr.status);

  const handleAddComment = async () => {
    if (!commentText.trim() || !onAddComment || !pr.id) return;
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

          {/* Items table */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Artículos</p>
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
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
                    <span className={`text-sm ${state === 'current' ? 'font-semibold' : state === 'pending' ? 'text-muted-foreground' : ''}`}>
                      {label}
                    </span>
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
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "DetailSheet\|detail-sheet" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/PurchaseRequestDetailSheet.tsx
git commit -m "feat(compras): add PurchaseRequestDetailSheet with items, timeline, and comments"
```

---

### Task 6: PurchaseRequestForm Component

**Files:**
- Create: `src/app/compras/components/PurchaseRequestForm.tsx`

This form handles both creating a new draft and editing a rejected PO before resubmission.

- [ ] **Step 1: Create the file**

Create `src/app/compras/components/PurchaseRequestForm.tsx`:

```typescript
'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import type { PurchaseRequest, PurchaseRequestItem, PurchaseRequestCategory } from '@/lib/types';
import { formatMXN, CATEGORY_LABELS } from '@/lib/procurement';

interface PurchaseRequestFormProps {
  initial?: PurchaseRequest | null;
  onSubmit: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  onSaveDraft?: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  submitLabel?: string;
  submitting?: boolean;
}

const emptyItem = (): PurchaseRequestItem => ({ description: '', quantity: 1, unitCost: 0, totalCost: 0 });

export function PurchaseRequestForm({ initial, onSubmit, onSaveDraft, submitLabel = 'Enviar para aprobación', submitting = false }: PurchaseRequestFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState<PurchaseRequestCategory>(initial?.category ?? 'insumos');
  const [supplierName, setSupplierName] = useState(initial?.supplierName ?? '');
  const [items, setItems] = useState<PurchaseRequestItem[]>(initial?.items?.length ? initial.items : [emptyItem()]);
  const [savingDraft, setSavingDraft] = useState(false);

  useEffect(() => {
    if (initial) {
      setTitle(initial.title);
      setDescription(initial.description);
      setCategory(initial.category);
      setSupplierName(initial.supplierName ?? '');
      setItems(initial.items?.length ? initial.items : [emptyItem()]);
    }
  }, [initial]);

  const updateItem = (idx: number, field: keyof PurchaseRequestItem, value: string | number) => {
    setItems(prev => prev.map((item, i) => {
      if (i !== idx) return item;
      const updated = { ...item, [field]: value };
      updated.totalCost = updated.quantity * updated.unitCost;
      return updated;
    }));
  };

  const removeItem = (idx: number) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const totalAmount = items.reduce((sum, item) => sum + item.totalCost, 0);

  const buildData = () => ({
    title: title.trim(),
    description: description.trim(),
    category,
    items,
    totalAmount,
    supplierName: supplierName.trim() || undefined,
  });

  const isValid = title.trim().length > 0 && items.length > 0 && items.every(i => i.description.trim() && i.quantity > 0 && i.unitCost > 0);

  const handleSubmit = async () => {
    if (!isValid) return;
    await onSubmit(buildData() as any);
  };

  const handleSaveDraft = async () => {
    if (!onSaveDraft || !title.trim()) return;
    setSavingDraft(true);
    try { await onSaveDraft(buildData() as any); } finally { setSavingDraft(false); }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Basic info */}
      <Card>
        <CardHeader><CardTitle className="text-base">Información general</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="pr-title">Título <span className="text-destructive">*</span></Label>
            <Input id="pr-title" placeholder="Ej. Compra de gas L.P. — octubre" value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pr-desc">Descripción</Label>
            <Textarea id="pr-desc" placeholder="Contexto adicional..." value={description} onChange={e => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Categoría <span className="text-destructive">*</span></Label>
              <Select value={category} onValueChange={v => setCategory(v as PurchaseRequestCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pr-supplier">Proveedor</Label>
              <Input id="pr-supplier" placeholder="Nombre del proveedor" value={supplierName} onChange={e => setSupplierName(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Items */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Artículos</CardTitle>
          <Button type="button" size="sm" variant="outline" onClick={() => setItems(prev => [...prev, emptyItem()])}>
            <Plus className="h-4 w-4 mr-1" /> Agregar
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((item, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_80px_100px_100px_36px] gap-2 items-start">
              <div>
                <Input placeholder="Descripción" value={item.description} onChange={e => updateItem(idx, 'description', e.target.value)} />
              </div>
              <div>
                <Input type="number" min={1} placeholder="Cant." value={item.quantity || ''} onChange={e => updateItem(idx, 'quantity', Number(e.target.value))} />
              </div>
              <div>
                <Input type="number" min={0} placeholder="P. Unit." value={item.unitCost || ''} onChange={e => updateItem(idx, 'unitCost', Number(e.target.value))} />
              </div>
              <div>
                <Input value={formatMXN(item.totalCost)} readOnly className="bg-muted/50 text-right font-medium" />
              </div>
              <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(idx)} disabled={items.length === 1}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
          <div className="flex justify-end pt-2 border-t">
            <span className="text-sm font-semibold">Total: {formatMXN(totalAmount)}</span>
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex gap-3">
        {onSaveDraft && (
          <Button type="button" variant="outline" onClick={handleSaveDraft} disabled={!title.trim() || savingDraft || submitting}>
            {savingDraft && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar borrador
          </Button>
        )}
        <Button type="button" onClick={handleSubmit} disabled={!isValid || submitting || savingDraft}>
          {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "PurchaseRequestForm" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/PurchaseRequestForm.tsx
git commit -m "feat(compras): add PurchaseRequestForm with line-item editor and draft saving"
```

---

### Task 7: BudgetSummary Component

**Files:**
- Create: `src/app/compras/components/BudgetSummary.tsx`

- [ ] **Step 1: Create the file**

Create `src/app/compras/components/BudgetSummary.tsx`:

```typescript
'use client';

import { formatMXN } from '@/lib/procurement';

interface BudgetSummaryProps {
  approvedThisMonth: number;
  committed: number;          // sum of all pending POs (not yet approved)
  monthlyBudget: number | null;
}

export function BudgetSummary({ approvedThisMonth, committed, monthlyBudget }: BudgetSummaryProps) {
  const available = monthlyBudget != null ? monthlyBudget - approvedThisMonth - committed : null;
  const burnPct = monthlyBudget != null ? Math.min(100, Math.round(((approvedThisMonth + committed) / monthlyBudget) * 100)) : null;

  return (
    <div className="space-y-3 mb-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Aprobado este mes</p>
          <p className="text-xl font-bold text-green-700">{formatMXN(approvedThisMonth)}</p>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Comprometido</p>
          <p className="text-xl font-bold text-amber-700">{formatMXN(committed)}</p>
        </div>
        {monthlyBudget != null && (
          <>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Presupuesto mensual</p>
              <p className="text-xl font-bold text-blue-700">{formatMXN(monthlyBudget)}</p>
            </div>
            <div className="bg-card border rounded-xl p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Disponible</p>
              <p className={`text-xl font-bold ${(available ?? 0) < 0 ? 'text-destructive' : ''}`}>
                {formatMXN(available ?? 0)}
              </p>
            </div>
          </>
        )}
      </div>
      {burnPct != null && (
        <div>
          <div className="flex justify-between text-xs text-muted-foreground mb-1">
            <span>Uso del presupuesto mensual</span>
            <span>{burnPct}%</span>
          </div>
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all ${burnPct > 90 ? 'bg-destructive' : burnPct > 70 ? 'bg-amber-500' : 'bg-green-500'}`}
              style={{ width: `${burnPct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "BudgetSummary" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/BudgetSummary.tsx
git commit -m "feat(compras): add BudgetSummary component for Finance view"
```

---

### Task 8: ApproverView Component

**Files:**
- Create: `src/app/compras/components/ApproverView.tsx`

Shared approval queue for COO, Finance, and CEO. Finance also gets the BudgetSummary.

- [ ] **Step 1: Create the file**

Create `src/app/compras/components/ApproverView.tsx`:

```typescript
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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

  const pendingPrs = prs.filter(pr => pr.status === pendingStatus);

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
      <div className="grid grid-cols-3 gap-3 mb-4">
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
                <div className="p-4 border-b bg-muted/30 flex justify-between items-start">
                  <div>
                    <p className="font-semibold">{pr.title}</p>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {pr.createdByName} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                      {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                    </p>
                  </div>
                  <p className="text-xl font-bold shrink-0 ml-4">{formatMXN(pr.totalAmount)}</p>
                </div>

                {/* Items summary */}
                <div className="p-4 border-b">
                  <table className="w-full text-sm">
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
                      💬 {pr.comments[pr.comments.length - 1].name}: "{pr.comments[pr.comments.length - 1].text}"
                    </p>
                  </div>
                )}

                {/* Actions */}
                <div className="p-3 flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDetailPr(pr)}
                    className="mr-auto"
                  >
                    <MessageSquare className="h-4 w-4 mr-1" />
                    Ver detalle / comentar
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setRejectingPr(pr)}
                    disabled={approvingId === pr.id}
                  >
                    <XCircle className="h-4 w-4 mr-1" />
                    Rechazar
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleApprove(pr)}
                    disabled={approvingId === pr.id}
                    className="bg-green-600 hover:bg-green-700 text-white"
                  >
                    {approvingId === pr.id
                      ? <Loader2 className="h-4 w-4 animate-spin" />
                      : <CheckCircle className="h-4 w-4 mr-1" />}
                    Aprobar
                  </Button>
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
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "ApproverView" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/ApproverView.tsx
git commit -m "feat(compras): add ApproverView for COO/Finance/CEO approval queue"
```

---

### Task 9: ShareholderView Component

**Files:**
- Create: `src/app/compras/components/ShareholderView.tsx`

- [ ] **Step 1: Create the file**

Create `src/app/compras/components/ShareholderView.tsx`:

```typescript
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

  const pendingPrs = prs.filter(pr => pr.status === 'pendiente_accionistas');

  const myVote = (pr: PurchaseRequest) => pr.shareholderApprovals?.[currentUserUid];
  const hasVoted = (pr: PurchaseRequest) => !!myVote(pr)?.approved || myVote(pr)?.approved === false;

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
        const alreadyVoted = myCurrentVote !== undefined;

        return (
          <Card key={pr.id} className="border-2 border-teal-200">
            <CardContent className="p-0">
              <div className="p-4 border-b bg-teal-50/50 flex justify-between items-start">
                <div>
                  <p className="font-semibold">{pr.title}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {pr.createdByName} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                    {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Aprobado por COO, Finanzas y CEO</p>
                </div>
                <p className="text-xl font-bold shrink-0 ml-4">{formatMXN(pr.totalAmount)}</p>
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
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "ShareholderView" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/ShareholderView.tsx
git commit -m "feat(compras): add ShareholderView with per-voter status tracker"
```

---

### Task 10: Main /compras Page

**Files:**
- Create: `src/app/compras/page.tsx`

This is the main page. It routes to the right view based on role, handles all Firestore reads and writes, and wires up the components built in Tasks 4–9.

- [ ] **Step 1: Create the file**

Create `src/app/compras/page.tsx`:

```typescript
'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import {
  collection, query, where, orderBy, doc,
  addDoc, updateDoc, arrayUnion, serverTimestamp,
} from 'firebase/firestore';
import { formatInTimeZone } from 'date-fns-tz';
import { startOfMonth } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { AppShell, PageHeader } from '@/components/layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, Plus, FileCheck, ClipboardList, PenLine, CheckCircle, XCircle } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { APP_TIMEZONE } from '@/lib/constants';
import type {
  UserProfile, PurchaseRequest, PurchaseRequestComment, PurchaseRequestStatus,
} from '@/lib/types';
import {
  getStatusLabel, getStatusColors, getApprovalStep, formatMXN, getNextStatus, CATEGORY_LABELS,
} from '@/lib/procurement';
import { PurchaseRequestForm } from './components/PurchaseRequestForm';
import { PurchaseRequestDetailSheet } from './components/PurchaseRequestDetailSheet';
import { ApproverView } from './components/ApproverView';
import { ShareholderView } from './components/ShareholderView';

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

  const userProfileRef = useMemoFirebase(
    () => firestore && user ? doc(firestore, `users/${user.uid}`) : null,
    [firestore, user]
  );
  const { data: userProfile, isLoading: profileLoading } = useDoc<UserProfile>(userProfileRef);

  const [activeTab, setActiveTab] = useState<'list' | 'new'>('list');
  const [editingPr, setEditingPr] = useState<PurchaseRequest | null>(null);
  const [detailPr, setDetailPr] = useState<PurchaseRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!userLoading && !user) router.replace('/login');
  }, [user, userLoading, router]);

  const companyId = userProfile?.companyId ?? '';
  const role = userProfile?.role ?? 'user';
  const isCreator = CREATOR_ROLES.includes(role);
  const isApprover = APPROVER_ROLES.includes(role);
  const isCeo = role === 'ceo';
  const isShareholder = role === 'accionista';
  const isFinance = role === 'finanzas';

  // Determine which status this role approves
  const myPendingStatus: PurchaseRequestStatus | null =
    role === 'coo' ? 'pendiente_coo' :
    role === 'finanzas' ? 'pendiente_finanzas' :
    role === 'ceo' ? 'pendiente_ceo' :
    role === 'accionista' ? 'pendiente_accionistas' : null;

  // Firestore queries
  const allPrsQuery = useMemoFirebase(
    () => firestore && companyId
      ? query(collection(firestore, `companies/${companyId}/purchaseRequests`), orderBy('createdAt', 'desc'))
      : null,
    [firestore, companyId]
  );
  const { data: allPrs = [], isLoading: prsLoading } = useCollection<PurchaseRequest>(allPrsQuery);

  // Creator: my POs
  const myPrs = useMemo(() => allPrs.filter(pr => pr.createdBy === user?.uid), [allPrs, user]);

  // Finance budget calculations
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

  const isLoading = userLoading || profileLoading || prsLoading;

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleCreateOrSubmit = async (data: any, status: PurchaseRequestStatus) => {
    if (!firestore || !user || !companyId || !userProfile) return;
    setSubmitting(true);
    const now = new Date().toISOString();
    const pr: Omit<PurchaseRequest, 'id'> = {
      ...data,
      status,
      shareholderApprovals: {},
      comments: [],
      createdBy: user.uid,
      createdByName: userProfile.name,
      companyId,
      createdAt: now,
      updatedAt: now,
      lastStatusChangedAt: now,
      remindersSent: { day1: false, day2: false, day5: false },
    };
    try {
      await addDoc(collection(firestore, `companies/${companyId}/purchaseRequests`), pr);
      toast({ title: status === 'borrador' ? 'Borrador guardado' : 'Solicitud enviada', description: data.title });
      setActiveTab('list');
    } catch (e) {
      toast({ title: 'Error al guardar', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateAndResubmit = async (prId: string, data: any, newStatus: PurchaseRequestStatus) => {
    if (!firestore || !companyId) return;
    setSubmitting(true);
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
        ...data,
        status: newStatus,
        rejectedBy: null,
        rejectedByName: null,
        rejectedAt: null,
        rejectedStep: null,
        rejectionReason: null,
        updatedAt: now,
        lastStatusChangedAt: now,
        remindersSent: { day1: false, day2: false, day5: false },
      });
      toast({ title: 'Solicitud reenviada', description: data.title });
      setEditingPr(null);
      setActiveTab('list');
    } catch (e) {
      toast({ title: 'Error al reenviar', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (prId: string) => {
    if (!firestore || !companyId || !userProfile) return;
    const pr = allPrs.find(p => p.id === prId);
    if (!pr) return;
    const now = new Date().toISOString();

    if (pr.status === 'pendiente_accionistas') {
      // Shareholder vote — check if all voted after this one
      const updatedApprovals = {
        ...pr.shareholderApprovals,
        [user!.uid]: { name: userProfile.name, approved: true, approvedAt: now },
      };
      const allApproved = Object.values(updatedApprovals).every(v => v.approved);
      await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
        [`shareholderApprovals.${user!.uid}`]: { name: userProfile.name, approved: true, approvedAt: now },
        ...(allApproved ? {
          status: 'aprobado',
          approvedAt: now,
          updatedAt: now,
          lastStatusChangedAt: now,
          remindersSent: { day1: false, day2: false, day5: false },
        } : { updatedAt: now }),
      });
      toast({ title: allApproved ? '🎉 Solicitud completamente aprobada' : 'Voto registrado' });
      return;
    }

    const nextStatus = getNextStatus(pr.status);
    if (!nextStatus) return;
    await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
      status: nextStatus,
      updatedAt: now,
      lastStatusChangedAt: now,
      remindersSent: { day1: false, day2: false, day5: false },
    });
    toast({ title: 'Solicitud aprobada', description: pr.title });
  };

  const handleReject = async (prId: string, reason: string) => {
    if (!firestore || !companyId || !userProfile) return;
    const pr = allPrs.find(p => p.id === prId);
    if (!pr) return;
    const now = new Date().toISOString();
    await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
      status: 'rechazado',
      rejectedBy: user!.uid,
      rejectedByName: userProfile.name,
      rejectedAt: now,
      rejectedStep: pr.status,
      rejectionReason: reason,
      updatedAt: now,
      lastStatusChangedAt: now,
      remindersSent: { day1: false, day2: false, day5: false },
    });
    toast({ title: 'Solicitud rechazada', description: pr.title });
  };

  const handleAddComment = async (prId: string, comment: PurchaseRequestComment) => {
    if (!firestore || !companyId) return;
    await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
      comments: arrayUnion(comment),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCancelDraft = async (prId: string) => {
    if (!firestore || !companyId) return;
    await updateDoc(doc(firestore, `companies/${companyId}/purchaseRequests/${prId}`), {
      status: 'cancelado',
      updatedAt: new Date().toISOString(),
    });
    toast({ title: 'Borrador cancelado' });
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

  // Access guard — roles with no access see nothing
  const hasAccess = isCreator || isApprover || isCeo || isShareholder;
  if (!hasAccess) {
    return (
      <AppShell>
        <PageHeader title="Compras" />
        <div className="text-center py-16 text-muted-foreground">No tienes acceso a este módulo.</div>
      </AppShell>
    );
  }

  // ── Approver / CEO / Shareholder view ─────────────────────────────────────
  if (isApprover || isCeo || isShareholder) {
    return (
      <AppShell>
        <PageHeader title="Compras" subtitle="Solicitudes de compra" icon={<FileCheck className="h-6 w-6" />} />
        <div className="space-y-4 p-4 md:p-6">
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

  // ── Creator view (operations / admin) ─────────────────────────────────────
  const editingRejected = editingPr?.status === 'rechazado';
  const resubmitStatus: PurchaseRequestStatus | null = editingPr?.rejectedStep
    ? (editingPr.rejectedStep as PurchaseRequestStatus)
    : null;

  return (
    <AppShell>
      <PageHeader title="Compras" subtitle="Solicitudes de compra" icon={<FileCheck className="h-6 w-6" />} />
      <div className="p-4 md:p-6">
        <Tabs value={activeTab} onValueChange={v => { setActiveTab(v as 'list' | 'new'); setEditingPr(null); }}>
          <div className="flex items-center justify-between mb-4">
            <TabsList>
              <TabsTrigger value="list">
                <ClipboardList className="h-4 w-4 mr-1.5" />
                Mis Solicitudes
              </TabsTrigger>
              <TabsTrigger value="new">
                <Plus className="h-4 w-4 mr-1.5" />
                Nueva Solicitud
              </TabsTrigger>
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
                    <CardContent className="p-4 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{pr.title}</p>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          {formatMXN(pr.totalAmount)} · {CATEGORY_LABELS[pr.category] ?? pr.category} ·{' '}
                          {formatDistanceToNow(new Date(pr.createdAt), { addSuffix: true, locale: es })}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={pr.status} />
                        {pr.status === 'rechazado' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={e => { e.stopPropagation(); setEditingPr(pr); setActiveTab('new'); }}
                          >
                            <PenLine className="h-3.5 w-3.5 mr-1" /> Editar y reenviar
                          </Button>
                        )}
                        {pr.status === 'borrador' && (
                          <Button
                            size="sm"
                            onClick={e => { e.stopPropagation(); setEditingPr(pr); setActiveTab('new'); }}
                          >
                            <PenLine className="h-3.5 w-3.5 mr-1" /> Editar
                          </Button>
                        )}
                      </div>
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
              submitLabel={editingRejected ? 'Reenviar para aprobación' : 'Enviar para aprobación'}
              submitting={submitting}
              onSaveDraft={!editingPr ? (data) => handleCreateOrSubmit(data, 'borrador') : undefined}
              onSubmit={async (data) => {
                if (editingPr?.id) {
                  await handleUpdateAndResubmit(editingPr.id, data, resubmitStatus ?? 'pendiente_coo');
                } else {
                  await handleCreateOrSubmit(data, 'pendiente_coo');
                }
              }}
            />
          </TabsContent>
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
```

- [ ] **Step 2: Verify the full app compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30`

Fix any errors before committing. Common issues:
- Missing `arrayUnion` import from `firebase/firestore` — already included
- `PageHeader` props might vary — check how it's used in other pages (e.g., `/inventario/page.tsx`) and match the prop signature exactly

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/
git commit -m "feat(compras): add main /compras page with role-based views and Firestore integration"
```

---

### Task 11: Cloud Function — onPurchaseRequestWrite

**Files:**
- Modify: `functions/src/index.ts`

Adds email notifications triggered on every PurchaseRequest document write. Only fires when `status` changes.

- [ ] **Step 1: Read the end of functions/src/index.ts to find the right insertion point**

Run: `wc -l "/Users/santiagomiranda/Documents/Vidana/Vidana App/functions/src/index.ts"` to see total line count, then read the last 10 lines.

- [ ] **Step 2: Add the onDocumentWritten import**

At the top of `functions/src/index.ts`, find:
```typescript
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
```

Replace with:
```typescript
import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
```

- [ ] **Step 3: Add the APP_URL constant awareness**

The file already has `const APP_URL = 'https://vidana.com.mx';` — the new functions will reference it.

- [ ] **Step 4: Append the onPurchaseRequestWrite function at the end of functions/src/index.ts**

```typescript
// --- Purchase Request Notifications ---

function buildProcurementEmailHtml(opts: {
  subject: string;
  bodyHtml: string;
}): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;">
        <tr><td style="background:linear-gradient(135deg,#1d4ed8 0%,#2563eb 100%);height:6px;border-radius:12px 12px 0 0;"></td></tr>
        <tr><td style="background:#ffffff;padding:36px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <div style="text-align:center;margin-bottom:24px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="140" style="display:inline-block;height:auto;" />
          </div>
          ${opts.bodyHtml}
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
          <div style="text-align:center;">
            <a href="${APP_URL}/compras" style="display:inline-block;background:linear-gradient(135deg,#1d4ed8 0%,#2563eb 100%);color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:8px;">
              Ver en Vidana
            </a>
          </div>
        </td></tr>
        <tr><td style="padding:20px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Gestión de comedores empresariales · Vidana</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function getUserEmailsByRole(db: ReturnType<typeof getFirestore>, companyId: string, role: string): Promise<{ email: string; name: string }[]> {
  const snap = await db.collection('users')
    .where('companyId', '==', companyId)
    .where('role', '==', role)
    .get();
  return snap.docs
    .map(d => ({ email: d.data().email as string, name: d.data().name as string }))
    .filter(u => !!u.email);
}

async function sendBulkEmail(resend: InstanceType<typeof Resend>, recipients: { email: string; name: string }[], subject: string, html: string): Promise<void> {
  await Promise.all(recipients.map(r =>
    resend.emails.send({
      from: 'Vidana Compras <compras@vidana.com.mx>',
      to: [r.email],
      subject,
      html,
    }).catch(err => console.error(`[procurement email] Failed to send to ${r.email}:`, err))
  ));
}

export const onPurchaseRequestWrite = onDocumentWritten(
  { document: 'companies/{companyId}/purchaseRequests/{prId}', secrets: [resendApiKey] },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after) return; // deletion — ignore
    if (before?.status === after.status) return; // no status change — ignore

    const companyId = event.params.companyId;
    const db = getFirestore();
    const resend = new Resend(resendApiKey.value());
    const newStatus: string = after.status;
    const prTitle: string = escapeHtml(after.title ?? 'Solicitud');
    const prAmount: string = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(after.totalAmount ?? 0);
    const requesterName: string = escapeHtml(after.createdByName ?? '');

    const bodyBase = `
      <h2 style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;text-align:center;">Solicitud de Compra</h2>
      <table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px;color:#374151;margin:16px 0;">
        <tr style="border-bottom:1px solid #e5e7eb;">
          <td style="font-weight:600;width:120px;">Título</td><td>${prTitle}</td>
        </tr>
        <tr style="border-bottom:1px solid #e5e7eb;">
          <td style="font-weight:600;">Monto</td><td>${prAmount}</td>
        </tr>
        <tr>
          <td style="font-weight:600;">Solicitante</td><td>${requesterName}</td>
        </tr>
      </table>`;

    if (newStatus === 'pendiente_coo') {
      const recipients = await getUserEmailsByRole(db, companyId, 'coo');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Nueva solicitud de compra: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">Se requiere tu aprobación como COO para continuar el proceso.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Nueva solicitud de compra: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'pendiente_finanzas') {
      const recipients = await getUserEmailsByRole(db, companyId, 'finanzas');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Solicitud aprobada por COO — revisión de Finanzas: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">El COO ha aprobado esta solicitud. Se requiere tu aprobación de Finanzas.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Revisión Finanzas: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'pendiente_ceo') {
      const recipients = await getUserEmailsByRole(db, companyId, 'ceo');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Solicitud pendiente de tu aprobación (CEO): ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">COO y Finanzas han aprobado esta solicitud. Se requiere tu aprobación final como CEO.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Aprobación CEO requerida: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'pendiente_accionistas') {
      const recipients = await getUserEmailsByRole(db, companyId, 'accionista');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Tu voto es requerido — Solicitud de compra: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">El CEO ha aprobado esta solicitud. Se requiere tu voto como accionista para la aprobación final (se necesita aprobación unánime).</p>`,
        });
        await sendBulkEmail(resend, recipients, `Voto de accionista requerido: ${after.title ?? ''}`, html);
      }
    }

    // A shareholder just voted — notify remaining pending shareholders
    if (newStatus === 'pendiente_accionistas' && before?.status === 'pendiente_accionistas') {
      const allVotes: Record<string, any> = after.shareholderApprovals ?? {};
      const pendingUids = Object.entries(allVotes).filter(([, v]) => !v.approved && v.approvedAt === null).map(([uid]) => uid);
      if (pendingUids.length > 0) {
        const totalVoters = Object.keys(allVotes).length;
        const approvedCount = Object.values(allVotes).filter((v: any) => v.approved).length;
        const html = buildProcurementEmailHtml({
          subject: `Recordatorio de voto — Solicitud: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">${approvedCount} de ${totalVoters} accionistas han aprobado. Tu voto sigue siendo necesario para la aprobación unánime.</p>`,
        });
        const pendingDocs = await Promise.all(pendingUids.map(uid => db.collection('users').doc(uid).get()));
        const pendingRecipients = pendingDocs
          .filter(d => d.exists)
          .map(d => ({ email: d.data()!.email as string, name: d.data()!.name as string }))
          .filter(u => !!u.email);
        await sendBulkEmail(resend, pendingRecipients, `Voto pendiente: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'aprobado') {
      // Notify EVERYONE in the chain
      const [cooUsers, finanzasUsers, ceoUsers, accionistaUsers] = await Promise.all([
        getUserEmailsByRole(db, companyId, 'coo'),
        getUserEmailsByRole(db, companyId, 'finanzas'),
        getUserEmailsByRole(db, companyId, 'ceo'),
        getUserEmailsByRole(db, companyId, 'accionista'),
      ]);
      const creatorDoc = await db.collection('users').doc(after.createdBy).get();
      const creatorRecipient = creatorDoc.exists ? [{ email: creatorDoc.data()!.email as string, name: creatorDoc.data()!.name as string }] : [];
      const allRecipients = [...creatorRecipient, ...cooUsers, ...finanzasUsers, ...ceoUsers, ...accionistaUsers]
        .filter((r, i, arr) => arr.findIndex(x => x.email === r.email) === i); // deduplicate
      const html = buildProcurementEmailHtml({
        subject: `✅ Solicitud aprobada: ${prTitle}`,
        bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;font-weight:600;text-align:center;color:#15803d;">La solicitud ha sido aprobada por todos. Ya puede ejecutarse.</p>`,
      });
      await sendBulkEmail(resend, allRecipients, `✅ Aprobado: ${after.title ?? ''}`, html);
    }

    if (newStatus === 'rechazado') {
      // Notify the person who submitted to this step (go back one step)
      const rejectedStep: string = after.rejectedStep ?? '';
      const rejectionReason: string = escapeHtml(after.rejectionReason ?? '');
      const rejectedByName: string = escapeHtml(after.rejectedByName ?? '');

      const prevStepRoleMap: Record<string, string> = {
        pendiente_coo: 'creator',
        pendiente_finanzas: 'coo',
        pendiente_ceo: 'finanzas',
        pendiente_accionistas: 'ceo',
      };
      const prevRole = prevStepRoleMap[rejectedStep];
      let recipients: { email: string; name: string }[] = [];

      if (prevRole === 'creator') {
        const creatorDoc = await db.collection('users').doc(after.createdBy).get();
        if (creatorDoc.exists) recipients = [{ email: creatorDoc.data()!.email as string, name: creatorDoc.data()!.name as string }];
      } else if (prevRole) {
        recipients = await getUserEmailsByRole(db, companyId, prevRole);
      }

      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `❌ Solicitud rechazada: ${prTitle}`,
          bodyHtml: `${bodyBase}
            <div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;padding:14px;margin-top:16px;">
              <p style="margin:0;font-size:14px;font-weight:600;color:#dc2626;">Rechazado por ${rejectedByName}</p>
              <p style="margin:8px 0 0;font-size:14px;color:#374151;">${rejectionReason}</p>
            </div>
            <p style="font-size:14px;color:#374151;margin-top:16px;">Por favor revisa la solicitud, realiza los ajustes necesarios y reenvíala.</p>`,
        });
        await sendBulkEmail(resend, recipients, `❌ Rechazado: ${after.title ?? ''}`, html);
      }
    }
  }
);
```

- [ ] **Step 5: Verify the functions compile**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App/functions" && npx tsc --noEmit 2>&1 | head -20`

Expected: no new errors. If `onDocumentWritten` is not found, verify the import from `firebase-functions/v2/firestore` is correct for the installed version.

- [ ] **Step 6: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add functions/src/index.ts
git commit -m "feat(functions): add onPurchaseRequestWrite for procurement email notifications"
```

---

### Task 12: Cloud Function — sendPurchaseReminders

**Files:**
- Modify: `functions/src/index.ts`

Adds a daily scheduled Cloud Function that sends Day 1, 2, and 5 reminder emails to approvers who haven't acted.

- [ ] **Step 1: Append the scheduled function at the end of functions/src/index.ts**

```typescript
// --- Purchase Request Reminder Emails (scheduled daily) ---

export const sendPurchaseReminders = onSchedule(
  { schedule: 'every 24 hours', secrets: [resendApiKey] },
  async () => {
    const db = getFirestore();
    const resend = new Resend(resendApiKey.value());
    const now = Date.now();

    const PENDING_STATUSES = [
      'pendiente_coo',
      'pendiente_finanzas',
      'pendiente_ceo',
      'pendiente_accionistas',
    ];

    // Query all pending purchase requests across all companies
    for (const status of PENDING_STATUSES) {
      const snap = await db.collectionGroup('purchaseRequests')
        .where('status', '==', status)
        .get();

      for (const docSnap of snap.docs) {
        const pr = docSnap.data();
        const lastChanged = pr.lastStatusChangedAt ? new Date(pr.lastStatusChangedAt).getTime() : 0;
        const elapsedHours = (now - lastChanged) / (1000 * 60 * 60);
        const companyId: string = pr.companyId;
        const remindersSent = pr.remindersSent ?? { day1: false, day2: false, day5: false };

        const shouldSend =
          (elapsedHours >= 24 && !remindersSent.day1) ||
          (elapsedHours >= 48 && !remindersSent.day2) ||
          (elapsedHours >= 120 && !remindersSent.day5);

        if (!shouldSend) continue;

        const roleMap: Record<string, string> = {
          pendiente_coo: 'coo',
          pendiente_finanzas: 'finanzas',
          pendiente_ceo: 'ceo',
          pendiente_accionistas: 'accionista',
        };
        const targetRole = roleMap[status];

        let recipients: { email: string; name: string }[] = [];
        if (status === 'pendiente_accionistas') {
          // Only notify pending shareholders (not those who already voted)
          const votes: Record<string, any> = pr.shareholderApprovals ?? {};
          const pendingUids = Object.entries(votes).filter(([, v]) => !v.approved && v.approvedAt === null).map(([uid]) => uid);
          const docs = await Promise.all(pendingUids.map(uid => db.collection('users').doc(uid).get()));
          recipients = docs.filter(d => d.exists).map(d => ({ email: d.data()!.email as string, name: d.data()!.name as string })).filter(u => !!u.email);
        } else {
          recipients = await getUserEmailsByRole(db, companyId, targetRole);
        }

        if (recipients.length === 0) continue;

        const prTitle = escapeHtml(pr.title ?? 'Solicitud de compra');
        const prAmount = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(pr.totalAmount ?? 0);
        const daysWaiting = Math.floor(elapsedHours / 24);

        const html = buildProcurementEmailHtml({
          subject: `⏰ Recordatorio: solicitud pendiente de aprobación`,
          bodyHtml: `
            <h2 style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;text-align:center;">Solicitud pendiente</h2>
            <p style="font-size:14px;color:#374151;text-align:center;margin-bottom:16px;">Tienes una solicitud de compra esperando tu revisión desde hace <strong>${daysWaiting} día${daysWaiting !== 1 ? 's' : ''}</strong>.</p>
            <table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px;color:#374151;margin:0 0 16px;">
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="font-weight:600;width:120px;">Título</td><td>${prTitle}</td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="font-weight:600;">Monto</td><td>${prAmount}</td>
              </tr>
              <tr>
                <td style="font-weight:600;">Solicitante</td><td>${escapeHtml(pr.createdByName ?? '')}</td>
              </tr>
            </table>`,
        });

        // Send the reminder
        await sendBulkEmail(resend, recipients, `⏰ Recordatorio: ${pr.title ?? 'Solicitud pendiente'}`, html);

        // Update remindersSent flags
        const updatedFlags = { ...remindersSent };
        if (elapsedHours >= 24) updatedFlags.day1 = true;
        if (elapsedHours >= 48) updatedFlags.day2 = true;
        if (elapsedHours >= 120) updatedFlags.day5 = true;

        await docSnap.ref.update({ remindersSent: updatedFlags });
      }
    }
  }
);
```

- [ ] **Step 2: Verify functions compile**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App/functions" && npx tsc --noEmit 2>&1 | head -20`

Expected: no new errors.

- [ ] **Step 3: Verify entire Next.js app compiles cleanly**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -20`

Expected: no new errors (existing pre-existing errors are fine).

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add functions/src/index.ts
git commit -m "feat(functions): add sendPurchaseReminders daily scheduled Cloud Function"
```

---

## Self-Review

**Spec coverage:**
- ✅ Sequential 5-step chain (creator → COO → Finance → CEO → Shareholders unanimous) — Tasks 1, 10
- ✅ All purchases go through full chain regardless of amount — no threshold routing — Task 10
- ✅ operations and admin can create POs — Task 10 (CREATOR_ROLES constant)
- ✅ Rejection goes back one step, not to start — Task 10 (handleReject + handleUpdateAndResubmit)
- ✅ Rejection reason is mandatory — Task 4 (RejectDialog) and Task 10 (handleReject)
- ✅ Shareholder approval is unanimous — Task 10 (handleApprove checks allApproved)
- ✅ Full-chain confirmation email on final approval — Task 11 (newStatus === 'aprobado' sends to everyone)
- ✅ Day 1, 2, 5 reminders — Task 12
- ✅ Reminders reset on status change (lastStatusChangedAt + remindersSent reset) — Task 10
- ✅ Creator view: Mis Solicitudes + Nueva Solicitud tabs — Task 10
- ✅ Approver view (COO/Finance/CEO) with stats — Task 8
- ✅ Finance budget summary — Task 7
- ✅ Shareholder view with per-voter tracker — Task 9
- ✅ PO detail sheet with items, timeline, comments — Task 5
- ✅ /compras added to selection page — Task 3
- ✅ No changes to existing middleware (protected by default) — no task needed
- ✅ No changes to existing routes, collections, or Cloud Functions — architecture constraint met

**Placeholder scan:** None found. All code blocks are complete.

**Type consistency:**
- `PurchaseRequest`, `PurchaseRequestStatus`, `PurchaseRequestComment`, `ShareholderVote` defined in Task 1, used consistently across Tasks 5, 6, 8, 9, 10, 11, 12
- `getNextStatus`, `getStatusLabel`, `getStatusColors`, `getApprovalStep`, `formatMXN`, `CATEGORY_LABELS` defined in Task 2, imported where needed
- `getUserEmailsByRole` defined in Task 11, reused in Task 12 ✅ (same file scope)
- `buildProcurementEmailHtml` defined in Task 11, reused in Task 12 ✅ (same file scope)
- `sendBulkEmail` defined in Task 11, reused in Task 12 ✅ (same file scope)
