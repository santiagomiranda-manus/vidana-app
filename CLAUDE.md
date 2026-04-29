# Vidana App — Development Notes

## Deployment

| Target | URL | How it deploys |
|--------|-----|----------------|
| Firebase App Hosting | **vidana.com.mx** (production) | Auto-deploys on push to `main` via `studio` backend on `studio-2129569698-d805d` |

### Firebase Project

**Everything lives in ONE project: `studio-2129569698-d805d`**

Auth, Firestore, Storage, Cloud Functions, Firestore rules, AND App Hosting (`studio` backend) all live here. There is no second project.

### Environment Variables

`NEXT_PUBLIC_*` env vars must exist in **both** places:

- **`.env.local`** — for local dev (gitignored)
- **`apphosting.yaml`** — for App Hosting builds from GitHub (committed to repo)

If you add, change, or remove any `NEXT_PUBLIC_` variable, update both files.

**CRITICAL — `apphosting.yaml` format:**
- `NEXT_PUBLIC_*` vars MUST be at the **top-level `env:`** section, NOT under `runConfig.env`
- `runConfig` is for compute settings only (maxInstances, CPU, memory)
- Next.js inlines `NEXT_PUBLIC_*` at BUILD time — if they're under `runConfig.env` they won't be available during the build and the app will crash with `auth/invalid-api-key`

Correct format:
```yaml
runConfig:
  maxInstances: 1

env:
  - variable: NEXT_PUBLIC_FIREBASE_API_KEY
    value: "your-key"
```

Wrong format (will cause production crash):
```yaml
runConfig:
  maxInstances: 1
  env:  # <-- WRONG: nested under runConfig
    - variable: NEXT_PUBLIC_FIREBASE_API_KEY
      value: "your-key"
```

### Deploy Commands

```bash
# Deploy Firestore rules
firebase deploy --only firestore:rules --project studio-2129569698-d805d

# Deploy Storage rules
firebase deploy --only storage --project studio-2129569698-d805d

# Deploy Cloud Functions
firebase deploy --only functions --project studio-2129569698-d805d

# vidana.com.mx deploys automatically when you push to main (App Hosting)
```

### Custom Domain (vidana.com.mx)

The domain is connected to the `studio` backend on `studio-2129569698-d805d` via Firebase App Hosting.

DNS is managed in **GoDaddy** (nameservers: `ns31.domaincontrol.com` / `ns32.domaincontrol.com`).

Required DNS records:
- **A record:** `@` → `35.219.200.5`
- **TXT record:** `@` → `fah-claim=002-02-e4e6edb6-970e-47ea-990e-c6868145addd`
- **CNAME:** `_acme-challenge_s7qib556m5exc4hk` → (certificate manager value)

If the domain shows "Desconectado" in Firebase Console, check GoDaddy for the correct `fah-claim` TXT record. Firebase Console → App Hosting → studio → Configuración → Dominios shows the expected values.

## Content Security Policy (CSP)

CSP headers are in `next.config.ts`. If adding new external services, update the CSP:

- `script-src`: Must include `apis.google.com` (Google sign-in popup)
- `frame-src`: Must include `accounts.google.com` (OAuth popup) and `*.firebaseapp.com`
- `img-src`: Must include `*.googleusercontent.com` (Google profile photos)
- `connect-src`: Must include all Firebase/Google API domains

If Google sign-in fails silently, check if `apis.google.com` is blocked in the CSP — the error won't show in console, only in the Network tab as a 503.

## Google OAuth Setup

The OAuth client is in Google Cloud Console → APIs & Services → Credentials → "Web client (auto created by Google Service)".

**Authorized JavaScript Origins** must include every domain the app is served from:
- `http://localhost`
- `https://studio-2129569698-d805d.firebaseapp.com`
- `https://studio--studio-2129569698-d805d.us-central1.hosted.app`
- `https://vidana.com.mx`

## Cloud Functions

All functions deploy to `studio-2129569698-d805d`. After editing `functions/src/index.ts`, rebuild before deploying:

```bash
cd functions && npx tsc && cd ..
firebase deploy --only functions --project studio-2129569698-d805d
```

