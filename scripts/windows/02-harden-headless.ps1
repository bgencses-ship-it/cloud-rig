#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Windows 11'i monitorsuz (Headless) kullanim, Wake-on-LAN ve uzaktan yonetim icin sertlestirir.
    Ethernet kablosu takili olmasa bile fiziksel Ethernet kartini bulup yapilandirir ve yeni modemde
    Public ag profili engeline takilmamak icin yerel ag + Tailscale IP araliklarina izin verir.
#>
param(
    [int]$PanelPort = 8787
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) {
    Write-Host "`n==> $msg" -ForegroundColor Cyan
}

Write-Step "1/6 - Hibernate ve Fast Startup (Hizli Baslatma) kapatiliyor"
powercfg /h off
$pwrKey = "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power"
if (Test-Path $pwrKey) {
    Set-ItemProperty -Path $pwrKey -Name "HiberbootEnabled" -Value 0 -Type DWord
}
Write-Host "Hibernate ve Fast Startup kapatildi (WoL uyandirma kararlılığı icin)." -ForegroundColor Green

Write-Step "2/6 - Guc plani ayarlaniyor (Ekran/Uyku zaman asimi 0 - Watchdog yonetecek)"
powercfg /change monitor-timeout-ac 0
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_PCIEXPRESS ASPM 0
powercfg /setactive SCHEME_CURRENT

Write-Step "3/6 - Fiziksel Ethernet adaptoru Wake-on-LAN icin yapilandiriliyor (kablo takili olmasa bile)"
$ethAdapters = Get-NetAdapter -Physical | Where-Object {
    ($_.MediaType -match "802\.3|Ethernet" -or $_.Name -match "Ethernet") -and
    $_.InterfaceDescription -notmatch "Wi-Fi|Wireless|Bluetooth|Virtual|TAP|Tailscale"
}
if (-not $ethAdapters) {
    $ethAdapters = Get-NetAdapter -Physical | Where-Object {
        $_.InterfaceDescription -notmatch "Wi-Fi|Wireless|Bluetooth|Virtual|TAP|Tailscale"
    }
}

foreach ($nic in $ethAdapters) {
    Write-Host "Adaptor bulundu: $($nic.Name) | Durum: $($nic.Status) | MAC: $($nic.MacAddress)" -ForegroundColor Yellow
    $wolProps = @(
        @{ Name = "*WakeOnMagicPacket"; Value = "1" },
        @{ Name = "*WakeOnPattern"; Value = "0" },
        @{ Name = "*EEE"; Value = "0" },
        @{ Name = "EEELinkAdvertisement"; Value = "0" }
    )
    foreach ($p in $wolProps) {
        $existing = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword $p.Name -ErrorAction SilentlyContinue
        if ($existing) {
            Set-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword $p.Name -RegistryValue $p.Value -NoRestart -ErrorAction SilentlyContinue
        }
    }
    Enable-NetAdapterPowerManagement -Name $nic.Name -WakeOnMagicPacket -ErrorAction SilentlyContinue
}

Write-Step "4/6 - OpenSSH Server etkinlestiriliyor"
if (Get-Service -Name sshd -ErrorAction SilentlyContinue) {
    Set-Service -Name sshd -StartupType Automatic
    Start-Service sshd
    Write-Host "OpenSSH aktif ve otomatik baslangica alindi." -ForegroundColor Green
} else {
    Write-Warning "sshd servisi bulunamadi. Once 01-install-stack.ps1 calistirin."
}

Write-Step "5/6 - Yeni Modem / Public Ag Engeline Karsi Guvenlik Duvari Kurallari"
# Sadece yerel ag (RFC1918) ve Tailscale (CGNAT 100.64.0.0/10) IP'lerine tum profillerde (Profile Any) izin ver.
$trustedSubnets = @("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12", "100.64.0.0/10")

$rules = @(
    @{ Name = "CloudRigPanel-TCP-$PanelPort"; Display = "Cloud Rig Panel ($PanelPort)"; Protocol = "TCP"; Ports = @("$PanelPort") },
    @{ Name = "CloudRig-Sunshine-TCP"; Display = "Cloud Rig Sunshine (TCP)"; Protocol = "TCP"; Ports = @("47984", "47989", "47990", "48010") },
    @{ Name = "CloudRig-Sunshine-UDP"; Display = "Cloud Rig Sunshine (UDP)"; Protocol = "UDP"; Ports = @("47998", "47999", "48000", "48002", "48010") },
    @{ Name = "CloudRig-OpenSSH-TCP"; Display = "Cloud Rig OpenSSH (22)"; Protocol = "TCP"; Ports = @("22") }
)

foreach ($r in $rules) {
    Remove-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue
    New-NetFirewallRule `
        -Name $r.Name `
        -DisplayName $r.Display `
        -Enabled True `
        -Direction Inbound `
        -Protocol $r.Protocol `
        -LocalPort $r.Ports `
        -RemoteAddress $trustedSubnets `
        -Profile Any `
        -Action Allow | Out-Null
}
Write-Host "Panel, Sunshine ve SSH kurallari yerel ag + Tailscale icin tum ag profillerinde acildi." -ForegroundColor Green

Write-Step "6/6 - Tailscale Unattended Mod ve Sistem Bilgisi Kaydi"
if (Get-Command tailscale -ErrorAction SilentlyContinue) {
    tailscale set --unattended 2>$null
}

$primaryNic = $ethAdapters | Select-Object -First 1
$lanIp = $null
if ($primaryNic -and $primaryNic.Status -eq "Up") {
    $lanIp = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $primaryNic.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress
}
$tsIp = (tailscale ip -4 2>$null | Select-Object -First 1)

$lanDisplay = if ($lanIp) { $lanIp } else { "(Ethernet takili degil - aile evinde modemden otomatik alinacak ve Panel'de gorunecek)" }
$panelLanUrl = if ($lanIp) { "http://${lanIp}:${PanelPort}" } else { "(Aile evinde atanacak)" }
$panelTsUrl = if ($tsIp) { "http://${tsIp}:${PanelPort}" } else { "(Tailscale girisi sonrasi olusur)" }

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$infoPath = Join-Path $repoRoot "rig-info.txt"
$infoContent = @"
=== CLOUD RIG BILGILERI ===
Tarih        : $(Get-Date -Format "yyyy-MM-dd HH:mm:ss")
Hostname     : $env:COMPUTERNAME
MAC (WoL)    : $($primaryNic.MacAddress)
LAN IP       : $lanDisplay
Tailscale IP : $tsIp
Panel URL    : $panelLanUrl
Tailscale URL: $panelTsUrl
"@
Set-Content -Path $infoPath -Value $infoContent -Encoding UTF8
Write-Host "`n$infoContent" -ForegroundColor Green
Write-Host "Bilgiler kaydedildi: $infoPath" -ForegroundColor Cyan
