<#
.SYNOPSIS
    Kasayi tasimadan once tum Cloud Gaming Rig gereksinimlerini kontrol eder (Pre-Move Flight Check).
#>
param(
    [int]$PanelPort = 8787
)

$results = @()

function Add-Check($name, $passed, $detail) {
    $script:results += [PSCustomObject]@{
        Kontrol = $name
        Durum   = if ($passed) { "TAMAM" } else { "EKSIK" }
        Detay   = $detail
    }
}

# 1. NVIDIA GPU & nvidia-smi
$smi = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
if (-not $smi -and (Test-Path "C:\Windows\System32\nvidia-smi.exe")) {
    $smi = Get-Item "C:\Windows\System32\nvidia-smi.exe"
}
if ($smi) {
    $smiPath = if ($smi.Source) { $smi.Source } else { $smi.FullName }
    $gpuName = (& $smiPath --query-gpu=name --format=csv,noheader 2>$null | Select-Object -First 1)
    Add-Check "NVIDIA GPU & nvidia-smi" ([bool]$gpuName) ($gpuName -join ", ")
} else {
    Add-Check "NVIDIA GPU & nvidia-smi" $false "nvidia-smi bulunamadi"
}

# 2. Ethernet & WoL (kablo takili olmasa bile fiziksel Ethernet kartini kontrol et)
$eth = Get-NetAdapter -Physical | Where-Object {
    ($_.MediaType -match "802\.3|Ethernet" -or $_.Name -match "Ethernet") -and
    $_.InterfaceDescription -notmatch "Wi-Fi|Wireless|Bluetooth|Virtual|TAP|Tailscale"
} | Select-Object -First 1
if (-not $eth) {
    $eth = Get-NetAdapter -Physical | Where-Object {
        $_.InterfaceDescription -notmatch "Wi-Fi|Wireless|Bluetooth|Virtual|TAP|Tailscale"
    } | Select-Object -First 1
}
if ($eth) {
    $wolProp = Get-NetAdapterAdvancedProperty -Name $eth.Name -RegistryKeyword "*WakeOnMagicPacket" -ErrorAction SilentlyContinue
    $wolOk = ($null -eq $wolProp) -or ($wolProp.RegistryValue -contains "1")
    $cableNote = if ($eth.Status -eq "Up") { "Kablo bagli" } else { "Kablo takili degil - WoL hazir" }
    Add-Check "Ethernet & Wake-on-LAN" $wolOk "$($eth.Name) ($cableNote) / MAC: $($eth.MacAddress)"
} else {
    Add-Check "Ethernet & Wake-on-LAN" $false "Fiziksel Ethernet adaptoru bulunamadi"
}

# 3. Fast Startup & Hibernate
$pwrKey = "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power"
$hiberboot = (Get-ItemProperty -Path $pwrKey -Name "HiberbootEnabled" -ErrorAction SilentlyContinue).HiberbootEnabled
$fastBootOff = ($hiberboot -eq 0) -or ($null -eq $hiberboot)
Add-Check "Fast Startup Kapali" $fastBootOff "HiberbootEnabled = $hiberboot"

# 4. Streaming Service (Sunshine / Apollo)
$streamSvc = Get-Service -Name @("SunshineService","sunshine","ApolloService","Apollo") -ErrorAction SilentlyContinue | Select-Object -First 1
if ($streamSvc) {
    Add-Check "Streaming Sunucusu ($($streamSvc.Name))" ($streamSvc.Status -eq "Running") "Durum: $($streamSvc.Status)"
} else {
    Add-Check "Streaming Sunucusu (Sunshine/Apollo)" $false "Servis bulunamadi"
}

# 4b. Virtual Display Driver (MTT VDD)
$vddDev = Get-PnpDevice -Class Display -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match "Virtual Display|MttVDD|IddSampleDriver|SudoMaker" } | Select-Object -First 1
if ($vddDev) {
    Add-Check "Sanal Ekran Surucusu (VDD)" ($vddDev.Status -eq "OK") "$($vddDev.FriendlyName) ($($vddDev.Status))"
} else {
    Add-Check "Sanal Ekran Surucusu (VDD)" $false "Monitorsuz kullanim icin MTT VDD kurun"
}

# 5. Tailscale
$tsCmd = Get-Command tailscale -ErrorAction SilentlyContinue
$tsExe = if ($tsCmd) { $tsCmd.Source } elseif (Test-Path "C:\Program Files\Tailscale\tailscale.exe") { "C:\Program Files\Tailscale\tailscale.exe" } else { $null }
$tsIp = if ($tsExe) { (& $tsExe ip -4 2>$null | Select-Object -First 1) } else { $null }
Add-Check "Tailscale Baglantisi" ([bool]$tsIp) $(if ($tsIp) { "IP: $tsIp" } else { "Tailscale oturumu acilmamis" })

# 6. OpenSSH
$ssh = Get-Service -Name sshd -ErrorAction SilentlyContinue
Add-Check "OpenSSH Kurtarma Servisi" ($ssh -and $ssh.Status -eq "Running") $(if ($ssh) { "Durum: $($ssh.Status)" } else { "Kurulu degil" })

# 7. Cloud Rig Panel
try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:${PanelPort}/api/health" -TimeoutSec 3
    Add-Check "Cloud Rig Panel (:$PanelPort)" ($health.ok -eq $true) "Host: $($health.hostName)"
} catch {
    Add-Check "Cloud Rig Panel (:$PanelPort)" $false "Erisilemiyor"
}

Write-Host "`n=== CLOUD RIG TASIMA ONCESI KONTROL LISTESI ===" -ForegroundColor Cyan
$results | Format-Table -AutoSize

$failed = ($results | Where-Object { $_.Durum -eq "EKSIK" }).Count
if ($failed -eq 0) {
    Write-Host "TUM KONTROLLER BASARILI! Simdi son test olarak monitor kablosunu cikarip yeniden baslatarak baglanmayi deneyin." -ForegroundColor Green
} else {
    Write-Host "$failed adet eksik kontrol var. Yukaridaki detaylari inceleyin." -ForegroundColor Yellow
}
