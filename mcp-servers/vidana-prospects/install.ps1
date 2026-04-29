# Vidana Prospects MCP — auto-installer for Windows / Claude Desktop.
#
# Designed to be run as a one-liner from PowerShell:
#
#   iwr https://raw.githubusercontent.com/santiagomirandac97/vidana-app/main/mcp-servers/vidana-prospects/install.ps1 | iex
#
# What it does, end-to-end:
#   1. Checks for Node.js and Git, installs via winget if missing.
#   2. Clones (or git-pulls) santiagomirandac97/vidana-app into $HOME\vidana-app.
#   3. Runs npm install + npm run build inside the MCP folder.
#   4. Prompts for the operator's Vidana admin password (no echo).
#   5. Runs the smoke test (auth + read 3 prospects).
#   6. Merges the MCP server entry into %APPDATA%\Claude\claude_desktop_config.json,
#      preserving any existing MCP servers.
#   7. Copies SKILL.md into %APPDATA%\Claude\skills\add-vidana-prospect\.
#   8. Tells the user to restart Claude Desktop.
#
# Idempotent — safe to re-run for updates.

# DON'T use 'Stop' here — Windows PowerShell 5.1 treats stderr from native
# commands (git clone, npm install, etc.) as terminating errors when Stop
# is set, which breaks the install on otherwise-successful clones. We
# check $LASTEXITCODE manually for each native command instead.
$ErrorActionPreference = 'Continue'

# Force UTF-8 output so accented characters render in legacy Windows
# PowerShell consoles (5.1 still defaults to cp1252). Best-effort — older
# PowerShell hosts may ignore some of these.
try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $OutputEncoding = [System.Text.UTF8Encoding]::new()
  if (Get-Command chcp -ErrorAction SilentlyContinue) { chcp 65001 | Out-Null }
} catch {}

# ASCII-safe status helpers — Windows PowerShell 5.1 + cp1252 mangle Unicode
# glyphs into "?". Sticking to ASCII keeps the install legible everywhere.
function Write-Step($msg) {
  Write-Host ""
  Write-Host "-- $msg" -ForegroundColor Cyan
}

function Write-Ok($msg) {
  Write-Host "  [OK] $msg" -ForegroundColor Green
}

function Write-Warn($msg) {
  Write-Host "  [!]  $msg" -ForegroundColor Yellow
}

function Write-Fail($msg) {
  Write-Host "  [X]  $msg" -ForegroundColor Red
}

# ── Logging ──────────────────────────────────────────────────────────────
# Mirror everything we print into a log file under %TEMP%, so when something
# fails (especially in `iex` mode where exit 1 closes the host) the user
# can attach the log when reporting the issue. Use Start-Transcript when
# available; fall back to manual tee for restricted hosts.
$logFile = Join-Path $env:TEMP ("vidana-mcp-install-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log")
$transcriptStarted = $false
try {
  Start-Transcript -Path $logFile -Force | Out-Null
  $transcriptStarted = $true
} catch {
  # Some hosts (ISE, restricted policies) refuse Start-Transcript. Continue
  # without — we'll still print the error message to the screen.
}

# ── Fail handling ────────────────────────────────────────────────────────
# Wrap the whole install in a function + try/catch. We use `throw` (caught
# below) instead of `exit 1` because exit terminates the host when run
# under `iex`, which closes the user's PowerShell window before they can
# read the error. Logging + a Read-Host pause give them a chance to see
# what went wrong even if the window WOULD auto-close.
function Stop-InstallWithError($msg) {
  Write-Fail $msg
  throw $msg
}

Write-Host ""
Write-Host "===================================================" -ForegroundColor Magenta
Write-Host " Vidana Prospects MCP - Instalador para Claude Desktop" -ForegroundColor Magenta
Write-Host "===================================================" -ForegroundColor Magenta
Write-Host "Log de esta sesion: $logFile" -ForegroundColor DarkGray

