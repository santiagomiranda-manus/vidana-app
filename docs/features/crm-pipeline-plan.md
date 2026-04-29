# CRM Prospect Pipeline — Plan (v2)

**Status:** revised after dual-voice review (2026-04-29). Email send removed.
**Author:** Santiago + Claude
**Branch:** main

## Revision history

- **v1 (2026-04-29):** original draft with `sendProspectEmail` Cloud Function via Resend.
- **v2 (2026-04-29):** removed email send. CEO/Codex review flagged real deliverability risk to existing transactional mail (PO confirmations, invoices) and Mexican LFPDPPP exposure. Both moot once we don't programmatically send sales emails. Email goes through operator's real inbox; in-app surface becomes a copy-paste template library + manual outreach log. Other dual-voice findings (dedup, closed-won linking) folded in.

## Goal

An internal sales pipeline section for Vidana's prospect-to-client funnel.
Track prospective client companies through stages (cold → contacted →
discovery → proposal → negotiation → closed_won / closed_lost), compose
outreach drafts from a template library, log every outreach action manually,
and let Claude Code add prospects directly via a research workflow that
writes to Firestore.

The pipeline lives entirely separate from the multi-tenant client data.
When a prospect signs, the operator is prompted to either link to an
existing tenant `companies/{id}` or create a new one — preserving funnel
attribution.

## Non-goals

- **In-app email sending.** Operator composes drafts in-app, copies to
  Gmail/Outlook, sends from their real inbox. No Resend integration for
  sales mail. Eliminates deliverability risk to existing transactional
  flows and removes LFPDPPP/PROFECO outreach exposure.
- **Reply tracking.** Replies land in operator's real inbox. Logged
  manually as activity entries.
- **AI inside the app.** AI research happens via Claude Code in this
  terminal (`scripts/research-prospect.ts`). No Genkit-in-app flow.
- **Multi-tenant scoping.** Top-level `prospects/` collection.
- **Multi-user collaboration.** Just Santiago + Andrés. No assignment.
- **Lead-gen automation.** No scraping, no LinkedIn / Apollo / Clearbit.
- **Public surface.** Internal only. Admin-level gated.

## Users

- Santiago and Andrés (both `admin` role).
- Gate: `isAdminRole()` (admits admin/coo/finanzas/ceo/accionista per
  CLAUDE.md convention).

## Data model

### `prospects/{prospectId}` (top-level)

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | auto | Firestore doc ID |
| `companyName` | string | ✓ | |
| `companyNameNormalized` | string | ✓ | Lowercase, accent-stripped, whitespace-collapsed. Used for dedup check on create. |
| `location` | `{ city: string, state?: string, country?: string }` | ✓ | `country` defaults to `"MX"`. City is operator-typed. |
| `industry` | string | | Free text |
| `website` | string | | URL. Normalized (lowercase, trailing slash stripped) for dedup. |
| `size` | enum `'<50' \| '50-200' \| '200-1000' \| '1000+'` | | |
| `stage` | enum (see Pipeline) | ✓ | Default `'cold'` |
| `contacts` | `{ name, role, email?, phone? }[]` | | Empty array OK |
| `notes` | string (markdown) | | Operator-curated. Distinct from research output. |
| `research` | `{ summary, sources: string[], generatedAt, generatedBy }` | | Set by AI research script only. UI shows it in a separate tab. |
| `nextActionAt` | ISO string | | For follow-up surfacing |
| `lostReason` | enum `'price' \| 'fit' \| 'budget' \| 'no_response' \| 'competitor' \| 'timing' \| 'other'` | required if `stage === 'closed_lost'` | For funnel analytics |
| `lostNotes` | string | | Optional free-text detail when `closed_lost` |
| `linkedCompanyId` | string | | Set on `closed_won` — points to `companies/{id}` so funnel attribution survives onboarding. |
| `source` | enum `'manual' \| 'ai_research'` | ✓ | |
| `addedVia` | enum `'web' \| 'claude_code'` | ✓ | Distinguishes a manual web add by Santiago from a Claude Code script add. Audit trail. |
| `archived` | boolean | | Soft-delete flag (default false) |
| `createdAt`, `updatedAt` | ISO strings | ✓ | |
| `createdBy` | uid \| `'service_account'` | ✓ | |

