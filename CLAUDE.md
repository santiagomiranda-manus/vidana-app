# Vidana App — Development Notes

## Deployment

This app has **two deployment targets**. Both must stay in sync.

| Target | URL | How it deploys |
|--------|-----|----------------|
| Firebase App Hosting | **vidana.com.mx** (production) | Auto-deploys on push to `main` from GitHub |
| Firebase Hosting | vidana-qex1s.web.app | Manual via `firebase deploy --only hosting` |

### Environment Variables

`NEXT_PUBLIC_*` env vars must exist in **both** places:

- **`.env.local`** — for local dev and manual Firebase Hosting deploys (gitignored)
- **`apphosting.yaml`** — for App Hosting builds from GitHub (committed to repo)

If you add, change, or remove any `NEXT_PUBLIC_` variable, update both files.

### Firebase Projects

This app uses TWO Firebase projects:

- **`studio-2129569698-d805d`** — THE REAL PROJECT. Auth, Firestore data, Storage, Cloud Functions, Firestore rules ALL live here. The env vars MUST point here. Deploy rules and functions here.
- **`vidana-qex1s`** — Hosting infrastructure ONLY (App Hosting for vidana.com.mx, Firebase Hosting for vidana-qex1s.web.app). Do NOT deploy rules or functions here.

**CRITICAL:**
- Never change the client SDK config to point to `vidana-qex1s`
- Always deploy Firestore rules to `studio-2129569698-d805d`
- Always deploy Cloud Functions to `studio-2129569698-d805d`
- Only deploy hosting to `vidana-qex1s`

### Deploy Commands

```bash
# Deploy Firestore rules (to the DATA project)
firebase deploy --only firestore:rules --project studio-2129569698-d805d

# Deploy Storage rules (to the DATA project)
firebase deploy --only storage --project studio-2129569698-d805d

# Deploy Cloud Functions (to the DATA project)
firebase deploy --only functions --project studio-2129569698-d805d

# Deploy Firebase Hosting (vidana-qex1s.web.app only)
firebase deploy --only hosting --project vidana-qex1s

# vidana.com.mx deploys automatically when you push to main (App Hosting)
```

## Purchase Order Approval

Approval assignments are stored on the **company document** (`company.approvers`), not on user roles. This allows the same person to be an approver across multiple companies.

The email trigger function (`onPurchaseRequestWrite`) reads approvers from the company doc.
