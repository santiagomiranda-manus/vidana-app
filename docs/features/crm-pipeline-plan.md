# CRM Prospect Pipeline — Plan

**Status:** draft pending /autoplan review
**Author:** Santiago + Claude
**Date:** 2026-04-29
**Branch:** main

## Goal

An internal sales pipeline section for Vidana's prospect-to-client funnel.
Track prospective client companies through stages (cold → contacted →
discovery → proposal → negotiation → closed-won / closed-lost), compose and
send outreach emails through the existing Resend integration, and let Claude
Code add prospects directly via a research workflow that writes to Firestore.

The pipeline lives entirely separate from the multi-tenant client data. When
a prospect signs, they get manually onboarded into the existing tenant flow;
the prospect doc is marked `closed_won` and stays in the CRM as history.

## Non-goals

- **Multi-tenant scoping.** Prospects are Vidana-internal. Top-level
  `prospects/` collection, not `companies/{cid}/prospects/`.
- **Public-facing surface.** Internal only. Admin-gated.
- **Multi-user collaboration.** Just Santiago + Andrés. No assignment, no
  @mentions, no realtime cursors. Anyone with admin role can edit anything.
- **Lead-gen automation.** No scraping, no LinkedIn / Apollo / Clearbit
  integration. Manual entry + Claude-Code-driven research only.
- **Reply tracking / threading.** Replies land in Santiago's real inbox.
  Operator manually logs replies as activity entries.
- **Auto-graduate to tenant.** When a prospect closes won, onboarding to
  the multi-tenant client model is a separate manual step.

## Users

- Santiago and Andrés (both `admin` role).
- Other admins inherit access; non-admins blocked at the rules layer + the
  page-level role gate.

## Data model

### `prospects/{prospectId}` (top-level)

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | auto | Firestore doc ID |
| `companyName` | string | ✓ | |
| `location` | `{ city: string, state?: string, country?: string }` | ✓ | `country` defaults to `"MX"`. City is operator-typed (no enum yet — flexibility > consistency for now). |
| `industry` | string | | Free text initially; consider enum later |
| `website` | string | | URL |
| `size` | enum `'<50' \| '50-200' \| '200-1000' \| '1000+'` | | |
| `stage` | enum (see Pipeline below) | ✓ | Default `'cold'` |
| `contacts` | `{ name, role, email?, phone? }[]` | | Empty array OK |
| `notes` | string (markdown) | | |
| `nextActionAt` | ISO string | | For follow-up surfacing |
| `lostReason` | enum `'price' \| 'fit' \| 'budget' \| 'no_response' \| 'competitor' \| 'timing' \| 'other'` | required when `stage === 'closed_lost'` | For funnel analytics |
| `lostNotes` | string | | Optional free-text detail when stage is `closed_lost` |
| `source` | enum `'manual' \| 'ai_research'` | ✓ | |
| `archived` | boolean | | Soft-delete flag (default false) |
| `createdAt`, `updatedAt` | ISO strings | ✓ | |
| `createdBy` | uid | ✓ | |

### `emailTemplates/{templateId}` (top-level)

| Field | Type | Notes |
|---|---|---|
| `name` | string | |
| `subject` | string | Supports `{{placeholder}}` |
| `body` | string | Supports `{{placeholder}}`, HTML |
| `placeholders` | string[] | e.g. `['companyName','firstName']` |
| `stage` | stage enum | Optional binding to a pipeline stage |
| `createdAt`, `updatedAt`, `createdBy` | | |

### `prospects/{id}/emails/{emailId}` (subcollection)

Sent emails. Append-only audit log (no update, no delete).

| Field | Type | Notes |
|---|---|---|
| `templateId` | string | Optional ref to template |
| `to` | string | |
| `subject`, `body` | string | Rendered (placeholders resolved) |
| `sentAt` | ISO | |
| `sentBy` | uid | |
| `resendId` | string | Resend message ID for traceability |

### `prospects/{id}/activities/{activityId}` (subcollection)

Append-only timeline. No update, no delete.

| Field | Type | Notes |
|---|---|---|
| `type` | enum `'stage_change' \| 'note' \| 'email_sent' \| 'meeting' \| 'call' \| 'created'` | |
| `payload` | object | Shape varies by type |
| `at` | ISO | |
| `by` | uid | |

## Pipeline stages

```
cold → contacted → discovery → proposal → negotiation → closed_won
                                                       ↘ closed_lost
```

