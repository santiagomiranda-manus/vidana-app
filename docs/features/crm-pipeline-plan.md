# CRM Prospect Pipeline — Plan (v3)

**Status:** revised after Eng + Design subagent reviews (2026-04-29). Ready for implementation pending final approval.
**Author:** Santiago + Claude
**Branch:** main

## Revision history

- **v1 (2026-04-29):** original draft with `sendProspectEmail` Cloud Function via Resend.
- **v2 (2026-04-29):** removed email send. CEO/Codex review flagged real deliverability risk to existing transactional mail and Mexican LFPDPPP exposure — both moot once we don't programmatically send sales emails. Email becomes a copy-paste template library + manual outreach log. Folded in dedup + closed-won linking findings.
- **v3 (2026-04-29):** Eng + Design subagent reviews. Major simplifications: 5 active columns + closed tray (not 7-column kanban), button-first stage change with drag as Phase 2 polish, discriminated-union activity types, `last_activity_at` denormalization, transaction-based stage writes for concurrent-edit safety, refined card hierarchy, funnel-temperature palette.

## Goal

An internal sales pipeline section for Vidana's prospect-to-client funnel.
Track prospective client companies through stages (cold → contacted →
discovery → proposal → negotiation → closed_won / closed_lost), compose
outreach drafts from a template library, log every outreach action manually,
and let Claude Code add prospects via a research workflow that writes
directly to Firestore.

The pipeline is separate from the multi-tenant client data. When a prospect
signs, the operator is prompted to either link to an existing tenant
`companies/{id}` or create a new one — preserving funnel attribution.

## Non-goals

- **In-app email sending.** Operator composes drafts in-app, copies to real
  inbox, sends from Gmail/Outlook. No Resend integration for sales mail.
- **Reply tracking.** Replies land in operator's real inbox. Logged manually.
- **AI inside the app.** Research happens via Claude Code script only. No
  Genkit-in-app flow.
- **Multi-tenant scoping.** Top-level `prospects/` collection.
- **Multi-user collaboration.** Just Santiago + Andrés. No assignment,
  @mentions, or realtime cursors. Concurrent-edit safety still required
  (transaction guard).
- **Lead-gen automation.** No scraping, no LinkedIn / Apollo / Clearbit.

## Users

- Santiago and Andrés (`admin` role).
- Gate: existing `isAdminLevel()` helper in `firestore.rules` (covers
  `admin / coo / finanzas / ceo / accionista` per CLAUDE.md). Confirmed at
  firestore.rules:44.

## Data model

### `prospects/{prospectId}` (top-level)

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | auto | Firestore doc ID |
| `companyName` | string | ✓ | |
| `companyNameNormalized` | string | ✓ | Lowercase, NFD-stripped, whitespace-collapsed. Used for dedup. |
| `location` | `{ city: string, state?: string, country?: string }` | ✓ | `country` defaults `"MX"`. |
| `industry` | string | | Free text |
| `website` | string | | URL |
| `websiteNormalized` | string | | Lowercase, trailing slash stripped, `www.` stripped. For dedup. |
| `size` | enum `'<50' \| '50-200' \| '200-1000' \| '1000+'` | | |
| `stage` | enum (see Pipeline) | ✓ | Default `'cold'` |
| `contacts` | `{ name, role, email?, phone? }[]` | | Empty array OK |
| `notes` | string (markdown) | | Operator-curated. |
| `research` | `{ summary, sources: string[], generatedAt, generatedBy }` | | Set by AI script only. UI shows in dedicated tab. Never auto-merged into `notes`. |
| `last_activity_at` | ISO string | ✓ | **Denormalized.** Updated atomically with each new activity. Used for kanban "last activity" display and dashboard widget "stale stage" queries. Avoids N+1. |
| `last_activity_type` | activity type enum | | Same denorm as above. Optional. |
| `nextActionAt` | ISO string | | For follow-up surfacing |
| `lostReason` | enum `'price' \| 'fit' \| 'budget' \| 'no_response' \| 'competitor' \| 'timing' \| 'other'` | required if `stage === 'closed_lost'` | |
| `lostNotes` | string | | Optional free-text detail when `closed_lost` |
| `linkedCompanyId` | string | | Set on `closed_won`. **One-way pointer** prospects→companies. No reverse pointer on `companies/{id}` (avoids polluting tenant docs with sales state). |
| `source` | enum `'manual' \| 'ai_research'` | ✓ | |
| `addedVia` | enum `'web' \| 'claude_code'` | ✓ | Audit trail distinct from `source`. |
| `archived` | boolean | ✓ | Default `false`. Always filtered in queries; leading field of every composite index. |
| `createdAt`, `updatedAt` | ISO strings | ✓ | |
| `createdBy` | uid \| `'service_account'` | ✓ | |

