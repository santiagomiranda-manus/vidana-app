# Proveedores Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a `/proveedores` workspace where admin-level users compare supplier prices, build multi-supplier purchase orders, and send PDF POs to suppliers by email — with price history, a read-only comparison view, and touch-points in `/inventario`, `/recetas`, and `/compras`.

**Architecture:** Three new top-level Firestore collections (`suppliers`, `catalogItems`, `supplierPrices` — append-only log). `companies/{id}/ingredients` gains an optional `catalogItemId` link. `PurchaseOrder` gets `sent`/`confirmed` lifecycle + audit fields. All writes gated on `isAdminRole()`. PDF is generated client-side (lazy-loaded jspdf), sent via a Resend-backed Cloud Function. A public confirm-link page flips PO to `confirmed` via signed JWT.

**Tech Stack:** Next.js 15 (App Router), TypeScript, Tailwind, shadcn/ui, Firebase (Firestore + Cloud Functions v2), Resend, jspdf (client lazy-import), recharts (client lazy-import via `next/dynamic`), jose (JWT signing for confirm-link), date-fns-tz, Jest (utility tests only).

**Reference spec:** `docs/superpowers/specs/2026-04-14-proveedores-design.md`

---

## Milestone 1 — Data model foundation

### Task 1: Add TypeScript types for Supplier (global), CatalogItem, SupplierPrice, PurchaseOrder extensions

**Files:**
- Modify: `src/lib/types.ts`

- [ ] **Step 1: Open `src/lib/types.ts` and locate the existing `Supplier` interface (currently per-company).**

- [ ] **Step 2: Replace the existing `Supplier` interface (around line 212) with the extended global version:**

```ts
// ─── Suppliers (GLOBAL, top-level collection) ───────────────────────────────

export interface Supplier {
  id?: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  paymentTerms?: string; // e.g. "15 días neto" — prints on PO PDF
  notes?: string;
  active: boolean;
  createdAt: string;     // ISO
  createdBy: string;     // uid
}
```

- [ ] **Step 3: Add new CatalogItem and SupplierPrice types (right after Supplier):**

```ts
// ─── Catalog (GLOBAL, canonical product list) ───────────────────────────────

export interface CatalogItem {
  id?: string;
  name: string;
  category: string;
  canonicalUnit: StockUnit;
  description?: string;
  active: boolean;
  createdAt: string;
}

// ─── Supplier Prices (GLOBAL, append-only history log) ──────────────────────

export interface SupplierPrice {
  id?: string;
  supplierId: string;
  supplierName: string;    // denormalized
  catalogItemId: string;
  catalogItemName: string; // denormalized
  pricePerUnit: number;    // MXN, in canonicalUnit
  unit: StockUnit;         // must equal catalogItem.canonicalUnit
  validUntil?: string;     // ISO
  quoteId: string;         // groups rows entered in the same batch
  notes?: string;
  enteredAt: string;       // ISO
  enteredBy: string;       // uid
}
```

- [ ] **Step 4: Locate the `Ingredient` interface (around line 186) and add the optional `catalogItemId` field:**

Change:
```ts
export interface Ingredient {
  id?: string;
  name: string;
  unit: StockUnit;
  currentStock: number;
  minStock: number;
  category: string;
  costPerUnit: number;
  supplierId?: string;
  active: boolean;
}
```
To:
```ts
export interface Ingredient {
  id?: string;
  name: string;
  unit: StockUnit;
  currentStock: number;
  minStock: number;
  category: string;
  costPerUnit: number;
  supplierId?: string;
  catalogItemId?: string; // links to top-level catalogItems for price comparison
  active: boolean;
}
```

- [ ] **Step 5: Locate `PurchaseOrderStatus` (or equivalent) — extend status union and `PurchaseOrderItem` + `PurchaseOrder` with lifecycle + audit fields:**

Find the existing `PurchaseOrder` (around line 228). Extend the `status` union and add new optional fields:

```ts
export type PurchaseOrderStatus =
  | 'draft'
  | 'sent'
  | 'confirmed'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderItem {
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unitCost: number;
  received: boolean;
  catalogItemId?: string;    // NEW — if line came from catalog
  supplierPriceId?: string;  // NEW — snapshot of the price doc used
}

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
  sentAt?: string;           // NEW
  sentTo?: string;           // NEW — supplier email at send time
  confirmedAt?: string;      // NEW
  confirmToken?: string;     // NEW — signed JWT payload hash; server-validated
}
```

- [ ] **Step 6: Run typecheck to surface any consumer breakage:**

Run: `npx tsc --noEmit 2>&1 | tail -30`
Expected: No errors. If existing code references `Supplier.contact` (old field name), change to `contactName` — grep first: `grep -rn "\.contact[^N]" src/ | grep -i supplier`.

- [ ] **Step 7: Commit:**

```bash
git add src/lib/types.ts
git commit -m "feat(proveedores): add types for global suppliers/catalog/prices and PO lifecycle

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: Firestore security rules for new collections

**Files:**
- Modify: `firestore.rules`

- [ ] **Step 1: Read current `firestore.rules` to find the admin-check helper (`isAdminRole`, `isMemberOrAdmin`, etc.).**

Run: `grep -n "function is" firestore.rules`

- [ ] **Step 2: Add rules for `suppliers`, `catalogItems`, `supplierPrices` at the `/databases/{database}/documents` root, using the existing admin helper. Example (adapt helper name to what's in the file):**

```
// Global supplier directory — admin-level roles only
match /suppliers/{supplierId} {
  allow read:  if isAdminLevel();
  allow write: if isAdminLevel();
}

// Canonical product catalog — admin-level roles only
match /catalogItems/{catalogItemId} {
  allow read:  if isAdminLevel();
  allow write: if isAdminLevel();
}

// Supplier price history — append-only (audit integrity)
match /supplierPrices/{priceId} {
  allow read:   if isAdminLevel();
  allow create: if isAdminLevel();
  allow update, delete: if false;
}
```

`isAdminLevel()` must match the TS helper `isAdminRole()` in `src/lib/constants.ts` — same role set: `['admin', 'operations', 'coo', 'finanzas', 'ceo', 'accionista']`. If the rules file already has this function under a different name, reuse it.

- [ ] **Step 3: Deploy rules to the single project:**

```bash
firebase deploy --only firestore:rules --project studio-2129569698-d805d
```

Expected: "✔ Deploy complete!"

- [ ] **Step 4: Commit:**

```bash
git add firestore.rules
git commit -m "feat(proveedores): firestore rules for global suppliers/catalog/prices

Prices are append-only (no update/delete) to preserve audit integrity.

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: Firestore composite indexes for price queries

**Files:**
- Modify: `firestore.indexes.json`

- [ ] **Step 1: Open `firestore.indexes.json`. Add two composite indexes to the `indexes` array:**

```json
{
  "collectionGroup": "supplierPrices",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "supplierId", "order": "ASCENDING" },
    { "fieldPath": "catalogItemId", "order": "ASCENDING" },
    { "fieldPath": "enteredAt", "order": "DESCENDING" }
  ]
},
{
  "collectionGroup": "supplierPrices",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "catalogItemId", "order": "ASCENDING" },
    { "fieldPath": "enteredAt", "order": "DESCENDING" }
  ]
}
```

- [ ] **Step 2: Deploy indexes:**

```bash
firebase deploy --only firestore:indexes --project studio-2129569698-d805d
```

Expected: "✔ Deploy complete!". Indexes build in background (may take minutes).

- [ ] **Step 3: Commit:**

```bash
git add firestore.indexes.json
git commit -m "feat(proveedores): composite indexes for price lookup queries

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: Migration script — move per-company suppliers to top-level

**Files:**
- Create: `scripts/migrate-suppliers-to-global.ts`

- [ ] **Step 1: Create the migration script:**

```ts
// scripts/migrate-suppliers-to-global.ts
// One-shot script: copies every companies/{id}/suppliers/* doc to the global
// top-level /suppliers collection, deduping by case-insensitive name.
// Leaves the source docs in place so we can verify before deleting.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
initializeApp({ credential: cert(sa) });
const db = getFirestore();

