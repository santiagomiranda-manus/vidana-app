# Vidana App — dev environment setup for Windows.
#
# One-line install:
#   iwr https://raw.githubusercontent.com/santiagomirandac97/vidana-app/main/scripts/setup-dev-windows.ps1 | iex
#
# What it does, end-to-end:
#   1. Checks for Node.js LTS and Git, installs via winget if missing.
#   2. Clones (or git-pulls) santiagomirandac97/vidana-app into $HOME\vidana-app.
#   3. Runs npm install.
#   4. Creates .env.local with the Firebase web config (no secrets — those
#      values are NEXT_PUBLIC_* and ship in the public JS bundle anyway).
#   5. Runs npm run typecheck to verify the build is sane.
#   6. Tells the user how to start the dev server.
#
# Idempotent — safe to re-run for updates.
#
# Lessons baked in (see ~/.claude/.../feedback_powershell_native_stderr.md):
#   - $ErrorActionPreference = 'Continue', not 'Stop' (git/npm write
#     progress to stderr; Stop turns those into terminating errors)
#   - Use `throw` inside try/catch instead of `exit 1` — exit kills the
#     PowerShell host when run via iex, hiding errors from the user
#   - ASCII-only console output ([OK]/[X]/[!]) so cp1252 default doesn't
#     mangle Unicode glyphs

$ErrorActionPreference = 'Continue'

try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $OutputEncoding = [System.Text.UTF8Encoding]::new()
  if (Get-Command chcp -ErrorAction SilentlyContinue) { chcp 65001 | Out-Null }
} catch {}

