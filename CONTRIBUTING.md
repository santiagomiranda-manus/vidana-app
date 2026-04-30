# Contributing to Vidana App

Onboarding doc for **Andrés** (or any future co-founder / collaborator).

> If you're using AI to help you contribute (Claude Code, Cursor, etc.),
> point it at this file first. It explains the rules of the road.

---

## ⚠️ The non-negotiable rule

**No sabotage.** New work cannot break what's already shipped — especially:

1. **Firestore rules** must not regress. Run `npm run test:rules` before
   every PR. All 68 tests must pass.
2. **Auth gates** on existing pages must not break. If you change anything
   in `src/firebase/`, `src/middleware.ts`, `src/lib/constants.ts`, or
   `src/context/user-profile-context.tsx`, smoke-test by signing in as
   admin AND as a non-admin user.
3. **Existing data shapes** are additive only. If you're modifying
   `companies/{id}/...` or `prospects/{id}` field structures, write
   migrations rather than breaking changes.
4. **`npm run typecheck` and `npm run lint`** must be clean on touched
   files before requesting review.

If you're not sure whether something is breaking, ask in the PR before
merging. There's no rush. The platform is live (vidana.com.mx) and a bad
deploy costs us trust with paying customers.

---

## What lives where

Quick map of the codebase. Read [CLAUDE.md](./CLAUDE.md) for deeper
context — it documents deploy, env vars, security, common gotchas.

```
src/app/                    Next.js 15 App Router
  prospectos/                CRM (Santiago + Andrés internal sales)
  proveedores/               Procurement (admin tier)
  costos/, reportes/, ...    Per-company dashboards
src/components/              Shared UI (shadcn/ui + radix + tailwind)
src/lib/                     Pure logic, types, utils
src/firebase/                Firebase web SDK wrappers + hooks
src/context/                 React contexts (user profile, etc.)
firestore.rules              Firestore security rules — TOUCH WITH CARE
firestore.indexes.json       Composite indexes — declare before querying
functions/                   Cloud Functions v2 (Resend, PO emails, triggers)
mcp-servers/                 MCP servers (e.g. vidana-prospects for Claude Desktop)
ios/                         Capacitor 8 iOS wrapper (TestFlight)
tests/rules/                 Firestore rules unit tests
scripts/                     One-off ingest scripts + research-prospect CLI
docs/                        Feature plans, sales records, runbooks
```

---

## Getting your dev environment ready

### One-line installer (recommended)

Open **PowerShell** on your Windows machine:

```powershell
iwr https://raw.githubusercontent.com/santiagomirandac97/vidana-app/main/scripts/setup-dev-windows.ps1 | iex
```

This:
1. Installs Node.js LTS + Git via winget if missing
2. Clones (or updates) the repo into `$HOME\vidana-app`
3. Runs `npm install`
4. Creates `.env.local` with the Firebase config (no secrets — these are public NEXT_PUBLIC_* vars)
5. Runs `npm run typecheck` to verify the build
6. Tells you how to start the dev server

After it finishes, you can launch the app locally with:

```powershell
cd $HOME\vidana-app
npm run dev
```

App at http://localhost:9002. Sign in with `andres@vidana.com.mx` (admin
tier — same account you use for the MCP server and the live site).

### Manual steps (if the installer doesn't fit your setup)

1. Install Node.js 20 LTS — https://nodejs.org
2. Install Git — https://git-scm.com/download/win
3. `git clone https://github.com/santiagomirandac97/vidana-app.git`
4. `cd vidana-app && npm install`
5. Create `.env.local` (see template in [scripts/setup-dev-windows.ps1](./scripts/setup-dev-windows.ps1))
6. `npm run dev`

---

## How to propose a change

Branch protection on `main` requires a PR + 1 approval before merge. So:

### Branch + PR flow

```bash
git checkout main && git pull
git checkout -b andres/add-feature-x      # use your initials as prefix
# ... make changes, commit ...
git push -u origin andres/add-feature-x
gh pr create --fill                        # or open the URL it prints
```

Then wait for Santiago to review. Address comments, push more commits to
the same branch, and once approved he'll merge.

**Branch naming:** `andres/<short-description>` keeps things tidy.
Bug fixes can use `andres/fix-<thing>`. Feature work `andres/<feature>`.

### Commit messages