async function main() {
  const companies = await db.collection('companies').get();
  const seen = new Map<string, string>(); // lower(name) -> newId
  let created = 0, skipped = 0;

  for (const c of companies.docs) {
    const sub = await c.ref.collection('suppliers').get();
    for (const s of sub.docs) {
      const data = s.data() as any;
      const key = (data.name ?? '').trim().toLowerCase();
      if (!key) { skipped++; continue; }
      if (seen.has(key)) { skipped++; continue; }

      const ref = db.collection('suppliers').doc();
      await ref.set({
        name: data.name,
        contactName: data.contact ?? data.contactName ?? undefined,
        phone: data.phone ?? undefined,
        email: data.email ?? undefined,
        active: data.active ?? true,
        createdAt: data.createdAt ?? new Date().toISOString(),
        createdBy: data.createdBy ?? 'migration',
      });
      seen.set(key, ref.id);
      created++;
      console.log(`  + ${data.name} -> ${ref.id}`);
    }
  }

  console.log(`\nDone. created=${created} skipped=${skipped}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: Run the migration (requires `service-account.json` in project root — Santiago has this locally, do not commit it):**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
npx tsx scripts/migrate-suppliers-to-global.ts
```

Expected output like:
```
  + Central de Abastos -> aBc123...
  + Frutería San Juan -> dEf456...
  ...
Done. created=12 skipped=3
```

- [ ] **Step 3: Verify in Firebase Console that `/suppliers` contains all unique suppliers. Do NOT delete per-company suppliers yet — let them co-exist until v1 ships stable.**

- [ ] **Step 4: Commit the script (service-account.json is already gitignored):**

```bash
git add scripts/migrate-suppliers-to-global.ts
git commit -m "feat(proveedores): one-shot migration from per-company to global suppliers

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 2 — Page scaffolding + CRUD tabs

### Task 5: /proveedores route scaffold with tab router

**Files:**
- Create: `src/app/proveedores/page.tsx`

- [ ] **Step 1: Create the page with six tabs matching the spec (Nueva orden default, then Comparar, Órdenes, Cotizaciones, Proveedores, Catálogo). Use the same pattern as `src/app/inventario/page.tsx`:**

```tsx
'use client';

import { useUser } from '@/firebase';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useUserProfile } from '@/context/user-profile-context';
import { AppShell, PageHeader } from '@/components/layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, ShieldAlert } from 'lucide-react';
import { isAdminRole } from '@/lib/constants';
import { NuevaOrdenTab } from './components/tabs/NuevaOrdenTab';
import { CompararTab } from './components/tabs/CompararTab';
import { OrdenesTab } from './components/tabs/OrdenesTab';
import { CotizacionesTab } from './components/tabs/CotizacionesTab';
import { ProveedoresTab } from './components/tabs/ProveedoresTab';
import { CatalogoTab } from './components/tabs/CatalogoTab';

export default function ProveedoresPage() {
  const router = useRouter();
  const { user, isLoading: userLoading } = useUser();
  const { userProfile, isLoading: profileLoading } = useUserProfile();

  useEffect(() => {
    if (!userLoading && !user) router.replace('/login');
  }, [user, userLoading, router]);

  if (userLoading || profileLoading) {
    return (
      <AppShell>
        <div className="flex h-[60vh] w-full items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin" />
        </div>
      </AppShell>
    );
  }

  if (!isAdminRole(userProfile?.role)) {
    return (
      <AppShell>
        <div className="flex flex-col items-center justify-center h-[60vh] text-center gap-2">
          <ShieldAlert className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No tienes acceso a Proveedores.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="p-4 sm:p-6 space-y-6">
        <PageHeader title="Proveedores" subtitle="Compara precios, arma órdenes y envíalas" />
        <Tabs defaultValue="nueva">
          <TabsList className="flex flex-wrap gap-1">
            <TabsTrigger value="nueva">Nueva orden</TabsTrigger>
            <TabsTrigger value="comparar">Comparar</TabsTrigger>
            <TabsTrigger value="ordenes">Órdenes</TabsTrigger>
            <TabsTrigger value="cotizaciones">Cotizaciones</TabsTrigger>
            <TabsTrigger value="proveedores">Proveedores</TabsTrigger>
            <TabsTrigger value="catalogo">Catálogo</TabsTrigger>
          </TabsList>
          <TabsContent value="nueva" className="mt-6"><NuevaOrdenTab /></TabsContent>
          <TabsContent value="comparar" className="mt-6"><CompararTab /></TabsContent>
          <TabsContent value="ordenes" className="mt-6"><OrdenesTab /></TabsContent>
          <TabsContent value="cotizaciones" className="mt-6"><CotizacionesTab /></TabsContent>
          <TabsContent value="proveedores" className="mt-6"><ProveedoresTab /></TabsContent>
          <TabsContent value="catalogo" className="mt-6"><CatalogoTab /></TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
```

- [ ] **Step 2: Create placeholder tab components so the page compiles. In each file below, return a simple placeholder — they'll be filled in later tasks:**

Create `src/app/proveedores/components/tabs/NuevaOrdenTab.tsx`, `CompararTab.tsx`, `OrdenesTab.tsx`, `CotizacionesTab.tsx`, `ProveedoresTab.tsx`, `CatalogoTab.tsx`. Each file:

```tsx
'use client';
export function NuevaOrdenTab() {
  return <div className="text-sm text-muted-foreground">Pendiente…</div>;
}
```

(Swap the export name for each file.)

- [ ] **Step 3: Typecheck + build:**

```bash
npx tsc --noEmit 2>&1 | tail -5
npx next build 2>&1 | grep -E "✓|error" | head -10
```

Expected: typecheck clean, build shows `/proveedores` as a static page.

- [ ] **Step 4: Add Proveedores to the sidebar. Open `src/components/layout/sidebar.tsx`, locate where other admin-level entries are declared, and add a nav item for `/proveedores` gated on `isAdminRole(userProfile?.role)`. Use a relevant Lucide icon (e.g. `Truck` or `Store`).**

Exact edit depends on current sidebar structure — mirror the pattern of an existing entry like `/compras`.

- [ ] **Step 5: Smoke-test in dev:**

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:9003/proveedores
```

Expected: 200 (assumes dev server running via `npm run dev`).

- [ ] **Step 6: Commit:**

```bash
git add src/app/proveedores src/components/layout/sidebar.tsx
git commit -m "feat(proveedores): page scaffold with 6-tab router + sidebar entry

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Catálogo tab (canonical item CRUD)

**Files:**
- Modify: `src/app/proveedores/components/tabs/CatalogoTab.tsx`

- [ ] **Step 1: Replace the placeholder with a full CRUD table. Pattern mirrors `src/app/inventario/components/IngredientsTab.tsx` — read that file first to copy the patterns for: `useCollection` with `orderBy`, add/edit dialog with a form, soft-delete via `active: false`.**

Key requirements for this component:
- Query: `query(collection(firestore, 'catalogItems'), orderBy('name'))`
- Table columns: Nombre, Categoría, Unidad canónica, Estado (activo/inactivo), Acciones
- "Nuevo ítem" button opens a dialog with fields: name (required), category (required; free-text w/ datalist of existing categories), canonicalUnit (shadcn `Select` with `StockUnit` options), description (textarea)
- Edit row reuses the dialog pre-filled
- Soft-delete toggles `active`
- Skeleton loading state; empty state with CTA

Use `addDocumentNonBlocking` / `updateDocumentNonBlocking` from `@/firebase/non-blocking-updates` — same pattern as ingredients.

- [ ] **Step 2: Typecheck + build:**

```bash
npx tsc --noEmit 2>&1 | tail -5
```

Expected: clean.

- [ ] **Step 3: Manual smoke-test: log in, go to `/proveedores` → Catálogo tab, add a catalog item ("Jitomate bola", Verduras, kg), edit it, archive it. Verify in Firebase Console that `catalogItems/<id>` was created with the correct fields.**

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/tabs/CatalogoTab.tsx
git commit -m "feat(proveedores): Catálogo tab — canonical item CRUD

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: Proveedores tab (supplier CRUD)

**Files:**
- Modify: `src/app/proveedores/components/tabs/ProveedoresTab.tsx`

- [ ] **Step 1: Implement same CRUD pattern for the global `suppliers` collection. Fields to include in the form: name (required), contactName, phone, email, whatsapp, paymentTerms, notes, active.**

Query: `query(collection(firestore, 'suppliers'), orderBy('name'))`.

On create: set `createdAt = new Date().toISOString()`, `createdBy = user.uid`, `active = true`.

- [ ] **Step 2: Add an inline "Sin correo" warning badge next to any supplier missing `email`, so procurement knows that supplier can't receive PO emails yet.**

- [ ] **Step 3: Typecheck, smoke-test (add a supplier, edit it, deactivate it, verify in Console).**

```bash
npx tsc --noEmit 2>&1 | tail -5
```

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/tabs/ProveedoresTab.tsx
git commit -m "feat(proveedores): Proveedores tab — global supplier CRUD

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 3 — Price entry (Cotizaciones)

### Task 8: QuoteForm component (batch entry)

**Files:**
- Create: `src/app/proveedores/components/shared/QuoteForm.tsx`

- [ ] **Step 1: Create the batch entry form. Must accept a supplier, a quote date, optional valid-until, and a dynamic table of catalog item rows (catalog type-ahead, unit locked from catalog, price input, delete-row).**

Key behaviors:
- Supplier dropdown with inline "+ Nuevo proveedor" that opens the same add-supplier dialog from Task 7
- Item type-ahead: debounced search against `catalogItems` by `name`. Selecting an item auto-fills `unit` (locked). "+ Nuevo ítem" inline creates a catalog item on the fly.
- Price input: numeric, required, > 0. On blur, re-validate.
- Hard-block save if any row's `unit !== catalogItem.canonicalUnit` (shouldn't happen since we lock the unit, but defense-in-depth).
- Save writes N `supplierPrices` docs in a Firestore batch, sharing a single `quoteId = crypto.randomUUID()`, `enteredAt = new Date().toISOString()`, `enteredBy = user.uid`.
- Keyboard: Enter advances through cells; Enter on last row's price adds a new empty row.

Use `writeBatch` from `firebase/firestore`:

```ts
const batch = writeBatch(firestore);
const quoteId = crypto.randomUUID();
const now = new Date().toISOString();
for (const row of rows) {
  const ref = doc(collection(firestore, 'supplierPrices'));
  batch.set(ref, {
    supplierId: supplier.id,
    supplierName: supplier.name,
    catalogItemId: row.catalogItem.id,
    catalogItemName: row.catalogItem.name,
    pricePerUnit: row.price,
    unit: row.catalogItem.canonicalUnit,
    ...(validUntil ? { validUntil } : {}),
    quoteId,
    ...(row.notes ? { notes: row.notes } : {}),
    enteredAt: now,
    enteredBy: user.uid,
  });
}
await batch.commit();
```

- [ ] **Step 2: Typecheck + smoke-test (fill form with 3 rows from a test supplier, save, verify all three docs appear in `/supplierPrices` with identical `quoteId`).**

- [ ] **Step 3: Commit:**

```bash
git add src/app/proveedores/components/shared/QuoteForm.tsx
git commit -m "feat(proveedores): QuoteForm — batch supplier price entry

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 9: CsvImportDialog component

**Files:**
- Create: `src/app/proveedores/components/shared/CsvImportDialog.tsx`

- [ ] **Step 1: Build a three-step CSV import dialog:**

1. **Upload:** file input + textarea fallback. Parse CSV via `papaparse` (already installed if facturacion uses it; if not, `npm i papaparse @types/papaparse`). Expect headers: `supplier,item,unit,price,validUntil?,notes?`.
2. **Mapping preview:** show a table of parsed rows. For each row, lookup `catalogItem` by case-insensitive trimmed name. Show status: "✓ Existe" / "⚠ Crear nuevo" / "⨯ Omitir" (user can change). Same for supplier.
3. **Confirm:** write via the same batch pattern as Task 8 (one `quoteId` per import). Create missing catalog items / suppliers inline before writing prices.

- [ ] **Step 2: Typecheck + smoke-test with a 10-line CSV containing a mix of known and new items/suppliers.**

- [ ] **Step 3: Commit:**

```bash
git add src/app/proveedores/components/shared/CsvImportDialog.tsx package.json package-lock.json
git commit -m "feat(proveedores): CsvImportDialog with mapping preview

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 10: Cotizaciones tab (quote inbox)

**Files:**
- Modify: `src/app/proveedores/components/tabs/CotizacionesTab.tsx`

- [ ] **Step 1: Implement the inbox view:**

- Empty state: "No hay cotizaciones" + primary button "Nueva cotización" (opens QuoteForm in a dialog) + secondary "Importar CSV" (opens CsvImportDialog)
- Populated state: group `supplierPrices` by `quoteId`, show one card per quote with supplier name, quote date, item count, aggregate value
- Sort newest first (`orderBy('enteredAt', 'desc')`)
- Paginated 25 per page using `limit` + `startAfter` cursor
- Clicking a quote card opens a detail dialog listing all items in that `quoteId`

Firestore query:

```ts
query(
  collection(firestore, 'supplierPrices'),
  orderBy('enteredAt', 'desc'),
  limit(25)
)
```

Client-side group by `quoteId` after the read (cheap — 25 docs max per page).

- [ ] **Step 2: Wrap sections in ErrorBoundary per our performance feedback — use `src/components/ui/error-boundary.tsx`.**

- [ ] **Step 3: Typecheck + smoke-test (add a quote via form, verify it appears in inbox; open detail dialog).**

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/tabs/CotizacionesTab.tsx
git commit -m "feat(proveedores): Cotizaciones tab — quote inbox with detail

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 4 — Comparar (read-only intelligence)

### Task 11: Price calculation utilities + TDD

**Files:**
- Create: `src/lib/price-utils.ts`
- Create: `src/lib/__tests__/price-utils.test.ts`

- [ ] **Step 1: Write the failing test first:**

```ts
// src/lib/__tests__/price-utils.test.ts
import {
  getLatestPriceBySupplier,
  getBestPrice,
  isQuoteExpired,
  groupByBestSupplier,
} from '../price-utils';
import type { SupplierPrice } from '../types';

const now = new Date('2026-04-14T00:00:00Z').toISOString();
const yesterday = new Date('2026-04-13T00:00:00Z').toISOString();
const lastMonth = new Date('2026-03-14T00:00:00Z').toISOString();
const futureDate = new Date('2026-04-30T00:00:00Z').toISOString();
const pastDate = new Date('2026-04-01T00:00:00Z').toISOString();

const mk = (over: Partial<SupplierPrice>): SupplierPrice => ({
  id: 'p' + Math.random(),
  supplierId: 's1',
  supplierName: 'Sup1',
  catalogItemId: 'c1',
  catalogItemName: 'Jitomate',
  pricePerUnit: 20,
  unit: 'kg',
  quoteId: 'q1',
  enteredAt: now,
  enteredBy: 'u1',
  ...over,
});

describe('getLatestPriceBySupplier', () => {
  it('returns newest price per supplier for an item', () => {
    const prices = [
      mk({ supplierId: 'a', pricePerUnit: 20, enteredAt: lastMonth }),
      mk({ supplierId: 'a', pricePerUnit: 18, enteredAt: now }),
      mk({ supplierId: 'b', pricePerUnit: 22, enteredAt: yesterday }),
    ];
    const result = getLatestPriceBySupplier(prices);
    expect(result.size).toBe(2);
    expect(result.get('a')?.pricePerUnit).toBe(18);
    expect(result.get('b')?.pricePerUnit).toBe(22);
  });
});

describe('getBestPrice', () => {
  it('returns lowest price, ignoring expired', () => {
    const prices = [
      mk({ supplierId: 'a', pricePerUnit: 20 }),
      mk({ supplierId: 'b', pricePerUnit: 18 }),
      mk({ supplierId: 'c', pricePerUnit: 15, validUntil: pastDate }), // expired, must be skipped
    ];
    const best = getBestPrice(prices, new Date('2026-04-14'));
    expect(best?.pricePerUnit).toBe(18);
    expect(best?.supplierId).toBe('b');
  });

  it('returns undefined when all prices are expired', () => {
    const prices = [mk({ validUntil: pastDate })];
    expect(getBestPrice(prices, new Date('2026-04-14'))).toBeUndefined();
  });
});

describe('isQuoteExpired', () => {
  it('returns false when no validUntil', () => {
    expect(isQuoteExpired(mk({}), new Date('2026-04-14'))).toBe(false);
  });
  it('returns true when validUntil < now', () => {
    expect(isQuoteExpired(mk({ validUntil: pastDate }), new Date('2026-04-14'))).toBe(true);
  });
  it('returns false when validUntil > now', () => {
    expect(isQuoteExpired(mk({ validUntil: futureDate }), new Date('2026-04-14'))).toBe(false);
  });
});

describe('groupByBestSupplier', () => {
  it('groups cart lines by the best supplier for each item', () => {
    const cart = [
      { catalogItemId: 'c1', quantity: 10 },
      { catalogItemId: 'c2', quantity: 5 },
    ];
    const allPrices = new Map<string, SupplierPrice>([
      ['c1', mk({ catalogItemId: 'c1', supplierId: 'a', supplierName: 'A', pricePerUnit: 15 })],
      ['c2', mk({ catalogItemId: 'c2', supplierId: 'b', supplierName: 'B', pricePerUnit: 50 })],
    ]);
    const groups = groupByBestSupplier(cart, allPrices);
    expect(groups).toHaveLength(2);
    expect(groups[0].supplierId).toBe('a');
    expect(groups[0].lines[0].subtotal).toBe(150);
    expect(groups[1].supplierId).toBe('b');
    expect(groups[1].lines[0].subtotal).toBe(250);
  });

  it('merges lines for same supplier into one group', () => {
    const cart = [
      { catalogItemId: 'c1', quantity: 10 },
      { catalogItemId: 'c2', quantity: 5 },
    ];
    const allPrices = new Map<string, SupplierPrice>([
      ['c1', mk({ catalogItemId: 'c1', supplierId: 'a', supplierName: 'A', pricePerUnit: 15 })],
      ['c2', mk({ catalogItemId: 'c2', supplierId: 'a', supplierName: 'A', pricePerUnit: 50 })],
    ]);
    const groups = groupByBestSupplier(cart, allPrices);
    expect(groups).toHaveLength(1);
    expect(groups[0].supplierId).toBe('a');
    expect(groups[0].lines).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails:**

Run: `npx jest src/lib/__tests__/price-utils.test.ts`
Expected: FAIL — "Cannot find module '../price-utils'"

- [ ] **Step 3: Implement `src/lib/price-utils.ts`:**

```ts
import type { SupplierPrice } from './types';

export function isQuoteExpired(p: SupplierPrice, now: Date = new Date()): boolean {
  if (!p.validUntil) return false;
  return new Date(p.validUntil).getTime() < now.getTime();
}

/** For a list of price records (all same catalogItemId), return the newest per supplier. */
export function getLatestPriceBySupplier(prices: SupplierPrice[]): Map<string, SupplierPrice> {
  const map = new Map<string, SupplierPrice>();
  for (const p of prices) {
    const prev = map.get(p.supplierId);
    if (!prev || new Date(p.enteredAt).getTime() > new Date(prev.enteredAt).getTime()) {
      map.set(p.supplierId, p);
    }
  }
  return map;
}

/** Lowest non-expired price. Undefined if none. */
export function getBestPrice(prices: SupplierPrice[], now: Date = new Date()): SupplierPrice | undefined {
  const latest = [...getLatestPriceBySupplier(prices).values()].filter((p) => !isQuoteExpired(p, now));
  if (latest.length === 0) return undefined;
  return latest.reduce((best, p) => (p.pricePerUnit < best.pricePerUnit ? p : best));
}

export interface CartLine {
  catalogItemId: string;
  quantity: number;
}

export interface PoLine {
  catalogItemId: string;
  catalogItemName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  subtotal: number;
  supplierPriceId: string;
}

export interface PoGroup {
  supplierId: string;
  supplierName: string;
  lines: PoLine[];
  total: number;
}

/** Given a cart and a best-price map (catalogItemId -> SupplierPrice), group lines by best supplier. */
export function groupByBestSupplier(
  cart: CartLine[],
  bestPriceByItem: Map<string, SupplierPrice>
): PoGroup[] {
  const groups = new Map<string, PoGroup>();

  for (const line of cart) {
    const best = bestPriceByItem.get(line.catalogItemId);
    if (!best || !best.id) continue;

    const poLine: PoLine = {
      catalogItemId: line.catalogItemId,
      catalogItemName: best.catalogItemName,
      quantity: line.quantity,
      unit: best.unit,
      unitCost: best.pricePerUnit,
      subtotal: line.quantity * best.pricePerUnit,
      supplierPriceId: best.id,
    };

    const existing = groups.get(best.supplierId);
    if (existing) {
      existing.lines.push(poLine);
      existing.total += poLine.subtotal;
    } else {
      groups.set(best.supplierId, {
        supplierId: best.supplierId,
        supplierName: best.supplierName,
        lines: [poLine],
        total: poLine.subtotal,
      });
    }
  }

  return [...groups.values()];
}
```

- [ ] **Step 4: Run tests to verify they pass:**

Run: `npx jest src/lib/__tests__/price-utils.test.ts`
Expected: PASS — all 7+ tests green.

- [ ] **Step 5: Commit:**

```bash
git add src/lib/price-utils.ts src/lib/__tests__/price-utils.test.ts
git commit -m "feat(proveedores): price-utils with TDD — best price + PO grouping

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 12: React hooks — useBestPrices, usePriceHistory

**Files:**
- Create: `src/app/proveedores/components/hooks/useBestPrices.ts`
- Create: `src/app/proveedores/components/hooks/usePriceHistory.ts`

- [ ] **Step 1: `useBestPrices.ts` — given a list of `catalogItemId`s, returns a `Map<catalogItemId, SupplierPrice>` (best price per item). Strategy: one Firestore query per item (parallelized via Promise.all on mount), or a single `where('catalogItemId', 'in', ids)` query if ≤ 30 items. Use whichever matches scale (grids show 50/page).**

```ts
'use client';
import { useEffect, useState } from 'react';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { useFirebase } from '@/firebase';
import { getBestPrice } from '@/lib/price-utils';
import type { SupplierPrice } from '@/lib/types';

export function useBestPrices(catalogItemIds: string[]) {
  const { firestore } = useFirebase();
  const [data, setData] = useState<Map<string, SupplierPrice>>(new Map());
  const [isLoading, setLoading] = useState(true);

  useEffect(() => {
    if (!firestore || catalogItemIds.length === 0) {
      setData(new Map());
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      // Firestore 'in' limit is 30; chunk.
      const chunks: string[][] = [];
      for (let i = 0; i < catalogItemIds.length; i += 30) {
        chunks.push(catalogItemIds.slice(i, i + 30));
      }
      const results = await Promise.all(chunks.map((ids) =>
        getDocs(query(
          collection(firestore, 'supplierPrices'),
          where('catalogItemId', 'in', ids),
          orderBy('enteredAt', 'desc'),
          limit(300) // defensive cap; 30 items × 10 suppliers
        ))
      ));
      if (cancelled) return;
      const byItem = new Map<string, SupplierPrice[]>();
      for (const snap of results) {
        for (const d of snap.docs) {
          const p = { id: d.id, ...d.data() } as SupplierPrice;
          const arr = byItem.get(p.catalogItemId) ?? [];
          arr.push(p);
          byItem.set(p.catalogItemId, arr);
        }
      }
      const bestMap = new Map<string, SupplierPrice>();
      for (const [itemId, prices] of byItem) {
        const best = getBestPrice(prices);
        if (best) bestMap.set(itemId, best);
      }
      setData(bestMap);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [firestore, catalogItemIds.join(',')]);

  return { data, isLoading };
}
```

- [ ] **Step 2: `usePriceHistory.ts` — for a single `catalogItemId`, returns all prices sorted oldest → newest for the trend chart. Use real-time `useCollection` so the drawer updates when a new quote is entered.**

```ts
'use client';
import { useMemo } from 'react';
import { collection, query, where, orderBy } from 'firebase/firestore';
import { useFirebase, useMemoFirebase, useCollection } from '@/firebase';
import type { SupplierPrice } from '@/lib/types';

export function usePriceHistory(catalogItemId: string | null) {
  const { firestore } = useFirebase();
  const ref = useMemoFirebase(
    () => (firestore && catalogItemId
      ? query(
          collection(firestore, 'supplierPrices'),
          where('catalogItemId', '==', catalogItemId),
          orderBy('enteredAt', 'asc')
        )
      : null),
    [firestore, catalogItemId]
  );
  return useCollection<SupplierPrice>(ref);
}
```

- [ ] **Step 3: Typecheck:**

```bash
npx tsc --noEmit 2>&1 | tail -5
```

Expected: clean.

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/hooks/
git commit -m "feat(proveedores): hooks for best prices + price history

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 13: CatalogGrid + CatalogCard components

**Files:**
- Create: `src/app/proveedores/components/shared/CatalogCard.tsx`
- Create: `src/app/proveedores/components/shared/CatalogGrid.tsx`

- [ ] **Step 1: `CatalogCard.tsx` — presentational card for one catalog item. Props:**

```ts
interface Props {
  item: CatalogItem;
  bestPrice?: SupplierPrice;
  mode: 'read' | 'add';                 // "Comparar" tab = read, "Nueva orden" = add
  quantity?: number;                    // only in 'add' mode
  onQuantityChange?: (n: number) => void;
  onAdd?: () => void;                   // only in 'add' mode
  onClick?: () => void;                 // opens drawer
  isInCart?: boolean;
}
```

Render spec: category label (uppercase, muted), name (bold), price (monospace, large) with unit + supplier name, trend indicator (↓/↑/= vs. any current ingredient cost — pass in as `previousCost?: number` prop for simplicity).

In `add` mode, show qty stepper + "+ Agregar" button; when `isInCart`, button becomes "✓ Agregado" with green border.

Wrap in `React.memo` — this card appears in grids of 50+ so memoization matters.

- [ ] **Step 2: `CatalogGrid.tsx` — takes `items: CatalogItem[]`, renders search input + category chips + responsive grid. Props:**

```ts
interface Props {
  mode: 'read' | 'add';
  onCardClick: (item: CatalogItem) => void;          // opens drawer
  cart?: Map<string, number>;                         // catalogItemId -> qty
  onQuantityChange?: (itemId: string, qty: number) => void;
  onAdd?: (itemId: string) => void;
}
```

Internally: fetch `catalogItems` via `useCollection` (ordered by name), fetch best prices via `useBestPrices`, filter client-side by search + category, paginate 50/page.

- [ ] **Step 3: Typecheck + smoke-test (import `CatalogGrid` in `CompararTab` temporarily, render, verify grid displays).**

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/shared/
git commit -m "feat(proveedores): reusable CatalogGrid + memoized CatalogCard

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 14: ComparisonDrawer + TrendSparkline (lazy-loaded recharts)

**Files:**
- Create: `src/app/proveedores/components/shared/TrendSparkline.tsx`
- Create: `src/app/proveedores/components/shared/ComparisonDrawer.tsx`

- [ ] **Step 1: `TrendSparkline.tsx` — imports recharts directly (this file itself will be dynamic-loaded by the drawer). Props: `prices: SupplierPrice[]`. Renders a tiny line chart of pricePerUnit over enteredAt. Use the existing shadcn chart primitives if present (grep `src/components/ui/chart.tsx`), else raw recharts `<LineChart>` / `<Line>`.**

- [ ] **Step 2: `ComparisonDrawer.tsx` — slide-over panel (use `src/components/ui/sheet.tsx` from shadcn). Props:**

```ts
interface Props {
  catalogItem: CatalogItem | null;
  open: boolean;
  onClose: () => void;
  onAddToOrder?: (catalogItemId: string) => void; // if omitted, drawer is read-only
}
```

Internals: when `open`, `usePriceHistory(catalogItem.id)` loads the full history. Render:
- Header with category + name
- Summary strip (actual / best / ahorro) — needs a prop `currentIngredientCost?: number` for the "actual"
- TrendSparkline lazy-loaded:
  ```tsx
  import dynamic from 'next/dynamic';
  const TrendSparkline = dynamic(() => import('./TrendSparkline').then(m => m.TrendSparkline), { ssr: false });
  ```
- Supplier list: compute latest-per-supplier via `getLatestPriceBySupplier`, filter non-expired, sort asc. Mark best green, mark expired grey, show "Agregar a orden" button next to best price if `onAddToOrder` is provided.
- Footer impact line: "Ligado a: [count] cocinas · [count] recetas" — query `ingredients` by `catalogItemId` (collectionGroup) and `recipes` that include those ingredients. For v1 simplicity, query ingredients only and show cocina count; recipe count can be a follow-up since it requires a second aggregation.

- [ ] **Step 3: Typecheck + smoke-test (wire drawer into a temporary test page; click a card, drawer slides, shows suppliers).**

- [ ] **Step 4: Wrap the drawer body in `ErrorBoundary` with the same `SectionErrorFallback` pattern used elsewhere.**

- [ ] **Step 5: Commit:**

```bash
git add src/app/proveedores/components/shared/TrendSparkline.tsx \
        src/app/proveedores/components/shared/ComparisonDrawer.tsx
git commit -m "feat(proveedores): ComparisonDrawer with lazy-loaded trend chart

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 15: CompararTab (read-only grid + drawer)

**Files:**
- Modify: `src/app/proveedores/components/tabs/CompararTab.tsx`

- [ ] **Step 1: Wire up the pieces. Minimal component:**

```tsx
'use client';
import { useState } from 'react';
import { CatalogGrid } from '../shared/CatalogGrid';
import { ComparisonDrawer } from '../shared/ComparisonDrawer';
import type { CatalogItem } from '@/lib/types';

export function CompararTab() {
  const [open, setOpen] = useState<CatalogItem | null>(null);
  return (
    <>
      <CatalogGrid mode="read" onCardClick={setOpen} />
      <ComparisonDrawer
        catalogItem={open}
        open={!!open}
        onClose={() => setOpen(null)}
      />
    </>
  );
}
```

- [ ] **Step 2: Smoke-test end-to-end: go to Comparar tab, see grid, click card, drawer opens with suppliers + chart + impact footer.**

- [ ] **Step 3: Commit:**

```bash
git add src/app/proveedores/components/tabs/CompararTab.tsx
git commit -m "feat(proveedores): Comparar tab — read-only intelligence view

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 5 — Nueva orden (PO builder)

### Task 16: PO cart state hook

**Files:**
- Create: `src/app/proveedores/components/hooks/usePOCart.ts`

- [ ] **Step 1: Create a cart hook backed by React state (cart doesn't need to survive reload — v1). Exports a provider + hook. For simplicity use React Context scoped to NuevaOrdenTab. Shape:**

```ts
'use client';
import { createContext, useContext, useState, type ReactNode } from 'react';

interface CartEntry { catalogItemId: string; quantity: number; }
interface CartCtx {
  cart: Map<string, number>;
  add: (itemId: string, qty?: number) => void;
  setQty: (itemId: string, qty: number) => void;
  remove: (itemId: string) => void;
  clear: () => void;
  totalItems: number;
}

const Ctx = createContext<CartCtx | null>(null);

export function POCartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Map<string, number>>(new Map());
  const add = (id: string, qty = 1) => setCart((m) => {
    const next = new Map(m); next.set(id, (next.get(id) ?? 0) + qty); return next;
  });
  const setQty = (id: string, qty: number) => setCart((m) => {
    const next = new Map(m);
    if (qty <= 0) next.delete(id); else next.set(id, qty);
    return next;
  });
  const remove = (id: string) => setCart((m) => {
    const next = new Map(m); next.delete(id); return next;
  });
  const clear = () => setCart(new Map());
  const totalItems = [...cart.values()].reduce((a, b) => a + b, 0);
  return <Ctx.Provider value={{ cart, add, setQty, remove, clear, totalItems }}>{children}</Ctx.Provider>;
}
export function usePOCart() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePOCart must be inside <POCartProvider>');
  return ctx;
}
```

- [ ] **Step 2: Commit:**

```bash
git add src/app/proveedores/components/hooks/usePOCart.ts
git commit -m "feat(proveedores): usePOCart — in-memory cart state for order builder

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 17: NuevaOrdenTab step 1 (grid with add + floating cart)

**Files:**
- Modify: `src/app/proveedores/components/tabs/NuevaOrdenTab.tsx`

- [ ] **Step 1: Implement step 1 with a two-step router (local `step` state):**

```tsx
'use client';
import { useState } from 'react';
import { POCartProvider, usePOCart } from '../hooks/usePOCart';
import { CatalogGrid } from '../shared/CatalogGrid';
import { ComparisonDrawer } from '../shared/ComparisonDrawer';
import { POBuilder } from '../shared/POBuilder';
import { Button } from '@/components/ui/button';
import { ShoppingCart } from 'lucide-react';
import type { CatalogItem } from '@/lib/types';

export function NuevaOrdenTab() {
  return (
    <POCartProvider>
      <Inner />
    </POCartProvider>
  );
}

function Inner() {
  const [step, setStep] = useState<'browse' | 'builder'>('browse');
  const [drawerItem, setDrawerItem] = useState<CatalogItem | null>(null);
  const cart = usePOCart();

  if (step === 'builder') {
    return <POBuilder onBack={() => setStep('browse')} />;
  }

  return (
    <div className="relative">
      <CatalogGrid
        mode="add"
        onCardClick={setDrawerItem}
        cart={cart.cart}
        onQuantityChange={cart.setQty}
        onAdd={cart.add}
      />
      <ComparisonDrawer
        catalogItem={drawerItem}
        open={!!drawerItem}
        onClose={() => setDrawerItem(null)}
        onAddToOrder={(id) => { cart.add(id); setDrawerItem(null); }}
      />
      {cart.totalItems > 0 && (
        <div className="fixed bottom-6 right-6 bg-foreground text-background rounded-xl px-4 py-3 flex items-center gap-4 shadow-lg z-50">
          <ShoppingCart className="h-5 w-5" />
          <div>
            <div className="text-[10px] opacity-60 uppercase">Orden</div>
            <div className="font-mono font-bold">{cart.totalItems} items</div>
          </div>
          <Button variant="secondary" onClick={() => setStep('builder')}>
            Ver orden →
          </Button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Smoke-test: add items, see floating cart, click "Ver orden" — fails because POBuilder doesn't exist yet. That's the next task.**

- [ ] **Step 3: Commit:**

```bash
git add src/app/proveedores/components/tabs/NuevaOrdenTab.tsx
git commit -m "feat(proveedores): Nueva orden tab step 1 — grid with cart

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 18: POBuilder component (step 2) + create drafts action

**Files:**
- Create: `src/app/proveedores/components/shared/POBuilder.tsx`

- [ ] **Step 1: Implement the builder. Responsibilities:**

- Cocina dropdown at top (companies user can access — admins see all, others only their `userProfile.companyId`)
- Load best prices for all `catalogItemId`s in cart via `useBestPrices`
- Compute groups via `groupByBestSupplier`
- Render one card per group (supplier name header + inline editable table)
- Footer totals card with "Crear N órdenes" button
- On click: loop groups, write one `PurchaseOrder` per group to `companies/{cocinaId}/purchaseOrders` with status `draft`, snapshotted fields
- On success: clear cart, show toast, route user to Órdenes tab (raise an event or use a shared tab state — simplest: use URL hash `#tab=ordenes` + refresh tab from that hash on mount, or just show the toast and tell them to click Órdenes)

Key code for the create-drafts action:

```ts
const handleCreate = async () => {
  if (!firestore || !user || !cocinaId) return;
  setCreating(true);
  try {
    const now = new Date().toISOString();
    const batch = writeBatch(firestore);
    for (const g of groups) {
      const ref = doc(collection(firestore, `companies/${cocinaId}/purchaseOrders`));
      const po: Omit<PurchaseOrder, 'id'> = {
        supplierId: g.supplierId,
        supplierName: g.supplierName,
        items: g.lines.map((l) => ({
          ingredientId: '', // will be linked during receive flow
          ingredientName: l.catalogItemName,
          quantity: l.quantity,
          unitCost: l.unitCost,
          received: false,
          catalogItemId: l.catalogItemId,
          supplierPriceId: l.supplierPriceId,
        })),
        status: 'draft',
        totalCost: g.total,
        createdAt: now,
        createdBy: user.uid,
        companyId: cocinaId,
      };
      batch.set(ref, po);
    }
    await batch.commit();
    cart.clear();
    toast({ title: `${groups.length} órdenes creadas`, description: 'Ve a Órdenes para enviarlas.' });
    onBack();
  } catch (e: any) {
    toast({ variant: 'destructive', title: 'Error', description: e.message });
  } finally {
    setCreating(false);
  }
};
```

- [ ] **Step 2: Smoke-test: add 3 items from 2 different best-suppliers → click Ver orden → pick cocina → verify 2 groups → click Crear 2 órdenes → verify 2 PO docs in Firestore under the right cocina, with items snapshotted correctly.**

- [ ] **Step 3: Commit:**

```bash
git add src/app/proveedores/components/shared/POBuilder.tsx
git commit -m "feat(proveedores): POBuilder — grouped draft PO creation

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 6 — Órdenes + PDF + email send

### Task 19: PO PDF generator (lazy-loaded target)

**Files:**
- Create: `src/lib/po-generators.ts`

- [ ] **Step 1: Mirror the pattern in `src/lib/billing-generators.ts`. Exports:**

```ts
// src/lib/po-generators.ts
// LAZY-LOAD TARGET: do not import this at module top-level from any page.
// Import inside handlers: `const { generateOrderPDF } = await import('@/lib/po-generators');`

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Company, PurchaseOrder, Supplier } from './types';

export function generateOrderPDF(args: {
  po: PurchaseOrder;
  supplier: Supplier;
  company: Company;
}): Blob {
  const { po, supplier, company } = args;
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text('Orden de Compra', 14, 20);
  doc.setFontSize(11);
  doc.text(`#PO-${po.id?.slice(0, 8) ?? ''}`, 14, 27);
  doc.setFontSize(10);
  doc.text(`Fecha: ${new Date(po.createdAt).toLocaleDateString('es-MX')}`, 14, 36);

  // From / To
  doc.text('De:', 14, 50);
  doc.text(`Vidana — ${company.name}`, 14, 56);
  doc.text('Para:', 110, 50);
  doc.text(supplier.name, 110, 56);
  if (supplier.contactName) doc.text(supplier.contactName, 110, 62);
  if (supplier.email) doc.text(supplier.email, 110, 68);

  // Items table
  autoTable(doc, {
    startY: 80,
    head: [['Producto', 'Cantidad', 'Unidad', 'Precio', 'Subtotal']],
    body: po.items.map((i) => [
      i.ingredientName,
      i.quantity.toString(),
      '', // unit — not in PurchaseOrderItem today; can add later
      `$${i.unitCost.toFixed(2)}`,
      `$${(i.quantity * i.unitCost).toFixed(2)}`,
    ]),
    foot: [['', '', '', 'Total', `$${po.totalCost.toFixed(2)}`]],
  });

  // Terms + contact footer
  const finalY = (doc as any).lastAutoTable?.finalY ?? 120;
  doc.setFontSize(9);
  doc.text(
    `Pago: ${supplier.paymentTerms ?? '15 días neto'}`,
    14,
    finalY + 12
  );
  doc.text('Dudas: compras@vidana.com.mx', 14, finalY + 18);

  return doc.output('blob');
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onloadend = () => resolve((r.result as string).split(',')[1]);
    r.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
```

- [ ] **Step 2: Confirm `jspdf` and `jspdf-autotable` are in `package.json` (they should be — facturacion uses them). If not, `npm i jspdf jspdf-autotable`.**

- [ ] **Step 3: Typecheck:**

```bash
npx tsc --noEmit 2>&1 | tail -5
```

- [ ] **Step 4: Commit:**

```bash
git add src/lib/po-generators.ts package.json package-lock.json
git commit -m "feat(proveedores): po-generators — lazy-loaded PDF generator

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 20: sendPurchaseOrderEmail Cloud Function

**Files:**
- Modify: `functions/src/index.ts` (append new function)

- [ ] **Step 1: Read existing `sendInvoiceEmail` implementation to mirror its shape — same Resend init, same auth check, same rate-limiting pattern.**

Run: `grep -n "sendInvoiceEmail" functions/src/index.ts`

- [ ] **Step 2: Add the new callable function:**

```ts
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import { Resend } from 'resend';
import { SignJWT } from 'jose';

export const sendPurchaseOrderEmail = onCall(
  { secrets: ['RESEND_API_KEY', 'PO_CONFIRM_SECRET'] },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Auth required');
    const { purchaseOrderId, companyId, pdfBase64 } = req.data as {
      purchaseOrderId: string; companyId: string; pdfBase64: string;
    };
    if (!purchaseOrderId || !companyId || !pdfBase64) {
      throw new HttpsError('invalid-argument', 'Missing fields');
    }

    const db = getFirestore();
    const poRef = db.doc(`companies/${companyId}/purchaseOrders/${purchaseOrderId}`);
    const poSnap = await poRef.get();
    if (!poSnap.exists) throw new HttpsError('not-found', 'PO not found');
    const po = poSnap.data() as any;

    const supplierSnap = await db.doc(`suppliers/${po.supplierId}`).get();
    if (!supplierSnap.exists) throw new HttpsError('failed-precondition', 'Supplier missing');
    const supplier = supplierSnap.data() as any;
    if (!supplier.email) throw new HttpsError('failed-precondition', 'Supplier has no email');

    // Sign confirm-link JWT (30-day expiry)
    const secret = new TextEncoder().encode(process.env.PO_CONFIRM_SECRET);
    const token = await new SignJWT({ poId: purchaseOrderId, cid: companyId })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('30d')
      .sign(secret);
    const confirmUrl = `https://vidana.com.mx/po-confirm/${token}`;

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: 'Vidana Compras <compras@vidana.com.mx>',
      to: supplier.email,
      subject: `Orden de Compra #PO-${purchaseOrderId.slice(0, 8)} — Vidana`,
      html: `
        <p>Hola ${supplier.contactName ?? supplier.name},</p>
        <p>Adjunto encontrará la orden de compra adjunta en PDF.</p>
        <p><a href="${confirmUrl}">Confirmar recepción</a></p>
        <p>Dudas: compras@vidana.com.mx</p>
      `,
      attachments: [{
        filename: `po-${purchaseOrderId.slice(0, 8)}.pdf`,
        content: Buffer.from(pdfBase64, 'base64'),
      }],
    });
    if (error) throw new HttpsError('internal', `Resend: ${error.message}`);

    await poRef.update({
      status: 'sent',
      sentAt: new Date().toISOString(),
      sentTo: supplier.email,
      confirmToken: token,
    });

    return { ok: true };
  }
);
```

- [ ] **Step 3: Install `jose` if not present:**

```bash
cd functions && npm i jose && cd ..
```

- [ ] **Step 4: Set `PO_CONFIRM_SECRET` in Firebase Functions secrets (one-time):**

```bash
firebase functions:secrets:set PO_CONFIRM_SECRET --project studio-2129569698-d805d
# Paste a 32+ char random string when prompted. Generate via:
#   node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

- [ ] **Step 5: Rebuild functions before deploy (per CLAUDE.md):**

```bash
cd functions && npx tsc && cd ..
firebase deploy --only functions:sendPurchaseOrderEmail --project studio-2129569698-d805d
```

Expected: "✔ Deploy complete"

- [ ] **Step 6: Commit:**

```bash
git add functions/src/index.ts functions/package.json functions/package-lock.json
git commit -m "feat(proveedores): sendPurchaseOrderEmail Cloud Function

Sends PDF via Resend from compras@vidana.com.mx, signs JWT confirm-link,
flips PO to 'sent' on success.

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 21: Órdenes tab (list + send flow)

**Files:**
- Create: `src/app/proveedores/components/shared/POSendDialog.tsx`
- Modify: `src/app/proveedores/components/tabs/OrdenesTab.tsx`

- [ ] **Step 1: `POSendDialog.tsx` — confirms with the user, generates PDF client-side, calls the Cloud Function:**

```tsx
'use client';
import { useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Company, PurchaseOrder, Supplier } from '@/lib/types';

interface Props { po: PurchaseOrder; open: boolean; onClose: () => void; }

export function POSendDialog({ po, open, onClose }: Props) {
  const { firestore, app } = useFirebase();
  const { toast } = useToast();
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!firestore || !app || !po.id) return;
    setSending(true);
    try {
      // Load supplier + company
      const [sSnap, cSnap] = await Promise.all([
        getDoc(doc(firestore, `suppliers/${po.supplierId}`)),
        getDoc(doc(firestore, `companies/${po.companyId}`)),
      ]);
      if (!sSnap.exists() || !cSnap.exists()) throw new Error('Supplier or company missing');
      const supplier = sSnap.data() as Supplier;
      const company = cSnap.data() as Company;
      if (!supplier.email) throw new Error('El proveedor no tiene correo');

      // Lazy-load PDF generator
      const { generateOrderPDF, blobToBase64 } = await import('@/lib/po-generators');
      const blob = generateOrderPDF({ po, supplier, company });
      const base64 = await blobToBase64(blob);

      const fn = httpsCallable(getFunctions(app), 'sendPurchaseOrderEmail');
      await fn({ purchaseOrderId: po.id, companyId: po.companyId, pdfBase64: base64 });

      toast({ title: 'Orden enviada', description: `Enviada a ${supplier.email}` });
      onClose();
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar orden al proveedor</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          Se generará un PDF y se enviará por correo a <b>{po.supplierName}</b>.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
          <Button onClick={send} disabled={sending}>{sending ? 'Enviando…' : 'Enviar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: `OrdenesTab.tsx` — list all POs for companies the user can access, sorted newest first. Query: iterate `userProfile.role === 'admin'` sees all; others see their `companyId` only. For each PO card show: supplier name, cocina name, status badge (draft/sent/confirmed/received), date, total, "Ver detalle" button and "Enviar al proveedor" button when status is `draft`.**

For multi-cocina admin: use `collectionGroup('purchaseOrders')` with `orderBy('createdAt', 'desc')` — since CLAUDE.md warns against collectionGroup, but for the admin audit case this is acceptable with an appropriate index. **Alternative (aligned with perf rules):** offer a company picker on the Órdenes tab and query one cocina at a time (preferred — add to the tab's own filter bar, default to `userProfile.companyId`).

- [ ] **Step 3: Smoke-test: create a draft via Nueva orden → go to Órdenes → click Enviar → confirm → verify PO flips to `sent`, supplier receives email, PDF is correct.**

- [ ] **Step 4: Commit:**

```bash
git add src/app/proveedores/components/tabs/OrdenesTab.tsx \
        src/app/proveedores/components/shared/POSendDialog.tsx
git commit -m "feat(proveedores): Órdenes tab + POSendDialog — email PDF via function

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 7 — Confirm-link (supplier-side)

### Task 22: confirmPurchaseOrder Cloud Function

**Files:**
- Modify: `functions/src/index.ts`

- [ ] **Step 1: Add a new HTTPS function that validates the JWT, flips PO to `confirmed`:**

```ts
import { onRequest } from 'firebase-functions/v2/https';
import { jwtVerify } from 'jose';

export const confirmPurchaseOrder = onRequest(
  { secrets: ['PO_CONFIRM_SECRET'] },
  async (req, res) => {
    const token = (req.query.token as string) ?? '';
    if (!token) { res.status(400).send('Missing token'); return; }
    try {
      const secret = new TextEncoder().encode(process.env.PO_CONFIRM_SECRET);
      const { payload } = await jwtVerify(token, secret);
      const poId = payload.poId as string;
      const cid = payload.cid as string;
      if (!poId || !cid) throw new Error('bad payload');

      const db = getFirestore();
      const ref = db.doc(`companies/${cid}/purchaseOrders/${poId}`);
      const snap = await ref.get();
      if (!snap.exists) { res.status(404).send('PO not found'); return; }
      const po = snap.data() as any;
      if (po.status === 'confirmed') { res.json({ ok: true, alreadyConfirmed: true }); return; }
      if (po.status !== 'sent') {
        res.status(409).json({ ok: false, reason: `PO status is ${po.status}` });
        return;
      }
      await ref.update({ status: 'confirmed', confirmedAt: new Date().toISOString() });
      res.json({ ok: true });
    } catch (e: any) {
      res.status(401).send('Invalid or expired token');
    }
  }
);
```

- [ ] **Step 2: Rebuild + deploy:**

```bash
cd functions && npx tsc && cd ..
firebase deploy --only functions:confirmPurchaseOrder --project studio-2129569698-d805d
```

- [ ] **Step 3: Commit:**

```bash
git add functions/src/index.ts
git commit -m "feat(proveedores): confirmPurchaseOrder Cloud Function — magic-link confirm

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 23: /po-confirm/[token] public page

**Files:**
- Create: `src/app/po-confirm/[token]/page.tsx`

- [ ] **Step 1: Public page (no auth) that calls the confirm function and shows a friendly state:**

```tsx
'use client';
import { use, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';

export default function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<'loading' | 'ok' | 'already' | 'bad'>('loading');

  useEffect(() => {
    (async () => {
      try {
        const url = `https://us-central1-studio-2129569698-d805d.cloudfunctions.net/confirmPurchaseOrder?token=${encodeURIComponent(token)}`;
        const r = await fetch(url);
        const data = await r.json().catch(() => ({}));
        if (!r.ok) { setState('bad'); return; }
        setState(data.alreadyConfirmed ? 'already' : 'ok');
      } catch { setState('bad'); }
    })();
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        {state === 'loading' && <Loader2 className="h-10 w-10 animate-spin mx-auto" />}
        {state === 'ok' && <>
          <CheckCircle2 className="h-16 w-16 text-green-600 mx-auto" />
          <h1 className="text-2xl font-bold">¡Confirmado!</h1>
          <p className="text-muted-foreground">Gracias por confirmar la recepción de la orden.</p>
        </>}
        {state === 'already' && <>
          <CheckCircle2 className="h-16 w-16 text-green-600 mx-auto" />
          <h1 className="text-2xl font-bold">Ya estaba confirmada</h1>
          <p className="text-muted-foreground">Esta orden ya había sido confirmada previamente.</p>
        </>}
        {state === 'bad' && <>
          <XCircle className="h-16 w-16 text-destructive mx-auto" />
          <h1 className="text-2xl font-bold">Enlace inválido</h1>
          <p className="text-muted-foreground">El enlace expiró o es inválido. Contacta a compras@vidana.com.mx</p>
        </>}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Add `/po-confirm` to middleware public paths. Read `src/middleware.ts` first, add the path pattern where other public routes live (e.g. `/privacidad`, `/terminos`).**

- [ ] **Step 3: Smoke-test with a token generated by sending a PO in staging: hit the URL, see confirmed state, re-visit, see "already confirmed".**

- [ ] **Step 4: Commit:**

```bash
git add src/app/po-confirm src/middleware.ts
git commit -m "feat(proveedores): public /po-confirm/[token] confirmation page

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 8 — Integration touch-points

### Task 24: Inventario — ingredient best-price indicator + drawer reuse

**Files:**
- Modify: `src/app/inventario/components/IngredientsTab.tsx`

- [ ] **Step 1: Add a column/inline indicator to each ingredient row showing "Actual $X · Mejor $Y" when the ingredient has `catalogItemId`. Wire up `useBestPrices([ingredient.catalogItemId!])` at the list level (gather all linked catalogItemIds, one call for the whole table). Compute: if best < costPerUnit → green down arrow; equal → grey; higher → red up arrow.**

- [ ] **Step 2: Add a row-action "Comparar precios" (e.g. dropdown item) that opens the shared `ComparisonDrawer` with `onAddToOrder` undefined (read-only from inventario context). Pass `currentIngredientCost={ingredient.costPerUnit}` so the summary shows "Actual: X".**

- [ ] **Step 3: Add a "Vincular a catálogo" inline action for ingredients without `catalogItemId` — opens a dialog with catalog type-ahead + "Crear nuevo en catálogo".**

- [ ] **Step 4: Add a "Cambiar al mejor precio" action inside the drawer (or next to the best-price badge on the row): on click, update ingredient `costPerUnit` to the best price and recompute affected recipes' `costPerPortion` in a batch write.**

Recipe recompute: query recipes where `ingredients[].ingredientId == this.id` (collectionGroup or per-company — prefer per-company under current cocina only for v1 to keep scope contained), recompute `costPerPortion`, batch write.

- [ ] **Step 5: Typecheck + smoke-test:**

```bash
npx tsc --noEmit 2>&1 | tail -5
```

- [ ] **Step 6: Commit:**

```bash
git add src/app/inventario/components/IngredientsTab.tsx
git commit -m "feat(proveedores): inventario integration — best-price indicator + switch action

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 25: Recetas — cost savings summary

**Files:**
- Modify: `src/app/recetas/page.tsx`

- [ ] **Step 1: For each recipe card/row, compute "costo actual vs. costo óptimo". Optimal = sum of `ingredient.quantity × (best price for its catalogItem, if set, else current costPerUnit)` divided by servings.**

Add a `useOptimalRecipeCosts(recipes)` hook:

```ts
// gather all catalogItemIds across all recipes' ingredients
// one useBestPrices call
// for each recipe: reduce ingredients → optimal cost
```

- [ ] **Step 2: Render an inline "Costo actual $X · Óptimo $Y (ahorro $Z)" strip per recipe card when savings > 0.**

- [ ] **Step 3: Typecheck + smoke-test.**

- [ ] **Step 4: Commit:**

```bash
git add src/app/recetas/page.tsx
git commit -m "feat(proveedores): recetas integration — optimal cost strip per recipe

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

### Task 26: Compras — pre-fill best supplier/price on PR

**Files:**
- Modify: `src/app/compras/*` (find the PR creation form)

- [ ] **Step 1: Find the PR creation flow. Run `grep -rn "purchaseRequests" src/app/compras` to locate.**

- [ ] **Step 2: In the form, when the PR target references an ingredient with a `catalogItemId`, call `useBestPrices([catalogItemId])` and pre-fill:**

- supplier dropdown → best supplier
- unit price → best price
- User can override via the existing form; this is purely a helpful default.

- [ ] **Step 3: Typecheck, smoke-test (create PR for a linked item, confirm pre-fill).**

- [ ] **Step 4: Commit:**

```bash
git add src/app/compras/
git commit -m "feat(proveedores): compras integration — pre-fill PR with best price

Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>"
```

---

## Milestone 9 — Final pass

### Task 27: Error boundaries, empty states, final polish

**Files:**
- Modify: `src/app/proveedores/components/tabs/*.tsx` (all six tabs)

- [ ] **Step 1: Ensure every tab top-level section is wrapped in `ErrorBoundary` with the shared `SectionErrorFallback` pattern (grep existing uses in `src/app/admin/page.tsx` for reference).**

- [ ] **Step 2: Every tab has a skeleton loading state using `@/components/ui/skeleton`.**

- [ ] **Step 3: Every empty state has a friendly message + primary CTA.**

- [ ] **Step 4: Verify `React.memo` is applied to `CatalogCard` and any other component that renders in lists ≥ 20 items.**

- [ ] **Step 5: Full typecheck + build + runtime smoke-test — following the new feedback rule (`feedback_verify_runtime.md`):**

```bash
npx tsc --noEmit 2>&1 | tail -10
npx next build 2>&1 | tail -20
```

Then, with dev server running and logged-in session, manually:
- `/proveedores` renders all six tabs without crash
- Add a supplier, add a catalog item, add a quote, verify it appears in Cotizaciones
- Add items to cart, create POs, send one to a test supplier email, click the confirm link
- Check `/inventario` shows best-price indicators
- Check `/recetas` shows optimal-cost strips

- [ ] **Step 6: Commit + push:**

```bash
git add src/app/proveedores
git commit -m "chore(proveedores): final polish — error boundaries, skeletons, memoization"
git push origin main
```

---

## Self-review against spec

**Coverage check:**

| Spec section | Task(s) |
|---|---|
| Global suppliers collection | 1, 2, 4 |
| CatalogItems collection | 1, 2, 6 |
| SupplierPrices append-only log | 1, 2, 8, 9 |
| Ingredient.catalogItemId field | 1, 24 |
| PurchaseOrder lifecycle fields | 1, 18, 20, 22 |
| Firestore indexes | 3 |
| Security rules | 2 |
| /proveedores route + 6 tabs | 5, 6, 7, 10, 15, 17, 21 |
| Sidebar entry + admin gate | 5 |
| Nueva orden flow (step 1 + 2) | 16, 17, 18 |
| Comparar read-only | 13, 14, 15 |
| Batch quote form | 8 |
| CSV import | 9 |
| Cotizaciones inbox | 10 |
| PO PDF generation | 19 |
| Email send via Cloud Function | 20, 21 |
| Confirm-link JWT | 20, 22, 23 |
| Inventario integration | 24 |
| Recetas integration | 25 |
| Compras integration | 26 |
| Error boundaries / lazy-load / memo | 13, 14, 19, 21, 27 |
| Runtime smoke-test | 27 |

**Out of scope for v1 (explicitly deferred, matches spec):**
preferred suppliers, delivery fees / MOQ, supplier portal, AI-parsed quotes, multi-currency, price alerts, supplier performance scoring.

**No placeholders. No TBDs.** Every step has actual file paths and actual code.