function Write-Step($msg) {
  Write-Host ""
  Write-Host "-- $msg" -ForegroundColor Cyan
}
function Write-Ok($msg)   { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  [!]  $msg" -ForegroundColor Yellow }
function Write-Fail($msg) { Write-Host "  [X]  $msg" -ForegroundColor Red }

$logFile = Join-Path $env:TEMP ("vidana-dev-setup-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log")
$transcriptStarted = $false
try {
  Start-Transcript -Path $logFile -Force | Out-Null
  $transcriptStarted = $true
} catch {}

Write-Host ""
Write-Host "===================================================" -ForegroundColor Magenta
Write-Host " Vidana App - Setup de Desarrollo Local" -ForegroundColor Magenta
Write-Host "===================================================" -ForegroundColor Magenta
Write-Host "Log: $logFile" -ForegroundColor DarkGray

$installSucceeded = $false
try {

  # ─── 1. Node.js ───────────────────────────────────────────────────────

  Write-Step "Verificando Node.js"
  $nodeOk = $false
  try {
    $nodeVersion = & node --version 2>$null
    if ($nodeVersion -match '^v(\d+)' -and [int]$Matches[1] -ge 18) {
      Write-Ok "Node.js $nodeVersion ya instalado"
      $nodeOk = $true
    }
  } catch {}

  if (-not $nodeOk) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Write-Host "  Instalando Node.js LTS via winget..."
      Write-Host "  (Si winget pide permiso, escribe 'S' y Enter.)" -ForegroundColor DarkGray
      winget install --id OpenJS.NodeJS.LTS --silent --accept-source-agreements --accept-package-agreements --disable-interactivity 2>&1 | Out-Null
      $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
      $nodeVersion = & node --version 2>$null
      if (-not $nodeVersion) {
        Write-Fail "winget instalo Node pero no lo encuentro. Cierra esta ventana de PowerShell, abre una nueva, y vuelve a correr el setup."
        throw "node not on PATH"
      }
      Write-Ok "Node.js $nodeVersion instalado"
    } else {
      Write-Fail "No tengo winget. Instala Node.js LTS desde https://nodejs.org y vuelve a correr."
      throw "no winget"
    }
  }

  # ─── 2. Git ───────────────────────────────────────────────────────────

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
      winget install --id Git.Git --silent --accept-source-agreements --accept-package-agreements --disable-interactivity 2>&1 | Out-Null
      $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
      if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        Write-Fail "winget instalo Git pero no lo encuentro. Cierra y vuelve a correr."
        throw "git not on PATH"
      }
      Write-Ok "Git instalado"
    } else {
      Write-Fail "No tengo winget. Instala Git desde https://git-scm.com/download/win y vuelve a correr."
      throw "no winget"
    }
  }

  # ─── 3. Clone / pull repo ─────────────────────────────────────────────

  Write-Step "Descargando el repo"
  $repoDir = Join-Path $HOME "vidana-app"
  $gitDir  = Join-Path $repoDir ".git"

  if ((Test-Path $repoDir) -and (Test-Path $gitDir)) {
    Write-Host "  Ya existe en $repoDir - haciendo git pull..."
    Push-Location $repoDir
    git pull --ff-only 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Write-Ok "Repo actualizado"
    } else {
      Write-Warn "git pull no avanzo (cambios locales o offline). Continuando."
    }
    Pop-Location
  } else {
    if (Test-Path $repoDir) {
      Write-Warn "$repoDir existe pero esta incompleto. Borrando y volviendo a clonar..."
      Remove-Item $repoDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Host "  Clonando en $repoDir..."
    git clone https://github.com/santiagomirandac97/vidana-app.git $repoDir 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $repoDir "package.json"))) {
      Write-Fail "Falló el clone. Conexion a internet? Firewall corporativo?"
      throw "clone failed"
    }
    Write-Ok "Repo clonado"
  }

  # ─── 4. npm install ───────────────────────────────────────────────────

  Write-Step "Instalando dependencias (puede tardar varios minutos)"
  Push-Location $repoDir
  try {
    & npm install --no-audit --no-fund 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Fail "npm install falló. Revisa el log: $logFile"
      throw "npm install failed"
    }
    Write-Ok "Dependencias instaladas"
  } finally {
    Pop-Location
  }

  # ─── 5. Create .env.local ─────────────────────────────────────────────

  Write-Step "Configurando .env.local"
  $envFile = Join-Path $repoDir ".env.local"
  if (Test-Path $envFile) {
    Write-Ok ".env.local ya existe — no lo sobrescribo"
  } else {
    # Firebase web config — these are the NEXT_PUBLIC_* values and ship
    # in the public JS bundle, so they're not secret. Mirror of
    # apphosting.yaml.
    $envContent = @"
# Firebase web config (public — these ship in the bundle)
NEXT_PUBLIC_FIREBASE_PROJECT_ID=studio-2129569698-d805d
NEXT_PUBLIC_FIREBASE_APP_ID=1:650074038837:web:1b73aa8f5188f65b2b077c
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyDHgHHmFJiNGH3LVRaq9tqwchCpx8d71QY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=studio-2129569698-d805d.firebaseapp.com
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=studio-2129569698-d805d.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=650074038837

# Google Analytics (optional in dev — leave blank if you don't want events firing locally)
NEXT_PUBLIC_GA_MEASUREMENT_ID=

# App Check reCAPTCHA site key (leave blank in dev — App Check init is a no-op without it)
NEXT_PUBLIC_RECAPTCHA_SITE_KEY=
"@
    Set-Content -Path $envFile -Value $envContent -Encoding UTF8
    Write-Ok ".env.local creado en $envFile"
  }

  # ─── 6. Verify build ──────────────────────────────────────────────────

  Write-Step "Verificando que TypeScript compile (npm run typecheck)"
  Push-Location $repoDir
  try {
    $tcOutput = & npm run typecheck 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
      Write-Warn "typecheck reporto errores. Output:"
      Write-Host $tcOutput -ForegroundColor DarkGray
      Write-Host ""
      Write-Warn "(Algunos errores pueden ser pre-existentes en el repo — no es bloqueante para empezar a trabajar.)"
    } else {
      Write-Ok "TypeScript compila limpio"
    }
  } finally {
    Pop-Location
  }

  $installSucceeded = $true
} catch {
  Write-Host ""
  Write-Host "===================================================" -ForegroundColor Red
  Write-Host " [X] Setup no termino limpio." -ForegroundColor Red
  Write-Host "===================================================" -ForegroundColor Red
  Write-Host ""
  Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ""
  Write-Host "Log completo: $logFile" -ForegroundColor Yellow
  Write-Host "Mandale el archivo a Santiago." -ForegroundColor DarkGray
} finally {
  if ($transcriptStarted) {
    try { Stop-Transcript | Out-Null } catch {}
  }
  Write-Host ""
}

if ($installSucceeded) {
  Write-Host "===================================================" -ForegroundColor Green
  Write-Host " [OK] DEV SETUP LISTO" -ForegroundColor Green
  Write-Host "===================================================" -ForegroundColor Green
  Write-Host ""
  Write-Host "Para arrancar la app en local:" -ForegroundColor Cyan
  Write-Host "  cd `$HOME\vidana-app"
  Write-Host "  npm run dev"
  Write-Host ""
  Write-Host "Y abre http://localhost:9002 en tu browser."
  Write-Host "Iniciar sesion con: andres@vidana.com.mx (admin tier)" -ForegroundColor DarkGray
  Write-Host ""
  Write-Host "Antes de abrir cualquier PR, lee CONTRIBUTING.md:" -ForegroundColor Cyan
  Write-Host "  notepad `$HOME\vidana-app\CONTRIBUTING.md"
  Write-Host ""
}

if ($Host.Name -eq 'ConsoleHost') {
  Read-Host "Presiona Enter para cerrar"
}
