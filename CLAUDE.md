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

### Firebase Project

- Project ID: `vidana-qex1s`
- Do NOT use `studio-2129569698-d805d` — that was an old/incorrect project reference

### Deploy Commands

```bash
# Deploy everything to Firebase Hosting (vidana-qex1s.web.app only)
firebase deploy --only hosting --project vidana-qex1s

# Deploy Firestore rules
firebase deploy --only firestore:rules --project vidana-qex1s

# Deploy Cloud Functions
firebase deploy --only functions --project vidana-qex1s

# vidana.com.mx deploys automatically when you push to main
```

## Purchase Order Approval

Approval assignments are stored on the **company document** (`company.approvers`), not on user roles. This allows the same person to be an approver across multiple companies.

The email trigger function (`onPurchaseRequestWrite`) reads approvers from the company doc.
