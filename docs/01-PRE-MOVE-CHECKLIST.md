# 1. Taşıma Öncesi Kontrol Listesi (Pre-Move Checklist)

Bu adımları kasayı aile evine getirmeden önce, **monitör ve klavye bağlıyken** tamamlayın.

---

## A. BIOS Ayarları (Kritik)

Bilgisayar açılırken `DEL` veya `F2` ile BIOS'a girin ve anakart markanıza göre aşağıdaki ayarları yapın:

| Ayar Amacı | ASUS | MSI | Gigabyte | ASRock | Hedef Değer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wake-on-LAN** | APM Configuration → Power On By PCI-E | Wake Up Event Setup → Resume By PCI-E Device | Settings → Platform Power → Wake on LAN | ACPI Configuration → PCIE Devices Power On | **Enabled** |
| **ErP (Bekleme Gücü)** | APM Configuration → ErP Ready | Power Management → EuP 2013 | Platform Power → ErP | Deep Sleep | **Disabled** |
| **Elektrik Kesintisi Sonrası** | APM Configuration → Restore AC Power Loss | Restore after AC Power Loss | AC BACK | Restore on AC/Power Loss | **Power On** |
| **Fast Boot** | Boot → Fast Boot | Boot → Fast Boot | BIOS → Fast Boot | Boot → Fast Boot | **Disabled** |

> [!IMPORTANT]
> **Restore AC Power Loss = Power On** ayarı, akıllı priz ile kasayı sıfırdan açabilmeniz (hard reset / cold boot) için zorunludur.

---

## B. Windows Otomatik Oturum (Autologon)

Kasa monitörsüz açıldığında Windows kilit ekranında takılı kalmaması için:
1. [Sysinternals Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon) aracını indirin ve yönetici olarak çalıştırın.
2. Windows kullanıcı adınızı ve şifrenizi girip **Enable** butonuna basın.
3. Bu işlem Apollo'nun masaüstünü ve Steam'i oturum açılmış şekilde yakalamasını garantiler.

---

## C. Otomasyon Scriptlerini Çalıştırma

Bu proje klasörünü Windows kasasına kopyalayın (ör. `C:\CloudRig`), PowerShell'i **Yönetici olarak (Run as Administrator)** açın ve sırayla çalıştırın:

```powershell
cd C:\CloudRig\scripts\windows
Set-ExecutionPolicy -Scope Process Bypass

# 1. Temel yazılımları kur (Node.js, Tailscale, OpenSSH, MTT Virtual Display Driver, RustDesk)
# Mevcut Sunshine kurulumun varsa korunur, yoksa otomatik kurulur
.\01-install-stack.ps1

# 2. Headless & Wake-on-LAN sertleştirmesi
.\02-harden-headless.ps1

# 3. Cloud Rig Panel'i Windows servisi (Scheduled Task) olarak kur
.\03-install-panel-service.ps1

# 4. Taşıma öncesi uçuş kontrolü
.\04-verify-rig.ps1
```

Kurulum sırasında oluşturulan `rig-info.txt` dosyasındaki **MAC Adresi**, **LAN IP** ve **Tailscale IP** bilgilerini not alın.

---

## D. Sunshine + Sanal Ekran (VDD) Ayarları

Monitörü çıkarmadan önce **Sunshine Web Arayüzü**nü (`https://localhost:47990`) açın:
1. **Configuration → Audio/Video → Display Device Id:** Sanal ekranın (`Virtual Display` / VDD) çıktı adını seçin (böylece fiziksel monitör yokken bile her zaman sanal ekran yakalanır).
2. **Configuration → NVIDIA NVENC Encoder:** Preset `P1`–`P4` arası, Tuning `Low Latency`, Two-Pass `Quarter Resolution` veya `Disabled`.
3. Windows **Ayarlar → Sistem → Ekran** üzerinden sanal ekranı seçip **HDR Kullan (Use HDR)** seçeneğini açın ve çözünürlüğü `1280×800 @ 90Hz` olarak ayarlayın.

---

## E. Diğer Evde İnternet Yoksa (USB + 3 Dakikalık Mobil Hotspot Akışı)

1. **İnternetsiz (USB'den):** BIOS ayarlarını yapın, MTT Virtual Display Driver + `vdd_settings.xml` + Autologon + Node.js + Tailscale + RustDesk kurulumlarını tamamlayın; `02-harden-headless.ps1` ve `03-install-panel-service.ps1` scriptlerini çalıştırın (`02` scripti Ethernet kablosu takılı olmasa bile WoL ve MAC adresini yakalar, yeni modemde sorun çıkmaması için Firewall'u yerel ağ + Tailscale'e açar).
2. **Mobil Hotspot (~5-10 MB):** Telefonun internet paylaşımını açıp hem PC'yi hem Steam Deck'i aynı hotspot'a bağlayın. PC'de Tailscale oturumu açın (`tailscale set --unattended`) ve Steam Deck Moonlight ile PC'yi **eşleştirin (PIN girin)**.
3. **Aile evine gelince:** Sadece elektrik (akıllı priz) ve Ethernet'i takıp kasayı açın. Telefon/Deck'ten `http://<tailscale-ip>:8787` adresine girip yeni LAN IP'yi görün ve modemden sabitleyin.

---

## F. Zorunlu "Monitörsüz Test" (Kasayı Paketlemeden Önce!)

Kasayı taşımadan önce mutlaka şu testi yapın:
1. Kasayı kapatın ve **monitör kablosunu (HDMI/DP), klavyeyi ve fareyi tamamen çıkarın**.
2. Steam Deck'ten veya telefondan **Wake-on-LAN** gönderin (veya güç tuşuna bir kez basın).
3. Steam Deck'te Moonlight uygulamasını açıp kasaya bağlanın.
4. MTT Virtual Display Driver sanal ekranının **1280×800 @ 90Hz HDR** olarak geldiğini, oyunun açıldığını ve sesin Deck'e aktığını doğrulayın.
5. Her şey sorunsuzsa kasayı paketleyip aile evine getirebilirsiniz!
