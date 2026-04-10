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

## Purchase Order Approval

Approval assignments are stored on the **company document** (`company.approvers`), not on user roles. This allows the same person to be an approver across multiple companies.

The email trigger function (`onPurchaseRequestWrite`) reads approvers from the company doc.
