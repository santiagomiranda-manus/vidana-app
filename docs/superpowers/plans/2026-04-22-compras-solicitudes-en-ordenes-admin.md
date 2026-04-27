# Purchase Requests in Órdenes Admin Tab — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Solicitudes de compra" section above the existing "Órdenes de compra" section in the `/compras` Órdenes admin tab, showing all purchase requests across all companies with a detail sheet and "Marcar pagada" action.

**Architecture:** A new `SolicitudesSection` sub-component (same file as `OrdenesAdminTab`) opens a `collectionGroup('purchaseRequests')` real-time listener, renders a table of all requests, and wires up the existing `PurchaseRequestDetailSheet` for row-click detail view. The existing PO section is untouched except moved into a `<div>` below the new section.

**Tech Stack:** Next.js 15, React, TypeScript, Firebase Firestore (collectionGroup queries, `useCollection` hook, `updateDocumentNonBlocking`), shadcn/ui, lucide-react, date-fns.

---

## File Map

| File | Change |
|------|--------|
| `src/lib/types.ts` | Add `'pagado'` to `PurchaseRequestStatus`; add `paidAt?: string` to `PurchaseRequest` |
| `src/lib/procurement.ts` | Add `pagado` label and color to `getStatusLabel` / `getStatusColors` |
| `firestore.indexes.json` | Add field override for `purchaseRequests.createdAt` (4 variants) |
| `firestore.rules` | Add collectionGroup rules for `purchaseRequests` list + update |
| `src/app/compras/components/PurchaseRequestDetailSheet.tsx` | Add `companyName?`, `onMarkPaid?` props; make user identity props optional |
| `src/app/compras/components/OrdenesAdminTab.tsx` | Add `SolicitudesSection` sub-component; restructure to render it above Órdenes section |

---

### Task 1: Add `pagado` to the data model

**Files:**
- Modify: `src/lib/types.ts:297-305` (PurchaseRequestStatus union) and `:376` (PurchaseRequest.approvedAt line — add paidAt after it)
- Modify: `src/lib/procurement.ts:32-70` (getStatusLabel + getStatusColors)

- [ ] **Step 1: Add `'pagado'` to `PurchaseRequestStatus` in `src/lib/types.ts`**

Replace lines 297–305:
```ts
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
```

- [ ] **Step 2: Add `paidAt` to `PurchaseRequest` in `src/lib/types.ts`**

After line 376 (`approvedAt?: string;`), add:
```ts
  paidAt?: string;           // ISO-8601 — set when status → pagado
```

- [ ] **Step 3: Add `pagado` to `getStatusLabel` in `src/lib/procurement.ts`**

In the `labels` object inside `getStatusLabel` (currently ends with `cancelado: 'Cancelado'`), add:
```ts
    pagado: 'Pagado',
```

- [ ] **Step 4: Add `pagado` to `getStatusColors` in `src/lib/procurement.ts`**

After the `case 'cancelado':` block (around line 69), add before the closing `}`:
```ts
    case 'pagado':
      return { dot: 'bg-green-500', text: 'text-green-700', bg: 'bg-green-100', border: 'border-green-200' };
```

- [ ] **Step 5: Verify TypeScript compiles**

Run from repo root:
```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/types.ts src/lib/procurement.ts
git commit -m "feat: add pagado status to PurchaseRequest"
```

---

### Task 2: Firestore index + rules for purchaseRequests collectionGroup

**Files:**
- Modify: `firestore.indexes.json:128-165` (fieldOverrides array — add entry after the purchaseOrders one)
- Modify: `firestore.rules:133-135` (collectionGroup rules block — add after purchaseOrders rule)

- [ ] **Step 1: Add field override to `firestore.indexes.json`**

Inside `"fieldOverrides": [...]`, after the `purchaseOrders` block (which ends around line 156), add:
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
    },
```

- [ ] **Step 2: Add collectionGroup rules to `firestore.rules`**

After the `purchaseOrders` collectionGroup rule (lines 133–135):
```
    match /{path=**}/purchaseOrders/{orderId} {
      allow list: if request.auth != null && isOperationsOrAbove(request.auth.uid);
    }
```

Add directly below it:
```
    match /{path=**}/purchaseRequests/{prId} {
      allow list:   if request.auth != null && isAdminLevel();
      allow update: if request.auth != null && isAdminLevel();
    }
```

`isAdminLevel()` covers `admin, coo, finanzas, ceo, accionista` — exactly who can see the Órdenes admin tab.  
`allow update` is needed so "Marcar pagada" can write `status: 'pagado'` from the collectionGroup doc reference.

- [ ] **Step 3: Deploy indexes and rules**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
firebase deploy --only firestore:indexes,firestore:rules --project studio-2129569698-d805d
```