# Everything below runs inside this try block so any `throw` lands in the
# catch at the bottom. That gives us a chance to:
#   - print a clear "lee el log en X" banner
#   - pause with Read-Host so the window doesn't auto-close under iex
$installSucceeded = $false
try {

# ─── 1. Verify / install Node.js ────────────────────────────────────────

Write-Step "Verificando Node.js"

$nodeOk = $false
try {
  $nodeVersion = & node --version 2>$null
  if ($nodeVersion -match '^v(\d+)') {
    $major = [int]$Matches[1]
    if ($major -ge 18) {
      Write-Ok "Node.js $nodeVersion ya instalado"
      $nodeOk = $true
    } else {
      Write-Warn "Node.js $nodeVersion es muy viejo (necesitamos >=18). Actualizando..."
    }
  }
} catch {}

if (-not $nodeOk) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "  Instalando Node.js LTS via winget..."
    Write-Host "  (Si winget pide permiso para los terminos de Microsoft Store, escribe 'S' y Enter.)" -ForegroundColor DarkGray
    winget install --id OpenJS.NodeJS.LTS --silent --accept-source-agreements --accept-package-agreements --disable-interactivity 2>&1 | Out-Null
    # Refresh PATH so the new node.exe is visible in this session.
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
    $nodeVersion = & node --version 2>$null
    if (-not $nodeVersion) {
      Write-Fail "winget instaló Node pero no lo encuentro en PATH. CIERRA esta ventana de PowerShell, abre una NUEVA, y vuelve a correr el instalador."
      throw "fatal error"
    }
    Write-Ok "Node.js $nodeVersion instalado"
  } else {
    Write-Fail "No tengo winget. Instala Node.js LTS manualmente desde https://nodejs.org y vuelve a correr este script."
    throw "fatal error"
  }
}

# ─── 2. Verify / install Git ────────────────────────────────────────────

Write-Step "Verificando Git"

$gitOk = $false
try {
  $gitVersion = & git --version 2>$null
  if ($gitVersion) {
    Write-Ok "$gitVersion ya instalado"
    $gitOk = $true
  }
} catch {}

if (-not $gitOk) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "  Instalando Git via winget..."
    Write-Host "  (Si winget pide permiso, escribe 'S' y Enter.)" -ForegroundColor DarkGray
    winget install --id Git.Git --silent --accept-source-agreements --accept-package-agreements --disable-interactivity 2>&1 | Out-Null
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
      Write-Fail "winget instaló Git pero no lo encuentro en PATH. CIERRA esta ventana de PowerShell, abre una NUEVA, y vuelve a correr el instalador."
      throw "fatal error"
    }
    Write-Ok "Git instalado"
  } else {
    Write-Fail "No tengo winget. Instala Git desde https://git-scm.com/download/win y vuelve a correr este script."
    throw "fatal error"
  }
}

# ─── 3. Clone / update the repo ─────────────────────────────────────────

Write-Step "Descargando el repo de Vidana"

$repoDir = Join-Path $HOME "vidana-app"
$mcpDir  = Join-Path $repoDir "mcp-servers\vidana-prospects"

# Decide: full clone, pull, or nuke-and-reclone. A previous failed run can
# leave $repoDir half-populated (no .git, missing mcp-servers/, etc.) — we
# detect that and start fresh rather than git-pull on a broken tree.
$gitDir         = Join-Path $repoDir ".git"
$repoLooksWhole = (Test-Path $gitDir) -and (Test-Path $mcpDir)

if ($repoLooksWhole) {
  Write-Host "  Ya existe en $repoDir - actualizando con git pull..."
  Push-Location $repoDir
  git pull --ff-only 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Write-Ok "Repo actualizado"
  } else {
    Write-Warn "git pull falló (cambios locales o offline). Continuando con la versión actual."
  }
  Pop-Location
} else {
  if (Test-Path $repoDir) {
    Write-Warn "Encontré $repoDir incompleto (intento previo). Borrando y volviendo a clonar..."
    Remove-Item $repoDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Host "  Clonando en $repoDir..."
  git clone --depth=1 https://github.com/santiagomirandac97/vidana-app.git $repoDir 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $mcpDir)) {
    Write-Fail "Falló el clone. ¿Conexión a internet? ¿GitHub bloqueado por firewall corporativo?"
    throw "fatal error"
  }
  Write-Ok "Repo clonado"
}

