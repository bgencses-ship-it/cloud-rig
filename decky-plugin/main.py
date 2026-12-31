from __future__ import annotations

import asyncio
import hashlib
import hmac
import io
import json
import os
import re
import shutil
import socket
import ssl
import struct
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib
from typing import Any

import decky

PLUGIN_VERSION = "1.8.1"


def _ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    try:
        import certifi  # type: ignore
        ctx.load_verify_locations(cafile=certifi.where())
    except Exception:
        pass
    for ca_path in (
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/ssl/cert.pem",
        "/etc/pki/tls/certs/ca-bundle.crt",
    ):
        if os.path.exists(ca_path):
            try:
                ctx.load_verify_locations(cafile=ca_path)
            except Exception:
                pass
    return ctx

TUYA_ENDPOINTS: dict[str, str] = {
    "eu": "https://openapi.tuyaeu.com",
    "eu_west": "https://openapi-weaz.tuyaeu.com",
    "us": "https://openapi.tuyaus.com",
    "cn": "https://openapi.tuyacn.com",
    "in": "https://openapi.tuyain.com",
}

DEFAULT_SETTINGS: dict[str, Any] = {
    "lanIp": "192.168.1.111",
    "tailscaleIp": "100.118.122.66",
    "mac": "F0:2F:74:34:F6:57",
    "port": 8787,
    "pin": "2312",
    "smartPlugWebhook": "",
    "tuyaRegion": "eu",
    "tuyaAccessId": "",
    "tuyaAccessSecret": "",
    "tuyaDeviceId": "",
    "tuyaSwitchCode": "switch_1",
    "tempAlertThreshold": 83,
    "githubRepo": "bgencses-ship-it/cloud-rig",
    "overlayLevel": 0,
}


def tuya_sign(
    access_id: str,
    access_secret: str,
    method: str,
    path_with_query: str,
    body: str = "",
    access_token: str = "",
    timestamp: str | None = None,
) -> tuple[str, str]:
    ts = timestamp if timestamp is not None else str(int(time.time() * 1000))
    content_hash = hashlib.sha256(body.encode("utf-8")).hexdigest()
    string_to_sign = "\n".join([method.upper(), content_hash, "", path_with_query])
    sign_str = f"{access_id}{access_token}{ts}{string_to_sign}" if access_token else f"{access_id}{ts}{string_to_sign}"
    sig = hmac.new(access_secret.encode("utf-8"), sign_str.encode("utf-8"), hashlib.sha256).hexdigest().upper()
    return sig, ts


def tuya_configured(settings: dict[str, Any]) -> bool:
    return bool(
        str(settings.get("tuyaAccessId", "")).strip()
        and str(settings.get("tuyaAccessSecret", "")).strip()
        and str(settings.get("tuyaDeviceId", "")).strip()
    )


def tuya_switch_sync(settings: dict[str, Any], turn_on: bool) -> dict[str, Any]:
    access_id = str(settings.get("tuyaAccessId", "")).strip()
    access_secret = str(settings.get("tuyaAccessSecret", "")).strip()
    device_id = str(settings.get("tuyaDeviceId", "")).strip()
    switch_code = str(settings.get("tuyaSwitchCode", "switch_1")).strip() or "switch_1"
    region = str(settings.get("tuyaRegion", "eu")).strip() or "eu"
    base_url = TUYA_ENDPOINTS.get(region, TUYA_ENDPOINTS["eu"])

    token_path = "/v1.0/token?grant_type=1"
    sig, ts = tuya_sign(access_id, access_secret, "GET", token_path)
    req = urllib.request.Request(
        f"{base_url}{token_path}",
        headers={
            "client_id": access_id,
            "sign": sig,
            "t": ts,
            "sign_method": "HMAC-SHA256",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=6.0, context=_ssl_context()) as resp:
        tok_data = json.loads(resp.read().decode("utf-8"))
    if not tok_data.get("success") or not (tok_data.get("result") or {}).get("access_token"):
        raise RuntimeError(tok_data.get("msg") or "Tuya token alinamadi.")

    token = str(tok_data["result"]["access_token"])
    cmd_path = f"/v1.0/iot-03/devices/{urllib.parse.quote(device_id, safe='')}/commands"
    body = json.dumps({"commands": [{"code": switch_code, "value": bool(turn_on)}]})
    sig2, ts2 = tuya_sign(access_id, access_secret, "POST", cmd_path, body=body, access_token=token)
    req2 = urllib.request.Request(
        f"{base_url}{cmd_path}",
        data=body.encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "client_id": access_id,
            "access_token": token,
            "sign": sig2,
            "t": ts2,
            "sign_method": "HMAC-SHA256",
        },
        method="POST",
    )
    with urllib.request.urlopen(req2, timeout=6.0, context=_ssl_context()) as resp:
        cmd_data = json.loads(resp.read().decode("utf-8"))
    if not cmd_data.get("success"):
        raise RuntimeError(cmd_data.get("msg") or "Tuya priz komutu basarisiz.")
    return cmd_data


def build_magic_packet(mac: str) -> bytes:
    cleaned = (mac or "").strip()
    if not re.match(r"^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$", cleaned):
        raise ValueError(f"Gecersiz MAC adresi: {mac}")
    mac_bytes = bytes.fromhex(re.sub(r"[:-]", "", cleaned))
    return b"\xff" * 6 + mac_bytes * 16


def send_wol_sync(mac: str, lan_ip: str = "", port: int = 9) -> list[str]:
    packet = build_magic_packet(mac)
    targets = ["255.255.255.255"]
    if lan_ip and lan_ip.count(".") == 3:
        parts = lan_ip.split(".")
        subnet_bcast = f"{parts[0]}.{parts[1]}.{parts[2]}.255"
        if subnet_bcast not in targets:
            targets.append(subnet_bcast)

    sent_to: list[str] = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for target in targets:
            try:
                sock.sendto(packet, (target, port))
                sent_to.append(target)
            except OSError as exc:
                decky.logger.warning(f"WoL send failed to {target}: {exc}")
    return sent_to


SAVE_MAX_FILES = 2000
SAVE_MAX_BYTES = 100 * 1024 * 1024
SAVE_SKIP_RE = re.compile(r"^\.|^thumbs\.db$|\.tmp$|\.bak$", re.IGNORECASE)
SAVE_NOISY_DIRS = {
    "microsoft", "nvidia", "intel", "amd", "temp", "cache", "steam",
    "dxvk_state_cache", "crashdumps", "packages", "windows", "internet explorer",
}


