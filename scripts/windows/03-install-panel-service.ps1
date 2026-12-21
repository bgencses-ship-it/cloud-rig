#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Cloud Rig Panel'i Windows Baslangic Gorevi (SYSTEM) olarak kurar ve baslatir.
#>
param(
    [string]$Pin = "",
    [int]$Port = 8787,
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$panelDir = Join-Path $repoRoot "rig-panel"
$serverJs = Join-Path $panelDir "src\server.js"
$configPath = Join-Path $panelDir "config.json"

if (-not (Test-Path $serverJs)) {
    throw "server.js bulunamadi: $serverJs"
}

$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    $fallbackNode = "C:\Program Files\nodejs\node.exe"
    if (Test-Path $fallbackNode) {
        $nodePath = $fallbackNode
    } else {
        throw "node.exe bulunamadi. Once 01-install-stack.ps1 calistirin."
    }
} else {
    $nodePath = $nodeCmd.Source
}

Write-Host "Node.js: $nodePath" -ForegroundColor Cyan

if (-not (Test-Path $configPath) -or $Force) {
    if (-not $Pin) {
        $Pin = Read-Host "Panel giris PIN kodunu belirleyin (varsayilan icin Enter -> 2468)"
        if (-not $Pin) { $Pin = "2468" }
    }
    $cfgObj = @{
        hostName = $env:COMPUTERNAME
        port = $Port
        bindAddress = "0.0.0.0"
        pin = $Pin
        activeProfileId = "deck-oled-native"
        watchdog = @{
            enabled = $false
            idleMinutes = 30
            autoHealStreaming = $true
        }
        smartPlug = @{
            enabled = $false
            webhookUrl = ""
            authHeader = ""
        }
    }
    $jsonOut = $cfgObj | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText($configPath, $jsonOut, (New-Object System.Text.UTF8Encoding $false))
    Write-Host "config.json olusturuldu (PIN ilk acilista otomatik hash'lenecektir)." -ForegroundColor Green
} else {
    Write-Host "Mevcut config.json korunuyor (-Force ile uzerine yazabilirsiniz)." -ForegroundColor Yellow
}

$taskName = "CloudRigPanel"
$action = New-ScheduledTaskAction -Execute $nodePath -Argument "`"$serverJs`"" -WorkingDirectory $panelDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Days 0) `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -StartWhenAvailable

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null

Start-ScheduledTask -TaskName $taskName
Write-Host "Gorev baslatildi, saglik kontrolu yapiliyor..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:${Port}/api/health" -TimeoutSec 5
    if ($health.ok) {
        Write-Host "`nBASARILI! Cloud Rig Panel calisiyor (Port: $Port, Host: $($health.hostName))" -ForegroundColor Green
    } else {
        Write-Warning "Panel yanit verdi ancak ok=false dondu."
    }
} catch {
    Write-Warning "Saglik kontrolu basarisiz: $($_.Exception.Message)"
    Write-Host "Manuel test icin: node `"$serverJs`"" -ForegroundColor Yellow
}