### `emailTemplates/{templateId}` (top-level)

Copy-paste library — operator composes here, copies to real inbox.

| Field | Type | Notes |
|---|---|---|
| `name` | string | |
| `subject` | string | Supports `{{placeholder}}` |
| `body` | string | Supports `{{placeholder}}`, plain text or HTML-as-markdown |
| `placeholders` | string[] | e.g. `['companyName','firstName','contactRole']` |
| `stage` | stage enum | Optional binding: filter templates by stage in compose flow |
| `createdAt`, `updatedAt`, `createdBy` | | |

### `prospects/{id}/activities/{activityId}` (subcollection)

Append-only timeline. Single source of truth for outreach history.

| Field | Type | Notes |
|---|---|---|
| `type` | enum `'created' \| 'stage_change' \| 'note' \| 'email_drafted' \| 'email_sent' \| 'call' \| 'meeting' \| 'follow_up'` | |
| `payload` | object | Shape varies by type. For `email_sent`: `{ subject, snippet, templateId? }`. For `stage_change`: `{ from, to }`. For `call`/`meeting`: `{ summary, durationMin? }`. For `follow_up`: `{ dueAt, note }`. |
| `at` | ISO | |
| `by` | uid \| `'service_account'` | |

Operator clicks "Logged email sent" / "Logged call" / "Add note" buttons in
the detail sheet. Each writes one of these. No automatic logging.

## Pipeline stages

```
cold → contacted → discovery → proposal → negotiation → closed_won
                                                       ↘ closed_lost
```

- **cold** — identified, not yet reached out
- **contacted** — first email/call sent (operator logged it)
- **discovery** — they replied, exploring fit
- **proposal** — formal proposal / pricing sent
- **negotiation** — back-and-forth on terms
- **closed_won** — signed; on stage change, prompt to link to a
  tenant `companies/{id}` doc (existing or new)
- **closed_lost** — terminal; requires `lostReason` (enum) + accepts
  optional `lostNotes` (free text)

## UI surface

### Route: `/prospectos`

- Page-level guard: `isAdminRole(role)` redirect on miss
- Spanish naming, consistent with other routes

### Three top-level tabs

1. **Pipeline** (default? — see open question) — kanban board, one column
   per stage
   - Card: company name, primary contact name, location chip,
     days-in-stage badge, last-activity timestamp, source icon
   - Drag-drop to change stage → writes `stage_change` activity
   - On drop into `closed_won` → opens link-to-tenant prompt before
     committing
   - On drop into `closed_lost` → opens reason-picker modal
     (enum + optional notes) before committing
   - Closed columns collapsible
2. **Lista** — table view with sort/filter
   - Columns: company, location, stage, last contact, next action, source
   - Cursor-paginated at 50/page
   - Faster for bulk triage
3. **Plantillas** — email template library (copy-paste workflow)
   - Create/edit/delete templates
   - Placeholder helper showing available substitutions
   - "Compose for prospect X" flow: pick template → preview with
     prospect data filled in → "Copiar al portapapeles" → paste in
     real Gmail/Outlook
   - On copy → optionally writes `email_drafted` activity (with
     subject snippet) — operator can later upgrade to `email_sent`
     when they actually send

### Prospect detail sheet (right-side drawer)

Mirrors the existing PR detail sheet pattern.

- Header: company name + stage badge + location chip + archive button
- Tabs:
  - **Resumen** — company info, contacts, notes (markdown editor)
  - **Actividad** — activity timeline + quick-add buttons:
    `[+ Email enviado] [+ Llamada] [+ Reunión] [+ Nota] [+ Próxima acción]`
  - **Correos** — outreach log filtered to `email_drafted` / `email_sent`
    activities + "Componer desde plantilla" button (opens Plantillas
    flow scoped to this prospect)
  - **AI Research** — only shown if `research` field exists. Renders
    summary + sources + generated-at. "Editar a notas" button to
    promote selected research lines into the operator's `notes`.

