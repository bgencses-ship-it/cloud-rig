#Requires -RunAsAdministrator
<#
.SYNOPSIS
    CloudRig.zip icindeki guncel rig-panel dosyalarini config.json'u koruyarak kurar ve servisi yeniden baslatir.
#>
param(
    [string]$ZipPath = "$env:USERPROFILE\Downloads\CloudRig.zip",
    [string]$InstallDir = "C:\CloudRig\CloudRig"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ZipPath)) {
    throw "Guncelleme paketi bulunamadi: $ZipPath"
}

$tempExtract = Join-Path $env:TEMP "CloudRigUpdate"
Remove-Item -Path $tempExtract -Recurse -Force -ErrorAction SilentlyContinue
Expand-Archive -Path $ZipPath -DestinationPath $tempExtract -Force

$srcPanel = Join-Path $tempExtract "rig-panel"
if (-not (Test-Path $srcPanel)) {
    $nested = Get-ChildItem -Path $tempExtract -Directory | Select-Object -First 1
    if ($nested) {
        $srcPanel = Join-Path $nested.FullName "rig-panel"
    }
}

$dstPanel = Join-Path $InstallDir "rig-panel"
if (-not (Test-Path (Join-Path $srcPanel "src"))) {
    throw "Gecerli rig-panel klasoru bulunamadi: $srcPanel"
}

Write-Host "Panel dosyalari guncelleniyor (config.json korunuyor)..." -ForegroundColor Cyan
Copy-Item -Path (Join-Path $srcPanel "src\*") -Destination (Join-Path $dstPanel "src") -Recurse -Force
Copy-Item -Path (Join-Path $srcPanel "public\*") -Destination (Join-Path $dstPanel "public") -Recurse -Force

Stop-ScheduledTask -TaskName "CloudRigPanel" -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
Start-ScheduledTask -TaskName "CloudRigPanel"
Start-Sleep -Seconds 2

$health = Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/health" -TimeoutSec 5
Write-Host "Guncelleme tamam! Panel calisiyor: $($health.hostName) (ok=$($health.ok))" -ForegroundColor Green
Remove-Item -Path $tempExtract -Recurse -Force -ErrorAction SilentlyContinue
