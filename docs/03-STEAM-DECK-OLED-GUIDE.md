# 3. Steam Deck OLED (90Hz HDR) Kurulum Rehberi

## A. Moonlight İdeal Ayarları (Steam Deck OLED)

Steam Deck Masaüstü Modu'nda **Discover** mağazasından **Moonlight** uygulamasını kurun ve aşağıdaki ayarları uygulayın:

| Ayar | Önerilen Değer (LAN) | Önerilen Değer (Dış Ağ / Tailscale) |
| :--- | :--- | :--- |
| **Resolution** | `1280x800` (veya `2560x1600` Supersample) | `1280x800` |
| **FPS** | `90 FPS` | `60 FPS` |
| **Video Bitrate** | `65 - 90 Mbps` | `15 - 25 Mbps` (Upload hızınıza göre) |
| **Video Codec** | `AV1` (RTX 40 serisi varsa) veya `HEVC` | `HEVC` veya `AV1` |
| **Enable HDR** | **Açık (On)** *(10-bit HEVC/AV1 gerektirir)* | Kapalı (bant genişliği tasarrufu için) |
| **Frame Pacing** | `Prefer Lowest Latency` | `Balanced` |
| **Audio** | `Stereo` | `Stereo` |

> [!NOTE]
> **Steam Deck OLED HDR İpucu:** Moonlight içinden HDR'ı açtığınızda, Steam Deck Game Mode'daki performans menüsünde (sağ alt `...` tuşu) ekranın HDR moduna geçtiğini (`HDR` rozeti) görmelisiniz. Windows'ta VDD sanal ekranı için HDR'ın açık olduğundan emin olun.

---

## B. Game Mode Kısayollarını Kurma (Tek Tıkla Uyandır & Oyna)

`scripts/deck/` klasörünü Steam Deck'e kopyalayın ve Masaüstü Modu'nda Konsole açıp çalıştırın:

```bash
cd ~/CloudRig/scripts/deck
chmod +x install-deck-shortcuts.sh rig-wake.py
./install-deck-shortcuts.sh
```

Script sizden `MAC`, `LAN IP`, `Tailscale IP` ve `Moonlight Host Adı` isteyecek ve iki kısayol oluşturacaktır:
1. **Wake & Stream Rig**: Kasaya Wake-on-LAN gönderir, Cloud Rig Panel hazır olana kadar bekler ve otomatik olarak Moonlight'ı başlatır.
2. **Cloud Rig Panel**: OLED-siyah kontrol panelini tam ekran uygulama modunda açar.

Masaüstü Modu'nda **Steam → Oyun Ekle → Steam Dışı Oyun Ekle** menüsünden bu iki kısayolu Game Mode kütüphanenize ekleyin.

---

## C. SteamOS Üzerinde Tailscale Kurulumu (Dış Ağ İçin)

Steam Deck OLED'den ev dışındayken bağlanmak için Deck'e Tailscale kurabilirsiniz:
1. Masaüstü Modu'nda Konsole'dan veya Decky Loader / `tailscale-steamos` scripti ile Tailscale'i kurun (`sudo tailscale up`).
2. Aynı Tailscale hesabına giriş yaptığınızda hem Moonlight hem `Cloud Rig Panel` ev dışından da doğrudan çalışır.

---

## D. Opsiyonel: MoonDeck (Decky Loader)

Decky Loader kullanıyorsanız **MoonDeck** eklentisini kurarak her Steam oyunu sayfasında tek bir "MoonDeck" ikonuyla oyunu doğrudan ana PC üzerinden başlatabilirsiniz.
