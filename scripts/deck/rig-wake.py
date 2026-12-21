#!/usr/bin/env python3
"""
Steam Deck OLED -> Cloud Rig Wake-on-LAN & Bağlantı Başlatıcı
Saf Python 3 standart kütüphanesi ile çalışır (harici paket gerektirmez).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CONFIG_PATH = Path.home() / ".config" / "cloud-rig" / "config.json"


def load_saved_config() -> dict:
    if CONFIG_PATH.exists():
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def build_magic_packet(mac: str) -> bytes:
    cleaned = mac.strip()
    if not re.match(r"^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$", cleaned):
        raise ValueError(f"Geçersiz MAC adresi: {mac}")
    mac_bytes = bytes.fromhex(re.sub(r"[:-]", "", cleaned))
    return b"\xff" * 6 + mac_bytes * 16


def send_wol(mac: str, lan_ip: str | None = None, port: int = 9) -> None:
    packet = build_magic_packet(mac)
    targets = ["255.255.255.255"]
    if lan_ip and lan_ip.count(".") == 3:
        parts = lan_ip.split(".")
        subnet_bcast = f"{parts[0]}.{parts[1]}.{parts[2]}.255"
        if subnet_bcast not in targets:
            targets.append(subnet_bcast)

    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for target in targets:
            try:
                sock.sendto(packet, (target, port))
                print(f"[WoL] Magic packet gönderildi -> {target}:{port} ({mac})")
            except OSError as exc:
                print(f"[WoL] Uyarı ({target}): {exc}", file=sys.stderr)


def check_health(ip: str, port: int, timeout: float = 2.0) -> dict | None:
    url = f"http://{ip}:{port}/api/health"
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
        return None
    return None


def launch_moonlight(host_name: str | None = None) -> None:
    cmd = ["flatpak", "run", "com.moonlight_stream.Moonlight"]
    if host_name:
        cmd.extend(["stream", host_name, "Steam Big Picture"])
    print(f"[Moonlight] Başlatılıyor: {' '.join(cmd)}")
    subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main() -> int:
    saved = load_saved_config()
    parser = argparse.ArgumentParser(
        description="Cloud Rig'i Wake-on-LAN ile uyandırır ve hazır olmasını bekler."
    )
    parser.add_argument("--mac", default=saved.get("mac"), help="Ana PC MAC adresi (AA:BB:CC:DD:EE:FF)")
    parser.add_argument("--lan-ip", default=saved.get("lanIp"), help="Ana PC LAN IP adresi")
    parser.add_argument("--tailscale-ip", default=saved.get("tailscaleIp"), help="Ana PC Tailscale IP adresi")
    parser.add_argument("--port", type=int, default=saved.get("port", 8787), help="Panel portu (varsayılan: 8787)")
    parser.add_argument("--timeout", type=int, default=90, help="Bekleme zaman aşımı (saniye)")
    parser.add_argument("--host-name", default=saved.get("moonlightHost"), help="Moonlight host adı")
    parser.add_argument("--launch-moonlight", action="store_true", help="Hazır olunca Moonlight Flatpak başlat")
    args = parser.parse_args()

    endpoints = [ip for ip in [args.lan_ip, args.tailscale_ip] if ip]
    if not endpoints:
        print("Hata: En az bir --lan-ip veya --tailscale-ip belirtmelisiniz (veya install-deck-shortcuts.sh çalıştırın).", file=sys.stderr)
        return 1

    # Önce zaten açık mı kontrol et
    for ip in endpoints:
        health = check_health(ip, args.port, timeout=1.5)
        if health and health.get("ok"):
            print(f"[Hazır] Rig zaten çevrimiçi: http://{ip}:{args.port} ({health.get('hostName')})")
            if args.launch_moonlight:
                launch_moonlight(args.host_name)
            return 0

    if not args.mac:
        print("Rig çevrimdışı ve MAC adresi tanımlı değil; WoL gönderilemedi.", file=sys.stderr)
        return 1

    send_wol(args.mac, args.lan_ip)
    print(f"[Bekleniyor] Rig açılıyor (zaman aşımı: {args.timeout}s)...")

    deadline = time.monotonic() + args.timeout
    while time.monotonic() < deadline:
        for ip in endpoints:
            health = check_health(ip, args.port, timeout=1.5)
            if health and health.get("ok"):
                print(f"[Hazır] Rig çevrimiçi! ({ip}:{args.port} - {health.get('hostName')})")
                if args.launch_moonlight:
                    launch_moonlight(args.host_name)
                return 0
        time.sleep(2)

    print("\n[Zaman Aşımı] Rig yanıt vermedi.")
    print("İpucu: Kasa tamamen donduysa veya elektrik kesildiyse Akıllı Priz uygulamasından gücü kapatıp 10 saniye sonra tekrar açın (BIOS Restore on AC Power Loss).")
    return 2


if __name__ == "__main__":
    sys.exit(main())