- **cold** — identified, not yet reached out
- **contacted** — first email/call sent, no response yet
- **discovery** — they replied, exploring fit (call scheduled or had)
- **proposal** — formal proposal / pricing sent
- **negotiation** — back-and-forth on terms
- **closed_won** — signed
- **closed_lost** — terminal; requires `lostReason` (enum) and accepts optional `lostNotes` (free text)

## UI surface

### Route: `/prospectos`

- Spanish naming, consistent with the rest of the app
- Page-level guard: `isAdminRole(role)` redirect on miss

### Three top-level tabs:

1. **Pipeline** (default) — Kanban board, one column per stage
   - Card shows: company name, primary contact name, location chip, days-in-stage badge, last-activity timestamp
   - Drag-drop to change stage (writes a `stage_change` activity)
   - "Closed" stages collapsible
2. **Lista** — Table view with sort + filter
   - Columns: company, location, stage, last contact, next action, owner
   - Faster for bulk triage and search
3. **Plantillas** — Email template library
   - Create/edit/delete templates
   - Placeholder helper showing available substitutions

### Prospect detail sheet (right-side drawer, mirrors existing PR detail sheet pattern)

- Header: company name + stage badge + location chip + archive button
- Tabs:
  - **Resumen** — company info, contacts, notes (markdown editor)
  - **Actividad** — activity timeline
  - **Correos** — sent emails + "Componer correo" button
  - **AI Research** — only shown if `source === 'ai_research'`; raw research output, sources, "Edit" to clean up

### Compose email modal

- Pick template (or blank)
- `to` field auto-suggests prospect contacts
- Subject + body render `{{placeholders}}` from prospect data
- "Enviar" → Cloud Function → Resend → writes to `prospects/{id}/emails/`
- Activity log entry created automatically

### Add prospect modal

- Required: companyName, location (city)
- Optional: website, industry, size, contacts[], initial notes
- Submit → creates prospect at `stage: 'cold'`, `source: 'manual'`, writes a `'created'` activity

## Email send flow

New Cloud Function: `sendProspectEmail`

- HTTPS callable
- Auth: requires `isAdminRole()` (admits admin/coo/finanzas/ceo/accionista per existing convention)
- Input: `{ prospectId, to, subject, body, templateId? }`
- Sends via Resend from `ventas@vidana.com.mx` (new sender on the existing
  verified `vidana.com.mx` domain — Resend bills by volume, not sender, so
  this is zero marginal cost). Falls back to `hola@vidana.com.mx` if the
  `ventas@` sender isn't yet verified at deploy time.
- Writes to `prospects/{id}/emails/{newId}` with `resendId`
- Writes activity log `email_sent`
- Reuses the existing Resend secret `RESEND_API_KEY`

No reply tracking, no unsubscribe footer (B2B cold outreach, low volume,
not subject to mass-mail compliance — but legal team should confirm before
real send if any are EU/EEA companies).

## AI-assisted research (Claude Code workflow)

**Not a UI feature.** This is a fast-path for the operator to add prospects
discovered while talking to Claude:

> "Claude, add Tiendas Soriana as a prospect. They have a campus in Monterrey
> that needs a corporate cafeteria."

Claude:
1. Web search via WebFetch/WebSearch for company info, recent news, possible
   contacts
2. Drafts the prospect doc with `source: 'ai_research'`, `stage: 'cold'`,
   `location: { city: 'Monterrey', state: 'Nuevo León', country: 'MX' }`
3. Writes via service-account.json (existing pattern from scripts/ingest/)
4. Drops sources + reasoning in the `notes` field for operator review
5. Outputs the new Firestore doc ID so operator can open
   `/prospectos?id=<id>` in the app

Helper script: `scripts/research-prospect.ts`

```
npx tsx scripts/research-prospect.ts "Tiendas Soriana" --website https://soriana.com --location "Monterrey, NL"
```

Optional flags:
- `--update <prospectId>` — re-research an existing prospect
- `--dry-run` — print what would be written, don't commit

## Firestore rules

```
match /prospects/{prospectId} {
  allow get, list: if isAdminRole();
  allow create, update: if isAdminRole();
  allow delete: if false;  // soft-archive only
}

match /prospects/{prospectId}/emails/{emailId} {
  allow get, list: if isAdminRole();
  allow create, update, delete: if false;  // Cloud Function only (Admin SDK bypass)
}

match /prospects/{prospectId}/activities/{activityId} {
  allow get, list: if isAdminRole();
  allow create: if isAdminRole();  // direct from client OK for stage-change/note
  allow update, delete: if false;  // audit integrity
}

match /emailTemplates/{templateId} {
  allow get, list: if isAdminRole();
  allow create, update, delete: if isAdminRole();
}
```

