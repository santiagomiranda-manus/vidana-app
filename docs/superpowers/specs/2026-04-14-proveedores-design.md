# Proveedores — design spec

**Date:** 2026-04-14
**Owner:** Santiago Miranda
**Status:** Approved in brainstorm, ready for implementation plan

## Objective

Give Vidana's procurement employee a single workspace to compare supplier prices across all cocinas and build the **perfect purchase order** — picking the best price per item, assigning the destination cocina, and sending the PO as a PDF to each supplier via email. Feeds back into `inventario` (ingredient costs) and `recetas` (cost per portion) so recipe economics stay honest.

North star: *comparison is the means, the purchase order is the end*.

## Scope decisions (v1)

| Decision | Choice |
|---|---|
| Who enters prices | Procurement employee, internally (no supplier portal in v1) |
| What gets priced | Food ingredients; data model designed to extend |
| Price scope | Global per (supplier × catalog item); cocina assigned at PO time |
| Architecture | Global `suppliers` + global `catalogItems` + per-company `ingredients.catalogItemId?` |
| Price history | Kept (append-only log) |
| Best-price application | Manual approve (or automatic on PO creation) |
| Entry UX | Batch quote form + CSV import |
| Access | Admin-level roles (via `isAdminRole()`) |

**Out of scope for v1:** supplier self-serve portal, AI-parsed email quotes, non-food procurement items, preferred-supplier flags, supplier performance scoring, delivery fees / minimum orders / tiered pricing, price alerts, multi-currency.

## Data model

### New: `suppliers/{supplierId}` (top-level, global)

```ts
{
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;        // required to email POs
  whatsapp?: string;
  paymentTerms?: string; // e.g. "15 días neto" — prints on PO PDF
  notes?: string;
  active: boolean;
  createdAt: string;     // ISO
  createdBy: string;     // uid
}
```

Migration: copy existing `companies/{id}/suppliers` docs to top-level; keep old path read-only during transition, delete after verification. Dedupe by case-insensitive `name` match.

### New: `catalogItems/{catalogItemId}` (top-level, global)

```ts
{
  name: string;             // e.g. "Jitomate bola"
  category: string;         // "Verduras", "Aceites", "Lácteos"...
  canonicalUnit: StockUnit; // kg, l, pza — all prices must be in this unit
  description?: string;
  active: boolean;
  createdAt: string;
}
```

One canonical record per product. Procurement creates these as needed (inline-add from quote form and ingredient-linking UI).

### New: `supplierPrices/{priceId}` (top-level, append-only log)

```ts
{
  supplierId: string;
  supplierName: string;     // denormalized
  catalogItemId: string;
  catalogItemName: string;  // denormalized
  pricePerUnit: number;     // MXN, in canonicalUnit
  unit: StockUnit;          // must equal catalogItem.canonicalUnit (hard-validated)
  validUntil?: string;      // ISO — optional quote expiry
  quoteId: string;          // groups prices uploaded in one batch/CSV
  notes?: string;
  enteredAt: string;        // ISO
  enteredBy: string;        // uid
}
```

Rules: **append-only**. No updates, no deletes after creation (audit integrity). Latest price per (supplier, item) derived via query, not stored.

### Modified: `companies/{companyId}/ingredients/{ingredientId}`

Add one optional field:

```ts
catalogItemId?: string;
```

Ingredients without a catalog link continue to work exactly as today — they just don't show proveedores integration. Linking is progressive.

### Modified: `PurchaseOrder` (`companies/{companyId}/purchaseOrders/{poId}`)

Add lifecycle fields:

```ts
status: 'draft' | 'sent' | 'confirmed' | 'received' | 'cancelled'; // extends existing
sentAt?: string;
sentTo?: string;   // supplier email the PDF went to
confirmedAt?: string;
confirmToken?: string; // signed JWT for magic link, 30-day expiry
```

Each `PurchaseOrderItem` gains:

```ts
catalogItemId?: string;     // if line came from catalog
supplierPriceId?: string;   // snapshot of the price doc used — audit
```

## Firestore indexes

