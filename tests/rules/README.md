# Firestore rules tests

Exercises `firestore.rules` against the Firestore emulator.

## Run

```bash
npm run test:rules
```

The script auto-installs `tests/rules/node_modules` on first run, then boots the
Firestore emulator and executes `test.mjs`.

## Requires

- **Java 21+** on `PATH`. The npm script prepends `/opt/homebrew/opt/openjdk@21/bin`
  (Apple Silicon Homebrew default). On other systems, install a JDK and adjust the
  script, or export `JAVA_HOME` before running.
- `firebase-tools` — fetched on demand via `npx`.

## What it covers

- `users/{userId}` — verifies that customer-tier accounts cannot read or list
  user documents owned by anyone else, and that staff/admin behavior is
  preserved (self-read, admin-level cross-tenant, same-company peer reads).
- `companies/{companyId}` — verifies that customer accounts are scoped to their
  own company and cannot enumerate the client roster.

These rules were tightened on 2026-04-28 to close two cross-tenant info leaks.
Add a case here whenever a rule is changed.
