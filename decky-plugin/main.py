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
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from typing import Any

import decky

PLUGIN_VERSION = "1.6.1"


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


class Plugin:
    settings: dict[str, Any] = dict(DEFAULT_SETTINGS)
    tokens: dict[str, str] = {}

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

        with open(self._settings_path(), "w", encoding="utf-8") as f:
            json.dump(merged, f, indent=2)
        self.settings = merged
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

    async def _main(self) -> None:
        self._load_settings_sync()
        decky.logger.info("Cloud Rig Decky Plugin baslatildi.")

    async def _unload(self) -> None:
        decky.logger.info("Cloud Rig Decky Plugin durduruldu.")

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
                    "services": snap.get("services") or {},
                    "watchdog": data.get("watchdog") or {},
                    "smartPlug": remote_sp,
                    "syncedPlug": synced_plug,
                    "powerPlan": snap.get("powerPlan", "balanced"),
                    "processes": [p for p in (snap.get("processes") or []) if not p.get("protected")][:15],
                    "error": None,
                }
            except Exception as exc:
                return {
                    "online": False,
                    "source": "Offline",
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

    async def set_auto_game_profile(self, enabled: bool) -> dict[str, Any]:
        def _run() -> dict[str, Any]:
            _, data = self._authed_request_sync(
                "/api/watchdog/auto-profile",
                method="POST",
                body={"enabled": bool(enabled)},
            )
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
