# /compras — Multi-Level Purchase Order Approval System

**Date:** 2026-04-07
**Status:** Approved for implementation

---

## Overview

A standalone procurement module at `/compras` that handles company-wide purchase requests through a sequential 4-step approval chain: Cafetería Responsible → COO → Finance → CEO → Shareholders (unanimous). Every purchase, regardless of amount, goes through the full chain. Email notifications fire at every status transition and reminder emails are sent on Day 1, 2, and 5 if an approver has not acted.

This module is entirely separate from the existing `/inventario` purchase orders (which are scoped to ingredient stock management). It covers all purchase categories: supplies, equipment, services, maintenance, and other.

---

## Architecture

**New route:** `src/app/compras/`
**New Firestore collection:** `companies/{companyId}/purchaseRequests/{prId}`
**New Cloud Functions:** `onPurchaseRequestWrite` (notification trigger) + `sendPurchaseReminders` (daily scheduled)
**No changes** to existing routes, collections, or Cloud Functions.

---

## Roles

Four new roles added to the `UserProfile.role` union type:

| Role | Description | What they see in /compras |
|------|-------------|--------------------------|
| `coo` | Chief Operating Officer | All POs across all cafeterías; step 1 approver |
| `finanzas` | Finance team member | Budget dashboard + all POs; step 2 approver |
| `ceo` | Chief Executive Officer | All POs; step 3 approver |
| `accionista` | Shareholder | All POs pending their vote; step 4 approver (unanimous) |

**Existing roles unchanged:** `operations` and `admin` can create and submit POs. `user` and `customer` have no access to `/compras`.

---

## Approval State Machine

States (value of `PurchaseRequest.status`):

```
borrador → pendiente_coo → pendiente_finanzas → pendiente_ceo → pendiente_accionistas → aprobado
```

Terminal states:
- `aprobado` — all shareholders have approved (unanimous). Full-chain confirmation email sent to everyone.
- `rechazado` — any approver rejects. PO returns to the **previous step's person** to amend and resubmit from that point. The chain does not restart from scratch.
- `cancelado` — creator cancels while still in `borrador`. No notifications sent.

### State transitions

| From | Action | To | Who can trigger |
|------|--------|----|----------------|
| `borrador` | Submit | `pendiente_coo` | creator (operations/admin) |
| `borrador` | Cancel | `cancelado` | creator |
| `pendiente_coo` | Approve | `pendiente_finanzas` | any `coo` user |
| `pendiente_coo` | Reject | `rechazado` → creator edits → `pendiente_coo` | any `coo` user |
| `pendiente_finanzas` | Approve | `pendiente_ceo` | any `finanzas` user |
| `pendiente_finanzas` | Reject | `rechazado` → COO edits/resubmits → `pendiente_finanzas` | any `finanzas` user |
| `pendiente_ceo` | Approve | `pendiente_accionistas` | `ceo` user |
| `pendiente_ceo` | Reject | `rechazado` → Finance edits/resubmits → `pendiente_ceo` | `ceo` user |
| `pendiente_accionistas` | Approve (all) | `aprobado` | each `accionista` user individually |
| `pendiente_accionistas` | Reject (any) | `rechazado` → CEO edits/resubmits → `pendiente_accionistas` | any `accionista` user |

Rejection always requires a written reason (mandatory text field in the reject dialog).

---

## Firestore Data Model

### `companies/{companyId}/purchaseRequests/{prId}`

```typescript
export type PurchaseRequestStatus =
  | 'borrador'
  | 'pendiente_coo'
  | 'pendiente_finanzas'
  | 'pendiente_ceo'
  | 'pendiente_accionistas'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado';

export type PurchaseRequestCategory =
  | 'insumos'
  | 'equipo'
  | 'servicios'
  | 'mantenimiento'
  | 'otro';

export interface PurchaseRequestItem {
  description: string;
  quantity: number;
  unitCost: number;    // MXN
  totalCost: number;   // quantity * unitCost
}

export interface PurchaseRequestComment {
  uid: string;
  name: string;
  role: string;
  text: string;
  createdAt: string;   // ISO-8601
}

export interface ShareholderVote {
  name: string;
  approved: boolean;
  approvedAt: string | null;  // ISO-8601 or null if pending
}

export interface PurchaseRequest {
  id?: string;

  // Content
  title: string;
  description: string;
  category: PurchaseRequestCategory;
  items: PurchaseRequestItem[];
  totalAmount: number;         // MXN — sum of all item totalCost
  supplierId?: string;         // optional link to existing Supplier
  supplierName?: string;       // denormalized

  // Workflow
  status: PurchaseRequestStatus;
  rejectedBy?: string;         // uid
  rejectedByName?: string;
  rejectedAt?: string;         // ISO-8601
  rejectedStep?: PurchaseRequestStatus;  // which step rejected it
  rejectionReason?: string;    // mandatory written reason

  // Shareholder unanimous tracking
  // Key: shareholder uid
  shareholderApprovals: Record<string, ShareholderVote>;

  // Comments (visible to creator + all approvers in the chain)
  comments: PurchaseRequestComment[];

  // Meta
  createdBy: string;           // uid
  createdByName: string;       // denormalized
  companyId: string;           // denormalized for collectionGroup
  cafeteriaId?: string;        // which cafetería this purchase is for

  // Timestamps
  createdAt: string;           // ISO-8601
  updatedAt: string;           // ISO-8601
  approvedAt?: string;         // ISO-8601 — set when status → aprobado

  // Reminder tracking (used by scheduled Cloud Function)
  lastStatusChangedAt: string; // ISO-8601 — reset on every status change
  remindersSent: {
    day1: boolean;
    day2: boolean;
    day5: boolean;
  };
}
```