- `supplierPrices`: composite `(supplierId asc, catalogItemId asc, enteredAt desc)` — latest price per (supplier, item)
- `supplierPrices`: composite `(catalogItemId asc, enteredAt desc)` — all prices for an item
- `purchaseOrders` (per company): status + date composites already exist in costos; verify coverage

## Routes and navigation

New top-level route `/proveedores`, visible in the admin sidebar to any role where `isAdminRole(userProfile.role)` returns true.

### Tabs (six)

1. **Nueva orden** *(default)* — the PO builder flow. Grid of catalog items with best price, multi-add to cart, pick cocina, review groups, generate POs.
2. **Comparar** — read-only market intelligence. Same grid layout. Drawer shows supplier ranking + 90-day price history. A "Agregar a orden" action on the drawer jumps to Nueva orden with the item pre-loaded.
3. **Órdenes** — list of POs created here (draft / sent / confirmed / received). Per-PO: view/edit, "Enviar al proveedor" button, download PDF, mark received.
4. **Cotizaciones** — inbox of quote batches uploaded. Each row = one `quoteId`. Drill-in shows all items in that batch.
5. **Proveedores** — CRUD for supplier records (list, add, edit, archive).
6. **Catálogo** — CRUD for canonical catalog items (list, add, edit, deactivate).

### Integration touch-points (outside /proveedores)

- **`/inventario` Ingredientes tab:** ingredient rows with `catalogItemId` show a compact "Actual $18 / Mejor $15" indicator. Click opens the read-only Comparar drawer (same component). Includes a "Vincular a catálogo" action for ingredients missing the link.
- **`/recetas`:** each recipe shows "Costo actual $X · Costo óptimo $Y (ahorro $Z)". Drill-in lists ingredients driving the delta. Does not auto-switch — procurement does that via the PO flow or the approve prompt in the drawer.
- **`/compras` (Purchase Requests):** when creating a PR whose target maps to a catalog item, pre-fill the best supplier/price. No data-model change — cosmetic pre-fill only.

## UX flow — Nueva orden (PO builder)

### Step 1: Browse + add

- Full-width grid, 3 cols desktop / 2 cols tablet / 1 col mobile
- Filter bar: search input + category chips (derived from distinct `catalogItem.category`)
- Each card shows: category, name, best price + unit + supplier, quantity stepper, "+ Agregar" button
- Added cards flip to green border with "✓ Agregado" state
- Floating black cart pill (bottom-right): "N items · $total · Ver orden →"

### Step 2: PO builder

- **Cocina selector** at top (destination). Defaults to `userProfile.companyId` as initial value; the user can switch to any company they have access to via the dropdown
- **Supplier groups:** items auto-grouped by their best supplier. Each group renders as a card with a header (supplier name + quote date + group subtotal) and an inline table of lines
- **Inline edits:** quantity stepper per line, supplier override dropdown (shows other suppliers offering the same catalog item with their prices), delete-line button
- **Footer totals card** (black, prominent): "N órdenes · M items · ahorro vs. precios previos $X", grand total, big green "Crear N órdenes" button
- **Sugerir orden automática** (secondary button, top-right of Step 1): pulls all ingredients in the selected cocina where `currentStock < minStock`, adds them to the cart with best price + suggested restock quantity, drops into Step 2 pre-populated

### Result of "Crear N órdenes"

For each supplier group, create one `PurchaseOrder` doc under `companies/{cocinaId}/purchaseOrders`:

- `status: 'draft'`
- Items snapshot current price + `supplierPriceId` for audit
- Each item has `catalogItemId`
- Redirects to **Órdenes** tab with new drafts at the top