### Add prospect modal

- Required: companyName, location.city
- Optional: website, industry, size, contacts[], initial notes
- On submit:
  1. Compute `companyNameNormalized` and check for an existing prospect
     with the same normalized name OR same `website`. If found → show
     "Posible duplicado: <existing name> [Abrir]" and require operator
     to confirm "Crear de todos modos" or pick the existing.
  2. Create at `stage: 'cold'`, `source: 'manual'`, `addedVia: 'web'`,
     write a `'created'` activity.

### Dashboard widget (`/selection`)

"Próximas acciones" — surfaces:
- Prospects with `nextActionAt <= today`
- Prospects in `cold` stage older than 14 days (nudge to act)
- Prospects in `contacted` stage with no activity in 7 days (follow-up due)

Tap a row → opens `/prospectos?id=<id>` deep-linked to the detail sheet.

## AI-assisted research (Claude Code workflow)

**Not a UI feature.** Operator says to Claude in this terminal:

> "Add Tiendas Soriana as a prospect. They have a campus in Monterrey
> that needs a corporate cafeteria."

Claude:
1. Web search via WebFetch/WebSearch for company info, recent news,
   possible decision-maker contacts
2. Drafts the prospect doc with `source: 'ai_research'`,
   `addedVia: 'claude_code'`, `stage: 'cold'`,
   `location: { city: 'Monterrey', state: 'Nuevo León', country: 'MX' }`
3. **Runs the dedup check** — same normalized-name / website check the
   web add does. If duplicate, surfaces it and asks operator to confirm.
4. Writes to Firestore via `service-account.json`
5. Populates the `research` field with summary + sources + timestamp.
   Leaves `notes` empty for the operator to curate later.
6. Outputs the new Firestore doc ID + a deep link
   (`https://vidana.com.mx/prospectos?id=<id>`)

Helper script: `scripts/research-prospect.ts`

```
npx tsx scripts/research-prospect.ts "Tiendas Soriana" \
  --website https://soriana.com \
  --location "Monterrey, NL"
```

Optional flags:
- `--update <prospectId>` — re-research and update an existing prospect's `research` field (never touches operator-curated `notes`)
- `--dry-run` — print what would be written, don't commit

## Firestore rules

```
match /prospects/{prospectId} {
  allow get, list: if isAdminRole();
  allow create, update: if isAdminRole();
  allow delete: if false;  // soft-archive only
}

match /prospects/{prospectId}/activities/{activityId} {
  allow get, list: if isAdminRole();
  allow create: if isAdminRole();
  allow update, delete: if false;  // audit integrity
}

match /emailTemplates/{templateId} {
  allow get, list: if isAdminRole();
  allow create, update, delete: if isAdminRole();
}
```

`isAdminRole()` reuses existing helper covering `admin/coo/finanzas/ceo/accionista`.

## Composite indexes

- `prospects` (`archived` ASC, `stage` ASC, `updatedAt` DESC) — kanban column ordering
- `prospects` (`archived` ASC, `nextActionAt` ASC) — follow-up widget query
- `prospects` (`archived` ASC, `companyNameNormalized` ASC) — dedup check
- `prospects/{}/activities` (`at` DESC) — activity feed

## Performance budget

- `/prospectos` initial load: only top-level prospects list. Activity subcollections lazy-load on detail-sheet open.
- Lista: cursor-paginated at 50/page.
- Pipeline: caps at 50 active (non-closed) per column; closed columns load on demand.
- `@dnd-kit/core` dynamically imported only on Pipeline tab.
- Email templates fetched once and cached per session.

### Acceptance gate

- `/prospectos` TTI on 4G simulated: <2.5s
- Adding/dragging a prospect: optimistic UI; round-trip <500ms visible only as a subtle toast
- Bundle delta on initial load: <30 KB gzipped (DnD lib lazy-loaded, not counted)

## Implementation phases

### Phase 1 — data model + manual CRUD + dedup (CC: ~0.5 day)

