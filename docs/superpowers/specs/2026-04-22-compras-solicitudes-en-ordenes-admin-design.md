# Design: Purchase Requests in Órdenes Admin Tab

**Date:** 2026-04-22  
**Status:** Approved  
**Scope:** Add a "Solicitudes de compra" section above the existing "Órdenes de compra" section in the Órdenes admin tab (`/compras`). Admins can see all purchase requests across all companies, view full details, and mark approved ones as paid.

---

## Problem

The Órdenes admin tab only shows purchase orders (`purchaseOrders`). Purchase requests (`purchaseRequests`) — which go through the COO → Finanzas → CEO → Accionistas approval chain — are invisible from the admin view. Admins cannot track their payment status or see them in one unified place.

---

## Goal

Give admins a unified view in the Órdenes tab with two sections:

1. **Solicitudes de compra** (top) — all purchase requests across all companies, newest first, with a "Marcar pagada" action for approved requests and click-to-detail sheet.
2. **Órdenes de compra** (bottom) — existing section, unchanged.

---

## Scope

**In scope:**
- New `'pagado'` value in `PurchaseRequestStatus` + `paidAt?: string` on `PurchaseRequest`
- `pagado` label and color in `getStatusLabel` and `getStatusColors` in `procurement.ts`
- Firestore collectionGroup index for `purchaseRequests.createdAt DESC`
- Firestore collectionGroup rule allowing admin-level users to list `purchaseRequests`
- Solicitudes section in `OrdenesAdminTab`: collectionGroup query, table, pagination
- `PurchaseRequestDetailSheet` gains `companyName?: string` prop (shown in header) and `onMarkPaid?: () => void` prop (shows "Marcar pagada" button when status is `aprobado`)
- "Marcar pagada" in the table row (status `aprobado` only) — writes `{ status: 'pagado', paidAt: ISO }` to the per-company subcollection path

**Out of scope:**
- Filtering by company, status, date, or category
- Creating or editing purchase requests from this view
- Exporting to CSV/Excel
- Changes to the per-company Compras view (MisSolicitudes tab)

---

## Data Model Changes

### `src/lib/types.ts`

```ts
// Before
export type PurchaseRequestStatus =
  | 'borrador'
  | 'pendiente_coo'
  | 'pendiente_finanzas'
  | 'pendiente_ceo'
  | 'pendiente_accionistas'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado';

// After — add 'pagado'
export type PurchaseRequestStatus =
  | 'borrador'
  | 'pendiente_coo'
  | 'pendiente_finanzas'
  | 'pendiente_ceo'
  | 'pendiente_accionistas'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado'
  | 'pagado';

// PurchaseRequest interface — add paidAt
export interface PurchaseRequest {
  // ... existing fields ...
  paidAt?: string;  // ISO-8601 — set when status → pagado
}
```

### `src/lib/procurement.ts`

Add `pagado` to `getStatusLabel`:
```ts
pagado: 'Pagado',
```

Add `pagado` to `getStatusColors`:
```ts
case 'pagado':
  return { dot: 'bg-green-500', text: 'text-green-700', bg: 'bg-green-100', border: 'border-green-200' };
```

### `firestore.indexes.json`

New field override for the collectionGroup query (same pattern as `purchaseOrders`):
```json
{
  "collectionGroup": "purchaseRequests",
  "fieldPath": "createdAt",
  "indexes": [
    { "order": "ASCENDING",  "queryScope": "COLLECTION" },
    { "order": "DESCENDING", "queryScope": "COLLECTION" },
    { "order": "ASCENDING",  "queryScope": "COLLECTION_GROUP" },
    { "order": "DESCENDING", "queryScope": "COLLECTION_GROUP" }
  ]
}
```

### `firestore.rules`

Add collectionGroup rule for `purchaseRequests`. The existing per-company rule handles get/list for members; the new rule enables cross-company listing for admins:

