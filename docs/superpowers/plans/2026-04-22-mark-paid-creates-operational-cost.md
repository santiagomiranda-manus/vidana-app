# Mark Paid Creates Operational Cost — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When an admin marks a purchase request as paid, a pre-filled confirmation dialog appears; on confirm, the PR status is set to `'pagado'` and a new `operationalCosts` document is created in the company's Costos subcollection.

**Architecture:** A new `MarkPaidDialog` component manages the cost form. `SolicitudesSection` in `OrdenesAdminTab.tsx` gates the existing "Marcar pagada" action behind this dialog, then issues two parallel Firestore writes on confirm. A new `'reembolso'` category is added to the `OperationalCostCategory` type and the Costos category list. The Firestore rule for `operationalCosts` create/update is widened from `isUserAdmin` to `isAdminLevel()` so COO/Finanzas/CEO/Accionista can write cost entries.

**Tech Stack:** Next.js 15, React, TypeScript, Firebase/Firestore, shadcn/ui (Dialog, Select, Input), date-fns format

---

## File Map

| Action | File |
|--------|------|
| Modify | `src/lib/types.ts` — add `'reembolso'` to `OperationalCostCategory` |
| Modify | `src/app/costos/page.tsx` — add Reembolso entry to `OPERATIONAL_COST_CATEGORIES` |
| Modify | `firestore.rules` — change operationalCosts rule to use `isAdminLevel()` |
| Create | `src/app/compras/components/MarkPaidDialog.tsx` |
| Modify | `src/app/compras/components/OrdenesAdminTab.tsx` — dialog-based flow + parallel writes |

---

### Task 1: Add `reembolso` to data model

**Files:**
- Modify: `src/lib/types.ts:456-463`
- Modify: `src/app/costos/page.tsx:44-52`

- [ ] **Step 1: Add `'reembolso'` to `OperationalCostCategory` in `src/lib/types.ts`**

Current block (lines 456-463):
```ts
export type OperationalCostCategory =
  | 'renta'
  | 'mantenimiento'
  | 'desechables'
  | 'capacitacion'
  | 'seguros'
  | 'servicios'
  | 'otro';
```

Replace with:
```ts
export type OperationalCostCategory =
  | 'renta'
  | 'mantenimiento'
  | 'desechables'
  | 'capacitacion'
  | 'seguros'
  | 'servicios'
  | 'otro'
  | 'reembolso';
```

- [ ] **Step 2: Add Reembolso label to `OPERATIONAL_COST_CATEGORIES` in `src/app/costos/page.tsx`**

Current block (lines 44-52):
```ts
const OPERATIONAL_COST_CATEGORIES: { value: OperationalCostCategory; label: string }[] = [
  { value: 'renta', label: 'Renta' },
  { value: 'mantenimiento', label: 'Mantenimiento de Equipo' },
  { value: 'desechables', label: 'Desechables/Empaque' },
  { value: 'capacitacion', label: 'Capacitación' },
  { value: 'seguros', label: 'Seguros' },
  { value: 'servicios', label: 'Servicios (gas, agua, luz)' },
  { value: 'otro', label: 'Otro' },
];
```

Replace with:
```ts
const OPERATIONAL_COST_CATEGORIES: { value: OperationalCostCategory; label: string }[] = [
  { value: 'renta', label: 'Renta' },
  { value: 'mantenimiento', label: 'Mantenimiento de Equipo' },
  { value: 'desechables', label: 'Desechables/Empaque' },
  { value: 'capacitacion', label: 'Capacitación' },
  { value: 'seguros', label: 'Seguros' },
  { value: 'servicios', label: 'Servicios (gas, agua, luz)' },
  { value: 'otro', label: 'Otro' },
  { value: 'reembolso', label: 'Reembolso' },
];
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30`

Expected: no errors related to `OperationalCostCategory`

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/types.ts src/app/costos/page.tsx
git commit -m "feat: add reembolso operational cost category"
```

---

### Task 2: Update Firestore rules + deploy

**Files:**
- Modify: `firestore.rules:235-240`

- [ ] **Step 1: Change operationalCosts create/update rule**

Current block in `firestore.rules` (lines 235-240):
```
match /companies/{companyId}/operationalCosts/{costId} {
  allow get, list: if request.auth != null && isMemberOrAdmin(companyId);
  allow create, update: if request.auth != null && isUserAdmin(request.auth.uid)
                         && request.resource.data.companyId == companyId;
  allow delete: if false;
}
```

Replace with:
```
match /companies/{companyId}/operationalCosts/{costId} {
  allow get, list: if request.auth != null && isMemberOrAdmin(companyId);
  allow create, update: if request.auth != null && isAdminLevel()
                         && request.resource.data.companyId == companyId;
  allow delete: if false;
}
```

Note: `isAdminLevel()` is already defined at line 44 of `firestore.rules` and covers `admin, coo, finanzas, ceo, accionista`. No new function needed.

- [ ] **Step 2: Deploy Firestore rules**

Run: `firebase deploy --only firestore:rules --project studio-2129569698-d805d`

Expected output: `✔  firestore: released rules firestore.rules to cloud.firestore`

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add firestore.rules
git commit -m "fix: allow COO/Finanzas/CEO/Accionista to create operational costs"
```

