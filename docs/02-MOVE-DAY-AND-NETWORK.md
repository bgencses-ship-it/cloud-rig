# 2. Taşıma Günü, Ağ ve Akıllı Priz Rehberi

## A. Aile Evi Modeminde Statik IP (DHCP Reservation)

Kasa yeni modeme bağlandığında IP adresinin değişmemesi için:
1. Kasayı **Ethernet (Cat6)** kablosuyla doğrudan modeme/routera bağlayın.
2. Modem arayüzüne girin (genellikle `192.168.1.1` veya `192.168.0.1`).
3. **DHCP Rezervasyonu / Statik IP Atama** menüsünden kasanın MAC adresine (ör. `rig-info.txt` içindeki MAC) sabit bir LAN IP (ör. `192.168.1.150`) atayın.

---

## B. Akıllı Priz (Smart Plug) Failsafe Kurulumu

Hem Wake-on-LAN hem akıllı priz birlikte mükemmel bir yedeklilik sağlar:

- **Normal kullanım:** Kasayı uyku moduna alın (`Cloud Rig Panel → Uyku Modu` veya otomatik Watchdog). Tekrar oynayacağınızda **Wake-on-LAN** ile 3–5 saniyede uyandırın.
- **Kasa tamamen donarsa veya elektrik gidip gelirse:**
  1. Akıllı priz uygulamasından prizi **KAPATIN**.
  2. **10 saniye** bekleyin (anakart kondansatörleri boşalsın).
  3. Akıllı prizi **AÇIN**.
  4. BIOS'taki `Restore AC Power Loss = Power On` ayarı sayesinde kasa otomatik olarak açılır, Autologon ile Windows'a girer ve `Apollo` + `Cloud Rig Panel` + `Tailscale` otomatik başlar.

> [!CAUTION]
> Akıllı prizi kasa normal çalışırken doğrudan kapatmayın; her zaman önce Panel üzerinden **Uyku** veya **Kapat** komutunu kullanın. Akıllı prizi sadece donma/erişilememe durumunda kurtarma amaçlı kullanın.

---

## C. Dış Ağ (Tailscale) ve Upload Bitrate Rehberi

Ev dışındayken (okul, iş, seyahat) bağlantı kalitesini belirleyen ana faktör **aile evindeki internetin Upload hızıdır**.

| Aile Evi Upload Hızı | Önerilen Moonlight Bitrate | Önerilen Çözünürlük / FPS |
| :--- | :--- | :--- |
| 10 – 15 Mbps | 6 – 8 Mbps | 1280×800 @ 60Hz (HEVC) |
| 20 – 35 Mbps | 12 – 18 Mbps | 1280×800 @ 60Hz (HEVC/AV1) |
| 50+ Mbps (Fiber) | 25 – 35 Mbps | 1280×800 @ 90Hz HDR |

> [!TIP]
> **Tailscale Portatiflik:** Hem ana PC'de hem Steam Deck'te aynı Tailscale hesabıyla oturum açın. Ev dışındayken Moonlight'ta PC'nin `100.x.y.z` Tailscale IP'sini kullanın; Cloud Rig Panel'e de `http://100.x.y.z:8787` adresinden erişebilirsiniz.