Expected output: `✔  firestore: released rules ...` and `✔  firestore: deployed indexes ...`

- [ ] **Step 4: Commit**

```bash
git add firestore.indexes.json firestore.rules
git commit -m "feat: purchaseRequests collectionGroup index + admin rules"
```

---

### Task 3: Enhance PurchaseRequestDetailSheet

**Files:**
- Modify: `src/app/compras/components/PurchaseRequestDetailSheet.tsx`

The sheet currently requires `currentUserUid`, `currentUserName`, `currentUserRole`. These are only used when posting comments (`onAddComment`). Since the admin view doesn't pass `onAddComment`, make them optional so `SolicitudesSection` can render the sheet without user identity.

Also add `companyName?: string` (shown below the title) and `onMarkPaid?: () => void` (renders a "Marcar como pagada" button when status is `aprobado`).

- [ ] **Step 1: Update the props interface**

Replace the existing `PurchaseRequestDetailSheetProps` interface (lines 35–43):
```ts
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
```

- [ ] **Step 2: Update the function signature to match**

Replace lines 45–53 (destructuring):
```ts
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
```

- [ ] **Step 3: Guard `handleAddComment` against empty identity**

The existing `handleAddComment` at line 62 checks `!onAddComment`. Add a guard for identity too:
```ts
  const handleAddComment = async () => {
    if (!commentText.trim() || !onAddComment || !pr.id || !currentUserUid) return;
    // ... rest unchanged
  };
```

- [ ] **Step 4: Show company name in the sheet header**

In `SheetHeader` (after the `<div className="flex items-center gap-2 flex-wrap">` badges block), add:
```tsx
          {companyName && (
            <p className="text-sm text-muted-foreground mt-1">{companyName}</p>
          )}
```

- [ ] **Step 5: Add `CheckCircle2` to lucide import and render "Marcar pagada" button**

At the top of the file, add `CheckCircle2` to the lucide import:
```ts
import { Loader2, Send, CheckCircle2 } from 'lucide-react';
```

In the `<div className="mt-6 space-y-6">` content area, add this block **before** the `{/* Items table */}` section:
```tsx
          {onMarkPaid && pr.status === 'aprobado' && (
            <Button className="w-full" onClick={onMarkPaid}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Marcar como pagada
            </Button>
          )}
```

- [ ] **Step 6: Verify TypeScript**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/app/compras/components/PurchaseRequestDetailSheet.tsx
git commit -m "feat: add companyName and onMarkPaid props to PurchaseRequestDetailSheet"
```

---

### Task 4: Add SolicitudesSection to OrdenesAdminTab

**Files:**
- Modify: `src/app/compras/components/OrdenesAdminTab.tsx` — full replacement

This task rewrites `OrdenesAdminTab.tsx` to add the `SolicitudesSection` sub-component above the existing Órdenes section. The Órdenes section logic is unchanged — it's just wrapped in a `<div>` and placed below.

- [ ] **Step 1: Replace the full contents of `OrdenesAdminTab.tsx`**

```tsx
'use client';

