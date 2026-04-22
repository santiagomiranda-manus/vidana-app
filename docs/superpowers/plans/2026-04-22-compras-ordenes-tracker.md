# Compras — Unified PO Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-only "Órdenes" tab to `/compras` that shows all purchase orders across every company in a single table, with a "Marcar como pagada" action for received orders.

**Architecture:** A `collectionGroup('purchaseOrders')` query streams all POs ordered by `createdAt DESC`. Shared status badge utilities are extracted to avoid duplication. A new `OrdenesAdminTab` component renders the table and handles the paid transition.

**Tech Stack:** Next.js 15, React, TypeScript, Firestore (`collectionGroup`), shadcn/ui, Tailwind CSS, lucide-react.

---

## File Map

| Action | Path | Purpose |
|--------|------|---------|
| Modify | `src/lib/types.ts` | Add `paid` to `PurchaseOrderStatus`; add `paidAt?` to `PurchaseOrder` |
| Modify | `firestore.indexes.json` | Add `purchaseOrders.createdAt` COLLECTION_GROUP DESC field override |
| Create | `src/app/proveedores/components/shared/po-status.tsx` | Shared `canonicalStatus`, `statusLabel`, `statusBadge` utilities + `paid` case |
| Modify | `src/app/proveedores/components/tabs/OrdenesTab.tsx` | Remove local status helpers; import from `po-status.tsx` |
| Create | `src/app/compras/components/OrdenesAdminTab.tsx` | Cross-company PO table with "Marcar como pagada" |
| Modify | `src/app/compras/page.tsx` | Add `'ordenes'` tab (admin-only) wired to `OrdenesAdminTab` |

---

## Task 1: Add `paid` to the type system

**Files:**
- Modify: `src/lib/types.ts`

- [ ] **Step 1: Update `PurchaseOrderStatus`**

In `src/lib/types.ts`, find `PurchaseOrderStatus` (currently around line 184) and add `'paid'`:

```ts
export type PurchaseOrderStatus =
  | 'borrador'    // legacy Spanish values (kept for backward-compat)
  | 'enviado'
  | 'recibido'
  | 'draft'       // new English lifecycle values
  | 'sent'
  | 'confirmed'
  | 'received'
  | 'paid'        // payment confirmed — final state
  | 'cancelled';
```

- [ ] **Step 2: Add `paidAt` to `PurchaseOrder`**

In the same file, find `PurchaseOrder` interface and add the field after `confirmToken`:

```ts
export interface PurchaseOrder {
  id?: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseOrderItem[];
  status: PurchaseOrderStatus;
  totalCost: number;
  createdAt: string;
  receivedAt?: string;
  createdBy: string;
  companyId: string;
  sentAt?: string;
  sentTo?: string;
  confirmedAt?: string;
  confirmToken?: string;
  paidAt?: string;  // ISO-8601 — set when status transitions to 'paid'
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```

Expected: no new errors (there may be pre-existing function errors in `functions/` — those are excluded from tsconfig and are fine to ignore).

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/types.ts
git commit -m "feat(types): add 'paid' PurchaseOrderStatus and paidAt field"
```

---

## Task 2: Add Firestore index for the collectionGroup query

**Files:**
- Modify: `firestore.indexes.json`

The query `collectionGroup('purchaseOrders').orderBy('createdAt', 'desc')` needs a `createdAt DESCENDING COLLECTION_GROUP` index. Firestore auto-creates `createdAt ASCENDING COLLECTION` and `createdAt ASCENDING COLLECTION_GROUP` by default, but NOT the descending COLLECTION_GROUP variant. We declare it via `fieldOverrides`.

- [ ] **Step 1: Add the field override**

In `firestore.indexes.json`, add this entry to the `"fieldOverrides"` array (after the existing `laborCosts` entry):

```json
{
  "collectionGroup": "purchaseOrders",
  "fieldPath": "createdAt",
  "indexes": [
    { "order": "ASCENDING",  "queryScope": "COLLECTION" },
    { "order": "DESCENDING", "queryScope": "COLLECTION" },
    { "order": "ASCENDING",  "queryScope": "COLLECTION_GROUP" },
    { "order": "DESCENDING", "queryScope": "COLLECTION_GROUP" }
  ]
}
```

- [ ] **Step 2: Validate JSON**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && node -e "JSON.parse(require('fs').readFileSync('firestore.indexes.json','utf8')); console.log('valid')"
```

Expected: `valid`

- [ ] **Step 3: Deploy the index**

```bash
firebase deploy --only firestore:indexes --project studio-2129569698-d805d
```

Expected: `✔ firestore: deployed indexes in firestore.indexes.json successfully`

