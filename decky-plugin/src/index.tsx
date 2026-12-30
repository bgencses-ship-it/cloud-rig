import {
  ButtonItem,
  DialogButton,
  Focusable,
  PanelSection,
  PanelSectionRow,
  TextField,
  ToggleField,
} from "@decky/ui";
import { callable, definePlugin, toaster } from "@decky/api";
import { CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { FaCloud, FaPowerOff, FaRedo, FaShieldAlt, FaSyncAlt, FaTimes } from "react-icons/fa";

const PLUGIN_VERSION = "1.6.0";

interface RigSettings {
  lanIp: string;
  tailscaleIp: string;
  mac: string;
  port: number;
  pin: string;
  smartPlugWebhook?: string;
  tuyaRegion?: string;
  tuyaAccessId?: string;
  tuyaAccessSecret?: string;
  tuyaDeviceId?: string;
  tuyaSwitchCode?: string;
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
    fanPct?: number;
    loadPct?: number;
    encoderPct?: number;
    vramUsedMb?: number;
    vramTotalMb?: number;
    powerW?: number;
    powerLimitW?: number;
  };
  cpu?: {
    loadPct?: number;
    ramUsedMb?: number;
    ramTotalMb?: number;
  };
  network?: {
    downMBs?: number;
    upMBs?: number;
  };
  disks?: Array<{
    drive: string;
    freeGb: number;
    totalGb: number;
  }>;
  stream?: {
    activeSession?: boolean;
  };
  services?: {
    streaming?: {
      serverName?: string;
      running?: boolean;
    };
    tailscale?: {
      running?: boolean;
    };
    audio?: {
      running?: boolean;
    };
  };
  watchdog?: {
    enabled?: boolean;
    idleMinutes?: number;
    autoHealStreaming?: boolean;
    autoHealTailscale?: boolean;
    autoGameProfile?: boolean;
    activeAutoProfile?: string | null;
    caffeinate?: {
      active?: boolean;
      indefinite?: boolean;
      remainingSec?: number | null;
    };
    downloadShutdown?: {
      enabled?: boolean;
      remainingSec?: number | null;
    };
  };
  smartPlug?: {
    enabled?: boolean;
    mode?: string;
  };
  syncedPlug?: boolean;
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
const closeGame = callable<[], { ok: boolean; message?: string; error?: string }>("close_game");
const finishAndSleep = callable<[shutdown?: boolean], { ok: boolean; message?: string; error?: string }>("finish_and_sleep");
const terminateStream = callable<[], { ok: boolean; message?: string; error?: string }>("terminate_stream");
const setPowerPlan = callable<[plan: string], { ok: boolean; message?: string; error?: string }>("set_power_plan");
const setGpuPowerLimit = callable<[watts: number], { ok: boolean; message?: string; error?: string }>("set_gpu_power_limit");
const setAutoGameProfile = callable<[enabled: boolean], { ok: boolean; error?: string }>("set_auto_game_profile");
const ramBoost = callable<[], { ok: boolean; message?: string; error?: string }>("ram_boost");
const cleanDisk = callable<[], { ok: boolean; message?: string; error?: string }>("clean_disk");
const runPingTest = callable<[], { ok: boolean; message?: string; error?: string }>("run_ping_test");
const restartService = callable<[serviceKey: string], { ok: boolean; message?: string; error?: string }>("restart_service");
const setCaffeinate = callable<[mode: string, hours: number], { ok: boolean; error?: string }>("set_caffeinate");
const setDownloadShutdown = callable<[enabled: boolean], { ok: boolean; error?: string }>("set_download_shutdown");
const setWatchdog = callable<[enabled: boolean, idleMinutes: number, autoHeal: boolean, autoHealTs: boolean], { ok: boolean; error?: string }>("set_watchdog");
const killProcess = callable<[pid: number], { ok: boolean; message?: string; error?: string }>("kill_process");
const smartPlugAction = callable<[action: string], { ok: boolean; message?: string; error?: string }>("smart_plug_action");
const checkUpdate = callable<[], { ok: boolean; hasUpdate?: boolean; currentVersion?: string; latestVersion?: string; downloadUrl?: string; error?: string }>("check_update");
const applyUpdate = callable<[downloadUrl: string], { ok: boolean; message?: string; error?: string }>("apply_update");

function notify(title: string, body: string) {
  toaster.toast({ title, body });
}

const C = {
  surface: "#0d1118",
  surface2: "#151b26",
  border: "rgba(255,255,255,0.09)",
  text: "#f8fafc",
  soft: "#cbd5e1",
  muted: "#8492a6",
  cyan: "#38bdf8",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
};

const segWrapStyle: CSSProperties = {
  display: "flex",
  gap: 4,
  padding: 3,
  background: "#080b10",
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  width: "100%",
};

const grid2Style: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 6,
  width: "100%",
};

