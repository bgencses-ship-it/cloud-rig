#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CFG_DIR="$HOME/.config/cloud-rig"
CFG_FILE="$CFG_DIR/config.json"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$HOME/.local/share/applications"

echo "=== Cloud Rig - Steam Deck Kısayol Kurulumu ==="
read -rp "Ana PC MAC Adresi (örn. AA:BB:CC:DD:EE:FF): " RIG_MAC
read -rp "Ana PC LAN IP (örn. 192.168.1.150): " RIG_LAN_IP
read -rp "Ana PC Tailscale IP (opsiyonel, örn. 100.x.y.z): " RIG_TS_IP
read -rp "Panel Portu [8787]: " RIG_PORT
RIG_PORT="${RIG_PORT:-8787}"
read -rp "Moonlight Host Adı (opsiyonel, örn. CLOUD-RIG): " MOONLIGHT_HOST

mkdir -p "$CFG_DIR" "$BIN_DIR" "$APP_DIR"

cat > "$CFG_FILE" <<EOF
{
  "mac": "${RIG_MAC}",
  "lanIp": "${RIG_LAN_IP}",
  "tailscaleIp": "${RIG_TS_IP}",
  "port": ${RIG_PORT},
  "moonlightHost": "${MOONLIGHT_HOST}"
}
EOF

cp "$SCRIPT_DIR/rig-wake.py" "$BIN_DIR/rig-wake"
chmod +x "$BIN_DIR/rig-wake"

PANEL_URL="http://${RIG_LAN_IP:-$RIG_TS_IP}:${RIG_PORT}"

# Tarayıcı tespiti (SteamOS'ta genellikle Chrome/Edge/Firefox Flatpak)
BROWSER_CMD="xdg-open ${PANEL_URL}"
if flatpak info com.google.Chrome >/dev/null 2>&1; then
  BROWSER_CMD="flatpak run com.google.Chrome --app=${PANEL_URL}"
elif flatpak info com.microsoft.Edge >/dev/null 2>&1; then
  BROWSER_CMD="flatpak run com.microsoft.Edge --app=${PANEL_URL}"
fi

cat > "$APP_DIR/cloud-rig-panel.desktop" <<EOF
[Desktop Entry]
Name=Cloud Rig Panel
Comment=Cloud Gaming Rig Kontrol Paneli
Exec=${BROWSER_CMD}
Icon=network-server
Terminal=false
Type=Application
Categories=Game;Utility;
EOF

cat > "$APP_DIR/cloud-rig-wake.desktop" <<EOF
[Desktop Entry]
Name=Wake & Stream Rig
Comment=Ana PC'yi uyandır ve Moonlight başlat
Exec=${BIN_DIR}/rig-wake --launch-moonlight
Icon=applications-games
Terminal=true
Type=Application
Categories=Game;
EOF

chmod +x "$APP_DIR/cloud-rig-panel.desktop" "$APP_DIR/cloud-rig-wake.desktop"

echo ""
echo "Kurulum tamamlandı!"
echo "- Yapılandırma : $CFG_FILE"
echo "- CLI Aracı    : $BIN_DIR/rig-wake"
echo "- Kısayollar   : $APP_DIR/cloud-rig-panel.desktop ve cloud-rig-wake.desktop"
echo ""
echo "Steam Game Mode'a eklemek için: Masaüstü modunda Steam -> Oyun Ekle -> Steam Dışı Oyun Ekle -> 'Cloud Rig Panel' ve 'Wake & Stream Rig' seçin."
