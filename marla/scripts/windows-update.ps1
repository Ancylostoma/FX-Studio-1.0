<#
  Juanita: actualiza la instalacion de Windows conservando tu cuenta y tus datos.

  Uso (en cualquier ventana de PowerShell, con Docker Desktop abierto):
    irm https://raw.githubusercontent.com/Ancylostoma/FX-Studio-1.0/claude/youthful-sagan-8qrkgi/marla/scripts/windows-update.ps1 | iex

  Busca la carpeta donde esta instalada, descarga la version nueva, sustituye solo el programa
  y vuelve a construirlo. Nunca toca el .env (tu clave de cifrado) ni la base de datos.
  Este archivo va sin acentos ni BOM a proposito: se ejecuta directamente desde internet.
#>

function Update-Marla {
  param(
    [string]$Branch = 'claude/youthful-sagan-8qrkgi',
    [string]$ZipUrl = '',
    [string]$HealthUrl = 'http://localhost:8787/api/health',
    [int]$Attempts = 60
  )
  $ProgressPreference = 'SilentlyContinue'
  $work = Join-Path ([System.IO.Path]::GetTempPath()) ('marla-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  try {
    Write-Host '== Juanita: actualizando ==' -ForegroundColor Cyan

    # 1. Docker en marcha
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'No encuentro Docker. Abre Docker Desktop y repite.' }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw "Docker no esta en marcha. Abre Docker Desktop, espera a que indique 'Engine running' y repite." }

    # 2. Carpeta de la instalacion: Docker recuerda desde donde se arranco.
    # Acentos graves en la plantilla (y no comillas): Windows PowerShell 5.1 pierde las comillas dobles.
    $dirs = @(docker ps -a --filter 'label=com.docker.compose.project=marla' --format '{{.Label `com.docker.compose.project.working_dir`}}' | Where-Object { $_ } | Sort-Object -Unique)
    $root = $dirs | Where-Object { Test-Path -LiteralPath (Join-Path $_ '.env') } | Select-Object -First 1
    if (-not $root) { throw 'No encuentro la carpeta donde instalaste Juanita (la que tiene el archivo .env). No he cambiado nada. Enviame este mensaje.' }
    Write-Host "[ok] Instalacion encontrada: $root"
    $envFile = Join-Path $root '.env'
    $envHash = (Get-FileHash -LiteralPath $envFile).Hash

    # 3. Descargar la version nueva
    if (-not $ZipUrl) { $ZipUrl = "https://codeload.github.com/Ancylostoma/FX-Studio-1.0/zip/refs/heads/$Branch" }
    New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
    $zip = Join-Path $work 'marla.zip'
    Write-Host 'Descargando la version nueva...'
    try { Invoke-WebRequest -Uri $ZipUrl -OutFile $zip -UseBasicParsing -ErrorAction Stop }
    catch { throw "No se pudo descargar: $($_.Exception.Message). No he cambiado nada." }
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $work 'x') -ErrorAction Stop
    $new = Get-ChildItem -LiteralPath (Join-Path $work 'x') -Directory | ForEach-Object { Join-Path $_.FullName 'marla' } | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'docker-compose.yml') } | Select-Object -First 1
    if (-not $new) { throw 'La descarga no contiene Juanita. No he cambiado nada.' }
    if (Test-Path -LiteralPath (Join-Path $new '.env')) { throw 'La descarga trae un .env inesperado. No he cambiado nada.' }

    # 4. Sustituir el programa. Las carpetas de codigo se vacian antes, para no mezclar versiones.
    foreach ($code in @('apps/server/src', 'apps/web/src', 'packages/shared/src')) {
      $old = Join-Path $root $code
      if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction Stop }
    }
    Get-ChildItem -LiteralPath $new -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $root -Recurse -Force -ErrorAction Stop }
    if ((Get-FileHash -LiteralPath $envFile).Hash -ne $envHash) { throw 'El archivo .env ha cambiado y no deberia. Para y enviame este mensaje.' }
    Write-Host '[ok] Programa actualizado; tu .env sigue intacto'

    # 5. Construir y arrancar
    Write-Host 'Construyendo. Puede tardar entre 3 y 15 minutos; no cierres esta ventana...'
    Push-Location -LiteralPath $root
    try { docker compose up -d --build --remove-orphans; $code = $LASTEXITCODE } finally { Pop-Location }
    if ($code -ne 0) {
      throw "La construccion ha fallado. Tu cuenta y tus datos siguen a salvo. Si arriba pone '403 Forbidden', enciende Windscribe y repite el mismo comando. Si no, copia el error y enviamelo."
    }

    # 6. Esperar a que responda
    Write-Host 'Esperando a que Juanita responda...'
    for ($i = 0; $i -lt $Attempts; $i++) {
      try {
        if ((Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 5 -UseBasicParsing).ok) {
          Write-Host ''
          Write-Host 'Juanita esta actualizada y funcionando en http://localhost:8787' -ForegroundColor Green
          Write-Host "Carpeta de la extension de Chrome: $(Join-Path $root 'extension')"
          return
        }
      } catch { }
      Start-Sleep -Seconds 5
    }
    throw 'Juanita se ha construido pero no responde. Copia lo que sale arriba y enviamelo.'
  } catch {
    Write-Host ''
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  } finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

Update-Marla