def compute_dir_meta(dir_path: str) -> dict[str, Any]:
    """Deterministic directory hash & metadata matching rig-panel/src/saves.js."""
    if not dir_path or not os.path.isdir(dir_path):
        return {"exists": False, "hash": None, "newestMtimeMs": 0, "totalBytes": 0, "fileCount": 0}

    files: list[tuple[str, str, int, float]] = []
    total_bytes = 0
    for root, dirs, filenames in os.walk(dir_path):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for fname in filenames:
            if len(files) >= SAVE_MAX_FILES:
                break
            if SAVE_SKIP_RE.search(fname):
                continue
            full = os.path.join(root, fname)
            if os.path.islink(full):
                continue
            try:
                st = os.stat(full)
                if not os.path.isfile(full):
                    continue
                if total_bytes + st.st_size > SAVE_MAX_BYTES:
                    continue
                rel = os.path.relpath(full, dir_path).replace(os.sep, "/")
                files.append((full, rel, st.st_size, st.st_mtime * 1000.0))
                total_bytes += st.st_size
            except OSError:
                continue
        if len(files) >= SAVE_MAX_FILES:
            break

    if not files:
        return {"exists": True, "hash": None, "newestMtimeMs": 0, "totalBytes": 0, "fileCount": 0}

    files.sort(key=lambda item: item[1].lower())
    hasher = hashlib.sha256()
    newest_mtime = 0.0
    for full, rel, fsize, mtime_ms in files:
        if mtime_ms > newest_mtime:
            newest_mtime = mtime_ms
        hasher.update(f"{rel.lower()}\0{fsize}\0".encode("utf-8"))
        with open(full, "rb") as f:
            while True:
                chunk = f.read(65536)
                if not chunk:
                    break
                hasher.update(chunk)

    return {
        "exists": True,
        "hash": hasher.hexdigest(),
        "newestMtimeMs": int(round(newest_mtime)),
        "totalBytes": total_bytes,
        "fileCount": len(files),
    }


def parse_shortcuts_vdf(vdf_path: str) -> list[dict[str, Any]]:
    """Minimal binary Valve Data File parser for Steam shortcuts.vdf."""
    if not os.path.isfile(vdf_path):
        return []
    with open(vdf_path, "rb") as f:
        data = f.read()

    pos = 0
    n = len(data)

    def read_cstr() -> str:
        nonlocal pos
        end = data.find(b"\x00", pos)
        if end == -1:
            pos = n
            return ""
        val = data[pos:end].decode("utf-8", errors="replace")
        pos = end + 1
        return val

    def parse_map() -> dict[str, Any]:
        nonlocal pos
        out: dict[str, Any] = {}
        while pos < n:
            t = data[pos]
            pos += 1
            if t == 0x08:
                break
            key = read_cstr()
            if t == 0x00:
                out[key] = parse_map()
            elif t == 0x01:
                out[key] = read_cstr()
            elif t == 0x02:
                if pos + 4 <= n:
                    val = struct.unpack_from("<I", data, pos)[0]
                    pos += 4
                else:
                    val = 0
                out[key] = val
            else:
                break
        return out

    root = parse_map()
    shortcuts = root.get("shortcuts") or {}
    if not isinstance(shortcuts, dict):
        return []
    items: list[dict[str, Any]] = []
    for entry in shortcuts.values():
        if not isinstance(entry, dict):
            continue
        app_name = str(entry.get("AppName") or entry.get("appname") or "").strip()
        exe = str(entry.get("Exe") or entry.get("exe") or "").strip()
        raw_id = entry.get("appid")
        if isinstance(raw_id, int) and raw_id > 0:
            appid = raw_id
        elif app_name:
            appid = (zlib.crc32(f"{exe}{app_name}".encode("utf-8")) & 0xFFFFFFFF) | 0x80000000
        else:
            continue
        if app_name:
            items.append({"name": app_name, "appid": str(appid), "exe": exe})
    return items