# ─── 4. Install npm deps + build ────────────────────────────────────────

Write-Step "Compilando el MCP server"

Push-Location $mcpDir
try {
  Write-Host "  npm install..."
  & npm install --no-audit --no-fund --silent 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Fail "npm install falló. Reintenta el script en una ventana nueva de PowerShell."
    throw "fatal error"
  }
  Write-Host "  npm run build..."
  & npm run build --silent 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Fail "npm run build falló."
    throw "fatal error"
  }
  if (-not (Test-Path (Join-Path $mcpDir "dist\index.js"))) {
    Write-Fail "El build no produjo dist\index.js."
    throw "fatal error"
  }
  Write-Ok "MCP server compilado"
} finally {
  Pop-Location
}

# ─── 5. Ask for password + smoke test ───────────────────────────────────

Write-Step "Configurando tu cuenta de Vidana"

Write-Host "  Email de Vidana: andres@vidana.com.mx"

# Allow the caller to pre-set the password as an env var ($env:VIDANA_PROSPECT_PASSWORD)
# before invoking the script. Useful when the interactive Read-Host has been
# fighting with the user (typo-prone, no echo, etc.). If unset, we prompt.
if ($env:VIDANA_PROSPECT_PASSWORD -and $env:VIDANA_PROSPECT_PASSWORD.Length -gt 0) {
  Write-Host "  (Usando el password de la variable de entorno VIDANA_PROSPECT_PASSWORD.)" -ForegroundColor DarkGray
  $plainPassword = $env:VIDANA_PROSPECT_PASSWORD
} else {
  $password = Read-Host -AsSecureString "  Password de Vidana (la misma que usas en vidana.com.mx)"
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
  $plainPassword = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($plainPassword)) {
  Write-Fail "Password vacío. Vuelve a correr el instalador."
  throw "fatal error"
}

Write-Step "Verificando que tu password funcione (smoke test)"

$env:VIDANA_PROSPECT_EMAIL = "andres@vidana.com.mx"
$env:VIDANA_PROSPECT_PASSWORD = $plainPassword

Push-Location $mcpDir
try {
  $smokeOutput = & npm run smoke 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) {
    Write-Fail "Smoke test falló. Output:"
    Write-Host $smokeOutput -ForegroundColor DarkGray
    Write-Host ""
    Write-Host "Posibles causas:" -ForegroundColor Yellow
    Write-Host "  • Password incorrecto — pruébalo en https://vidana.com.mx primero" -ForegroundColor Yellow
    Write-Host "  • Tu cuenta perdió permiso de admin — avísale a Santiago" -ForegroundColor Yellow
    throw "fatal error"
  }
  Write-Ok "Auth + lectura de prospects funcionan"
} finally {
  Pop-Location
}

# ─── 6. Merge into claude_desktop_config.json ───────────────────────────

Write-Step "Conectando el MCP a Claude Desktop"

$claudeDir = Join-Path $env:APPDATA "Claude"
$configPath = Join-Path $claudeDir "claude_desktop_config.json"

if (-not (Test-Path $claudeDir)) {
  New-Item -ItemType Directory -Force -Path $claudeDir | Out-Null
}

$mcpDistPath = Join-Path $mcpDir "dist\index.js"

# Build the new server entry as a hashtable so JSON serialization is clean.
$newServerEntry = [ordered]@{
  command = "node"
  args    = @($mcpDistPath)
  env     = [ordered]@{
    VIDANA_PROSPECT_EMAIL    = "andres@vidana.com.mx"
    VIDANA_PROSPECT_PASSWORD = $plainPassword
  }
}

