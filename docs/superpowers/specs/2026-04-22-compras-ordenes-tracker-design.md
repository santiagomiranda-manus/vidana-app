# Design: Unified PO Tracker in Compras

**Date:** 2026-04-22  
**Status:** Approved  
**Scope:** New "Órdenes" tab in `/compras`, admin-only, cross-company purchase order tracker with "mark as paid" action.

---

## Problem

Purchase orders are created per-company in Proveedores → Órdenes, but admins have no unified place to see all outstanding orders across all clients and track payment status. There is no "paid" state in the current PO lifecycle.

---

## Goal

Give admins a single read-at-a-glance table showing every purchase order across all companies, ordered newest first, with the ability to mark received orders as paid.

---

## Scope

**In scope:**
- New "Órdenes" tab in `/compras`, visible only to admin roles (`isAdminRole()`)
- Cross-company PO table: Cocina · Proveedor · Ítems · Total · Estado · Fecha · Acciones
- "Marcar como pagada" button on rows with status `received` — sets status to `paid` + writes `paidAt`
- New `paid` lifecycle step in `PurchaseOrderStatus` and `paidAt?: string` on `PurchaseOrder`
- Firestore `collectionGroup('purchaseOrders')` query ordered by `createdAt DESC`, paginated (25 + "Cargar más")
- Firestore composite index for the collectionGroup query
- Firestore rules update to allow admin collectionGroup reads on `purchaseOrders`

**Out of scope:**
- Filtering by company, supplier, status, or date
- Notes or comments on orders
- Export to Excel/CSV
- Changes to Proveedores → Órdenes tab (untouched)

---

## Data Model Changes

### `src/lib/types.ts`

```ts
// Before
export type PurchaseOrderStatus =
  | 'borrador' | 'enviado' | 'recibido'
  | 'draft' | 'sent' | 'confirmed' | 'received' | 'cancelled';

// After — add 'paid'
export type PurchaseOrderStatus =
  | 'borrador' | 'enviado' | 'recibido'
  | 'draft' | 'sent' | 'confirmed' | 'received' | 'paid' | 'cancelled';

// PurchaseOrder interface — add paidAt
export interface PurchaseOrder {
  // ... existing fields ...
  paidAt?: string; // ISO-8601 — set when status → paid
}
```

### `firestore.indexes.json`

New index for the collectionGroup query:

```json
{
  "collectionGroup": "purchaseOrders",
  "queryScope": "COLLECTION_GROUP",
  "fields": [
    { "fieldPath": "createdAt", "order": "DESCENDING" }
  ]
}
```

### `firestore.rules`

No changes needed. The collectionGroup `purchaseOrders` rule already exists:

```
match /{path=**}/purchaseOrders/{orderId} {
  allow list: if request.auth != null && isOperationsOrAbove(request.auth.uid);
}
```

Admins satisfy `isOperationsOrAbove`, so the new query works without any rules update.

---

## Architecture

### New file: `src/app/compras/components/OrdenesAdminTab.tsx`

Self-contained client component. Responsibilities:
- Opens a single `collectionGroup('purchaseOrders')` listener ordered by `createdAt DESC`, limited to `pageLimit` (starts at 25).
- Fetches the companies list (already available in `compras/page.tsx` as `allCompanies`) to resolve `companyId → name`. Passed in as a prop to avoid a duplicate query.
- Renders a `<Table>` with columns: Cocina, Proveedor, Ítems, Total, Estado, Fecha, Acciones.
- Status badges reuse the same `canonicalStatus()` + `statusBadge()` pattern from `OrdenesTab.tsx` — these will be extracted to a shared util `src/app/proveedores/components/shared/po-status.tsx` to avoid duplication.
- "Marcar como pagada" button: visible only when `canonicalStatus(po.status) === 'received'`. On click, calls `updateDocumentNonBlocking` on `companies/${po.companyId}/purchaseOrders/${po.id}` with `{ status: 'paid', paidAt: ISO }`.
- "Cargar más" button appends 25 to `pageLimit`, triggering a new query.
- Loading: skeleton rows. Empty: `<EmptyState>` with a box icon.

### Props

```ts
interface OrdenesAdminTabProps {
  companies: Company[]; // passed from compras/page.tsx — already loaded there
}
```

### Modified: `src/app/compras/page.tsx`

- Import `OrdenesAdminTab`.
- Add `'ordenes'` to the `activeTab` union type.
- Add a new `<TabsTrigger value="ordenes">` and `<TabsContent value="ordenes">` — both rendered only when `isAdmin`.
- Tab icon: `Package` (lucide).

---

## Status Badge for `paid`

```tsx
case 'paid':
  return (
    <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100 dark:bg-green-950 dark:text-green-300 dark:border-green-800">
      ✓ Pagada
    </Badge>
  );
```

The `canonicalStatus()` function gains a `'paid'` case that maps directly to `'paid'`.

---

## Shared Status Utility Extraction

`canonicalStatus()`, `statusLabel()`, and `statusBadge()` are currently duplicated between `OrdenesTab.tsx` (proveedores) and the new `OrdenesAdminTab.tsx`. Extract to:

**`src/app/proveedores/components/shared/po-status.tsx`**

Both tabs import from this shared file. `OrdenesTab.tsx` is updated to remove its local definitions and import from the shared location.

---

## Deployment Checklist

1. Deploy updated `firestore.indexes.json` — `firebase deploy --only firestore:indexes`
2. App Hosting auto-deploys on push to `main` (no manual step needed for the Next.js code)
3. No Firestore rules deploy needed — existing rule already covers the new query

---

## What Is Not Changing

- Proveedores → Órdenes tab: untouched. It remains the per-company operational view where POs are created and sent.
- POs already marked `received` in production: they remain valid. The new `paid` status is additive.
- Non-admin users: the new tab is invisible to them. Their Compras experience is unchanged.
