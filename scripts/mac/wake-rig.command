#!/usr/bin/env bash
# MacBook'tan tek tikla Safak-PC'yi Wake-on-LAN ile uyandirir ve hazir olunca Moonlight'i acar.
set -euo pipefail

MAC="F0:2F:74:34:F6:57"
LAN_IP="192.168.1.111"
TS_IP="100.118.122.66"
PORT="8787"

python3 - <<PY
import socket, time, urllib.request

mac_bytes = bytes.fromhex("${MAC}".replace(":", "").replace("-", ""))
pkt = b"\xff" * 6 + mac_bytes * 16
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    for target in ("255.255.255.255", "192.168.1.255"):
        s.sendto(pkt, (target, 9))
print("Wake-on-LAN paketi gonderildi (${MAC})...")

for _ in range(30):
    for ip in ("${LAN_IP}", "${TS_IP}"):
        try:
            with urllib.request.urlopen(f"http://{ip}:${PORT}/api/health", timeout=1.5) as r:
                if r.status == 200:
                    print(f"Safak-PC hazir: http://{ip}:${PORT}")
                    raise SystemExit(0)
        except Exception:
            pass
    time.sleep(1.5)
print("Zaman asimi: PC yanit vermedi.")
PY

if [ -d "/Applications/Moonlight.app" ]; then
  open "/Applications/Moonlight.app"
fi
