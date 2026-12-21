#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Cloud Gaming Rig temel yazilim yiginini kurar (Node.js, Tailscale, OpenSSH, Sunshine + MTT Virtual Display Driver, RustDesk).
#>
param(
    [switch]$UseApollo,
    [switch]$SkipRustDesk,
    [switch]$SkipVDD
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) {
    Write-Host "`n==> $msg" -ForegroundColor Cyan
}

function Install-WingetPackage($id, $label) {
    Write-Host "Kuruluyor / Kontrol ediliyor: $label ($id)..." -ForegroundColor Yellow
    winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne -1978335189) {
        Write-Warning "$label kurulumu sifir disi cikis kodu verdi ($LASTEXITCODE). Zaten kurulu olabilir."
    }
}

Write-Step "1/6 - Winget kontrol ediliyor"
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "winget bulunamadi. Microsoft Store uzerinden 'App Installer' guncelleyin."
}

Write-Step "2/6 - Node.js LTS ve Tailscale kuruluyor"
Install-WingetPackage "OpenJS.NodeJS.LTS" "Node.js LTS"
Install-WingetPackage "Tailscale.Tailscale" "Tailscale"

if (-not $SkipRustDesk) {
    Install-WingetPackage "RustDesk.RustDesk" "RustDesk (Yedek Uzak Masaustu)"
}

Write-Step "3/6 - Windows OpenSSH Server kuruluyor"
$sshCap = Get-WindowsCapability -Online | Where-Object Name -like "OpenSSH.Server*"
if ($sshCap.State -ne "Installed") {
    Add-WindowsCapability -Online -Name $sshCap.Name | Out-Null
    Write-Host "OpenSSH Server kuruldu." -ForegroundColor Green
} else {
    Write-Host "OpenSSH Server zaten kurulu." -ForegroundColor Green
}

Write-Step "4/6 - Streaming Sunucusu (Sunshine)"
$existingSunshineSvc = Get-Service -Name @("SunshineService", "sunshine") -ErrorAction SilentlyContinue | Select-Object -First 1
$existingSunshineExe = Test-Path "$env:ProgramFiles\Sunshine\sunshine.exe"

if ($UseApollo) {
    Write-Host "Apollo (SudoVDA) indiriliyor..." -ForegroundColor Yellow
    try {
        $release = Invoke-RestMethod -Uri "https://api.github.com/repos/ClassicOldSong/Apollo/releases/latest" -Headers @{ "User-Agent" = "CloudRigSetup" }
        $asset = $release.assets | Where-Object { $_.name -match "\.exe$" -and $_.name -notmatch "portable" } | Select-Object -First 1
        if ($asset) {
            $installerPath = Join-Path $env:TEMP $asset.name
            Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $installerPath
            Start-Process -FilePath $installerPath -Wait
        }
    } catch {
        Write-Warning "Apollo indirilemedi: $($_.Exception.Message)"
    }
} elseif ($existingSunshineSvc -or $existingSunshineExe) {
    Write-Host "Mevcut Sunshine kurulumu bulundu, dokunulmadan korunuyor." -ForegroundColor Green
} else {
    Install-WingetPackage "LizardByte.Sunshine" "Sunshine"
}

Write-Step "5/6 - Sanal Ekran Surucusu (MTT Virtual Display Driver - 90Hz HDR)"
if (-not $SkipVDD -and -not $UseApollo) {
    $existingVdd = Get-PnpDevice -Class Display -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match "Virtual Display|MttVDD|IddSampleDriver" }
    if ($existingVdd) {
        Write-Host "Sanal ekran surucusu zaten kurulu: $($existingVdd.FriendlyName)" -ForegroundColor Green
    } else {
        Write-Host "MTT Virtual Display Driver en son surumu indiriliyor..." -ForegroundColor Yellow
        try {
            $vddRelease = Invoke-RestMethod -Uri "https://api.github.com/repos/VirtualDrivers/Virtual-Display-Driver/releases/latest" -Headers @{ "User-Agent" = "CloudRigSetup" }
            $vddAsset = $vddRelease.assets | Where-Object { $_.name -match "\.exe$|\.msi$" } | Select-Object -First 1
            if ($vddAsset) {
                $vddInstaller = Join-Path $env:TEMP $vddAsset.name
                Invoke-WebRequest -Uri $vddAsset.browser_download_url -OutFile $vddInstaller
                Write-Host "VDD kurulum sihirbazi baslatiliyor..." -ForegroundColor Yellow
                Start-Process -FilePath $vddInstaller -Wait
            } else {
                Write-Warning "VDD kurulum dosyasi otomatik bulunamadi. Manuel indirin: https://github.com/VirtualDrivers/Virtual-Display-Driver/releases"
            }
        } catch {
            Write-Warning "VDD indirilemedi: $($_.Exception.Message)"
            Write-Host "Manuel indirme: https://github.com/VirtualDrivers/Virtual-Display-Driver/releases" -ForegroundColor Yellow
        }
    }

    $vddPresetSrc = Join-Path $PSScriptRoot "vdd-deck-oled-settings.xml"
    $vddTargetDir = "C:\VirtualDisplayDriver"
    if ((Test-Path $vddPresetSrc) -and (Test-Path $vddTargetDir)) {
        Copy-Item -Path $vddPresetSrc -Destination (Join-Path $vddTargetDir "vdd_settings.xml") -Force
        Write-Host "Steam Deck OLED profili (1280x800@90Hz, 2560x1600@90Hz, HDR) C:\VirtualDisplayDriver\vdd_settings.xml konumuna kopyalandi." -ForegroundColor Green
    } else {
        Write-Host "Not: VDD kurulumundan sonra $vddPresetSrc dosyasini C:\VirtualDisplayDriver\vdd_settings.xml olarak kopyalayabilirsiniz." -ForegroundColor Yellow
    }
}

Write-Step "6/6 - Sysinternals Autologon Hatirlatmasi"
Write-Host @"
Monitorsuz acilista Windows'un sifre ekraninda takilmamasi icin:
1. Sysinternals Autologon aracini indirin: https://learn.microsoft.com/sysinternals/downloads/autologon
2. Yonetici olarak calistirip Windows kullanici adinizi ve sifrenizi girin, 'Enable' tiklayin.
(Ayrica Tailscale oturumu acmayi unutmayin: 'tailscale up')
"@ -ForegroundColor Magenta

Write-Host "`nTemel kurulum tamamlandi! Siradaki adim: 02-harden-headless.ps1" -ForegroundColor Green