**Important — price propagation rule:** Creating or sending a PO does NOT automatically update `ingredient.costPerUnit` on any cocina. Price switching is deliberate and happens only through the explicit "Cambiar a este precio" button in the Comparar drawer (or on the inline inventario/recetas indicator). This keeps intent (what we're buying) separate from reality (what our recipes cost) and avoids silent margin shifts. When a PO is marked `received`, the standard existing inventory flow applies — unchanged by this feature.

### PO send flow

On a draft PO card:

1. Click **"Enviar al proveedor"** → confirm dialog shows supplier email + PDF preview link
2. Confirm → client-side generates PDF via `@/lib/po-generators` (lazy-imported to keep bundle lean; same pattern as `facturacion`)
3. Base64 PDF + PO ID passed to callable Cloud Function `sendPurchaseOrderEmail`
4. Function loads PO + supplier, sends email via Resend from `compras@vidana.com.mx` with PDF attached and confirm-link magic URL in body
5. On success: PO status flips to `sent`, `sentAt`, `sentTo` recorded
6. If supplier has no email, button is disabled with label "Falta email del proveedor" linked to the supplier's edit page

Supplier clicks confirm-link → `/po-confirm/{token}` page (public, no auth) → validates signed JWT → flips PO to `confirmed`. Token reuse or expiry shows a friendly message, never crashes.

### PDF template (single page)

- Header: Vidana logo left, **"Orden de Compra #PO-YYYY-NNNN"** right
- Two columns: **De:** Vidana + cocina name/address; **Para:** supplier name + contact
- Date issued + requested delivery date
- Items table: name · qty · unit · unit price · subtotal
- Totals (subtotal, IVA if applicable — future), grand total
- Terms: `supplier.paymentTerms` if set, else "Pago: 15 días neto" default
- Footer: "Enviar dudas a compras@vidana.com.mx"

## UX flow — Comparar (read-only)

- Same grid as Nueva orden but cards have **no "Agregar" button**
- Clicking a card opens a **slide-over drawer** (from right) with:
  - Header: category · item name · "Comparar proveedores"
  - Summary strip: actual price / best price / savings
  - 90-day sparkline of price points across all suppliers
  - Supplier list ranked cheapest first:
    - Best highlighted green with "MEJOR PRECIO" badge + "Agregar a orden" button (jumps to Nueva orden with this item queued)
    - Current supplier marked black with "ACTUAL" badge
    - Expired quotes greyed with "expirada" label, excluded from best-price calc
  - Footer impact line: "Ligado a: [ingredient] en N cocinas · usado en M recetas"

## UX flow — Cotizaciones (price entry)

**Empty state:** big "Nueva cotización" CTA + small "Importar CSV" secondary link.

### Batch quote form (primary entry)

- Modal/full-page form:
  - Supplier dropdown (search; "+ Nuevo proveedor" inline adds without leaving the form)
  - Quote date (default today), optional "valid until"
  - Item table: type-ahead against `catalogItems` (inline-add if missing), unit (auto-filled from catalog and locked), price input, delete-row button
  - "+ Agregar línea" below the table
  - Optional notes ("payment: 15 días", "delivery Wednesdays")
- Keyboard flow: Enter in a cell moves to next field; Enter on last row creates a new row. Target: a 20-line quote logged in under 2 minutes.
- Save → writes one `supplierPrices` doc per row, all sharing the same `quoteId` (generated UUID), `enteredAt = now`, `enteredBy = uid`

### CSV import

- "Importar CSV" button → upload or paste
- Column mapping UI (supplier, item, unit, price, validUntil)
- Preview diff: "12 new items · 8 updated · 3 unmatched"
- Unmatched rows inline-resolve: skip / map to existing / create new
- Confirm → same append-write as the form
- Matching heuristic: case-insensitive + trimmed `catalogItem.name` equality

## Security rules

```
match /suppliers/{id} {
  allow read, write: if isAdminLevel(request.auth);
}
match /catalogItems/{id} {
  allow read, write: if isAdminLevel(request.auth);
}
match /supplierPrices/{id} {
  allow read: if isAdminLevel(request.auth);
  allow create: if isAdminLevel(request.auth);
  allow update, delete: if false; // append-only — audit integrity
}
```

`isAdminLevel()` helper mirrors `isAdminRole()` in TS constants: `role ∈ {admin, operations, coo, finanzas, ceo, accionista}`.

Confirm-link Cloud Function validates signed JWT; no Firestore auth required for that endpoint.

## Cloud Functions (new in `functions/src/index.ts`)

- **`sendPurchaseOrderEmail`** (callable) — accepts `{ purchaseOrderId, companyId, pdfBase64 }`; loads PO + supplier, sends via Resend from `compras@vidana.com.mx` with PDF attached and confirm-link in body. Rate-limited per uid (mirrors `sendInvoiceEmail`). On success, updates PO `status`, `sentAt`, `sentTo`.
- **`confirmPurchaseOrder`** (HTTPS) — public endpoint; validates signed JWT from query param; flips PO to `confirmed`, writes `confirmedAt`. Idempotent; already-confirmed tokens return a friendly status page.

After editing `functions/src/index.ts`, run `cd functions && npx tsc && cd ..` then `firebase deploy --only functions --project studio-2129569698-d805d` (per CLAUDE.md).

## Performance patterns (honoring session lessons)

- Consume `useUserProfile()` from shared root-level context — never open a new `users/{uid}` listener on this page
- Loading gate blocks only on `userLoading || profileLoading`. Data queries fill progressively via skeletons
- Grid paginated 50/page (`limit(50)` + cursor `startAfter`)
- Debounced search (250ms) on the grid filter
- PDF generator code-split: `const { generateOrderPDF } = await import('@/lib/po-generators')` inside the send handler
- Drawer chart (recharts sparkline) lazy-loaded via `next/dynamic`
- Error boundaries around: the grid card list, each supplier group in Step 2, the drawer supplier list, the trend chart

## Error / edge cases

- Price entered with unit ≠ catalog's `canonicalUnit` → hard-block save, inline message explains
- Quote expired (`validUntil < now`) → shown but excluded from best-price calc
- Ingredient linked to deactivated catalog item → warning badge, no price suggestions
- PO email fails (Resend error) → PO stays `draft`, toast surfaces the error, retry button
- Confirm-link token expired / already used → `/po-confirm/{token}` page shows a friendly state, no crash
- Supplier record has no email → "Enviar al proveedor" button disabled with "Falta email del proveedor" linking to edit page

## File plan (rough, for implementation planning)

```
src/app/proveedores/
  page.tsx                         # tab router
  components/
    tabs/
      NuevaOrdenTab.tsx            # step 1 + step 2
      CompararTab.tsx              # read-only grid + drawer
      OrdenesTab.tsx               # PO list + send
      CotizacionesTab.tsx          # quote inbox
      ProveedoresTab.tsx           # supplier CRUD
      CatalogoTab.tsx              # catalog item CRUD
    shared/
      CatalogGrid.tsx              # reused by Nueva orden + Comparar
      CatalogCard.tsx              # the card element
      ComparisonDrawer.tsx         # reused everywhere comparison drawer appears
      TrendSparkline.tsx           # lazy-loaded recharts sparkline
      QuoteForm.tsx                # batch entry form
      CsvImportDialog.tsx
      POBuilder.tsx                # step 2 of Nueva orden
      POSendDialog.tsx             # confirm + trigger email
    hooks/
      useBestPrices.ts             # latest-price-per-item query hook
      usePriceHistory.ts           # 90-day history hook
      usePOCart.ts                 # cart state (Zustand or context)

src/app/po-confirm/[token]/
  page.tsx                         # public confirm-link landing

src/lib/
  po-generators.ts                 # jspdf PO PDF (lazy-loaded import target)

functions/src/
  sendPurchaseOrderEmail.ts
  confirmPurchaseOrder.ts

firestore.rules                    # add supplier/catalog/prices rules
firestore.indexes.json             # add composite indexes
```

## Milestones (for the implementation plan that follows)

1. Data model + security rules + migration of existing `suppliers` docs
2. Catálogo + Proveedores CRUD tabs
3. Batch quote form + CSV import
4. Comparar tab (grid + drawer, read-only)
5. Nueva orden (step 1 grid with add, step 2 PO builder, generate drafts)
6. Órdenes tab (list, PDF, email send, Cloud Function)
7. Confirm-link page + Cloud Function
8. Inventario + Recetas + Compras integration touch-points
9. Performance pass, error boundaries, runtime smoke-test with a logged-in session
