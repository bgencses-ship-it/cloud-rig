import { saveConfig } from './config.js';

const MAX_LOGS = 100;
const AUTO_HEAL_WINDOW_MS = 15 * 60 * 1000;
const MAX_HEALS_IN_WINDOW = 3;

/**
 * Manages idle auto-sleep, Caffeinate (download mode), and Apollo/Sunshine auto-healing.
 */
export function createWatchdog({ getConfig, configPath, onSleep, onRestartStreaming, onRestartTailscale }) {
  let idleSeconds = 0;
  let lastTickMs = null;
  let caffeinateUntil = null;
  let caffeinateIndefinite = false;
  let consecutiveStreamDown = 0;
  let consecutiveTsDown = 0;
  let healTimestamps = [];
  let tsHealTimestamps = [];
  const logs = [];

  function addLog(level, message, ts = Date.now()) {
    logs.push({ ts, level, message });
    if (logs.length > MAX_LOGS) {
      logs.shift();
    }
  }

  addLog('info', 'Watchdog servisi başlatıldı.');

  function setCaffeinate({ mode, hours } = {}, nowMs = Date.now()) {
    if (mode === 'off' || hours === 0) {
      caffeinateUntil = null;
      caffeinateIndefinite = false;
      addLog('info', 'İndirme Modu (Caffeinate) kapatıldı.', nowMs);
      return getState(nowMs);
    }
    if (mode === 'indefinite' || hours === 'indefinite') {
      caffeinateUntil = null;
      caffeinateIndefinite = true;
      idleSeconds = 0;
      addLog('info', 'İndirme Modu süresiz olarak etkinleştirildi.', nowMs);
      return getState(nowMs);
    }
    const hrs = Number(hours);
    if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24) {
      throw new Error('Geçersiz Caffeinate süresi (1-24 saat arası veya süresiz olmalı).');
    }
    caffeinateIndefinite = false;
    caffeinateUntil = nowMs + Math.round(hrs * 3600 * 1000);
    idleSeconds = 0;
    addLog('info', `İndirme Modu ${hrs} saat boyunca etkinleştirildi.`, nowMs);
    return getState(nowMs);
  }

  function updateSettings({ enabled, idleMinutes, autoHealStreaming, autoHealTailscale } = {}) {
    const cfg = getConfig();
    if (typeof enabled === 'boolean') {
      cfg.watchdog.enabled = enabled;
      if (!enabled) idleSeconds = 0;
    }
    if (idleMinutes !== undefined) {
      const mins = Number(idleMinutes);
      if (!Number.isFinite(mins) || mins < 5 || mins > 240) {
        throw new Error('Boşta uyku süresi 5 ile 240 dakika arasında olmalıdır.');
      }
      cfg.watchdog.idleMinutes = Math.round(mins);
    }
    if (typeof autoHealStreaming === 'boolean') {
      cfg.watchdog.autoHealStreaming = autoHealStreaming;
    }
    if (typeof autoHealTailscale === 'boolean') {
      cfg.watchdog.autoHealTailscale = autoHealTailscale;
    }
    saveConfig(configPath, cfg);
    addLog('info', `Watchdog güncellendi: Oto-Uyku=${cfg.watchdog.enabled ? `${cfg.watchdog.idleMinutes}dk` : 'Kapalı'}, Oto-Kurtarma=${cfg.watchdog.autoHealStreaming ? 'Açık' : 'Kapalı'}, Tailscale=${cfg.watchdog.autoHealTailscale ? 'Açık' : 'Kapalı'}`);
    return getState();
  }

  function isCaffeinated(nowMs = Date.now()) {
    if (caffeinateIndefinite) return true;
    if (caffeinateUntil && nowMs < caffeinateUntil) return true;
    if (caffeinateUntil && nowMs >= caffeinateUntil) {
      caffeinateUntil = null;
      addLog('info', 'İndirme Modu süresi doldu, normal uyku sayacı devam ediyor.', nowMs);
    }
    return false;
  }

  async function evaluate(snapshot, nowMs = Date.now()) {
    const cfg = getConfig();
    const deltaSec = lastTickMs === null ? 2 : Math.max(1, Math.round((nowMs - lastTickMs) / 1000));
    lastTickMs = nowMs;

    const busy = Boolean(
      snapshot?.stream?.activeSession ||
      (snapshot?.gpu?.encoderPct ?? 0) >= 5 ||
      (snapshot?.gpu?.loadPct ?? 0) >= 25
    );

    const caffeinated = isCaffeinated(nowMs);

    if (busy || caffeinated || !cfg.watchdog.enabled) {
      idleSeconds = 0;
    } else {
      idleSeconds += deltaSec;
      const thresholdSec = cfg.watchdog.idleMinutes * 60;
      if (idleSeconds >= thresholdSec) {
        idleSeconds = 0;
        addLog('warn', `Rig ${cfg.watchdog.idleMinutes} dakika boşta kaldı; otomatik uyku tetikleniyor.`, nowMs);
        if (onSleep) {
          await onSleep();
        }
      }
    }

    // Auto-heal streaming service if installed and down for 2 consecutive ticks
    const streamSvc = snapshot?.services?.streaming;
    if (cfg.watchdog.autoHealStreaming && streamSvc?.installed) {
      if (!streamSvc.running) {
        consecutiveStreamDown += 1;
        if (consecutiveStreamDown >= 2) {
          healTimestamps = healTimestamps.filter((ts) => nowMs - ts < AUTO_HEAL_WINDOW_MS);
          if (healTimestamps.length < MAX_HEALS_IN_WINDOW) {
            healTimestamps.push(nowMs);
            consecutiveStreamDown = 0;
            addLog('warn', `${streamSvc.serverName} servisi durmuş görünüyor; otomatik kurtarma başlatılıyor.`, nowMs);
            if (onRestartStreaming) {
              try {
                await onRestartStreaming();
                addLog('info', `${streamSvc.serverName} otomatik olarak yeniden başlatıldı.`, nowMs);
              } catch (err) {
                addLog('error', `${streamSvc.serverName} kurtarma başarısız: ${err.message}`, nowMs);
              }
            }
          } else if (consecutiveStreamDown === 2) {
            addLog('error', `${streamSvc.serverName} son 15 dakikada 3 kez yeniden başlatıldı; döngüyü önlemek için duraklatıldı.`, nowMs);
          }
        }
      } else {
        consecutiveStreamDown = 0;
      }
    } else {
      consecutiveStreamDown = 0;
    }

    // Auto-heal Tailscale if installed and down for 2 consecutive ticks
    const tsSvc = snapshot?.services?.tailscale;
    if (cfg.watchdog.autoHealTailscale !== false && tsSvc?.installed) {
      if (!tsSvc.running) {
        consecutiveTsDown += 1;
        if (consecutiveTsDown >= 2) {
          tsHealTimestamps = tsHealTimestamps.filter((ts) => nowMs - ts < AUTO_HEAL_WINDOW_MS);
          if (tsHealTimestamps.length < MAX_HEALS_IN_WINDOW) {
            tsHealTimestamps.push(nowMs);
            consecutiveTsDown = 0;
            addLog('warn', 'Tailscale servisi durmuş görünüyor; otomatik kurtarma başlatılıyor.', nowMs);
            if (onRestartTailscale) {
              try {
                await onRestartTailscale();
                addLog('info', 'Tailscale otomatik olarak yeniden başlatıldı.', nowMs);
              } catch (err) {
                addLog('error', `Tailscale kurtarma başarısız: ${err.message}`, nowMs);
              }
            }
          }
        }
      } else {
        consecutiveTsDown = 0;
      }
    } else {
      consecutiveTsDown = 0;
    }

    return getState(nowMs);
  }

  function getState(nowMs = Date.now()) {
    const cfg = getConfig();
    const caffeinated = isCaffeinated(nowMs);
    const thresholdSec = cfg.watchdog.idleMinutes * 60;
    const remainingSec = cfg.watchdog.enabled && !caffeinated
      ? Math.max(0, thresholdSec - idleSeconds)
      : null;

    return {
      enabled: cfg.watchdog.enabled,
      idleMinutes: cfg.watchdog.idleMinutes,
      autoHealStreaming: cfg.watchdog.autoHealStreaming,
      autoHealTailscale: cfg.watchdog.autoHealTailscale !== false,
      idleSeconds,
      remainingSec,
      caffeinate: {
        active: caffeinated,
        indefinite: caffeinateIndefinite,
        until: caffeinateUntil
      }
    };
  }

  return {
    evaluate,
    setCaffeinate,
    updateSettings,
    getState,
    addLog,
    getLogs: () => [...logs]
  };
}