- Types in `src/lib/types.ts` (Prospect, EmailTemplate, ActivityEntry)
- Firestore rules + composite indexes
- `/prospectos` route shell with Lista view (the simplest view first)
- Add prospect modal with dedup check
- Prospect detail sheet (Resumen + Actividad tabs)
- Activity log entry on create

**Acceptance:** Santiago can add a prospect with location in <60s. Dedup
catches obvious duplicates. Activity timeline shows the `'created'` event.

### Phase 2 — kanban + drag-drop + closed-stage prompts (CC: ~0.5 day)

- Pipeline tab with kanban board
- `@dnd-kit/core` install + lazy import
- Stage-change writes activity entry
- Drop into `closed_won` → link-to-tenant modal
- Drop into `closed_lost` → reason-picker modal

**Acceptance:** drag prospect "cold" → "contacted" → activity log shows
stage_change. Drag to closed_won → modal blocks until tenant linked or
explicitly skipped.

### Phase 3 — Plantillas library + outreach log (CC: ~0.5 day)

- `emailTemplates` collection + Plantillas tab CRUD
- Compose modal with template picker + placeholder rendering
- "Copiar al portapapeles" button writes optional `email_drafted` activity
- Quick-add buttons in Actividad tab (`Email enviado`, `Llamada`,
  `Reunión`, `Nota`, `Próxima acción`)

**Acceptance:** compose template → render with prospect data → copy →
activity log records it. Manual quick-adds work.

### Phase 4 — AI research script (CC: ~0.5 day)

- `scripts/research-prospect.ts` with WebFetch/WebSearch + service-account write
- Dedup check shared with the in-app add modal
- `research` field populated, `notes` left empty
- Output deep-link URL

**Acceptance:** Claude runs `npx tsx scripts/research-prospect.ts "Some Company"` and the doc appears at the deep link in <30s. Re-running with `--update <id>` refreshes only the `research` field.

### Phase 5 — dashboard widget + polish (CC: ~0.5 day)

- "Próximas acciones" widget on `/selection`
- Empty states, loading skeletons
- Sidebar nav entry
- Mobile-responsive kanban (horizontal scroll fallback)
- Rules unit tests in `tests/rules/` for prospects + activities
- E2E smoke: add prospect → drag stages → log activity → archive

**Acceptance:** rules tests pass for admin + non-admin separation. Lint
clean. Build clean. Dashboard widget surfaces prospects with overdue
follow-ups.

**Total: ~2.5 CC days** (was 3.5 in v1; no email infra to build).

## Open question (one)

**Pipeline-as-default vs Lista-as-default?**
- Subagent flagged kanban-first is wrong for 2-person teams; "what do I need to do today" matters more than at-a-glance WIP.
- I lean: keep Pipeline as default for visual reasons (you said "very visual"), but make the dashboard widget the actual landing — it shows what to do today *before* you even open `/prospectos`.
- Counter-argument: if widget on `/selection` already surfaces priorities, Pipeline-default at `/prospectos` is fine — it's the secondary view by then.

I'll go with **Pipeline default + dashboard widget on `/selection`** unless you push back.

## Acceptance criteria (whole feature)

- [ ] Add a prospect manually with all required fields (incl. location) in <60s
- [ ] Dedup check fires on create with normalized-name OR website match
- [ ] Drag a prospect across stages with one mouse interaction; activity logged
- [ ] On `closed_won` drag, link-to-tenant prompt appears before commit
- [ ] On `closed_lost` drag, reason-picker enforces required enum
- [ ] Compose a template in Plantillas; render placeholders with prospect data; copy to clipboard works
- [ ] Quick-add activity buttons in detail sheet write correct entries
- [ ] Claude runs `scripts/research-prospect.ts "Some Company"` → doc appears in app within 30s, dedup check honored
- [ ] Dashboard widget on `/selection` shows prospects with `nextActionAt <= today` + stale-stage nudges
- [ ] Firestore rules unit tests pass for admin + non-admin separation
- [ ] No regressions to existing tenant data flows (separate collection)
- [ ] App Hosting build passes (lint clean, types clean)
- [ ] `/prospectos` TTI <2.5s on 4G simulated