Key functions:
- `onPurchaseRequestWrite` — Firestore trigger on `companies/{companyId}/purchaseRequests/{prId}`, sends approval emails via Resend
- `onUserProfileWrite` — Firestore trigger on `users/{userId}`, syncs role/companyId to Firebase Auth custom claims
- `sendPurchaseReminders` — Daily scheduled function for pending approval reminders
- `sendInvoiceEmail` — HTTPS callable, generates PDF + sends via Resend
- `onSurveyResponseCreate` — Firestore trigger, deletes duplicate fingerprints within 24h (rate limiting)
- `sendContactForm` — HTTPS callable, IP-based (5/hr) + email-based (3/hr) rate limiting
- `sendPurchaseOrderEmail` — HTTPS callable, sends PO PDF to supplier via Resend from `compras@vidana.com.mx`, flips PO to `sent`. Uses `defineSecret('RESEND_API_KEY')` + `defineSecret('PO_CONFIRM_SECRET')`.
- `confirmPurchaseOrder` — HTTPS onRequest (public, CORS-enabled), validates signed JWT from confirm-link, flips PO to `confirmed`. Endpoint: `https://us-central1-studio-2129569698-d805d.cloudfunctions.net/confirmPurchaseOrder`

## Purchase Order Approval

Approval assignments are stored on the **company document** (`company.approvers`), not on user roles. Each step (`coo`, `finanzas`, `ceo`, `accionista`) has an array of `{ uid, email, name }`.

The email trigger function (`onPurchaseRequestWrite`) reads approvers from the company doc via `getApproversByStep()`. Emails are sent via Resend from `compras@vidana.com.mx`.

## Multi-Company Access

- **Admin users** can switch between all companies via a dropdown. Selected company is saved in localStorage.
- **Non-admin users** (operations, coo, finanzas, etc.) are locked to their assigned `companyId`. All pages default to their company — no selector shown.
- Firestore rules enforce this: `isMemberOrAdmin(companyId)` checks `data.role == 'admin' || data.companyId == companyId`.
- When adding new pages that query company subcollections, always default non-admin users to `userProfile.companyId`, never `companies[0].id`.
- **Admin-level roles:** `coo`, `finanzas`, `ceo`, `accionista` have the same permissions as `admin`. Use `isAdminRole()` from `src/lib/constants.ts` — never check `role === 'admin'` directly.

## Performance — Loading Gates

**CRITICAL:** Never include `companiesLoading` or data query loading flags in the initial page loading gate. Only block on `userLoading || profileLoading`. Let data fill progressively via skeleton states.

## Google Analytics

- Measurement ID: `G-5XQXVXJ88Y`
- Env var: `NEXT_PUBLIC_GA_MEASUREMENT_ID`
- Component: `src/components/google-analytics.tsx`

## Security

- CSP headers only on HTML pages (not static assets — breaks social media previews)
- `poweredByHeader: false` in next.config.ts
- HSTS enabled (1 year)
- Firestore rules pen tested (50+ vectors, 0 breaches); rules unit tests at `tests/rules/` (run via `npm run test:rules`)
- Survey responses validated: surveyId match, required fields, max 50 answers, 10KB size limit
- Contact form rate limited by IP (5/hr) + email (3/hr)

### xlsx — write-only in production

`xlsx` (SheetJS) ships with two known CVEs (prototype-pollution + ReDoS) that
both require parsing attacker-controlled spreadsheets. Vidana never does that:

- **Allowed:** `XLSX.utils.*` + `XLSX.write` for generation from in-app data.
  Used in `src/lib/billing-generators.ts` and `src/lib/costos-export.ts`,
  both lazy-loaded via dynamic import to keep xlsx out of the initial bundle.
