# 4. Sorun Giderme Kılavuzu (Troubleshooting)

Monitörsüz çalışan kasada karşılaşabileceğiniz durumlar ve hızlı çözümleri:

---

### 1. Moonlight bağlanınca siyah ekran geliyor veya çözünürlük yanlış
- **Neden:** MTT Virtual Display Driver (VDD) aktif değil, Sunshine yanlış ekran ID'sini yakalıyor veya Windows kilit ekranında kalmış.
- **Çözüm:**
  1. `Cloud Rig Panel → Servisler → Sunshine Yeniden Başlat` butonuna basın.
  2. Kilit ekranındaysa `Sysinternals Autologon` ayarını doğrulayın veya yedek **RustDesk** ile bağlanıp Aygıt Yöneticisi → Görüntü Bağdaştırıcıları altında VDD'nin aktif olduğunu ve Sunshine `Display Device Id` ayarının VDD'yi gösterdiğini kontrol edin.

### 2. HDR renkler soluk / gri görünüyor
- **Neden:** Moonlight istemcisinde `HEVC` / `AV1` yerine `H.264` seçili veya Windows'ta sanal ekran (VDD) için HDR kapalı kalmış.
- **Çözüm:**
  1. Moonlight ayarlarından Video Codec'i **HEVC** veya **AV1** yapın ve **Enable HDR** seçeneğini işaretleyin.
  2. Windows Ekran Ayarları'nda VDD sanal ekranı için **Use HDR** seçeneğinin açık ve `vdd_settings.xml` içinde `<HDRPlus>true</HDRPlus>` tanımlı olduğunu doğrulayın.

### 3. Ses Steam Deck'e gelmiyor
- **Neden:** Sanal ses sürücüsü (Steam Streaming Speakers / Virtual Audio) askıda kalmış.
- **Çözüm:**
  1. `Cloud Rig Panel → Hızlı Kontroller → Ses Servisi Sıfırla` butonuna basın.
  2. Moonlight ayarlarından **Mute host PC speakers while streaming** seçeneğinin işaretli olduğundan emin olun.

### 4. Wake-on-LAN (WoL) kasayı uyandırmıyor
- **Neden:** Windows Hızlı Başlatma (Fast Startup) açık kalmış, BIOS'ta ErP aktif veya kasa uyku yerine tamamen kapanmış.
- **Çözüm:**
  1. `02-harden-headless.ps1` scriptinin çalıştığından (`powercfg /h off` ve `HiberbootEnabled = 0`) emin olun.
  2. BIOS'ta `ErP = Disabled` ve `Power On By PCI-E = Enabled` ayarlarını kontrol edin.
  3. **Acil Çözüm:** Akıllı prizi kapatıp 10 saniye bekleyin ve tekrar açın (BIOS `Restore AC Power Loss = Power On` kasayı açacaktır).

### 5. Oyun dondu ve Moonlight yanıt vermiyor
- **Çözüm:**
  1. Telefondan veya Deck'ten **Cloud Rig Panel**'i açın.
  2. **En Çok RAM Kullanan Süreçler** tablosundan donan oyunun yanındaki **Sonlandır** butonuna basın (sistem ve streaming süreçleri korumalıdır, yanlışlıkla kapanmaz).
  3. Gerekirse **Sunshine Yeniden Başlat** veya **Yeniden Başlat** butonunu kullanın.

### 6. Kasa tamamen kilitlendi (Panel, SSH ve RustDesk yanıt vermiyor)
- **Çözüm:**
  1. Akıllı priz uygulamasından prizi **Kapatın**.
  2. **10 saniye** bekleyin.
  3. Akıllı prizi **Açın**. Kasa otomatik olarak yeniden başlayacaktır.