### `emailTemplates/{templateId}` (top-level)

Copy-paste library — operator composes here, copies to real inbox.

| Field | Type | Notes |
|---|---|---|
| `name` | string | |
| `subject` | string | Supports `{{placeholder}}` |
| `body` | string | Supports `{{placeholder}}`, plain text or markdown |
| `placeholders` | string[] | e.g. `['companyName','firstName','contactRole']` |
| `stage` | stage enum | Optional binding |
| `createdAt`, `updatedAt`, `createdBy` | | |

### `prospects/{id}/activities/{activityId}` (subcollection)

Append-only timeline. **Discriminated union** in TypeScript so adding a new
type fails the build at every consumer until handled.

```ts
type ActivityEntry =
  | { type: 'created';        payload: {};                                                          at: string; by: string }
  | { type: 'stage_change';   payload: { from: Stage; to: Stage };                                  at: string; by: string }
  | { type: 'note';           payload: { text: string };                                            at: string; by: string }
  | { type: 'email_drafted';  payload: { subject: string; snippet: string; templateId?: string };   at: string; by: string }
  | { type: 'email_sent';     payload: { subject: string; snippet: string; templateId?: string };   at: string; by: string }
  | { type: 'call' | 'meeting'; payload: { summary: string; durationMin?: number };                 at: string; by: string }
  | { type: 'follow_up';      payload: { dueAt: string; note?: string };                            at: string; by: string };
```

Helper `writeActivity<T extends ActivityEntry['type']>(...)` enforces correct
payload shape per type. Timeline renderer's switch is exhaustiveness-checked.

**Write pattern:** activities use awaited `addDoc()` (NOT
`addDocumentNonBlocking` — memory note: that helper swallows errors, which
would let "Actividad registrada" toasts lie). Same write also updates the
parent prospect's `last_activity_at` + `last_activity_type` in a batch.

## Pipeline stages

```
ACTIVE FUNNEL (kanban + Lista)
cold → contacted → discovery → proposal → negotiation
                                            ↓
CLOSED TRAY (collapsed below the active board)
              → closed_won
              → closed_lost
```

- **cold** — identified, not yet reached out
- **contacted** — first email/call sent (operator logged it)
- **discovery** — they replied, exploring fit
- **proposal** — formal proposal / pricing sent
- **negotiation** — back-and-forth on terms
- **closed_won** — signed; on transition prompt to link to `companies/{id}`
- **closed_lost** — terminal; requires `lostReason` enum + optional `lostNotes`

### Stage palette (funnel temperature)

| Stage | Column header | Card chip | Rationale |
|---|---|---|---|
| cold | slate-400 / `bg-slate-100` | slate on slate-50 | Cool, low-energy |
| contacted | sky-500 / `bg-sky-50` | sky on sky-50 | Light blue — first touch |
| discovery | indigo-500 / `bg-indigo-50` | indigo on indigo-50 | Deeper blue — engaged |
| proposal | violet-500 / `bg-violet-50` | violet on violet-50 | Approaching primary |
| negotiation | Vidana blue `--primary` / 8% tint | primary on primary/8 | Brand color = closest to win |
| closed_won | emerald-600 / emerald-50 | emerald on emerald-50 | Universal "done well" |
| closed_lost | zinc-500, no fill, name in `line-through opacity-60` | zinc on zinc-50 | Neutral — red is alarming for a normal outcome |

Always pair color with the stage **name text** (chip + label). Never rely on
color alone for state (a11y / color-blindness).

## UI surface