- **Allowed in offline scripts only:** `XLSX.readFile` in `scripts/ingest/*.ts`
  (Santiago's local price-list ingest from `~/Documents/Vidana/Precios Proveedores/`).
  Never run in production, never against user input.
- **Forbidden in `src/`:** any `XLSX.read*` call. If a feature ever needs to
  parse a user-uploaded `.xlsx` (e.g., bulk staff import), swap to `exceljs`
  for that path — don't wire xlsx parsing into the request flow.

### App Check rollout

App Check init is wired in `src/firebase/index.ts` and gated on
`NEXT_PUBLIC_RECAPTCHA_SITE_KEY`. Until the key is set, init is a no-op —
safe to ship un-configured.

**Roll out in stages, never flip enforcement on cold:**

1. **Register a reCAPTCHA v3 site key** at console.firebase.google.com →
   App Check → Apps → Web (use vidana.com.mx as the domain). Firebase
   wires this through to Google reCAPTCHA admin automatically.
2. Set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` in `.env.local` AND `apphosting.yaml`,
   redeploy. Web clients now mint App Check tokens but the server doesn't
   enforce them — zero risk.
3. **Watch the App Check metrics page in Firebase Console for 3-7 days.**
   You're looking for >99% of legitimate Firestore traffic to show "Verified
   requests". The metric breaks out per-service (Firestore, Storage, Functions).
4. Only when a service's verified-request rate is high enough, flip its
   enforcement to **Enforced** in the console. Start with Storage (lowest
   blast radius), then Functions, then Firestore.
5. **iOS Capacitor caveat:** the iOS app loads vidana.com.mx in a webview
   (remote-URL approach), so it shares the same reCAPTCHA path as the web.
   Watch iOS-specific verified-request rates closely before enforcing —
   in-app webviews sometimes have lower bot-detection scores than Safari.

**Dev mode debug tokens:** when `NODE_ENV !== 'production'`, the SDK prints
a debug token to the console on first load. Add it at console.firebase.google.com
→ App Check → Apps → ⋮ → Manage debug tokens. Tokens scoped per-developer.

## Legal Pages

- `/privacidad` — Aviso de Privacidad (LFPDPPP)
- `/terminos` — Términos y Condiciones
- Both added to middleware public paths and sitemap

## Proveedores (Procurement)

**Route:** `/proveedores` (admin-gated via `isAdminRole()`), 6 tabs: Nueva orden · Comparar · Órdenes · Cotizaciones · Proveedores · Catálogo.

**Public route:** `/po-confirm/{token}` — supplier confirm-link landing. Added to `middleware.ts` PUBLIC_PATH_PREFIXES.

### Global Firestore collections

- `suppliers/{id}` — supplier directory (name, contact, email, phone, paymentTerms)
- `catalogItems/{id}` — canonical product catalog (name, category, canonicalUnit, active)
- `supplierPrices/{id}` — **append-only** price log (`allow update, delete: if false`). Key fields: supplierId, catalogItemId, pricePerUnit, unit, quoteId, enteredAt, enteredBy

### Required composite indexes

If you add a new `where + orderBy` query on these collections, declare the composite in `firestore.indexes.json` and deploy. Missing composites silently return empty (no console error).

```
catalogItems        (active ASC, name ASC)
supplierPrices      (supplierId ASC, catalogItemId ASC, enteredAt DESC)
supplierPrices      (catalogItemId ASC, enteredAt DESC)
supplierPrices      (catalogItemId ASC, enteredAt ASC)
```

### Secrets (Secret Manager)

- `PO_CONFIRM_SECRET` — 32-byte hex, used to sign JWT confirm-links (HS256, 30-day TTL). Set via `firebase functions:secrets:set PO_CONFIRM_SECRET`.

### Performance — CatalogGrid

CatalogGrid must pass only **visible-page IDs** to `useBestPrices`, NOT the full catalog. Passing all 4.6k IDs fires ~150 parallel Firestore `in` queries and dominates first-paint. The `paged` slice keeps it bounded (~2 queries on first render).

### Catalog categories (8)

Pescado · Pollo · Carne · Fruta · Verdura · Abarrotes · Limpieza · Jarcería

### Ingestion scripts (`scripts/ingest/`)

All require `./service-account.json` at repo root (gitignored). Firebase CLI ADC doesn't work for admin writes (`invalid_rapt`). Download fresh key from Firebase Console → Project Settings → Service Accounts, use, then delete.

- `ingest-suppliers.ts` — parses `~/Documents/Vidana/Precios Proveedores/` xlsx files → creates suppliers, catalogItems, supplierPrices
- `categorize-items.ts` — keyword classifier for 8 categories
- `subdivide-abarrotes.ts` — splits Abarrotes → Abarrotes/Limpieza/Jarcería
- `homologate-catalog.ts` — safe dedupe by canonical name (accent-strip + lowercase + whitespace-normalize); rewires supplierPrices; has `--sample=N` fuzzy-suggestions report

All: dry-run by default, `--write` commits to production.