import { useMemo, useState } from 'react';
import { collectionGroup, doc, orderBy, query, limit } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertCircle, CheckCircle2, ClipboardList, Package } from 'lucide-react';
import { useFirebase, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { canonicalStatus, statusBadge } from '@/app/proveedores/components/shared/po-status';
import { getStatusColors, getStatusLabel } from '@/lib/procurement';
import type { Company, PurchaseOrder, PurchaseRequest } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { PurchaseRequestDetailSheet } from './PurchaseRequestDetailSheet';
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

function SkeletonRows({ cols = 7 }: { cols?: number }) {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={i}>
          {Array.from({ length: cols }).map((__, j) => (
            <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function POTableHeader() {
  return (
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
  );
}

function PRTableHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Cocina</TableHead>
        <TableHead>Título</TableHead>
        <TableHead>Proveedor</TableHead>
        <TableHead className="text-right">Total</TableHead>
        <TableHead>Estado</TableHead>
        <TableHead>Fecha</TableHead>
        <TableHead>Acciones</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function PRStatusBadge({ status }: { status: PurchaseRequest['status'] }) {
  const colors = getStatusColors(status);
  return (
    <Badge variant="outline" className={`${colors.text} ${colors.bg} ${colors.border}`}>
      <span className={`w-2 h-2 rounded-full ${colors.dot} mr-1.5`} />
      {getStatusLabel(status)}
    </Badge>
  );
}

interface SolicitudesSectionProps {
  companyNameById: Map<string, string>;
}

function SolicitudesSection({ companyNameById }: SolicitudesSectionProps) {
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [selectedPR, setSelectedPR] = useState<(PurchaseRequest & { id: string }) | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const prsQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collectionGroup(firestore, 'purchaseRequests'),
            orderBy('createdAt', 'desc'),
            limit(pageLimit),
          )
        : null,
    [firestore, pageLimit],
  );
  const { data: prs, isLoading, error } = useCollection<PurchaseRequest>(prsQuery);

  const validPRs = useMemo(
    () => (prs ?? []).filter((p): p is PurchaseRequest & { id: string } => !!p.id && !!p.companyId),
    [prs],
  );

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

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Solicitudes de compra</h2>
        <p className="text-sm text-muted-foreground">
          Todas las solicitudes generadas en todas las cocinas.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {error.code === 'failed-precondition'
              ? 'El índice de Firestore aún se está construyendo. Vuelve en unos minutos.'
              : `Error al cargar solicitudes: ${error.message}`}
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <PRTableHeader />
            <TableBody><SkeletonRows /></TableBody>
          </Table>
        </div>
      ) : validPRs.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Sin solicitudes aún"
          description="Las solicitudes generadas en Compras aparecerán aquí."
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <PRTableHeader />
              <TableBody>
                {validPRs.map((pr) => (
                  <TableRow
                    key={pr.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => { setSelectedPR(pr); setSheetOpen(true); }}
                  >
                    <TableCell className="font-medium">
                      {companyNameById.get(pr.companyId) ?? pr.companyId}
                    </TableCell>
                    <TableCell>{pr.title}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {pr.supplierName ?? '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold tabular-nums">
                      {formatCurrency(pr.totalAmount)}
                    </TableCell>
                    <TableCell><PRStatusBadge status={pr.status} /></TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {formatDate(pr.createdAt)}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {pr.status === 'aprobado' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => handleMarkPaid(pr)}
                          disabled={pendingId === pr.id}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          Marcar pagada
                        </Button>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {prs && prs.length >= pageLimit && (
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

      <PurchaseRequestDetailSheet
        pr={selectedPR}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        companyName={selectedPR ? (companyNameById.get(selectedPR.companyId) ?? selectedPR.companyId) : undefined}
        onMarkPaid={selectedPR?.status === 'aprobado' ? () => handleMarkPaid(selectedPR!) : undefined}
      />
    </div>
  );
}

interface Props {
  companies: Company[];
}

export function OrdenesAdminTab({ companies }: Props) {
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const companyNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) {
      if (c.id) m.set(c.id, c.name);
    }
    return m;
  }, [companies]);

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
  const { data: pos, isLoading, error } = useCollection<PurchaseOrder>(posQuery);

  const validPOs = useMemo(
    () => (pos ?? []).filter((p): p is PurchaseOrder & { id: string } => !!p.id && !!p.companyId),
    [pos],
  );

  const handleMarkPaid = (po: PurchaseOrder & { id: string }) => {
    if (!firestore || pendingId) return;
    setPendingId(po.id);
    const ref = doc(firestore, `companies/${po.companyId}/purchaseOrders/${po.id}`);
    updateDocumentNonBlocking(ref, {
      status: 'paid',
      paidAt: new Date().toISOString(),
    })
      .then(() => toast({ title: 'Orden marcada como pagada', description: po.supplierName }))
      .catch(() => toast({ title: 'Error al marcar como pagada', description: po.supplierName, variant: 'destructive' }))
      .finally(() => setPendingId(null));
  };

  return (
    <div className="space-y-8">
      <SolicitudesSection companyNameById={companyNameById} />

      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">Órdenes de compra</h2>
          <p className="text-sm text-muted-foreground">
            Todas las órdenes generadas en todas las cocinas.
          </p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {error.code === 'failed-precondition'
                ? 'El índice de Firestore aún se está construyendo. Vuelve en unos minutos.'
                : `Error al cargar órdenes: ${error.message}`}
            </AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <POTableHeader />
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
                <POTableHeader />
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
                              disabled={pendingId === po.id}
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
    </div>
  );
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -30
```
Expected: no errors.

- [ ] **Step 3: Commit and push**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/compras/components/OrdenesAdminTab.tsx
git commit -m "feat: add SolicitudesSection to OrdenesAdminTab"
git push origin main
```

Expected: push succeeds, App Hosting auto-deploys.