### Route: `/prospectos`

- Page-level guard: `isAdminRole(role)` redirect on miss
- Spanish naming, Spanish-MX UI

### Three top-level tabs

1. **Pipeline** (default on desktop) — 5 active stage columns + closed tray
   - **5 columns** (`cold | contacted | discovery | proposal | negotiation`)
     fit on a 14" MBA without horizontal scroll (≤ ~1400px wide)
   - **Closed tray** below the active board: two collapsed pill buttons
     ("Ganados (12)" / "Perdidos (8)"). Expanding shows a horizontal mini-list
     (NOT a kanban column). Closed states are history, not part of the active
     funnel.
   - **Stage change is button-first.** Each card has a `[Stage ▾]` `Popover`
     with the 5 active stages as a radio list, plus separated "Marcar como
     ganado" / "Marcar como perdido" actions that open the closing flows.
   - **Drag is Phase 2 polish, secondary.** Hover shows a 6px gripper on the
     left edge; drag is restricted to active-stage transitions only. Drag
     into the closed tray is disabled (tooltip: "Usa el menú del prospecto
     para cerrar"). With drag as secondary, **Phase 1 can ship without
     `@dnd-kit/core`** — Lista + Popover stage-change is a complete UX.

2. **Lista** (default on mobile <768px) — table view
   - Columns: company, location, stage, last contact, next action, source
   - Cursor-paginated at 50/page
   - Same `[Stage ▾]` Popover for stage changes (no drag in Lista)

3. **Plantillas** — template library
   - Create/edit/delete templates
   - Placeholder helper
   - "Compose for prospect X" flow — see Compose flow below

### Prospect card hierarchy (Pipeline + dashboard widget shared)

```
┌──────────────────────────────────┐
│ Soriana Monterrey         ⚡ 21d │   ← name (bold, 14-15px) + stale-chip RIGHT
│ Monterrey · Andrés                │   ← city · primary contact first-name
│                              [AI] │   ← corner glyph if addedVia=claude_code
└──────────────────────────────────┘
```

- **Glance 1 (bold):** company name, 1-line truncate
- **Glance 2 (12px muted):** city · primary contact first name
- **Glance 3 (right-aligned chip on name row, ONLY when stale):**
  - 0–6 days in stage: no chip
  - 7–13 days: neutral "5d"
  - 14+ days: amber "21d" with ⚡ icon
- **Corner glyph (top-right, 12px):** `Sparkles` only when
  `addedVia === 'claude_code'`. No tooltip; aria-label only.
- **Last-activity timestamp:** removed from card. Lives in detail sheet.
- **Source icon for manual:** removed. Default state, no signal needed.

This card composition is extracted into `<ProspectIdentity />` shared
across: kanban card, Lista row, detail sheet header, dashboard widget row.

### Prospect detail sheet (right-side `Sheet`, ~576px desktop, full-height bottom-`Sheet` mobile)

Mirrors the existing PR detail sheet pattern. Same `sm:max-w-xl` width as
`PurchaseRequestDetailSheet` — wider sheet kills the kanban context behind it.

- Header: `<ProspectIdentity>` + stage chip + archive button + kebab menu
- Tabs:
  - **Resumen** — company info, contacts, notes (markdown editor)
  - **Actividad** — timeline (see below)
  - **Correos** — outreach-log filter on activities + "Componer desde
    plantilla" button (opens Compose flow inline in the same sheet)
  - **AI Research** — only shown if `research` field exists. Renders
    summary + sources + generated-at. "Promover a notas" button per line
    to lift research bullets into operator's `notes` (one-way migration).

### Activity timeline visual

```
Hoy
  │
  ●  Email enviado · 14:22                     ← icon-tinted dot
  │  «Re: Propuesta corporate cafe»
  │
  ●  Llamada · 11:05 · 12 min
  │  Andrés escaló a director de RH

Ayer
  │
  ●  Cambio de etapa: contacted → discovery
```

- Vertical 1px line `bg-border`; 8px dots colored by activity type
- Date headers sticky inside the scroll area
  (`Hoy / Ayer / Esta semana / Abril 2026`)
- No left/right alternation (clever, hard to scan)
- Lucide icons by type: `Mail` / `Phone` / `Users` / `StickyNote` /
  `ArrowRight` (stage_change) / `Clock` (follow_up) / `Sparkles` (created)

### Quick-add activity (split-button + form)

Top of Actividad tab, sticky:

```
[+ Registrar actividad ▾]      [Próxima ⏰]
```

- Primary split-button. Body click → inline form for type=Note (most common).
- Caret reveals `DropdownMenu` with: Email enviado, Llamada, Reunión, Nota.
- Selected type swaps the inline form (subject + snippet for email,
  summary + duration for call/meeting, plain textarea for note).
- "Próxima acción" is a separate pill button — it's scheduling, not logging.

### Closed-stage flows

Triggered ONLY from the card kebab menu (or `[Stage ▾]` Popover's separated
actions), NEVER from drag.

- **Marcar como ganado** opens a `Dialog` with: "¿Cuál cliente es este?
  Vincula con una empresa existente o crea una nueva." Search field over
  `companies/`, `[Crear nueva empresa]` button. Confirm → `runTransaction`:
  set `stage='closed_won'`, `linkedCompanyId=<id>`, write `stage_change`
  activity, update `last_activity_at`. Cancel → no write.
- **Marcar como perdido** opens a `Sheet` (lighter than `Dialog` for what's
  often a quick decision) with: required reason picker (radio over the 7
  enum values) + optional notes textarea. Confirm → `runTransaction`:
  set `stage='closed_lost'`, `lostReason`, `lostNotes`, write activity.

### Concurrent-edit safety (transaction guard)

All stage changes — active and closed — write via `runTransaction`. The
transaction reads current `updatedAt` and compares against the value the
client started from. Mismatch → throw, toast "Otro usuario movió este
prospecto, refrescando" + refetch. With 2 users this fires rarely but
catches the moments that matter (closed_won races).

### Compose email flow (in-detail-sheet)

When operator clicks "Componer desde plantilla" in the Correos tab, the
sheet's body swaps to compose view (no separate modal):

1. `Select` of templates — stage-bound first, then all
2. Read-only rendered subject (1 line) + body (12 rows) with placeholders
   filled from prospect data
3. Pill bar above the body showing detected unfilled placeholders
   (`{{firstName}}` no encontrado), amber, dismissable per item
4. Sticky footer: `[Cancelar] [Copiar al portapapeles]` (Vidana blue primary)
5. On copy → `navigator.clipboard.writeText(subject + '\n\n' + body)` →
   toast "Copiado. Pega en tu correo." with secondary action
   "Marqué como enviado" that upgrades the auto-written `email_drafted`
   activity to `email_sent`

The dual-button toast eliminates the round-trip: operator copies, pastes
in their inbox, hits the toast confirm → `email_sent` recorded. No
ceremony, no second visit to the app to log it.

### Add prospect (web modal)

- Required: companyName, location.city
- Optional: website, industry, size, contacts[], initial notes
- On submit:
  1. Compute `companyNameNormalized` + `websiteNormalized`
  2. Run **fuzzy dedup**: top-3 Levenshtein-similar prospects (threshold ~0.85)
     OR exact `websiteNormalized` match. Show as "Posibles duplicados:" with
     "[Abrir]" actions per match. Operator confirms "Crear de todos modos"
     or picks an existing.
  3. Create at `stage: 'cold'`, `source: 'manual'`, `addedVia: 'web'`,
     `archived: false`, write `'created'` activity, set `last_activity_at`.

### Dashboard widget on `/selection`

```
┌────────────────────────────────────────────┐
│  Próximas acciones · Prospectos       (3) │
│  ──────────────────────────────────────── │
│  ⚡ Soriana             Seguimiento 3d    │
│  ⏰ Comercial Mexicana  Llamada hoy       │
│  ✉  Walmart            Email pendiente    │
│  ──────────────────────────────────────── │
│  Ver todas →                              │
└────────────────────────────────────────────┘
```

- 3–5 rows max. Compact list, not hero. Below existing `/selection` content.
- Each row: leading icon (action type) + company + due-state right-aligned
- Click row → `/prospectos?id=<id>` deep-linked, sheet pre-opened
- "Ver todas" only when count > rows shown
- Empty: "Todo al día. Sin pendientes hoy." (no CTA — that's the win state)

Surfaces:
- Prospects with `nextActionAt <= today`
- Cold prospects older than 14 days (stale-stage nudge)
- Contacted prospects with `last_activity_at` >7 days ago

### Empty states (one consistent pattern, matches `/order` portal-disabled)

```
┌──────────────────────────────┐
│         ◯  (Lucide icon)     │
│                               │
│      Aún no hay prospectos    │
│   Agrega tu primer prospecto  │
│   o pídeselo a Claude Code    │
│                               │
│         [+ Agregar]           │
└──────────────────────────────┘
```

Per state (Spanish-MX, sentence case):
- **Pipeline empty:** `Users` · "Aún no hay prospectos" · `[+ Agregar]`
- **Pipeline single in cold:** no full state — 4 ghost cards in cold +
  inline "Agrega más para ver el embudo"
- **Lista empty:** same as pipeline empty
- **Lista filtered to nothing:** `Search` · "Sin resultados para «{query}»" · `[Limpiar filtros]`
- **Plantillas empty:** `FileText` · "Crea tu primera plantilla" · "Ahorra reescribir el mismo correo cada vez" · `[+ Nueva plantilla]`
- **Detail · Actividad zero:** inline above quick-add: "Sin actividad registrada todavía"
- **Detail · sin AI Research:** tab not shown
- **Widget zero pendientes:** `CheckCircle2` (emerald) + "Todo al día"

### Loading states

Match the `skeleton-shimmer` class from `SkeletonCardGrid` (`/order/page.tsx:48`):

- Kanban: 5 column skeletons, each header bar + 3 card skeletons (`h-20 rounded-xl`)
- Lista: 8 row skeletons in a `Table` body
- Detail sheet: header renders immediately from the cached prospect doc;
  Actividad shows 4 row skeletons while the subcollection lazy-loads
- Tabs render their own skeletons independently

### Empty-state init-sensitivity probe (dev mode only)

On `/prospectos` first render in dev, fire one cheap `getDocs(collection('prospects'), limit(1))` without filters. If returns 0 → "Aún no hay prospectos" CTA. If >0 but the filtered query also returns 0 → render a small `<details>` debug hint in dev mode flagging "filtered query returned 0; check composite indexes." Catches the silent-empty class of bug from missing-index. Removed in production builds.

## AI-assisted research (Claude Code workflow)

Not a UI feature. Operator says to Claude in this terminal:

> "Add Tiendas Soriana as a prospect. They have a campus in Monterrey
> that needs a corporate cafeteria."

Claude:
1. Web search via WebFetch/WebSearch
2. Drafts the prospect doc with `source: 'ai_research'`,
   `addedVia: 'claude_code'`, `stage: 'cold'`
3. Runs the **same dedup check** as the web modal (shared logic)
4. Writes via service-account.json (existing pattern)
5. Populates `research` field with summary + sources + timestamp.
   Leaves `notes` empty for operator curation.
6. Outputs the new doc ID + deep link

Helper script: `scripts/research-prospect.ts`

```
npx tsx scripts/research-prospect.ts "Tiendas Soriana" \
  --website https://soriana.com \
  --location "Monterrey, NL"
```

Flags:
- `--update <prospectId>` — refresh `research` field only; never touches `notes`
- `--dry-run` — print, don't commit

### Shared dedup module

`src/lib/prospect-dedup.ts`:

```ts
export function normalizeCompanyName(s: string): string;
export function normalizeWebsite(s?: string): string | undefined;
export function findDuplicateCandidates(
  query: { nameNormalized: string; websiteNormalized?: string },
  fetchByNormalizedNameLike: (n: string) => Promise<Prospect[]>,  // top-N Levenshtein-similar
  fetchByExactWebsite: (w: string) => Promise<Prospect[]>,
): Promise<Prospect[]>;
```

The fetcher is injected: client uses Firestore web SDK; script uses
Admin SDK. Pure logic (normalization + Levenshtein + ranking) is shared.
Don't try to share the SDK calls — incompatible types.

## Firestore rules

```
match /prospects/{prospectId} {
  allow get, list: if isAdminLevel();
  allow create, update: if isAdminLevel();
  allow delete: if false;  // soft-archive only
}

match /prospects/{prospectId}/activities/{activityId} {
  allow get, list: if isAdminLevel();
  allow create: if isAdminLevel();
  allow update, delete: if false;  // audit integrity
}

match /emailTemplates/{templateId} {
  allow get, list: if isAdminLevel();
  allow create, update, delete: if isAdminLevel();
}
```

`isAdminLevel()` confirmed at `firestore.rules:44` covers
`admin/coo/finanzas/ceo/accionista`.

## Composite indexes

All lead with `archived ASC` so the always-applied `where('archived','==',false)` is the leading filter.

- `prospects` (`archived` ASC, `stage` ASC, `updatedAt` DESC) — kanban column ordering
- `prospects` (`archived` ASC, `stage` ASC, `last_activity_at` ASC) — dashboard widget "stale stage" queries
- `prospects` (`archived` ASC, `nextActionAt` ASC) — follow-up due-today widget
- `prospects` (`archived` ASC, `companyNameNormalized` ASC) — dedup check
- `prospects/{}/activities` (`at` DESC) — activity feed

## Performance budget

- `/prospectos` initial load: top-level prospects list only. Activity
  subcollections lazy-load on detail-sheet open.
- Lista: cursor-paginated 50/page.
- Pipeline: caps at 50 active per column; closed tray loads on demand.
- `@dnd-kit/core` (Phase 2 only) dynamically imported, Pipeline tab only.
  Verified post-build with `@next/bundle-analyzer` to confirm it doesn't
  leak into initial chunks.
- Email templates fetched once and cached per session.
- `last_activity_at` denorm avoids subcollection N+1 on kanban paint.

### Acceptance gate

- `/prospectos` TTI on 4G simulated: <2.5s
- Stage change via `[Stage ▾]` Popover: optimistic UI + transaction commit
  <500ms (subtle toast on conflict)
- Bundle delta from this feature on initial load: <30 KB gzipped
  (DnD lib lazy in Phase 2, doesn't count)

## Implementation phases

### Phase 1 — data model + Lista CRUD + activity log + dedup (CC: ~0.5 day)

- Types in `src/lib/types.ts` (Prospect, EmailTemplate, ActivityEntry as
  discriminated union)
- `src/lib/prospect-dedup.ts` shared module (normalize + Levenshtein top-N)
- Firestore rules + composite indexes (5 of them — declared upfront so no
  silent-empty bugs later)
- `/prospectos` route shell with Lista view (simplest first)
- Add prospect modal with fuzzy dedup
- Prospect detail sheet (Resumen + Actividad tabs)
- Activity log entry on create + `last_activity_at` denorm
- `[Stage ▾]` Popover for stage changes (transaction-guarded)
- Quick-add activity split-button + inline form (call/meeting/note/email)
- "Marcar como ganado" / "Marcar como perdido" flows (Dialog + Sheet)
- `<ProspectIdentity />` shared component
- Empty + loading states matching the `/order` pattern
- Dev-mode init-sensitivity probe

**Phase 1 ships a complete UX without `@dnd-kit/core`.** If we never
ship Phase 2, the feature still works.

**Acceptance:**
- Add a prospect with location in <60s
- Fuzzy dedup catches "Soriana SA de CV" near "Soriana"
- `[Stage ▾]` change writes a `stage_change` activity + updates `last_activity_at` atomically
- Concurrent stage change (two tabs) → losing tab gets toast + refetch, no silent overwrite
- Mark as ganado → linked tenant doc selected/created, `linkedCompanyId` set
- Mark as perdido → reason picker enforced

### Phase 2 — Kanban view + drag-drop polish (CC: ~0.5 day)

- Pipeline tab with **5 active columns + collapsed closed tray**
- `@dnd-kit/core` install + dynamic import (verify bundle delta with
  bundle-analyzer)
- Drag handle on card left edge (visible on hover)
- Drag restricted to active stages only; drag into closed tray disabled
- Drop → `runTransaction` with `updatedAt` check (same pattern as Popover)

**Acceptance:**
- Drag works on all 5 active columns
- Drag into closed tray is blocked with tooltip
- `@dnd-kit/core` does NOT appear in initial bundle (build analyzer proof)

### Phase 3 — Plantillas library + compose flow (CC: ~0.5 day)

- `emailTemplates` collection + Plantillas tab CRUD
- Compose flow inside detail sheet (not a new modal)
- Placeholder rendering with unfilled-pill bar
- "Copiar al portapapeles" + dual-button toast (copy + later upgrade
  `email_drafted` → `email_sent`)

**Acceptance:**
- Compose template → render with prospect data → copy → toast appears
- Toast "Marqué como enviado" upgrades the activity in place

### Phase 4 — AI research script (CC: ~0.5 day)

- `scripts/research-prospect.ts` with WebFetch/WebSearch + Admin SDK
- Imports shared dedup module (with admin-SDK fetcher)
- Populates `research` field, leaves `notes` empty
- Output deep-link URL

**Acceptance:**
- `npx tsx scripts/research-prospect.ts "Some Company"` → doc appears at
  deep link in <30s
- Re-run with `--update <id>` → only `research` field changes
- Script-level dedup catches duplicates across runs

### Phase 5 — dashboard widget + polish + tests (CC: ~0.5 day)

- "Próximas acciones" widget on `/selection`
- Mobile-responsive: Lista default <768px; Pipeline becomes Tabs-per-stage
  swipe pattern
- Sidebar nav entry
- Rules unit tests in `tests/rules/test.mjs`:
  - Customer / operations / unauthenticated → all access denied
  - Admin can CRUD prospects + activities (create only on activities,
    update/delete denied)
  - COO/CEO/Finanzas/Accionista → at least one positive test each
  - emailTemplates: admin CRUD allowed, customer denied
- E2E smoke: add → drag → log → archive

**Acceptance:**
- Rules tests pass (admin/non-admin/unauth separation)
- Dashboard widget surfaces overdue follow-ups + stale-stage nudges
- Lint + typecheck + build clean
- iOS Capacitor wrapper still loads /prospectos correctly

**Total: ~2.5 CC days.**

## Mobile

- iOS Capacitor wrapper points at `vidana.com.mx`. `/prospectos` renders the
  same as web.
- Default tab on mobile: **Lista**. Pipeline is secondary on small screens.
- Pipeline on mobile uses `Tabs`-per-stage (one stage visible, swipe between)
  instead of horizontal-scrolling 5 columns at 320px width.
- Detail sheet on mobile: full-height bottom-`Sheet`, slide-up.

## Acceptance criteria (whole feature)

- [ ] Add a prospect manually with all required fields (incl. location) in <60s
- [ ] Fuzzy dedup surfaces top-3 Levenshtein-similar matches + exact-website match
- [ ] `[Stage ▾]` Popover changes stage with transaction guard; conflicts surface as toast
- [ ] Drag-drop (Phase 2) works on active stages only; closed tray disabled with tooltip
- [ ] Mark-as-ganado prompts to link to `companies/{id}` (existing or new)
- [ ] Mark-as-perdido enforces required `lostReason` enum
- [ ] Compose-from-template renders placeholders, copies to clipboard, toast lets operator confirm sent
- [ ] Quick-add activity buttons (split-button + inline form) write correct discriminated-union activities
- [ ] `last_activity_at` denorm updates atomically with each new activity
- [ ] Claude runs `scripts/research-prospect.ts "Some Company"` → doc appears in app within 30s, dedup honored
- [ ] Dashboard widget shows ≤5 prospects with overdue / stale signals; row click deep-links to detail sheet
- [ ] Firestore rules unit tests pass for admin / coo / finanzas / ceo / accionista / customer / operations / unauth
- [ ] No regressions to existing tenant data flows (separate collection)
- [ ] App Hosting build passes (lint clean, types clean, bundle delta <30 KB initial)
- [ ] `/prospectos` TTI <2.5s on 4G simulated
- [ ] Mobile: Lista default <768px; Pipeline Tabs-per-stage works at 320px