```
match /{path=**}/purchaseRequests/{prId} {
  allow list: if request.auth != null && isAdminLevel();
  allow update: if request.auth != null && isAdminLevel();
}
```

`allow update` is needed so the "Marcar pagada" write (`status: 'pagado'`, `paidAt`) succeeds via the collectionGroup path. (The per-company rule already allows `isOperationsOrAbove || isProcurementRole` to update, but those paths require membership — admin-level users hitting the doc via the collectionGroup ref need this rule.)

---

## Architecture

### Modified: `src/app/compras/components/OrdenesAdminTab.tsx`

Add a Solicitudes section **above** the existing Órdenes section. Structure:

```
<div className="space-y-8">
  {/* --- Solicitudes de compra --- */}
  <SolicitudesSection
    companies={companies}
    companyNameById={companyNameById}
    currentUser={{ uid, name, role }}
  />

  {/* --- Órdenes de compra --- */}
  {/* existing table + pagination, unchanged */}
</div>
```

Extract the Solicitudes logic into a `SolicitudesSection` sub-component (same file) to keep the file readable:

- Opens `collectionGroup(firestore, 'purchaseRequests')` ordered by `createdAt DESC`, limited to `pageLimit` (starts 25).
- `validPRs`: filter `!!pr.id && !!pr.companyId`.
- Error state: same `<Alert>` pattern as the Órdenes section (surfaces `failed-precondition` and other errors).
- Loading: skeleton rows (7 columns).
- Empty: `<EmptyState icon={ClipboardList} title="Sin solicitudes aún" />`.
- "Cargar más" checks `prs.length >= pageLimit` (raw count, not validPRs).

**Table columns:** Cocina · Título · Proveedor · Total · Estado · Fecha · Acciones

**Row click:** sets `selectedPR` state → opens `<PurchaseRequestDetailSheet>`.

**"Marcar pagada" button:** visible only when status is `'aprobado'`. On click, writes to `doc(firestore, \`companies/${pr.companyId}/purchaseRequests/${pr.id}\`)` with `{ status: 'pagado', paidAt: ISO }`. Uses same `pendingId` guard pattern as the PO section.

### Modified: `src/app/compras/components/PurchaseRequestDetailSheet.tsx`

Add two props:

```ts
interface PurchaseRequestDetailSheetProps {
  // ... existing props ...
  companyName?: string;   // shown in sheet header below the title
  onMarkPaid?: () => void; // if provided + status === 'aprobado', shows "Marcar pagada" button
}
```

**Header change:** add company name below the title badges:
```tsx
{companyName && (
  <p className="text-sm text-muted-foreground mt-1">{companyName}</p>
)}
```

**"Marcar pagada" button:** rendered at the bottom of the sheet content, above comments:
```tsx
{onMarkPaid && pr.status === 'aprobado' && (
  <Button onClick={onMarkPaid} className="w-full">
    <CheckCircle2 className="h-4 w-4 mr-2" />
    Marcar como pagada
  </Button>
)}
```

---

## Status Badge for `pagado`

In `getStatusColors`, `pagado` uses the same green family as `aprobado` but slightly darker background to distinguish it:

```
dot: bg-green-500  text: text-green-700  bg: bg-green-100  border: border-green-200
```

In the table, the badge reads "✓ Pagado" (using `getStatusLabel`).

---

## Deployment Checklist

1. Deploy updated `firestore.indexes.json`: `firebase deploy --only firestore:indexes --project studio-2129569698-d805d`
2. Deploy updated `firestore.rules`: `firebase deploy --only firestore:rules --project studio-2129569698-d805d`
3. App Hosting auto-deploys on push to `main`

---

## What Is Not Changing

- Per-company Compras view (MisSolicitudes, ApproverView, etc.): untouched.
- Existing Órdenes de compra section: untouched.
- Approval workflow: untouched. `pagado` is a terminal state only reachable from `aprobado` by admin.
- Non-admin users: the Órdenes tab remains invisible to them.
