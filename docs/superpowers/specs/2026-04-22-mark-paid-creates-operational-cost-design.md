# Design: Mark Paid Creates Operational Cost

**Date:** 2026-04-22  
**Status:** Approved  
**Scope:** When an admin marks a purchase request as paid from the Órdenes admin tab, a confirmation dialog appears pre-filled with cost data. On confirm, both the PR status write and a new `operationalCosts` entry are created in parallel.

---

## Problem

Marking a purchase request as paid only updates the request status. The cost is not reflected anywhere in Costos, requiring admins to manually register the operational expense separately — creating risk of missed entries.

---

## Goal

After confirming "Marcar pagada" on a purchase request, automatically register the payment as an operational cost for that company's Costos dashboard, with a pre-filled dialog the admin can review and adjust before saving.

---

## Scope

**In scope:**
- New `'reembolso'` value in `OperationalCostCategory`
- Label for `reembolso` in `OPERATIONAL_COST_CATEGORIES` in `src/app/costos/page.tsx`
- New `MarkPaidDialog` component in `src/app/compras/components/`
- Modified `SolicitudesSection` in `OrdenesAdminTab`: clicking "Marcar pagada" opens the dialog instead of writing directly
- On dialog confirm: two parallel Firestore writes — PR status → `'pagado'` + new `operationalCosts` doc
- Updated Firestore rule for `operationalCosts` create: change `isUserAdmin` → `isAdminLevel()` so COO/Finanzas/CEO/Accionista can write costs (they already see the Órdenes tab and can mark paid)
- Deploy updated Firestore rules

**Out of scope:**
- Editing or deleting the created cost entry from Compras (Costos page handles that)
- Marking purchase orders (not requests) as paid creating a cost entry
- Any changes to the Costos page UI beyond adding the `reembolso` category
- Undo / rollback if one of the two writes fails

---

## Data Model Changes

### `src/lib/types.ts`

```ts
// Before
export type OperationalCostCategory =
  | 'renta'
  | 'mantenimiento'
  | 'desechables'
  | 'capacitacion'
  | 'seguros'
  | 'servicios'
  | 'otro';

// After — add 'reembolso'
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

No other type changes — the `OperationalCost` interface is unchanged.

### `src/app/costos/page.tsx`

Add entry to `OPERATIONAL_COST_CATEGORIES` array (after `'otro'`):
```ts
{ value: 'reembolso', label: 'Reembolso' },
```

### `firestore.rules`

Change `operationalCosts` create/update rule from `isUserAdmin` to `isAdminLevel()`:

```
// Before
match /companies/{companyId}/operationalCosts/{costId} {
  allow get, list: if request.auth != null && isMemberOrAdmin(companyId);
  allow create, update: if request.auth != null && isUserAdmin(request.auth.uid)
                         && request.resource.data.companyId == companyId;
  allow delete: if false;
}

// After
match /companies/{companyId}/operationalCosts/{costId} {
  allow get, list: if request.auth != null && isMemberOrAdmin(companyId);
  allow create, update: if request.auth != null && isAdminLevel()
                         && request.resource.data.companyId == companyId;
  allow delete: if false;
}
```

`isAdminLevel()` already exists and covers `admin, coo, finanzas, ceo, accionista` — the same roles that have access to the Órdenes admin tab.

---

## Category Mapping

Maps `PurchaseRequestCategory` → `OperationalCostCategory` for pre-filling the dialog:

```ts
const PR_TO_COST_CATEGORY: Record<PurchaseRequestCategory, OperationalCostCategory> = {
  mantenimiento: 'mantenimiento',
  servicios:     'servicios',
  insumos:       'desechables',
  equipo:        'reembolso',
  otro:          'otro',
};
```

Defined as a module-level constant in `OrdenesAdminTab.tsx`.

---

## Architecture

### New file: `src/app/compras/components/MarkPaidDialog.tsx`

A Dialog component wrapping the cost confirmation form. Responsibilities:
- Receives the PR, company name, `open`, `onOpenChange`, `onConfirm`, and `isPending` props
- Initializes form state from PR data on mount (via `useEffect` on `pr`)
- Renders four editable fields: Categoría (Select), Descripción (Input), Monto (number Input), Mes (month Input)
- Shows company name as read-only context in the dialog header
- "Cancelar" calls `onOpenChange(false)` — no writes
- "Confirmar y marcar pagada" calls `onConfirm({ category, description, amount, month })` and is disabled when `isPending`

**Props interface:**
```ts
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
```

**Form initialization** (inside `useEffect` triggered when `pr` changes):
```ts
setCategory(pr ? PR_TO_COST_CATEGORY[pr.category] : 'otro');
setDescription(pr?.title ?? '');
setAmountStr(pr ? String(pr.totalAmount) : '');
setMonth(format(new Date(), 'yyyy-MM'));
```

`PR_TO_COST_CATEGORY` is imported from `OrdenesAdminTab.tsx` — wait, that would create a circular dep. Instead, move the constant to a shared location or duplicate it in the dialog. **Decision: define it in `MarkPaidDialog.tsx` and import `PurchaseRequestCategory` from types.**

### Modified: `src/app/compras/components/OrdenesAdminTab.tsx`

Changes inside `SolicitudesSection`:

1. **New state:**
   - `dialogOpen: boolean` — controls `MarkPaidDialog` visibility
   - `pendingPR: (PurchaseRequest & { id: string }) | null` — the PR awaiting confirmation

2. **New hook:** `const { user } = useUser();` — needed for `createdBy` field on the cost doc

3. **"Marcar pagada" button** now calls:
   ```ts
   setPendingPR(pr);
   setDialogOpen(true);
   ```
   instead of `handleMarkPaid(pr)` directly.

4. **`handleMarkPaid` renamed to `handleConfirm`** — takes `costData` from the dialog:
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

5. **`<MarkPaidDialog>`** rendered at the bottom of `SolicitudesSection` return:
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

6. **`onMarkPaid` prop to `PurchaseRequestDetailSheet`** also changed to open the dialog:
   ```tsx
   onMarkPaid={
     selectedPR?.status === 'aprobado'
       ? () => { setPendingPR(selectedPR!); setDialogOpen(true); }
       : undefined
   }
   ```

---

## Failure Handling

If either Firestore write fails, a destructive toast is shown but no rollback occurs. The PR may be marked `pagado` without a cost entry (or vice versa) in a partial failure. This is acceptable given the low frequency of the operation and the fact that admins can manually create a cost entry in Costos if needed.

---

## Deployment Checklist

1. Deploy updated `firestore.rules`: `firebase deploy --only firestore:rules --project studio-2129569698-d805d`
2. App Hosting auto-deploys on push to `main`
3. No index changes needed

---

## What Is Not Changing

- The PO "Marcar pagada" flow (purchase orders): unchanged, no cost entry created
- The Costos page UI: only gains the `reembolso` category option
- The per-company Compras view: untouched