Note: Index building takes 1–5 minutes in the Firebase Console. The query will return empty until the index is ready. This is fine — the UI can be wired before the index finishes building.

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add firestore.indexes.json
git commit -m "feat(firestore): add purchaseOrders createdAt COLLECTION_GROUP DESC index"
```

---

## Task 3: Extract shared PO status utilities

**Files:**
- Create: `src/app/proveedores/components/shared/po-status.tsx`
- Modify: `src/app/proveedores/components/tabs/OrdenesTab.tsx`

Currently `OrdenesTab.tsx` defines `canonicalStatus`, `statusLabel`, and `statusBadge` locally. Extract them so `OrdenesAdminTab` can reuse them without copy-paste.

- [ ] **Step 1: Create `po-status.tsx`**

Create `src/app/proveedores/components/shared/po-status.tsx`:

```tsx
import { Badge } from '@/components/ui/badge';
import type { PurchaseOrder } from '@/lib/types';

export type CanonicalStatus = 'draft' | 'sent' | 'confirmed' | 'received' | 'paid' | 'cancelled';

export function canonicalStatus(status: PurchaseOrder['status']): CanonicalStatus {
  switch (status) {
    case 'borrador': return 'draft';
    case 'enviado':  return 'sent';
    case 'recibido': return 'received';
    case 'draft':
    case 'sent':
    case 'confirmed':
    case 'received':
    case 'paid':
    case 'cancelled':
      return status;
    default:
      return 'draft';
  }
}

export function statusLabel(s: CanonicalStatus): string {
  switch (s) {
    case 'draft':     return 'Borrador';
    case 'sent':      return 'Enviada';
    case 'confirmed': return 'Confirmada';
    case 'received':  return 'Recibida';
    case 'paid':      return 'Pagada';
    case 'cancelled': return 'Cancelada';
  }
}

export function statusBadge(s: CanonicalStatus): JSX.Element {
  switch (s) {
    case 'draft':
      return <Badge variant="secondary">{statusLabel(s)}</Badge>;
    case 'sent':
      return <Badge variant="default">{statusLabel(s)}</Badge>;
    case 'confirmed':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
          {statusLabel(s)}
        </Badge>
      );
    case 'received':
      return (
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          {statusLabel(s)}
        </Badge>
      );
    case 'paid':
      return (
        <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100 dark:bg-green-950 dark:text-green-300 dark:border-green-800">
          ✓ Pagada
        </Badge>
      );
    case 'cancelled':
      return <Badge variant="outline" className="text-muted-foreground">{statusLabel(s)}</Badge>;
  }
}
```

- [ ] **Step 2: Update `OrdenesTab.tsx` to import from the shared file**

In `src/app/proveedores/components/tabs/OrdenesTab.tsx`:

Remove the local `CanonicalStatus` type and the three local functions (`canonicalStatus`, `statusLabel`, `statusBadge`) — they span roughly lines 72–129.

Add this import after the existing imports:

```ts
import { canonicalStatus, statusLabel, statusBadge, type CanonicalStatus } from '@/app/proveedores/components/shared/po-status';
```

No other logic in `OrdenesTab.tsx` changes — all callers already use the same function names.

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```

Expected: no new errors.

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/proveedores/components/shared/po-status.tsx
git add src/app/proveedores/components/tabs/OrdenesTab.tsx
git commit -m "refactor(proveedores): extract PO status helpers to shared po-status.tsx, add paid case"
```

---

## Task 4: Create `OrdenesAdminTab`

**Files:**
- Create: `src/app/compras/components/OrdenesAdminTab.tsx`

This component opens a single collectionGroup listener, renders the cross-company table, and handles the "Marcar como pagada" action.

- [ ] **Step 1: Create the component**

Create `src/app/compras/components/OrdenesAdminTab.tsx`:

```tsx
'use client';

import { useMemo, useState } from 'react';
import { collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { CheckCircle2, Package } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { canonicalStatus, statusBadge } from '@/app/proveedores/components/shared/po-status';
import type { Company, PurchaseOrder } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const PAGE_SIZE = 25;

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(n);
}