---

## Email Notifications

All emails sent via existing Resend API through Firebase Cloud Functions.

### Trigger-based (Cloud Function: `onPurchaseRequestWrite` — Firestore `onWrite` trigger)

| Trigger | Recipients | Content |
|---------|-----------|---------|
| Status → `pendiente_coo` | All `coo` users | PO title, amount, requester name, cafetería, link to `/compras` |
| Status → `pendiente_finanzas` | All `finanzas` users | Same + COO's comment if any |
| Status → `pendiente_ceo` | CEO user | Same + budget impact summary from Finance |
| Status → `pendiente_accionistas` | All `accionista` users | Full PO detail + pending their individual vote |
| Any shareholder approves | Remaining pending shareholders | Updated vote count, still need their approval |
| Status → `aprobado` | **Everyone** — creator, COO, Finance, CEO, all shareholders | Full approval confirmation. "La solicitud ha sido aprobada por todos." |
| Status → `rechazado` | Previous step person (the one who submitted to the rejector) | Who rejected, rejection reason, what to amend, link to edit |

### Scheduled (Cloud Function: `sendPurchaseReminders` — runs daily)

For every PO in a `pendiente_*` state, check `lastStatusChangedAt`:
- **Day 1** (24h elapsed, `remindersSent.day1 === false`): send reminder to current pending approver(s), set `day1: true`
- **Day 2** (48h elapsed, `remindersSent.day2 === false`): send second reminder, set `day2: true`
- **Day 5** (120h elapsed, `remindersSent.day5 === false`): send final reminder, set `day5: true`

Reminder email content: list of their pending POs, amounts, days waiting, direct link to `/compras`.

`remindersSent` resets to `{ day1: false, day2: false, day5: false }` every time `lastStatusChangedAt` is updated (i.e., on every status change).

---

## UI — Role-Based Views

### `/compras` — Operations / Admin (creator)

Two tabs:
1. **Mis Solicitudes** — list of all POs they created. Each row shows: title, amount, category, time ago, and current status with step indicator ("paso 2 de 4"). Color-coded: yellow=pending COO, blue=pending Finance, purple=pending CEO, green/gray=pending shareholders, green=approved, red=rejected+edit button.
2. **Nueva Solicitud** — form to create a new PO draft: title, description, category dropdown, item line editor (description/quantity/unit cost, auto-calculates total), optional supplier selector from existing suppliers, submit button sends to COO.

Clicking any PO in the list opens a detail sheet with: full item list, comment thread, and approval timeline (which steps are done, current step, remaining steps).

### `/compras` — COO / Finance / CEO (approvers)

Header bar: summary stats — Pending count, Approved this month (count), Total committed amount (MXN).

Below: list of POs pending their approval. Each card shows full PO detail: title, requester name + cafetería, amount, item breakdown table, and any comments from previous approvers. Two action buttons: **Aprobar** (green) and **Rechazar** (red, opens a rejection reason dialog with mandatory textarea). Approvers can also add a comment visible to the full chain before acting.

Finance view additionally shows a budget dashboard above the queue:
- 4 stat cards: Approved this month / Committed (pending) / Monthly budget / Available
- Budget burn-rate progress bar (approved + committed vs. budget)

### `/compras` — Shareholders (`accionista`)

List of POs in `pendiente_accionistas` state. Each card shows: full PO detail + a shareholder vote tracker listing all shareholders with their vote status (✅ Aprobó / ⏳ Pendiente). Their own row is highlighted. Two action buttons: **Aprobar** and **Rechazar**. Once they vote, their row updates in real time for all shareholders via Firestore listener. When all shareholders approve, status transitions to `aprobado` automatically.

---

## Navigation

Add `/compras` entry to the selection dashboard (`/selection`) for all roles that have access: `operations`, `admin`, `coo`, `finanzas`, `ceo`, `accionista`.

Add `/compras` to `middleware.ts` public-path exclusions: it is a protected route (same auth as all others).

---

## Error Handling

- If a user tries to approve a PO that is not in their step's status (e.g., COO tries to approve a `pendiente_ceo` PO), the action is rejected client-side and the button is not shown.
- If two COO users try to approve the same PO simultaneously, Firestore write wins — the second write is a no-op since the status already changed.
- Shareholder votes are stored per-UID in `shareholderApprovals` map, so concurrent votes from multiple shareholders are safe (each writes to their own key).
- Rejection reason is validated non-empty client-side before the Firestore write.

---

## Out of Scope (v1)

- Amount-based threshold routing (all POs go through full chain regardless of amount)
- Inline email approval (magic links) — login required for all actions
- Slack or WhatsApp notifications — email only
- Inventory PO auto-creation when a `compras` PO is approved (can be added in v2)
- Budget limits per cafetería (Finance sees total company budget only in v1)
- Substitute/backup approvers for OOO scenarios