class Plugin:
    settings: dict[str, Any] = dict(DEFAULT_SETTINGS)
    tokens: dict[str, str] = {}
    overlay_level: int = 0
    overlay_task: asyncio.Task[Any] | None = None
    mango_config_path: str | None = None
    mango_original_content: str | None = None
    last_ping_ms: float | None = None
    last_loss_pct: int = 0
    last_ping_ts: float = 0.0
    last_snap: dict[str, Any] | None = None
    overlay_miss_count: int = 0
    save_sync_task: asyncio.Task[Any] | None = None
    save_syncing: bool = False
    last_save_sync_at: int = 0
    last_inventory_ts: float = 0.0

    def _settings_path(self) -> str:
        return os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")

    def _load_settings_sync(self) -> dict[str, Any]:
        path = self._settings_path()
        loaded = dict(DEFAULT_SETTINGS)
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    loaded.update(data)
            except Exception as exc:
                decky.logger.error(f"Failed to read settings.json: {exc}")
        else:
            self._save_settings_sync(loaded)
        self.settings = loaded
        return loaded

    def _save_settings_sync(self, new_settings: dict[str, Any]) -> dict[str, Any]:
        os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
        merged = dict(DEFAULT_SETTINGS)
        merged.update(self.settings)
        merged.update(new_settings or {})
        try:
            merged["port"] = int(merged.get("port", 8787))
        except (TypeError, ValueError):
            merged["port"] = 8787

        prev_conn = (
            self.settings.get("lanIp"),
            self.settings.get("tailscaleIp"),
            self.settings.get("port"),
            self.settings.get("pin"),
        )
        with open(self._settings_path(), "w", encoding="utf-8") as f:
            json.dump(merged, f, indent=2)
        self.settings = merged
        next_conn = (
            merged.get("lanIp"),
            merged.get("tailscaleIp"),
            merged.get("port"),
            merged.get("pin"),
        )
        if prev_conn != next_conn:
            self.tokens.clear()
        return merged

    def _http_json(
        self,
        url: str,
        method: str = "GET",
        body: dict[str, Any] | None = None,
        token: str | None = None,
        timeout: float = 1.5,
    ) -> tuple[int, dict[str, Any]]:
        headers = {"Accept": "application/json"}
        data_bytes = None
        if body is not None:
            data_bytes = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = f"Bearer {token}"

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        try:
            ctx = _ssl_context() if url.lower().startswith("https://") else None
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, json.loads(raw) if raw else {}
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="ignore")
            try:
                parsed = json.loads(raw) if raw else {}
            except Exception:
                parsed = {"error": raw or f"HTTP {err.code}"}
            return err.code, parsed

    def _resolve_active_endpoint_sync(self) -> tuple[str | None, str]:
        port = int(self.settings.get("port", 8787))
        candidates: list[tuple[str, str, float]] = []
        lan_ip = str(self.settings.get("lanIp", "")).strip()
        ts_ip = str(self.settings.get("tailscaleIp", "")).strip()
        if lan_ip:
            candidates.append(("LAN", f"http://{lan_ip}:{port}", 1.2))
        if ts_ip:
            candidates.append(("Tailscale", f"http://{ts_ip}:{port}", 1.8))

        for source, base_url, timeout in candidates:
            try:
                status, data = self._http_json(f"{base_url}/api/health", timeout=timeout)
                if status == 200 and data.get("ok"):
                    return base_url, source
            except Exception:
                continue
        return None, "Offline"

    def _login_sync(self, base_url: str) -> str | None:
        pin = str(self.settings.get("pin", "2312"))
        status, data = self._http_json(
            f"{base_url}/api/auth/login",
            method="POST",
            body={"pin": pin},
            timeout=2.0,
        )
        if status == 200 and data.get("token"):
            token = str(data["token"])
            self.tokens[base_url] = token
            return token
        raise RuntimeError(data.get("error") or f"PIN girisi basarisiz (HTTP {status})")

    def _authed_request_sync(
        self,
        path: str,
        method: str = "GET",
        body: dict[str, Any] | None = None,
        timeout: float = 2.5,
    ) -> tuple[str, dict[str, Any]]:
        base_url, source = self._resolve_active_endpoint_sync()
        if not base_url:
            raise RuntimeError("Rig cevrimdisi (LAN ve Tailscale ulasilamadi).")

        token = self.tokens.get(base_url) or self._login_sync(base_url)
        status, data = self._http_json(f"{base_url}{path}", method=method, body=body, token=token, timeout=timeout)
        if status == 401:
            token = self._login_sync(base_url)
            status, data = self._http_json(f"{base_url}{path}", method=method, body=body, token=token, timeout=timeout)

        if status >= 400:
            raise RuntimeError(data.get("error") or f"HTTP {status}")
        return source, data

    def _find_mango_config_sync(self) -> str | None:
        if self.mango_config_path and os.path.isdir(os.path.dirname(self.mango_config_path)):
            return self.mango_config_path
        proc_root = "/proc"
        if not os.path.isdir(proc_root):
            return None
        for entry in os.listdir(proc_root):
            if not entry.isdigit():
                continue
            proc_dir = os.path.join(proc_root, entry)
            try:
                with open(os.path.join(proc_dir, "cmdline"), "r", encoding="utf-8", errors="ignore") as f:
                    cmdline = f.read()
                if "mangoapp" not in cmdline:
                    continue
                with open(os.path.join(proc_dir, "environ"), "r", encoding="utf-8", errors="ignore") as f:
                    env_raw = f.read()
                for kv in env_raw.split("\0"):
                    if kv.startswith("MANGOHUD_CONFIGFILE="):
                        cfg_path = kv.split("=", 1)[1].strip()
                        if cfg_path and os.path.isdir(os.path.dirname(cfg_path)):
                            self.mango_config_path = cfg_path
                            return cfg_path
            except Exception:
                continue
        return None

    def _measure_pc_ping_sync(self, host_ip: str) -> tuple[float | None, int]:
        now = time.time()
        if now - self.last_ping_ts < 3.5:
            return self.last_ping_ms, self.last_loss_pct
        self.last_ping_ts = now
        ip = (host_ip or "").strip()
        if not ip:
            return self.last_ping_ms, self.last_loss_pct
        try:
            proc = subprocess.run(
                ["ping", "-c", "3", "-i", "0.2", "-W", "1", ip],
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            out = proc.stdout or ""
            loss_m = re.search(r"(\d+(?:\.\d+)?)%\s*packet loss", out)
            loss_pct = int(round(float(loss_m.group(1)))) if loss_m else (100 if proc.returncode != 0 else 0)
            rtt_m = re.search(r"=\s*[\d.]+/([\d.]+)/[\d.]+", out)
            avg_ms = round(float(rtt_m.group(1)), 1) if rtt_m else None
            self.last_ping_ms = avg_ms
            self.last_loss_pct = loss_pct
        except Exception:
            pass
        return self.last_ping_ms, self.last_loss_pct

    def _render_mango_config(
        self,
        level: int,
        snap: dict[str, Any] | None,
        ping_ms: float | None,
        loss_pct: int,
    ) -> str:
        header = (
            "# cloudrig_overlay\n"
            "control=mangohud\n"
            "mangoapp_steam\n"
            "fsr_steam_sharpness=5\n"
            "nis_steam_sharpness=10\n"
            "legacy_layout=0\n"
        )
        if level <= 0:
            return (
                "control=mangohud\n"
                "mangoapp_steam\n"
                "fsr_steam_sharpness=5\n"
                "nis_steam_sharpness=10\n"
                "no_display\n"
            )

        if not snap:
            if level == 1:
                return (
                    header
                    + "position=top-left\n"
                    + "background_alpha=0.0\n"
                    + "text_outline=1\n"
                    + "text_outline_thickness=2\n"
                    + "font_size=22\n"
                    + "width=170\n"
                    + "fps=0\n"
                    + "frametime=0\n"
                    + "frame_timing=0\n"
                    + "cpu_stats=0\n"
                    + "gpu_stats=0\n"
                    + "no_small_font\n"
                    + "custom_text=PC Cevrimdisi\n"
                )
            return (
                header
                + ("horizontal\nhud_no_margin\n" if level == 2 else "position=top-left\n")
                + "fps=1\n"
                + ("frametime=0\n" if level == 2 else "frame_timing=1\nbattery\n")
                + "no_small_font\n"
                + "custom_text=CLOUD RIG: PC Cevrimdisi\n"
            )

        gpu = snap.get("gpu") or {}
        cpu = snap.get("cpu") or {}
        fps_info = snap.get("fps") or {}
        net = snap.get("network") or {}

        game_fps = fps_info.get("fps") if fps_info.get("active") and fps_info.get("fps") else None
        low1 = fps_info.get("low1PctFps")
        ft_ms = fps_info.get("frameTimeMs")
        game_name = str(fps_info.get("app") or snap.get("hostName") or "Safak-PC")[:18]

        gpu_load = int(gpu.get("loadPct") or 0)
        gpu_temp = int(gpu.get("tempC") or 0)
        gpu_w = int(gpu.get("powerW") or 0)
        gpu_fan = int(gpu.get("fanPct") or 0)
        nvenc = int(gpu.get("encoderPct") or 0)
        vram_used = round((gpu.get("vramUsedMb") or 0) / 1024.0, 1)
        vram_tot = round((gpu.get("vramTotalMb") or 0) / 1024.0, 1)
        cpu_load = int(cpu.get("loadPct") or 0)
        ram_used = round((cpu.get("ramUsedMb") or 0) / 1024.0, 1)
        ram_tot = round((cpu.get("ramTotalMb") or 0) / 1024.0, 1)
        down_mbs = float(net.get("downMBs") or 0.0)
        ping_str = f"{ping_ms:.1f}ms" if ping_ms is not None else "--ms"

        if level == 1:
            fps_txt = f"PC {game_fps} FPS" if game_fps else "PC -- FPS"
            return (
                header
                + "position=top-left\n"
                + "background_alpha=0.0\n"
                + "text_outline=1\n"
                + "text_outline_thickness=2\n"
                + "font_size=22\n"
                + "width=150\n"
                + "fps=0\n"
                + "frametime=0\n"
                + "frame_timing=0\n"
                + "cpu_stats=0\n"
                + "gpu_stats=0\n"
                + "no_small_font\n"
                + f"custom_text={fps_txt}\n"
            )

        if level == 2:
            oyun_txt = f"OYUN {game_fps}" if game_fps else "OYUN --"
            bar = f"{oyun_txt}  |  GPU %{gpu_load} {gpu_temp}C  |  CPU %{cpu_load}  |  {ping_str} %{loss_pct}"
            return (
                header
                + "horizontal\n"
                + "hud_no_margin\n"
                + "fps=1\n"
                + "frametime=0\n"
                + "no_small_font\n"
                + f"custom_text={bar}\n"
            )

        # Level 3: Detailed left HUD with stream FPS + frametime graph + PC & network telemetry + Deck battery
        oyun_line = (
            f"OYUN  {game_fps} FPS (%1:{low1} {ft_ms}ms)"
            if game_fps
            else "OYUN  -- FPS"
        )
        return (
            header
            + "position=top-left\n"
            + "fps=1\n"
            + "frame_timing=1\n"
            + "battery\n"
            + "no_small_font\n"
            + f"custom_text=CLOUD RIG - {game_name}\n"
            + f"custom_text={oyun_line}\n"
            + f"custom_text=GPU   %{gpu_load} {gpu_temp}C {gpu_w}W Fan%{gpu_fan}\n"
            + f"custom_text=VRAM  {vram_used}/{vram_tot}G NVENC %{nvenc}\n"
            + f"custom_text=CPU   %{cpu_load} RAM {ram_used}/{ram_tot}G\n"
            + f"custom_text=AG    {ping_str} Kayip %{loss_pct} D:{down_mbs:.1f}M\n"
        )

    def _write_mango_config_sync(self, content: str) -> bool:
        cfg_path = self._find_mango_config_sync()
        if not cfg_path:
            return False
        if self.mango_original_content is None and os.path.exists(cfg_path):
            try:
                with open(cfg_path, "r", encoding="utf-8", errors="ignore") as f:
                    existing = f.read()
                if not existing.lstrip().startswith("# cloudrig_overlay"):
                    self.mango_original_content = existing
            except Exception:
                pass
        # Keep the same inode by opening with "w" so mangoapp's inotify IN_MODIFY triggers reliably
        with open(cfg_path, "w", encoding="utf-8") as f:
            f.write(content)
        return True

    def _restore_mango_config_sync(self) -> None:
        cfg_path = self._find_mango_config_sync()
        if not cfg_path:
            return
        restore_txt = self.mango_original_content or self._render_mango_config(0, None, None, 0)
        try:
            with open(cfg_path, "w", encoding="utf-8") as f:
                f.write(restore_txt)
        except Exception:
            pass

    def _tick_overlay_sync(self) -> None:
        if self.overlay_level <= 0:
            return
        snap: dict[str, Any] | None = None
        host_ip = str(self.settings.get("lanIp") or self.settings.get("tailscaleIp") or "").strip()
        try:
            source, data = self._authed_request_sync("/api/state", method="GET", timeout=1.8)
            snap = data.get("snapshot") or {}
            self.last_snap = snap
            self.overlay_miss_count = 0
            if source == "Tailscale" and self.settings.get("tailscaleIp"):
                host_ip = str(self.settings.get("tailscaleIp")).strip()
        except Exception:
            self.overlay_miss_count += 1
            if self.overlay_miss_count < 3 and self.last_snap is not None:
                snap = self.last_snap
            else:
                snap = None
        ping_ms, loss_pct = self._measure_pc_ping_sync(host_ip) if self.overlay_level >= 2 else (None, 0)
        cfg_text = self._render_mango_config(self.overlay_level, snap, ping_ms, loss_pct)
        self._write_mango_config_sync(cfg_text)

    async def _overlay_loop(self) -> None:
        while self.overlay_level > 0:
            try:
                await asyncio.to_thread(self._tick_overlay_sync)
            except Exception as exc:
                decky.logger.warning(f"Overlay loop tick error: {exc}")
            await asyncio.sleep(1.5)

    async def _main(self) -> None:
        await asyncio.to_thread(self._load_settings_sync)
        self.overlay_level = int(self.settings.get("overlayLevel", 0) or 0)
        if self.overlay_level > 0:
            self.overlay_task = asyncio.create_task(self._overlay_loop())
        self.save_sync_task = asyncio.create_task(self._save_sync_loop())
        decky.logger.info("Cloud Rig Decky Plugin baslatildi.")

    async def _unload(self) -> None:
        self.overlay_level = 0
        if self.overlay_task and not self.overlay_task.done():
            self.overlay_task.cancel()
        if self.save_sync_task and not self.save_sync_task.done():
            self.save_sync_task.cancel()
        await asyncio.to_thread(self._restore_mango_config_sync)
        decky.logger.info("Cloud Rig Decky Plugin durduruldu.")

    def _save_state_path(self) -> str:
        return os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "save_state.json")

    def _load_save_state_sync(self) -> dict[str, Any]:
        path = self._save_state_path()
        default = {"games": {}, "cachedGames": []}
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    default.update(data)
            except Exception:
                pass
        return default

    def _save_save_state_sync(self, st: dict[str, Any]) -> None:
        os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
        tmp = f"{self._save_state_path()}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(st, f, indent=2)
        os.replace(tmp, self._save_state_path())

    def _scan_deck_games_sync(self) -> dict[str, Any]:
        steam_root = "/home/deck/.local/share/Steam"
        games: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        userdata_dir = os.path.join(steam_root, "userdata")
        if os.path.isdir(userdata_dir):
            for uid in os.listdir(userdata_dir):
                vdf = os.path.join(userdata_dir, uid, "config", "shortcuts.vdf")
                for item in parse_shortcuts_vdf(vdf):
                    if item["appid"] not in seen_ids:
                        seen_ids.add(item["appid"])
                        games.append(item)

        compat_root = os.path.join(steam_root, "steamapps", "compatdata")
        by_appid = {g["appid"]: g["name"] for g in games}
        candidates: list[dict[str, Any]] = []
        if os.path.isdir(compat_root):
            for appid in os.listdir(compat_root):
                drive_c = os.path.join(compat_root, appid, "pfx", "drive_c")
                if not os.path.isdir(drive_c):
                    continue
                gname = by_appid.get(appid, f"App {appid}")
                sub_roots = [
                    ("My Games", os.path.join(drive_c, "users", "steamuser", "Documents", "My Games")),
                    ("Documents", os.path.join(drive_c, "users", "steamuser", "Documents")),
                    ("Saved Games", os.path.join(drive_c, "users", "steamuser", "Saved Games")),
                    ("Goldberg", os.path.join(drive_c, "users", "steamuser", "AppData", "Roaming", "Goldberg SteamEmu Saves")),
                    ("GSE", os.path.join(drive_c, "users", "steamuser", "AppData", "Roaming", "GSE Saves")),
                    ("Roaming", os.path.join(drive_c, "users", "steamuser", "AppData", "Roaming")),
                    ("Local", os.path.join(drive_c, "users", "steamuser", "AppData", "Local")),
                    ("RUNE", os.path.join(drive_c, "users", "Public", "Documents", "Steam", "RUNE")),
                    ("EMPRESS", os.path.join(drive_c, "users", "Public", "Documents", "Steam", "EMPRESS")),
                    ("OnlineFix", os.path.join(drive_c, "users", "Public", "Documents", "OnlineFix")),
                    ("PublicDocs", os.path.join(drive_c, "users", "Public", "Documents")),
                ]
                for src_lbl, root_dir in sub_roots:
                    if not os.path.isdir(root_dir):
                        continue
                    try:
                        entries = os.listdir(root_dir)
                    except OSError:
                        continue
                    for entry in entries:
                        if entry.startswith(".") or entry.lower() in SAVE_NOISY_DIRS:
                            continue
                        if src_lbl == "Documents" and entry.lower() == "my games":
                            continue
                        full = os.path.join(root_dir, entry)
                        if not os.path.isdir(full):
                            continue
                        try:
                            if not os.listdir(full):
                                continue
                            mtime = int(round(os.stat(full).st_mtime * 1000.0))
                        except OSError:
                            continue
                        candidates.append({
                            "label": f"{gname} → {entry} ({src_lbl})",
                            "folderName": entry,
                            "path": full,
                            "gameName": gname if appid in by_appid else entry,
                            "appid": appid,
                            "mtimeMs": mtime,
                        })

        candidates.sort(key=lambda c: c.get("mtimeMs", 0), reverse=True)
        return {"games": games[:80], "candidates": candidates[:60]}

    def _authed_download_bytes_sync(self, path: str, timeout: float = 30.0) -> bytes:
        base_url, _ = self._resolve_active_endpoint_sync()
        if not base_url:
            raise RuntimeError("Rig cevrimdisi.")
        token = self.tokens.get(base_url) or self._login_sync(base_url)
        req = urllib.request.Request(f"{base_url}{path}", headers={"Authorization": f"Bearer {token}"}, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            if err.code == 401:
                token = self._login_sync(base_url)
                req2 = urllib.request.Request(f"{base_url}{path}", headers={"Authorization": f"Bearer {token}"}, method="GET")
                with urllib.request.urlopen(req2, timeout=timeout) as resp:
                    return resp.read()
            raise RuntimeError(f"Indirme hatasi (HTTP {err.code})")

    def _authed_upload_bytes_sync(self, path: str, payload: bytes, timeout: float = 30.0) -> dict[str, Any]:
        base_url, _ = self._resolve_active_endpoint_sync()
        if not base_url:
            raise RuntimeError("Rig cevrimdisi.")
        token = self.tokens.get(base_url) or self._login_sync(base_url)
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/zip"}
        req = urllib.request.Request(f"{base_url}{path}", data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as err:
            if err.code == 401:
                token = self._login_sync(base_url)
                headers["Authorization"] = f"Bearer {token}"
                req2 = urllib.request.Request(f"{base_url}{path}", data=payload, headers=headers, method="POST")
                with urllib.request.urlopen(req2, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8")
                    return json.loads(raw) if raw else {}
            raw = err.read().decode("utf-8", errors="ignore")
            try:
                parsed = json.loads(raw) if raw else {}
            except Exception:
                parsed = {"error": raw or f"HTTP {err.code}"}
            raise RuntimeError(parsed.get("error") or f"HTTP {err.code}")

    def _backup_deck_dir_sync(self, game_id: str, deck_path: str) -> None:
        meta = compute_dir_meta(deck_path)
        if not meta["exists"] or meta["fileCount"] == 0:
            return
        bkp_dir = os.path.join("/home/deck/.local/share/cloud-rig/save-backups", game_id)
        os.makedirs(bkp_dir, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        out_zip = os.path.join(bkp_dir, f"{stamp}.zip")
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for root, _, files in os.walk(deck_path):
                for fname in files:
                    full = os.path.join(root, fname)
                    if os.path.islink(full):
                        continue
                    rel = os.path.relpath(full, deck_path)
                    zf.write(full, rel)
        zips = sorted(
            [os.path.join(bkp_dir, f) for f in os.listdir(bkp_dir) if f.endswith(".zip")],
            key=lambda p: os.path.getmtime(p),
            reverse=True,
        )
        for old in zips[5:]:
            try:
                os.remove(old)
            except OSError:
                pass

    def _zip_dir_to_bytes_sync(self, dir_path: str) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for root, dirs, files in os.walk(dir_path):
                dirs[:] = [d for d in dirs if not d.startswith(".")]
                for fname in files:
                    if SAVE_SKIP_RE.search(fname):
                        continue
                    full = os.path.join(root, fname)
                    if os.path.islink(full):
                        continue
                    rel = os.path.relpath(full, dir_path).replace(os.sep, "/")
                    zf.write(full, rel)
        return buf.getvalue()

    def _extract_zip_to_dir_sync(self, zip_bytes: bytes, target_dir: str) -> None:
        stage_dir = f"{target_dir}.cloudrig_stage_{int(time.time())}"
        os.makedirs(stage_dir, exist_ok=True)
        try:
            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                for member in zf.infolist():
                    if member.is_dir():
                        continue
                    norm = os.path.normpath(member.filename)
                    if norm.startswith("..") or os.path.isabs(norm):
                        raise RuntimeError("Guvenlik: ZIP icinde gecersiz yol.")
                    dest = os.path.join(stage_dir, norm)
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with zf.open(member) as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst)
            os.makedirs(target_dir, exist_ok=True)
            for item in os.listdir(target_dir):
                p = os.path.join(target_dir, item)
                if os.path.isdir(p):
                    shutil.rmtree(p, ignore_errors=True)
                else:
                    try:
                        os.remove(p)
                    except OSError:
                        pass
            for item in os.listdir(stage_dir):
                shutil.move(os.path.join(stage_dir, item), os.path.join(target_dir, item))
        finally:
            shutil.rmtree(stage_dir, ignore_errors=True)

    def _is_game_running_on_deck_sync(self, game: dict[str, Any]) -> bool:
        proc_name = str(game.get("processName") or "").strip()
        deck_path = str(game.get("deckPath") or "")
        patterns: list[str] = []
        if proc_name:
            patterns.append(proc_name)
        m = re.search(r"compatdata/(\d+)", deck_path)
        if m:
            patterns.append(f"compatdata/{m.group(1)}")
        for pat in patterns:
            try:
                res = subprocess.run(["pgrep", "-f", pat], capture_output=True, timeout=1.5)
                if res.returncode == 0 and res.stdout.strip():
                    return True
            except Exception:
                pass
        return False

    def _sync_game_sync(
        self,
        game: dict[str, Any],
        st: dict[str, Any],
        force_choice: str | None = None,
    ) -> str:
        gid = str(game.get("id") or "")
        deck_path = str(game.get("deckPath") or "").strip()
        if not gid or not deck_path:
            return "skipped"
        if self._is_game_running_on_deck_sync(game):
            return "running"

        gstate = st.setdefault("games", {}).setdefault(gid, {})
        pc_meta = game.get("pcMeta") or {}
        pc_hash = pc_meta.get("hash")
        pc_mtime = int(pc_meta.get("newestMtimeMs") or 0)
        pc_bytes = int(pc_meta.get("totalBytes") or 0)

        deck_meta = compute_dir_meta(deck_path)
        deck_hash = deck_meta.get("hash")
        deck_mtime = int(deck_meta.get("newestMtimeMs") or 0)
        deck_bytes = int(deck_meta.get("totalBytes") or 0)

        base_hash = gstate.get("lastSyncHash") or game.get("lastSyncHash")

        if force_choice == "pc":
            if not pc_hash:
                raise RuntimeError("PC kayit klasoru bos.")
            self._backup_deck_dir_sync(gid, deck_path)
            zbytes = self._authed_download_bytes_sync(f"/api/saves/{gid}/download")
            self._extract_zip_to_dir_sync(zbytes, deck_path)
            new_meta = compute_dir_meta(deck_path)
            gstate["lastSyncHash"] = new_meta.get("hash") or pc_hash
            gstate["pendingPush"] = False
            gstate["conflict"] = None
            gstate["lastSyncAt"] = int(time.time() * 1000)
            self._authed_request_sync(
                f"/api/saves/{gid}/mark-synced",
                method="POST",
                body={"hash": gstate["lastSyncHash"], "direction": "pc_to_deck"},
            )
            return "pulled"

        if force_choice == "deck":
            if not deck_hash:
                raise RuntimeError("Deck kayit klasoru bos.")
            zbytes = self._zip_dir_to_bytes_sync(deck_path)
            up = self._authed_upload_bytes_sync(f"/api/saves/{gid}/upload", zbytes)
            new_hash = (up.get("pcMeta") or {}).get("hash") or deck_hash
            gstate["lastSyncHash"] = new_hash
            gstate["pendingPush"] = False
            gstate["conflict"] = None
            gstate["lastSyncAt"] = int(time.time() * 1000)
            return "pushed"

        if not pc_hash and not deck_hash:
            gstate["conflict"] = None
            gstate["pendingPush"] = False
            return "noop"

        if pc_hash == deck_hash:
            gstate["lastSyncHash"] = pc_hash
            gstate["pendingPush"] = False
            gstate["conflict"] = None
            return "noop"

        if (pc_hash and not deck_hash) or (pc_hash and pc_hash != base_hash and deck_hash == base_hash):
            self._backup_deck_dir_sync(gid, deck_path)
            zbytes = self._authed_download_bytes_sync(f"/api/saves/{gid}/download")
            self._extract_zip_to_dir_sync(zbytes, deck_path)
            new_meta = compute_dir_meta(deck_path)
            gstate["lastSyncHash"] = new_meta.get("hash") or pc_hash
            gstate["pendingPush"] = False
            gstate["conflict"] = None
            gstate["lastSyncAt"] = int(time.time() * 1000)
            self._authed_request_sync(
                f"/api/saves/{gid}/mark-synced",
                method="POST",
                body={"hash": gstate["lastSyncHash"], "direction": "pc_to_deck"},
            )
            return "pulled"

        if (deck_hash and not pc_hash) or (deck_hash and deck_hash != base_hash and pc_hash == base_hash):
            zbytes = self._zip_dir_to_bytes_sync(deck_path)
            up = self._authed_upload_bytes_sync(f"/api/saves/{gid}/upload", zbytes)
            new_hash = (up.get("pcMeta") or {}).get("hash") or deck_hash
            gstate["lastSyncHash"] = new_hash
            gstate["pendingPush"] = False
            gstate["conflict"] = None
            gstate["lastSyncAt"] = int(time.time() * 1000)
            return "pushed"

        # Both changed independently -> Steam Cloud style conflict prompt
        gstate["conflict"] = {
            "gameId": gid,
            "name": game.get("name", gid),
            "pcMtimeMs": pc_mtime,
            "pcBytes": pc_bytes,
            "deckMtimeMs": deck_mtime,
            "deckBytes": deck_bytes,
            "newerSide": "pc" if pc_mtime >= deck_mtime else "deck",
        }
        return "conflict"

    def _sync_all_saves_sync(self, force_inventory: bool = False) -> dict[str, Any]:
        if self.save_syncing:
            return {"ok": True, "pulled": 0, "pushed": 0, "conflicts": 0, "message": "Senkron zaten sürüyor."}
        self.save_syncing = True
        st = self._load_save_state_sync()
        pulled = 0
        pushed = 0
        conflicts = 0
        try:
            now = time.time()
            try:
                _, data = self._authed_request_sync("/api/saves", method="GET", timeout=3.0)
                games = data.get("games") or []
                st["cachedGames"] = games
                if force_inventory or (now - self.last_inventory_ts > 600):
                    inv = self._scan_deck_games_sync()
                    self._authed_request_sync("/api/saves/deck-inventory", method="POST", body=inv, timeout=4.0)
                    self.last_inventory_ts = now

                for g in games:
                    if not g.get("autoSync", True):
                        continue
                    gid = str(g.get("id") or "")
                    if (st.get("games", {}).get(gid) or {}).get("conflict"):
                        conflicts += 1
                        continue
                    try:
                        outcome = self._sync_game_sync(g, st)
                        if outcome == "pulled":
                            pulled += 1
                        elif outcome == "pushed":
                            pushed += 1
                        elif outcome == "conflict":
                            conflicts += 1
                    except Exception as g_exc:
                        decky.logger.warning(f"Save sync error for {gid}: {g_exc}")
            except Exception:
                # PC offline: check local changes to mark pendingPush
                for g in st.get("cachedGames") or []:
                    gid = str(g.get("id") or "")
                    dpath = str(g.get("deckPath") or "")
                    if not gid or not dpath:
                        continue
                    gstate = st.setdefault("games", {}).setdefault(gid, {})
                    dmeta = compute_dir_meta(dpath)
                    base_hash = gstate.get("lastSyncHash") or g.get("lastSyncHash")
                    if dmeta.get("hash") and dmeta.get("hash") != base_hash:
                        gstate["pendingPush"] = True

            self.last_save_sync_at = int(time.time() * 1000)
            self._save_save_state_sync(st)
            parts: list[str] = []
            if pulled:
                parts.append(f"{pulled} PC→Deck")
            if pushed:
                parts.append(f"{pushed} Deck→PC")
            if conflicts:
                parts.append(f"{conflicts} çakışma")
            msg = f"Kayıtlar eşitlendi ({', '.join(parts)})" if parts else "Tüm kayıtlar güncel."
            return {"ok": True, "pulled": pulled, "pushed": pushed, "conflicts": conflicts, "message": msg}
        finally:
            self.save_syncing = False

    async def _save_sync_loop(self) -> None:
        await asyncio.sleep(10)
        while True:
            try:
                await asyncio.to_thread(self._sync_all_saves_sync, False)
            except Exception as exc:
                decky.logger.warning(f"Save sync loop error: {exc}")
            await asyncio.sleep(45)

    async def get_save_status(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            st = self._load_save_state_sync()
            games = st.get("cachedGames") or []
            gmap = st.get("games") or {}
            conflicts = [gmap[k]["conflict"] for k in gmap if isinstance(gmap[k], dict) and gmap[k].get("conflict")]
            pending = sum(1 for k in gmap if isinstance(gmap[k], dict) and gmap[k].get("pendingPush"))
            return {
                "ok": True,
                "gameCount": len(games),
                "conflicts": conflicts,
                "pendingCount": pending,
                "lastRunAt": self.last_save_sync_at,
                "syncing": self.save_syncing,
            }

        return await asyncio.to_thread(_run)

    async def sync_saves_now(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._sync_all_saves_sync, True)

    async def resolve_save_conflict(self, game_id: str, choice: str) -> dict[str, Any]:
        if choice not in ("pc", "deck"):
            return {"ok": False, "error": "Gecersiz secim."}

        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/saves", method="GET", timeout=3.0)
            games = data.get("games") or []
            match = next((g for g in games if g.get("id") == game_id), None)
            if not match:
                return {"ok": False, "error": "Oyun bulunamadi."}
            st = self._load_save_state_sync()
            res = self._sync_game_sync(match, st, force_choice=choice)
            self._save_save_state_sync(st)
            label = "PC kaydı Deck'e indirildi" if res == "pulled" else "Deck kaydı PC'ye yüklendi"
            return {"ok": True, "message": f"{match.get('name', game_id)}: {label}!"}

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def notify_game_closed(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._sync_all_saves_sync, False)

    async def set_overlay_level(self, level: int) -> dict[str, Any]:
        try:
            lvl = int(level)
        except (TypeError, ValueError):
            return {"ok": False, "error": "Gecersiz overlay seviyesi."}
        if lvl not in (0, 1, 2, 3):
            return {"ok": False, "error": "Overlay seviyesi 0 ile 3 arasinda olmalidir."}

        def _persist_and_init() -> dict[str, Any]:
            self._save_settings_sync({"overlayLevel": lvl})
            if lvl == 0:
                self.overlay_level = 0
                self._restore_mango_config_sync()
                return {"ok": True, "level": 0, "message": "Oyun ici overlay kapatildi."}

            cfg_path = self._find_mango_config_sync()
            if not cfg_path:
                return {"ok": False, "error": "SteamOS mangoapp bulunamadi (Gaming Mode gerekli)."}
            self.overlay_level = lvl
            self._tick_overlay_sync()
            return {"ok": True, "level": lvl, "message": f"Overlay Seviye {lvl} acildi."}

        res = await asyncio.to_thread(_persist_and_init)
        if not res.get("ok"):
            return res

        if lvl == 0:
            if self.overlay_task and not self.overlay_task.done():
                self.overlay_task.cancel()
                self.overlay_task = None
        elif not self.overlay_task or self.overlay_task.done():
            self.overlay_task = asyncio.create_task(self._overlay_loop())
        return res

    async def get_settings(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._load_settings_sync)

    async def save_settings(self, new_settings: dict[str, Any]) -> dict[str, Any]:
        return await asyncio.to_thread(self._save_settings_sync, new_settings)

    async def get_status(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            try:
                source, data = self._authed_request_sync("/api/state", method="GET")
                snap = data.get("snapshot") or {}
                remote_sp = data.get("smartPlug") or {}
                synced_plug = False
                if remote_sp.get("enabled") and remote_sp.get("mode") == "tuya_cloud":
                    needs_sync = (
                        not tuya_configured(self.settings)
                        or self.settings.get("tuyaDeviceId") != remote_sp.get("tuyaDeviceId")
                        or self.settings.get("tuyaSwitchCode") != remote_sp.get("tuyaSwitchCode")
                        or self.settings.get("tuyaRegion") != remote_sp.get("tuyaRegion")
                    )
                    if needs_sync:
                        try:
                            _, sync_res = self._authed_request_sync("/api/smartplug/sync", method="GET")
                            full_sp = sync_res.get("smartPlug") or {}
                            if full_sp.get("tuyaAccessId") and full_sp.get("tuyaAccessSecret") and full_sp.get("tuyaDeviceId"):
                                self._save_settings_sync({
                                    "tuyaRegion": full_sp.get("tuyaRegion", "eu"),
                                    "tuyaAccessId": full_sp.get("tuyaAccessId", ""),
                                    "tuyaAccessSecret": full_sp.get("tuyaAccessSecret", ""),
                                    "tuyaDeviceId": full_sp.get("tuyaDeviceId", ""),
                                    "tuyaSwitchCode": full_sp.get("tuyaSwitchCode", "switch_1"),
                                })
                                synced_plug = True
                        except Exception as sync_exc:
                            decky.logger.warning(f"SmartPlug auto-sync skipped: {sync_exc}")
                return {
                    "online": True,
                    "source": source,
                    "hostName": snap.get("hostName", "Safak-PC"),
                    "gpu": snap.get("gpu") or {},
                    "cpu": snap.get("cpu") or {},
                    "network": snap.get("network") or {},
                    "disks": snap.get("disks") or [],
                    "stream": snap.get("stream") or {},
                    "fps": snap.get("fps") or {},
                    "services": snap.get("services") or {},
                    "watchdog": data.get("watchdog") or {},
                    "smartPlug": remote_sp,
                    "syncedPlug": synced_plug,
                    "powerPlan": snap.get("powerPlan", "balanced"),
                    "overlayLevel": self.overlay_level,
                    "processes": [p for p in (snap.get("processes") or []) if not p.get("protected")][:15],
                    "error": None,
                }
            except Exception as exc:
                return {
                    "online": False,
                    "source": "Offline",
                    "overlayLevel": self.overlay_level,
                    "error": str(exc),
                }

        return await asyncio.to_thread(_run)

    async def wake_pc(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            notes: list[str] = []
            plug_err: str | None = None

            if tuya_configured(self.settings):
                try:
                    tuya_switch_sync(self.settings, True)
                    sock = str(self.settings.get("tuyaSwitchCode", "switch_1"))
                    notes.append(f"Priz ({sock}) acildi")
                except Exception as exc:
                    plug_err = f"Priz hatasi: {exc}"
            else:
                webhook = str(self.settings.get("smartPlugWebhook", "")).strip()
                if webhook:
                    try:
                        status, _ = self._http_json(webhook, method="POST", body={"action": "on", "source": "decky"}, timeout=3.0)
                        if status < 400:
                            notes.append("Priz webhook tetiklendi")
                        else:
                            plug_err = f"Webhook HTTP {status}"
                    except Exception as exc:
                        plug_err = f"Webhook hatasi: {exc}"

            mac = str(self.settings.get("mac", "")).strip()
            lan_ip = str(self.settings.get("lanIp", "")).strip()
            try:
                sent_to = send_wol_sync(mac, lan_ip)
                if sent_to:
                    notes.append("WoL gonderildi")
            except Exception as exc:
                if not notes:
                    return {"ok": False, "error": str(exc)}

            if not notes:
                return {"ok": False, "error": plug_err or "Wake-on-LAN paketi gonderilemedi."}
            msg = " + ".join(notes) + "!"
            if plug_err:
                msg += f" ({plug_err})"
            return {"ok": True, "message": msg}

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def power_action(self, action: str) -> dict[str, Any]:
        allowed = {"sleep", "reboot", "shutdown", "lock"}
        if action not in allowed:
            return {"ok": False, "error": f"Gecersiz islem: {action}"}

        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(f"/api/power/{action}", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def restart_service(self, service_key: str) -> dict[str, Any]:
        allowed = {"streaming", "audio", "tailscale"}
        if service_key not in allowed:
            return {"ok": False, "error": f"Gecersiz servis: {service_key}"}

        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(f"/api/services/{service_key}/restart", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def set_caffeinate(self, mode: str = "off", hours: int = 0) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            payload: dict[str, Any] = {"mode": mode} if mode in ("off", "indefinite") else {"hours": hours}
            _, data = self._authed_request_sync("/api/caffeinate", method="POST", body=payload)
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def set_download_shutdown(self, enabled: bool) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(
                "/api/watchdog/download-shutdown",
                method="POST",
                body={"enabled": bool(enabled)},
            )
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def set_watchdog(
        self,
        enabled: bool,
        idle_minutes: int = 30,
        auto_heal: bool = True,
        auto_heal_ts: bool = True,
    ) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(
                "/api/watchdog",
                method="POST",
                body={
                    "enabled": bool(enabled),
                    "idleMinutes": int(idle_minutes),
                    "autoHealStreaming": bool(auto_heal),
                    "autoHealTailscale": bool(auto_heal_ts),
                },
            )
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def kill_process(self, pid: int) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(f"/api/processes/{int(pid)}/kill", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def launch_app(self, app_key: str) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/apps/launch", method="POST", body={"app": app_key})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def select_profile(self, profile_id: str) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(f"/api/profiles/{profile_id}/select", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def smart_plug_wake(self) -> dict[str, Any]:
        return await self.smart_plug_action("on")

    async def smart_plug_action(self, action: str) -> dict[str, Any]:
        if action not in {"on", "off", "cycle"}:
            return {"ok": False, "error": f"Gecersiz priz komutu: {action}"}

        def _run() -> dict[str, Any]:
            # Prefer direct Tuya Cloud from Steam Deck so it works even when PC is completely offline
            if tuya_configured(self.settings):
                sock = str(self.settings.get("tuyaSwitchCode", "switch_1"))
                if action == "on":
                    tuya_switch_sync(self.settings, True)
                    return {"ok": True, "message": f"Tuya priz ({sock}) acildi."}
                if action == "off":
                    tuya_switch_sync(self.settings, False)
                    return {"ok": True, "message": f"Tuya priz ({sock}) kapatildi."}
                tuya_switch_sync(self.settings, False)
                time.sleep(10)
                tuya_switch_sync(self.settings, True)
                return {"ok": True, "message": f"Tuya priz ({sock}) 10sn sifirlanip yeniden acildi."}

            webhook = str(self.settings.get("smartPlugWebhook", "")).strip()
            if webhook:
                status, _ = self._http_json(webhook, method="POST", body={"action": action, "source": "decky"}, timeout=3.0)
                if status >= 400:
                    return {"ok": False, "error": f"Webhook HTTP {status} hatasi."}
                return {"ok": True, "message": f"Akilli priz webhook tetiklendi ({action})."}

            # Fallback: try via rig-panel if PC is online
            _, data = self._authed_request_sync("/api/smartplug/action", method="POST", body={"action": action})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def close_game(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/power/close-game", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def finish_and_sleep(self, shutdown: bool = False) -> dict[str, Any]:
        endpoint = "/api/power/finish-and-shutdown" if shutdown else "/api/power/finish-and-sleep"
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(endpoint, method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def set_power_plan(self, plan: str) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/power/plan", method="POST", body={"plan": plan})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def set_gpu_power_limit(self, watts: int) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/gpu/power-limit", method="POST", body={"watts": int(watts)})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def ram_boost(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/system/ram-boost", method="POST", body={}, timeout=10.0)
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def clean_disk(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/system/disk-clean", method="POST", body={}, timeout=25.0)
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def run_ping_test(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/network/ping-test", method="POST", body={}, timeout=12.0)
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def send_key(self, key: str) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(
                "/api/screen/key",
                method="POST",
                body={"key": str(key).strip()},
                timeout=6.0,
            )
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def get_apps(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/apps", method="GET")
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "apps": [], "error": str(exc)}

    async def terminate_stream(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync("/api/stream/terminate", method="POST", body={})
            return data

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def check_update(self) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            repo = str(self.settings.get("githubRepo", "")).strip()
            if not repo or "/" not in repo:
                return {"ok": False, "error": "Ayarlarda GitHub Repo girin (ornek: kullanici/cloud-rig)."}

            req = urllib.request.Request(
                f"https://api.github.com/repos/{repo}/releases/latest",
                headers={"User-Agent": "CloudRigDecky", "Accept": "application/vnd.github+json"},
            )
            with urllib.request.urlopen(req, timeout=6.0, context=_ssl_context()) as resp:
                rel = json.loads(resp.read().decode("utf-8"))

            latest_tag = str(rel.get("tag_name", "")).lstrip("v")
            asset = next((a for a in rel.get("assets", []) if a.get("name") == "CloudRig-Decky-Plugin.zip"), None)
            if not asset:
                return {"ok": False, "error": "Release icinde CloudRig-Decky-Plugin.zip bulunamadi."}

            has_update = bool(latest_tag and latest_tag != PLUGIN_VERSION)
            return {
                "ok": True,
                "currentVersion": PLUGIN_VERSION,
                "latestVersion": latest_tag or PLUGIN_VERSION,
                "hasUpdate": has_update,
                "downloadUrl": asset.get("browser_download_url", ""),
            }

        try:
            return await asyncio.to_thread(_run)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def apply_update(self, download_url: str) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            if not download_url.startswith("https://github.com/"):
                return {"ok": False, "error": "Gecersiz GitHub indirme adresi."}

            req = urllib.request.Request(download_url, headers={"User-Agent": "CloudRigDecky"})
            with urllib.request.urlopen(req, timeout=20.0, context=_ssl_context()) as resp:
                zip_bytes = resp.read()

            plugin_dir = getattr(decky, "DECKY_PLUGIN_DIR", "")
            if not plugin_dir or not os.path.isdir(plugin_dir):
                return {"ok": False, "error": "DECKY_PLUGIN_DIR bulunamadi."}

            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                for member in zf.infolist():
                    if member.is_dir():
                        continue
                    rel_path = member.filename
                    if rel_path.startswith("CloudRig/"):
                        rel_path = rel_path[len("CloudRig/"):]
                    if not rel_path or ".." in rel_path.split("/"):
                        continue
                    dest = os.path.join(plugin_dir, rel_path)
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with zf.open(member) as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst)

            return {"ok": True, "message": "Eklenti guncellendi! Simdi Decky'den Yeniden Yukle (Reload) yapin."}

        try:
            res = await asyncio.to_thread(_run)
            if res.get("ok"):
                try:
                    subprocess.Popen(["systemctl", "restart", "plugin_loader"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                except Exception:
                    pass
            return res
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
