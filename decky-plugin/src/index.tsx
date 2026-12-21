import {
  ButtonItem,
  Field,
  PanelSection,
  PanelSectionRow,
  TextField,
  ToggleField,
} from "@decky/ui";
import { callable, definePlugin, toaster } from "@decky/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { FaCloud, FaGamepad, FaPlug, FaPowerOff, FaRedo, FaShieldAlt, FaWifi } from "react-icons/fa";

interface RigSettings {
  lanIp: string;
  tailscaleIp: string;
  mac: string;
  port: number;
  pin: string;
  smartPlugWebhook?: string;
  tempAlertThreshold?: number;
  githubRepo?: string;
}

interface RigStatus {
  online: boolean;
  source: "LAN" | "Tailscale" | "Offline";
  hostName?: string;
  powerPlan?: string;
  gpu?: {
    name?: string;
    tempC?: number;
    loadPct?: number;
    encoderPct?: number;
    vramUsedMb?: number;
    vramTotalMb?: number;
    powerW?: number;
  };
  cpu?: {
    loadPct?: number;
    ramUsedMb?: number;
    ramTotalMb?: number;
  };
  stream?: {
    activeSession?: boolean;
  };
  services?: {
    streaming?: {
      serverName?: string;
      running?: boolean;
    };
  };
  watchdog?: {
    enabled?: boolean;
    idleMinutes?: number;
    autoHealStreaming?: boolean;
    autoHealTailscale?: boolean;
    caffeinate?: {
      active?: boolean;
      indefinite?: boolean;
    };
  };
  activeProfileId?: string;
  processes?: Array<{
    pid: number;
    name: string;
    ramMb: number;
  }>;
  error?: string | null;
}

const getSettings = callable<[], RigSettings>("get_settings");
const saveSettings = callable<[newSettings: RigSettings], RigSettings>("save_settings");
const getStatus = callable<[], RigStatus>("get_status");
const wakePc = callable<[], { ok: boolean; message?: string; error?: string }>("wake_pc");
const powerAction = callable<[action: string], { ok: boolean; message?: string; error?: string }>("power_action");
const restartService = callable<[serviceKey: string], { ok: boolean; message?: string; error?: string }>("restart_service");
const setCaffeinate = callable<[mode: string, hours: number], { ok: boolean; error?: string }>("set_caffeinate");
const setWatchdog = callable<[enabled: boolean, idleMinutes: number, autoHeal: boolean, autoHealTs: boolean], { ok: boolean; error?: string }>("set_watchdog");
const killProcess = callable<[pid: number], { ok: boolean; message?: string; error?: string }>("kill_process");
const launchApp = callable<[appKey: string], { ok: boolean; message?: string; error?: string }>("launch_app");
const selectProfile = callable<[profileId: string], { ok: boolean; error?: string }>("select_profile");
const smartPlugWake = callable<[], { ok: boolean; message?: string; error?: string }>("smart_plug_wake");
const finishAndSleep = callable<[shutdown?: boolean], { ok: boolean; message?: string; error?: string }>("finish_and_sleep");
const setPowerPlan = callable<[plan: string], { ok: boolean; message?: string; error?: string }>("set_power_plan");
const getApps = callable<[], { ok: boolean; apps: Array<{ name: string; key: string }> }>("get_apps");
const terminateStream = callable<[], { ok: boolean; message?: string; error?: string }>("terminate_stream");
const checkUpdate = callable<[], { ok: boolean; hasUpdate?: boolean; currentVersion?: string; latestVersion?: string; downloadUrl?: string; error?: string }>("check_update");
const applyUpdate = callable<[downloadUrl: string], { ok: boolean; message?: string; error?: string }>("apply_update");

function notify(title: string, body: string) {
  toaster.toast({ title, body });
}