if (Test-Path $configPath) {
  Write-Host "  Mergeando con tu claude_desktop_config.json existente..."
  try {
    $existing = Get-Content $configPath -Raw | ConvertFrom-Json
  } catch {
    Write-Fail "Tu claude_desktop_config.json tiene JSON inválido. Te dejo el viejo en .bak y arranco de cero."
    Copy-Item $configPath "$configPath.bak"
    $existing = [PSCustomObject]@{}
  }

  # Make sure mcpServers exists.
  if (-not $existing.PSObject.Properties.Match('mcpServers').Count) {
    $existing | Add-Member -MemberType NoteProperty -Name 'mcpServers' -Value ([PSCustomObject]@{}) -Force
  }
  # Add or replace the vidana-prospects entry.
  $existing.mcpServers | Add-Member -MemberType NoteProperty -Name 'vidana-prospects' -Value $newServerEntry -Force

  $existing | ConvertTo-Json -Depth 10 | Set-Content $configPath -Encoding UTF8
  Write-Ok "Config actualizada (otros MCPs preservados)"
} else {
  Write-Host "  Creando claude_desktop_config.json nuevo..."
  $config = [ordered]@{
    mcpServers = [ordered]@{
      'vidana-prospects' = $newServerEntry
    }
  }
  $config | ConvertTo-Json -Depth 10 | Set-Content $configPath -Encoding UTF8
  Write-Ok "Config creada en $configPath"
}

# ─── 7. Copy the skill ──────────────────────────────────────────────────

Write-Step "Instalando el skill (contexto de Vidana para Claude)"

$skillTargetDir = Join-Path $claudeDir "skills\add-vidana-prospect"
$skillSource = Join-Path $mcpDir "skill\SKILL.md"

if (-not (Test-Path $skillSource)) {
  Write-Fail "No encontré $skillSource. ¿Pull falló?"
  throw "fatal error"
}

New-Item -ItemType Directory -Force -Path $skillTargetDir | Out-Null
Copy-Item $skillSource $skillTargetDir -Force
Write-Ok "Skill copiado a $skillTargetDir"

# ─── 8. Done ────────────────────────────────────────────────────────────

# Wipe the password from this session's env so it doesn't linger in history.
$env:VIDANA_PROSPECT_PASSWORD = ""
Remove-Variable plainPassword

Write-Host ""
Write-Host "===================================================" -ForegroundColor Green
Write-Host " [OK] TODO LISTO" -ForegroundColor Green
Write-Host "===================================================" -ForegroundColor Green
Write-Host ""
Write-Host "Último paso (manual): " -NoNewline
Write-Host "REINICIA CLAUDE DESKTOP completamente." -ForegroundColor Yellow
Write-Host ""
Write-Host "  • Clic derecho en el ícono de Claude en la bandeja del sistema (esquina inferior derecha)"
Write-Host "  • Quit / Salir"
Write-Host "  • Vuelve a abrir Claude Desktop"
Write-Host ""
Write-Host "Después abre un chat nuevo y pruébalo:" -ForegroundColor Cyan
Write-Host '  > "Muéstrame los últimos 5 prospectos del CRM"'
Write-Host '  > "Agrega Bimbo Planta Lerma al CRM"'
Write-Host ""
Write-Host "Si necesitas actualizar más adelante, vuelve a correr el mismo comando que usaste para instalar." -ForegroundColor DarkGray
Write-Host ""

  $installSucceeded = $true
} catch {
  Write-Host ""
  Write-Host "===================================================" -ForegroundColor Red
  Write-Host " [X] El instalador no pudo terminar." -ForegroundColor Red
  Write-Host "===================================================" -ForegroundColor Red
  Write-Host ""
  Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ""
  Write-Host "El log completo esta en:" -ForegroundColor Yellow
  Write-Host "  $logFile" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "Mandale ese archivo a Santiago para que pueda diagnosticarlo." -ForegroundColor DarkGray
  Write-Host ""
} finally {
  if ($transcriptStarted) {
    try { Stop-Transcript | Out-Null } catch {}
  }
  # Pause before returning so the window doesn't disappear under `iex`.
  # When run as a saved .ps1 file this is harmless; when piped from iwr it
  # gives the user time to read the result.
  Write-Host ""
  if ($Host.Name -eq 'ConsoleHost') {
    Read-Host "Presiona Enter para cerrar esta ventana"
  }
}

# Caller-friendly exit code (without using `exit` which would close iex hosts):
if (-not $installSucceeded) {
  Write-Error "Instalacion incompleta. Vuelve a correr el comando despues de revisar el log." -ErrorAction Continue
}