function segBtnStyle(active: boolean): CSSProperties {
  return {
    flex: 1,
    minWidth: 0,
    padding: "6px 2px",
    fontSize: 11,
    fontWeight: 600,
    borderRadius: 7,
    background: active ? "#1b2434" : "transparent",
    border: active ? "1px solid rgba(56,189,248,0.5)" : "1px solid transparent",
    color: active ? C.cyan : C.muted,
    textAlign: "center",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
}

function actionBtnStyle(tone: "soft" | "amber" | "rose" | "emerald" | "cyan" = "soft", armed = false): CSSProperties {
  const palette = {
    soft: { bg: C.surface2, border: C.border, color: C.text },
    cyan: { bg: "rgba(56,189,248,0.12)", border: "rgba(56,189,248,0.38)", color: C.cyan },
    emerald: { bg: "rgba(16,185,129,0.12)", border: "rgba(16,185,129,0.38)", color: C.emerald },
    amber: { bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.38)", color: C.amber },
    rose: { bg: "rgba(244,63,94,0.13)", border: "rgba(244,63,94,0.42)", color: C.rose },
  }[armed ? "rose" : tone];

  return {
    minWidth: 0,
    width: "100%",
    padding: "8px 6px",
    fontSize: 11.5,
    fontWeight: 600,
    lineHeight: 1.2,
    borderRadius: 9,
    background: armed ? "rgba(244,63,94,0.28)" : palette.bg,
    border: `1px solid ${armed ? C.rose : palette.border}`,
    color: armed ? "#ffffff" : palette.color,
    textAlign: "center",
  };
}

function formatCaffeinateSub(caff?: { active?: boolean; indefinite?: boolean; remainingSec?: number | null }): string {
  if (!caff?.active) return "Kapalı";
  if (caff.indefinite) return "Süresiz Aktif";
  const mins = Math.max(1, Math.round((caff.remainingSec || 0) / 60));
  return mins >= 60 ? `${Math.floor(mins / 60)}s ${mins % 60}dk` : `${mins} dk`;
}

function activeCaffKey(caff?: { active?: boolean; indefinite?: boolean; remainingSec?: number | null }): string {
  if (!caff?.active) return "off";
  if (caff.indefinite) return "indefinite";
  const hrs = (caff.remainingSec || 0) / 3600;
  if (hrs <= 1.2) return "1";
  if (hrs <= 2.5) return "2";
  return "4";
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
    tuyaRegion: "eu",
    tuyaAccessId: "",
    tuyaAccessSecret: "",
    tuyaDeviceId: "",
    tuyaSwitchCode: "switch_1",
    tempAlertThreshold: 83,
    githubRepo: "bgencses-ship-it/cloud-rig",
  });
  const [showSettings, setShowSettings] = useState(false);
  const [showAllApps, setShowAllApps] = useState(false);
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastTempAlertRef = useRef<number>(0);

  const refresh = useCallback(async () => {
    try {
      const next = await getStatus();
      setStatus(next);
      if (next.syncedPlug) {
        getSettings().then(setSettings).catch(() => {});
        notify("Akıllı Priz", "Tuya ayarları PC'den otomatik senkronize edildi!");
      }
      const threshold = settings.tempAlertThreshold ?? 83;
      const temp = next?.gpu?.tempC ?? 0;
      const now = Date.now();
      if (next.online && temp >= threshold && now - lastTempAlertRef.current > 120000) {
        lastTempAlertRef.current = now;
        notify("GPU Sıcaklık Uyarısı", `${next.gpu?.name || "RTX"} ${temp}°C seviyesine ulaştı!`);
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
    const t = setTimeout(() => setArmedKey(null), 4500);
    return () => clearTimeout(t);
  }, [armedKey]);

  const runAction = async (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    title: string,
    fallback: string
  ) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res.ok) {
        notify(title, res.message || fallback);
        await refresh();
      } else {
        notify("Hata", res.error || "İşlem başarısız.");
      }
    } finally {
      setBusy(false);
    }
  };

  const runDoubleTap = async (
    key: string,
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    successFallback: string
  ) => {
    if (armedKey !== key) {
      setArmedKey(key);
      return;
    }
    setArmedKey(null);
    await runAction(fn, "Cloud Rig", successFallback);
  };

  const serverLabel =
    status?.services?.streaming?.serverName && status.services.streaming.serverName !== "None"
      ? status.services.streaming.serverName
      : "Apollo";

  const gpu = status?.gpu;
  const cpu = status?.cpu;
  const temp = gpu?.tempC ?? 0;
  const tempColor = temp >= 82 ? C.rose : temp >= 72 ? C.amber : C.emerald;
  const gpuLoad = Math.min(100, Math.max(0, gpu?.loadPct ?? 0));
  const vramUsedGb = ((gpu?.vramUsedMb || 0) / 1024).toFixed(1);
  const vramTotalGb = ((gpu?.vramTotalMb || 0) / 1024).toFixed(1);
  const vramPct = gpu?.vramTotalMb ? Math.min(100, Math.round(((gpu.vramUsedMb || 0) / gpu.vramTotalMb) * 100)) : 0;
  const ramUsedGb = ((cpu?.ramUsedMb || 0) / 1024).toFixed(1);

  const procs = status?.processes || [];
  const visibleProcs = showAllApps ? procs : procs.slice(0, 5);
  const caffMode = activeCaffKey(status?.watchdog?.caffeinate);
  const idleMins = status?.watchdog?.idleMinutes ?? 30;
  const activePlan = status?.powerPlan || "balanced";
  const powerLimitW = gpu?.powerLimitW || 0;
  const matchedPl = powerLimitW > 0 ? (powerLimitW <= 117 ? 100 : powerLimitW <= 150 ? 135 : 165) : 0;
  const isGamingNow = Boolean(status?.stream?.activeSession || gpuLoad >= 35);
  const streamHealthLabel = !isGamingNow
    ? "Hazır"
    : temp >= 83
    ? `Sıcak ${temp}°C`
    : (gpu?.encoderPct ?? 0) >= 88
    ? `NVENC %${gpu?.encoderPct}`
    : gpuLoad >= 97
    ? "GPU Tam Yük"
    : (cpu?.loadPct ?? 0) >= 92
    ? "CPU Darboğaz"
    : "Sağlıklı";
  const streamHealthColor = !isGamingNow
    ? C.muted
    : temp >= 83
    ? C.rose
    : (gpu?.encoderPct ?? 0) >= 88 || gpuLoad >= 97 || (cpu?.loadPct ?? 0) >= 92
    ? C.amber
    : C.emerald;
  const hasLocalPlug = Boolean(
    (settings.tuyaAccessId && settings.tuyaAccessSecret && settings.tuyaDeviceId) ||
    settings.smartPlugWebhook
  );
  const hasAnyPlug = hasLocalPlug || Boolean(status?.smartPlug?.enabled);

  return (
    <>
      {/* 1. Durum & Canlı Telemetri */}
      <PanelSection title="Durum & Telemetri">
        <PanelSectionRow>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "9px 11px",
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: 11,
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: status?.online ? C.emerald : C.amber,
                  boxShadow: `0 0 8px ${status?.online ? C.emerald : C.amber}`,
                  flexShrink: 0,
                }}
              />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>
                {status?.hostName || "Safak-PC"}
              </span>
            </div>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                padding: "3px 8px",
                borderRadius: 999,
                border: `1px solid ${
                  !status?.online
                    ? "rgba(245,158,11,0.4)"
                    : status.stream?.activeSession
                    ? "rgba(56,189,248,0.45)"
                    : "rgba(16,185,129,0.4)"
                }`,
                background: !status?.online
                  ? "rgba(245,158,11,0.12)"
                  : status.stream?.activeSession
                  ? "rgba(56,189,248,0.12)"
                  : "rgba(16,185,129,0.12)",
                color: !status?.online ? C.amber : status.stream?.activeSession ? C.cyan : C.emerald,
              }}
            >
              {!status?.online
                ? "Çevrimdışı"
                : status.stream?.activeSession
                ? `Yayın · ${status.source}`
                : `Canlı · ${status.source}`}
            </span>
          </div>
        </PanelSectionRow>

        {status?.online && gpu ? (
          <>
          <PanelSectionRow>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7, width: "100%" }}>
              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }}>
                <div style={{ fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }}>GPU Sıcaklık</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: tempColor, fontVariantNumeric: "tabular-nums" }}>
                  {temp}°C
                </div>
                <div style={{ fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }}>
                  Fan %{gpu.fanPct ?? 0} · NV %{gpu.encoderPct ?? 0}
                </div>
              </div>

              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }}>
                <div style={{ fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }}>GPU Yük</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>
                  %{gpuLoad}
                </div>
                <div style={{ height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 99, overflow: "hidden", marginTop: 4 }}>
                  <div style={{ width: `${gpuLoad}%`, height: "100%", background: `linear-gradient(90deg, ${C.cyan}, ${C.emerald})` }} />
                </div>
              </div>

              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }}>
                <div style={{ fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }}>VRAM</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>
                  {vramUsedGb} <span style={{ fontSize: 10.5, color: C.muted, fontWeight: 500 }}>/ {vramTotalGb} GB</span>
                </div>
                <div style={{ height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 99, overflow: "hidden", marginTop: 5 }}>
                  <div style={{ width: `${vramPct}%`, height: "100%", background: `linear-gradient(90deg, ${C.cyan}, ${C.emerald})` }} />
                </div>
              </div>

              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }}>
                <div style={{ fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }}>Güç &amp; Sistem</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>
                  {gpu.powerW ?? 0} W
                </div>
                <div style={{ fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }}>
                  CPU %{cpu?.loadPct ?? 0} · {ramUsedGb} GB
                </div>
              </div>
            </div>
          </PanelSectionRow>
          <PanelSectionRow>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 6,
                padding: "6px 10px",
                background: C.surface,
                border: `1px solid ${C.border}`,
                borderRadius: 9,
                fontSize: 10.5,
                color: C.soft,
                fontVariantNumeric: "tabular-nums",
                width: "100%",
                boxSizing: "border-box",
              }}
            >
              <span style={{ color: (status.network?.downMBs ?? 0) >= 1.5 ? C.cyan : C.soft }}>
                {`↓ ${(status.network?.downMBs ?? 0).toFixed(1)} MB/s`}
              </span>
              <span style={{ color: streamHealthColor, fontWeight: 600 }}>
                {streamHealthLabel}
              </span>
              <span style={{ color: C.muted }}>
                {status.disks && status.disks.length > 0
                  ? status.disks.slice(0, 2).map((d) => `${d.drive} ${d.freeGb}GB`).join(" · ")
                  : "Disk --"}
              </span>
            </div>
          </PanelSectionRow>
          </>
        ) : (
          <>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy}
                onClick={() => runAction(() => wakePc(), "PC Açılıyor", "Uyandırma komutu gönderildi.")}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
                  <FaPowerOff />
                  <span>{hasLocalPlug ? "PC'yi Aç (Priz + WoL)" : "PC'yi Uyandır (Wake-on-LAN)"}</span>
                </div>
              </ButtonItem>
            </PanelSectionRow>
            {hasLocalPlug && (
              <PanelSectionRow>
                <Focusable flow-children="horizontal" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, width: "100%" }}>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("emerald")}
                    onClick={() => runAction(() => smartPlugAction("on"), "Akıllı Priz", "Priz açıldı.")}
                  >
                    Prizi Aç
                  </DialogButton>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("amber", armedKey === "off-plug-cycle")}
                    onClick={() => runDoubleTap("off-plug-cycle", () => smartPlugAction("cycle"), "10sn sıfırlama tamamlandı.")}
                  >
                    {armedKey === "off-plug-cycle" ? "Onayla?" : "10sn Sıfırla"}
                  </DialogButton>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("rose", armedKey === "off-plug-off")}
                    onClick={() => runDoubleTap("off-plug-off", () => smartPlugAction("off"), "Priz kapatıldı.")}
                  >
                    {armedKey === "off-plug-off" ? "Onayla?" : "Kapat"}
                  </DialogButton>
                </Focusable>
              </PanelSectionRow>
            )}
          </>
        )}
      </PanelSection>

      {status?.online && (
        <>
          {/* 2. Güç & Oyun Kontrolü */}
          <PanelSection title="Güç & Oyun Kontrolü">
            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={grid2Style}>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("amber", armedKey === "close-game")}
                  onClick={() => runDoubleTap("close-game", () => closeGame(), "Aktif oyun kapatıldı.")}
                >
                  {armedKey === "close-game" ? "Onayla?" : "Oyunu Kapat"}
                </DialogButton>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("soft", armedKey === "term-stream")}
                  onClick={() => runDoubleTap("term-stream", () => terminateStream(), "Yayın sonlandırıldı.")}
                >
                  {armedKey === "term-stream" ? "Onayla?" : "Yayını Kes"}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={grid2Style}>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("amber", armedKey === "finish-sleep")}
                  onClick={() => runDoubleTap("finish-sleep", () => finishAndSleep(false), "Oyunlar kapatıldı, uyutuluyor.")}
                >
                  {armedKey === "finish-sleep" ? "Onayla: Uyut" : "Kapat - Uyut"}
                </DialogButton>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("rose", armedKey === "finish-shutdown")}
                  onClick={() => runDoubleTap("finish-shutdown", () => finishAndSleep(true), "Oyunlar kapatıldı, PC kapatılıyor.")}
                >
                  {armedKey === "finish-shutdown" ? "Onayla: Kapat" : "Kapat - PC Kapat"}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={grid2Style}>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("soft", armedKey === "sleep")}
                  onClick={() => runDoubleTap("sleep", () => powerAction("sleep"), "Uyku moduna geçiliyor.")}
                >
                  {armedKey === "sleep" ? "Onayla?" : "Uyku Modu"}
                </DialogButton>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("soft")}
                  onClick={() => runAction(() => powerAction("lock"), "Oturum", "Kilitlendi.")}
                >
                  Oturumu Kilitle
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={grid2Style}>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("amber", armedKey === "reboot")}
                  onClick={() => runDoubleTap("reboot", () => powerAction("reboot"), "Yeniden başlatılıyor.")}
                >
                  {armedKey === "reboot" ? "Onayla?" : "Yeniden Başlat"}
                </DialogButton>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("rose", armedKey === "shutdown")}
                  onClick={() => runDoubleTap("shutdown", () => powerAction("shutdown"), "Bilgisayar kapatılıyor.")}
                >
                  {armedKey === "shutdown" ? "Onayla?" : "PC'yi Kapat"}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <div style={{ width: "100%" }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginBottom: 5 }}>
                  Windows Güç Planı
                </div>
                <Focusable flow-children="horizontal" style={segWrapStyle}>
                  {[
                    { key: "balanced", label: "Dengeli" },
                    { key: "performance", label: "Performans" },
                    { key: "powersaver", label: "Tasarruf" },
                  ].map((item) => (
                    <DialogButton
                      key={item.key}
                      disabled={busy}
                      style={segBtnStyle(activePlan === item.key)}
                      onClick={() => runAction(() => setPowerPlan(item.key), "Güç Planı", `${item.label} seçildi.`)}
                    >
                      {item.label}
                    </DialogButton>
                  ))}
                </Focusable>
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: C.muted }}>RTX Güç Limiti</span>
                  <span style={{ fontSize: 10.5, color: C.soft, fontVariantNumeric: "tabular-nums" }}>
                    {powerLimitW > 0 ? `${powerLimitW}W` : "--"}
                  </span>
                </div>
                <Focusable flow-children="horizontal" style={segWrapStyle}>
                  {[
                    { watts: 100, label: "100W" },
                    { watts: 135, label: "135W" },
                    { watts: 165, label: "165W" },
                  ].map((opt) => (
                    <DialogButton
                      key={opt.watts}
                      disabled={busy}
                      style={segBtnStyle(matchedPl === opt.watts)}
                      onClick={() => runAction(() => setGpuPowerLimit(opt.watts), "RTX Güç Limiti", `${opt.label} ayarlandı.`)}
                    >
                      {opt.label}
                    </DialogButton>
                  ))}
                </Focusable>
              </div>
            </PanelSectionRow>
          </PanelSection>

          {/* 3. Otomasyon */}
          <PanelSection title="Otomasyon">
            <PanelSectionRow>
              <ToggleField
                label="Boşta Otomatik Uyku"
                description={status.watchdog?.enabled ? `${idleMins} dk boşta kalınca uyut` : "Kapalı"}
                checked={Boolean(status.watchdog?.enabled)}
                onChange={async (checked) => {
                  await setWatchdog(
                    checked,
                    idleMins,
                    status.watchdog?.autoHealStreaming ?? true,
                    status.watchdog?.autoHealTailscale ?? true
                  );
                  await refresh();
                }}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={segWrapStyle}>
                {[15, 30, 60, 120].map((mins) => (
                  <DialogButton
                    key={mins}
                    disabled={busy}
                    style={segBtnStyle(idleMins === mins)}
                    onClick={async () => {
                      await setWatchdog(
                        true,
                        mins,
                        status.watchdog?.autoHealStreaming ?? true,
                        status.watchdog?.autoHealTailscale ?? true
                      );
                      notify("Oto-Uyku", `${mins} dk olarak ayarlandı.`);
                      await refresh();
                    }}
                  >
                    {`${mins}dk`}
                  </DialogButton>
                ))}
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: C.soft }}>İndirme Modu</span>
                  <span style={{ fontSize: 10.5, color: caffMode === "off" ? C.muted : C.cyan, fontVariantNumeric: "tabular-nums" }}>
                    {formatCaffeinateSub(status.watchdog?.caffeinate)}
                  </span>
                </div>
                <Focusable flow-children="horizontal" style={segWrapStyle}>
                  {[
                    { key: "off", label: "Kapalı", mode: "off", hours: 0 },
                    { key: "1", label: "1s", mode: "timed", hours: 1 },
                    { key: "2", label: "2s", mode: "timed", hours: 2 },
                    { key: "4", label: "4s", mode: "timed", hours: 4 },
                    { key: "indefinite", label: "∞", mode: "indefinite", hours: 0 },
                  ].map((opt) => (
                    <DialogButton
                      key={opt.key}
                      disabled={busy}
                      style={segBtnStyle(caffMode === opt.key)}
                      onClick={async () => {
                        await setCaffeinate(opt.mode, opt.hours);
                        notify("İndirme Modu", opt.key === "off" ? "Kapatıldı." : `${opt.label === "∞" ? "Süresiz" : opt.label} açıldı.`);
                        await refresh();
                      }}
                    >
                      {opt.label}
                    </DialogButton>
                  ))}
                </Focusable>
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label="İndirme Bitince Kapat"
                description={
                  status.watchdog?.downloadShutdown?.enabled
                    ? ((status.network?.downMBs ?? 0) >= 1.5
                        ? `İzleniyor · ↓ ${(status.network?.downMBs ?? 0).toFixed(1)} MB/s`
                        : "İndirme bitince PC + Priz kapanır")
                    : "Bitişte PC + Priz 2'yi kes"
                }
                checked={Boolean(status.watchdog?.downloadShutdown?.enabled)}
                onChange={async (checked) => {
                  await setDownloadShutdown(checked);
                  notify("İndirme Takibi", checked ? "Bitince PC + Priz kapanacak." : "İptal edildi.");
                  await refresh();
                }}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label="Oyun Bazlı Otomatik Mod"
                description={
                  status.watchdog?.autoGameProfile
                    ? status.watchdog?.activeAutoProfile === "gaming"
                      ? "Oyunda: Performans + 165W"
                      : status.watchdog?.activeAutoProfile === "idle"
                      ? "Boşta: Dengeli + 100W"
                      : "Oyunda 165W · Boşta 100W"
                    : "Kapalı"
                }
                checked={Boolean(status.watchdog?.autoGameProfile)}
                onChange={async (checked) => {
                  await setAutoGameProfile(checked);
                  notify("Otomatik Mod", checked ? "Oyun bazlı mod açıldı." : "Kapatıldı.");
                  await refresh();
                }}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label={`${serverLabel} Oto-Kurtarma`}
                checked={status.watchdog?.autoHealStreaming !== false}
                onChange={async (checked) => {
                  await setWatchdog(
                    Boolean(status.watchdog?.enabled),
                    idleMins,
                    checked,
                    status.watchdog?.autoHealTailscale ?? true
                  );
                  await refresh();
                }}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label="Tailscale Oto-Kurtarma"
                checked={status.watchdog?.autoHealTailscale !== false}
                onChange={async (checked) => {
                  await setWatchdog(
                    Boolean(status.watchdog?.enabled),
                    idleMins,
                    status.watchdog?.autoHealStreaming ?? true,
                    checked
                  );
                  await refresh();
                }}
              />
            </PanelSectionRow>
          </PanelSection>

          {/* 4. Çalışan Uygulamalar */}
          {procs.length > 0 && (
            <PanelSection title={`Çalışan Uygulamalar (${procs.length})`}>
              <PanelSectionRow>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("cyan")}
                  onClick={() => runAction(() => ramBoost(), "RAM Temizle", "Arka plan uygulamaları temizlendi.")}
                >
                  RAM Temizle
                </DialogButton>
              </PanelSectionRow>
              {visibleProcs.map((proc) => {
                const key = `kill-${proc.pid}`;
                const armed = armedKey === key;
                return (
                  <PanelSectionRow key={proc.pid}>
                    <Focusable
                      flow-children="horizontal"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "6px 8px 6px 10px",
                        background: C.surface,
                        border: `1px solid ${C.border}`,
                        borderRadius: 10,
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: C.text,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {proc.name}
                        </div>
                        <div style={{ fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }}>
                          {proc.ramMb} MB
                        </div>
                      </div>
                      <DialogButton
                        disabled={busy}
                        style={{
                          minWidth: armed ? 58 : 30,
                          width: armed ? 58 : 30,
                          height: 28,
                          padding: 0,
                          borderRadius: 8,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 10.5,
                          fontWeight: 700,
                          background: armed ? C.rose : "rgba(244,63,94,0.14)",
                          border: `1px solid ${armed ? C.rose : "rgba(244,63,94,0.4)"}`,
                          color: armed ? "#fff" : C.rose,
                          flexShrink: 0,
                        }}
                        onClick={() => runDoubleTap(key, () => killProcess(proc.pid), `${proc.name} kapatıldı.`)}
                      >
                        {armed ? "Onayla" : <FaTimes size={11} />}
                      </DialogButton>
                    </Focusable>
                  </PanelSectionRow>
                );
              })}

              {procs.length > 5 && (
                <PanelSectionRow>
                  <ButtonItem layout="below" onClick={() => setShowAllApps((prev) => !prev)}>
                    {showAllApps ? "Daha Az Göster" : `Tümünü Gör (${procs.length})`}
                  </ButtonItem>
                </PanelSectionRow>
              )}
            </PanelSection>
          )}

          {/* 5. Akıllı Priz & Servisler */}
          <PanelSection title="Akıllı Priz & Servisler">
            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={grid2Style}>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("emerald")}
                  onClick={() => runAction(() => cleanDisk(), "Disk Temizle", "Geçici dosyalar temizlendi.")}
                >
                  Disk Temizle
                </DialogButton>
                <DialogButton
                  disabled={busy}
                  style={actionBtnStyle("cyan")}
                  onClick={() => runAction(() => runPingTest(), "Ping Testi", "Ağ testi tamamlandı.")}
                >
                  Ping Testi
                </DialogButton>
              </Focusable>
            </PanelSectionRow>
            {hasAnyPlug && (
              <PanelSectionRow>
                <Focusable flow-children="horizontal" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, width: "100%" }}>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("emerald")}
                    onClick={() => runAction(() => smartPlugAction("on"), "Akıllı Priz", "Priz açıldı.")}
                  >
                    Aç
                  </DialogButton>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("amber", armedKey === "plug-cycle")}
                    onClick={() => runDoubleTap("plug-cycle", () => smartPlugAction("cycle"), "10sn sıfırlama başlatıldı.")}
                  >
                    {armedKey === "plug-cycle" ? "Onayla?" : "10sn"}
                  </DialogButton>
                  <DialogButton
                    disabled={busy}
                    style={actionBtnStyle("rose", armedKey === "plug-off")}
                    onClick={() => runDoubleTap("plug-off", () => smartPlugAction("off"), "Priz kapatıldı.")}
                  >
                    {armedKey === "plug-off" ? "Onayla?" : "Kapat"}
                  </DialogButton>
                </Focusable>
              </PanelSectionRow>
            )}

            {[
              { key: "streaming", label: serverLabel, running: status.services?.streaming?.running },
              { key: "tailscale", label: "Tailscale", running: status.services?.tailscale?.running },
              { key: "audio", label: "Ses Servisi", running: status.services?.audio?.running },
            ].map((svc) => (
              <PanelSectionRow key={svc.key}>
                <Focusable
                  flow-children="horizontal"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "6px 8px 6px 10px",
                    background: C.surface,
                    border: `1px solid ${C.border}`,
                    borderRadius: 10,
                    width: "100%",
                    boxSizing: "border-box",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: svc.running === false ? C.rose : C.emerald,
                      }}
                    />
                    <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{svc.label}</span>
                  </div>
                  <DialogButton
                    disabled={busy}
                    style={{
                      minWidth: 30,
                      width: 30,
                      height: 28,
                      padding: 0,
                      borderRadius: 8,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "rgba(255,255,255,0.06)",
                      border: `1px solid ${C.border}`,
                      color: C.soft,
                    }}
                    onClick={() => runAction(() => restartService(svc.key), svc.label, "Yeniden başlatıldı.")}
                  >
                    <FaRedo size={11} />
                  </DialogButton>
                </Focusable>
              </PanelSectionRow>
            ))}
          </PanelSection>
        </>
      )}

      {/* 6. Sistem & Ayarlar */}
      <PanelSection title="Sistem & Ayarlar">
        <PanelSectionRow>
          <ButtonItem
            layout="below"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const chk = await checkUpdate();
                if (!chk.ok) {
                  notify("Güncelleme", chk.error || "Kontrol edilemedi.");
                  return;
                }
                if (!chk.hasUpdate || !chk.downloadUrl) {
                  notify("Güncelleme", `Zaten en güncel sürümdesin (v${chk.currentVersion}).`);
                  return;
                }
                notify("Güncelleme", `v${chk.latestVersion} indiriliyor...`);
                const upd = await applyUpdate(chk.downloadUrl);
                notify("Güncelleme", upd.ok ? (upd.message || "Tamamlandı") : (upd.error || "Hata"));
              } finally {
                setBusy(false);
              }
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
              <FaSyncAlt />
              <span>{`Güncelleme Kontrol Et (v${PLUGIN_VERSION})`}</span>
            </div>
          </ButtonItem>
        </PanelSectionRow>

        <PanelSectionRow>
          <ButtonItem layout="below" onClick={() => setShowSettings((prev) => !prev)}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
              <FaShieldAlt />
              <span>{showSettings ? "Ayarları Gizle" : "Bağlantı Ayarları"}</span>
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
                label="Tuya Access ID"
                value={settings.tuyaAccessId || ""}
                onChange={(e) => setSettings({ ...settings, tuyaAccessId: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Tuya Access Secret"
                bIsPassword
                value={settings.tuyaAccessSecret || ""}
                onChange={(e) => setSettings({ ...settings, tuyaAccessSecret: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Tuya Device ID"
                value={settings.tuyaDeviceId || ""}
                onChange={(e) => setSettings({ ...settings, tuyaDeviceId: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <div style={{ width: "100%" }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginBottom: 5 }}>
                  Tuya Priz Soketi
                </div>
                <Focusable flow-children="horizontal" style={segWrapStyle}>
                  {["switch_1", "switch_2", "switch_3", "switch_4", "switch_5"].map((code, idx) => (
                    <DialogButton
                      key={code}
                      style={segBtnStyle((settings.tuyaSwitchCode || "switch_1") === code)}
                      onClick={() => setSettings({ ...settings, tuyaSwitchCode: code })}
                    >
                      {`P${idx + 1}`}
                    </DialogButton>
                  ))}
                </Focusable>
              </div>
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="Akıllı Priz Webhook (Opsiyonel)"
                value={settings.smartPlugWebhook || ""}
                onChange={(e) => setSettings({ ...settings, smartPlugWebhook: e.target.value })}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label="GitHub Repo"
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
                Ayarları Kaydet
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