---

### Task 3: Create `MarkPaidDialog` component

**Files:**
- Create: `src/app/compras/components/MarkPaidDialog.tsx`

- [ ] **Step 1: Create the file**

```tsx
'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import type { OperationalCostCategory, PurchaseRequest, PurchaseRequestCategory } from '@/lib/types';

const PR_TO_COST_CATEGORY: Record<PurchaseRequestCategory, OperationalCostCategory> = {
  mantenimiento: 'mantenimiento',
  servicios:     'servicios',
  insumos:       'desechables',
  equipo:        'reembolso',
  otro:          'otro',
};

const CATEGORIES: { value: OperationalCostCategory; label: string }[] = [
  { value: 'renta',         label: 'Renta' },
  { value: 'mantenimiento', label: 'Mantenimiento de Equipo' },
  { value: 'desechables',   label: 'Desechables/Empaque' },
  { value: 'capacitacion',  label: 'Capacitación' },
  { value: 'seguros',       label: 'Seguros' },
  { value: 'servicios',     label: 'Servicios (gas, agua, luz)' },
  { value: 'otro',          label: 'Otro' },
  { value: 'reembolso',     label: 'Reembolso' },
];

interface MarkPaidDialogProps {
  pr: (PurchaseRequest & { id: string }) | null;
  companyName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (cost: {
    category: OperationalCostCategory;
    description: string;
    amount: number;
    month: string;
  }) => void;
  isPending: boolean;
}

export function MarkPaidDialog({
  pr,
  companyName,
  open,
  onOpenChange,
  onConfirm,
  isPending,
}: MarkPaidDialogProps) {
  const [category, setCategory] = useState<OperationalCostCategory>('otro');
  const [description, setDescription] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [month, setMonth] = useState('');

  useEffect(() => {
    if (!pr) return;
    setCategory(PR_TO_COST_CATEGORY[pr.category]);
    setDescription(pr.title);
    setAmountStr(String(pr.totalAmount));
    setMonth(format(new Date(), 'yyyy-MM'));
  }, [pr]);

  const handleConfirm = () => {
    const amount = parseFloat(amountStr);
    if (!amount || amount <= 0 || !description.trim() || !month) return;
    onConfirm({ category, description: description.trim(), amount, month });
  };

  const isValid = parseFloat(amountStr) > 0 && description.trim().length > 0 && month.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirmar pago y registrar gasto</DialogTitle>
          {companyName && (
            <p className="text-sm text-muted-foreground">{companyName}</p>
          )}
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Categoría</Label>
            <Select value={category} onValueChange={v => setCategory(v as OperationalCostCategory)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map(c => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Descripción</Label>
            <Input
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Descripción del gasto"
            />
          </div>

          <div className="space-y-2">
            <Label>Monto (MXN)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={amountStr}
              onChange={e => setAmountStr(e.target.value)}
              placeholder="0.00"
            />
          </div>

          <div className="space-y-2">
            <Label>Mes</Label>
            <Input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={!isValid || isPending}>
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Confirmar y marcar pagada
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30`

