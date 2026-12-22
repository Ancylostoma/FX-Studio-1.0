<#
  Juanita: instalación del servidor en Windows con Docker Desktop.

  Uso (PowerShell abierto dentro de la carpeta "marla"):
    powershell -ExecutionPolicy Bypass -File scripts\windows-setup.ps1

  Se puede repetir sin peligro: nunca sobrescribe un .env existente,
  porque contiene la clave que cifra tus credenciales.
#>

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Stop-WithError([string]$message) {
  Write-Host ''
  Write-Host "ERROR: $message" -ForegroundColor Red
  exit 1
}

Write-Host '== Juanita: preparando el servidor ==' -ForegroundColor Cyan

# 1. Docker instalado y en marcha
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Stop-WithError 'No encuentro Docker. Instala Docker Desktop (https://www.docker.com/products/docker-desktop/), ábrelo y vuelve a ejecutar este script.'
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Stop-WithError "Docker está instalado pero no está en marcha. Abre Docker Desktop, espera a que indique 'Engine running' y repite."
}
Write-Host '[ok] Docker está en marcha'

# 2. Configuración (.env) con contraseña y clave de cifrado aleatorias
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
  Write-Host '[ok] Ya existe .env: lo conservo'
} else {
  $example = Join-Path $root '.env.example'
  if (-not (Test-Path $example)) { Stop-WithError "No encuentro .env.example. Ejecuta el script dentro de la carpeta 'marla'." }
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $keyBytes = New-Object byte[] 32
  $rng.GetBytes($keyBytes)
  $key = [Convert]::ToBase64String($keyBytes)
  $pwBytes = New-Object byte[] 18
  $rng.GetBytes($pwBytes)
  $password = [Convert]::ToBase64String($pwBytes) -replace '[+/=]', 'x'
  $text = [System.IO.File]::ReadAllText($example) -replace "`r`n", "`n"
  $text = $text -replace 'change-me-strong-password', $password
  $text = $text -replace '(?m)^MARLA_ENCRYPTION_KEY=.*$', "MARLA_ENCRYPTION_KEY=$key"
  [System.IO.File]::WriteAllText($envFile, $text)  # UTF-8 sin BOM
  Write-Host '[ok] Creado .env con contraseña y clave de cifrado nuevas'
}

# 3. Construir e iniciar
Write-Host 'Construyendo e iniciando Juanita. La primera vez tarda entre 5 y 15 minutos...'
docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
  Stop-WithError 'docker compose ha fallado. Copia el texto de error de arriba y envíamelo.'
}

# 4. Esperar a que responda
Write-Host 'Esperando a que el servidor responda...'
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $health = Invoke-RestMethod -Uri 'http://localhost:8787/api/health' -TimeoutSec 5 -UseBasicParsing
    if ($health.ok) { $healthy = $true; break }
  } catch { }
  Start-Sleep -Seconds 5
}
if (-not $healthy) {
  Stop-WithError "El servidor no responde. Ejecuta 'docker compose logs api' y envíame lo que salga."
}

Write-Host ''
Write-Host 'Juanita está funcionando en http://localhost:8787' -ForegroundColor Green
Write-Host 'Siguiente paso: abre esa dirección en Edge o Chrome y crea tu cuenta.'
Write-Host 'IMPORTANTE: guarda una copia del archivo .env en un lugar seguro (USB, gestor de contraseñas).'
Write-Host '            Contiene la clave que cifra tus credenciales; si la pierdes, tendrás que volver a introducirlas.'
if ($env:OS -eq 'Windows_NT') { Start-Process 'http://localhost:8787' }
