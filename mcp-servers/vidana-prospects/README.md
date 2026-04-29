# vidana-prospects MCP

Tiny MCP (Model Context Protocol) server that exposes three tools for
adding and looking up Vidana CRM prospects from inside Claude Desktop.

Built so Andrés (and any future co-founder / sales hire) can hand Claude
a company name and have it correctly normalized, deduped, and written to
the live CRM — without ever giving Claude access to the Vidana app source
code.

## Tools

| Tool | Reads | Writes | Notes |
|------|-------|--------|-------|
| `find_prospect_duplicates` | `prospects/` | — | Run before `add_prospect`. Exact-name + exact-website + fuzzy-name (Levenshtein, threshold 0.85). |
| `list_recent_prospects`    | `prospects/` | — | Read-only sanity check. |
| `add_prospect`             | `prospects/` | `prospects/{id}` + `prospects/{id}/activities/{id}` | Server-side dedup gate, defaults stage=`cold`, assigns to caller. |

## Scope, by construction

The server cannot reach any Firestore collection other than `prospects/`
and its `activities/` subcollection. Everything else fails the
admin-tier rule and Firestore returns permission-denied. The server has
no `Edit` / `Write` / shell tools — Claude Desktop can never modify code
through this MCP.

## Auth

Email/password against the Firebase Web SDK, using the operator's own
Vidana admin account. Audit trail attributes every add to that user's uid
(stored as `createdBy` and the `created` activity's `by` field). No
service-account keys, no shared credentials.

## Installation

- **Windows / Claude Desktop:** see [INSTALL-WINDOWS.md](./INSTALL-WINDOWS.md).
- **macOS:** the same flow works; replace `%APPDATA%` with
  `~/Library/Application Support/Claude/` and use forward-slash paths.

## Development

```bash
cd mcp-servers/vidana-prospects
npm install
npm run build
VIDANA_PROSPECT_EMAIL=... VIDANA_PROSPECT_PASSWORD=... npm run smoke
```

The `smoke` script bypasses MCP and calls the underlying client directly
to verify auth + reads, before you wire it into Claude Desktop.

## Schema sync

The Prospect input schema in `src/schema.ts` is a hand-mirrored subset of
the canonical type in the main app's `src/lib/types.ts`. When you add a
field to `Prospect` that should be settable from the MCP:

1. Add it to `ProspectInputSchema` (zod) in `src/schema.ts`
2. Add the JSON-schema description in `src/index.ts` (the `add_prospect`
   tool's `inputSchema.properties`)
3. Add the conditional spread in `addProspect()`'s `docData` builder
4. Bump the version in `package.json`
5. Update [SKILL.md](./skill/SKILL.md) so Claude knows about the new field
6. Tell Andrés to `git pull && npm run build` and re-copy the skill

If a field is server-managed (timestamps, normalizers, stage transitions),
do **not** mirror it — the server fills it in.