Expected: no errors in `MarkPaidDialog.tsx`

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/MarkPaidDialog.tsx
git commit -m "feat: add MarkPaidDialog for confirming PR payment and registering cost"
```

---

### Task 4: Wire dialog into `SolicitudesSection`

**Files:**
- Modify: `src/app/compras/components/OrdenesAdminTab.tsx`

This task replaces the direct `handleMarkPaid` write inside `SolicitudesSection` with the dialog-gated `handleConfirm` flow. The function at line 133 (`handleMarkPaid`) is fully replaced.

- [ ] **Step 1: Update imports at top of file**

Current imports line 1-28 of `OrdenesAdminTab.tsx`:
```ts
import { useMemo, useState } from 'react';
import { collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
```

Replace with:
```ts
import { useMemo, useState } from 'react';
import { collection, collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
```

Also add to the existing `@/firebase` import line:
```ts
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
```

And add to `updateDocumentNonBlocking` import line:
```ts
import { updateDocumentNonBlocking, addDocumentNonBlocking } from '@/firebase/non-blocking-updates';
```

And add after the other local component imports:
```ts
import { MarkPaidDialog } from './MarkPaidDialog';
```

And add to the types import line:
```ts
import type { Company, OperationalCostCategory, PurchaseOrder, PurchaseRequest } from '@/lib/types';
```

- [ ] **Step 2: Add dialog state and `useUser` hook inside `SolicitudesSection`**

Inside `SolicitudesSection`, after the existing state declarations (after line 113 `const [sheetOpen, setSheetOpen] = useState(false);`), add:

```ts
const [dialogOpen, setDialogOpen] = useState(false);
const [pendingPR, setPendingPR] = useState<(PurchaseRequest & { id: string }) | null>(null);
const { user } = useUser();
```

- [ ] **Step 3: Replace `handleMarkPaid` with `handleConfirm`**

Remove the existing `handleMarkPaid` function (lines 133-148):
```ts
const handleMarkPaid = (pr: PurchaseRequest & { id: string }) => {
  if (!firestore || pendingId) return;
  setPendingId(pr.id);
  const ref = doc(firestore, `companies/${pr.companyId}/purchaseRequests/${pr.id}`);
  updateDocumentNonBlocking(ref, {
    status: 'pagado',
    paidAt: new Date().toISOString(),
  })
    .then(() => {
      toast({ title: 'Solicitud marcada como pagada', description: pr.title });
      setSheetOpen(false);
      setSelectedPR(null);
    })
    .catch(() => toast({ title: 'Error al marcar como pagada', description: pr.title, variant: 'destructive' }))
    .finally(() => setPendingId(null));
};
```

Replace with:
```ts
const handleConfirm = (costData: {
  category: OperationalCostCategory;
  description: string;
  amount: number;
  month: string;
}) => {
  if (!firestore || !user || !pendingPR || pendingId) return;
  setPendingId(pendingPR.id);
  setDialogOpen(false);
  const prRef = doc(firestore, `companies/${pendingPR.companyId}/purchaseRequests/${pendingPR.id}`);
  const costsRef = collection(firestore, `companies/${pendingPR.companyId}/operationalCosts`);
  Promise.all([
    updateDocumentNonBlocking(prRef, { status: 'pagado', paidAt: new Date().toISOString() }),
    addDocumentNonBlocking(costsRef as any, {
      category: costData.category,
      description: costData.description,
      amount: costData.amount,
      month: costData.month,
      companyId: pendingPR.companyId,
      createdAt: new Date().toISOString(),
      createdBy: user.uid,
    } as any),
  ])
    .then(() => {
      toast({ title: 'Marcada como pagada y gasto registrado', description: pendingPR.title });
      setSheetOpen(false);
      setSelectedPR(null);
    })
    .catch(() => toast({ title: 'Error al procesar', description: pendingPR.title, variant: 'destructive' }))
    .finally(() => { setPendingId(null); setPendingPR(null); });
};
```

- [ ] **Step 4: Update the "Marcar pagada" button in the table row**

Change the onClick from `() => handleMarkPaid(pr)` to open the dialog:
```tsx
onClick={() => { setPendingPR(pr); setDialogOpen(true); }}
```

The button cell (around line 210-219) should become:
```tsx
<TableCell onClick={(e) => e.stopPropagation()}>
  {pr.status === 'aprobado' ? (
    <Button
      size="sm"
      variant="outline"
      className="h-7 text-xs"
      onClick={() => { setPendingPR(pr); setDialogOpen(true); }}
      disabled={pendingId === pr.id}
    >
      <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
      Marcar pagada
    </Button>
  ) : (
    <span className="text-muted-foreground text-xs">—</span>
  )}
</TableCell>
```

- [ ] **Step 5: Update `onMarkPaid` prop passed to `PurchaseRequestDetailSheet`**

Change the sheet `onMarkPaid` prop (around line 250) from:
```tsx
onMarkPaid={selectedPR?.status === 'aprobado' ? () => handleMarkPaid(selectedPR!) : undefined}
```

To:
```tsx
onMarkPaid={
  selectedPR?.status === 'aprobado'
    ? () => { setPendingPR(selectedPR!); setDialogOpen(true); }
    : undefined
}
```

- [ ] **Step 6: Add `<MarkPaidDialog>` to `SolicitudesSection` return JSX**

At the bottom of the `SolicitudesSection` return, just before the closing `</div>`, add:

```tsx
<MarkPaidDialog
  pr={pendingPR}
  companyName={pendingPR ? (companyNameById.get(pendingPR.companyId) ?? pendingPR.companyId) : ''}
  open={dialogOpen}
  onOpenChange={setDialogOpen}
  onConfirm={handleConfirm}
  isPending={!!pendingId}
/>
```

- [ ] **Step 7: Verify TypeScript compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30`

Expected: no errors

- [ ] **Step 8: Commit and push**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/OrdenesAdminTab.tsx
git commit -m "feat: mark paid opens dialog and creates operational cost entry"
gh repo sync
```

---

## Deployment Checklist

After all 4 tasks:

- [ ] Firestore rules deployed (done in Task 2)
- [ ] Push to `main` triggers App Hosting auto-deploy
- [ ] Smoke test: log in as COO or Finanzas, go to Compras → Órdenes, find an approved PR, click "Marcar pagada", verify dialog appears pre-filled, confirm → verify PR shows as pagado and Costos shows new entry

---

## What Is Not Changing

- PO "Marcar pagada" flow: unchanged, no cost entry created
- `PurchaseRequestDetailSheet` props: unchanged (`onMarkPaid?: () => void`)
- Costos page UI: only gains the `Reembolso` option in the category dropdown
