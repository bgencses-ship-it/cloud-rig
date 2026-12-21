# Cloud Rig — Kişisel Headless Cloud Gaming Sistemi

Monitör, klavye ve fare bağlamadan sadece **elektrik + Ethernet** ile çalışan bir Windows 11 + NVIDIA oyun kasasını, **Steam Deck OLED (90Hz HDR)** cihazına hem ev içinden (LAN) hem dışarıdan (Tailscale) düşük gecikmeyle stream etmek ve yönetmek için hazırlanmış tam paket.

## Sistem Mimarisi

```text
+-------------------------------------------------------------------+
|               Aile Evi (Monitörsüz / Headless Kasa)               |
|  Windows 11 + NVIDIA GPU + Ethernet + Akıllı Priz (Failsafe)      |
|                                                                   |
|  [Sunshine + MTT VDD] --> Sanal 1280x800@90Hz / 2560x1600 HDR     |
|  [Cloud Rig Panel]    --> http://LAN:8787 (Telemetry, Watchdog)   |
|  [Tailscale + SSH]    --> Dış ağ erişimi ve acil kurtarma         |
+-------------------------------------------------------------------+
           ^                                        ^
           | LAN (Moonlight)                        | Tailscale VPN
           v                                        v
+-------------------------------+    +------------------------------+
|     Steam Deck OLED (90Hz)    |    |    Telefon / Dış Ağ (4G/5G)  |
|  - Moonlight (HDR + AV1/HEVC) |    |  - Cloud Rig Panel (PWA)     |
|  - Wake & Stream Kısayolu     |    |  - Akıllı Priz Uygulaması    |
+-------------------------------+    +------------------------------+
```

## Paket İçeriği

- **`rig-panel/`**: Sıfır harici bağımlılıklı Node.js (>=20) kontrol paneli, OLED-siyah PWA arayüzü, canlı GPU/CPU telemetrisi (SSE), boşta otomatik uyku Watchdog'u, İndirme Modu (Caffeinate), servis kurtarma ve süreç sonlandırma.
- **`scripts/windows/`**: Kurulum, headless sertleştirme, SYSTEM servisi kurulumu ve taşıma öncesi uçuş kontrolü PowerShell scriptleri.
- **`scripts/deck/`**: Steam Deck için Wake-on-LAN başlatıcı (`rig-wake.py`) ve Game Mode kısayol kurulumu (`install-deck-shortcuts.sh`).
- **`docs/`**: Taşıma öncesi BIOS/Windows kontrol listesi, ağ/akıllı priz rehberi, Steam Deck OLED Moonlight ayarları ve sorun giderme kılavuzu.

## Mac / Linux Üzerinde Hemen Önizleme (Simülasyon Modu)

Paneli Windows kasasına taşımadan önce kendi bilgisayarınızda test edebilirsiniz:

```bash
cd rig-panel
npm run mock
```

Tarayıcıdan `http://localhost:8787` adresini açın.
- **Varsayılan PIN:** `2468`
- Panelde **Simülasyon: Stream Başlat/Durdur** butonu ile aktif oyun akışı, GPU yükü ve Watchdog davranışını canlı test edebilirsiniz.

## Kurulum Sırası

1. **Diğer evde (monitör/klavye bağlıyken):** [docs/01-PRE-MOVE-CHECKLIST.md](docs/01-PRE-MOVE-CHECKLIST.md) adımlarını tamamlayın ve `01`–`04` Windows scriptlerini çalıştırın.
2. **Aile evine taşıma günü:** [docs/02-MOVE-DAY-AND-NETWORK.md](docs/02-MOVE-DAY-AND-NETWORK.md) rehberiyle modeme statik IP tanımlayın ve akıllı prizi bağlayın.
3. **Steam Deck OLED kurulumu:** [docs/03-STEAM-DECK-OLED-GUIDE.md](docs/03-STEAM-DECK-OLED-GUIDE.md) ile Moonlight 90Hz HDR ve Game Mode kısayollarını ekleyin.
4. **Sorun olursa:** [docs/04-TROUBLESHOOTING.md](docs/04-TROUBLESHOOTING.md) kılavuzuna bakın.