function formatDate(iso: string): string {
  try {
    return format(new Date(iso), 'd MMM yyyy', { locale: es });
  } catch {
    return iso;
  }
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={i}>
          {Array.from({ length: 7 }).map((__, j) => (
            <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

interface Props {
  companies: Company[];
}

export function OrdenesAdminTab({ companies }: Props) {
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);

  // Build a companyId → name lookup from the already-loaded companies list.
  const companyNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) {
      if (c.id) m.set(c.id, c.name);
    }
    return m;
  }, [companies]);

  // Single collectionGroup query across all companies, newest first.
  const posQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collectionGroup(firestore, 'purchaseOrders'),
            orderBy('createdAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, pageLimit],
  );
  const { data: pos, isLoading } = useCollection<PurchaseOrder>(posQuery);

  const validPOs = useMemo(
    () => (pos ?? []).filter((p): p is PurchaseOrder & { id: string } => !!p.id && !!p.companyId),
    [pos],
  );

  const handleMarkPaid = (po: PurchaseOrder & { id: string }) => {
    if (!firestore) return;
    // Write to the per-company subcollection path — that's where the doc lives.
    const ref = doc(firestore, `companies/${po.companyId}/purchaseOrders/${po.id}`);
    updateDocumentNonBlocking(ref, {
      status: 'paid',
      paidAt: new Date().toISOString(),
    });
    toast({ title: 'Orden marcada como pagada', description: po.supplierName });
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Órdenes de compra</h2>
        <p className="text-sm text-muted-foreground">
          Todas las órdenes generadas en todas las cocinas.
        </p>
      </div>

      {isLoading ? (
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cocina</TableHead>
                <TableHead>Proveedor</TableHead>
                <TableHead className="text-right">Ítems</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead>Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody><SkeletonRows /></TableBody>
          </Table>
        </div>
      ) : validPOs.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Sin órdenes aún"
          description="Las órdenes generadas en Proveedores aparecerán aquí."
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cocina</TableHead>
                  <TableHead>Proveedor</TableHead>
                  <TableHead className="text-right">Ítems</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {validPOs.map((po) => {
                  const s = canonicalStatus(po.status);
                  return (
                    <TableRow key={po.id}>
                      <TableCell className="font-medium">
                        {companyNameById.get(po.companyId) ?? po.companyId}
                      </TableCell>
                      <TableCell>{po.supplierName}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {po.items.length}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(po.totalCost)}
                      </TableCell>
                      <TableCell>{statusBadge(s)}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {formatDate(po.createdAt)}
                      </TableCell>
                      <TableCell>
                        {s === 'received' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => handleMarkPaid(po)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                            Marcar pagada
                          </Button>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {pos && pos.length >= pageLimit && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPageLimit((prev) => prev + PAGE_SIZE)}
              >
                Cargar más
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```

Expected: no new errors.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/OrdenesAdminTab.tsx
git commit -m "feat(compras): add OrdenesAdminTab — cross-company PO tracker"
```

---

## Task 5: Wire the tab into `/compras`

**Files:**
- Modify: `src/app/compras/page.tsx`

- [ ] **Step 1: Add the import**

At the top of `src/app/compras/page.tsx`, add after the existing component imports:

```ts
import { OrdenesAdminTab } from './components/OrdenesAdminTab';
```

Also add `Package` to the existing lucide-react import line:

```ts
import { Loader2, Plus, FileCheck, ClipboardList, PenLine, Building, ChevronDown, Trash2, Package } from 'lucide-react';
```

- [ ] **Step 2: Extend the `activeTab` union type**

Find this line near the top of `ComprasPage`:

```ts
const [activeTab, setActiveTab] = useState<'list' | 'new' | 'approvals'>('list');
```

Change it to:

```ts
const [activeTab, setActiveTab] = useState<'list' | 'new' | 'approvals' | 'ordenes'>('list');
```

- [ ] **Step 3: Add the tab trigger**

Find the `<TabsList>` block. After the existing `<TabsTrigger value="approvals">` (which is conditionally rendered), add:

```tsx
{isAdmin && (
  <TabsTrigger value="ordenes">
    <Package className="h-4 w-4 mr-1.5" />
    <span className="hidden sm:inline">Órdenes</span>
    <span className="sm:hidden">Órdenes</span>
  </TabsTrigger>
)}
```

- [ ] **Step 4: Add the tab content**

After the closing `</TabsContent>` of the `approvals` tab (the last existing tab), add:

```tsx
{isAdmin && (
  <TabsContent value="ordenes">
    <OrdenesAdminTab companies={allCompanies ?? []} />
  </TabsContent>
)}
```

- [ ] **Step 5: Verify TypeScript compiles**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```

Expected: no new errors.

- [ ] **Step 6: Build**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npm run build 2>&1 | tail -20
```

Expected: `✓ Compiled successfully` with no errors. Warnings about `any` types in functions/ are pre-existing and acceptable.

- [ ] **Step 7: Commit and push**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/page.tsx
git commit -m "feat(compras): add admin-only Órdenes tab wired to OrdenesAdminTab"
git push
```

---

## Bug Audit Notes

Things verified during plan writing to prevent runtime bugs:

| Risk | Status |
|------|--------|
| `collectionGroup` import — must use named import from `firebase/firestore`, not `collection` | ✓ `collectionGroup` imported explicitly in `OrdenesAdminTab` |
| Write path for "mark paid" — must write to `companies/{companyId}/purchaseOrders/{id}`, not via the collectionGroup ref | ✓ `doc(firestore, \`companies/${po.companyId}/purchaseOrders/${po.id}\`)` |
| Old POs without `companyId` field — silently excluded by the `.filter(p => !!p.companyId)` guard | ✓ Handled in `validPOs` filter |
| `paid` status must be handled in `canonicalStatus` default branch — previously returned `'draft'` | ✓ Added explicit `case 'paid': return 'paid'` in shared util |
| `OrdenesTab.tsx` after removing local helpers — all callers use the same function names, no rename needed | ✓ Confirmed by reading the file |
| Firestore rules — collectionGroup already has `allow list: if isOperationsOrAbove` | ✓ No rules change needed |
| `allCompanies` can be `undefined` while loading — passed as `allCompanies ?? []` | ✓ Prop typed as `Company[]` and caller passes the fallback |
| `tabular-nums` class — valid Tailwind utility for monospace number alignment | ✓ Already used in adjacent files |
