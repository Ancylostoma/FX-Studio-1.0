# On a real Windows, as an administrator: Windows keeps Juanita's port for itself, and the update script takes it back.
# Only Docker is simulated: it "starts" if the port can be used, as the real one does.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$text = (Get-Content -LiteralPath (Join-Path $here '../windows-update.ps1') -Raw) -replace '(?m)^Update-Marla\s*$', ''
. ([scriptblock]::Create($text))
function Check([bool]$Ok, [string]$What) { if (-not $Ok) { throw "FAILED: $What" }; Write-Host "ok: $What" -ForegroundColor Green }
function Keep-Port {
  # What Windows does by itself where its automatic ports start low.
  netsh int ipv4 delete excludedportrange protocol=tcp startport=8787 numberofports=1 | Out-Null
  net stop winnat /y | Out-Null
  netsh int ipv4 set dynamicport tcp start=8750 num=300 | Out-Null
  net start winnat | Out-Null
  Get-NetNat | Remove-NetNat -Confirm:$false
  New-NetNat -Name juanita-test -InternalIPInterfaceAddressPrefix 192.168.77.0/24 | Out-Null
  Start-Sleep -Seconds 2
}
$script:root = Join-Path $env:TEMP "juanita test $PID"
New-Item -ItemType Directory -Force $root | Out-Null
'KEY=1' | Set-Content -LiteralPath (Join-Path $root '.env')
$script:ups = 0; $script:running = $false
function docker {
  $global:LASTEXITCODE = 0
  $all = "$args"
  if ($all -like 'ps -a*') { return $script:root }
  if ($all -like 'ps -q*' -or $all -like 'compose ps*') { if ($script:running) { 'abc' }; return }
  if ($all -like 'compose up*') {
    $script:ups++
    if ($script:between) { & $script:between; $script:between = $null }
    if ((Get-MarlaPort 8787) -ne 'free') { Write-Host 'ports are not available: exposing port TCP 0.0.0.0:8787'; $global:LASTEXITCODE = 1 }
  }
}
function Invoke-RestMethod { [pscustomobject]@{ ok = $true } }
function Read-Host { Write-Host '<Intro>' }
$zip = "https://codeload.github.com/Ancylostoma/FX-Studio-1.0/zip/$env:GITHUB_SHA"
function Update { $script:ups = 0; $script:said = (Update-Marla -ZipUrl $zip *>&1 | ForEach-Object { "$_" }) -join "`n"; Write-Host $script:said }

Check ((Get-MarlaPort 8787) -eq 'free') 'the port is free at the start'
$other = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, 8787); $other.ExclusiveAddressUse = $true; $other.Start()
Write-Host "with another program that does not share it: $(Get-MarlaPort 8787)"
Check ((Get-MarlaPort 8787) -eq 'taken') 'another program is told from Windows'
Update
Check ($said -match 'Otro programa \(powershell\)') 'and it is named'
$other.Stop()

Keep-Port
netsh int ipv4 show excludedportrange protocol=tcp
Check ((Get-MarlaPort 8787) -eq 'reserved') 'Windows kept the port'
Update
Check ($said -match 'actualizada y funcionando' -and $ups -eq 1) 'taken back before building'
Get-Content (Join-Path ([System.IO.Path]::GetTempPath()) 'juanita-puerto.txt') | Out-Host
'--- active'; netsh int ipv4 show excludedportrange protocol=tcp | Out-Host
'--- persistent'; netsh int ipv4 show excludedportrange protocol=tcp store=persistent | Out-Host
'--- help'; netsh int ipv4 add excludedportrange ? | Out-Host
'--- registry'; Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters' | Out-String | Out-Host
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters' | Out-String | Out-Host
Check ((netsh int ipv4 show excludedportrange protocol=tcp store=persistent) -match '8787\s+8787') 'and it stays after a restart'
net stop winnat /y | Out-Null; net start winnat | Out-Null; Start-Sleep -Seconds 3
Check ((Get-MarlaPort 8787) -eq 'free') 'Windows goes round it when it starts again'

# Juanita was running, and Windows took the port when Docker let go of it.
$script:running = $true
$script:between = { Keep-Port; $script:running = $false }
Update
Check ($said -match 'actualizada y funcionando' -and $ups -eq 2) 'taken back after building'
Get-NetNat | Remove-NetNat -Confirm:$false