Follow the repo's existing style — look at recent commits with `git log
--oneline -20`. Conventional-ish prefixes (`feat`, `fix`, `chore`,
`docs`, `ux`, `refactor`) followed by a scope and a clear summary.

Good:
```
feat(crm): bulk export prospects to CSV
fix(prospectos): resolve fuzzy-dedup false-positive on shared suffixes
```

Avoid:
```
update stuff
WIP
fixes
```

---

## Pre-PR checklist

Before opening a PR, run these from the repo root and make sure they pass:

```powershell
npm run typecheck      # tsc --noEmit
npm run lint           # eslint .
npm run test:rules     # Firestore rules unit tests (requires Java 21)
npm run dev            # eyeball your change in the browser
```

If `test:rules` fails to start because Java isn't installed, that's a
one-time setup. On Windows: `winget install EclipseAdoptium.Temurin.21.JDK`.

If you touched `functions/`, also run:

```powershell
cd functions
npm run build          # tsc — Cloud Build is strict about this
cd ..
```

---

## Working with AI tools (you operating an AI inside your local clone)

If you're using Claude Code, Cursor, GitHub Copilot, or similar to write
the actual code — that's encouraged, but still your responsibility. Two
guardrails:

1. **The AI doesn't ship the code, you do.** Read every diff before
   committing. If it added a `console.log`, deleted a comment that
   looked redundant but was actually load-bearing, or added a dependency
   you don't recognize — catch it before pushing.
2. **The AI doesn't merge.** Even if it claims to have run tests, run
   them yourself locally. AI tools sometimes "say" tests passed when
   they ran a different command.

## Working with autonomous AI agents (Manus, Devin, etc.)

Agents that act on the repo on their own — opening PRs, committing,
sometimes running CI — get tighter rules than humans. Per
[`docs/agents/manus-system-prompt.md`](./docs/agents/manus-system-prompt.md),
which you should paste into the agent's system prompt before letting it
work on this repo.

**Hard rules for any autonomous agent:**

- **Never push to `main`.** Always branch as `manus/<short-desc>`,
  `agent/<short-desc>`, etc. Branch protection enforces this for
  non-admin accounts; agents must use a non-admin GitHub identity (see
  the section below in `docs/agents/`).
- **Always open a PR** with a clear summary of intent + the four pre-PR
  checks already run.
- **Tag commits with `Co-Authored-By:`** so the audit trail is unambiguous.
  E.g. `Co-Authored-By: Manus <noreply@manus.im>`.
- **Stop on ambiguity.** If an instruction can be interpreted two ways,
  the agent must comment on the PR / issue and wait for Santiago, not
  guess.
- **Never bypass branch protection** even if the agent's GitHub account
  somehow has admin rights.
- **Never rotate or read secrets** (`.env*`, `service-account.json`,
  `apphosting.yaml` env block, anything under `functions/secrets/`).
- **CODEOWNERS-protected paths require Santiago's explicit approval** —
  see `.github/CODEOWNERS`. Listed there: Firestore rules + indexes,
  apphosting.yaml, Next.js middleware + config, Cloud Functions, MCP
  servers, GitHub workflows.

**Suggested AI prompt template** (for any feature):

> *"Read CLAUDE.md and CONTRIBUTING.md first. I want to add [feature]
> to [file/page]. Follow the existing patterns in [reference file].
> Use additive changes only — don't break existing rules or types.
> When you're done, run `npm run typecheck`, `npm run lint`, and
> `npm run test:rules` and tell me the output."*

This frames the work in our conventions and forces the verification step.

---

## What you have access to

As a collaborator on the repo:

| You can | You can't |
|---------|-----------|
| Read all code (repo is public anyway) | Push directly to `main` (branch protection blocks) |
| Create branches, commit, push | Approve your own PRs |
| Open PRs against `main` | Force-push to `main` |
| Comment on issues + PRs | Delete branches in `main` |
| Run the dev server with admin creds | Deploy to production (App Hosting auto-deploys from `main` when Santiago merges) |

For Firestore data:
- Your `andres@vidana.com.mx` admin role lets you read/write any
  `companies/*`, `prospects/*`, `proveedores/*` etc. **In dev, use the
  Firestore emulator** rather than touching production data when
  experimenting. `npm run test:rules` already starts an emulator.

---

## What to do when something breaks

| Symptom | First thing to try |
|---------|--------------------|
| Local dev server won't start | `rm -rf node_modules .next && npm install && npm run dev` |
| TypeScript errors in files you didn't touch | `git pull --rebase` — main may have moved |
| `npm run test:rules` fails with "java not found" | `winget install EclipseAdoptium.Temurin.21.JDK` then restart PowerShell |
| Push rejected by branch protection | You're trying to push to `main`. Push to a `andres/...` branch and open a PR |
| Production page shows "auth/invalid-api-key" | Don't try to fix this from your branch — that's an env-var issue in App Hosting. Ping Santiago. |

For anything you don't recognize: stop, screenshot, send it to Santiago.
Better to ask than to ship a guess.

---

## Code review expectations (what Santiago will look for)

When you open a PR, expect feedback on:

- **Does it follow existing patterns?** (look at neighboring files first)
- **Did you run the four pre-PR checks?** (typecheck, lint, rules, dev smoke)
- **Are Firestore rules + indexes updated if your query needs them?**
- **Is there a migration path for existing data, if you changed shapes?**
- **Is sensitive data (secrets, customer data, passwords) anywhere in the diff?**

PRs that touch `firestore.rules`, `src/middleware.ts`, `apphosting.yaml`,
or `functions/` will get extra scrutiny — those are the highest-blast-radius
files in the repo.

---

## Memory + context

- [CLAUDE.md](./CLAUDE.md) — top-level repo notes (deploy, env, security, gotchas)
- [docs/](./docs) — feature plans, session records, sales artifacts
- [mcp-servers/vidana-prospects/](./mcp-servers/vidana-prospects/) — the MCP server you use from Claude Desktop

---

Welcome aboard.