`isAdminRole()` reuses the existing helper that covers `'admin'` plus the
admin-level set (`coo`, `finanzas`, `ceo`, `accionista`) per CLAUDE.md.

## Composite indexes

- `prospects` (`stage` ASC, `updatedAt` DESC) — kanban column ordering
- `prospects` (`archived` ASC, `nextActionAt` ASC) — follow-up surfacing
- `prospects/{}/emails` (`sentAt` DESC)
- `prospects/{}/activities` (`at` DESC)

## Implementation phases

### Phase 1 — data model + manual CRUD (CC: ~1 day)

- Types in `src/lib/types.ts`
- Firestore rules + composite indexes
- `/prospectos` route with Lista view + add/edit prospect form
- Prospect detail sheet (Resumen + Actividad tabs only)
- No kanban, no emails, no AI yet

**Acceptance:** Santiago can add a prospect manually with all required
fields in under 60s. Activity log records the `'created'` event.

### Phase 2 — kanban view + drag-drop stage changes (CC: ~0.5 day)

- Pipeline tab with kanban board
- Drag-drop using `@dnd-kit/core` (lightweight, accessible) — install if not
  present
- Stage-change writes activity entry

**Acceptance:** drag a card from "cold" to "contacted" → activity log shows
`stage_change` with `from`/`to`, kanban re-renders.

### Phase 3 — email templates + send (CC: ~1 day)

- `emailTemplates` collection + Plantillas tab CRUD
- `sendProspectEmail` Cloud Function (mirror `sendInvoiceEmail`)
- Compose modal with template picker + placeholder rendering
- Sent email surfaces in detail sheet's Correos tab

**Acceptance:** compose + send an email to a real address. Email arrives.
Sent record appears in the timeline. Resend message ID stored.

### Phase 4 — AI research script (CC: ~0.5 day)

- `scripts/research-prospect.ts`
- WebFetch + WebSearch tooling for company research
- Service-account write
- Output the doc ID + a deep link

**Acceptance:** Claude can run the script with a company name and have the
prospect show up in the app within 30s.

### Phase 5 — polish (CC: ~0.5 day)

- Empty states, loading skeletons
- Sidebar nav entry
- "Próxima acción hoy" widget on the /prospectos landing
- Mobile-responsive kanban (horizontal scroll fallback)

## Decisions locked in (2026-04-29)

1. **Sender:** `ventas@vidana.com.mx` (new sender on existing verified
   `vidana.com.mx` domain; zero marginal Resend cost). Fallback `hola@`.
2. **Role gate:** `isAdminRole()` — admits `admin/coo/finanzas/ceo/accionista`.
3. **Lost reason:** hybrid — required enum + optional free-text `lostNotes`.
4. **Drag-drop library:** `@dnd-kit/core`. Lightweight, a11y-correct, lazy
   loaded so the kanban dep stays out of the initial bundle.
5. **Follow-up surfacing:** widget on `/selection` dashboard ("Próximas
   acciones") + same data scoped inside `/prospectos`.

## Performance budget

The user explicitly called out load time. To keep `/prospectos` snappy with a
growing prospect list:

- Initial page load fetches ONLY the prospects list (top-level docs, no
  subcollections). Detail-sheet subcollections (`emails`, `activities`) are
  lazy-fetched on tab open.
- Lista view paginates at 50 prospects/page (cursor-based).
- Pipeline (kanban) view also caps at 50 active (non-closed) per column;
  closed columns load on demand.
- `@dnd-kit` is dynamically imported only on the Pipeline tab.
- Email templates fetched once and cached per session.
- Composite indexes declared upfront (no silent empty-result bugs from
  missing indexes — see project memory).

## Performance acceptance gate

- `/prospectos` Time-To-Interactive on 4G simulated network: <2.5s
- Adding/dragging a prospect: optimistic UI; Firestore round-trip <500ms
  visible to user only as a subtle toast
- Bundle delta from this feature on initial load: <30 KB gzipped
  (DnD lib lazy-loaded, doesn't count)

## Acceptance criteria (whole feature)

- [ ] Add a prospect manually (all required fields including location) in <60s
- [ ] Drag a prospect across stages with one mouse interaction; activity logged
- [ ] Compose + send an email through the new section; recipient receives it
- [ ] Claude runs `scripts/research-prospect.ts "Some Company"` and the doc
      appears in the app within 30s
- [ ] Firestore rules unit tests pass for admin + non-admin separation
- [ ] No regressions to existing tenant data flows (separate collection)
- [ ] App Hosting build passes (lint clean, types clean)