function Content() {
  const [status, setStatus] = useState<RigStatus | null>(null);
  const [settings, setSettings] = useState<RigSettings>({
    lanIp: "192.168.1.111",
    tailscaleIp: "100.118.122.66",
    mac: "F0:2F:74:34:F6:57",
    port: 8787,
    pin: "2312",
    smartPlugWebhook: "",
    tempAlertThreshold: 83,
    githubRepo: "bgencses-ship-it/cloud-rig",
  });
  const [apps, setApps] = useState<Array<{ name: string; key: string }>>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastTempAlertRef = useRef<number>(0);

  const refresh = useCallback(async () => {
    try {
      const next = await getStatus();
      setStatus(next);
      if (next.online) {
        getApps().then((r) => {
          if (r?.ok && Array.isArray(r.apps)) setApps(r.apps.slice(0, 4));
        }).catch(() => {});
      }
      const threshold = settings.tempAlertThreshold ?? 83;
      const temp = next?.gpu?.tempC ?? 0;
      const now = Date.now();
      if (next.online && temp >= threshold && now - lastTempAlertRef.current > 120000) {
        lastTempAlertRef.current = now;
        notify("GPU Sicaklik Uyarisi", `${next.gpu?.name || "RTX"} ${temp}°C seviyesine ulasti!`);
      }
    } catch {
      // ignore transient poll error
    }
  }, [settings.tempAlertThreshold]);

  useEffect(() => {
    getSettings().then(setSettings).catch(() => {});
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!armedKey) return;
    const t = setTimeout(() => setArmedKey(null), 5000);
    return () => clearTimeout(t);
  }, [armedKey]);

  const runDoubleTap = async (key: string, fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, successFallback: string) => {
    if (armedKey !== key) {
      setArmedKey(key);
      return;
    }
    setArmedKey(null);
    setBusy(true);
    try {
      const res = await fn();
      if (res.ok) {
        notify("Cloud Rig", res.message || successFallback);
        await refresh();
      } else {
        notify("Hata", res.error || "Islem basarisiz.");
      }
    } finally {
      setBusy(false);
    }
  };

  const serverLabel = status?.services?.streaming?.serverName && status.services.streaming.serverName !== "None"
    ? status.services.streaming.serverName
    : "Apollo/Sunshine";

  const gpu = status?.gpu;
  const cpu = status?.cpu;
  const vramUsedGb = ((gpu?.vramUsedMb || 0) / 1024).toFixed(1);
  const vramTotalGb = ((gpu?.vramTotalMb || 0) / 1024).toFixed(1);
  const ramUsedGb = ((cpu?.ramUsedMb || 0) / 1024).toFixed(1);

  return (
    <>
      <PanelSection title="Durum & Telemetri">
        <PanelSectionRow>
          <Field
            label={status?.online ? `${status.hostName || "Safak-PC"} (${status.source})` : "Safak-PC (Cevrimdisi)"}
            icon={<FaWifi color={status?.online ? "#10b981" : "#f59e0b"} />}
          >
            {status?.online
              ? (status.stream?.activeSession ? "Aktif Akis" : "Hazir")
              : "Kapali / Uyku"}
          </Field>
        </PanelSectionRow>

        {status?.online && gpu ? (
          <>
            <PanelSectionRow>
              <Field label={gpu.name || "NVIDIA GPU"}>
                {`${gpu.tempC ?? 0}°C • ${gpu.loadPct ?? 0}% (NVENC ${gpu.encoderPct ?? 0}%)`}
              </Field>
            </PanelSectionRow>
            <PanelSectionRow>
              <Field label="VRAM & Guc">
                {`${vramUsedGb}/${vramTotalGb} GB • ${gpu.powerW ?? 0}W`}
              </Field>
            </PanelSectionRow>
            <PanelSectionRow>
              <Field label="CPU & RAM">
                {`${cpu?.loadPct ?? 0}% • ${ramUsedGb} GB`}
              </Field>
            </PanelSectionRow>
          </>
        ) : (
          <>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await wakePc();
                    notify("Wake-on-LAN", res.ok ? (res.message || "Paket gonderildi") : (res.error || "Hata"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                PC&apos;yi Uyandir (Wake-on-LAN)
              </ButtonItem>
            </PanelSectionRow>
            {Boolean(settings.smartPlugWebhook) && (
              <PanelSectionRow>
                <ButtonItem
                  layout="below"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const res = await smartPlugWake();
                      notify("Akilli Priz", res.ok ? (res.message || "Acma sinyali gonderildi") : (res.error || "Hata"));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
                    <FaPlug />
                    <span>Akilli Priz ile Ac</span>
                  </div>
                </ButtonItem>
              </PanelSectionRow>
            )}
          </>
        )}
      </PanelSection>

      {status?.online && (
        <>
          <PanelSection title="Hizli Baslat & Profil">
            {(apps.length > 0 ? apps : [{ name: "VODKA Launcher", key: "vodka" }]).map((app) => (
              <PanelSectionRow key={app.key}>
                <ButtonItem
                  layout="below"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const res = await launchApp(app.key);
                      notify(app.name, res.ok ? (res.message || "Baslatildi") : (res.error || "Hata"));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
                    <FaGamepad />
                    <span>{app.name}</span>
                  </div>
                </ButtonItem>
              </PanelSectionRow>
            ))}
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const nextPlan = status.powerPlan === "performance" ? "balanced" : "performance";
                    const res = await setPowerPlan(nextPlan);
                    notify("Guc Plani", res.ok ? (res.message || nextPlan) : (res.error || "Hata"));
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {status.powerPlan === "performance"
                  ? "Guc Plani: Performans (Dengeliye Al)"
                  : "Guc Plani: Dengeli (Performansa Al)"}
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const targetProfile = status.source === "Tailscale" ? "deck-remote" : "deck-oled-native";
                    const res = await selectProfile(targetProfile);
                    notify("Profil", res.ok
                      ? (targetProfile === "deck-remote" ? "Dis Ag (60Hz) secildi" : "Deck OLED 90Hz HDR secildi")
                      : (res.error || "Hata"));
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {status.source === "Tailscale"
                  ? "Dis Ag Profiline Gec (60Hz)"
                  : "LAN Profiline Gec (90Hz HDR)"}
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          <PanelSection title="Guc & Kurtarma">
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("finish-sleep", () => finishAndSleep(false), "Oyunlar kapatildi, uyku moduna geciliyor.")}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
                  <FaPowerOff />
                  <span>{armedKey === "finish-sleep" ? "Onayla: Kapat & Uyut" : "Oyun Bitti → Uyut"}</span>
                </div>
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("finish-shutdown", () => finishAndSleep(true), "Oyunlar kapatildi, PC kapatiliyor.")}
              >
                <span>{armedKey === "finish-shutdown" ? "Onayla: Kapat & PC Kapat" : "Oyun Bitti → PC Kapat"}</span>
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("sleep", () => powerAction("sleep"), "Uyku moduna geciliyor.")}
              >
                <span>{armedKey === "sleep" ? "Onaylamak icin tekrar bas (Uyku)" : "Uyku Modu"}</span>
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("term-stream", () => terminateStream(), "Yayin sonlandirildi.")}
              >
                {armedKey === "term-stream" ? "Onayla: Yayini Kes" : "Aktif Yayini Kes"}
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await restartService("streaming");
                    notify("Servis", res.ok ? (res.message || "Yeniden baslatildi") : (res.error || "Hata"));
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
                  <FaRedo />
                  <span>{`${serverLabel} Yeniden Baslat`}</span>
                </div>
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await restartService("audio");
                    notify("Ses Servisi", res.ok ? (res.message || "Sifirlandi") : (res.error || "Hata"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Ses Servisini Sifirla
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await powerAction("lock");
                    notify("Oturum", res.ok ? (res.message || "Kilitlendi") : (res.error || "Hata"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Oturumu Kilitle
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("reboot", () => powerAction("reboot"), "Yeniden baslatiliyor.")}
              >
                {armedKey === "reboot" ? "Onaylamak icin tekrar bas (Reboot)" : "Yeniden Baslat"}
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runDoubleTap("shutdown", () => powerAction("shutdown"), "Bilgisayar kapatiliyor.")}
              >
                {armedKey === "shutdown" ? "Onaylamak icin tekrar bas (Kapat)" : "Bilgisayari Kapat"}
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          <PanelSection title="Indirme Modu & Watchdog">
            <PanelSectionRow>
              <ToggleField
                label="Bosta Otomatik Uyku"
                description={`${status.watchdog?.idleMinutes ?? 30} dk bosta kalinca uyut`}
                checked={Boolean(status.watchdog?.enabled)}
                onChange={async (checked) => {
                  await setWatchdog(
                    checked,
                    status.watchdog?.idleMinutes ?? 30,
                    status.watchdog?.autoHealStreaming ?? true,
                    status.watchdog?.autoHealTailscale ?? true
                  );
                  await refresh();
                }}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <ToggleField
                label="Tailscale Oto-Kurtarma"
                description="Duserse servisi otomatik yeniden baslat"
                checked={status.watchdog?.autoHealTailscale !== false}
                onChange={async (checked) => {
                  await setWatchdog(
                    Boolean(status.watchdog?.enabled),
                    status.watchdog?.idleMinutes ?? 30,
                    status.watchdog?.autoHealStreaming ?? true,
                    checked
                  );
                  await refresh();
                }}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={async () => {
                  const isActive = Boolean(status.watchdog?.caffeinate?.active);
                  await setCaffeinate(isActive ? "off" : "indefinite", 0);
                  notify("Indirme Modu", isActive ? "Kapatildi" : "Suresiz acildi");
                  await refresh();
                }}
              >
                {status.watchdog?.caffeinate?.active ? "Indirme Modu: ACIK (Kapat)" : "Indirme Modu: KAPALI (Suresiz Ac)"}
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          {status.processes && status.processes.length > 0 && (
            <PanelSection title="Calisan Surecler (Kurtarma)">
              {status.processes.map((proc) => {
                const key = `kill-${proc.pid}`;
                return (
                  <PanelSectionRow key={proc.pid}>
                    <ButtonItem
                      layout="below"
                      disabled={busy}
                      onClick={() => runDoubleTap(key, () => killProcess(proc.pid), `${proc.name} kapatildi.`)}
                    >
                      {armedKey === key
                        ? `Onayla: ${proc.name} Sonlandir`
                        : `${proc.name} (${proc.ramMb} MB) • Sonlandir`}
                    </ButtonItem>
                  </PanelSectionRow>
                );
              })}
            </PanelSection>
          )}
        </>
      )}

      <PanelSection title="Baglanti Ayarlari">
        <PanelSectionRow>
          <ButtonItem
            layout="below"
            onClick={() => setShowSettings((prev) => !prev)}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
              <FaShieldAlt />
              <span>{showSettings ? "Ayarlari Gizle" : "IP / MAC / PIN Ayarlari"}</span>
            </div>
          </ButtonItem>
        </PanelSectionRow>

        {showSettings && (
          <>
            <PanelSectionRow>
              <TextField
                label="LAN IP"
                value={settings.lanIp}
                onChange={(e) => setSettings({ ...settings, lanIp: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Tailscale IP"
                value={settings.tailscaleIp}
                onChange={(e) => setSettings({ ...settings, tailscaleIp: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="MAC (WoL)"
                value={settings.mac}
                onChange={(e) => setSettings({ ...settings, mac: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Port"
                value={String(settings.port)}
                onChange={(e) => setSettings({ ...settings, port: Number(e.target.value) || 8787 })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="PIN"
                bIsPassword
                value={settings.pin}
                onChange={(e) => setSettings({ ...settings, pin: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Akilli Priz Webhook"
                value={settings.smartPlugWebhook || ""}
                onChange={(e) => setSettings({ ...settings, smartPlugWebhook: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="GitHub Repo (Guncelleme)"
                value={settings.githubRepo || ""}
                onChange={(e) => setSettings({ ...settings, githubRepo: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={async () => {
                  const saved = await saveSettings(settings);
                  setSettings(saved);
                  notify("Cloud Rig", "Ayarlar kaydedildi.");
                  await refresh();
                }}
              >
                Ayarlari Kaydet
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const chk = await checkUpdate();
                    if (!chk.ok) {
                      notify("Guncelleme", chk.error || "Kontrol edilemedi.");
                      return;
                    }
                    if (!chk.hasUpdate || !chk.downloadUrl) {
                      notify("Guncelleme", `Zaten en guncel surumdesin (v${chk.currentVersion}).`);
                      return;
                    }
                    notify("Guncelleme", `v${chk.latestVersion} indiriliyor...`);
                    const upd = await applyUpdate(chk.downloadUrl);
                    notify("Guncelleme", upd.ok ? (upd.message || "Tamamlandi") : (upd.error || "Hata"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                GitHub&apos;dan Guncelleme Kontrol Et
              </ButtonItem>
            </PanelSectionRow>
          </>
        )}
      </PanelSection>
    </>
  );
}

export default definePlugin(() => {
  return {
    name: "Cloud Rig",
    titleView: <div>Cloud Rig</div>,
    content: <Content />,
    icon: <FaCloud />,
    onDismount() {},
  };
});
