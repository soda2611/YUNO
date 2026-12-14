$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$YunoRoot = (Resolve-Path (Join-Path $ScriptDir '..')).Path

Write-Host '==========================================' -ForegroundColor Cyan
Write-Host '  YUNO - Windows Fresh Machine Setup'
Write-Host '==========================================' -ForegroundColor Cyan

function Test-NodeReady {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
  if (-not $nodeCmd -or -not $npmCmd) { return $false }
  try {
    $major = [int](& node -p "process.versions.node.split('.')[0]")
    return $major -ge 20
  } catch {
    return $false
  }
}

if (-not (Test-NodeReady)) {
  Write-Host '[YUNO] Node.js >= 20 not found.' -ForegroundColor Yellow
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    $ans = Read-Host 'Install Node.js LTS automatically via winget? [Y/n]'
    if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match '^[Yy]$') {
      & winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements
      # Refresh PATH for current session
      $env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')
    }
  }
  if (-not (Test-NodeReady)) {
    Write-Host '[YUNO] Please install Node.js >= 20 from https://nodejs.org/ and re-run this script.' -ForegroundColor Red
    exit 1
  }
}

Write-Host "[YUNO] Using Node.js $(& node -v)" -ForegroundColor Green

Push-Location $YunoRoot
try {
  if (-not (Test-Path (Join-Path $YunoRoot 'node_modules'))) {
    Write-Host '[YUNO] Installing dependencies...'
    & npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  if (-not (Test-Path (Join-Path $YunoRoot 'apps/core/dist/index.js')) -or -not (Test-Path (Join-Path $YunoRoot 'apps/mobile/dist/index.html'))) {
    Write-Host '[YUNO] Building YUNO workspaces...'
    & npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  & node (Join-Path $YunoRoot 'scripts/install-native-host.mjs')

  Write-Host ''
  Write-Host '[YUNO] Setup complete!' -ForegroundColor Green
  Write-Host '  1. Load apps/extension in Edge/Chrome (Developer mode -> Load unpacked).'
  Write-Host '  2. Click the YUNO Extension icon -> Start Server & Launch TV!'
  Write-Host ''

  $launchNow = Read-Host 'Start YUNO Core & open TV browser now? [Y/n]'
  if ([string]::IsNullOrWhiteSpace($launchNow) -or $launchNow -match '^[Yy]$') {
    & npm run start:tv
  }
} finally {
  Pop-Location
}
