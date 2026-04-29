# Vidana Prospects MCP — Windows install (Claude Desktop)

For **Andrés** — sets up an MCP server inside Claude Desktop on Windows so
you can add CRM prospects by chatting with Claude. Read-only on the Vidana
codebase; the server can only touch the `prospects/` collection.

## ⚡ The one-line install (recommended)

Open **PowerShell** (Windows key → escribe "PowerShell" → Enter), pega
esto, dale Enter, y mete tu password de Vidana cuando te lo pida:

```powershell
iwr https://raw.githubusercontent.com/santiagomirandac97/vidana-app/main/mcp-servers/vidana-prospects/install.ps1 | iex
```

El script:

1. Instala Node.js + Git si no los tienes (vía winget — viene en Windows 10/11)
2. Clona el repo en `%USERPROFILE%\vidana-app`
3. Compila el MCP server
4. Te pide tu password de Vidana (no se imprime en pantalla)
5. Hace un smoke test (verifica que el password funcione + que veas prospects)
6. Mergea la entrada en `claude_desktop_config.json` (preserva otros MCPs si tienes)
7. Copia el skill a `%APPDATA%\Claude\skills\add-vidana-prospect\`
8. Te dice: **reinicia Claude Desktop completamente** (no basta cerrar la ventana — clic derecho en el ícono de la bandeja → Quit, y vuélvelo a abrir)

Después de reiniciar, abre un chat nuevo y prueba: *"Muéstrame los últimos 5 prospectos del CRM"*.

Para actualizar el MCP cuando Santiago le mueva algo, **corre el mismo comando otra vez** — es idempotente.

---

## Manual install (si prefieres ver cada paso)

### What you need

- Windows 10 or 11
- **Node.js 20 or newer** — https://nodejs.org → "LTS" installer
- **Git for Windows** — https://git-scm.com/download/win
- **Claude Desktop** — already installed
- Your Vidana admin password (the one you use to sign in at
  https://vidana.com.mx with `andres@vidana.com.mx`)

## One-time setup (≈ 10 minutes)

### 1. Clone the repo

Open **PowerShell**:

```powershell
cd $HOME
git clone https://github.com/santiagomirandac97/vidana-app.git
cd vidana-app\mcp-servers\vidana-prospects
```

If you've cloned it before, just `git pull` to get the latest.

### 2. Build the MCP server

```powershell
npm install
npm run build
```

When this finishes you should see a `dist\` folder with `index.js` inside.

### 3. Smoke-test (verify auth + Firestore reads work)

```powershell
$env:VIDANA_PROSPECT_EMAIL="andres@vidana.com.mx"
$env:VIDANA_PROSPECT_PASSWORD="<your-vidana-password>"
npm run smoke
```

Expected output:

```
Authenticating…
✔ signed in as andres@vidana.com.mx (uid: …)

Fetching last 3 prospects…
  • <some company> (Querétaro) — cold
    https://vidana.com.mx/prospectos?id=…
  …

✔ Smoke test passed.
```

If you get an auth error, double-check the password. If you get a
permission-denied error, ping Santiago — your admin role on the new
account isn't set yet.

### 4. Wire the MCP server into Claude Desktop

Open Claude Desktop's config file in Notepad:

```powershell
notepad $env:APPDATA\Claude\claude_desktop_config.json
```

If the file doesn't exist, create it. Add (or merge) this block — replace
the `cwd` path if you cloned somewhere other than `$HOME\vidana-app`, and
fill in the password:

```json
{
  "mcpServers": {
    "vidana-prospects": {
      "command": "node",
      "args": ["C:\\Users\\<your-username>\\vidana-app\\mcp-servers\\vidana-prospects\\dist\\index.js"],
      "env": {
        "VIDANA_PROSPECT_EMAIL": "andres@vidana.com.mx",
        "VIDANA_PROSPECT_PASSWORD": "<your-vidana-password>"
      }
    }
  }
}
```

**Notes**
- Use `\\` (double backslash) in the path — JSON escaping.
- If you already have other MCP servers, add `vidana-prospects` as another
  key under the existing `mcpServers` object. Don't replace the file.
- The password lives in this file in plaintext. The file is in your
  Windows user profile and is not synced to GitHub. If you ever rotate
  your Vidana password, update it here.

### 5. Install the skill

The skill teaches Claude *how* to use the three MCP tools and bakes in the
Vidana product context so you don't have to remind Claude what we sell.

```powershell
$skillsDir = "$env:APPDATA\Claude\skills\add-vidana-prospect"
New-Item -ItemType Directory -Force -Path $skillsDir | Out-Null
Copy-Item "$HOME\vidana-app\mcp-servers\vidana-prospects\skill\SKILL.md" $skillsDir
```

(If your repo path is different, adjust the source path.)

### 6. Restart Claude Desktop

Quit fully (right-click the system-tray icon → Quit, **not** just close
the window), then reopen.

You should see a hammer/tools icon in the chat — click it to verify
**vidana-prospects** appears with three tools listed:

- `find_prospect_duplicates`
- `list_recent_prospects`
- `add_prospect`

## Using it

Open a new chat and try things like:

- *"Add Bimbo Planta Lerma to the CRM"*
- *"Is Soriana planta Tultitlán already a prospect?"*
- *"Show me the last 10 prospects added"*
- *"Add 3 new prospects: Femsa Toluca, Coca-Cola Cuautitlán, Heineken Tecate"*

Claude will:
1. Run the dupe check first
2. Optionally ask follow-up questions if something's missing
3. Show you what it's about to write
4. Wait for you to confirm
5. Then call `add_prospect`

The result links straight to the prospect's detail page on
https://vidana.com.mx/prospectos.

## Updating

When Santiago ships changes to the MCP server (new fields, new tools):

```powershell
cd $HOME\vidana-app
git pull
cd mcp-servers\vidana-prospects
npm install
npm run build
# Re-copy the updated skill if SKILL.md changed:
Copy-Item ".\skill\SKILL.md" "$env:APPDATA\Claude\skills\add-vidana-prospect\" -Force
# Restart Claude Desktop.
```

## Troubleshooting

| Symptom                                                   | Likely cause                                      |
|-----------------------------------------------------------|---------------------------------------------------|
| Server doesn't appear in Claude Desktop                   | JSON syntax error in `claude_desktop_config.json` — paste it into a JSON validator; commas + quotes are common culprits |
| "Cannot find module" on first call                        | You skipped `npm run build`                       |
| "Missing credentials" error from a tool call              | `env` block in `claude_desktop_config.json` is missing or misspelled |
| `auth/wrong-password`                                     | Password rotated or typo — try logging into vidana.com.mx in your browser to confirm |
| `permission-denied` listing prospects                     | Your account lost admin role — ping Santiago      |
| Tool says "Refusing to create — N possible duplicates"    | Working as intended. Read the matches; if they really are different, re-call with `forceCreate: true` |

## What this server *can't* do

By design:

- It cannot read or write any Firestore collection other than
  `prospects/` and that prospect's `activities/` subcollection.
- It cannot edit, create, or delete any file in the Vidana repo.
- It cannot deploy code, run `firebase deploy`, or change Firestore rules.
- It cannot send emails, charge customers, or touch the live cafeteria
  ordering data.

If you ever need any of those things, that's Santiago's lane — open a
chat with him in WhatsApp / iMessage, not with Claude.
